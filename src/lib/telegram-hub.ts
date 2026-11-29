import {
  execute,
  getSystemSetting,
  logSecurityEvent,
  query,
  queryOne,
  setSystemSetting,
  type UserRow,
} from "./db";
import { getRuntimeConfig, invalidateRuntimeConfigCache } from "./runtime-config";
import {
  decryptAesGcm,
  encryptAesGcm,
  sha256Hex,
  timingSafeEqualStrings,
} from "./security";
import {
  TELEGRAM_LINK_TTL_MS,
  buildTelegramText,
  callTelegramApi,
  generateTelegramLinkToken,
  generateTelegramWebhookSecret,
  getTelegramBotUsername,
  isWellFormedLinkToken,
  parseTelegramCommand,
  parseTelegramPrefs,
  sendTelegramMessage,
} from "./telegram";

/**
 * The Telegram hub: linking a chat to an account in one click, the bot's
 * webhook, and what the bot answers.
 *
 * Linking rules, which keep two-factor authentication intact:
 * - Without 2FA, a chat that opens a valid link becomes the account's chat.
 * - With 2FA, the account's chat is where its codes go. A new chat is only
 *   recorded as pending; moving to it needs a code from the current chat,
 *   exactly as changing the 2FA chat by hand already does.
 * - The operator's alert chat is a platform setting. A chat that opens an
 *   operator link is shown in the admin panel, and saving it needs the PIN or a
 *   2FA code like every other setting there.
 */

export type TelegramLinkPurpose = "merchant" | "admin";

const WEBHOOK_SECRET_KEY = "telegram_webhook_secret_enc";
const WEBHOOK_REGISTERED_AT_KEY = "telegram_webhook_registered_at";
const WEBHOOK_URL_KEY = "telegram_webhook_url";
const ADMIN_PENDING_CHAT_KEY = "telegram_admin_pending_chat_id";
const ADMIN_PENDING_USERNAME_KEY = "telegram_admin_pending_username";
const ADMIN_PENDING_AT_KEY = "telegram_admin_pending_at";

export function getTelegramWebhookUrl(): string {
  const base = (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/$/, "");
  return `${base}/api/telegram/webhook`;
}

// ---------------------------------------------------------------------------
// Webhook state
// ---------------------------------------------------------------------------

export async function getStoredWebhookSecret(): Promise<string | null> {
  const raw = (await getSystemSetting(WEBHOOK_SECRET_KEY)) || "";
  if (!raw) return null;
  try {
    return decryptAesGcm(raw);
  } catch {
    return null;
  }
}

/** Whether a request really comes from Telegram for our webhook. */
export async function isAuthenticTelegramRequest(
  headerValue: string | null
): Promise<boolean> {
  const secret = await getStoredWebhookSecret();
  if (!secret || !headerValue) return false;
  return timingSafeEqualStrings(headerValue, secret);
}

export async function isTelegramWebhookActive(): Promise<boolean> {
  return Boolean(await getSystemSetting(WEBHOOK_REGISTERED_AT_KEY));
}

export interface TelegramWebhookStatus {
  botConfigured: boolean;
  botUsername: string | null;
  webhookRegistered: boolean;
  registeredAt: string | null;
  expectedUrl: string;
  /** What Telegram itself reports, when it could be asked. */
  telegramUrlMatches: boolean | null;
  pendingUpdates: number | null;
  lastError: string | null;
}

export async function getTelegramWebhookStatus(): Promise<TelegramWebhookStatus> {
  const runtime = await getRuntimeConfig();
  const registeredAt = (await getSystemSetting(WEBHOOK_REGISTERED_AT_KEY)) || null;
  const expectedUrl = getTelegramWebhookUrl();
  const status: TelegramWebhookStatus = {
    botConfigured: Boolean(runtime.telegramBotToken),
    botUsername: null,
    webhookRegistered: Boolean(registeredAt),
    registeredAt,
    expectedUrl,
    telegramUrlMatches: null,
    pendingUpdates: null,
    lastError: null,
  };
  if (!runtime.telegramBotToken) return status;
  status.botUsername = await getTelegramBotUsername(runtime.telegramBotToken);
  const info = await callTelegramApi<{
    url?: string;
    pending_update_count?: number;
    last_error_message?: string;
  }>(runtime.telegramBotToken, "getWebhookInfo");
  if (info.ok && info.result) {
    status.telegramUrlMatches = (info.result.url || "") === expectedUrl;
    status.pendingUpdates = info.result.pending_update_count ?? 0;
    status.lastError = info.result.last_error_message || null;
  }
  return status;
}

