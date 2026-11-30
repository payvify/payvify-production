import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { resolveClientIp } from "./client-ip";

function isProductionRuntime(): boolean {
  return (
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build"
  );
}

function getMasterKeyBuffer(): Buffer {
  const raw = (process.env.MASTER_ENCRYPTION_KEY || "").trim();
  if (!raw) {
    if (isProductionRuntime()) {
      throw new Error(
        "FATAL: MASTER_ENCRYPTION_KEY environment variable is missing or empty in production runtime."
      );
    }
    return crypto
      .createHash("sha256")
      .update("payvify-nonprod-dev-build-master-key")
      .digest();
  }
  if (/^[0-9a-fA-F]{64}$/.test(raw)) {
    return Buffer.from(raw, "hex");
  }
  return crypto.createHash("sha256").update(raw).digest();
}

/**
 * A 32-byte key for one purpose, derived from the master key with HKDF-SHA256
 * (e.g. deriveSubkey("payvify-payment-link-v1") to sign payment links).
 * Different labels give unrelated keys, so one leaked subkey reveals nothing
 * about the master key or the others.
 */
export function deriveSubkey(label: string): Buffer {
  if (!label || label.length > 120) throw new Error("deriveSubkey: invalid label");
  return Buffer.from(
    crypto.hkdfSync("sha256", getMasterKeyBuffer(), Buffer.from("payvify-subkey-salt-v1"), Buffer.from(label), 32)
  );
}

function getJwtSecretBytes(): Uint8Array {
  const raw = (process.env.JWT_SECRET || "").trim();
  if (!raw) {
    if (isProductionRuntime()) {
      throw new Error(
        "FATAL: JWT_SECRET environment variable is missing or empty in production runtime."
      );
    }
    return new TextEncoder().encode(
      "payvify-nonprod-dev-build-jwt-signing-secret"
    );
  }
  return new TextEncoder().encode(raw);
}

export function getAdminMasterPin(): string {
  const raw = (process.env.ADMIN_MASTER_PIN || "").trim();
  if (!raw) {
    if (isProductionRuntime()) {
      throw new Error(
        "FATAL: ADMIN_MASTER_PIN environment variable is missing or empty in production runtime."
      );
    }
    throw new Error(
      "ADMIN_MASTER_PIN environment variable is not configured in .env.local."
    );
  }
  return raw;
}

/**
 * Encrypts plaintext using AES-256-GCM with random 12-byte IV and 16-byte AuthTag.
 * Output format: hex(iv):hex(authTag):hex(ciphertext)
 */
export function encryptAesGcm(plaintext: string): string {
  const key = getMasterKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${authTag.toString("hex")}:${encrypted.toString("hex")}`;
}

/**
 * Decrypts AES-256-GCM payload formatted as hex(iv):hex(authTag):hex(ciphertext).
 */
export function decryptAesGcm(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid AES-256-GCM ciphertext format");
  }
  const [ivHex, authTagHex, cipherHex] = parts;
  const key = getMasterKeyBuffer();
  const iv = Buffer.from(ivHex, "hex");
  const authTag = Buffer.from(authTagHex, "hex");
  const encrypted = Buffer.from(cipherHex, "hex");

  const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

/**
 * Computes deterministic SHA-256 hex digest.
 */
export function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

/**
 * Timing-safe string equality comparison via SHA-256 digests.
 */
export function timingSafeEqualStrings(a: string, b: string): boolean {
  const hashA = crypto.createHash("sha256").update(a, "utf8").digest();
  const hashB = crypto.createHash("sha256").update(b, "utf8").digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * Generates HMAC-SHA256 webhook signature (`sha256=<hex>`).
 */
export function signWebhookPayload(rawJsonBody: string, secret: string): string {
  const hmac = crypto
    .createHmac("sha256", secret)
    .update(rawJsonBody, "utf8")
    .digest("hex");
  return `sha256=${hmac}`;
}

/**
 * Verifies HMAC-SHA256 webhook signature cleanly in constant time.
 */
export function verifyWebhookSignature(
  rawJsonBody: string,
  signatureHeader: string,
  secret: string
): boolean {
  const expected = signWebhookPayload(rawJsonBody, secret);
  return timingSafeEqualStrings(expected, signatureHeader);
}

/**
 * Password hashing and verification using bcryptjs (cost factor 12).
 */
export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(
  password: string,
  passwordHash: string
): Promise<boolean> {
  return bcrypt.compare(password, passwordHash);
}

/**
 * Generates cryptographically strong API keys and secrets.
 */
export function generatePersonalApiKey(): string {
  return `pvf_user_${crypto.randomBytes(32).toString("hex")}`;
}

export function generateMerchantApiKey(): string {
  return `pvf_live_${crypto.randomBytes(24).toString("hex")}`;
}

export function generateWebhookSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString("hex")}`;
}

