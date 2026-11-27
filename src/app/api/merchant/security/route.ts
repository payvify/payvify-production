import { NextResponse } from "next/server";
import { z } from "zod";
import { execute, logSecurityEvent } from "@/lib/db";
import {
  getAuthenticatedUser,
  issueOtpChallenge,
  verifyOtpChallenge,
} from "@/lib/auth-server";
import {
  fetchTelegramRecentChats,
  extractClientIp,
} from "@/lib/security";

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const recentChats = await fetchTelegramRecentChats();
  return NextResponse.json({
    two_fa_enabled: Number(auth.user.two_fa_enabled) === 1,
    telegram_chat_id: auth.user.telegram_chat_id,
    has_bot_token: Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim()),
    recent_telegram_chats: recentChats,
  });
}

const SecurityActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("request_enable_otp"),
    telegram_chat_id: z.string().max(64).optional().or(z.literal("")),
  }),
  z.object({
    action: z.literal("confirm_enable_2fa"),
    code: z.string().regex(/^\d{6}$/),
    telegram_chat_id: z.string().max(64).optional().or(z.literal("")),
  }),
  z.object({
    action: z.literal("request_wallet_lock_otp"),
  }),
  z.object({
    action: z.literal("disable_2fa"),
    code: z.string().regex(/^\d{6}$/),
  }),
]);

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = SecurityActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid security action parameters." },
      { status: 400 }
    );
  }

  const ip = extractClientIp(request.headers);

  if (parsed.data.action === "request_enable_otp") {
    const chatId = parsed.data.telegram_chat_id?.trim() || null;
    const challenge = await issueOtpChallenge({
      user: auth.user,
      purpose: "enable_2fa",
      overrideTelegramChatId: chatId,
      metadata: { telegram_chat_id: chatId },
    });

    return NextResponse.json({
      challenge_id: challenge.challengeId,
      delivered_telegram: challenge.deliveredTelegram,
      logged_console: challenge.loggedConsole,
      message: challenge.deliveredTelegram
        ? "6-digit code sent to Telegram and local server console."
        : "6-digit code printed to local server console ([LOCAL 2FA OTP]).",
    });
  }

  if (parsed.data.action === "confirm_enable_2fa") {
    const verify = await verifyOtpChallenge({
      userId: auth.user.id,
      purpose: "enable_2fa",
      code: parsed.data.code,
    });

    if (!verify.valid) {
      return NextResponse.json(
        { error: verify.error || "Invalid OTP code." },
        { status: 400 }
      );
    }

    const chatId = parsed.data.telegram_chat_id?.trim() || null;
    await execute(
      "UPDATE users SET two_fa_enabled = 1, telegram_chat_id = $1, updated_at = $2 WHERE id = $3",
      [chatId, new Date().toISOString(), auth.user.id]
    );

    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "USER_2FA_ENABLED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "info",
      details: `Enabled 2FA protection${chatId ? ` (Telegram Chat ID: ${chatId})` : " (Local Console OTP mode)"}.`,
    });

    return NextResponse.json({ enabled: true });
  }

  if (parsed.data.action === "request_wallet_lock_otp") {
    const challenge = await issueOtpChallenge({
      user: auth.user,
      purpose: "wallet_lock",
    });
    return NextResponse.json({
      challenge_id: challenge.challengeId,
      delivered_telegram: challenge.deliveredTelegram,
      logged_console: challenge.loggedConsole,
      message: challenge.deliveredTelegram
        ? "Wallet-Lock 6-digit OTP sent to Telegram (and local console)."
        : "Wallet-Lock 6-digit OTP printed to local server console ([LOCAL 2FA OTP]).",
    });
  }

  if (auth.user.role === "super_admin") {
    return NextResponse.json(
      { error: "Super Admin accounts cannot disable mandatory 2FA protection." },
      { status: 403 }
    );
  }

  const verifyDisable = await verifyOtpChallenge({
    userId: auth.user.id,
    purpose: "wallet_lock",
    code: parsed.data.code,
  });

  if (!verifyDisable.valid) {
    return NextResponse.json(
      { error: verifyDisable.error || "Invalid OTP code." },
      { status: 400 }
    );
  }

  await execute(
    "UPDATE users SET two_fa_enabled = 0, updated_at = $1 WHERE id = $2",
    [new Date().toISOString(), auth.user.id]
  );

  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "USER_2FA_DISABLED",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: "warning",
    details: "Disabled 2FA protection on merchant account.",
  });

  return NextResponse.json({ enabled: false });
}
