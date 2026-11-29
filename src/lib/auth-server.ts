import { cookies } from "next/headers";
import {
  execute,
  isFailureLimitReached,
  queryOne,
  recordFailedAttempt,
  type UserRow,
} from "./db";
import { getRuntimeConfig } from "./runtime-config";
import {
  SESSION_COOKIE_NAME,
  verifySessionToken,
  generateId,
  generateOtpCode,
  sha256Hex,
  timingSafeEqualStrings,
  dispatchTwoFactorOtp,
  type SessionPayload,
} from "./security";

export interface AuthenticatedContext {
  session: SessionPayload;
  user: UserRow;
}

const OTP_MAX_FAILURES_PER_WINDOW = 10;
const OTP_FAILURE_WINDOW_MS = 15 * 60_000;

export async function getAuthenticatedUser(): Promise<AuthenticatedContext | null> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;

  const session = await verifySessionToken(token);
  if (!session) return null;

  const user = await queryOne<UserRow>(
    "SELECT * FROM users WHERE id = $1",
    [session.sub]
  );

  if (!user || user.status !== "active") {
    return null;
  }

  return {
    session: {
      ...session,
      role: user.role,
    },
    user,
  };
}

export async function issueOtpChallenge(params: {
  user: UserRow;
  purpose:
    | "login"
    | "admin_gate"
    | "wallet_lock"
    | "enable_2fa"
    | "admin_telegram_enroll"
    /** Proves a Telegram chat typed in by hand belongs to the user (notifications). */
    | "telegram_link";
  overrideTelegramChatId?: string | null;
  metadata?: Record<string, unknown>;
  maxAttempts?: number;
}): Promise<{
  challengeId: string;
  deliveredTelegram: boolean;
  loggedConsole: boolean;
  expiresInSeconds: number;
}> {
  const code = generateOtpCode();
  const challengeId = generateId("otp");
  const expiresAt = Date.now() + 5 * 60 * 1000;
  const maxAttempts = params.maxAttempts ?? 5;
  const runtime = await getRuntimeConfig();

  // Invalidate prior unconsumed challenges of same purpose for this user
  await execute(
    "UPDATE otp_challenges SET consumed = 1 WHERE user_id = $1 AND purpose = $2 AND consumed = 0",
    [params.user.id, params.purpose]
  );

  await execute(
    `INSERT INTO otp_challenges (
      id, user_id, purpose, code_hash, attempts, max_attempts, expires_at, consumed, metadata_json, created_at
    ) VALUES ($1, $2, $3, $4, 0, $5, $6, 0, $7, $8)`,
    [
      challengeId,
      params.user.id,
      params.purpose,
      sha256Hex(code),
      maxAttempts,
      expiresAt,
      params.metadata ? JSON.stringify(params.metadata) : null,
      new Date().toISOString(),
    ]
  );

  const resolvedChatId =
    params.overrideTelegramChatId !== undefined
      ? params.overrideTelegramChatId
      : params.user.telegram_chat_id ||
        (params.user.role === "super_admin"
          ? runtime.telegramAdminChatId || null
          : null);

  const delivery = await dispatchTwoFactorOtp({
    username: params.user.username,
    purpose: params.purpose,
    code,
    telegramChatId: resolvedChatId,
    botTokenOverride: runtime.telegramBotToken,
  });

  return {
    challengeId,
    deliveredTelegram: delivery.deliveredTelegram,
    loggedConsole: delivery.loggedConsole,
    expiresInSeconds: 300,
  };
}

