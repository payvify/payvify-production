import crypto from "node:crypto";
import QRCode from "qrcode";
import {
  execute,
  isFailureLimitReached,
  query,
  queryOne,
  recordFailedAttempt,
  withTransaction,
  type Admin2FaSettingsRow,
  type AdminRecoveryCodeRow,
  type UserRow,
} from "./db";
import {
  decryptAesGcm,
  encryptAesGcm,
  generateId,
  getAdminMasterPin,
  sha256Hex,
  timingSafeEqualStrings,
} from "./security";
import { verifyOtpChallenge } from "./auth-server";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/**
 * Shared budget for wrong master-PIN and second-factor guesses on one admin
 * account, counted across the unlock screen and every step-up prompt.
 */
export const ADMIN_SECRET_MAX_FAILURES_PER_WINDOW = 8;
export const ADMIN_SECRET_FAILURE_WINDOW_MS = 15 * 60_000;

export function adminSecretFailureKey(userId: string): string {
  return `admin_secret_fail:${userId}`;
}

/** Wrong second-factor codes at login, per account. */
export const LOGIN_2FA_MAX_FAILURES_PER_WINDOW = 5;
export const LOGIN_2FA_FAILURE_WINDOW_MS = 15 * 60_000;

export function login2FaFailureKey(userId: string): string {
  return `login_2fa_fail:${userId}`;
}

/**
 * Encodes raw bytes into RFC 4648 Base32 without `=` padding (compatible with all Authenticator apps).
 */
