import { NextResponse } from "next/server";
import { logAdminAudit, type UserRow } from "./db";
import { verifyAdminStepUp } from "./totp";

/**
 * Step-up for admin actions that move money or weaken a safeguard: the master
 * PIN or a current 2FA code (both when requireBoth), from the request body
 * (master_pin, two_fa_code) or from the headers the admin UI sends
 * (x-payvify-step-up-pin, x-payvify-step-up-code).
 *
 * Returns the response to send when the step-up is missing or wrong, or null
 * when the action may go ahead. Failures count towards the same lockout as the
 * unlock screen (see verifyAdminStepUp).
 */
export function readStepUpCredentials(
  request: Request,
  body?: unknown
): { masterPin: string; twoFaCode: string } {
  const fields = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const fromBody = (key: string) =>
    typeof fields[key] === "string" ? (fields[key] as string).trim() : "";
  return {
    masterPin: (fromBody("master_pin") || request.headers.get("x-payvify-step-up-pin") || "").slice(0, 128),
    twoFaCode: (fromBody("two_fa_code") || request.headers.get("x-payvify-step-up-code") || "").slice(0, 32),
  };
}

export async function requireAdminStepUp(params: {
  request: Request;
  body?: unknown;
  user: UserRow;
  /** Audit action name, e.g. FEE_BALANCE_ADJUST. */
  action: string;
  target: string;
  ip: string;
  requireBoth?: boolean;
}): Promise<NextResponse | null> {
  const { masterPin, twoFaCode } = readStepUpCredentials(params.request, params.body);
  const result = await verifyAdminStepUp({
    user: params.user,
    masterPin,
    twoFaCode,
    purpose: "admin_gate",
    requireBoth: params.requireBoth,
  });
  if (result.valid) return null;
  await logAdminAudit({
    adminUserId: params.user.id,
    adminUsername: params.user.username,
    action: `${params.action}_STEP_UP_REJECTED`,
    target: params.target,
    details: { reason: result.error || "failed_step_up" },
    ipAddress: params.ip,
    userAgent: params.request.headers.get("user-agent"),
  });
  return NextResponse.json(
    {
      error: result.error || "Confirm this change with your master PIN or a current 2FA code.",
      code: "STEP_UP_REQUIRED",
    },
    { status: 403 }
  );
}