/**
 * Points the bot at our webhook with a fresh secret. From then on Telegram
 * pushes messages here and getUpdates stops working, so the chats the bot sees
 * are recorded in `telegram_chats` instead.
 */
export async function registerTelegramWebhook(): Promise<{ ok: boolean; message: string }> {
  const runtime = await getRuntimeConfig({ bypassCache: true });
  if (!runtime.telegramBotToken) {
    return { ok: false, message: "Save the bot token first." };
  }
  const secret = generateTelegramWebhookSecret();
  // The secret is stored before Telegram is told, so the first update can be checked.
  const previous = (await getSystemSetting(WEBHOOK_SECRET_KEY)) || "";
  await setSystemSetting(WEBHOOK_SECRET_KEY, encryptAesGcm(secret));
  const url = getTelegramWebhookUrl();
  const res = await callTelegramApi<boolean>(runtime.telegramBotToken, "setWebhook", {
    url,
    secret_token: secret,
    allowed_updates: ["message"],
    drop_pending_updates: true,
    max_connections: 10,
  });
  if (!res.ok) {
    await setSystemSetting(WEBHOOK_SECRET_KEY, previous);
    return { ok: false, message: `Telegram refused the webhook: ${res.description || "unknown error"}` };
  }
  await setSystemSetting(WEBHOOK_REGISTERED_AT_KEY, new Date().toISOString());
  await setSystemSetting(WEBHOOK_URL_KEY, url);
  invalidateRuntimeConfigCache();
  return { ok: true, message: `Webhook registered at ${url}.` };
}

export async function removeTelegramWebhook(): Promise<{ ok: boolean; message: string }> {
  const runtime = await getRuntimeConfig({ bypassCache: true });
  if (runtime.telegramBotToken) {
    const res = await callTelegramApi<boolean>(runtime.telegramBotToken, "deleteWebhook", {
      drop_pending_updates: false,
    });
    if (!res.ok) {
      return { ok: false, message: `Telegram refused: ${res.description || "unknown error"}` };
    }
  }
  await setSystemSetting(WEBHOOK_REGISTERED_AT_KEY, "");
  await setSystemSetting(WEBHOOK_SECRET_KEY, "");
  invalidateRuntimeConfigCache();
  return { ok: true, message: "Webhook removed. One-click linking is off until it is registered again." };
}

// ---------------------------------------------------------------------------
// Chats the bot has seen
// ---------------------------------------------------------------------------

export interface RecentTelegramChat {
  chatId: string;
  username: string;
  firstName: string;
}

/**
 * Chats that recently talked to the bot. With the webhook active they come from
 * our own record; before that, from Telegram's getUpdates. Operator use only:
 * the list contains every user of the bot.
 */
export async function listRecentTelegramChats(): Promise<RecentTelegramChat[]> {
  if (await isTelegramWebhookActive()) {
    const rows = await query<{ chat_id: string; username: string | null; first_name: string | null }>(
      "SELECT chat_id, username, first_name FROM telegram_chats WHERE chat_type = 'private' ORDER BY last_seen_at DESC LIMIT 20"
    );
    return rows.map((r) => ({
      chatId: r.chat_id,
      username: r.username || "unknown",
      firstName: r.first_name || "Telegram User",
    }));
  }
  const runtime = await getRuntimeConfig();
  if (!runtime.telegramBotToken) return [];
  const res = await callTelegramApi<
    Array<{ message?: { chat?: { id: number; username?: string; first_name?: string } } }>
  >(runtime.telegramBotToken, "getUpdates", { limit: 20 });
  if (!res.ok || !Array.isArray(res.result)) return [];
  const seen = new Map<string, RecentTelegramChat>();
  for (const item of res.result) {
    const chat = item.message?.chat;
    if (chat?.id) {
      seen.set(String(chat.id), {
        chatId: String(chat.id),
        username: chat.username || "unknown",
        firstName: chat.first_name || "Telegram User",
      });
    }
  }
  return Array.from(seen.values());
}