export function generateId(prefix: string): string {
  return `${prefix}_${crypto.randomBytes(10).toString("hex")}`;
}

export function generateOtpCode(): string {
  const num = crypto.randomInt(100000, 1000000);
  return String(num);
}

/**
 * Session JWT Payload and Cookie Helpers
 */
export interface SessionPayload {
  sub: string;
  username: string;
  role: "merchant" | "super_admin";
  twoFaVerified: boolean;
  adminPinVerified?: boolean;
}

export const SESSION_COOKIE_NAME = "payvify_session";

export async function createSessionToken(
  payload: SessionPayload,
  expiresIn = "24h"
): Promise<string> {
  return new SignJWT({ ...payload })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setIssuer("payvify.io")
    .setExpirationTime(expiresIn)
    .sign(getJwtSecretBytes());
}

export async function verifySessionToken(
  token: string
): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes(), {
      issuer: "payvify.io",
    });
    if (!payload.sub || typeof payload.username !== "string") {
      return null;
    }
    // Purpose-bound tokens (e.g. the pending-2FA token) are never sessions.
    if (payload.purpose !== undefined || payload.aud !== undefined) {
      return null;
    }
    return {
      sub: payload.sub,
      username: payload.username,
      role: payload.role === "super_admin" ? "super_admin" : "merchant",
      twoFaVerified: Boolean(payload.twoFaVerified),
      adminPinVerified: Boolean(payload.adminPinVerified),
    };
  } catch {
    return null;
  }
}

/**
 * Pending-2FA token: proof that the password and Personal Access Key step of
 * login succeeded for one specific user, valid for ten minutes.
 *
 * `/api/auth/verify-2fa` requires it, so a second-factor code alone can never
 * open a session. It is signed with the session secret but carries its own
 * audience and purpose, and has no `username` claim, so it cannot be presented
 * as a session cookie.
 */
export const TWO_FA_PENDING_COOKIE_NAME = "payvify_2fa_pending";
export const TWO_FA_PENDING_MAX_AGE_SECONDS = 10 * 60;
const TWO_FA_PENDING_AUDIENCE = "payvify:2fa-pending";
const TWO_FA_PENDING_PURPOSE = "2fa_pending";

export async function createTwoFaPendingToken(userId: string): Promise<string> {
  return new SignJWT({ purpose: TWO_FA_PENDING_PURPOSE })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setIssuer("payvify.io")
    .setAudience(TWO_FA_PENDING_AUDIENCE)
    .setExpirationTime(`${TWO_FA_PENDING_MAX_AGE_SECONDS}s`)
    .sign(getJwtSecretBytes());
}

/** Returns the user id the pending-2FA token was issued for, or null. */
export async function verifyTwoFaPendingToken(
  token: string | null | undefined
): Promise<string | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecretBytes(), {
      issuer: "payvify.io",
      audience: TWO_FA_PENDING_AUDIENCE,
    });
    if (payload.purpose !== TWO_FA_PENDING_PURPOSE || !payload.sub) {
      return null;
    }
    return payload.sub;
  } catch {
    return null;
  }
}

/**
 * Dispatches 6-digit OTP via Telegram Bot API (if configured) AND always logs
 * `[LOCAL 2FA OTP]` to local server stdout for 100% offline/local reliability.
 */
