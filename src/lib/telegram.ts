import { randomBytes } from "node:crypto";

/**
 * Telegram Bot API client and the pure parts of the Telegram hub: message
 * limits, notification preferences, link tokens, command parsing and the
 * webhook secret format. Nothing here reads the database, so it can be tested
 * on its own; see telegram-notify.ts and telegram-hub.ts for the parts that do.
 *
 * Messages are sent as plain text (no parse mode). Store names, contact-form
 * bodies and order ids are user input; with plain text they can never break the
 * message or inject formatting.
 */

const TELEGRAM_API = "https://api.telegram.org";
/** Telegram rejects messages longer than 4096 characters. */
export const TELEGRAM_MAX_MESSAGE_CHARS = 4000;

export interface TelegramSendResult {
  ok: boolean;
  /** Telegram's own reason when it refused, e.g. "chat not found". */
  description?: string;
}

/** Trims every line, drops empty trailing lines and keeps the message under Telegram's limit. */
export function buildTelegramText(lines: Array<string | null | undefined | false>): string {
  const text = lines
    .filter((line): line is string => typeof line === "string")
    .map((line) => line.replace(/\s+$/g, ""))
    .join("\n")
    .trim();
  return text.length > TELEGRAM_MAX_MESSAGE_CHARS
    ? `${text.slice(0, TELEGRAM_MAX_MESSAGE_CHARS - 3)}...`
    : text;
}

export async function sendTelegramMessage(params: {
  botToken: string;
  chatId: string;
  text: string;
  timeoutMs?: number;
}): Promise<TelegramSendResult> {
  const botToken = (params.botToken || "").trim();
  const chatId = (params.chatId || "").trim();
  if (!botToken || !chatId || !params.text) {
    return { ok: false, description: "Bot token, chat id or text missing." };
  }
  try {
    const res = await fetch(`${TELEGRAM_API}/bot${botToken}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: params.text.slice(0, 4096),
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(params.timeoutMs ?? 5000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      description?: string;
    };
    return { ok: Boolean(res.ok && json.ok), description: json.description };
  } catch (err) {
    return {
      ok: false,
      description: err instanceof Error ? err.message.slice(0, 120) : "Request failed",
    };
  }
}

/** Calls a Bot API method and returns its `result`, or null. */
export async function callTelegramApi<T>(
  botToken: string,
  method: string,
  payload?: Record<string, unknown>
): Promise<{ ok: boolean; result?: T; description?: string }> {
  const token = (botToken || "").trim();
  if (!token) return { ok: false, description: "Bot token not configured." };
  try {
    const res = await fetch(`${TELEGRAM_API}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload ?? {}),
      signal: AbortSignal.timeout(8000),
    });
    const json = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      result?: T;
      description?: string;
    };
    return { ok: Boolean(json.ok), result: json.result, description: json.description };
  } catch (err) {
    return {
      ok: false,
      description: err instanceof Error ? err.message.slice(0, 120) : "Request failed",
    };
  }
}

declare global {
  // eslint-disable-next-line no-var
  var __payvifyTelegramBotUsername: { token: string; username: string; at: number } | undefined;
}

/** The bot's @username, needed for one-click links. Cached for ten minutes. */
export async function getTelegramBotUsername(botToken: string): Promise<string | null> {
  const token = (botToken || "").trim();
  if (!token) return null;
  const cached = globalThis.__payvifyTelegramBotUsername;
  if (cached && cached.token === token && Date.now() - cached.at < 10 * 60_000) {
    return cached.username;
  }
  const me = await callTelegramApi<{ username?: string }>(token, "getMe");
  const username = me.ok ? (me.result?.username || "").trim() : "";
  if (!username) return null;
  globalThis.__payvifyTelegramBotUsername = { token, username, at: Date.now() };
  return username;
}

// ---------------------------------------------------------------------------
// Merchant notification preferences
// ---------------------------------------------------------------------------

export const MERCHANT_TELEGRAM_PREF_KEYS = [
  "payment_confirmed",
  "payment_detected",
  "invoice_created",
  "invoice_expired",
  "webhook_failures",
  "security",
] as const;

