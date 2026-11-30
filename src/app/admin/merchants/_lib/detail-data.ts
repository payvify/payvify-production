import { query, queryOne, type MerchantRow } from "@/lib/db";
import { decryptAesGcm } from "@/lib/security";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { describeStorePaymentMethods, type PaymentMethod } from "@/lib/payment-methods";
import { getWhiteLabelStatus } from "@/lib/whitelabel";
import { describeFeeBalance, resolveFeeBalanceLimit } from "@/lib/fee-ledger";
import { getAffiliateProgramConfig } from "@/lib/affiliates";
import { maskChatId, parseTelegramPrefs } from "@/lib/telegram";
import { normalizeAddressForAml } from "@/lib/chain-constants";
import { fillRevenueDays } from "@/components/MerchantRevenuePanel";
import {
  DETAIL_SQL,
  LOGIN_FAILURE_EVENTS,
  LOGIN_SUCCESS_EVENTS,
  PAYOUT_ADDRESS_FIELDS,
  auditTargetMentions,
  averageAmount,
  buildInvoiceListQueries,
  checkPayoutAddress,
  classifyLoginEvent,
  conversionRate,
  effectiveInvoiceStatus,
  explorerTxUrl,
  latestSignIn,
  maskEmail,
  noteFromDetailsJson,
  openingBalanceBefore,
  parseInvoiceFilters,
  summarizeLoginIps,
  webhookEventName,
  withRunningBalance,
  type AmlListing,
  type LoginEventRow,
  type MerchantDetail,
  type MerchantDetailStore,
  type PaymentMethodView,
  type SearchParamsRecord,
} from "@/lib/admin-merchant-detail";

/**
 * Everything the super admin sees about one account, read with SELECTs only.
 *
 * Nothing here writes: no expireOverdueInvoices (the invoice state is worked
 * out from expires_at instead), no ensureUserReferralCode, no AML oracle call.
 * Secrets are never selected (see DETAIL_SQL). The email is decrypted here to
 * match contact messages and only its masked form leaves this function.
 *
 * A section that fails to load is listed in `sectionErrors` and left empty, so
 * one broken table never hides the rest of the account.
 */

type StoreRow = Pick<
  MerchantRow,
  | "id"
  | "user_id"
  | "name"
  | "website_url"
  | "api_key_prefix"
  | "callback_url"
  | "default_settlement_mode"
  | "wallet_base"
  | "wallet_polygon"
  | "wallet_arbitrum"
  | "wallet_bsc"
  | "wallet_base_sepolia"
  | "solana_payout_address"
  | "bitcoin_payout_address"
  | "created_at"
  | "updated_at"
> & {
  allow_direct_settlement: number;
  litecoin_payout_address: string;
  dogecoin_payout_address: string;
  tron_payout_address: string;
  is_whitelabel: number;
  whitelabel_brand_name: string | null;
  whitelabel_logo_asset: string | null;
  whitelabel_accent_color: string | null;
  whitelabel_support_email: string | null;
};

interface AccountRow {
  id: string;
  username: string;
  role: string;
  status: string;
  is_verified: number;
  two_fa_enabled: number;
  default_payout_wallet: string;
  email_encrypted: string | null;
  telegram_chat_id: string | null;
  telegram_username: string | null;
  telegram_prefs: string | null;
  telegram_pending_chat_id: string | null;
  telegram_pending_username: string | null;
  telegram_pending_at: string | null;
  dashboard_mode: string;
  bio: string | null;
  mode_onboarded: number;
  referral_code: string | null;
  referred_by_user_id: string | null;
  affiliate_rate_override: number | null;
  affiliate_payout_chain: string;
  affiliate_payout_token: string;
  affiliate_payout_address: string;
  created_at: string;
  updated_at: string;
}

/**
 * describeStorePaymentMethods takes the fee balance state as an optional
 * second argument (contract C2). Typed here so this file compiles against the
 * version with and without it.
 */
type DescribeMethods = (
  store: Parameters<typeof describeStorePaymentMethods>[0],
  options?: { feeBalanceBlocked?: boolean }
) => Promise<PaymentMethod[]>;
const describeMethods: DescribeMethods = describeStorePaymentMethods;

export interface LoadMerchantDetailOptions {
  /** inv_status, inv_store and inv_network from the page URL. */
  invoiceParams?: SearchParamsRecord;
  invoiceLimit?: number;
  ledgerLimit?: number;
  securityLimit?: number;
  webhookLimit?: number;
}

