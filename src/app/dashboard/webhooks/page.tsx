import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { Code2, Info, Link2 } from "lucide-react";
import { getMerchantContext } from "@/lib/merchant-scope";
import { WEBHOOK_MAX_ATTEMPTS } from "@/lib/webhooks";
import { DashboardPageFrame, DashboardPageHeader } from "@/components/dashboard/DashboardPageHeader";
import {
  WEBHOOK_PAGE_SIZE,
  WEBHOOK_SWEEP_INTERVAL_MINUTES,
  hasActiveWebhookFilters,
  pageCount,
  parseWebhookFilters,
  webhookFiltersToQuery,
  type SearchParamsInput,
} from "@/components/dashboard/webhooks/delivery-model";
import { WebhookFilterForm } from "@/components/dashboard/webhooks/WebhookFilterForm";
import { WebhookDeliveriesTable } from "@/components/dashboard/webhooks/WebhookDeliveriesTable";
import { PageLinks } from "@/components/dashboard/webhooks/PageLinks";
import { formatAge, formatRate, formatUtcDateTime } from "@/components/dashboard/developers/format";
import {
  countWebhookDeliveries,
  loadLastDeliveryByStore,
  loadWebhookDeliveries,
  loadWebhookHealth,
} from "./deliveries-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Webhooks",
  robots: { index: false, follow: false },
};

const STAT = "min-w-0 p-4 rounded-2xl bg-carbon-900 border border-slate-800";

