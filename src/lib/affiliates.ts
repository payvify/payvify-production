import crypto from "node:crypto";
import { isRailLocked } from "./invoice-rail";
import {
  execute,
  getSystemSetting,
  setSystemSetting,
  logAdminAudit,
  query,
  queryOne,
  withTransaction,
  type AffiliateCommissionRow,
  type AffiliatePayoutChain,
  type AffiliatePayoutRow,
  type AffiliatePayoutToken,
  type InvoiceRow,
  type MerchantRow,
  type UserRow,
} from "./db";
import { decryptAesGcm, generateId, sha256Hex } from "./security";
import {
  isValidAddressForScope,
  isValidEvmAddressFormat,
  isValidSolanaAddress,
  isValidSolanaSignature,
  normalizeAddressForAml,
} from "./address-validation";
import {
  BITCOIN_DUST_LIMIT_SATS,
  SEED_PLACEHOLDER_EVM_TREASURY,
  computeAtomicSplitUnits,
} from "./chain-constants";
import { checkAddressAmlRisk } from "./aml-screening";

export const AFFILIATE_REF_COOKIE = "PAYVIFY_REF";
export const AFFILIATE_COOKIE_MAX_AGE_SECONDS = 30 * 24 * 60 * 60;

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function normalizeReferralCode(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 16);
}

export function isValidReferralCodeFormat(code: string): boolean {
  const clean = normalizeReferralCode(code);
  return /^[A-Z0-9]{5,16}$/.test(clean);
}

export function generateCandidateReferralCode(): string {
  const bytes = crypto.randomBytes(6);
  let suffix = "";
  for (let i = 0; i < 6; i++) {
    suffix += REF_ALPHABET[bytes[i] % REF_ALPHABET.length];
  }
  return `PVF${suffix}`;
}

export async function ensureUserReferralCode(userId: string): Promise<string> {
  const existing = await queryOne<{ referral_code: string | null }>(
    "SELECT referral_code FROM users WHERE id = $1",
    [userId]
  );

  if (existing?.referral_code && existing.referral_code.trim()) {
    return existing.referral_code.trim();
  }

  for (let attempt = 0; attempt < 20; attempt++) {
    const candidate = generateCandidateReferralCode();
    const taken = await queryOne<{ id: string }>(
      "SELECT id FROM users WHERE referral_code = $1",
      [candidate]
    );
    if (!taken) {
      await execute("UPDATE users SET referral_code = $1 WHERE id = $2", [
        candidate,
        userId,
      ]);
      return candidate;
    }
  }

  const fallback = `PVF${sha256Hex(userId).slice(0, 8).toUpperCase()}`;
  await execute("UPDATE users SET referral_code = $1 WHERE id = $2", [
    fallback,
    userId,
  ]);
  return fallback;
}

export function parseCookieValue(
  cookieHeader: string | null | undefined,
  cookieName: string
): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === cookieName) {
      try {
        return decodeURIComponent(part.slice(eqIdx + 1).trim());
      } catch {
        return part.slice(eqIdx + 1).trim();
      }
    }
  }
  return null;
}

export function computePrivacySafeVisitorHash(
  ipAddress: string,
  userAgent?: string | null
): string {
  const dayBucket = new Date().toISOString().slice(0, 10);
  const ua = (userAgent || "").slice(0, 120);
  return sha256Hex(`payvify_aff_visitor_v1|${dayBucket}|${ipAddress}|${ua}`);
}

export async function getAffiliateProgramConfig(): Promise<{
  enabled: boolean;
  defaultSharePct: number;
  defaultRateDecimal: number;
  minPayoutUsd: number;
}> {
  const enabledRaw = await getSystemSetting("affiliate_enabled", "true");
  const enabled = enabledRaw.trim().toLowerCase() === "true";
  const rawPct = Number(
    await getSystemSetting("affiliate_default_share_pct", "20")
  );
  const defaultSharePct = Number.isFinite(rawPct)
    ? Math.max(1, Math.min(80, rawPct))
    : 20;
  const rawMin = Number(
    await getSystemSetting("affiliate_min_payout_usd", "10")
  );
  const minPayoutUsd = Number.isFinite(rawMin)
    ? Math.max(1, Math.min(10000, rawMin))
    : 10;

  return {
    enabled,
    defaultSharePct,
    defaultRateDecimal: defaultSharePct / 100,
    minPayoutUsd,
  };
}

