import { execute, logSecurityEvent, queryOne } from "@/lib/db";
import { encryptAesGcm, generateMerchantApiKey, generateWebhookSecret, sha256Hex } from "@/lib/security";
import {
  ADMIN_CONSOLE_IP_LABEL,
  MERCHANT_TIMELINE_EVENTS,
  merchantTimelineDetails,
  roundLimitUsd,
  storedFeeLimitUsd,
} from "@/lib/admin-merchant-detail";

/**
 * The writes behind the super admin's merchant actions. Shared by
 * POST /api/admin/merchants/[userId], PATCH /api/admin/merchants and
 * /api/admin/fees, so the same change is made the same way from every screen.
 * Callers check access and step-up first and write the admin audit row.
 */

/**
 * Records an admin action on the merchant's own security timeline. The
 * operator's IP and name stay in the admin audit log; the merchant may be shown
 * this log (see merchantTimelineDetails).
 */
export async function logMerchantTimelineEvent(params: {
  userId: string;
  event: keyof typeof MERCHANT_TIMELINE_EVENTS;
  severity: "info" | "warning" | "critical";
  context?: Parameters<typeof merchantTimelineDetails>[1];
}): Promise<void> {
  await logSecurityEvent({
    userId: params.userId,
    eventType: MERCHANT_TIMELINE_EVENTS[params.event],
    ipAddress: ADMIN_CONSOLE_IP_LABEL,
    userAgent: null,
    severity: params.severity,
    details: merchantTimelineDetails(params.event, params.context),
  });
}

export interface StoreOwnerRow {
  id: string;
  name: string;
  user_id: string;
  allow_direct_settlement: number;
  default_settlement_mode: string;
}

/** A store and its owner, or null. When `userId` is given the store must belong to it. */
export async function findStore(storeId: string, userId?: string): Promise<StoreOwnerRow | null> {
  return userId
    ? queryOne<StoreOwnerRow>(
        `SELECT id, name, user_id, COALESCE(allow_direct_settlement, 0)::int AS allow_direct_settlement,
                default_settlement_mode
         FROM merchants WHERE id = $1 AND user_id = $2`,
        [storeId, userId]
      )
    : queryOne<StoreOwnerRow>(
        `SELECT id, name, user_id, COALESCE(allow_direct_settlement, 0)::int AS allow_direct_settlement,
                default_settlement_mode
         FROM merchants WHERE id = $1`,
        [storeId]
      );
}

/**
 * Lets a store take EVM payments without the router (their fee then goes on
 * the fee balance), or takes that back. Turning it off moves a store set to
 * direct back to automatic, so its next invoices use the router again.
 */
export async function applyDirectSettlementPermission(storeId: string, allow: boolean): Promise<void> {
  await execute(
    `UPDATE merchants
     SET allow_direct_settlement = $1,
         default_settlement_mode = CASE WHEN $1 = 0 AND default_settlement_mode = 'direct_p2p'
                                        THEN 'auto' ELSE default_settlement_mode END,
         updated_at = $2
     WHERE id = $3`,
    [allow ? 1 : 0, new Date().toISOString(), storeId]
  );
}

export async function applyAccountStatus(userId: string, status: "active" | "banned"): Promise<void> {
  await execute("UPDATE users SET status = $1, updated_at = $2 WHERE id = $3", [
    status,
    new Date().toISOString(),
    userId,
  ]);
}

export async function applyAccountVerified(userId: string, verified: boolean): Promise<void> {
  await execute("UPDATE users SET is_verified = $1, updated_at = $2 WHERE id = $3", [
    verified ? 1 : 0,
    new Date().toISOString(),
    userId,
  ]);
}

/**
 * Gives the account a fee balance limit of its own (US dollars, whole cents),
 * or removes it (null) so the platform default applies again. One statement
 * locks the row, changes it only when the value differs, and returns the
 * value it replaced, so the audit trail records the exact previous limit even
 * when two operators act at once. The invoice gate reads the column on every
 * new invoice, so the change applies at once; invoices already created are
 * not touched.
 */
export async function applyFeeBalanceLimit(
  userId: string,
  limitUsd: number | null
): Promise<{ changed: boolean; previous: number | null }> {
  const row = await queryOne<{ previous: string | null }>(
    `WITH prev AS (
       SELECT id, fee_balance_limit_usd FROM users WHERE id = $3 FOR UPDATE
     )
     UPDATE users u
     SET fee_balance_limit_usd = $1::numeric, updated_at = $2
     FROM prev
     WHERE u.id = prev.id AND prev.fee_balance_limit_usd IS DISTINCT FROM $1::numeric
     RETURNING prev.fee_balance_limit_usd::text AS previous`,
    [limitUsd === null ? null : roundLimitUsd(limitUsd).toFixed(2), new Date().toISOString(), userId]
  );
  if (!row) return { changed: false, previous: null };
  return { changed: true, previous: storedFeeLimitUsd(row.previous) };
}

/** Turns off 2FA on a merchant account. Returns false when it was already off. */
export async function applyTwoFaReset(userId: string): Promise<boolean> {
  const res = await execute(
    "UPDATE users SET two_fa_enabled = 0, updated_at = $1 WHERE id = $2 AND two_fa_enabled = 1 AND role <> 'super_admin'",
    [new Date().toISOString(), userId]
  );
  return res.rowCount > 0;
}

/**
 * Replaces a store's API key, stored exactly as api/merchant/stores does
 * (display prefix, SHA-256 hash for lookups, AES-GCM copy for the owner to
 * reveal). The new key is never returned: only its display prefix.
 */
export async function applyApiKeyRotation(storeId: string, userId: string): Promise<{ prefix: string } | null> {
  const newApiKey = generateMerchantApiKey();
  const prefix = `${newApiKey.slice(0, 14)}...`;
  const res = await execute(
    `UPDATE merchants
     SET api_key_prefix = $1, api_key_hash = $2, api_key_encrypted = $3, updated_at = $4
     WHERE id = $5 AND user_id = $6`,
    [prefix, sha256Hex(newApiKey), encryptAesGcm(newApiKey), new Date().toISOString(), storeId, userId]
  );
  return res.rowCount > 0 ? { prefix } : null;
}

/** Replaces a store's webhook signing secret (AES-GCM, as api/merchant/stores does). Never returns it. */
export async function applyWebhookSecretRotation(storeId: string, userId: string): Promise<boolean> {
  const res = await execute(
    `UPDATE merchants
     SET webhook_secret_encrypted = $1, updated_at = $2
     WHERE id = $3 AND user_id = $4`,
    [encryptAesGcm(generateWebhookSecret()), new Date().toISOString(), storeId, userId]
  );
  return res.rowCount > 0;
}