export type MerchantTelegramPrefKey = (typeof MERCHANT_TELEGRAM_PREF_KEYS)[number];
export type MerchantTelegramPrefs = Record<MerchantTelegramPrefKey, boolean>;

/**
 * What a merchant receives unless they change it. Invoice creation and expiry
 * are off: a busy store creates many invoices and most expire unpaid.
 */
export const DEFAULT_MERCHANT_TELEGRAM_PREFS: MerchantTelegramPrefs = {
  payment_confirmed: true,
  payment_detected: true,
  invoice_created: false,
  invoice_expired: false,
  webhook_failures: true,
  security: true,
};

export function parseTelegramPrefs(raw: unknown): MerchantTelegramPrefs {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = null;
    }
  }
  const out: MerchantTelegramPrefs = { ...DEFAULT_MERCHANT_TELEGRAM_PREFS };
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    for (const key of MERCHANT_TELEGRAM_PREF_KEYS) {
      const value = (parsed as Record<string, unknown>)[key];
      if (typeof value === "boolean") out[key] = value;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Link tokens and commands
// ---------------------------------------------------------------------------

/** Lifetime of a one-click link. */
export const TELEGRAM_LINK_TTL_MS = 15 * 60_000;

/**
 * A single-use token carried in `https://t.me/<bot>?start=<token>`. Telegram
 * allows 1-64 characters from A-Z, a-z, 0-9, _ and -.
 */
export function generateTelegramLinkToken(): string {
  return `lnk${randomBytes(24).toString("base64url")}`;
}

export function isWellFormedLinkToken(value: string): boolean {
  return /^lnk[A-Za-z0-9_-]{32}$/.test(value);
}

export type TelegramCommand =
  | { kind: "start"; payload: string | null }
  | { kind: "status" }
  | { kind: "help" }
  | { kind: "other" };

/** Reads the command in a message. "/start@BotName token" is accepted as well. */
export function parseTelegramCommand(text: string | null | undefined): TelegramCommand {
  const clean = (text || "").trim();
  const match = clean.match(/^\/([a-z]+)(?:@[A-Za-z0-9_]+)?(?:\s+(\S+))?\s*$/i);
  if (!match) return { kind: "other" };
  const command = match[1].toLowerCase();
  if (command === "start") {
    const payload = match[2] && /^[A-Za-z0-9_-]{1,64}$/.test(match[2]) ? match[2] : null;
    return { kind: "start", payload };
  }
  if (command === "status") return { kind: "status" };
  if (command === "help") return { kind: "help" };
  return { kind: "other" };
}

/** Webhook secret sent back by Telegram in X-Telegram-Bot-Api-Secret-Token. */
export function generateTelegramWebhookSecret(): string {
  return randomBytes(32).toString("base64url");
}

/** Shows enough of a chat id to recognise it, not enough to use it. */
export function maskChatId(chatId: string | null | undefined): string {
  const clean = (chatId || "").trim();
  if (!clean) return "";
  return clean.length <= 4 ? "****" : `****${clean.slice(-4)}`;
}

/** Short, recognisable description of a browser user agent, for alerts. */
export function summarizeUserAgent(userAgent: string | null | undefined): string {
  const ua = (userAgent || "").trim();
  if (!ua) return "unknown";
  const browser =
    /Edg\//.test(ua) ? "Edge" :
    /Firefox\//.test(ua) ? "Firefox" :
    /Chrome\//.test(ua) ? "Chrome" :
    /Safari\//.test(ua) ? "Safari" : "";
  const os =
    /Windows/.test(ua) ? "Windows" :
    /Android/.test(ua) ? "Android" :
    /iPhone|iPad|iOS/.test(ua) ? "iOS" :
    /Mac OS X|Macintosh/.test(ua) ? "macOS" :
    /Linux/.test(ua) ? "Linux" : "";
  const label = [browser, os].filter(Boolean).join(" on ");
  return label || ua.slice(0, 60);
}
