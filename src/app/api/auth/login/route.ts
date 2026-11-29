import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  logAdminAudit,
  logSecurityEvent,
  queryOne,
  type UserRow,
} from "@/lib/db";
import {
  verifyPassword,
  sha256Hex,
  timingSafeEqualStrings,
  createSessionToken,
  createTwoFaPendingToken,
  SESSION_COOKIE_NAME,
  TWO_FA_PENDING_COOKIE_NAME,
  TWO_FA_PENDING_MAX_AGE_SECONDS,
  extractClientIp,
} from "@/lib/security";
import { issueOtpChallenge } from "@/lib/auth-server";
import { getAdmin2FaRecord } from "@/lib/totp";
import {
  getRuntimeConfig,
  sendAdminTelegramAlert,
} from "@/lib/runtime-config";
import { deferTask } from "@/lib/defer";
import { isNewLoginIp, notifyLoginFromNewIp } from "@/lib/telegram-notify";

const LoginSchema = z.object({
  username: z.string().min(1, "Username is required").max(60),
  password: z.string().min(1, "Password is required").max(128),
  personal_api_key: z
    .string()
    .min(20, "Personal Access API Key (pvf_user_...) is required")
    .max(200),
});

/**
 * Attaches proof that the password and Personal Access Key step succeeded for
 * this user. `/api/auth/verify-2fa` refuses to check a code without it.
 */
async function withTwoFaPendingCookie(
  response: NextResponse,
  userId: string,
  request: Request
): Promise<NextResponse> {
  const isSecureOrigin =
    request.url.startsWith("https://") ||
    request.headers.get("x-forwarded-proto") === "https";

  response.cookies.set(
    TWO_FA_PENDING_COOKIE_NAME,
    await createTwoFaPendingToken(userId),
    {
      httpOnly: true,
      sameSite: "strict",
      secure: isSecureOrigin,
      path: "/api/auth",
      maxAge: TWO_FA_PENDING_MAX_AGE_SECONDS,
    }
  );
  return response;
}