export async function dispatchTwoFactorOtp(params: {
  username: string;
  purpose: string;
  code: string;
  telegramChatId?: string | null;
  botTokenOverride?: string | null;
}): Promise<{ deliveredTelegram: boolean; loggedConsole: boolean }> {
  const { username, purpose, code, telegramChatId, botTokenOverride } = params;

  const botToken = (
    botTokenOverride ??
    process.env.TELEGRAM_BOT_TOKEN ??
    ""
  ).trim();

  let loggedConsole = false;
  if (process.env.NODE_ENV !== "production" && (!botToken || !telegramChatId)) {
    console.log(
      `\n======================================================================\n` +
        `[LOCAL 2FA OTP] User: ${username} | Purpose: ${purpose} | OTP: ${code}\n` +
        `Valid for 5 minutes\n` +
        `======================================================================\n`
    );
    loggedConsole = true;
  }

  if (!botToken || !telegramChatId) {
    return { deliveredTelegram: false, loggedConsole };
  }

  // What the code confirms, in words a merchant recognises (the purpose is an
  // internal key; "wallet_lock" codes confirm several sensitive changes).
  const PURPOSE_LABELS: Record<string, string> = {
    login: "Sign in",
    admin_gate: "Unlock the admin console",
    wallet_lock: "Confirm a sensitive change (payout wallets, API keys, password, 2FA)",
    enable_2fa: "Turn on two-factor authentication",
    disable_2fa: "Turn off two-factor authentication",
  };
  const actionLabel = PURPOSE_LABELS[purpose] ?? purpose;

  try {
    const text = [
      "Payvify.io Security Verification",
      `Account: ${username}`,
      `Action: ${actionLabel}`,
      `One-Time Code: ${code}`,
      "Expires in 5 minutes. Never share this code.",
    ].join("\n");

    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: telegramChatId,
          text,
        }),
        signal: AbortSignal.timeout(5000),
      }
    );

    return { deliveredTelegram: res.ok, loggedConsole };
  } catch {
    return { deliveredTelegram: false, loggedConsole };
  }
}

/**
 * Fetches recent chat IDs that messaged the configured Telegram bot (`getUpdates`)
 * to assist Telegram 2FA pairing.
 */
export async function fetchTelegramRecentChats(
  botTokenOverride?: string | null
): Promise<Array<{ chatId: string; username: string; firstName: string }>> {
  const botToken = (
    botTokenOverride ??
    process.env.TELEGRAM_BOT_TOKEN ??
    ""
  ).trim();
  if (!botToken) {
    return [];
  }
  try {
    const res = await fetch(
      `https://api.telegram.org/bot${botToken}/getUpdates?limit=20`,
      { signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) return [];
    const data = (await res.json()) as {
      ok: boolean;
      result?: Array<{
        message?: {
          chat?: { id: number; username?: string; first_name?: string };
        };
      }>;
    };
    if (!data.ok || !Array.isArray(data.result)) return [];

    const seen = new Map<
      string,
      { chatId: string; username: string; firstName: string }
    >();
    for (const item of data.result) {
      const chat = item.message?.chat;
      if (chat && chat.id) {
        const idStr = String(chat.id);
        seen.set(idStr, {
          chatId: idStr,
          username: chat.username || "unknown",
          firstName: chat.first_name || "Telegram User",
        });
      }
    }
    return Array.from(seen.values());
  } catch {
    return [];
  }
}

/**
 * Server-side text sanitization helper stripping dangerous control chars and tags
 * for plain text inputs (usernames, store names, order IDs, metadata strings).
 */
export function sanitizePlainText(input: string, maxLength = 500): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/[<>]/g, "")
    .trim()
    .slice(0, maxLength);
}

/**
 * Extracts client IP cleanly for rate-limiting and security audit logs.
 */
export function extractClientIp(headers: Headers): string {
  // Behind Cloudflare the connecting address is a Cloudflare edge node; the
  // visitor's own address is taken from Cloudflare's header (see client-ip.ts).
  return resolveClientIp(headers);
}
