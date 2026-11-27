import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, logAdminAudit, logSecurityEvent } from "@/lib/db";
import { getAuthenticatedUser, issueOtpChallenge } from "@/lib/auth-server";
import {
  getAdminMasterPin,
  timingSafeEqualStrings,
  createSessionToken,
  SESSION_COOKIE_NAME,
  extractClientIp,
} from "@/lib/security";
import { getAdmin2FaRecord, verifyUser2FaFactor } from "@/lib/totp";
import { sendAdminTelegramAlert } from "@/lib/runtime-config";

const UnlockSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("request_admin_otp"),
  }),
  z.object({
    action: z.literal("unlock"),
    master_pin: z.string().min(4).max(64),
    otp_code: z.string().optional(),
  }),
]);

export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");
  const rl = await checkRateLimit(`admin_unlock:${ip}`, 10, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Admin PIN rate limit exceeded. Wait 15 minutes." },
      { status: 429 }
    );
  }

  const auth = await getAuthenticatedUser();
  if (!auth || auth.user.role !== "super_admin") {
    return NextResponse.json(
      { error: "Super Admin privileges required." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = UnlockSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid unlock request." },
      { status: 400 }
    );
  }

  const admin2Fa = await getAdmin2FaRecord(auth.user.id);

  if (parsed.data.action === "request_admin_otp") {
    const challenge = await issueOtpChallenge({
      user: auth.user,
      purpose: "admin_gate",
      overrideTelegramChatId: admin2Fa?.telegram_chat_id || undefined,
    });
    return NextResponse.json({
      challenge_id: challenge.challengeId,
      delivered_telegram: challenge.deliveredTelegram,
      message: challenge.deliveredTelegram
        ? "6-digit Admin Gate OTP dispatched via Telegram."
        : "Telegram Bot not paired yet; use your Authenticator app, Recovery Code, or configure Telegram in /admin?tab=integrations.",
    });
  }

  const expectedPin = getAdminMasterPin();
  const pinMatches = timingSafeEqualStrings(
    parsed.data.master_pin.trim(),
    expectedPin
  );

  if (!pinMatches) {
    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "ADMIN_MASTER_PIN_FAILED",
      ipAddress: ip,
      userAgent,
      severity: "critical",
      details: `Failed ADMIN_MASTER_PIN verification by "${auth.user.username}".`,
    });
    await logAdminAudit({
      adminUserId: auth.user.id,
      adminUsername: auth.user.username,
      action: "ADMIN_PIN_FAILED",
      target: "admin_unlock",
      details: { status: "rejected" },
      ipAddress: ip,
      userAgent,
    });
    return NextResponse.json(
      { error: "Invalid ADMIN_MASTER_PIN." },
      { status: 401 }
    );
  }

  const twoFaRequiredOnAccount =
    Number(auth.user.two_fa_enabled) === 1 ||
    (Boolean(admin2Fa) && admin2Fa!.active_mode !== "none");

  let verifiedMethod = "session_existing";
  if (twoFaRequiredOnAccount && !auth.session.twoFaVerified) {
    if (!parsed.data.otp_code) {
      return NextResponse.json(
        {
          error:
            "Active 2FA session not yet verified. Enter your 6-digit Authenticator / Telegram code or single-use Recovery Code.",
          requires_otp: true,
        },
        { status: 403 }
      );
    }

    const factorRes = await verifyUser2FaFactor({
      user: auth.user,
      code: parsed.data.otp_code,
      purpose: "admin_gate",
    });

    if (!factorRes.valid) {
      await logAdminAudit({
        adminUserId: auth.user.id,
        adminUsername: auth.user.username,
        action: "ADMIN_UNLOCK_2FA_FAILED",
        target: "admin_unlock",
        details: { reason: factorRes.error || "invalid_code" },
        ipAddress: ip,
        userAgent,
      });
      return NextResponse.json(
        { error: factorRes.error || "Invalid 2FA or recovery code." },
        { status: 401 }
      );
    }
    verifiedMethod = factorRes.method || "2fa";
  }

  const elevatedToken = await createSessionToken(
    {
      sub: auth.user.id,
      username: auth.user.username,
      role: "super_admin",
      twoFaVerified: true,
      adminPinVerified: true,
    },
    "8h"
  );

  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "ADMIN_CONSOLE_UNLOCKED",
    ipAddress: ip,
    userAgent,
    severity: "critical",
    details: `Super Admin "${auth.user.username}" unlocked /admin Control Center.`,
  });

  await logAdminAudit({
    adminUserId: auth.user.id,
    adminUsername: auth.user.username,
    action: "ADMIN_CONSOLE_UNLOCKED",
    target: "admin_unlock",
    details: { two_fa_method: verifiedMethod },
    ipAddress: ip,
    userAgent,
  });

  void sendAdminTelegramAlert("adminLogin", [
    `Super Admin Console Unlocked: ${auth.user.username}`,
    `IP: ${ip}`,
  ]);

  const isSecureOrigin =
    request.url.startsWith("https://") ||
    request.headers.get("x-forwarded-proto") === "https";

  const res = NextResponse.json({ unlocked: true });
  res.cookies.set(SESSION_COOKIE_NAME, elevatedToken, {
    httpOnly: true,
    sameSite: "lax",
    secure: isSecureOrigin,
    path: "/",
    maxAge: 60 * 60 * 8,
  });

  return res;
}
