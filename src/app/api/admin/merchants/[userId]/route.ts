import { NextResponse } from "next/server";
import { checkRateLimit, logAdminAudit, queryOne } from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { requireAdminStepUp } from "@/lib/admin-step-up";
import { decryptAesGcm, extractClientIp, sanitizePlainText } from "@/lib/security";
import { getFeeBalanceForUser, recordFeeAdjustment } from "@/lib/fee-ledger-store";
import { getRuntimeConfig } from "@/lib/runtime-config";
import {
  MERCHANT_ACTION_AUDIT,
  MERCHANT_PROFILE_EXPORT_AUDIT,
  MerchantActionSchema,
  actionNeedsStepUp,
  checkMerchantActionAllowed,
  describeActionError,
  feeLimitAuditDetails,
  isFeeLimitKnown,
  merchantAuditTarget,
  roundLimitUsd,
  storeAuditTarget,
} from "@/lib/admin-merchant-detail";
import { isPlausibleUserId, loadMerchantDetail } from "@/app/admin/merchants/_lib/detail-data";
import {
  applyAccountStatus,
  applyAccountVerified,
  applyApiKeyRotation,
  applyDirectSettlementPermission,
  applyFeeBalanceLimit,
  applyTwoFaReset,
  applyWebhookSecretRotation,
  findStore,
  logMerchantTimelineEvent,
  type StoreOwnerRow,
} from "@/app/admin/merchants/_lib/merchant-mutations";

/**
 * One merchant account, for the super admin.
 *
 * GET  exports everything the detail page shows as JSON, without any secret
 *      (?format=json makes it a download). Audited.
 * POST runs one action {action, reason?, ...}: set_status, set_verified,
 *      reset_2fa, rotate_api_key, rotate_webhook_secret, set_direct_settlement,
 *      adjust_fee_balance, set_fee_balance_limit, add_note, reveal_email.
 *      Every action except add_note needs the master PIN or a current 2FA
 *      code (requireAdminStepUp). Every action is written to the admin audit
 *      log with its reason, and every change also to the merchant's own
 *      security timeline.
 */

export const dynamic = "force-dynamic";

type RouteParams = { params: Promise<{ userId: string }> };

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: Record<string, unknown>, status = 200): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

interface TargetAccountRow {
  id: string;
  username: string;
  role: string;
  status: string;
  is_verified: number;
  two_fa_enabled: number;
  email_encrypted: string | null;
}

export async function GET(request: Request, { params }: RouteParams) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const { userId } = await params;
  if (!isPlausibleUserId(userId)) return json({ error: "Account not found." }, 404);

  const limit = await checkRateLimit(`admin_merchant_export:${guard.auth.user.id}`, 30, 10 * 60_000);
  if (!limit.allowed) {
    return json({ error: "Too many exports. Wait a few minutes and try again." }, 429);
  }

  let detail: Awaited<ReturnType<typeof loadMerchantDetail>> = null;
  try {
    detail = await loadMerchantDetail(userId, {
      invoiceLimit: 1000,
      ledgerLimit: 20_000,
      securityLimit: 2000,
      webhookLimit: 500,
    });
  } catch (err) {
    console.error("[Payvify Admin] Merchant export failed:", err instanceof Error ? err.message : err);
    return json({ error: "The account could not be read just now. Try again." }, 500);
  }
  if (!detail) return json({ error: "Account not found." }, 404);

  const url = new URL(request.url);
  const asDownload = url.searchParams.get("format") === "json";
  const ip = extractClientIp(request.headers);

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: MERCHANT_PROFILE_EXPORT_AUDIT,
    target: merchantAuditTarget(detail.account.username, detail.account.id),
    details: {
      download: asDownload,
      stores: detail.stores.length,
      invoices: detail.invoices.rows.length,
      fee_ledger_entries: detail.feeLedger.entries.length,
      security_events: detail.security.timeline.length,
    },
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
  });

  // When the account's own limit could not be read, the export says so instead
  // of presenting the platform default as the limit in force.
  const feeLimitKnown = isFeeLimitKnown(detail);
  const payload = {
    export_notice:
      "Merchant profile for support and compliance. No password or key hashes, API keys, webhook secrets or signatures, visitor hashes or IP hashes are included; the email address is masked (reveal it on the page, which is audited).",
    exported_at: detail.generatedAt,
    exported_by: guard.auth.user.username,
    fee_balance_limit: {
      known: feeLimitKnown,
      limit_usd: feeLimitKnown ? detail.kpis.feeLimitUsd : null,
      source: feeLimitKnown ? detail.kpis.feeLimitSource : null,
      platform_default_usd: detail.kpis.feeLimitDefaultUsd,
      balance_usd: detail.kpis.feeBalanceUsd,
      at_limit: feeLimitKnown ? detail.kpis.feeBalanceAtLimit : null,
    },
    limits: {
      invoices: "latest 1,000",
      fee_ledger: "latest 20,000 entries",
      security_events: "latest 2,000",
      webhook_deliveries: "latest 500",
    },
    profile: detail,
  };

  const headers: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    ...NO_STORE,
  };
  if (asDownload) {
    const safeName = detail.account.username.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 40) || "account";
    headers["Content-Disposition"] =
      `attachment; filename="payvify-merchant-${safeName}-${detail.generatedAt.slice(0, 10)}.json"`;
  }
  return new NextResponse(JSON.stringify(payload, null, 2), { status: 200, headers });
}