export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");
  const rl = await checkRateLimit(`auth_login:${ip}`, 12, 10 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many login attempts. Please wait 10 minutes." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = LoginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Provide username, password, and Personal Access API Key." },
      { status: 400 }
    );
  }

  const user = await queryOne<UserRow>(
    "SELECT * FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1",
    [parsed.data.username.trim()]
  );

  if (!user) {
    await logSecurityEvent({
      eventType: "LOGIN_FAILED_UNKNOWN_USER",
      ipAddress: ip,
      userAgent,
      severity: "warning",
      details: `Failed login for unknown username "${parsed.data.username.trim()}".`,
    });
    return NextResponse.json(
      { error: "Invalid credentials or Personal Access API Key." },
      { status: 401 }
    );
  }

  if (user.status !== "active") {
    await logSecurityEvent({
      userId: user.id,
      eventType: "LOGIN_BLOCKED_BANNED",
      ipAddress: ip,
      userAgent,
      severity: "critical",
      details: `Suspended account "${user.username}" attempted login.`,
    });
    return NextResponse.json(
      { error: "This merchant account has been suspended." },
      { status: 403 }
    );
  }

  const passwordValid = await verifyPassword(
    parsed.data.password,
    user.password_hash
  );
  const submittedKeyHash = sha256Hex(parsed.data.personal_api_key.trim());
  const keyValid = timingSafeEqualStrings(
    submittedKeyHash,
    user.personal_key_hash
  );

  if (!passwordValid || !keyValid) {
    await logSecurityEvent({
      userId: user.id,
      eventType: "LOGIN_FAILED_BAD_CREDENTIALS",
      ipAddress: ip,
      userAgent,
      severity: "warning",
      details: `Invalid password or Personal Access Key for "${user.username}".`,
    });
    if (user.role === "super_admin") {
      await logAdminAudit({
        adminUserId: user.id,
        adminUsername: user.username,
        action: "ADMIN_LOGIN_FAILED",
        target: "auth_login",
        details: { reason: "invalid_credentials" },
        ipAddress: ip,
        userAgent,
      });
    }
    return NextResponse.json(
      { error: "Invalid credentials or Personal Access API Key." },
      { status: 401 }
    );
  }

  const admin2Fa = await getAdmin2FaRecord(user.id);
  const runtimeCfg = await getRuntimeConfig();

  const hasActiveTotpChannel =
    Boolean(admin2Fa) &&
    Number(admin2Fa!.totp_enabled) === 1 &&
    Boolean(admin2Fa!.totp_secret_encrypted);

  const resolvedTelegramToken = (
    runtimeCfg.telegramBotToken ||
    process.env.TELEGRAM_BOT_TOKEN ||
    ""
  ).trim();
  const resolvedTelegramChatId = (
    admin2Fa?.telegram_chat_id ||
    user.telegram_chat_id ||
    (user.role === "super_admin" ? runtimeCfg.telegramAdminChatId : "") ||
    ""
  ).trim();
  const hasDeliverableTelegramChannel =
    Boolean(resolvedTelegramToken) && Boolean(resolvedTelegramChatId);

  const hasEnrolledAdmin2Fa =
    Boolean(admin2Fa) &&
    admin2Fa!.active_mode !== "none" &&
    (hasActiveTotpChannel ||
      (Number(admin2Fa!.telegram_enabled) === 1 &&
        hasDeliverableTelegramChannel));

  const adminForcedUnconfigured2Fa =
    user.role === "super_admin" &&
    Number(user.two_fa_enabled) === 1 &&
    !hasActiveTotpChannel &&
    !hasDeliverableTelegramChannel;

  if (
    !adminForcedUnconfigured2Fa &&
    (hasEnrolledAdmin2Fa || Number(user.two_fa_enabled) === 1)
  ) {
    const mode =
      hasEnrolledAdmin2Fa && admin2Fa!.active_mode === "totp"
        ? "totp"
        : hasEnrolledAdmin2Fa && admin2Fa!.active_mode === "both"
          ? hasDeliverableTelegramChannel
            ? "both"
            : "totp"
          : hasActiveTotpChannel && !hasDeliverableTelegramChannel
            ? "totp"
            : "telegram";

    if (mode === "totp") {
      await logSecurityEvent({
        userId: user.id,
        eventType: "LOGIN_2FA_TOTP_CHALLENGE",
        ipAddress: ip,
        userAgent,
        severity: "info",
        details: `Prompted TOTP Authenticator 2FA for "${user.username}".`,
      });

      return withTwoFaPendingCookie(
        NextResponse.json({
          requires_2fa: true,
          two_fa_mode: "totp",
          user_id: user.id,
          challenge_id: "totp_direct",
          delivered_telegram: false,
          expires_in: 300,
        }),
        user.id,
        request
      );
    }

    const challenge = await issueOtpChallenge({
      user,
      purpose: "login",
      overrideTelegramChatId: admin2Fa?.telegram_chat_id || undefined,
    });

    await logSecurityEvent({
      userId: user.id,
      eventType: "LOGIN_2FA_CHALLENGE_ISSUED",
      ipAddress: ip,
      userAgent,
      severity: "info",
      details: `Issued 2FA login challenge for "${user.username}" (mode=${mode}, Telegram=${challenge.deliveredTelegram}).`,
    });

    return withTwoFaPendingCookie(
      NextResponse.json({
        requires_2fa: true,
        two_fa_mode: mode,
        user_id: user.id,
        challenge_id: challenge.challengeId,
        delivered_telegram: challenge.deliveredTelegram,
        expires_in: challenge.expiresInSeconds,
      }),
      user.id,
      request
    );
  }

  // When 2FA is not yet enrolled (or a super_admin has two_fa_enabled=1 without any configured
  // TOTP/Telegram delivery channel), establish a PIN-gated session so serverless lockout is impossible;
  // super_admin still must pass ADMIN_MASTER_PIN at /admin before accessing admin tools.
  const enrollmentRequired =
    user.role === "super_admin" &&
    !hasActiveTotpChannel &&
    !hasDeliverableTelegramChannel;

  const token = await createSessionToken({
    sub: user.id,
    username: user.username,
    role: user.role,
    twoFaVerified: user.role === "super_admin",
    adminPinVerified: false,
  });

  // Checked before this sign-in is recorded, so the current address is not
  // already among the known ones.
  const fromNewIp = await isNewLoginIp(user.id, ip).catch(() => false);

  await logSecurityEvent({
    userId: user.id,
    eventType: adminForcedUnconfigured2Fa
      ? "LOGIN_ADMIN_2FA_ENROLLMENT_REQUIRED"
      : "LOGIN_SUCCESS",
    ipAddress: ip,
    userAgent,
    severity: adminForcedUnconfigured2Fa ? "warning" : "info",
    details: adminForcedUnconfigured2Fa
      ? `Super Admin "${user.username}" signed in with PIN-gated 2FA enrollment required (no TOTP/Telegram channel configured yet).`
      : `Authenticated session established for "${user.username}".`,
  });

  if (user.role === "super_admin") {
    await logAdminAudit({
      adminUserId: user.id,
      adminUsername: user.username,
      action: "ADMIN_LOGIN_SUCCESS",
      target: "auth_login",
      details: {
        two_fa_enrolled: false,
        two_fa_enrollment_required: enrollmentRequired,
        pin_gate_pending: true,
      },
      ipAddress: ip,
      userAgent,
    });
    deferTask("alert-admin-login", () =>
      sendAdminTelegramAlert("adminLogin", [
        `Super Admin Sign-In: ${user.username}`,
        `IP: ${ip}${fromNewIp ? " (new address)" : ""}`,
        `2FA Enrolled: No (PIN gate pending)`,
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
    two_fa_enrollment_required: enrollmentRequired,
    redirect_to: enrollmentRequired ? "/admin?tab=security" : undefined,
  });

  response.cookies.set(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureOrigin,
    path: "/",
    maxAge: 60 * 60 * 24,
  });

  return response;
}
