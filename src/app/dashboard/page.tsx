import React from "react";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { getAuthenticatedUser } from "@/lib/auth-server";
import {
  getPlatformSettings,
  getEffectiveFeePercent,
  expireOverdueInvoices,
  query,
  type MerchantRow,
  type InvoiceRow,
  queryOne,
} from "@/lib/db";
import { getMerchantWebhookLogs } from "@/lib/webhooks";
import { getMerchantAffiliateDashboardView } from "@/lib/affiliates";
import { decryptAesGcm } from "@/lib/security";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { describeStorePaymentMethods } from "@/lib/payment-methods";
import { getWhiteLabelStatus } from "@/lib/whitelabel";
import { isTourDismissed } from "@/lib/tour-state";
import { LOCALE_COOKIE_NAME, resolveLocale, getDictionary } from "@/i18n";
import { JsonLd } from "@/components/JsonLd";
import { MerchantDashboardClient } from "@/components/MerchantDashboardClient";
import { MerchantRevenuePanel, fillRevenueDays } from "@/components/MerchantRevenuePanel";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Workspace Console — Freelancer, Developer & Affiliates",
  robots: { index: false, follow: false },
};

export default async function MerchantDashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const sp = await searchParams;
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login");
  }

  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = getDictionary(locale);

  await expireOverdueInvoices();
  const settings = await getPlatformSettings();
  const activeFeePercent = getEffectiveFeePercent(settings);

  const rawStores = await query<MerchantRow>(
    "SELECT * FROM merchants WHERE user_id = $1 ORDER BY created_at ASC",
    [auth.user.id]
  );

  const safeStores = rawStores.map(
    ({
      api_key_hash: _h,
      api_key_encrypted: _ae,
      webhook_secret_encrypted: _we,
      ...rest
    }) => rest
  );

  // What each store can be paid with right now (Payment methods panel).
  const paymentMethods = Object.fromEntries(
    await Promise.all(
      rawStores.map(async (store) => [store.id, await describeStorePaymentMethods(store)] as const)
    )
  );

  // White-label settings and progress of the first store (the card shown).
  const whiteLabel = rawStores[0] ? await getWhiteLabelStatus(rawStores[0]) : null;

  const storeIds = rawStores.map((s) => s.id);
  let invoices: InvoiceRow[] = [];
  if (storeIds.length > 0) {
    const placeholders = storeIds.map((_, idx) => `$${idx + 1}`).join(",");
    invoices = await query<InvoiceRow>(
      `SELECT * FROM invoices
       WHERE merchant_id IN (${placeholders})
         AND COALESCE(kind, 'payment') <> 'fee_settlement'
       ORDER BY created_at DESC
       LIMIT 200`,
      storeIds
    );
  }

  // Earnings over the whole history, not only the invoices listed. Payments
  // of the merchant's own fee balance are not income and are left out.
  const earningsRow = await queryOne<{
    paid_count: number;
    gross: number;
    fees_on_chain: number;
    net: number;
  }>(
    `SELECT COUNT(*)::int AS paid_count,
            COALESCE(SUM(i.base_amount), 0)::float8 AS gross,
            COALESCE(SUM(NULLIF(i.fee_amount, '')::float8), 0)::float8 AS fees_on_chain,
            COALESCE(SUM(NULLIF(i.merchant_amount, '')::float8), 0)::float8 AS net
     FROM invoices i
     JOIN merchants m ON m.id = i.merchant_id
     WHERE m.user_id = $1 AND i.status = 'paid'
       AND COALESCE(i.kind, 'payment') <> 'fee_settlement'`,
    [auth.user.id]
  );
  const owedRow = await queryOne<{ owed: number }>(
    `SELECT COALESCE(SUM(amount_usd), 0)::float8 AS owed
     FROM fee_ledger WHERE user_id = $1 AND kind IN ('accrual', 'surcharge')`,
    [auth.user.id]
  );
  const earnings = {
    paidCount: Number(earningsRow?.paid_count ?? 0),
    grossUsd: Number(earningsRow?.gross ?? 0),
    feesUsd: Number(earningsRow?.fees_on_chain ?? 0) + Number(owedRow?.owed ?? 0),
    netUsd: Number(earningsRow?.net ?? 0),
  };

  // The last 30 days for the chart: paid customer invoices valued in USD.
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
  const [revenueRows, methodRows] = await Promise.all([
    query<{ day: string; gross: number; n: number }>(
      `SELECT substr(i.paid_at, 1, 10) AS day,
              COALESCE(SUM(i.base_amount), 0)::float8 AS gross,
              COUNT(*)::int AS n
       FROM invoices i
       JOIN merchants m ON m.id = i.merchant_id
       WHERE m.user_id = $1 AND i.status = 'paid' AND i.paid_at >= $2
         AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
       GROUP BY substr(i.paid_at, 1, 10)
       ORDER BY day`,
      [auth.user.id, since]
    ),
    query<{ currency: string; network: string; gross: number; n: number }>(
      `SELECT i.currency, i.network,
              COALESCE(SUM(i.base_amount), 0)::float8 AS gross,
              COUNT(*)::int AS n
       FROM invoices i
       JOIN merchants m ON m.id = i.merchant_id
       WHERE m.user_id = $1 AND i.status = 'paid' AND i.paid_at >= $2
         AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
       GROUP BY i.currency, i.network
       ORDER BY gross DESC
       LIMIT 12`,
      [auth.user.id, since]
    ),
  ]);
  const revenuePanel = (
    <MerchantRevenuePanel
      days={fillRevenueDays(
        revenueRows.map((r) => ({ day: r.day, grossUsd: Number(r.gross), count: Number(r.n) }))
      )}
      methods={methodRows.map((r) => ({
        currency: r.currency,
        network: r.network,
        grossUsd: Number(r.gross),
        count: Number(r.n),
      }))}
    />
  );

  const webhookLogs = await getMerchantWebhookLogs(storeIds, 50);

  let decryptedEmail: string | null = null;
  if (auth.user.email_encrypted) {
    try {
      decryptedEmail = decryptAesGcm(auth.user.email_encrypted);
    } catch {
      decryptedEmail = null;
    }
  }

  const appBaseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io"
  ).replace(/\/$/, "");
  const affiliateData = await getMerchantAffiliateDashboardView(auth.user.id);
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
          decrypted_email: decryptedEmail,
          dashboard_mode:
            auth.user.dashboard_mode === "developer" ? "developer" : "freelancer",
          bio: auth.user.bio ?? null,
          mode_onboarded: auth.user.mode_onboarded === 1,
          tour_dismissed: isTourDismissed(auth.user.guided_tour_state, "dashboard"),
        }}
        stores={safeStores}
        invoices={invoices}
        paymentMethods={paymentMethods}
        whiteLabel={whiteLabel}
        whitelabelSurchargeBps={(await getRuntimeConfig()).whitelabelSurchargeBps}
        earnings={earnings}
        revenuePanel={revenuePanel}
        webhookLogs={webhookLogs}
        affiliateData={affiliateData}
        initialTab={initialTab}
        hasTelegramBotToken={Boolean((await getRuntimeConfig()).telegramBotToken)}
        activeFeePercent={activeFeePercent}
        appBaseUrl={appBaseUrl}
      />
    </>
  );
}