export async function POST(request: Request, { params }: RouteParams) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  const admin = guard.auth.user;
  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");

  const { userId } = await params;
  if (!isPlausibleUserId(userId)) return json({ error: "Account not found." }, 404);

  // Defence in depth next to the SameSite session cookie: a cross-site form
  // cannot send application/json without a CORS preflight.
  if (!(request.headers.get("content-type") || "").toLowerCase().includes("application/json")) {
    return json({ error: "Send the action as JSON." }, 415);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid JSON" }, 400);
  }

  const parsed = MerchantActionSchema.safeParse(body);
  if (!parsed.success) {
    return json({ error: describeActionError(parsed.error.issues) }, 400);
  }
  const input = parsed.data;

  const limit = await checkRateLimit(`admin_merchant_action:${admin.id}`, 60, 10 * 60_000);
  if (!limit.allowed) {
    return json({ error: "Too many admin actions in a short time. Wait a few minutes and try again." }, 429);
  }
  if (input.action === "reveal_email") {
    const revealLimit = await checkRateLimit(`admin_reveal_email:${admin.id}`, 20, 60 * 60_000);
    if (!revealLimit.allowed) {
      return json({ error: "Too many email reveals this hour. Try again later." }, 429);
    }
  }

  const target = await queryOne<TargetAccountRow>(
    "SELECT id, username, role, status, is_verified, two_fa_enabled, email_encrypted FROM users WHERE id = $1",
    [userId]
  );
  if (!target) return json({ error: "Account not found." }, 404);

  const refusal = checkMerchantActionAllowed(input, admin.id, target);
  if (refusal) return json({ error: refusal.message }, refusal.status);

  let store: StoreOwnerRow | null = null;
  if (
    input.action === "rotate_api_key" ||
    input.action === "rotate_webhook_secret" ||
    input.action === "set_direct_settlement"
  ) {
    store = await findStore(input.store_id, target.id);
    if (!store) return json({ error: "That store does not belong to this account." }, 404);
  }

  const accountTarget = merchantAuditTarget(target.username, target.id);
  const auditAction = MERCHANT_ACTION_AUDIT[input.action];

  if (actionNeedsStepUp(input.action)) {
    const denied = await requireAdminStepUp({
      request,
      body,
      user: admin,
      action: auditAction,
      target: store ? storeAuditTarget(store.name, store.id) : accountTarget,
      ip,
    });
    if (denied) return denied;
  }

  const audit = (auditTarget: string, details: Record<string, unknown>) =>
    logAdminAudit({
      adminUserId: admin.id,
      adminUsername: admin.username,
      action: auditAction,
      target: auditTarget,
      details,
      ipAddress: ip,
      userAgent,
    });
  const reason =
    "reason" in input && typeof input.reason === "string" && input.reason
      ? sanitizePlainText(input.reason, 500)
      : undefined;

  switch (input.action) {
    case "set_status": {
      if (target.status === input.status) {
        return json({ ok: true, changed: false, status: target.status });
      }
      await applyAccountStatus(target.id, input.status);
      await audit(accountTarget, { from: target.status, to: input.status, reason });
      await logMerchantTimelineEvent({
        userId: target.id,
        event: input.status === "banned" ? "banned" : "reinstated",
        severity: input.status === "banned" ? "critical" : "warning",
      });
      return json({ ok: true, changed: true, status: input.status });
    }

    case "set_verified": {
      const before = Number(target.is_verified) === 1;
      if (before === input.is_verified) {
        return json({ ok: true, changed: false, is_verified: before });
      }
      await applyAccountVerified(target.id, input.is_verified);
      await audit(accountTarget, { from: before, to: input.is_verified, reason });
      await logMerchantTimelineEvent({
        userId: target.id,
        event: input.is_verified ? "verified" : "unverified",
        severity: "info",
      });
      return json({ ok: true, changed: true, is_verified: input.is_verified });
    }

    case "reset_2fa": {
      const changed = await applyTwoFaReset(target.id);
      if (!changed) return json({ error: "2FA is already off for this account." }, 409);
      await audit(accountTarget, { two_fa_enabled_before: true, two_fa_enabled_after: false, reason });
      await logMerchantTimelineEvent({ userId: target.id, event: "twoFaReset", severity: "critical" });
      return json({ ok: true, changed: true });
    }

    case "rotate_api_key": {
      const owned = store as StoreOwnerRow;
      const rotated = await applyApiKeyRotation(owned.id, target.id);
      if (!rotated) return json({ error: "That store does not belong to this account." }, 404);
      await audit(storeAuditTarget(owned.name, owned.id), { account: accountTarget, reason });
      await logMerchantTimelineEvent({
        userId: target.id,
        event: "apiKeyRotated",
        severity: "warning",
        context: { storeName: owned.name, storeId: owned.id },
      });
      // Only the display prefix: the key itself is shown to its owner only.
      return json({ ok: true, changed: true, api_key_prefix: rotated.prefix });
    }

    case "rotate_webhook_secret": {
      const owned = store as StoreOwnerRow;
      const rotated = await applyWebhookSecretRotation(owned.id, target.id);
      if (!rotated) return json({ error: "That store does not belong to this account." }, 404);
      await audit(storeAuditTarget(owned.name, owned.id), { account: accountTarget, reason });
      await logMerchantTimelineEvent({
        userId: target.id,
        event: "webhookSecretRotated",
        severity: "warning",
        context: { storeName: owned.name, storeId: owned.id },
      });
      return json({ ok: true, changed: true });
    }

    case "set_direct_settlement": {
      const owned = store as StoreOwnerRow;
      const before = Number(owned.allow_direct_settlement) === 1;
      await applyDirectSettlementPermission(owned.id, input.allow_direct_settlement);
      await audit(storeAuditTarget(owned.name, owned.id), {
        allow_direct_settlement: input.allow_direct_settlement,
        previous: before,
        account: accountTarget,
        reason,
      });
      if (before !== input.allow_direct_settlement) {
        await logMerchantTimelineEvent({
          userId: target.id,
          event: "directSettlement",
          severity: "info",
          context: { storeName: owned.name, storeId: owned.id, allowed: input.allow_direct_settlement },
        });
      }
      return json({ ok: true, changed: before !== input.allow_direct_settlement });
    }

    case "adjust_fee_balance": {
      const amount = Math.round(input.amount_usd * 1_000_000) / 1_000_000;
      const note = sanitizePlainText(input.note, 240);
      if (amount === 0) return json({ error: "Give a non-zero amount." }, 400);
      if (note.length < 3) return json({ error: "Give a note (at least 3 characters)." }, 400);
      await recordFeeAdjustment({ userId: target.id, amountUsd: amount, note });
      await audit(accountTarget, { amount_usd: amount, note });
      await logMerchantTimelineEvent({
        userId: target.id,
        event: "feeAdjusted",
        severity: "info",
        context: { amountUsd: amount },
      });
      const state = await getFeeBalanceForUser(target.id);
      return json({
        ok: true,
        changed: true,
        balance_usd: state.balanceUsd,
        blocked: state.blocked,
        limit_usd: state.limitUsd,
      });
    }

    case "set_fee_balance_limit": {
      const next = input.limit_usd === null ? null : roundLimitUsd(input.limit_usd);
      const applied = await applyFeeBalanceLimit(target.id, next);
      if (applied.changed) {
        // The change is made: it goes on record even if the platform default cannot be read.
        let platformDefaultUsd: number | null = null;
        try {
          platformDefaultUsd = (await getRuntimeConfig()).feeBalanceLimitUsd;
        } catch {
          platformDefaultUsd = null;
        }
        await audit(
          accountTarget,
          feeLimitAuditDetails({ before: applied.previous, after: next, platformDefaultUsd, reason })
        );
        await logMerchantTimelineEvent({
          userId: target.id,
          event: "feeLimitChanged",
          severity: "info",
          context: { limitUsd: next },
        });
      }
      // What the invoice gate now applies to this account. The change is already
      // saved and audited, so a failed read only leaves these figures out.
      let state: Awaited<ReturnType<typeof getFeeBalanceForUser>> | null = null;
      try {
        state = await getFeeBalanceForUser(target.id);
      } catch (err) {
        console.error("[Payvify Admin] Fee balance read after a limit change failed:", err instanceof Error ? err.message : err);
      }
      return json({
        ok: true,
        changed: applied.changed,
        ...(state
          ? {
              limit_usd: state.limitUsd,
              limit_source: state.limitSource,
              balance_usd: state.balanceUsd,
              blocked: state.blocked,
            }
          : {}),
      });
    }

    case "add_note": {
      const note = sanitizePlainText(input.note, 2000);
      if (note.length < 3) return json({ error: "Write the note (at least 3 characters)." }, 400);
      // The audit row stores at most 4,000 characters of JSON; a longer one would be cut.
      if (JSON.stringify({ note }).length > 3900) {
        return json({ error: "This note is too long to store. Shorten it or split it in two." }, 400);
      }
      // Internal notes stay in the admin audit log only: they are not written
      // to the merchant's own security timeline, which the merchant may see.
      await audit(accountTarget, { note });
      return json({ ok: true, changed: true });
    }

    case "reveal_email": {
      if (!target.email_encrypted) {
        return json({ error: "No email address is on file for this account." }, 404);
      }
      let email = "";
      try {
        email = decryptAesGcm(target.email_encrypted).trim();
      } catch {
        return json({ error: "The stored email address could not be decrypted." }, 500);
      }
      if (!email) return json({ error: "No email address is on file for this account." }, 404);
      // The address itself is never written to a log.
      await audit(accountTarget, { reason });
      await logMerchantTimelineEvent({ userId: target.id, event: "emailRevealed", severity: "warning" });
      return json({ ok: true, email });
    }

    default:
      return json({ error: "Unknown action." }, 400);
  }
}