export async function verifyOtpChallenge(params: {
  userId: string;
  purpose:
    | "login"
    | "admin_gate"
    | "wallet_lock"
    | "enable_2fa"
    | "admin_telegram_enroll"
    /** Proves a Telegram chat typed in by hand belongs to the user (notifications). */
    | "telegram_link";
  code: string;
  challengeId?: string;
}): Promise<{
  valid: boolean;
  error?: string;
  metadata?: Record<string, unknown>;
}> {
  const cleanCode = params.code.trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { valid: false, error: "OTP must be a 6-digit numeric code." };
  }

  // Each challenge allows a few tries, but new challenges can be requested, so
  // wrong guesses are also capped per account and purpose across challenges.
  const failureKey = `otp_fail:${params.purpose}:${params.userId}`;
  if (await isFailureLimitReached(failureKey, OTP_MAX_FAILURES_PER_WINDOW)) {
    return {
      valid: false,
      error: "Too many incorrect codes. Wait 15 minutes before trying again.",
    };
  }

  const row = await (params.challengeId
    ? queryOne<{
        id: string;
        code_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: string | number;
        consumed: number;
        metadata_json: string | null;
      }>(
        "SELECT * FROM otp_challenges WHERE id = $1 AND user_id = $2 AND purpose = $3",
        [params.challengeId, params.userId, params.purpose]
      )
    : queryOne<{
        id: string;
        code_hash: string;
        attempts: number;
        max_attempts: number;
        expires_at: string | number;
        consumed: number;
        metadata_json: string | null;
      }>(
        `SELECT * FROM otp_challenges
         WHERE user_id = $1 AND purpose = $2 AND consumed = 0
         ORDER BY created_at DESC LIMIT 1`,
        [params.userId, params.purpose]
      ));

  if (!row) {
    return {
      valid: false,
      error: "No active 2FA challenge found. Request a new code.",
    };
  }

  if (Number(row.consumed) === 1) {
    return { valid: false, error: "This 2FA code has already been used." };
  }

  if (Date.now() > Number(row.expires_at)) {
    await execute("UPDATE otp_challenges SET consumed = 1 WHERE id = $1", [
      row.id,
    ]);
    return {
      valid: false,
      error: "2FA code expired (5-minute limit). Request a fresh code.",
    };
  }

  const maxAttempts = Number(row.max_attempts);

  // Spend one attempt atomically before comparing. Reading the counter and
  // writing it back separately let parallel requests all guess on one attempt.
  const spent = await queryOne<{ attempts: number }>(
    `UPDATE otp_challenges
     SET attempts = attempts + 1
     WHERE id = $1 AND consumed = 0 AND attempts < max_attempts
     RETURNING attempts`,
    [row.id]
  );

  if (!spent) {
    await execute("UPDATE otp_challenges SET consumed = 1 WHERE id = $1", [
      row.id,
    ]);
    return {
      valid: false,
      error: `Maximum ${maxAttempts} OTP verification attempts exceeded. Request a new code.`,
    };
  }

  const attemptsUsed = Number(spent.attempts);
  const submittedHash = sha256Hex(cleanCode);
  const matches = timingSafeEqualStrings(submittedHash, row.code_hash);

  if (!matches) {
    await recordFailedAttempt(failureKey, OTP_FAILURE_WINDOW_MS);
    if (attemptsUsed >= maxAttempts) {
      await execute("UPDATE otp_challenges SET consumed = 1 WHERE id = $1", [
        row.id,
      ]);
    }
    return {
      valid: false,
      error: `Invalid 2FA code (${Math.max(0, maxAttempts - attemptsUsed)} attempts remaining).`,
    };
  }

  // Single use, also under concurrency: only one request can flip the flag.
  const consumed = await execute(
    "UPDATE otp_challenges SET consumed = 1 WHERE id = $1 AND consumed = 0",
    [row.id]
  );
  if (consumed.rowCount === 0) {
    return { valid: false, error: "This 2FA code has already been used." };
  }

  let parsedMeta: Record<string, unknown> | undefined;
  if (row.metadata_json) {
    try {
      parsedMeta = JSON.parse(row.metadata_json) as Record<string, unknown>;
    } catch {
      parsedMeta = undefined;
    }
  }

  return { valid: true, metadata: parsedMeta };
}
