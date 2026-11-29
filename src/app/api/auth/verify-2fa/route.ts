import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import {
  checkRateLimit,
  isFailureLimitReached,
  logAdminAudit,
  logSecurityEvent,
  queryOne,
  recordFailedAttempt,
  type UserRow,
} from "@/lib/db";
import {
  createSessionToken,
  SESSION_COOKIE_NAME,
  TWO_FA_PENDING_COOKIE_NAME,
  extractClientIp,
  verifyTwoFaPendingToken,
} from "@/lib/security";
import {
  LOGIN_2FA_FAILURE_WINDOW_MS,
  LOGIN_2FA_MAX_FAILURES_PER_WINDOW,
  login2FaFailureKey,
  verifyUser2FaFactor,
} from "@/lib/totp";
import { sendAdminTelegramAlert } from "@/lib/runtime-config";
import { deferTask } from "@/lib/defer";
import { isNewLoginIp, notifyLoginFromNewIp } from "@/lib/telegram-notify";

const Verify2FaSchema = z.object({
  // Accepted for backwards compatibility only. The account being verified is
  // taken from the signed pending-2FA cookie, never from the request body.
  user_id: z.string().min(4).optional(),
  challenge_id: z.string().min(1).optional(),
  code: z
    .string()
    .min(6, "Enter your 6-digit 2FA code or 12-character recovery code.")
    .max(32),
});

export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");
  const rl = await checkRateLimit(`auth_2fa:${ip}`, 10, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many 2FA verification attempts. Wait 15 minutes." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = Verify2FaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          "Provide a valid 6-digit verification code or single-use recovery code.",
      },
      { status: 400 }
    );
  }

  // The second factor is only checked for an account whose password and
  // Personal Access Key were just verified by /api/auth/login.
  const cookieStore = await cookies();
  const pendingUserId = await verifyTwoFaPendingToken(
    cookieStore.get(TWO_FA_PENDING_COOKIE_NAME)?.value
  );

  if (
    !pendingUserId ||
    (parsed.data.user_id && parsed.data.user_id !== pendingUserId)
  ) {
    return NextResponse.json(
      {
        error:
          "Your sign-in step expired. Enter your username, password and Personal Access Key again.",
        code: "LOGIN_STEP_REQUIRED",
      },
      { status: 401 }
    );
  }

  const user = await queryOne<UserRow>(
    "SELECT * FROM users WHERE id = $1",
    [pendingUserId]
  );

  if (!user || user.status !== "active") {
    return NextResponse.json(
      { error: "Account unavailable." },
      { status: 403 }
    );
  }

  const failureKey = login2FaFailureKey(user.id);
  if (
    await isFailureLimitReached(failureKey, LOGIN_2FA_MAX_FAILURES_PER_WINDOW)
  ) {
    await logSecurityEvent({
      userId: user.id,
      eventType: "LOGIN_2FA_LOCKED",
      ipAddress: ip,
      userAgent,
      severity: "critical",
      details: `2FA verification temporarily locked for "${user.username}" after repeated wrong codes.`,
    });
    return NextResponse.json(
      {
        error:
          "Too many incorrect 2FA codes for this account. Wait 15 minutes before trying again.",
      },
      { status: 429 }
    );
  }

  const challengeId =
    parsed.data.challenge_id && parsed.data.challenge_id !== "totp_direct"
      ? parsed.data.challenge_id
      : undefined;

  const verification = await verifyUser2FaFactor({
    user,
    code: parsed.data.code,
    purpose: "login",
    challengeId,
  });

  if (!verification.valid) {
    await recordFailedAttempt(failureKey, LOGIN_2FA_FAILURE_WINDOW_MS);
    await logSecurityEvent({
      userId: user.id,
      eventType: "LOGIN_2FA_FAILED",
      ipAddress: ip,
      userAgent,
      severity: "warning",
      details: verification.error || "Invalid 2FA code submitted.",
    });
    if (user.role === "super_admin") {
      await logAdminAudit({
        adminUserId: user.id,
        adminUsername: user.username,
        action: "ADMIN_2FA_VERIFY_FAILED",
        target: "auth_verify_2fa",
        details: { reason: verification.error || "invalid_code" },
        ipAddress: ip,
        userAgent,
      });
    }
    return NextResponse.json(
      { error: verification.error || "Invalid 2FA code." },
      { status: 401 }
    );
  }

  const token = await createSessionToken({
    sub: user.id,
    username: user.username,
    role: user.role,
    twoFaVerified: true,
    adminPinVerified: false,
  });

  // Checked before this sign-in is recorded, so the current address is not
  // already among the known ones.
  const fromNewIp = await isNewLoginIp(user.id, ip).catch(() => false);

  await logSecurityEvent({
    userId: user.id,
    eventType: "LOGIN_2FA_VERIFIED",
    ipAddress: ip,
    userAgent,
    severity: "info",
    details: `2FA login verified for "${user.username}" via ${verification.method}.`,
  });

  if (user.role === "super_admin") {
    await logAdminAudit({
      adminUserId: user.id,
      adminUsername: user.username,
      action:
        verification.method === "recovery_code"
          ? "ADMIN_RECOVERY_CODE_USED"
          : "ADMIN_LOGIN_2FA_SUCCESS",
      target: "auth_verify_2fa",
      details: { method: verification.method },
      ipAddress: ip,
      userAgent,
    });
    deferTask("alert-admin-2fa", () =>
      sendAdminTelegramAlert("adminLogin", [
        `Super Admin 2FA Verified: ${user.username}`,
        `Method: ${verification.method}`,
        `IP: ${ip}${fromNewIp ? " (new address)" : ""}`,
      ])
    );
  }
  if (fromNewIp) {
    deferTask("alert-new-ip-login", () =>
      notifyLoginFromNewIp({ user, ip, userAgent })
    );
  }

  const isSecureOrigin =
    request.url.startsWith("https://") ||
    request.headers.get("x-forwarded-proto") === "https";

  const response = NextResponse.json({
    authenticated: true,
    username: user.username,
    role: user.role,
    method: verification.method,
  });

  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureOrigin,
    path: "/",
    maxAge: 60 * 60 * 12,
  });

  // The pending-2FA proof is single use.
  response.cookies.set(TWO_FA_PENDING_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "strict",
    secure: isSecureOrigin,
    path: "/api/auth",
    maxAge: 0,
  });

  return response;
}
