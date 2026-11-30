import React from "react";
import { cookies } from "next/headers";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import {
  getPlatformSettings,
  getEnabledChainKeysFromSettings,
  getSystemSettingsMap,
  expireOverdueInvoices,
  query,
  queryOne,
  type AdSlotRow,
  type AdminAuditLogRow,
  type BlogPostRow,
  type ContactMessageRow,
  type GuideRow,
  type InvoiceRow,
  type SecurityLogRow,
} from "@/lib/db";
import { getUnlockedSuperAdmin } from "@/lib/admin-guard";
import {
  getAmlEnforcementMode,
  listAmlScreenedAddresses,
  listRecentAmlEvents,
} from "@/lib/aml-screening";
import { listSafeAdminRpcEndpoints } from "@/lib/rpc-manager";
import {
  getMultiChainAdminSettingsView,
  loadAdminNetworksView,
} from "@/lib/admin-multichain-settings";
import type { AdminNetworksView } from "@/lib/admin-networks-view";
import { inspectDeployerGasBalances } from "@/lib/deployer-gas";
import { getAdminAffiliatesOverview } from "@/lib/affiliates";
import {
  detectTreasuryWarnings,
  getRuntimeConfig,
  getSafeAdminIntegrationsView,
} from "@/lib/runtime-config";
import { getSafeAdmin2FaStatus } from "@/lib/totp";
import { feeLimitSettingIsUnusable } from "@/lib/admin-merchant-detail";
import { FEE_BALANCE_LIMIT_SETTING_KEY } from "@/lib/fee-ledger";
import type { AdminWebhookDeliveryView } from "@/app/api/admin/audit/route";
import {
  AdminCommandCenterClient,
  type AdminTabId,
} from "@/components/AdminCommandCenterClient";

export const dynamic = "force-dynamic";

const VALID_TABS = new Set<AdminTabId>([
  "overview",
  "networks",
  "rpc",
  "integrations",
  "wallets",
  "security",
  "operations",
  "aml",
  "affiliates",
  "inbox",
  "ads",
  "blog",
  "audit",
  "system",
]);