// ---------------------------------------------------------------------------
// Link tokens
// ---------------------------------------------------------------------------

export async function createTelegramLink(
  user: Pick<UserRow, "id">,
  purpose: TelegramLinkPurpose
): Promise<{ ok: true; url: string; expiresAt: string } | { ok: false; error: string }> {
  const runtime = await getRuntimeConfig();
  if (!runtime.telegramBotToken) {
    return { ok: false, error: "The Telegram bot is not configured on this platform yet." };
  }
  if (!(await isTelegramWebhookActive())) {
    return {
      ok: false,
      error: "One-click linking is not active yet: the operator has to register the bot webhook first.",
    };
  }
  const username = await getTelegramBotUsername(runtime.telegramBotToken);
  if (!username) {
    return { ok: false, error: "The Telegram bot could not be reached. Try again in a moment." };
  }
  const token = generateTelegramLinkToken();
  const now = Date.now();
  const expiresAt = new Date(now + TELEGRAM_LINK_TTL_MS).toISOString();
  // A new link replaces any older unused one, so only the latest works.
  await execute(
    "UPDATE telegram_link_tokens SET used_at = $1 WHERE user_id = $2 AND purpose = $3 AND used_at IS NULL",
    [new Date(now).toISOString(), user.id, purpose]
  );
  await execute(
    `INSERT INTO telegram_link_tokens (token_hash, user_id, purpose, expires_at, used_at, created_at)
     VALUES ($1, $2, $3, $4, NULL, $5)`,
    [sha256Hex(token), user.id, purpose, expiresAt, new Date(now).toISOString()]
  );
  return { ok: true, url: `https://t.me/${username}?start=${token}`, expiresAt };
}

/** Marks a token used and returns it, or null when it is unknown, expired or spent. */
async function consumeLinkToken(
  token: string
): Promise<{ user_id: string; purpose: TelegramLinkPurpose } | null> {
  if (!isWellFormedLinkToken(token)) return null;
  const nowIso = new Date().toISOString();
  const row = await queryOne<{ user_id: string; purpose: TelegramLinkPurpose }>(
    `UPDATE telegram_link_tokens
     SET used_at = $1
     WHERE token_hash = $2 AND used_at IS NULL AND expires_at > $1
     RETURNING user_id, purpose`,
    [nowIso, sha256Hex(token)]
  );
  return row ?? null;
}

// ---------------------------------------------------------------------------
// Handling an update
// ---------------------------------------------------------------------------

export interface TelegramIncomingMessage {
  chatId: string;
  chatType: string;
  username: string | null;
  firstName: string | null;
  text: string;
}

/** Pulls the parts we use out of a Telegram update, or null for anything else. */
export function extractIncomingMessage(update: unknown): TelegramIncomingMessage | null {
  const message = (update as { message?: Record<string, unknown> } | null)?.message;
  if (!message || typeof message !== "object") return null;
  const chat = message.chat as { id?: number | string; type?: string } | undefined;
  const from = message.from as { username?: string; first_name?: string } | undefined;
  if (!chat || (typeof chat.id !== "number" && typeof chat.id !== "string")) return null;
  return {
    chatId: String(chat.id),
    chatType: String(chat.type || ""),
    username: typeof from?.username === "string" ? from.username.slice(0, 64) : null,
    firstName: typeof from?.first_name === "string" ? from.first_name.slice(0, 64) : null,
    text: typeof message.text === "string" ? message.text.slice(0, 500) : "",
  };
}

const HELP_LINES = [
  "Payvify bot",
  "",
  "This bot sends Payvify payment notifications, security alerts and two-factor codes.",
  "",
  "To connect your account: open your Payvify dashboard, go to Telegram Notifications and press Connect Telegram. You will come back here with a one-time link.",
  "",
  "Commands:",
  "/status - shows whether this chat is connected to a Payvify account",
  "/help - shows this message",
];

