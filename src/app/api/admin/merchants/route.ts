import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
  logAdminAudit,
  logSecurityEvent,
  queryOne,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { requireAdminStepUp } from "@/lib/admin-step-up";
import { extractClientIp, sanitizePlainText } from "@/lib/security";
import { checkStatusChange, merchantAuditTarget } from "@/lib/admin-merchant-detail";
import { logMerchantTimelineEvent } from "@/app/admin/merchants/_lib/merchant-mutations";

const MerchantModerationSchema = z.object({
  user_id: z.string().min(4),
  is_verified: z.boolean().optional(),
  status: z.enum(["active", "banned"]).optional(),
  /** Kept in the admin audit log. */
  reason: z.string().trim().max(500).optional(),
});

/**
 * Verify or ban an account from the Merchants table of the control center.
 * Needs the master PIN or a current 2FA code, never bans a super admin or the
 * caller, and records the change in the admin audit log (with the reason) and
 * on the merchant's own security timeline.
 */
export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = MerchantModerationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid moderation payload." },
      { status: 400 }
    );
  }

  const target = await queryOne<{
    id: string;
    username: string;
    role: string;
    status: "active" | "banned";
    is_verified: number;
    two_fa_enabled: number;
  }>(
    "SELECT id, username, role, status, is_verified, two_fa_enabled FROM users WHERE id = $1",
    [parsed.data.user_id]
  );

  if (!target) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  const nextStatus = parsed.data.status ?? target.status;
  if (nextStatus !== target.status) {
    const refusal = checkStatusChange({
      actorUserId: guard.auth.user.id,
      target,
      nextStatus,
    });
    if (refusal) {
      return NextResponse.json({ error: refusal.message }, { status: refusal.status });
    }
  }

  const ip = extractClientIp(request.headers);
  const stepUpDenied = await requireAdminStepUp({
    request,
    body,
    user: guard.auth.user,
    action: "MODERATE_MERCHANT",
    target: merchantAuditTarget(target.username, target.id),
    ip,
  });
  if (stepUpDenied) return stepUpDenied;

  const previousVerified = Number(target.is_verified) === 1;
  const nextVerified =
    parsed.data.is_verified !== undefined ? parsed.data.is_verified : previousVerified;
  const reason = parsed.data.reason ? sanitizePlainText(parsed.data.reason, 500) : undefined;

  await execute(
    "UPDATE users SET is_verified = $1, status = $2, updated_at = $3 WHERE id = $4",
    [nextVerified ? 1 : 0, nextStatus, new Date().toISOString(), target.id]
  );

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "MODERATE_MERCHANT",
    target: merchantAuditTarget(target.username, target.id),
    details: {
      status: nextStatus,
      is_verified: nextVerified,
      previous_status: target.status,
      previous_is_verified: previousVerified,
      reason,
    },
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_USER_MODERATION",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: nextStatus === "banned" ? "critical" : "info",
    details: `Moderated merchant "${target.username}": status=${nextStatus}, verified=${nextVerified}.`,
  });

  // The same change on the merchant's own timeline.
  if (nextStatus !== target.status) {
    await logMerchantTimelineEvent({
      userId: target.id,
      event: nextStatus === "banned" ? "banned" : "reinstated",
      severity: nextStatus === "banned" ? "critical" : "warning",
    });
  }
  if (nextVerified !== previousVerified) {
    await logMerchantTimelineEvent({
      userId: target.id,
      event: nextVerified ? "verified" : "unverified",
      severity: "info",
    });
  }

  return NextResponse.json({ updated: true });
}
