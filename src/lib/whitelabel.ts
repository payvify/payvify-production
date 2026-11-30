import { queryOne, type MerchantRow } from "./db";
import { getFeeBalanceForUser } from "./fee-ledger-store";
import { getRuntimeConfig, type ResolvedRuntimeConfig } from "./runtime-config";
import { imageAssetUrl } from "./image-assets-url";

/**
 * White-label checkout: the store's own name, logo, colour and support address
 * on its payment pages instead of Payvify's.
 *
 * Fee: the router contracts keep taking the platform fee on-chain, unchanged
 * (0.5% by default). While the store's settled volume is under the free
 * threshold ($20,000 by default), a white-label surcharge (0.5% by default) is
 * recorded on the merchant's fee balance for each paid invoice, in the same
 * statement that marks it paid (invoice-settlement.ts). From the threshold on,
 * white-label is free. The surcharge and the threshold are super admin settings.
 *
 * While the fee balance is at or over its limit, the branding pauses: the
 * checkout shows Payvify's until the balance is paid. Payments are never
 * blocked by it.
 */

export const ACCENT_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export interface WhiteLabelSettings {
  enabled: boolean;
  brandName: string | null;
  logoUrl: string | null;
  accentColor: string | null;
  supportEmail: string | null;
}

export interface WhiteLabelStatus extends WhiteLabelSettings {
  /** Paid volume of this store, in USD, fee balance payments excluded. */
  settledVolumeUsd: number;
  thresholdUsd: number;
  /** The surcharge recorded per paid invoice now, in percent (0 when free or off). */
  surchargePercent: number;
  freeTierUnlocked: boolean;
  /** The fee balance is at its limit: branding is paused until it is paid. */
  suspended: boolean;
  /** Whether the checkout shows the store's branding right now. */
  active: boolean;
}

type WhiteLabelRow = Pick<
  MerchantRow,
  "id" | "user_id" | "name"
> & {
  is_whitelabel?: number | null;
  whitelabel_brand_name?: string | null;
  whitelabel_logo_asset?: string | null;
  whitelabel_accent_color?: string | null;
  whitelabel_support_email?: string | null;
};

export function readWhiteLabelSettings(merchant: WhiteLabelRow): WhiteLabelSettings {
  const accent = (merchant.whitelabel_accent_color || "").trim();
  const logo = (merchant.whitelabel_logo_asset || "").trim();
  return {
    enabled: Number(merchant.is_whitelabel ?? 0) === 1,
    brandName: (merchant.whitelabel_brand_name || "").trim() || null,
    logoUrl: /^img_[0-9a-f]{32}$/.test(logo) ? imageAssetUrl(logo) : null,
    accentColor: ACCENT_COLOR_RE.test(accent) ? accent : null,
    supportEmail: (merchant.whitelabel_support_email || "").trim() || null,
  };
}

export async function getStoreSettledVolumeUsd(merchantId: string): Promise<number> {
  const row = await queryOne<{ volume: number | string | null }>(
    `SELECT COALESCE(SUM(base_amount), 0) AS volume FROM invoices
     WHERE merchant_id = $1 AND status = 'paid' AND COALESCE(kind, 'payment') <> 'fee_settlement'`,
    [merchantId]
  );
  return Number(row?.volume ?? 0);
}

/** The surcharge percent for a store with this settled volume. */
export function whiteLabelSurchargePercent(params: {
  enabled: boolean;
  settledVolumeUsd: number;
  thresholdUsd: number;
  surchargeBps: number;
}): number {
  if (!params.enabled || params.surchargeBps <= 0) return 0;
  return params.settledVolumeUsd >= params.thresholdUsd ? 0 : params.surchargeBps / 100;
}

export async function getWhiteLabelStatus(
  merchant: WhiteLabelRow,
  runtime?: ResolvedRuntimeConfig
): Promise<WhiteLabelStatus> {
  const cfg = runtime ?? (await getRuntimeConfig());
  const settings = readWhiteLabelSettings(merchant);
  const [settledVolumeUsd, balance] = await Promise.all([
    getStoreSettledVolumeUsd(merchant.id),
    settings.enabled ? getFeeBalanceForUser(merchant.user_id) : Promise.resolve(null),
  ]);
  const thresholdUsd = cfg.whitelabelFreeThresholdUsd;
  const surchargePercent = whiteLabelSurchargePercent({
    enabled: settings.enabled,
    settledVolumeUsd,
    thresholdUsd,
    surchargeBps: cfg.whitelabelSurchargeBps,
  });
  // The same limit that pauses the direct rails (fee-ledger.ts).
  const suspended = settings.enabled && Boolean(balance?.blocked);
  return {
    ...settings,
    settledVolumeUsd,
    thresholdUsd,
    surchargePercent,
    freeTierUnlocked: settings.enabled && settledVolumeUsd >= thresholdUsd,
    suspended,
    active: settings.enabled && !suspended,
  };
}
