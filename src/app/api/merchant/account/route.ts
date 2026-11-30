import { NextResponse } from "next/server";
import { checkRateLimit, execute, logSecurityEvent } from "@/lib/db";
import { getAuthenticatedUser, verifyOtpChallenge } from "@/lib/auth-server";
import { extractClientIp, hashPassword, verifyPassword } from "@/lib/security";
import { AccountActionSchema } from "./account-schema";
import { checkNewPassword } from "./password-policy";
import { accountSecurityNoticeLines, sendAccountSecurityNotice } from "./security-notice";

/**
 * Account settings of the signed-in user.
 *
 * POST {action: "change_password", current_password, new_password, otp_code?}
 * - the current password must be right (bcrypt, like sign-in);
 * - the new one must meet the policy in password-policy.ts;
 * - on an account with two-factor authentication (and on every Super Admin
 *   account, as for payout wallet changes) a fresh code from
 *   `request_wallet_lock_otp` (POST /api/merchant/security) is required;
 * - 5 attempts per 15 minutes per account.
 *
 * Sessions are stateless 24-hour tokens, so sessions on other devices stay
 * valid until they expire; the response and the dashboard say so.
 */

export const dynamic = "force-dynamic";

const CHANGE_PASSWORD_LIMIT = 5;
const CHANGE_PASSWORD_WINDOW_MS = 15 * 60_000;

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const user = auth.user;
  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = AccountActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid request." },
      { status: 400 }
    );
  }
  const input = parsed.data;

  // The only action today; the check keeps the next one from falling through.
  if (input.action !== "change_password") {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }

  const limiter = await checkRateLimit(
    `account_change_password:${user.id}`,
    CHANGE_PASSWORD_LIMIT,
    CHANGE_PASSWORD_WINDOW_MS
  );
  if (!limiter.allowed) {
    const retryAfter = Math.max(1, Math.ceil((limiter.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { error: "Too many password change attempts. Wait 15 minutes and try again." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  const needsCode = Number(user.two_fa_enabled) === 1 || user.role === "super_admin";
  const otpCode = (input.otp_code || "").trim();
  if (needsCode && !otpCode) {
    return NextResponse.json(
      {
        error:
          "Your account uses two-factor authentication: send a code to your Telegram chat and enter it to change the password.",
        code: "OTP_REQUIRED",
        requires_otp: true,
      },
      { status: 403 }
    );
  }

  // The policy needs no secret, so it is checked before the password is.
  const policy = checkNewPassword({
    password: input.new_password,
    username: user.username,
    currentPassword: input.current_password,
  });
  if (!policy.ok) {
    return NextResponse.json(
      {
        error: policy.problems[0].message,
        code: "WEAK_PASSWORD",
        problems: policy.problems.map((p) => ({ rule: p.rule, message: p.message })),
      },
      { status: 400 }
    );
  }

  let currentValid = false;
  try {
    currentValid = await verifyPassword(input.current_password, user.password_hash);
  } catch {
    currentValid = false;
  }
  if (!currentValid) {
    await logSecurityEvent({
      userId: user.id,
      eventType: "USER_PASSWORD_CHANGE_REJECTED",
      ipAddress: ip,
      userAgent,
      severity: "warning",
      details: "Refused a password change: the current password was not correct.",
    });
    return NextResponse.json(
      { error: "Your current password is not correct.", code: "WRONG_PASSWORD" },
      { status: 403 }
    );
  }

  if (needsCode) {
    // Checked only once the password is right, so a wrong password never
    // spends the code.
    const check = await verifyOtpChallenge({
      userId: user.id,
      purpose: "wallet_lock",
      code: otpCode,
    });
    if (!check.valid) {
      await logSecurityEvent({
        userId: user.id,
        eventType: "USER_PASSWORD_CHANGE_REJECTED",
        ipAddress: ip,
        userAgent,
        severity: "warning",
        details: `Refused a password change: ${check.error || "the one-time code was not valid"}`,
      });
      return NextResponse.json(
        { error: check.error || "The code is not valid. Send a new one and try again.", code: "OTP_INVALID" },
        { status: 403 }
      );
    }
  }

  const nextHash = await hashPassword(input.new_password);
  const nowIso = new Date().toISOString();
  // Only if the stored hash is still the one just verified: two changes sent
  // at the same moment cannot both win.
  const updated = await execute(
    "UPDATE users SET password_hash = $1, updated_at = $2 WHERE id = $3 AND password_hash = $4",
    [nextHash, nowIso, user.id, user.password_hash]
  );
  if (updated.rowCount === 0) {
    return NextResponse.json(
      { error: "Your password was changed at the same time from somewhere else. Reload the page and try again." },
      { status: 409 }
    );
  }

  await logSecurityEvent({
    userId: user.id,
    eventType: "USER_PASSWORD_CHANGED",
    ipAddress: ip,
    userAgent,
    severity: "warning",
    details:
      "Changed the account password from the dashboard. Sessions on other devices stay valid until they end (24 hours after sign-in).",
  });

  sendAccountSecurityNotice(
    user.id,
    accountSecurityNoticeLines({
      title: "password changed",
      username: user.username,
      ip,
      userAgent,
      nowIso,
    })
  );

  return NextResponse.json({
    changed: true,
    message:
      "Password changed. Use it the next time you sign in. Devices that are signed in now stay signed in until their 24-hour session ends.",
  });
}
