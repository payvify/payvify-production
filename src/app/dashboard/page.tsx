import React from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { expireOverdueInvoices, query, type InvoiceRow } from "@/lib/db";
import { getMerchantContext } from "@/lib/merchant-scope";
import { WEBHOOK_MAX_ATTEMPTS } from "@/lib/webhooks";
import { getMerchantAffiliateDashboardView } from "@/lib/affiliates";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { describeStorePaymentMethods } from "@/lib/payment-methods";
import { getWhiteLabelStatus } from "@/lib/whitelabel";
import { getFeeBalanceForUser } from "@/lib/fee-ledger-store";
import { isTourDismissed } from "@/lib/tour-state";
import { isTestnetEnabled } from "@/lib/testnet";
import {
  buildKpiCards,
  buildPeriodWindow,
  loadLifetimeEarnings,
  loadOverview,
  loadRecentWebhookDeliveries,
  parseOverviewPeriod,
} from "@/lib/merchant-analytics";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import { JsonLd } from "@/components/JsonLd";
import { MerchantDashboardClient } from "@/components/MerchantDashboardClient";
import { DashboardOverview } from "@/components/dashboard/overview/DashboardOverview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Workspace Console — Freelancer, Developer & Affiliates",
  robots: { index: false, follow: false },
};

type HomeSearchParams = {
  tab?: string | string[];
  period?: string | string[];
  store?: string | string[];
};

export default async function MerchantDashboardPage({
  searchParams,
}: {
  searchParams: Promise<HomeSearchParams>;
}) {
  const sp = await searchParams;
  const ctx = await getMerchantContext();
  if (!ctx) {
    redirect("/login");
  }
  const { auth, stores, storeIds } = ctx;

  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

  await expireOverdueInvoices();

  const now = new Date();
  const period = parseOverviewPeriod(sp?.period);
  const periodWindow = buildPeriodWindow(period, now);

  // The store the store-specific panels show: ?store= when it is one of the
  // merchant's stores, otherwise the first one. Never another account's store.
  const requestedStore = typeof sp?.store === "string" ? sp.store.trim() : "";
  const selectedStore = stores.find((s) => s.id === requestedStore) ?? stores[0] ?? null;
  const storeParam = selectedStore && selectedStore.id === requestedStore ? requestedStore : null;

  const [runtime, feeBalance] = await Promise.all([
    getRuntimeConfig(),
    getFeeBalanceForUser(auth.user.id),
  ]);
  // The rate new invoices are created with (system settings), not the legacy copy.
  const activeFeePercent = runtime.effectiveFeePercent;

  // Old Base Sepolia invoices are test data: listed only while the testnet is on.
  const testnetFilter = isTestnetEnabled() ? "" : "AND network IS DISTINCT FROM 'base_sepolia'";

  const [paymentMethods, whiteLabel, invoices, earnings, overviewData, webhookLogs, affiliateData] =
    await Promise.all([
      selectedStore
        ? describeStorePaymentMethods(selectedStore, { feeBalanceBlocked: feeBalance.blocked })
        : Promise.resolve(null),
      selectedStore ? getWhiteLabelStatus(selectedStore, runtime) : Promise.resolve(null),
      storeIds.length > 0
        ? query<InvoiceRow>(
            `SELECT * FROM invoices
             WHERE merchant_id = ANY($1::text[])
               AND COALESCE(kind, 'payment') <> 'fee_settlement'
               ${testnetFilter}
             ORDER BY created_at DESC
             LIMIT 200`,
            [storeIds]
          )
        : Promise.resolve([] as InvoiceRow[]),
      loadLifetimeEarnings(storeIds),
      loadOverview(storeIds, periodWindow),
      // Without the signature, and with each delivery's place in its event ("2 of 5").
      loadRecentWebhookDeliveries(storeIds, 50),
      getMerchantAffiliateDashboardView(auth.user.id),
    ]);

  const cards = buildKpiCards({
    current: overviewData.current,
    previous: overviewData.previous,
    open: overviewData.open,
    days: periodWindow.days,
  });
  const overview = (
    <DashboardOverview
      data={overviewData}
      cards={cards}
      period={period}
      storeNames={Object.fromEntries(stores.map((s) => [s.id, s.name]))}
      storeParam={storeParam}
      now={now}
    />
  );

  const appBaseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io"
  ).replace(/\/$/, "");
  const initialTab =
    sp?.tab === "affiliates"
      ? "affiliates"
      : sp?.tab === "developer"
        ? "developer"
        : sp?.tab === "freelancer"
          ? "freelancer"
          : undefined;

  return (
    <>
      <JsonLd />
      <MerchantDashboardClient
        dict={dict}
        user={{
          id: auth.user.id,
          username: auth.user.username,
          role: auth.user.role,
          is_verified: auth.user.is_verified === 1,
          two_fa_enabled: auth.user.two_fa_enabled === 1,
          telegram_chat_id: auth.user.telegram_chat_id,
          default_payout_wallet: auth.user.default_payout_wallet,
          dashboard_mode:
            auth.user.dashboard_mode === "developer" ? "developer" : "freelancer",
          bio: auth.user.bio ?? null,
          mode_onboarded: auth.user.mode_onboarded === 1,
          tour_dismissed: isTourDismissed(auth.user.guided_tour_state, "dashboard"),
        }}
        stores={stores}
        selectedStoreId={selectedStore?.id ?? null}
        invoices={invoices}
        paymentMethods={paymentMethods}
        feeBalanceLimit={{ limitUsd: feeBalance.limitUsd, source: feeBalance.limitSource }}
        whiteLabel={whiteLabel}
        whitelabelSurchargeBps={runtime.whitelabelSurchargeBps}
        earnings={earnings}
        overview={overview}
        webhookLogs={webhookLogs}
        webhookMaxAttempts={WEBHOOK_MAX_ATTEMPTS}
        affiliateData={affiliateData}
        initialTab={initialTab}
        hasTelegramBotToken={Boolean(runtime.telegramBotToken)}
        activeFeePercent={activeFeePercent}
        invoiceExpiryMinutes={runtime.invoiceExpiryMinutes}
        appBaseUrl={appBaseUrl}
      />
    </>
  );
}