export async function trackAffiliateClick(params: {
  referralCode: string;
  landingPath?: string | null;
  ipAddress: string;
  userAgent?: string | null;
}): Promise<{
  valid: boolean;
  recorded: boolean;
  referralCode?: string;
  referrerUserId?: string;
}> {
  const cleanCode = normalizeReferralCode(params.referralCode);
  if (!isValidReferralCodeFormat(cleanCode)) {
    return { valid: false, recorded: false };
  }

  const referrer = await queryOne<
    Pick<UserRow, "id" | "referral_code" | "status">
  >(
    "SELECT id, referral_code, status FROM users WHERE referral_code = $1 LIMIT 1",
    [cleanCode]
  );

  if (!referrer || referrer.status !== "active") {
    return { valid: false, recorded: false };
  }

  const visitorHash = computePrivacySafeVisitorHash(
    params.ipAddress,
    params.userAgent
  );
  const cleanPath = (params.landingPath || "/").trim().slice(0, 180) || "/";
  const oneHourAgoIso = new Date(Date.now() - 60 * 60_000).toISOString();

  const recentDup = await queryOne<{ id: string }>(
    `SELECT id FROM affiliate_clicks
     WHERE referrer_user_id = $1 AND visitor_hash = $2 AND created_at >= $3
     LIMIT 1`,
    [referrer.id, visitorHash, oneHourAgoIso]
  );

  if (!recentDup) {
    await execute(
      `INSERT INTO affiliate_clicks (
        id, referrer_user_id, referral_code, landing_path, visitor_hash, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        generateId("afc"),
        referrer.id,
        cleanCode,
        cleanPath,
        visitorHash,
        new Date().toISOString(),
      ]
    );
    return {
      valid: true,
      recorded: true,
      referralCode: cleanCode,
      referrerUserId: referrer.id,
    };
  }

  return {
    valid: true,
    recorded: false,
    referralCode: cleanCode,
    referrerUserId: referrer.id,
  };
}

async function collectReferrerOwnedAddressesNormalized(
  referrer: UserRow
): Promise<Set<string>> {
  const set = new Set<string>();
  const add = (addr: string | null | undefined, scope = "all") => {
    if (!addr || !addr.trim()) return;
    set.add(normalizeAddressForAml(addr.trim(), scope));
  };

  add(referrer.default_payout_wallet, "evm");
  add(referrer.affiliate_payout_address, referrer.affiliate_payout_chain);

  const stores = await query<
    Pick<
      MerchantRow,
      | "wallet_base"
      | "wallet_polygon"
      | "wallet_arbitrum"
      | "wallet_bsc"
      | "wallet_base_sepolia"
      | "solana_payout_address"
      | "bitcoin_payout_address"
    >
  >(
    `SELECT wallet_base, wallet_polygon, wallet_arbitrum, wallet_bsc,
            wallet_base_sepolia, solana_payout_address, bitcoin_payout_address
     FROM merchants WHERE user_id = $1`,
    [referrer.id]
  );

  for (const s of stores) {
    add(s.wallet_base, "evm");
    add(s.wallet_polygon, "evm");
    add(s.wallet_arbitrum, "evm");
    add(s.wallet_bsc, "evm");
    add(s.wallet_base_sepolia, "evm");
    add(s.solana_payout_address, "solana");
    add(s.bitcoin_payout_address, "bitcoin");
  }

  return set;
}

/**
 * Validates a referral code at signup and enforces strict anti-self-referral rules.
 */
export async function resolveReferrerForRegistration(params: {
  referralCode: string | null | undefined;
  newUserId?: string;
  newEmail?: string | null;
  newPayoutWallet: string;
}): Promise<{
  referrerUserId: string | null;
  selfReferralBlocked: boolean;
  invalidCode: boolean;
  reason?: string;
}> {
  const cleanCode = normalizeReferralCode(params.referralCode);
  if (!cleanCode) {
    return {
      referrerUserId: null,
      selfReferralBlocked: false,
      invalidCode: false,
    };
  }

  if (!isValidReferralCodeFormat(cleanCode)) {
    return {
      referrerUserId: null,
      selfReferralBlocked: false,
      invalidCode: true,
      reason: "INVALID_REFERRAL_CODE",
    };
  }

  const referrer = await queryOne<UserRow>(
    "SELECT * FROM users WHERE referral_code = $1 LIMIT 1",
    [cleanCode]
  );

  if (!referrer || referrer.status !== "active") {
    return {
      referrerUserId: null,
      selfReferralBlocked: false,
      invalidCode: true,
      reason: "REFERRER_NOT_FOUND",
    };
  }

  if (params.newUserId && referrer.id === params.newUserId) {
    return {
      referrerUserId: null,
      selfReferralBlocked: true,
      invalidCode: false,
      reason: "SELF_REFERRAL_USER_ID",
    };
  }

  const candidateEmail = (params.newEmail || "").trim().toLowerCase();
  if (candidateEmail && referrer.email_encrypted) {
    try {
      const refEmail = decryptAesGcm(referrer.email_encrypted)
        .trim()
        .toLowerCase();
      if (refEmail && refEmail === candidateEmail) {
        return {
          referrerUserId: null,
          selfReferralBlocked: true,
          invalidCode: false,
          reason: "SELF_REFERRAL_EMAIL_MATCH",
        };
      }
    } catch {
      // Ignore decryption mismatch
    }
  }

  const normalizedCandidateWallet = normalizeAddressForAml(
    params.newPayoutWallet,
    "evm"
  );
  const referrerWallets =
    await collectReferrerOwnedAddressesNormalized(referrer);
  if (
    normalizedCandidateWallet &&
    referrerWallets.has(normalizedCandidateWallet)
  ) {
    return {
      referrerUserId: null,
      selfReferralBlocked: true,
      invalidCode: false,
      reason: "SELF_REFERRAL_WALLET_MATCH",
    };
  }

  return {
    referrerUserId: referrer.id,
    selfReferralBlocked: false,
    invalidCode: false,
  };
}

function hasVerifiedOnChainTreasurySplit(invoice: InvoiceRow): boolean {
  if (invoice.settlement_mode !== "router_split") {
    return false;
  }

  const feePct = Number(invoice.fee_percent);
  const feeUsd = Number(invoice.fee_amount);
  if (
    !Number.isFinite(feePct) ||
    feePct <= 0 ||
    !Number.isFinite(feeUsd) ||
    feeUsd <= 0 ||
    !invoice.tx_hash ||
    !invoice.tx_hash.trim()
  ) {
    return false;
  }

  const treas = (invoice.treasury_wallet || "").trim();
  const merch = (invoice.merchant_wallet || "").trim();
  if (!treas || !merch) {
    return false;
  }

  if (invoice.network === "solana") {
    return isValidSolanaAddress(treas) && treas !== merch;
  }

  if (invoice.network === "bitcoin") {
    if (
      !isValidAddressForScope(treas, "bitcoin") ||
      normalizeAddressForAml(treas, "bitcoin") ===
        normalizeAddressForAml(merch, "bitcoin")
    ) {
      return false;
    }
    try {
      const totalUnits = BigInt(invoice.pay_amount_units || "0");
      const { feeUnits } = computeAtomicSplitUnits(totalUnits, feePct);
      return feeUnits >= BITCOIN_DUST_LIMIT_SATS;
    } catch {
      return false;
    }
  }

  const router = (invoice.router_address || "").trim();
  return (
    isValidEvmAddressFormat(router) &&
    isValidEvmAddressFormat(treas) &&
    treas.toLowerCase() !== SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase() &&
    treas.toLowerCase() !== merch.toLowerCase()
  );
}

/**
 * Idempotently accrues affiliate revenue share when an invoice settles on EVM, Solana, or Bitcoin
 * WITH an active, verified non-zero on-chain treasury split.
 * Strictly guarded by UNIQUE(invoice_id) with ON CONFLICT (invoice_id) DO NOTHING.
 */
export async function recordAffiliateCommissionForInvoice(
  invoiceId: string
): Promise<{
  recorded: boolean;
  commissionUsd?: number;
  commissionRate?: number;
  reason?: string;
}> {
  try {
    const cfg = await getAffiliateProgramConfig();
    if (!cfg.enabled) {
      return { recorded: false, reason: "PROGRAM_DISABLED" };
    }

    const invoice = await queryOne<InvoiceRow>(
      "SELECT * FROM invoices WHERE id = $1",
      [invoiceId]
    );

    if (!invoice || invoice.status !== "paid" || !isRailLocked(invoice)) {
      return { recorded: false, reason: "INVOICE_NOT_PAID" };
    }

    if (invoice.network === "base_sepolia") {
      return { recorded: false, reason: "TESTNET_INVOICE" };
    }

    if (!hasVerifiedOnChainTreasurySplit(invoice)) {
      return { recorded: false, reason: "NO_ONCHAIN_TREASURY_SPLIT" };
    }

    const merchant = await queryOne<Pick<MerchantRow, "id" | "user_id">>(
      "SELECT id, user_id FROM merchants WHERE id = $1",
      [invoice.merchant_id]
    );

    if (!merchant) {
      return { recorded: false, reason: "MERCHANT_NOT_FOUND" };
    }

    const referredUser = await queryOne<
      Pick<UserRow, "id" | "referred_by_user_id">
    >("SELECT id, referred_by_user_id FROM users WHERE id = $1", [
      merchant.user_id,
    ]);

    if (!referredUser?.referred_by_user_id) {
      return { recorded: false, reason: "NO_REFERRER" };
    }

    if (referredUser.referred_by_user_id === referredUser.id) {
      return { recorded: false, reason: "SELF_REFERRAL_GUARD" };
    }

    const referrer = await queryOne<UserRow>(
      "SELECT * FROM users WHERE id = $1 AND status = 'active'",
      [referredUser.referred_by_user_id]
    );

    if (!referrer) {
      return { recorded: false, reason: "REFERRER_INACTIVE" };
    }

    const referrerWallets =
      await collectReferrerOwnedAddressesNormalized(referrer);
    const invMerchantNorm = normalizeAddressForAml(
      invoice.merchant_wallet,
      invoice.network
    );
    if (invMerchantNorm && referrerWallets.has(invMerchantNorm)) {
      return { recorded: false, reason: "SELF_REFERRAL_WALLET_GUARD" };
    }

    const invoiceUsdAmount = Number(invoice.base_amount);
    const feePct = Number(invoice.fee_percent);
    const recordedFeeUsd = Number(invoice.fee_amount);
    if (
      !Number.isFinite(invoiceUsdAmount) ||
      invoiceUsdAmount <= 0 ||
      !Number.isFinite(feePct) ||
      feePct <= 0 ||
      !Number.isFinite(recordedFeeUsd) ||
      recordedFeeUsd <= 0
    ) {
      return { recorded: false, reason: "ZERO_PROTOCOL_FEE" };
    }

    const protocolFeeUsd =
      Math.round(recordedFeeUsd * 1_000_000) / 1_000_000;

    const effectiveRate =
      referrer.affiliate_rate_override !== null &&
      referrer.affiliate_rate_override !== undefined &&
      Number.isFinite(Number(referrer.affiliate_rate_override))
        ? Math.max(0, Math.min(0.9, Number(referrer.affiliate_rate_override)))
        : cfg.defaultRateDecimal;

    if (effectiveRate <= 0) {
      return { recorded: false, reason: "ZERO_COMMISSION_RATE" };
    }

    const commissionUsd =
      Math.round(protocolFeeUsd * effectiveRate * 1_000_000) / 1_000_000;

    if (commissionUsd <= 0) {
      return { recorded: false, reason: "ZERO_COMMISSION_AMOUNT" };
    }

    const insertRes = await execute(
      `INSERT INTO affiliate_commissions (
        id, referrer_user_id, referred_merchant_id, invoice_id,
        chain, token, invoice_usd_amount, protocol_fee_usd,
        commission_rate, commission_usd, status, payout_batch_id, created_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending', NULL, $11)
      ON CONFLICT (invoice_id) DO NOTHING`,
      [
        generateId("afcm"),
        referrer.id,
        merchant.id,
        invoice.id,
        invoice.network,
        invoice.currency,
        invoiceUsdAmount,
        protocolFeeUsd,
        effectiveRate,
        commissionUsd,
        new Date().toISOString(),
      ]
    );

    if (insertRes.rowCount === 0) {
      return { recorded: false, reason: "ALREADY_CREDITED" };
    }

    return {
      recorded: true,
      commissionUsd,
      commissionRate: effectiveRate,
    };
  } catch {
    return { recorded: false, reason: "INTERNAL_ACCRUAL_GUARD" };
  }
}

export interface MerchantAffiliateDashboardView {
  programEnabled: boolean;
  referralCode: string;
  defaultSharePct: number;
  activeSharePct: number;
  isVipOverride: boolean;
  minPayoutUsd: number;
  totalClicks: number;
  referredMerchantsCount: number;
  unpaidBalanceUsd: number;
  lifetimeEarnedUsd: number;
  paidOutTotalUsd: number;
  payoutChain: AffiliatePayoutChain;
  payoutToken: AffiliatePayoutToken;
  payoutAddress: string;
  commissions: Array<
    AffiliateCommissionRow & {
      anonymized_merchant: string;
    }
  >;
  payouts: AffiliatePayoutRow[];
}

export async function getMerchantAffiliateDashboardView(
  userId: string
): Promise<MerchantAffiliateDashboardView> {
  const cfg = await getAffiliateProgramConfig();
  const referralCode = await ensureUserReferralCode(userId);

  const user = await queryOne<UserRow>(
    "SELECT * FROM users WHERE id = $1",
    [userId]
  );
  if (!user) {
    throw new Error("Affiliate user not found");
  }

  const isVipOverride =
    user.affiliate_rate_override !== null &&
    user.affiliate_rate_override !== undefined;
  const activeSharePct = isVipOverride
    ? Math.round(Number(user.affiliate_rate_override) * 10000) / 100
    : cfg.defaultSharePct;

  const clicksRow = await queryOne<{ c: number }>(
    "SELECT COUNT(*)::int AS c FROM affiliate_clicks WHERE referrer_user_id = $1",
    [userId]
  );

  const refUsersRow = await queryOne<{ c: number }>(
    "SELECT COUNT(*)::int AS c FROM users WHERE referred_by_user_id = $1",
    [userId]
  );

  const totalsRow = await queryOne<{
    unpaid: number;
    lifetime: number;
    paid_total: number;
  }>(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'pending' THEN commission_usd ELSE 0 END), 0) AS unpaid,
       COALESCE(SUM(CASE WHEN status IN ('pending', 'paid') THEN commission_usd ELSE 0 END), 0) AS lifetime,
       COALESCE(SUM(CASE WHEN status = 'paid' THEN commission_usd ELSE 0 END), 0) AS paid_total
     FROM affiliate_commissions
     WHERE referrer_user_id = $1`,
    [userId]
  );

  const rawCommissions = await query<AffiliateCommissionRow>(
    `SELECT * FROM affiliate_commissions
     WHERE referrer_user_id = $1
     ORDER BY created_at DESC
     LIMIT 100`,
    [userId]
  );

  const commissions = rawCommissions.map((row) => ({
    ...row,
    invoice_usd_amount: Number(row.invoice_usd_amount),
    protocol_fee_usd: Number(row.protocol_fee_usd),
    commission_rate: Number(row.commission_rate),
    commission_usd: Number(row.commission_usd),
    anonymized_merchant: `mrc_...${row.referred_merchant_id.slice(-4)}`,
  }));

  const rawPayouts = await query<AffiliatePayoutRow>(
    `SELECT * FROM affiliate_payouts
     WHERE affiliate_user_id = $1
     ORDER BY created_at DESC
     LIMIT 50`,
    [userId]
  );

  const payouts = rawPayouts.map((p) => ({
    ...p,
    amount_usd: Number(p.amount_usd),
  }));

  return {
    programEnabled: cfg.enabled,
    referralCode,
    defaultSharePct: cfg.defaultSharePct,
    activeSharePct,
    isVipOverride,
    minPayoutUsd: cfg.minPayoutUsd,
    totalClicks: Number(clicksRow?.c ?? 0),
    referredMerchantsCount: Number(refUsersRow?.c ?? 0),
    unpaidBalanceUsd:
      Math.round(Number(totalsRow?.unpaid ?? 0) * 1_000_000) / 1_000_000,
    lifetimeEarnedUsd:
      Math.round(Number(totalsRow?.lifetime ?? 0) * 1_000_000) / 1_000_000,
    paidOutTotalUsd:
      Math.round(Number(totalsRow?.paid_total ?? 0) * 1_000_000) / 1_000_000,
    payoutChain: (user.affiliate_payout_chain || "base") as AffiliatePayoutChain,
    payoutToken: (user.affiliate_payout_token || "USDC") as AffiliatePayoutToken,
    payoutAddress: user.affiliate_payout_address || "",
    commissions,
    payouts,
  };
}

export async function validateAndSaveAffiliatePayoutSettings(params: {
  userId: string;
  chain: AffiliatePayoutChain;
  token: AffiliatePayoutToken;
  address: string;
}): Promise<{
  ok: boolean;
  error?: string;
  code?: string;
  normalizedAddress?: string;
}> {
  const validChains = new Set<AffiliatePayoutChain>([
    "base",
    "polygon",
    "arbitrum",
    "bsc",
    "solana",
  ]);
  const validTokens = new Set<AffiliatePayoutToken>(["USDC", "USDT"]);

  if (!validChains.has(params.chain)) {
    return {
      ok: false,
      error: "Unsupported affiliate payout network.",
      code: "INVALID_CHAIN",
    };
  }
  if (!validTokens.has(params.token)) {
    return {
      ok: false,
      error: "Unsupported affiliate payout token. Choose USDC or USDT.",
      code: "INVALID_TOKEN",
    };
  }

  const trimmed = params.address.trim();
  if (!trimmed) {
    await execute(
      `UPDATE users
       SET affiliate_payout_chain = $1,
           affiliate_payout_token = $2,
           affiliate_payout_address = '',
           updated_at = $3
       WHERE id = $4`,
      [params.chain, params.token, new Date().toISOString(), params.userId]
    );
    return { ok: true, normalizedAddress: "" };
  }

  if (params.chain === "solana") {
    if (!isValidSolanaAddress(trimmed)) {
      return {
        ok: false,
        error:
          "Invalid Solana Base58 payout address (expected 32-byte decoded public key).",
        code: "INVALID_SOLANA_ADDRESS",
      };
    }
  } else {
    if (!isValidEvmAddressFormat(trimmed)) {
      return {
        ok: false,
        error:
          "Invalid EVM 0x payout address (expected 42-character hex address).",
        code: "INVALID_EVM_ADDRESS",
      };
    }
  }

  const aml = await checkAddressAmlRisk(trimmed, {
    chainScope: params.chain,
    logContext: "merchant_wallet_save",
  });
  if (aml.blocked) {
    return {
      ok: false,
      error:
        "This payout address is restricted under automated AML/sanctions screening.",
      code: "AML_ADDRESS_BLOCKED",
    };
  }

  const normalized =
    params.chain === "solana" ? trimmed : trimmed.toLowerCase();

  await execute(
    `UPDATE users
     SET affiliate_payout_chain = $1,
         affiliate_payout_token = $2,
         affiliate_payout_address = $3,
         updated_at = $4
     WHERE id = $5`,
    [
      params.chain,
      params.token,
      normalized,
      new Date().toISOString(),
      params.userId,
    ]
  );

  return { ok: true, normalizedAddress: normalized };
}

export interface AdminAffiliateRowSummary {
  user_id: string;
  username: string;
  referral_code: string;
  affiliate_rate_override: number | null;
  effective_share_pct: number;
  payout_chain: AffiliatePayoutChain;
  payout_token: AffiliatePayoutToken;
  payout_address: string;
  aml_clean: boolean;
  clicks_count: number;
  referred_merchants_count: number;
  pending_commissions_count: number;
  unpaid_usd: number;
  paid_usd: number;
  eligible_for_payout: boolean;
}

export interface AdminAffiliatesOverview {
  config: {
    enabled: boolean;
    defaultSharePct: number;
    minPayoutUsd: number;
  };
  eligibleQueue: AdminAffiliateRowSummary[];
  affiliates: AdminAffiliateRowSummary[];
  recentPayouts: Array<AffiliatePayoutRow & { username: string }>;
  /**
   * When these figures were read. A payout recorded from them (and from the
   * CSV built from them) covers commissions up to this moment only.
   */
  generated_at: string;
}

export async function getAdminAffiliatesOverview(): Promise<AdminAffiliatesOverview> {
  const generatedAt = new Date().toISOString();
  const cfg = await getAffiliateProgramConfig();

  const rawRows = await query<{
    user_id: string;
    username: string;
    referral_code: string | null;
    affiliate_rate_override: number | null;
    affiliate_payout_chain: string | null;
    affiliate_payout_token: string | null;
    affiliate_payout_address: string | null;
    clicks_count: number;
    referred_merchants_count: number;
    pending_commissions_count: number;
    unpaid_usd: number;
    paid_usd: number;
  }>(
    `SELECT
       u.id AS user_id,
       u.username,
       u.referral_code,
       u.affiliate_rate_override,
       u.affiliate_payout_chain,
       u.affiliate_payout_token,
       u.affiliate_payout_address,
       (SELECT COUNT(*)::int FROM affiliate_clicks ac WHERE ac.referrer_user_id = u.id) AS clicks_count,
       (SELECT COUNT(*)::int FROM users ru WHERE ru.referred_by_user_id = u.id) AS referred_merchants_count,
       (SELECT COUNT(*)::int FROM affiliate_commissions cm WHERE cm.referrer_user_id = u.id AND cm.status = 'pending') AS pending_commissions_count,
       COALESCE((SELECT SUM(cm.commission_usd) FROM affiliate_commissions cm WHERE cm.referrer_user_id = u.id AND cm.status = 'pending'), 0) AS unpaid_usd,
       COALESCE((SELECT SUM(cm.commission_usd) FROM affiliate_commissions cm WHERE cm.referrer_user_id = u.id AND cm.status = 'paid'), 0) AS paid_usd
     FROM users u
     ORDER BY unpaid_usd DESC, referred_merchants_count DESC, u.created_at DESC
     LIMIT 300`
  );

  const screenings = new Map<string, Promise<boolean>>();
  const screen = (address: string, chain: string): Promise<boolean> => {
    const key = `${chain}:${address.toLowerCase()}`;
    let pending = screenings.get(key);
    if (!pending) {
      pending = checkAddressAmlRisk(address, { chainScope: chain })
        .then((r) => !r.blocked)
        .catch(() => true);
      screenings.set(key, pending);
    }
    return pending;
  };
  const affiliates: AdminAffiliateRowSummary[] = await Promise.all(
    rawRows.map(async (r): Promise<AdminAffiliateRowSummary> => {
    const code = r.referral_code || (await ensureUserReferralCode(r.user_id));
    const hasOverride =
      r.affiliate_rate_override !== null &&
      r.affiliate_rate_override !== undefined;
    const effectivePct = hasOverride
      ? Math.round(Number(r.affiliate_rate_override) * 10000) / 100
      : cfg.defaultSharePct;
    const chain = (r.affiliate_payout_chain || "base") as AffiliatePayoutChain;
    const addr = (r.affiliate_payout_address || "").trim();
    const hasBalance = Number(r.unpaid_usd) > 0 || Number(r.pending_commissions_count) > 0;
    const amlClean = addr && hasBalance ? await screen(addr, chain) : true;
    const unpaid = Math.round(Number(r.unpaid_usd) * 1_000_000) / 1_000_000;
    const paid = Math.round(Number(r.paid_usd) * 1_000_000) / 1_000_000;

    return {
      user_id: r.user_id,
      username: r.username,
      referral_code: code,
      affiliate_rate_override:
        r.affiliate_rate_override !== null &&
        r.affiliate_rate_override !== undefined
          ? Number(r.affiliate_rate_override)
          : null,
      effective_share_pct: effectivePct,
      payout_chain: chain,
      payout_token: (r.affiliate_payout_token || "USDC") as AffiliatePayoutToken,
      payout_address: addr,
      aml_clean: amlClean,
      clicks_count: Number(r.clicks_count),
      referred_merchants_count: Number(r.referred_merchants_count),
      pending_commissions_count: Number(r.pending_commissions_count),
      unpaid_usd: unpaid,
      paid_usd: paid,
      eligible_for_payout: unpaid >= cfg.minPayoutUsd,
    };
    })
  );

  const eligibleQueue = affiliates.filter((a) => a.eligible_for_payout);

  const rawRecentPayouts = await query<
    AffiliatePayoutRow & { username: string }
  >(
    `SELECT ap.*, COALESCE(u.username, ap.affiliate_user_id) AS username
     FROM affiliate_payouts ap
     LEFT JOIN users u ON u.id = ap.affiliate_user_id
     ORDER BY ap.created_at DESC
     LIMIT 100`
  );

  const recentPayouts = rawRecentPayouts.map((p) => ({
    ...p,
    amount_usd: Number(p.amount_usd),
  }));

  return {
    config: {
      enabled: cfg.enabled,
      defaultSharePct: cfg.defaultSharePct,
      minPayoutUsd: cfg.minPayoutUsd,
    },
    eligibleQueue,
    affiliates,
    recentPayouts,
    generated_at: generatedAt,
  };
}

export async function recordAdminAffiliateBatchPayout(params: {
  affiliateUserId: string;
  txHash: string;
  notes?: string | null;
  /**
   * Only commissions created up to this time are paid: the moment the admin's
   * figures (and CSV) were read. Later ones stay pending for the next payout.
   */
  cutoffIso?: string;
  /** The amount the admin sent; refused if the pending total differs. */
  expectedAmountUsd?: number;
  adminUserId: string;
  adminUsername: string;
  ipAddress: string;
}): Promise<{
  ok: boolean;
  payoutId?: string;
  amountUsd?: number;
  settledCount?: number;
  error?: string;
  code?: string;
}> {
  const cfg = await getAffiliateProgramConfig();

  const user = await queryOne<UserRow>(
    "SELECT * FROM users WHERE id = $1",
    [params.affiliateUserId]
  );

  if (!user) {
    return { ok: false, error: "Affiliate user not found.", code: "NOT_FOUND" };
  }

  const chain = (user.affiliate_payout_chain || "base") as AffiliatePayoutChain;
  const token = (user.affiliate_payout_token || "USDC") as AffiliatePayoutToken;
  const payoutAddress = (user.affiliate_payout_address || "").trim();

  if (!payoutAddress || !isValidAddressForScope(payoutAddress, chain)) {
    return {
      ok: false,
      error:
        "Affiliate has not configured a valid payout wallet address for their selected network.",
      code: "MISSING_PAYOUT_ADDRESS",
    };
  }

  const aml = await checkAddressAmlRisk(payoutAddress, { chainScope: chain });
  if (aml.blocked) {
    return {
      ok: false,
      error: "Affiliate payout address is blocked by AML screening.",
      code: "AML_ADDRESS_BLOCKED",
    };
  }

  const cleanTx = params.txHash.trim();
  const validTx =
    chain === "solana"
      ? isValidSolanaSignature(cleanTx)
      : /^0x[0-9a-fA-F]{64}$/.test(cleanTx);

  if (!validTx) {
    return {
      ok: false,
      error:
        chain === "solana"
          ? "Provide a valid Base58 Solana transaction signature."
          : "Provide a valid 66-character 0x EVM transaction hash.",
      code: "MALFORMED_TX_HASH",
    };
  }

  const payoutId = generateId("afp");
  const now = new Date().toISOString();
  const cutoff =
    params.cutoffIso && Number.isFinite(Date.parse(params.cutoffIso))
      ? new Date(Math.min(Date.parse(params.cutoffIso), Date.now())).toISOString()
      : now;
  const cleanNotes = params.notes?.trim().slice(0, 240) || null;

  // One transaction: the commissions are locked, totalled, recorded and
  // marked paid together, so two submissions cannot pay them twice.
  type Outcome =
    | { ok: true; amountUsd: number; settledCount: number }
    | { ok: false; error: string; code: string };
  let outcome: Outcome;
  try {
    outcome = await withTransaction(async (client): Promise<Outcome> => {
      const locked = await client.query<{ id: string; commission_usd: number }>(
        `SELECT id, commission_usd FROM affiliate_commissions
         WHERE referrer_user_id = $1 AND status = 'pending' AND created_at <= $2
         FOR UPDATE`,
        [user.id, cutoff]
      );
      const ids = locked.rows.map((r) => r.id);
      const amountUsd =
        Math.round(
          locked.rows.reduce((sum, r) => sum + Number(r.commission_usd || 0), 0) * 1_000_000
        ) / 1_000_000;
      if (ids.length === 0 || amountUsd < cfg.minPayoutUsd) {
        return {
          ok: false,
          error: `Unpaid balance ($${amountUsd.toFixed(2)}) has not reached the $${cfg.minPayoutUsd.toFixed(2)} minimum payout threshold.`,
          code: "BELOW_MIN_PAYOUT",
        };
      }
      if (
        typeof params.expectedAmountUsd === "number" &&
        Math.abs(params.expectedAmountUsd - amountUsd) > 0.005
      ) {
        return {
          ok: false,
          error: `The unpaid balance is now $${amountUsd.toFixed(2)}, not the $${params.expectedAmountUsd.toFixed(2)} you exported. Reload and export again.`,
          code: "AMOUNT_CHANGED",
        };
      }
      await client.query(
        `INSERT INTO affiliate_payouts (
          id, affiliate_user_id, amount_usd, payout_chain, payout_token,
          payout_address, tx_hash, status, paid_by_admin_id, notes, created_at
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'completed', $8, $9, $10)`,
        [
          payoutId,
          user.id,
          amountUsd,
          chain,
          token,
          payoutAddress,
          cleanTx,
          params.adminUserId,
          cleanNotes,
          now,
        ]
      );

      const upd = await client.query(
        `UPDATE affiliate_commissions
         SET status = 'paid', payout_batch_id = $1
         WHERE id = ANY($2::text[]) AND status = 'pending'`,
        [payoutId, ids]
      );
      return { ok: true, amountUsd, settledCount: upd.rowCount ?? 0 };
    });
  } catch (err) {
    if ((err as { code?: string })?.code === "23505") {
      return {
        ok: false,
        error: "This transaction is already recorded as a payout.",
        code: "DUPLICATE_TX",
      };
    }
    throw err;
  }
  if (!outcome.ok) {
    return { ok: false, error: outcome.error, code: outcome.code };
  }
  const { amountUsd, settledCount } = outcome;

  await logAdminAudit({
    adminUserId: params.adminUserId,
    adminUsername: params.adminUsername,
    action: "ADMIN_AFFILIATE_PAYOUT_RECORDED",
    target: user.id,
    details: {
      payout_id: payoutId,
      affiliate_username: user.username,
      amount_usd: amountUsd,
      payout_chain: chain,
      payout_token: token,
      payout_address: payoutAddress,
      tx_hash: cleanTx,
      commissions_settled: settledCount,
    },
    ipAddress: params.ipAddress,
  });

  return {
    ok: true,
    payoutId,
    amountUsd,
    settledCount,
  };
}

export async function updateAdminAffiliateSettings(params: {
  enabled: boolean;
  defaultSharePct: number;
  minPayoutUsd: number;
  adminUserId: string;
  adminUsername: string;
  ipAddress: string;
}): Promise<void> {
  const cleanPct = Math.max(
    1,
    Math.min(80, Number(params.defaultSharePct) || 20)
  );
  const cleanMin = Math.max(
    1,
    Math.min(10000, Number(params.minPayoutUsd) || 10)
  );

  await setSystemSetting("affiliate_enabled", params.enabled ? "true" : "false");
  await setSystemSetting("affiliate_default_share_pct", String(cleanPct));
  await setSystemSetting("affiliate_min_payout_usd", String(cleanMin));

  await logAdminAudit({
    adminUserId: params.adminUserId,
    adminUsername: params.adminUsername,
    action: "ADMIN_AFFILIATE_SETTINGS_UPDATED",
    target: "system_settings",
    details: {
      affiliate_enabled: params.enabled,
      affiliate_default_share_pct: cleanPct,
      affiliate_min_payout_usd: cleanMin,
    },
    ipAddress: params.ipAddress,
  });
}