/** A user id as the app creates them (usr_ + hex); anything else cannot exist. */
export function isPlausibleUserId(value: string): boolean {
  return /^[A-Za-z0-9_-]{3,80}$/.test(value);
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

/**
 * The account's own fee balance limit, read as the invoice gate reads it
 * (readFeeBalanceLimitOverride in fee-ledger-store.ts): before the column
 * exists (PostgreSQL 42703, schema_fee_limit_override_v1 not run yet) no
 * account has a limit of its own, so the platform default is the limit in
 * force and is known. Any other failure is thrown, and the limit is then
 * shown as not known.
 */
async function readOwnFeeLimit(userId: string): Promise<{ fee_balance_limit_usd: string | null } | null> {
  try {
    return await queryOne<{ fee_balance_limit_usd: string | null }>(DETAIL_SQL.feeLimit, [userId]);
  } catch (err) {
    if (err && typeof err === "object" && (err as { code?: unknown }).code === "42703") {
      return { fee_balance_limit_usd: null };
    }
    throw err;
  }
}

export async function loadMerchantDetail(
  userId: string,
  options: LoadMerchantDetailOptions = {}
): Promise<MerchantDetail | null> {
  if (!isPlausibleUserId(userId)) return null;

  const account = await queryOne<AccountRow>(DETAIL_SQL.account, [userId]);
  if (!account) return null;

  const sectionErrors: string[] = [];
  async function attempt<T>(section: string, work: () => Promise<T>, fallback: T): Promise<T> {
    try {
      return await work();
    } catch (err) {
      if (!sectionErrors.includes(section)) sectionErrors.push(section);
      console.error(
        `[Payvify Admin] Merchant detail section "${section}" failed:`,
        err instanceof Error ? err.message : err
      );
      return fallback;
    }
  }

  const stores = await query<StoreRow>(DETAIL_SQL.stores, [userId]);
  const storeIds = stores.map((s) => s.id);
  const storeNames = new Map(stores.map((s) => [s.id, s.name]));
  const hasStores = storeIds.length > 0;

  const now = new Date();
  const nowIso = now.toISOString();
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  // The chart's 30 UTC days, today included (fillRevenueDays uses the same window).
  const windowStartIso = new Date(startOfToday - 29 * 86_400_000).toISOString();
  const rolling30Iso = new Date(now.getTime() - 30 * 86_400_000).toISOString();

  let email: string | null = null;
  if (account.email_encrypted) {
    try {
      email = decryptAesGcm(account.email_encrypted).trim() || null;
    } catch {
      email = null;
      sectionErrors.push("email");
    }
  }

  const invoiceFilters = parseInvoiceFilters(options.invoiceParams, storeIds);
  const invoiceQueries = buildInvoiceListQueries(storeIds, invoiceFilters, nowIso, options.invoiceLimit ?? 100);

  // Every address the account uses, in the form the AML tables store it.
  const payoutChecks = stores.map((store) =>
    PAYOUT_ADDRESS_FIELDS.map((f) => ({
      ...f,
      ...checkPayoutAddress(f.network, store[f.field]),
    }))
  );
  const amlAddresses = new Set<string>();
  for (const checks of payoutChecks) for (const c of checks) if (c.amlKey) amlAddresses.add(c.amlKey);
  const defaultWallet = (account.default_payout_wallet || "").trim();
  if (defaultWallet) amlAddresses.add(normalizeAddressForAml(defaultWallet));
  const affiliateAddress = (account.affiliate_payout_address || "").trim();
  if (affiliateAddress) {
    amlAddresses.add(normalizeAddressForAml(affiliateAddress, account.affiliate_payout_chain || "all"));
  }
  const amlAddressList = [...amlAddresses];

  const [
    runtime,
    feeLimitRow,
    feeTotals,
    kpiRow,
    storeVolumes,
    revenueDayRows,
    revenueMethodRows,
    lifetimeMixRows,
    invoiceRows,
    invoiceCountRow,
    ledgerRows,
    webhookRows,
    webhookStats,
    securityRows,
    loginRows,
    failedRow,
    affiliateConfig,
    affiliateCounts,
    referredRows,
    commissionTotals,
    commissionRows,
    payoutRows,
    generatedRow,
    referrer,
    telegramChat,
    contactRows,
    amlEventRows,
    amlListedRows,
    auditCandidates,
    noteRows,
  ] = await Promise.all([
    getRuntimeConfig(),
    // Undefined (not null) when the read fails: the limit in force is then not known.
    attempt<{ fee_balance_limit_usd: string | null } | null | undefined>(
      "fee-limit",
      () => readOwnFeeLimit(userId),
      undefined
    ),
    attempt(
      "fee-ledger",
      () =>
        queryOne<{
          balance: string;
          accrued: string;
          surcharges: string;
          payments: string;
          adjustments: string;
          entries: number;
        }>(DETAIL_SQL.feeTotals, [userId]),
      null
    ),
    attempt(
      "overview",
      () =>
        hasStores
          ? queryOne<{
              paid_count: number;
              lifetime_usd: number;
              paid_30d_count: number;
              volume_30d_usd: number;
              expired_count: number;
              open_count: number;
              open_usd: number;
              onchain_fees_usd: number;
              unique_payers: number;
              invoice_count: number;
              first_invoice_at: string | null;
              last_paid_at: string | null;
            }>(DETAIL_SQL.invoiceKpis, [storeIds, windowStartIso, nowIso])
          : Promise.resolve(null),
      null
    ),
    attempt(
      "stores",
      () =>
        hasStores
          ? query<{
              merchant_id: string;
              paid_count: number;
              settled_usd: number;
              invoice_count: number;
              last_invoice_at: string | null;
            }>(DETAIL_SQL.storeVolumes, [storeIds])
          : Promise.resolve([]),
      []
    ),
    attempt(
      "revenue",
      () =>
        hasStores
          ? query<{ day: string; gross: number; n: number }>(DETAIL_SQL.revenueDays, [storeIds, windowStartIso])
          : Promise.resolve([]),
      []
    ),
    attempt(
      "revenue",
      () =>
        hasStores
          ? query<{ currency: string; network: string; gross: number; n: number }>(DETAIL_SQL.revenueMethods, [
              storeIds,
              windowStartIso,
            ])
          : Promise.resolve([]),
      []
    ),
    attempt(
      "revenue",
      () =>
        hasStores
          ? query<{ currency: string; network: string; n: number; gross: number; onchain_fees: number }>(
              DETAIL_SQL.lifetimeMix,
              [storeIds]
            )
          : Promise.resolve([]),
      []
    ),
    attempt(
      "invoices",
      () =>
        hasStores
          ? query<{
              id: string;
              merchant_id: string;
              order_id: string;
              base_amount: number;
              pay_amount: string;
              currency: string | null;
              network: string | null;
              status: string;
              kind: string;
              tx_hash: string | null;
              tx_verified_at: string | null;
              payer_wallet: string | null;
              settlement_mode: string;
              allow_open_amount: number;
              customer_rail: number;
              amount_currency: string | null;
              requested_amount: number | null;
              fee_amount: string;
              paid_at: string | null;
              expires_at: string;
              created_at: string;
            }>(invoiceQueries.list.sql, invoiceQueries.list.params)
          : Promise.resolve([]),
      []
    ),
    attempt(
      "invoices",
      () =>
        hasStores
          ? queryOne<{ total: number }>(invoiceQueries.count.sql, invoiceQueries.count.params)
          : Promise.resolve(null),
      null
    ),
    attempt(
      "fee-ledger",
      () =>
        query<{
          id: string;
          merchant_id: string;
          kind: string;
          amount_usd: string;
          invoice_id: string | null;
          network: string | null;
          note: string | null;
          created_at: string;
        }>(DETAIL_SQL.feeLedger, [userId, Math.max(1, Math.min(20_000, options.ledgerLimit ?? 1000))]),
      []
    ),
    attempt(
      "webhooks",
      () =>
        hasStores
          ? query<{
              id: string;
              invoice_id: string;
              merchant_id: string;
              target_url: string;
              payload_json: string | null;
              http_status: number | null;
              response_excerpt: string;
              attempt_number: number;
              success: number;
              created_at: string;
            }>(DETAIL_SQL.webhookDeliveries, [storeIds, Math.max(1, Math.min(1000, options.webhookLimit ?? 100))])
          : Promise.resolve([]),
      []
    ),
    attempt(
      "webhooks",
      () =>
        hasStores
          ? queryOne<{
              attempts: number;
              delivered: number;
              invoices: number;
              invoices_delivered: number;
              last_failure_at: string | null;
            }>(DETAIL_SQL.webhookStats, [storeIds])
          : Promise.resolve(null),
      null
    ),
    attempt(
      "security",
      () =>
        query<{
          id: string;
          event_type: string;
          ip_address: string;
          user_agent: string | null;
          severity: string;
          details: string;
          created_at: string;
        }>(DETAIL_SQL.securityTimeline, [userId, Math.max(1, Math.min(5000, options.securityLimit ?? 200))]),
      []
    ),
    attempt(
      "security",
      () =>
        query<LoginEventRow>(DETAIL_SQL.loginEvents, [
          userId,
          [...LOGIN_SUCCESS_EVENTS, ...LOGIN_FAILURE_EVENTS],
          5000,
        ]),
      []
    ),
    attempt(
      "security",
      () => queryOne<{ failed: number }>(DETAIL_SQL.failedLoginsSince, [userId, [...LOGIN_FAILURE_EVENTS], rolling30Iso]),
      null
    ),
    attempt("affiliates", () => getAffiliateProgramConfig(), null),
    attempt(
      "affiliates",
      () =>
        queryOne<{ clicks: number; clicks_30d: number; referred_count: number }>(DETAIL_SQL.affiliateCounts, [
          userId,
          rolling30Iso,
        ]),
      null
    ),
    attempt(
      "affiliates",
      () =>
        query<{ id: string; username: string; status: string; created_at: string }>(DETAIL_SQL.referredAccounts, [
          userId,
          100,
        ]),
      []
    ),
    attempt(
      "affiliates",
      () =>
        queryOne<{ earned: number; pending: number; paid: number; reversed: number; entries: number }>(
          DETAIL_SQL.commissionTotals,
          [userId]
        ),
      null
    ),
    attempt(
      "affiliates",
      () =>
        query<{
          id: string;
          referred_merchant_id: string;
          invoice_id: string;
          chain: string;
          token: string;
          invoice_usd_amount: number;
          protocol_fee_usd: number;
          commission_rate: number;
          commission_usd: number;
          status: string;
          payout_batch_id: string | null;
          created_at: string;
        }>(DETAIL_SQL.commissions, [userId, 50]),
      []
    ),
    attempt(
      "affiliates",
      () =>
        query<{
          id: string;
          amount_usd: number;
          payout_chain: string;
          payout_token: string;
          payout_address: string;
          tx_hash: string;
          status: string;
          notes: string | null;
          created_at: string;
        }>(DETAIL_SQL.payouts, [userId, 50]),
      []
    ),
    attempt(
      "affiliates",
      () =>
        hasStores
          ? queryOne<{ entries: number; usd: number }>(DETAIL_SQL.commissionsGenerated, [storeIds])
          : Promise.resolve(null),
      null
    ),
    attempt(
      "affiliates",
      () =>
        account.referred_by_user_id
          ? queryOne<{ id: string; username: string; status: string }>(DETAIL_SQL.accountName, [
              account.referred_by_user_id,
            ])
          : Promise.resolve(null),
      null
    ),
    attempt(
      "telegram",
      () =>
        account.telegram_chat_id
          ? queryOne<{
              chat_id: string;
              username: string | null;
              first_name: string | null;
              chat_type: string | null;
              last_command: string | null;
              first_seen_at: string;
              last_seen_at: string;
            }>(DETAIL_SQL.telegramChat, [account.telegram_chat_id])
          : Promise.resolve(null),
      null
    ),
    attempt(
      "contact",
      () =>
        email
          ? query<{
              id: string;
              name: string;
              category: string;
              subject: string;
              message: string;
              status: string;
              admin_notes: string | null;
              reply_body: string | null;
              replied_at: string | null;
              replied_by: string | null;
              email_delivery_status: string;
              created_at: string;
            }>(DETAIL_SQL.contactMessages, [email.toLowerCase(), 50])
          : Promise.resolve([]),
      []
    ),
    attempt(
      "aml",
      () =>
        hasStores || amlAddressList.length > 0
          ? query<{
              id: string;
              address: string;
              context: string;
              invoice_id: string | null;
              action_taken: string;
              risk_category: string | null;
              created_at: string;
            }>(DETAIL_SQL.amlEvents, [storeIds, amlAddressList, 100])
          : Promise.resolve([]),
      []
    ),
    attempt(
      "aml",
      () =>
        amlAddressList.length > 0
          ? query<{
              address: string;
              chain_scope: string;
              risk_category: string;
              source: string;
              reason: string | null;
              is_active: number;
              created_at: string;
            }>(DETAIL_SQL.amlListed, [amlAddressList])
          : Promise.resolve([]),
      []
    ),
    attempt(
      "admin-history",
      () =>
        query<{
          id: string;
          admin_user_id: string;
          admin_username: string;
          action: string;
          target: string;
          details_json: string;
          ip_address: string;
          created_at: string;
        }>(DETAIL_SQL.adminHistory, [[userId, ...storeIds], 400]),
      []
    ),
    attempt(
      "notes",
      () =>
        query<{ id: string; admin_username: string; target: string; details_json: string; created_at: string }>(
          DETAIL_SQL.notes,
          [userId, 200]
        ),
      []
    ),
  ]);

  // --- Fee balance and the limit in force -------------------------------
  // The account's own limit when it has one, else the platform default: the
  // rule the invoice gate applies (fee-ledger-store getFeeBalanceLimitForUser).
  // When the account's own limit could not be read, the limit in force is not
  // known: nothing below presents the platform default as that limit.
  const feeLimitKnown = feeLimitRow !== undefined;
  const feeLimit = resolveFeeBalanceLimit(feeLimitRow?.fee_balance_limit_usd ?? null, runtime.feeBalanceLimitUsd);
  const feeBalanceRaw = num(feeTotals?.balance);
  const feeState = describeFeeBalance(feeBalanceRaw, feeLimit.limitUsd);
  const feeBalanceAtLimit = feeLimitKnown && feeState.blocked;

  // --- Stores --------------------------------------------------------------
  const volumes = new Map(storeVolumes.map((v) => [v.merchant_id, v]));
  const listedByAddress = new Map<string, AmlListing[]>();
  for (const row of amlListedRows) {
    const list = listedByAddress.get(row.address) ?? [];
    list.push({
      address: row.address,
      chainScope: row.chain_scope,
      riskCategory: row.risk_category,
      source: row.source,
      reason: row.reason,
      active: Number(row.is_active) === 1,
    });
    listedByAddress.set(row.address, list);
  }

  const storeViews: MerchantDetailStore[] = await Promise.all(
    stores.map(async (store, index) => {
      const [methods, whiteLabel] = await Promise.all([
        attempt(
          "payment-methods",
          async () =>
            // With the limit not known, the statuses leave the fee balance out
            // and the Stores section says so (StoreCard, feeLimitKnown).
            (await describeMethods(store, { feeBalanceBlocked: feeBalanceAtLimit })).map((method): PaymentMethodView => {
              const m = method as PaymentMethod & { min_usd?: number; max_usd?: number; fee_percent?: number };
              return {
                network: m.network,
                networkName: m.network_name,
                currency: m.currency,
                tokenStandard: m.token_standard,
                status: String(m.status),
                fee: String(m.fee),
                minUsd: Number.isFinite(Number(m.min_usd)) ? Number(m.min_usd) : null,
                maxUsd: Number.isFinite(Number(m.max_usd)) ? Number(m.max_usd) : null,
                feePercent: Number.isFinite(Number(m.fee_percent)) ? Number(m.fee_percent) : null,
              };
            }),
          null as PaymentMethodView[] | null
        ),
        attempt("white-label", () => getWhiteLabelStatus(store, runtime), null),
      ]);
      const volume = volumes.get(store.id);
      return {
        id: store.id,
        name: store.name,
        websiteUrl: store.website_url,
        callbackUrl: store.callback_url,
        apiKeyPrefix: store.api_key_prefix,
        defaultSettlementMode: store.default_settlement_mode,
        allowDirectSettlement: Number(store.allow_direct_settlement) === 1,
        createdAt: store.created_at,
        updatedAt: store.updated_at,
        paidCount: num(volume?.paid_count),
        settledUsd: num(volume?.settled_usd),
        invoiceCount: num(volume?.invoice_count),
        lastInvoiceAt: volume?.last_invoice_at ?? null,
        payoutAddresses: payoutChecks[index].map((c) => ({
          ...c,
          aml: c.amlKey ? listedByAddress.get(c.amlKey) ?? [] : [],
        })),
        whiteLabel: whiteLabel
          ? {
              enabled: whiteLabel.enabled,
              active: whiteLabel.active,
              suspended: whiteLabel.suspended,
              brandName: whiteLabel.brandName,
              logoUrl: whiteLabel.logoUrl,
              accentColor: whiteLabel.accentColor,
              supportEmail: whiteLabel.supportEmail,
              settledVolumeUsd: whiteLabel.settledVolumeUsd,
              thresholdUsd: whiteLabel.thresholdUsd,
              surchargePercent: whiteLabel.surchargePercent,
              freeTierUnlocked: whiteLabel.freeTierUnlocked,
            }
          : null,
        paymentMethods: methods,
      };
    })
  );

  // --- Fee ledger with the running balance ---------------------------------
  const ledgerAscending = withRunningBalance(
    ledgerRows.map((r) => ({ ...r, amount_usd: num(r.amount_usd) })),
    openingBalanceBefore(feeTotals?.balance ?? 0, ledgerRows.map((r) => ({ ...r, amount_usd: num(r.amount_usd) })))
  );
  const ledgerEntries = ledgerAscending.reverse().map((r) => ({
    id: r.id,
    storeId: r.merchant_id,
    kind: r.kind,
    amountUsd: r.amount_usd,
    balanceAfterUsd: r.balance_after_usd,
    invoiceId: r.invoice_id,
    network: r.network,
    note: r.note,
    createdAt: r.created_at,
  }));

  // --- Security --------------------------------------------------------------
  const signIn = latestSignIn(loginRows);
  const recentFailures = loginRows
    .filter((r) => classifyLoginEvent(r.event_type) === "failure" && String(r.created_at) >= rolling30Iso)
    .slice(0, 20);

  // --- Admin history and notes ----------------------------------------------
  const historyIds = [userId, ...storeIds];
  const adminHistory = auditCandidates
    .filter((row) => row.action !== "ADMIN_MERCHANT_NOTE" && auditTargetMentions(row.target, historyIds))
    .slice(0, 200)
    .map((row) => ({
      id: row.id,
      adminUsername: row.admin_username,
      action: row.action,
      target: row.target,
      detailsJson: row.details_json,
      ipAddress: row.ip_address,
      createdAt: row.created_at,
    }));
  const notes = noteRows
    .filter((row) => auditTargetMentions(row.target, [userId]))
    .map((row) => ({
      id: row.id,
      adminUsername: row.admin_username,
      note: noteFromDetailsJson(row.details_json),
      createdAt: row.created_at,
    }))
    .filter((row) => row.note);

  // --- Affiliates ------------------------------------------------------------
  const overrideRaw = account.affiliate_rate_override;
  const hasOverride = overrideRaw !== null && overrideRaw !== undefined && Number.isFinite(Number(overrideRaw));
  const defaultSharePct = affiliateConfig?.defaultSharePct ?? 0;

  const paidCount = num(kpiRow?.paid_count);
  const lifetimeUsd = num(kpiRow?.lifetime_usd);
  const expiredCount = num(kpiRow?.expired_count);
  const attempts = num(webhookStats?.attempts);
  const delivered = num(webhookStats?.delivered);

  return {
    generatedAt: nowIso,
    account: {
      id: account.id,
      username: account.username,
      role: account.role,
      status: account.status,
      isVerified: Number(account.is_verified) === 1,
      twoFaEnabled: Number(account.two_fa_enabled) === 1,
      defaultPayoutWallet: account.default_payout_wallet || "",
      dashboardMode: account.dashboard_mode === "developer" ? "developer" : "freelancer",
      modeOnboarded: Number(account.mode_onboarded) === 1,
      bio: account.bio,
      createdAt: account.created_at,
      updatedAt: account.updated_at,
      emailOnFile: Boolean(account.email_encrypted),
      emailMasked: email ? maskEmail(email) : null,
      referralCode: account.referral_code || null,
      referredBy: account.referred_by_user_id
        ? { id: account.referred_by_user_id, username: referrer?.username ?? null }
        : null,
      affiliateRateOverride: hasOverride ? Number(overrideRaw) : null,
      affiliatePayoutChain: account.affiliate_payout_chain || "base",
      affiliatePayoutToken: account.affiliate_payout_token || "USDC",
      affiliatePayoutAddress: account.affiliate_payout_address || "",
    },
    lastSignIn: signIn
      ? { at: signIn.created_at, ip: (signIn.ip_address || "").trim(), userAgent: signIn.user_agent ?? null }
      : null,
    kpis: {
      lifetimeVolumeUsd: lifetimeUsd,
      volume30dUsd: num(kpiRow?.volume_30d_usd),
      paid30dCount: num(kpiRow?.paid_30d_count),
      paidCount,
      expiredCount,
      conversion: conversionRate(paidCount, expiredCount),
      averagePaymentUsd: averageAmount(lifetimeUsd, paidCount),
      openCount: num(kpiRow?.open_count),
      openUsd: num(kpiRow?.open_usd),
      onChainFeesUsd: num(kpiRow?.onchain_fees_usd),
      feeAccrualsUsd: num(feeTotals?.accrued),
      whiteLabelSurchargesUsd: num(feeTotals?.surcharges),
      // Payments are negative rows; shown as the amount paid.
      feePaymentsUsd: -num(feeTotals?.payments),
      feeAdjustmentsUsd: num(feeTotals?.adjustments),
      feeBalanceUsd: feeState.balanceUsd,
      feeBalanceRawUsd: feeBalanceRaw,
      feeBalanceAtLimit,
      feeLimitUsd: feeState.limitUsd,
      feeLimitSource: feeLimit.source,
      feeLimitDefaultUsd: runtime.feeBalanceLimitUsd,
      feeLimitKnown,
      uniquePayers: num(kpiRow?.unique_payers),
      invoiceCount: num(kpiRow?.invoice_count),
      firstInvoiceAt: kpiRow?.first_invoice_at ?? null,
      lastPaidAt: kpiRow?.last_paid_at ?? null,
    },
    revenue: {
      days: fillRevenueDays(
        revenueDayRows.map((r) => ({ day: r.day, grossUsd: num(r.gross), count: num(r.n) })),
        30,
        now
      ),
      methods30d: revenueMethodRows.map((r) => ({
        currency: r.currency,
        network: r.network,
        count: num(r.n),
        grossUsd: num(r.gross),
      })),
      lifetimeMix: lifetimeMixRows.map((r) => ({
        currency: r.currency,
        network: r.network,
        count: num(r.n),
        grossUsd: num(r.gross),
        onChainFeesUsd: num(r.onchain_fees),
      })),
    },
    platform: {
      feePercent: runtime.effectiveFeePercent,
      minInvoiceUsd: runtime.minInvoiceUsd,
      maxInvoiceUsd: runtime.maxInvoiceUsd,
    },
    stores: storeViews,
    invoices: {
      filters: invoiceFilters,
      total: num(invoiceCountRow?.total),
      rows: invoiceRows.map((r) => {
        const effective = effectiveInvoiceStatus(r, nowIso);
        return {
          id: r.id,
          storeId: r.merchant_id,
          storeName: storeNames.get(r.merchant_id) ?? r.merchant_id,
          orderId: r.order_id,
          baseAmountUsd: num(r.base_amount),
          payAmount: r.pay_amount || "",
          currency: r.currency,
          network: r.network,
          status: effective.status,
          storedStatus: r.status,
          overdue: effective.overdue,
          kind: r.kind || "payment",
          txHash: r.tx_hash,
          txUrl: explorerTxUrl(r.network, r.tx_hash),
          payerWallet: r.payer_wallet,
          settlementMode: r.settlement_mode,
          openAmount: Number(r.allow_open_amount) === 1,
          customerRail: Number(r.customer_rail) === 1,
          amountCurrency: r.amount_currency,
          requestedAmount:
            r.requested_amount === null || r.requested_amount === undefined ? null : num(r.requested_amount),
          feeAmountUsd: num(r.fee_amount),
          createdAt: r.created_at,
          paidAt: r.paid_at,
          expiresAt: r.expires_at,
        };
      }),
    },
    feeLedger: {
      totalEntries: num(feeTotals?.entries),
      entries: ledgerEntries,
    },
    webhooks: {
      attempts,
      delivered,
      successRate: attempts > 0 ? delivered / attempts : null,
      invoices: num(webhookStats?.invoices),
      invoicesDelivered: num(webhookStats?.invoices_delivered),
      lastFailureAt: webhookStats?.last_failure_at ?? null,
      rows: webhookRows.map((w) => ({
        id: w.id,
        invoiceId: w.invoice_id,
        storeId: w.merchant_id,
        targetUrl: w.target_url,
        event: webhookEventName(w.payload_json),
        httpStatus: w.http_status === null || w.http_status === undefined ? null : num(w.http_status),
        attempt: num(w.attempt_number),
        success: Number(w.success) === 1,
        responseExcerpt: w.response_excerpt || "",
        createdAt: w.created_at,
      })),
    },
    security: {
      timeline: securityRows.map((s) => ({
        id: s.id,
        eventType: s.event_type,
        ipAddress: s.ip_address,
        userAgent: s.user_agent,
        severity: s.severity,
        details: s.details,
        createdAt: s.created_at,
      })),
      ipSummary: summarizeLoginIps(loginRows),
      failedLast30d: num(failedRow?.failed),
      recentFailures,
    },
    affiliates: {
      programEnabled: affiliateConfig?.enabled ?? false,
      defaultSharePct,
      activeSharePct: hasOverride ? Math.round(Number(overrideRaw) * 10000) / 100 : defaultSharePct,
      isOverride: hasOverride,
      minPayoutUsd: affiliateConfig?.minPayoutUsd ?? 0,
      clicks: num(affiliateCounts?.clicks),
      clicks30d: num(affiliateCounts?.clicks_30d),
      referredCount: num(affiliateCounts?.referred_count),
      referred: referredRows.map((r) => ({
        id: r.id,
        username: r.username,
        status: r.status,
        createdAt: r.created_at,
      })),
      commissions: {
        earnedUsd: num(commissionTotals?.earned),
        pendingUsd: num(commissionTotals?.pending),
        paidUsd: num(commissionTotals?.paid),
        reversedUsd: num(commissionTotals?.reversed),
        entries: num(commissionTotals?.entries),
      },
      commissionRows: commissionRows.map((c) => ({
        id: c.id,
        referredStoreId: c.referred_merchant_id,
        invoiceId: c.invoice_id,
        chain: c.chain,
        token: c.token,
        invoiceUsd: num(c.invoice_usd_amount),
        feeUsd: num(c.protocol_fee_usd),
        rate: num(c.commission_rate),
        commissionUsd: num(c.commission_usd),
        status: c.status,
        createdAt: c.created_at,
      })),
      payouts: payoutRows.map((p) => ({
        id: p.id,
        amountUsd: num(p.amount_usd),
        chain: p.payout_chain,
        token: p.payout_token,
        address: p.payout_address,
        txHash: p.tx_hash,
        txUrl: explorerTxUrl(p.payout_chain, p.tx_hash),
        status: p.status,
        notes: p.notes,
        createdAt: p.created_at,
      })),
      generatedForReferrer: { entries: num(generatedRow?.entries), usd: num(generatedRow?.usd) },
    },
    telegram: {
      linked: Boolean(account.telegram_chat_id),
      chatIdMasked: maskChatId(account.telegram_chat_id),
      username: account.telegram_username || null,
      prefs: parseTelegramPrefs(account.telegram_prefs),
      pending: account.telegram_pending_chat_id
        ? {
            chatIdMasked: maskChatId(account.telegram_pending_chat_id),
            username: account.telegram_pending_username || null,
            at: account.telegram_pending_at || null,
          }
        : null,
      chat: telegramChat
        ? {
            username: telegramChat.username,
            firstName: telegramChat.first_name,
            chatType: telegramChat.chat_type,
            lastCommand: telegramChat.last_command,
            firstSeenAt: telegramChat.first_seen_at,
            lastSeenAt: telegramChat.last_seen_at,
          }
        : null,
    },
    contact: {
      messages: contactRows.map((c) => ({
        id: c.id,
        name: c.name,
        category: c.category,
        subject: c.subject,
        message: c.message,
        status: c.status,
        adminNotes: c.admin_notes,
        replyBody: c.reply_body,
        repliedAt: c.replied_at,
        repliedBy: c.replied_by,
        deliveryStatus: c.email_delivery_status,
        createdAt: c.created_at,
      })),
    },
    aml: {
      events: amlEventRows.map((e) => ({
        id: e.id,
        address: e.address,
        context: e.context,
        invoiceId: e.invoice_id,
        actionTaken: e.action_taken,
        riskCategory: e.risk_category,
        createdAt: e.created_at,
      })),
      listedCount: amlListedRows.length,
    },
    adminHistory,
    notes,
    sectionErrors,
  };
}
