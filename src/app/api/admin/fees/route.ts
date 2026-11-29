import { NextResponse } from "next/server";
import { z } from "zod";
import { execute, logAdminAudit, query, queryOne } from "@/lib/db";
import { requireAdminStepUp } from "@/lib/admin-step-up";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp } from "@/lib/security";
import {
  getFeeBalanceForUser,
  listAccountFeeBalances,
  recordFeeAdjustment,
} from "@/lib/fee-ledger-store";
import { FEE_BALANCE_LIMIT_USD } from "@/lib/fee-ledger";

export const dynamic = "force-dynamic";

/** Fee balances per account and, per store, whether direct EVM transfers are allowed. */
export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const [balances, stores] = await Promise.all([
    listAccountFeeBalances(),
    query<{
      id: string;
      name: string;
      owner: string | null;
      allow_direct_settlement: number;
    }>(
      `SELECT m.id, m.name, u.username AS owner,
              COALESCE(m.allow_direct_settlement, 0) AS allow_direct_settlement
       FROM merchants m
       LEFT JOIN users u ON u.id = m.user_id
       ORDER BY m.created_at ASC
       LIMIT 500`
    ),
  ]);

  return NextResponse.json({
    limit_usd: FEE_BALANCE_LIMIT_USD,
    balances,
    stores: stores.map((store) => ({
      ...store,
      allow_direct_settlement: Number(store.allow_direct_settlement) === 1,
    })),
  });
}

const DirectPermissionSchema = z.object({
  merchant_id: z.string().min(4),
  allow_direct_settlement: z.boolean(),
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

  const store = await queryOne<{ id: string; name: string }>(
    "SELECT id, name FROM merchants WHERE id = $1",
    [parsed.data.merchant_id]
  );
  if (!store) {
    return NextResponse.json({ error: "Store not found." }, { status: 404 });
  }

  await execute(
    `UPDATE merchants
     SET allow_direct_settlement = $1,
         default_settlement_mode = CASE WHEN $1 = 0 AND default_settlement_mode = 'direct_p2p'
                                        THEN 'auto' ELSE default_settlement_mode END,
         updated_at = $2
     WHERE id = $3`,
    [parsed.data.allow_direct_settlement ? 1 : 0, new Date().toISOString(), store.id]
  );

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "SET_DIRECT_SETTLEMENT_PERMISSION",
    target: `${store.name} (${store.id})`,
    details: { allow_direct_settlement: parsed.data.allow_direct_settlement },
    ipAddress: extractClientIp(request.headers),
  });

  return NextResponse.json({ updated: true });
}

const AdjustmentSchema = z.object({
  user_id: z.string().min(4),
  /** Negative forgives part of the balance; positive adds to it. */
  amount_usd: z.number().min(-100000).max(100000),
  note: z.string().min(3).max(240),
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

  await recordFeeAdjustment({
    userId: target.id,
    amountUsd: Math.round(parsed.data.amount_usd * 1_000_000) / 1_000_000,
    note: parsed.data.note,
  });

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "ADJUST_FEE_BALANCE",
    target: `${target.username} (${target.id})`,
    details: { amount_usd: parsed.data.amount_usd, note: parsed.data.note },
    ipAddress: extractClientIp(request.headers),
  });

  const state = await getFeeBalanceForUser(target.id);
  return NextResponse.json({ updated: true, balance_usd: state.balanceUsd });
}