async function recordChat(msg: TelegramIncomingMessage, command: string): Promise<void> {
  const nowIso = new Date().toISOString();
  await execute(
    `INSERT INTO telegram_chats (chat_id, username, first_name, chat_type, last_command, first_seen_at, last_seen_at)
     VALUES ($1, $2, $3, $4, $5, $6, $6)
     ON CONFLICT (chat_id) DO UPDATE SET
       username = EXCLUDED.username,
       first_name = EXCLUDED.first_name,
       chat_type = EXCLUDED.chat_type,
       last_command = EXCLUDED.last_command,
       last_seen_at = EXCLUDED.last_seen_at`,
    [msg.chatId, msg.username, msg.firstName, msg.chatType, command.slice(0, 16), nowIso]
  );
}

async function linkChatToUser(
  msg: TelegramIncomingMessage,
  userId: string
): Promise<string[]> {
  const user = await queryOne<UserRow>("SELECT * FROM users WHERE id = $1", [userId]);
  if (!user || user.status !== "active") {
    return ["This link is no longer valid."];
  }
  const handle = msg.username ? `@${msg.username}` : msg.firstName || "this chat";
  const nowIso = new Date().toISOString();

  if ((user.telegram_chat_id || "").trim() === msg.chatId) {
    await execute(
      "UPDATE users SET telegram_username = $1, telegram_pending_chat_id = NULL, telegram_pending_username = NULL, telegram_pending_at = NULL, updated_at = $2 WHERE id = $3",
      [msg.username, nowIso, user.id]
    );
    return [`This chat is already connected to the Payvify account ${user.username}.`];
  }

  if (Number(user.two_fa_enabled) === 1) {
    await execute(
      "UPDATE users SET telegram_pending_chat_id = $1, telegram_pending_username = $2, telegram_pending_at = $3, updated_at = $3 WHERE id = $4",
      [msg.chatId, msg.username, nowIso, user.id]
    );
    await logSecurityEvent({
      userId: user.id,
      eventType: "TELEGRAM_LINK_PENDING",
      ipAddress: "telegram",
      userAgent: "telegram-webhook",
      severity: "warning",
      details: `Telegram chat ${handle} requested to become the account's chat; awaiting confirmation with a code from the current 2FA channel.`,
    });
    return [
      `Chat received for the Payvify account ${user.username}.`,
      "",
      "This account uses Telegram for two-factor codes on another chat. To move notifications and codes here, open your dashboard and confirm the switch with a code from your current chat.",
      "",
      "If you did not request this, ignore this message: nothing changes until the switch is confirmed.",
    ];
  }

  await execute(
    "UPDATE users SET telegram_chat_id = $1, telegram_username = $2, telegram_pending_chat_id = NULL, telegram_pending_username = NULL, telegram_pending_at = NULL, updated_at = $3 WHERE id = $4",
    [msg.chatId, msg.username, nowIso, user.id]
  );
  await logSecurityEvent({
    userId: user.id,
    eventType: "TELEGRAM_LINKED",
    ipAddress: "telegram",
    userAgent: "telegram-webhook",
    severity: "info",
    details: `Telegram chat ${handle} connected for notifications.`,
  });
  const prefs = parseTelegramPrefs(user.telegram_prefs);
  const on = [
    prefs.payment_confirmed && "payments received",
    prefs.payment_detected && "Bitcoin payments detected",
    prefs.invoice_created && "invoices created",
    prefs.invoice_expired && "invoices expired",
    prefs.webhook_failures && "webhook failures",
    prefs.security && "security alerts",
  ].filter(Boolean);
  return [
    `Connected to the Payvify account ${user.username}.`,
    "",
    `You will receive: ${on.join(", ") || "nothing yet"}.`,
    "You can change this in your dashboard under Telegram Notifications.",
  ];
}

async function linkAdminChat(msg: TelegramIncomingMessage, userId: string): Promise<string[]> {
  const user = await queryOne<UserRow>("SELECT * FROM users WHERE id = $1", [userId]);
  if (!user || user.role !== "super_admin" || user.status !== "active") {
    return ["This link is no longer valid."];
  }
  const nowIso = new Date().toISOString();
  await setSystemSetting(ADMIN_PENDING_CHAT_KEY, msg.chatId);
  await setSystemSetting(ADMIN_PENDING_USERNAME_KEY, msg.username || msg.firstName || "");
  await setSystemSetting(ADMIN_PENDING_AT_KEY, nowIso);
  await logSecurityEvent({
    userId: user.id,
    eventType: "TELEGRAM_ADMIN_CHAT_OFFERED",
    ipAddress: "telegram",
    userAgent: "telegram-webhook",
    severity: "warning",
    details: `Telegram chat ${msg.username ? "@" + msg.username : msg.chatId} offered as the operator alert chat; not active until saved in the admin panel.`,
  });
  return [
    "Chat received for platform alerts.",
    "",
    "Return to the admin panel, Integrations, and save this chat as the admin chat. Saving asks for your PIN or a 2FA code. Until then nothing is sent here.",
  ];
}