export function encodeBase32(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (let i = 0; i < buffer.length; i++) {
    value = (value << 8) | buffer[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * Decodes an RFC 4648 Base32 secret string into a Buffer.
 */
export function decodeBase32(input: string): Buffer {
  const cleaned = input
    .toUpperCase()
    .replace(/[\s=-]+/g, "")
    .trim();

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error("Invalid Base32 character in TOTP secret.");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

/**
 * Generates a 160-bit (20-byte / 32-char Base32) cryptographically random TOTP secret.
 */
export function generateTotpBase32Secret(): string {
  return encodeBase32(crypto.randomBytes(20));
}

/**
 * Computes a 6-digit RFC 6238 TOTP code using HMAC-SHA1 and 30-second time steps.
 */
export function computeTotpAtCounter(
  secretBytes: Buffer,
  counter: bigint
): string {
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter, 0);

  const hmac = crypto
    .createHmac("sha1", secretBytes)
    .update(counterBuf)
    .digest();

  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(binary % 1_000_000).padStart(6, "0");
}

export function generateCurrentTotpCode(
  base32Secret: string,
  timestampMs = Date.now()
): string {
  const secretBytes = decodeBase32(base32Secret);
  const step = BigInt(Math.floor(timestampMs / 1000 / 30));
  return computeTotpAtCounter(secretBytes, step);
}

/**
 * Verifies a 6-digit RFC 6238 TOTP code with +/- 1 step clock-skew tolerance.
 */
export function verifyTotpCode(
  base32Secret: string,
  submittedCode: string,
  timestampMs = Date.now(),
  windowSteps = 1
): boolean {
  return (
    findMatchingTotpStep(base32Secret, submittedCode, timestampMs, windowSteps) !==
    null
  );
}

/**
 * Returns the 30-second time step a 6-digit code is valid for (within +/- 1 step
 * of clock skew), or null when it matches none. The step identifies the code so
 * it can be accepted once only.
 */
export function findMatchingTotpStep(
  base32Secret: string,
  submittedCode: string,
  timestampMs = Date.now(),
  windowSteps = 1
): bigint | null {
  const cleanCode = (submittedCode || "").trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return null;
  }

  let secretBytes: Buffer;
  try {
    secretBytes = decodeBase32(base32Secret);
  } catch {
    return null;
  }
  if (secretBytes.length === 0) return null;

  const currentStep = BigInt(Math.floor(timestampMs / 1000 / 30));
  let matched: bigint | null = null;
  for (let delta = -windowSteps; delta <= windowSteps; delta++) {
    const step = currentStep + BigInt(delta);
    if (step < 0n) continue;
    const candidate = computeTotpAtCounter(secretBytes, step);
    // No early exit: every candidate is compared so timing does not reveal
    // which step matched.
    if (timingSafeEqualStrings(candidate, cleanCode) && matched === null) {
      matched = step;
    }
  }

  return matched;
}

/**
 * Marks an authenticator code as used. Returns false when the same code (same
 * user, same time step) was already accepted, so an observed or phished code
 * cannot be replayed inside its validity window.
 *
 * Stored as a pre-consumed row in `otp_challenges`, whose primary key makes the
 * claim atomic; the daily maintenance cron purges it.
 */
async function claimTotpStep(userId: string, step: bigint): Promise<boolean> {
  const res = await execute(
    `INSERT INTO otp_challenges (
       id, user_id, purpose, code_hash, attempts, max_attempts,
       expires_at, consumed, metadata_json, created_at
     ) VALUES ($1, $2, 'totp_used', '-', 0, 0, $3, 1, NULL, $4)
     ON CONFLICT (id) DO NOTHING`,
    [
      `totp_${userId}_${step.toString()}`,
      userId,
      Date.now() + 10 * 60_000,
      new Date().toISOString(),
    ]
  );
  return res.rowCount > 0;
}

export function buildTotpOtpAuthUri(params: {
  accountName: string;
  base32Secret: string;
  issuer?: string;
}): string {
  const issuer = params.issuer || "Payvify";
  const label = `Payvify Admin:${params.accountName}`;
  const queryParams = new URLSearchParams({
    secret: params.base32Secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${encodeURIComponent(label)}?${queryParams.toString()}`;
}

export async function generateTotpQrDataUrl(otpAuthUri: string): Promise<string> {
  return await QRCode.toDataURL(otpAuthUri, {
    errorCorrectionLevel: "M",
    width: 240,
    margin: 2,
    color: {
      dark: "#090d16",
      light: "#ffffff",
    },
  });
}

export function normalizeRecoveryCode(raw: string): string {
  return (raw || "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .trim();
}

export function isRecoveryCodeFormat(raw: string): boolean {
  const norm = normalizeRecoveryCode(raw);
  return norm.length === 12 && /^[A-Z0-9]{12}$/.test(norm);
}

function generateSingleRecoveryCodeString(): string {
  const chars: string[] = [];
  for (let i = 0; i < 12; i++) {
    const idx = crypto.randomInt(0, RECOVERY_ALPHABET.length);
    chars.push(RECOVERY_ALPHABET[idx]);
  }
  return `${chars.slice(0, 4).join("")}-${chars.slice(4, 8).join("")}-${chars.slice(8, 12).join("")}`;
}

export function hashRecoveryCodeWithSalt(
  rawOrNormalizedCode: string,
  saltHex: string
): string {
  const normalized = normalizeRecoveryCode(rawOrNormalizedCode);
  return sha256Hex(`payvify_recovery_v1:${saltHex}:${normalized}`);
}

/**
 * Generates 10 fresh single-use recovery codes (`XXXX-XXXX-XXXX`), replaces any prior codes
 * for `userId`, stores ONLY salted SHA-256 hashes in PostgreSQL, and returns plaintext codes ONCE.
 */
export async function generateAndPersistRecoveryCodes(
  userId: string
): Promise<string[]> {
  const codes: Array<{ plain: string; salt: string; hash: string }> = [];
  for (let i = 0; i < 10; i++) {
    const plain = generateSingleRecoveryCodeString();
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = hashRecoveryCodeWithSalt(plain, salt);
    codes.push({ plain, salt, hash });
  }

  const now = new Date().toISOString();
  await withTransaction(async (client) => {
    await client.query("DELETE FROM admin_recovery_codes WHERE user_id = $1", [
      userId,
    ]);
    for (const item of codes) {
      await client.query(
        `INSERT INTO admin_recovery_codes (id, user_id, code_salt, code_hash, used_at, created_at)
         VALUES ($1, $2, $3, $4, NULL, $5)`,
        [generateId("rc"), userId, item.salt, item.hash, now]
      );
    }
  });

  return codes.map((c) => c.plain);
}

/**
 * Verifies and atomically marks a single-use recovery code as consumed (`used_at`).
 */
export async function verifyAndConsumeRecoveryCode(
  userId: string,
  submittedCode: string
): Promise<boolean> {
  if (!isRecoveryCodeFormat(submittedCode)) {
    return false;
  }

  const unusedRows = await query<AdminRecoveryCodeRow>(
    "SELECT * FROM admin_recovery_codes WHERE user_id = $1 AND used_at IS NULL",
    [userId]
  );

  for (const row of unusedRows) {
    const candidateHash = hashRecoveryCodeWithSalt(submittedCode, row.code_salt);
    if (timingSafeEqualStrings(candidateHash, row.code_hash)) {
      const res = await execute(
        "UPDATE admin_recovery_codes SET used_at = $1 WHERE id = $2 AND used_at IS NULL",
        [new Date().toISOString(), row.id]
      );
      return res.rowCount > 0;
    }
  }

  return false;
}

export interface SafeAdmin2FaStatus {
  totp_enabled: boolean;
  has_pending_totp: boolean;
  telegram_enabled: boolean;
  telegram_chat_id: string | null;
  active_mode: "none" | "totp" | "telegram" | "both";
  unused_recovery_codes: number;
  total_recovery_codes: number;
  updated_at: string | null;
}

export async function getAdmin2FaRecord(
  userId: string
): Promise<Admin2FaSettingsRow | null> {
  return await queryOne<Admin2FaSettingsRow>(
    "SELECT * FROM admin_2fa_settings WHERE user_id = $1",
    [userId]
  );
}

export async function getSafeAdmin2FaStatus(
  userId: string
): Promise<SafeAdmin2FaStatus> {
  const [row, counts] = await Promise.all([
    getAdmin2FaRecord(userId),
    queryOne<{ unused_c: number; total_c: number }>(
      `SELECT
         COUNT(*) FILTER (WHERE used_at IS NULL)::int AS unused_c,
         COUNT(*)::int AS total_c
       FROM admin_recovery_codes
       WHERE user_id = $1`,
      [userId]
    ),
  ]);

  if (!row) {
    return {
      totp_enabled: false,
      has_pending_totp: false,
      telegram_enabled: false,
      telegram_chat_id: null,
      active_mode: "none",
      unused_recovery_codes: Number(counts?.unused_c ?? 0),
      total_recovery_codes: Number(counts?.total_c ?? 0),
      updated_at: null,
    };
  }

  return {
    totp_enabled: Number(row.totp_enabled) === 1,
    has_pending_totp: Boolean(row.totp_pending_secret_encrypted),
    telegram_enabled: Number(row.telegram_enabled) === 1,
    telegram_chat_id: row.telegram_chat_id || null,
    active_mode: row.active_mode,
    unused_recovery_codes: Number(counts?.unused_c ?? 0),
    total_recovery_codes: Number(counts?.total_c ?? 0),
    updated_at: row.updated_at,
  };
}

export async function upsertAdmin2FaRecord(params: {
  userId: string;
  totpEnabled: boolean;
  totpSecretEncrypted: string | null;
  totpPendingSecretEncrypted: string | null;
  telegramEnabled: boolean;
  telegramChatId: string | null;
  activeMode: "none" | "totp" | "telegram" | "both";
}): Promise<void> {
  const now = new Date().toISOString();
  const anyEnabled =
    (params.totpEnabled || params.telegramEnabled) &&
    params.activeMode !== "none";

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO admin_2fa_settings (
         user_id, totp_enabled, totp_secret_encrypted, totp_pending_secret_encrypted,
         telegram_enabled, telegram_chat_id, active_mode, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (user_id) DO UPDATE SET
         totp_enabled = EXCLUDED.totp_enabled,
         totp_secret_encrypted = EXCLUDED.totp_secret_encrypted,
         totp_pending_secret_encrypted = EXCLUDED.totp_pending_secret_encrypted,
         telegram_enabled = EXCLUDED.telegram_enabled,
         telegram_chat_id = EXCLUDED.telegram_chat_id,
         active_mode = EXCLUDED.active_mode,
         updated_at = EXCLUDED.updated_at`,
      [
        params.userId,
        params.totpEnabled ? 1 : 0,
        params.totpSecretEncrypted,
        params.totpPendingSecretEncrypted,
        params.telegramEnabled ? 1 : 0,
        params.telegramChatId,
        params.activeMode,
        now,
      ]
    );

    await client.query(
      "UPDATE users SET two_fa_enabled = $1, telegram_chat_id = COALESCE($2, telegram_chat_id), updated_at = $3 WHERE id = $4",
      [anyEnabled ? 1 : 0, params.telegramChatId, now, params.userId]
    );
  });
}

/**
 * Verifies any valid Admin 2FA factor (TOTP Authenticator, Telegram/Console OTP, or Single-Use Recovery Code).
 */
export async function verifyUser2FaFactor(params: {
  user: UserRow;
  code: string;
  purpose: "login" | "admin_gate" | "wallet_lock";
  challengeId?: string;
}): Promise<{
  valid: boolean;
  method?: "totp" | "telegram_otp" | "recovery_code";
  error?: string;
}> {
  const clean = (params.code || "").trim();
  if (!clean) {
    return { valid: false, error: "Enter a 6-digit 2FA code or recovery code." };
  }

  // 1. Check single-use 12-char Recovery Code (XXXX-XXXX-XXXX)
  if (isRecoveryCodeFormat(clean)) {
    const consumed = await verifyAndConsumeRecoveryCode(params.user.id, clean);
    if (consumed) {
      return { valid: true, method: "recovery_code" };
    }
    return {
      valid: false,
      error: "Invalid or already consumed recovery code.",
    };
  }

  const record = await getAdmin2FaRecord(params.user.id);
  const totpAllowed =
    record &&
    Number(record.totp_enabled) === 1 &&
    Boolean(record.totp_secret_encrypted) &&
    (record.active_mode === "totp" || record.active_mode === "both");

  // 2. Check RFC 6238 TOTP Authenticator if enabled
  if (totpAllowed && /^\d{6}$/.test(clean) && record?.totp_secret_encrypted) {
    let matchedStep: bigint | null = null;
    try {
      const secret = decryptAesGcm(record.totp_secret_encrypted);
      matchedStep = findMatchingTotpStep(secret, clean);
    } catch {
      // Fall through to OTP check if mode === 'both'
    }

    if (matchedStep !== null) {
      if (await claimTotpStep(params.user.id, matchedStep)) {
        return { valid: true, method: "totp" };
      }
      return {
        valid: false,
        error:
          "This Authenticator code was already used. Wait for the next code.",
      };
    }

    if (record.active_mode === "totp") {
      return {
        valid: false,
        error: "Invalid 6-digit Authenticator (TOTP) code.",
      };
    }
  }

  // 3. Check Telegram / Local Console OTP challenge (when mode is telegram, both, or none/legacy)
  const otpAllowed =
    !record ||
    record.active_mode === "none" ||
    record.active_mode === "telegram" ||
    record.active_mode === "both";

  if (otpAllowed && /^\d{6}$/.test(clean)) {
    const otpRes = await verifyOtpChallenge({
      userId: params.user.id,
      purpose: params.purpose,
      code: clean,
      challengeId: params.challengeId,
    });
    if (otpRes.valid) {
      return { valid: true, method: "telegram_otp" };
    }
    return {
      valid: false,
      error: otpRes.error || "Invalid 6-digit verification code.",
    };
  }

  return {
    valid: false,
    error: "Invalid 2FA code or recovery code format.",
  };
}

/**
 * Step-Up Verification Guard for high-privilege Admin mutations (API Vault, Wallets/Contracts, 2FA Reset).
 * Supports `ADMIN_MASTER_PIN` OR active 2FA code (or requires BOTH when `requireBoth === true`).
 */
export async function verifyAdminStepUp(params: {
  user: UserRow;
  masterPin?: string;
  twoFaCode?: string;
  purpose?: "admin_gate" | "wallet_lock";
  requireBoth?: boolean;
}): Promise<{
  valid: boolean;
  verifiedBy?: string;
  error?: string;
}> {
  const pinTrimmed = (params.masterPin || "").trim();
  const codeTrimmed = (params.twoFaCode || "").trim();

  // Wrong guesses are capped per admin account. Without this an unlocked
  // session could try master PINs or codes here without limit, bypassing the
  // limit on the unlock screen.
  const failureKey = adminSecretFailureKey(params.user.id);
  if (
    await isFailureLimitReached(failureKey, ADMIN_SECRET_MAX_FAILURES_PER_WINDOW)
  ) {
    return {
      valid: false,
      error:
        "Too many failed verification attempts. Wait 15 minutes before trying again.",
    };
  }

  const expectedPin = getAdminMasterPin();
  const pinValid =
    pinTrimmed.length > 0 && timingSafeEqualStrings(pinTrimmed, expectedPin);

  let codeResult: {
    valid: boolean;
    method?: "totp" | "telegram_otp" | "recovery_code";
    error?: string;
  } = { valid: false };

  if (codeTrimmed.length > 0) {
    codeResult = await verifyUser2FaFactor({
      user: params.user,
      code: codeTrimmed,
      purpose: params.purpose || "wallet_lock",
    });
  }

  if (
    (pinTrimmed.length > 0 && !pinValid) ||
    (codeTrimmed.length > 0 && !codeResult.valid)
  ) {
    await recordFailedAttempt(failureKey, ADMIN_SECRET_FAILURE_WINDOW_MS);
  }

  if (params.requireBoth) {
    if (!pinValid) {
      return {
        valid: false,
        error: "Valid ADMIN_MASTER_PIN is required for this security action.",
      };
    }
    if (!codeResult.valid) {
      return {
        valid: false,
        error:
          codeResult.error ||
          "A valid active 2FA code or single-use recovery code is also required.",
      };
    }
    return { valid: true, verifiedBy: `pin+${codeResult.method}` };
  }

  if (pinValid) {
    return { valid: true, verifiedBy: "master_pin" };
  }
  if (codeResult.valid) {
    return { valid: true, verifiedBy: codeResult.method || "2fa" };
  }

  if (pinTrimmed && !pinValid) {
    return { valid: false, error: "Invalid ADMIN_MASTER_PIN." };
  }
  if (codeTrimmed && !codeResult.valid) {
    return {
      valid: false,
      error: codeResult.error || "Invalid 2FA or recovery code.",
    };
  }

  return {
    valid: false,
    error:
      "Step-up verification required: enter your ADMIN_MASTER_PIN or a current 2FA / recovery code.",
  };
}

export function encryptTotpSecret(base32Secret: string): string {
  return encryptAesGcm(base32Secret.trim());
}
