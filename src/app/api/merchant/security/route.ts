import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, execute, logSecurityEvent } from "@/lib/db";
import {
  getAuthenticatedUser,
  issueOtpChallenge,
  verifyOtpChallenge,
} from "@/lib/auth-server";
import { extractClientIp } from "@/lib/security";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { listRecentTelegramChats } from "@/lib/telegram-hub";
import { evaluateSuperAdminAccess } from "@/lib/admin-access";
import {
  accountSecurityNoticeLines,
  sendAccountSecurityNotice,
} from "@/app/api/merchant/account/security-notice";

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // The bot's recent chats belong to everyone who messaged it. Only the platform
  // operator may list them, with the console fully unlocked (2FA and master
  // PIN), the same bar as every other admin tool; a merchant enters their own
  // chat id.
  const recentChats =
    evaluateSuperAdminAccess(auth) === null ? await listRecentTelegramChats() : [];
  const runtime = await getRuntimeConfig();

  return NextResponse.json({
    two_fa_enabled: Number(auth.user.two_fa_enabled) === 1,
    telegram_chat_id: auth.user.telegram_chat_id,
    has_bot_token: Boolean(runtime.telegramBotToken),
    recent_telegram_chats: recentChats,
  });
}

const SecurityActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("request_enable_otp"),
    telegram_chat_id: z.string().max(64).optional().or(z.literal("")),
    /** Required when 2FA is already enabled: a code from the current factor. */
    current_code: z.string().regex(/^\d{6}$/).optional().or(z.literal("")),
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
  const twoFaAlreadyEnabled = Number(auth.user.two_fa_enabled) === 1;
  const isEnrollmentAction =
    parsed.data.action === "request_enable_otp" ||
    parsed.data.action === "confirm_enable_2fa";

  // Super Admin 2FA lives in /admin (Security tab) behind the master PIN. This
  // merchant-level route must not be able to change which chat receives an
  // administrator's codes.
  if (isEnrollmentAction && auth.user.role === "super_admin") {
    return NextResponse.json(
      {
        error:
          "Super Admin 2FA is managed in the Admin Control Center (Security tab).",
      },
      { status: 403 }
    );
  }

  if (
    parsed.data.action === "request_enable_otp" ||
    parsed.data.action === "request_wallet_lock_otp"
  ) {
    const rl = await checkRateLimit(
      `sec_otp_issue:${auth.user.id}`,
      10,
      15 * 60_000
    );
    if (!rl.allowed) {
      return NextResponse.json(
        { error: "Too many verification codes requested. Wait 15 minutes." },
        { status: 429 }
      );
    }
  }

  if (parsed.data.action === "request_enable_otp") {
    // No chat typed in: the code goes to the chat already connected for
    // notifications (the one confirm_enable_2fa then binds).
    const chatId =
      parsed.data.telegram_chat_id?.trim() ||
      (auth.user.telegram_chat_id || "").trim() ||
      null;

    // Changing where codes are delivered is as sensitive as disabling 2FA: a
    // session alone must not be enough once 2FA is on. The current factor has
    // to be proven first (code from `request_wallet_lock_otp`).
    if (twoFaAlreadyEnabled) {
      const currentCode = parsed.data.current_code?.trim() || "";
      if (!currentCode) {
        return NextResponse.json(
          {
            error:
              "2FA is already enabled. Request a Wallet-Lock code on your current 2FA channel and enter it to change the Telegram chat.",
            code: "CURRENT_FACTOR_REQUIRED",
          },
          { status: 403 }
        );
      }
      const currentFactor = await verifyOtpChallenge({
        userId: auth.user.id,
        purpose: "wallet_lock",
        code: currentCode,
      });
      if (!currentFactor.valid) {
        await logSecurityEvent({
          userId: auth.user.id,
          eventType: "USER_2FA_REBIND_REJECTED",
          ipAddress: ip,
          userAgent: request.headers.get("user-agent"),
          severity: "warning",
          details:
            "Rejected 2FA Telegram chat change: current-factor code was invalid.",
        });
        return NextResponse.json(
          { error: currentFactor.error || "Invalid current 2FA code." },
          { status: 403 }
        );
      }
    }

    const challenge = await issueOtpChallenge({
      user: auth.user,
      purpose: "enable_2fa",
      overrideTelegramChatId: chatId,
      metadata: {
        telegram_chat_id: chatId,
        current_factor_verified: twoFaAlreadyEnabled,
      },
    });

    if (!challenge.deliveredTelegram && process.env.NODE_ENV === "production") {
      return NextResponse.json(
        {
          error:
            "The code could not be sent: enter the Telegram chat ID that should receive it, or connect Telegram under Notifications first.",
        },
        { status: 400 }
      );
    }
    return NextResponse.json({
      challenge_id: challenge.challengeId,
      delivered_telegram: challenge.deliveredTelegram,
      logged_console: challenge.loggedConsole,
      message: challenge.deliveredTelegram
        ? "6-digit code sent to your Telegram chat."
        : "6-digit code printed to the development server console.",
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

    // When 2FA was already on, the challenge must have been issued after the
    // current factor was proven (see `request_enable_otp`).
    if (twoFaAlreadyEnabled && verify.metadata?.current_factor_verified !== true) {
      return NextResponse.json(
        {
          error:
            "2FA is already enabled. Start again and confirm your current 2FA code first.",
          code: "CURRENT_FACTOR_REQUIRED",
        },
        { status: 403 }
      );
    }

    // Bind the chat that actually received the code, not whatever the confirm
    // request claims.
    const metaChat = verify.metadata?.telegram_chat_id;
    const chatId =
      typeof metaChat === "string" && metaChat.trim() ? metaChat.trim() : null;

    await execute(
      "UPDATE users SET two_fa_enabled = 1, telegram_chat_id = $1, updated_at = $2 WHERE id = $3",
      [chatId, new Date().toISOString(), auth.user.id]
    );

    await logSecurityEvent({
      userId: auth.user.id,
      eventType: twoFaAlreadyEnabled ? "USER_2FA_REBOUND" : "USER_2FA_ENABLED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: twoFaAlreadyEnabled ? "warning" : "info",
      details: `${twoFaAlreadyEnabled ? "Changed 2FA delivery" : "Enabled 2FA protection"}${chatId ? ` (Telegram Chat ID: ${chatId})` : " (Local Console OTP mode)"}.`,
    });

    return NextResponse.json({ enabled: true });
  }

  if (parsed.data.action === "request_wallet_lock_otp") {
    const challenge = await issueOtpChallenge({
      user: auth.user,
      purpose: "wallet_lock",
    });
    if (!challenge.deliveredTelegram && process.env.NODE_ENV === "production") {
      return NextResponse.json(
        {
          error:
            "The code could not be sent to Telegram. Connect your Telegram chat under Notifications, then try again.",
        },
        { status: 400 }
      );
    }
    return NextResponse.json({
      challenge_id: challenge.challengeId,
      delivered_telegram: challenge.deliveredTelegram,
      logged_console: challenge.loggedConsole,
      // The same code confirms payout wallet changes, showing or rotating API
      // keys, changing the password and turning 2FA off.
      message: challenge.deliveredTelegram
        ? "A 6-digit code was sent to your Telegram chat. It works once, within 5 minutes."
        : "Wallet-lock code printed to the development server console.",
    });
  }

  if (auth.user.role === "super_admin") {
    return NextResponse.json(
      { error: "Super Admin accounts cannot disable mandatory 2FA protection." },
      { status: 403 }
    );
  }

  if (!twoFaAlreadyEnabled) {
    return NextResponse.json({ enabled: false });
  }

  const verifyDisable = await verifyOtpChallenge({
    userId: auth.user.id,
    purpose: "wallet_lock",
    code: parsed.data.code,
  });

  if (!verifyDisable.valid) {
    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "USER_2FA_DISABLE_REJECTED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "warning",
      details: `Refused turning off 2FA: ${verifyDisable.error || "the one-time code was not valid"}`,
    });
    return NextResponse.json(
      { error: verifyDisable.error || "Invalid OTP code." },
      { status: 400 }
    );
  }

  const disabledAt = new Date().toISOString();
  await execute(
    "UPDATE users SET two_fa_enabled = 0, updated_at = $1 WHERE id = $2",
    [disabledAt, auth.user.id]
  );

  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "USER_2FA_DISABLED",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: "warning",
    details: "Disabled 2FA protection on merchant account.",
  });

  sendAccountSecurityNotice(
    auth.user.id,
    accountSecurityNoticeLines({
      title: "two-factor authentication turned off",
      username: auth.user.username,
      detail: "Signing in and changing payout wallets no longer need a code.",
      ip,
      userAgent: request.headers.get("user-agent"),
      nowIso: disabledAt,
    })
  );

  return NextResponse.json({ enabled: false });
}