export default async function AdminOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  // Must run before any data is loaded; the layout alone does not protect this page.
  const admin = await getUnlockedSuperAdmin();
  if (!admin) return null;

  const sp = await searchParams;
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

  const TAB_ALIASES: Record<string, AdminTabId> = {
    settings: "operations",
    merchants: "overview",
    guides: "blog",
    messages: "inbox",
    coins: "networks",
    network: "networks",
    "system-check": "system",
    health: "system",
  };
  const requestedTab = sp?.tab
    ? TAB_ALIASES[sp.tab] ?? sp.tab
    : undefined;
  const initialTab: AdminTabId =
    requestedTab && VALID_TABS.has(requestedTab as AdminTabId)
      ? (requestedTab as AdminTabId)
      : "overview";

  const currentUserId = admin.user.id;

  await expireOverdueInvoices();
  const [
    settings,
    sysMap,
    runtime,
    integrationsView,
    admin2FaStatus,
    gmvRow,
    pendingRow,
    totalInvoicesRow,
    totalStoresRow,
    totalAdImpressionsRow,
    merchants,
    recentInvoices,
    securityLogs,
    adSlots,
    blogPosts,
    guides,
    failedWebhooks,
    auditLogs,
    distinctAuditActions,
    contactMessages,
    unreadContactRow,
    rpcEndpoints,
    enabledChains,
    deployerGasInitial,
    amlMode,
    amlAddresses,
    amlEvents,
    affiliatesOverview,
  ] = await Promise.all([
    getPlatformSettings(),
    getSystemSettingsMap(),
    getRuntimeConfig({ bypassCache: true }),
    getSafeAdminIntegrationsView(),
    currentUserId
      ? getSafeAdmin2FaStatus(currentUserId)
      : Promise.resolve({
          totp_enabled: false,
          has_pending_totp: false,
          telegram_enabled: false,
          telegram_chat_id: null,
          active_mode: "none" as const,
          unused_recovery_codes: 0,
          total_recovery_codes: 0,
          updated_at: null,
        }),
    queryOne<{ gmv: number; fees: number; paid_count: number }>(
      `SELECT
         COALESCE(SUM(base_amount) FILTER (WHERE COALESCE(kind, 'payment') <> 'fee_settlement'), 0) AS gmv,
         COALESCE(SUM(NULLIF(fee_amount, '')::DOUBLE PRECISION) FILTER (WHERE COALESCE(kind, 'payment') <> 'fee_settlement'), 0)
           + COALESCE(SUM(base_amount) FILTER (WHERE kind = 'fee_settlement'), 0) AS fees,
         COUNT(*) FILTER (WHERE COALESCE(kind, 'payment') <> 'fee_settlement')::int AS paid_count
       FROM invoices
       WHERE status = 'paid'`
    ),
    queryOne<{ c: number }>(
      "SELECT COUNT(*)::int AS c FROM invoices WHERE status IN ('pending', 'confirming')"
    ),
    queryOne<{ c: number }>("SELECT COUNT(*)::int AS c FROM invoices"),
    queryOne<{ c: number }>("SELECT COUNT(*)::int AS c FROM merchants"),
    queryOne<{ s: number }>(
      "SELECT COALESCE(SUM(impressions), 0)::int AS s FROM ad_slots"
    ),
    query<{
      id: string;
      username: string;
      role: "merchant" | "super_admin";
      status: "active" | "banned";
      is_verified: number;
      two_fa_enabled: number;
      default_payout_wallet: string;
      store_count: number;
      whitelabel_stores: number;
      settled_usd: number;
      whitelabel_fees_usd: number;
      created_at: string;
    }>(
      `SELECT u.id, u.username, u.role, u.status, u.is_verified, u.two_fa_enabled,
              u.default_payout_wallet, u.created_at,
              COUNT(m.id)::int AS store_count,
              COUNT(m.id) FILTER (WHERE m.is_whitelabel = 1)::int AS whitelabel_stores,
              COALESCE((SELECT SUM(i.base_amount) FROM invoices i JOIN merchants mm ON mm.id = i.merchant_id
                        WHERE mm.user_id = u.id AND i.status = 'paid'
                          AND COALESCE(i.kind, 'payment') <> 'fee_settlement'), 0)::float8 AS settled_usd,
              COALESCE((SELECT SUM(f.amount_usd) FROM fee_ledger f
                        WHERE f.user_id = u.id AND f.kind = 'surcharge'), 0)::float8 AS whitelabel_fees_usd
       FROM users u
       LEFT JOIN merchants m ON m.user_id = u.id
       GROUP BY u.id
       ORDER BY u.created_at DESC`
    ),
    query<InvoiceRow & { merchant_name: string; merchant_user_id: string | null }>(
      `SELECT i.*, COALESCE(m.name, 'Store') AS merchant_name, m.user_id AS merchant_user_id
       FROM invoices i
       LEFT JOIN merchants m ON m.id = i.merchant_id
       ORDER BY i.created_at DESC
       LIMIT 100`
    ),
    query<SecurityLogRow>(
      "SELECT * FROM security_logs ORDER BY created_at DESC LIMIT 100"
    ),
    query<AdSlotRow>("SELECT * FROM ad_slots ORDER BY slot_key ASC"),
    query<BlogPostRow>("SELECT * FROM blog_posts ORDER BY published_at DESC"),
    query<GuideRow>(
      `SELECT * FROM guides
       ORDER BY CASE learning_track
         WHEN 'fundamentals' THEN 1
         WHEN 'merchants' THEN 2
         WHEN 'developers' THEN 3
         WHEN 'security' THEN 4
         ELSE 5
       END ASC, track_order ASC`
    ),
    query<AdminWebhookDeliveryView>(
      `SELECT w.id, w.invoice_id, w.merchant_id, w.target_url, w.payload_json,
              w.http_status, w.response_body, w.attempt_number, w.success, w.created_at,
              COALESCE(m.name, 'Merchant Store') AS merchant_name
       FROM webhook_logs w
       LEFT JOIN merchants m ON m.id = w.merchant_id
       WHERE w.success = 0
       ORDER BY w.created_at DESC
       LIMIT 100`
    ),
    query<AdminAuditLogRow>(
      "SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 200"
    ),
    query<{ action: string }>(
      "SELECT DISTINCT action FROM admin_audit_logs ORDER BY action ASC"
    ),
    query<ContactMessageRow>(
      `SELECT * FROM contact_messages
       ORDER BY CASE WHEN status = 'new' THEN 0 WHEN status = 'in_progress' THEN 1 ELSE 2 END,
                created_at DESC
       LIMIT 300`
    ),
    queryOne<{ c: number }>(
      "SELECT COUNT(*)::int AS c FROM contact_messages WHERE status = 'new'"
    ),
    listSafeAdminRpcEndpoints(),
    getEnabledChainKeysFromSettings(),
    // Four EVM calls and a Solana call: only when the Wallets tab opens with
    // the page. Otherwise the tab reads them itself the first time it is shown.
    initialTab === "wallets"
      ? inspectDeployerGasBalances().catch(() => undefined)
      : Promise.resolve(undefined),
    getAmlEnforcementMode(),
    listAmlScreenedAddresses(),
    listRecentAmlEvents(120),
    getAdminAffiliatesOverview(),
  ]);

  const treasuryWarnings = detectTreasuryWarnings({
    treasury_base: runtime.treasuries.base,
    treasury_polygon: runtime.treasuries.polygon,
    treasury_arbitrum: runtime.treasuries.arbitrum,
    treasury_bsc: runtime.treasuries.bsc,
    treasury_solana_address: runtime.treasuries.solana,
    treasury_bitcoin_address: runtime.treasuries.bitcoin,
    treasury_litecoin_address: runtime.treasuries.litecoin,
    treasury_dogecoin_address: runtime.treasuries.dogecoin,
    treasury_tron_address: runtime.treasuries.tron,
  });

  // Both views are built from the values already loaded above (no extra
  // queries). A failure only affects the tab that uses it (Wallets &
  // Contracts, Networks & Coins), never the admin page.
  const multiChainSettings = await getMultiChainAdminSettingsView({
    sysMap,
    platform: settings,
    runtime,
  }).catch((err) => {
    console.error("[admin] multichain settings view failed", err instanceof Error ? err.message : err);
    return undefined;
  });
  let networksView: AdminNetworksView | null = null;
  let networksViewError: string | null = null;
  try {
    networksView = await loadAdminNetworksView({
      prefetched: { sysMap, platform: settings, runtime, rpcEndpoints },
    });
  } catch (err) {
    console.error("[admin] networks view failed", err instanceof Error ? err.message : err);
    networksViewError =
      "The networks view could not be built from the current settings.";
  }

  return (
    <AdminCommandCenterClient
      initialTab={initialTab}
      stats={{
        gmvUsd: Number(gmvRow?.gmv ?? 0),
        platformFeesEarnedUsd: Number(gmvRow?.fees ?? 0),
        activeFeePercent: runtime.effectiveFeePercent,
        totalUsers: merchants.length,
        totalStores: Number(totalStoresRow?.c ?? 0),
        totalInvoices: Number(totalInvoicesRow?.c ?? 0),
        paidInvoices: Number(gmvRow?.paid_count ?? 0),
        pendingInvoices: Number(pendingRow?.c ?? 0),
        totalAdImpressions: Number(totalAdImpressionsRow?.s ?? 0),
      }}
      systemState={{
        maintenanceMode: runtime.maintenanceCheckoutPaused,
        maintenanceMessage: runtime.maintenanceMessage,
        termsVersion: sysMap.terms_version || "1.0",
        privacyVersion: sysMap.privacy_version || "1.0",
        cookiePolicyVersion: sysMap.cookie_policy_version || "1.0",
      }}
      operationalPolicy={{
        maintenanceCheckoutPaused: runtime.maintenanceCheckoutPaused,
        maintenanceMessage: runtime.maintenanceMessage,
        chainEnabled: runtime.chainEnabled,
        platformFeeBps: runtime.baseFeeBps,
        promoZeroFee: runtime.promoZeroFee,
        invoiceExpiryMinutes: runtime.invoiceExpiryMinutes,
        minInvoiceUsd: runtime.minInvoiceUsd,
        maxInvoiceUsd: runtime.maxInvoiceUsd,
        confirmations: runtime.confirmationsRequired,
        whitelabelSurchargeBps: runtime.whitelabelSurchargeBps,
        whitelabelFreeThresholdUsd: runtime.whitelabelFreeThresholdUsd,
        feeBalanceLimitUsd: runtime.feeBalanceLimitUsd,
        // A saved default the runtime cannot use: saving the field, even unchanged, replaces it.
        feeBalanceLimitSavedUnusable: feeLimitSettingIsUnusable(
          sysMap[FEE_BALANCE_LIMIT_SETTING_KEY],
          runtime.feeBalanceLimitUsd
        ),
      }}
      integrationsView={integrationsView}
      admin2FaStatus={admin2FaStatus}
      telegramBotConfigured={Boolean(runtime.telegramBotToken)}
      defaultTelegramChatId={runtime.telegramAdminChatId || ""}
      treasuryWarnings={treasuryWarnings}
      merchants={merchants}
      recentInvoices={recentInvoices}
      securityLogs={securityLogs}
      rpcEndpoints={rpcEndpoints}
      enabledChains={enabledChains}
      platformSettings={settings}
      multiChainSettings={multiChainSettings}
      deployerGasInitial={deployerGasInitial}
      adSlots={adSlots}
      blogPosts={blogPosts}
      guides={guides}
      failedWebhooks={failedWebhooks}
      auditLogs={auditLogs}
      availableAuditActions={distinctAuditActions.map((d) => d.action)}
      amlMode={amlMode}
      amlAddresses={amlAddresses}
      amlEvents={amlEvents}
      affiliatesOverview={affiliatesOverview}
      contactMessages={contactMessages}
      initialUnreadCount={Number(unreadContactRow?.c ?? 0)}
      adminAutoDripLabels={dict.adminAutoDrip}
      networksView={networksView}
      networksViewError={networksViewError}
    />
  );
}
