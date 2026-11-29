import { NextResponse } from "next/server";
import { z } from "zod";
import { execute, logAdminAudit, queryOne } from "@/lib/db";
import { requireAdminStepUp } from "@/lib/admin-step-up";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp } from "@/lib/security";
import {
  getAdminAffiliatesOverview,
  recordAdminAffiliateBatchPayout,
  updateAdminAffiliateSettings,
} from "@/lib/affiliates";

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  return NextResponse.json(await getAdminAffiliatesOverview());
}

const PatchAffiliateAdminSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("update_settings"),
    enabled: z.boolean(),
    default_share_pct: z.number().min(1).max(80),
    min_payout_usd: z.number().min(1).max(10000),
  }),
  z.object({
    action: z.literal("set_vip_override"),
    affiliate_user_id: z.string().min(3),
    override_pct: z.number().min(1).max(90).nullable(),
  }),
]);

export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  // Moves money or changes a safeguard: master PIN or a current 2FA code.
  const stepUpDenied = await requireAdminStepUp({
    request,
    user: guard.auth.user,
    action: "AFFILIATE_SETTINGS",
    target: "affiliate_settings",
    ip: extractClientIp(request.headers),
  });
  if (stepUpDenied) return stepUpDenied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = PatchAffiliateAdminSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid affiliate admin payload." },
      { status: 400 }
    );
  }

  const ip = extractClientIp(request.headers);

  if (parsed.data.action === "update_settings") {
    await updateAdminAffiliateSettings({
      enabled: parsed.data.enabled,
      defaultSharePct: parsed.data.default_share_pct,
      minPayoutUsd: parsed.data.min_payout_usd,
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      ipAddress: ip,
    });
    return NextResponse.json({
      ok: true,
      overview: await getAdminAffiliatesOverview(),
    });
  }

  const targetUser = await queryOne<{ id: string; username: string }>(
    "SELECT id, username FROM users WHERE id = $1",
    [parsed.data.affiliate_user_id]
  );

  if (!targetUser) {
    return NextResponse.json(
      { error: "Affiliate user not found." },
      { status: 404 }
    );
  }

  const rateDecimal =
    parsed.data.override_pct !== null
      ? Math.round((parsed.data.override_pct / 100) * 10000) / 10000
      : null;

  await execute(
    "UPDATE users SET affiliate_rate_override = $1, updated_at = $2 WHERE id = $3",
    [rateDecimal, new Date().toISOString(), targetUser.id]
  );

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "ADMIN_AFFILIATE_VIP_OVERRIDE_SET",
    target: targetUser.id,
    details: {
      affiliate_username: targetUser.username,
      override_pct: parsed.data.override_pct,
      override_decimal: rateDecimal,
    },
    ipAddress: ip,
  });

  return NextResponse.json({
    ok: true,
    overview: await getAdminAffiliatesOverview(),
  });
}

const RecordPayoutSchema = z.object({
  affiliate_user_id: z.string().min(3),
  tx_hash: z.string().min(16).max(140),
  notes: z.string().max(240).optional(),
  /** When the admin's figures were read: later commissions are not paid now. */
  cutoff: z.string().max(40).optional(),
  expected_amount_usd: z.number().min(0).max(10_000_000).optional(),
});

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  // Moves money or changes a safeguard: master PIN or a current 2FA code.
  const stepUpDenied = await requireAdminStepUp({
    request,
    user: guard.auth.user,
    action: "AFFILIATE_PAYOUT",
    target: "affiliate_payouts",
    ip: extractClientIp(request.headers),
  });
  if (stepUpDenied) return stepUpDenied;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = RecordPayoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide a valid affiliate_user_id and on-chain tx_hash." },
      { status: 400 }
    );
  }

  const ip = extractClientIp(request.headers);
  const res = await recordAdminAffiliateBatchPayout({
    affiliateUserId: parsed.data.affiliate_user_id,
    txHash: parsed.data.tx_hash,
    notes: parsed.data.notes,
    cutoffIso: parsed.data.cutoff,
    expectedAmountUsd: parsed.data.expected_amount_usd,
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    ipAddress: ip,
  });

  if (!res.ok) {
    return NextResponse.json(
      { error: res.error, code: res.code },
      { status: 400 }
    );
  }

  return NextResponse.json({
    ok: true,
    payout_id: res.payoutId,
    amount_usd: res.amountUsd,
    settled_count: res.settledCount,
    overview: await getAdminAffiliatesOverview(),
  });
}
