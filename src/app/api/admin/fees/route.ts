import { NextResponse } from "next/server";
import { z } from "zod";
import { logAdminAudit, query, queryOne } from "@/lib/db";
import { requireAdminStepUp } from "@/lib/admin-step-up";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp, sanitizePlainText } from "@/lib/security";
import {
  getFeeBalanceForUser,
  listAccountFeeBalances,
  recordFeeAdjustment,
} from "@/lib/fee-ledger-store";
import { describeFeeBalance } from "@/lib/fee-ledger";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { merchantAuditTarget, storeAuditTarget } from "@/lib/admin-merchant-detail";
import {
  applyDirectSettlementPermission,
  findStore,
  logMerchantTimelineEvent,
} from "@/app/admin/merchants/_lib/merchant-mutations";

export const dynamic = "force-dynamic";

/**
 * Fee balances per account, each with the limit that applies to it (its own,
 * or the platform default) and whether that limit pauses its direct rails now,
 * and, per store, whether direct EVM transfers are allowed. `limit_usd` at the
 * top is the platform default, as before; `default_limit_usd` says so
 * explicitly and `custom_limits` counts the accounts listed with their own.
 */
export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const [runtime, balances, stores] = await Promise.all([
    getRuntimeConfig(),
    listAccountFeeBalances(),
    query<{
      id: string;
      name: string;
      owner: string | null;
      owner_id: string | null;
      allow_direct_settlement: number;
    }>(
      `SELECT m.id, m.name, u.username AS owner, m.user_id AS owner_id,
              COALESCE(m.allow_direct_settlement, 0) AS allow_direct_settlement
       FROM merchants m
       LEFT JOIN users u ON u.id = m.user_id
       ORDER BY m.created_at ASC
       LIMIT 500`
    ),
  ]);

  const defaultLimitUsd = runtime.feeBalanceLimitUsd;
  return NextResponse.json({
    limit_usd: defaultLimitUsd,
    default_limit_usd: defaultLimitUsd,
    custom_limits: balances.filter((b) => b.limit_source === "custom").length,
    // "blocked" uses the same rounding as the invoice gate, against each account's own limit.
    balances: balances.map((b) => ({
      ...b,
      blocked: describeFeeBalance(b.balance_usd, b.limit_usd).blocked,
    })),
    stores: stores.map((store) => ({
      ...store,
      allow_direct_settlement: Number(store.allow_direct_settlement) === 1,
    })),
  });
}

const DirectPermissionSchema = z.object({
  merchant_id: z.string().min(4),
  allow_direct_settlement: z.boolean(),
  /** Optional; kept in the admin audit log. */
  reason: z.string().trim().max(500).optional(),
});

/** Lets a store take EVM payments without the router (its fees then accrue as a balance). */
export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  // Moves money or changes a safeguard: master PIN or a current 2FA code.
  const stepUpDenied = await requireAdminStepUp({
    request,
    user: guard.auth.user,
    action: "FEE_DIRECT_PERMISSION",
    target: "merchants:allow_direct_settlement",
    ip: extractClientIp(request.headers),
  });
  if (stepUpDenied) return stepUpDenied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = DirectPermissionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const store = await findStore(parsed.data.merchant_id);
  if (!store) {
    return NextResponse.json({ error: "Store not found." }, { status: 404 });
  }
  const before = Number(store.allow_direct_settlement) === 1;

  await applyDirectSettlementPermission(store.id, parsed.data.allow_direct_settlement);

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "SET_DIRECT_SETTLEMENT_PERMISSION",
    target: storeAuditTarget(store.name, store.id),
    details: {
      allow_direct_settlement: parsed.data.allow_direct_settlement,
      previous: before,
      account_id: store.user_id,
      reason: parsed.data.reason ? sanitizePlainText(parsed.data.reason, 500) : undefined,
    },
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
  });

  // The same change on the store owner's own security timeline.
  if (before !== parsed.data.allow_direct_settlement) {
    await logMerchantTimelineEvent({
      userId: store.user_id,
      event: "directSettlement",
      severity: "info",
      context: { storeName: store.name, storeId: store.id, allowed: parsed.data.allow_direct_settlement },
    });
  }

  return NextResponse.json({ updated: true });
}

const AdjustmentSchema = z.object({
  user_id: z.string().min(4),
  /** Negative forgives part of the balance; positive adds to it. */
  amount_usd: z.number().min(-100000).max(100000),
  note: z.string().trim().min(3).max(240),
});

/** A manual correction to an account's fee balance, kept in the ledger with its reason. */
export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  // Moves money or changes a safeguard: master PIN or a current 2FA code.
  const stepUpDenied = await requireAdminStepUp({
    request,
    user: guard.auth.user,
    action: "FEE_BALANCE_ADJUST",
    target: "fee_ledger",
    ip: extractClientIp(request.headers),
  });
  if (stepUpDenied) return stepUpDenied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = AdjustmentSchema.safeParse(body);
  if (!parsed.success || parsed.data.amount_usd === 0) {
    return NextResponse.json(
      { error: "Give a non-zero amount and a reason." },
      { status: 400 }
    );
  }

  const target = await queryOne<{ id: string; username: string }>(
    "SELECT id, username FROM users WHERE id = $1",
    [parsed.data.user_id]
  );
  if (!target) {
    return NextResponse.json({ error: "Account not found." }, { status: 404 });
  }

  const amountUsd = Math.round(parsed.data.amount_usd * 1_000_000) / 1_000_000;
  const note = sanitizePlainText(parsed.data.note, 240);
  if (amountUsd === 0 || note.length < 3) {
    return NextResponse.json(
      { error: "Give a non-zero amount and a reason." },
      { status: 400 }
    );
  }

  await recordFeeAdjustment({
    userId: target.id,
    amountUsd,
    note,
  });

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "ADJUST_FEE_BALANCE",
    target: merchantAuditTarget(target.username, target.id),
    details: { amount_usd: amountUsd, note },
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
  });

  // The same change on the merchant's own security timeline.
  await logMerchantTimelineEvent({
    userId: target.id,
    event: "feeAdjusted",
    severity: "info",
    context: { amountUsd },
  });

  const state = await getFeeBalanceForUser(target.id);
  return NextResponse.json({
    updated: true,
    balance_usd: state.balanceUsd,
    // Against the account's own limit, as the invoice gate decides it.
    blocked: state.blocked,
    limit_usd: state.limitUsd,
    limit_source: state.limitSource,
  });
}
