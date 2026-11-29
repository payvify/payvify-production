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
import {
  MERCHANT_TELEGRAM_PREF_KEYS,
  buildTelegramText,
  getTelegramBotUsername,
  maskChatId,
  parseTelegramPrefs,
  sendTelegramMessage,
} from "@/lib/telegram";
import { createTelegramLink, isTelegramWebhookActive } from "@/lib/telegram-hub";

/**
 * The signed-in user's Telegram connection: status, one-click link, the
 * confirmation of a pending chat (2FA accounts), a hand-typed chat confirmed
 * with a code, notification switches, a test message and disconnecting.
 *
 * The chat stored in users.telegram_chat_id is also where two-factor codes go.
 * Nothing here moves it on a 2FA account without a code from the current chat.
 */

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const user = auth.user;
  const runtime = await getRuntimeConfig();
  const botConfigured = Boolean(runtime.telegramBotToken);
  const [botUsername, webhookActive] = await Promise.all([
    botConfigured ? getTelegramBotUsername(runtime.telegramBotToken) : Promise.resolve(null),
    isTelegramWebhookActive(),
  ]);

  return NextResponse.json({
    bot_configured: botConfigured,
    bot_username: botUsername,
    one_click_available: botConfigured && webhookActive && Boolean(botUsername),
    is_super_admin: user.role === "super_admin",
    two_fa_enabled: Number(user.two_fa_enabled) === 1,
    linked: Boolean((user.telegram_chat_id || "").trim()),
    chat_masked: maskChatId(user.telegram_chat_id),
    telegram_username: user.telegram_username || null,
    pending: user.telegram_pending_chat_id
      ? {
          chat_masked: maskChatId(user.telegram_pending_chat_id),
          telegram_username: user.telegram_pending_username || null,
          at: user.telegram_pending_at || null,
        }
      : null,
    prefs: parseTelegramPrefs(user.telegram_prefs),
  });
}

const PrefsSchema = z.object(
  Object.fromEntries(MERCHANT_TELEGRAM_PREF_KEYS.map((key) => [key, z.boolean().optional()])) as Record<
    (typeof MERCHANT_TELEGRAM_PREF_KEYS)[number],
    z.ZodOptional<z.ZodBoolean>
  >
);

const ActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("create_link") }),
  z.object({ action: z.literal("update_prefs"), prefs: PrefsSchema }),
  z.object({ action: z.literal("send_test") }),
  z.object({ action: z.literal("unlink") }),
  z.object({
    action: z.literal("confirm_pending"),
    code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
  }),
  z.object({ action: z.literal("discard_pending") }),
  z.object({
    action: z.literal("request_manual_link"),
    chat_id: z.string().regex(/^-?\d{4,20}$/, "A Telegram chat id is a number."),
  }),
  z.object({
    action: z.literal("confirm_manual_link"),
    code: z.string().regex(/^\d{6}$/, "Enter the 6-digit code."),
  }),
]);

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
  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message || "Invalid request.";
    return NextResponse.json({ error: first }, { status: 400 });
  }
  const action = parsed.data;
  const twoFa = Number(user.two_fa_enabled) === 1;
  const nowIso = new Date().toISOString();

  const limiter = await checkRateLimit(`tg_merchant:${action.action}:${user.id}`, 10, 10 * 60_000);
  if (!limiter.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Wait a few minutes and try again." },
      { status: 429 }
    );
  }

  if (action.action === "create_link") {
    if (user.role === "super_admin") {
      return NextResponse.json(
        { error: "Platform alerts for the operator are connected in Admin, Integrations." },
        { status: 400 }
      );
    }
    const link = await createTelegramLink(user, "merchant");
    if (!link.ok) {
      return NextResponse.json({ error: link.error }, { status: 400 });
    }
    return NextResponse.json({ url: link.url, expires_at: link.expiresAt });
  }

  if (action.action === "update_prefs") {
    const next = { ...parseTelegramPrefs(user.telegram_prefs) };
    for (const key of MERCHANT_TELEGRAM_PREF_KEYS) {
      const value = action.prefs[key];
      if (typeof value === "boolean") next[key] = value;
    }
    await execute("UPDATE users SET telegram_prefs = $1, updated_at = $2 WHERE id = $3", [
      JSON.stringify(next),
      nowIso,
      user.id,
    ]);
    return NextResponse.json({ updated: true, prefs: next });
  }

  if (action.action === "send_test") {
    const chatId = (user.telegram_chat_id || "").trim();
    if (!chatId) {
      return NextResponse.json({ error: "Connect a Telegram chat first." }, { status: 400 });
    }
    const runtime = await getRuntimeConfig();
    const res = await sendTelegramMessage({
      botToken: runtime.telegramBotToken,
      chatId,
      text: buildTelegramText([
        "Payvify: test message",
        `Account: ${user.username}`,
        "Notifications for this account will arrive in this chat.",
      ]),
    });
    if (!res.ok) {
      return NextResponse.json(
        {
          error: `Telegram did not deliver the message (${res.description || "unknown reason"}). Open the bot and press Start, then try again.`,
        },
        { status: 502 }
      );
    }
    return NextResponse.json({ sent: true });
  }

  if (action.action === "unlink") {
    if (twoFa) {
      return NextResponse.json(
        {
          error:
            "This chat receives your two-factor codes, so it cannot be removed here. You can move it to another chat with a code from this one.",
        },
        { status: 400 }
      );
    }
    await execute(
      "UPDATE users SET telegram_chat_id = NULL, telegram_username = NULL, telegram_pending_chat_id = NULL, telegram_pending_username = NULL, telegram_pending_at = NULL, updated_at = $1 WHERE id = $2",
      [nowIso, user.id]
    );
    await logSecurityEvent({
      userId: user.id,
      eventType: "TELEGRAM_UNLINKED",
      ipAddress: ip,
      userAgent,
      severity: "info",
      details: "Telegram chat disconnected from the dashboard.",
    });
    return NextResponse.json({ unlinked: true });
  }

  if (action.action === "discard_pending") {
    await execute(
      "UPDATE users SET telegram_pending_chat_id = NULL, telegram_pending_username = NULL, telegram_pending_at = NULL, updated_at = $1 WHERE id = $2",
      [nowIso, user.id]
    );
    return NextResponse.json({ discarded: true });
  }

  if (action.action === "confirm_pending") {
    const pendingChat = (user.telegram_pending_chat_id || "").trim();
    if (!pendingChat) {
      return NextResponse.json({ error: "There is no chat waiting to be confirmed." }, { status: 400 });
    }
    // The code comes from the current two-factor chat ("Send code to current
    // channel" in the 2FA section), the same proof the manual change requires.
    const check = await verifyOtpChallenge({ userId: user.id, purpose: "wallet_lock", code: action.code });
    if (!check.valid) {
      await logSecurityEvent({
        userId: user.id,
        eventType: "TELEGRAM_SWITCH_REJECTED",
        ipAddress: ip,
        userAgent,
        severity: "warning",
        details: `Rejected moving Telegram to a new chat: ${check.error}`,
      });
      return NextResponse.json({ error: check.error || "Invalid code." }, { status: 403 });
    }
    const previousChat = (user.telegram_chat_id || "").trim();
    await execute(
      "UPDATE users SET telegram_chat_id = $1, telegram_username = telegram_pending_username, telegram_pending_chat_id = NULL, telegram_pending_username = NULL, telegram_pending_at = NULL, updated_at = $2 WHERE id = $3",
      [pendingChat, nowIso, user.id]
    );
    await logSecurityEvent({
      userId: user.id,
      eventType: "TELEGRAM_CHAT_SWITCHED",
      ipAddress: ip,
      userAgent,
      severity: "warning",
      details: "Telegram chat for notifications and two-factor codes moved to a new chat after a code from the previous one.",
    });
    if (previousChat && previousChat !== pendingChat) {
      const runtime = await getRuntimeConfig();
      await sendTelegramMessage({
        botToken: runtime.telegramBotToken,
        chatId: previousChat,
        text: buildTelegramText([
          "Payvify security: this chat is no longer connected",
          `Account: ${user.username}`,
          "Notifications and two-factor codes now go to another chat. If you did not do this, sign in and change your password.",
        ]),
      });
    }
    return NextResponse.json({ switched: true });
  }

  if (action.action === "request_manual_link") {
    if (twoFa) {
      return NextResponse.json(
        { error: "Your account uses two-factor codes: change the chat in the Two-Factor section instead." },
        { status: 400 }
      );
    }
    const challenge = await issueOtpChallenge({
      user,
      purpose: "telegram_link",
      overrideTelegramChatId: action.chat_id,
      metadata: { telegram_chat_id: action.chat_id },
    });
    if (!challenge.deliveredTelegram) {
      return NextResponse.json(
        {
          error:
            "The code could not be delivered to that chat. Open the bot in Telegram, press Start, check the chat id and try again.",
        },
        { status: 502 }
      );
    }
    return NextResponse.json({ code_sent: true, expires_in_seconds: challenge.expiresInSeconds });
  }

  if (action.action === "confirm_manual_link") {
    if (twoFa) {
      return NextResponse.json(
        { error: "Your account uses two-factor codes: change the chat in the Two-Factor section instead." },
        { status: 400 }
      );
    }
    const check = await verifyOtpChallenge({ userId: user.id, purpose: "telegram_link", code: action.code });
    const chatId = String(check.metadata?.telegram_chat_id || "").trim();
    if (!check.valid || !/^-?\d{4,20}$/.test(chatId)) {
      return NextResponse.json({ error: check.error || "Invalid code." }, { status: 403 });
    }
    await execute(
      "UPDATE users SET telegram_chat_id = $1, telegram_username = NULL, telegram_pending_chat_id = NULL, telegram_pending_username = NULL, telegram_pending_at = NULL, updated_at = $2 WHERE id = $3",
      [chatId, nowIso, user.id]
    );
    await logSecurityEvent({
      userId: user.id,
      eventType: "TELEGRAM_LINKED",
      ipAddress: ip,
      userAgent,
      severity: "info",
      details: "Telegram chat connected by chat id, confirmed with a code sent to it.",
    });
    return NextResponse.json({ linked: true });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