async function describeChatStatus(msg: TelegramIncomingMessage): Promise<string[]> {
  const users = await query<UserRow>(
    "SELECT * FROM users WHERE telegram_chat_id = $1 AND status = 'active' LIMIT 5",
    [msg.chatId]
  );
  const runtime = await getRuntimeConfig();
  const lines: string[] = [];
  for (const user of users) {
    const prefs = parseTelegramPrefs(user.telegram_prefs);
    const on = Object.entries(prefs)
      .filter(([, enabled]) => enabled)
      .map(([key]) => key.replace(/_/g, " "));
    lines.push(
      `Connected to the Payvify account ${user.username}.`,
      `Two-factor codes: ${Number(user.two_fa_enabled) === 1 ? "sent here" : "not enabled"}.`,
      `Notifications: ${on.join(", ") || "all off"}.`,
      ""
    );
  }
  if (runtime.telegramAdminChatId && runtime.telegramAdminChatId === msg.chatId) {
    lines.push("This chat receives the platform operator's alerts.", "");
  }
  if (lines.length === 0) {
    lines.push(
      "This chat is not connected to a Payvify account.",
      "To connect it, open your dashboard, go to Telegram Notifications and press Connect Telegram."
    );
  }
  return lines;
}

/** Works out the reply to one message. Exported for tests. */
export async function replyToTelegramMessage(msg: TelegramIncomingMessage): Promise<string[] | null> {
  const command = parseTelegramCommand(msg.text);
  await recordChat(msg, command.kind);

  // Accounts are only linked from a private chat with the bot, never from a group.
  if (msg.chatType !== "private") {
    return command.kind === "other" ? null : ["Use this bot in a private chat."];
  }

  if (command.kind === "start") {
    if (!command.payload) return HELP_LINES;
    const token = await consumeLinkToken(command.payload);
    if (!token) {
      return [
        "This link has expired or was already used.",
        "Create a new one from your Payvify dashboard: Telegram Notifications, Connect Telegram.",
      ];
    }
    return token.purpose === "admin"
      ? linkAdminChat(msg, token.user_id)
      : linkChatToUser(msg, token.user_id);
  }
  if (command.kind === "status") return describeChatStatus(msg);
  return HELP_LINES;
}

/** Sends the reply to an incoming message. */
export async function handleTelegramUpdate(update: unknown): Promise<void> {
  const msg = extractIncomingMessage(update);
  if (!msg) return;
  const lines = await replyToTelegramMessage(msg);
  if (!lines) return;
  const runtime = await getRuntimeConfig();
  await sendTelegramMessage({
    botToken: runtime.telegramBotToken,
    chatId: msg.chatId,
    text: buildTelegramText(lines),
  });
}

// ---------------------------------------------------------------------------
// Operator chat offered through a link
// ---------------------------------------------------------------------------

export async function getPendingAdminChat(): Promise<{
  chatId: string;
  username: string;
  at: string;
} | null> {
  const chatId = ((await getSystemSetting(ADMIN_PENDING_CHAT_KEY)) || "").trim();
  if (!chatId) return null;
  return {
    chatId,
    username: (await getSystemSetting(ADMIN_PENDING_USERNAME_KEY)) || "",
    at: (await getSystemSetting(ADMIN_PENDING_AT_KEY)) || "",
  };
}

export async function clearPendingAdminChat(): Promise<void> {
  await setSystemSetting(ADMIN_PENDING_CHAT_KEY, "");
  await setSystemSetting(ADMIN_PENDING_USERNAME_KEY, "");
  await setSystemSetting(ADMIN_PENDING_AT_KEY, "");
}