export default async function WebhooksPage({ searchParams }: { searchParams: Promise<SearchParamsInput> }) {
  const ctx = await getMerchantContext();
  if (!ctx) redirect("/login");

  // A store id from the URL counts only when it is one of the merchant's own.
  const filters = parseWebhookFilters(await searchParams, ctx.storeIds);
  const scope = filters.store ? [filters.store] : ctx.storeIds;
  const nowMs = Date.now();

  const [total, health, lastByStore] = await Promise.all([
    countWebhookDeliveries(scope, filters),
    loadWebhookHealth(scope, nowMs),
    loadLastDeliveryByStore(ctx.storeIds),
  ]);
  const pages = pageCount(total, WEBHOOK_PAGE_SIZE);
  const page = Math.min(filters.page, pages);
  const rows = total > 0 ? await loadWebhookDeliveries(scope, filters, page) : [];
  const storeNames = Object.fromEntries(ctx.stores.map((s) => [s.id, s.name]));
  const filtered = hasActiveWebhookFilters(filters);
  const scopeLabel = filters.store ? storeNames[filters.store] : ctx.stores.length > 1 ? "All stores" : "";
  const storesWithoutUrl = ctx.stores.filter((s) => !(s.callback_url || "").trim());

  return (
    <DashboardPageFrame>
      <DashboardPageHeader
        title="Webhooks"
        description="Every webhook Payvify sent to your stores, with the answer your endpoint gave, the attempt number and when the next automatic retry happens. Dates are UTC."
        actions={
          <Link
            href="/dashboard/developers"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-950 border border-slate-700 text-slate-200 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Code2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            Send a test webhook
          </Link>
        }
      />

      {ctx.stores.length === 0 ? (
        <div className="p-6 rounded-2xl bg-carbon-900 border border-dashed border-slate-700 space-y-3">
          <h2 className="text-base font-bold text-white">You have no store yet</h2>
          <p className="text-sm text-slate-300">
            Webhooks are sent per store. Create a store in Developer mode and give it a webhook URL.
          </p>
          <Link
            href="/dashboard?tab=developer"
            className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
          >
            Create a store
          </Link>
        </div>
      ) : (
        <>
          <section aria-labelledby="health-heading" className="space-y-3" data-tour="webhooks-success-rate">
            <h2 id="health-heading" className="sr-only">
              Delivery health{scopeLabel ? ` for ${scopeLabel}` : ""}
            </h2>
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className={STAT}>
                <dt className="text-xs font-semibold text-slate-400">Success rate, last 7 days</dt>
                <dd className="text-xl font-extrabold text-white tabular-metric mt-1">
                  {formatRate(health.ok7d, health.total7d)}
                </dd>
                <dd className="text-[11px] text-slate-500 mt-0.5">
                  {health.ok7d} of {health.total7d} deliveries answered 2xx
                </dd>
              </div>
              <div className={STAT}>
                <dt className="text-xs font-semibold text-slate-400">Success rate, last 30 days</dt>
                <dd className="text-xl font-extrabold text-white tabular-metric mt-1">
                  {formatRate(health.ok30d, health.total30d)}
                </dd>
                <dd className="text-[11px] text-slate-500 mt-0.5">
                  {health.ok30d} of {health.total30d} deliveries answered 2xx
                </dd>
              </div>
              <div className={STAT}>
                <dt className="text-xs font-semibold text-slate-400">Waiting for a retry</dt>
                <dd className={`text-xl font-extrabold tabular-metric mt-1 ${health.retrying > 0 ? "text-sky-200" : "text-white"}`}>
                  {health.retrying}
                </dd>
                <dd className="text-[11px] text-slate-500 mt-0.5">Failed events Payvify will send again by itself</dd>
              </div>
              <div className={STAT}>
                <dt className="text-xs font-semibold text-slate-400">Gave up after {WEBHOOK_MAX_ATTEMPTS} attempts</dt>
                <dd className={`text-xl font-extrabold tabular-metric mt-1 ${health.gaveUp > 0 ? "text-amber-200" : "text-white"}`}>
                  {health.gaveUp}
                </dd>
                <dd className="text-[11px] text-slate-500 mt-0.5">Last 7 days. Fix the endpoint, then resend</dd>
              </div>
            </dl>
            {scopeLabel && <p className="text-[11px] text-slate-500">Figures for {scopeLabel}.</p>}
          </section>

          <section
            aria-labelledby="endpoints-heading"
            className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
            data-tour="webhooks-endpoints"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 id="endpoints-heading" className="text-base font-bold text-white flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  Webhook URLs
                </h2>
                <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
                  Where each store sends its webhooks. An invoice created with its own callback_url (plugins send one)
                  uses that address instead.
                </p>
              </div>
            </div>
            <ul className="divide-y divide-slate-800">
              {ctx.stores.map((store) => {
                const last = lastByStore[store.id];
                const url = (store.callback_url || "").trim();
                return (
                  <li key={store.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-semibold text-slate-100 break-words">{store.name}</p>
                      {url ? (
                        <p className="font-mono text-xs text-slate-300 break-all">{url}</p>
                      ) : (
                        <p className="text-xs text-amber-200">No webhook URL: this store only sends webhooks for invoices created with their own URL.</p>
                      )}
                      <p className="text-[11px] text-slate-500">
                        {last
                          ? `Last delivery ${last.success ? "delivered" : "failed"}${last.httpStatus ? ` (HTTP ${last.httpStatus})` : " (no response)"}, ${formatUtcDateTime(last.createdAt)}, ${formatAge(last.createdAt, nowMs)}`
                          : "No delivery yet"}
                      </p>
                    </div>
                    <Link
                      href={`/dashboard/developers#store-${store.id}`}
                      className="shrink-0 self-start sm:self-center inline-flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-950 border border-slate-700 text-emerald-300 hover:text-emerald-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                    >
                      {url ? "Edit or test" : "Add a webhook URL"}
                      <span className="sr-only"> for {store.name}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
            {storesWithoutUrl.length === ctx.stores.length && (
              <p className="text-xs text-slate-400">
                Using a plugin? It sends its own webhook URL with every invoice, so its deliveries show here even without
                a store URL.
              </p>
            )}
          </section>

          <WebhookFilterForm filters={filters} stores={ctx.stores.map((s) => ({ id: s.id, name: s.name }))} />

          {rows.length > 0 ? (
            <section aria-labelledby="deliveries-heading" className="space-y-4" id="deliveries">
              <h2 id="deliveries-heading" className="text-base font-bold text-white">
                Deliveries
              </h2>
              <WebhookDeliveriesTable
                rows={rows}
                storeNames={storeNames}
                showStore={ctx.stores.length > 1}
                nowMs={nowMs}
              />
              <PageLinks
                label="Delivery pages"
                page={page}
                pages={pages}
                total={total}
                pageSize={WEBHOOK_PAGE_SIZE}
                hrefFor={(p) => `/dashboard/webhooks${webhookFiltersToQuery(filters, { page: p })}`}
              />
            </section>
          ) : filtered ? (
            <div className="p-6 rounded-2xl bg-carbon-900 border border-dashed border-slate-700 space-y-3">
              <h2 className="text-base font-bold text-white">No deliveries match these filters</h2>
              <p className="text-sm text-slate-300">Check the dates, or search for part of an order ID or invoice ID.</p>
              <Link
                href="/dashboard/webhooks"
                className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-semibold bg-carbon-950 border border-slate-700 text-slate-200 hover:text-white"
              >
                Clear filters
              </Link>
            </div>
          ) : (
            <div className="p-6 rounded-2xl bg-carbon-900 border border-dashed border-slate-700 space-y-3">
              <h2 className="text-base font-bold text-white">No webhooks sent yet</h2>
              <p className="text-sm text-slate-300 max-w-2xl">
                Payvify sends invoice.paid to your webhook URL when an invoice is paid. Add a URL to your store and send a
                test webhook to check that your endpoint verifies the signature and answers 2xx.
              </p>
              <Link
                href="/dashboard/developers"
                className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              >
                Set up webhooks
              </Link>
            </div>
          )}

          <div role="note" className="p-4 rounded-xl border text-xs bg-carbon-900 border-slate-800 text-slate-300 flex gap-2.5">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-300" aria-hidden="true" />
            <p className="leading-relaxed">
              Each event (invoice.paid, or the status a resend sends) gets up to {WEBHOOK_MAX_ATTEMPTS} delivery attempts
              in total, resends included; the attempt number counts the deliveries of that event only. After a failure
              Payvify tries again 2 minutes, 10 minutes, 30 minutes and 2 hours after the previous attempt. Retries are
              sent by a sweep that runs every {WEBHOOK_SWEEP_INTERVAL_MINUTES} minutes, so each goes out at the first run
              after its time. There is no automatic retry after a 2xx answer, after attempt {WEBHOOK_MAX_ATTEMPTS}, or once
              the invoice has moved to another status. A resend by hand still sends the event after that, and is listed
              as a manual resend. Only a 2xx answer counts; redirects are not followed and your endpoint has 8 seconds to
              answer.
            </p>
          </div>
        </>
      )}
    </DashboardPageFrame>
  );
}
