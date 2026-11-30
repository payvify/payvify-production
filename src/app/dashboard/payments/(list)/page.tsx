import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { expireOverdueInvoices } from "@/lib/db";
import { getMerchantContext } from "@/lib/merchant-scope";
import {
  PAYMENTS_PAGE_SIZE,
  formatCount,
  formatUsd,
  hasActivePaymentFilters,
  loadPaymentsPage,
  loadPaymentsTotals,
  pageCount,
  parsePaymentFilters,
  paymentFiltersToQuery,
  type SearchParamsRecord,
} from "@/lib/merchant-analytics";
import { DashboardPageFrame, DashboardPageHeader } from "@/components/dashboard/DashboardPageHeader";
import { PaymentsFilterForm } from "@/components/dashboard/payments/PaymentsFilterForm";
import { PaymentsTable } from "@/components/dashboard/payments/PaymentsTable";
import { PaymentsPagination } from "@/components/dashboard/payments/PaymentsPagination";
import { ExportCsvButton } from "@/components/dashboard/payments/ExportCsvButton";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Payments",
  robots: { index: false, follow: false },
};

/** The CSV route's cap; the page says when a view is larger. */
const EXPORT_LIMIT = 50_000;

export default async function PaymentsPage({ searchParams }: { searchParams: Promise<SearchParamsRecord> }) {
  const ctx = await getMerchantContext();
  if (!ctx) redirect("/login");

  const parsed = parsePaymentFilters(await searchParams);
  // A store id from the URL counts only when it is one of the merchant's own.
  const filters = { ...parsed, store: ctx.storeIds.includes(parsed.store) ? parsed.store : "" };
  const scope = filters.store ? [filters.store] : ctx.storeIds;

  await expireOverdueInvoices();

  const totals = await loadPaymentsTotals(scope, filters);
  const pages = pageCount(totals.count, PAYMENTS_PAGE_SIZE);
  const page = Math.min(filters.page, pages);
  const rows = totals.count > 0 ? await loadPaymentsPage(scope, filters, page) : [];
  const storeNames = Object.fromEntries(ctx.stores.map((s) => [s.id, s.name]));
  const filtered = hasActivePaymentFilters(filters);
  const exportHref = `/api/merchant/invoices/export${paymentFiltersToQuery(filters, { page: undefined })}`;

  return (
    <DashboardPageFrame>
      <DashboardPageHeader
        title="Payments"
        description="Every invoice of your stores with its status, amount and payer. Search, filter, open a payment for its full history, or export what you see to CSV. Dates are UTC."
        actions={totals.count > 0 ? <ExportCsvButton href={exportHref} /> : undefined}
      />

      {ctx.stores.length === 0 ? (
        <div className="p-6 rounded-2xl bg-carbon-900 border border-dashed border-slate-700 space-y-3">
          <h2 className="text-base font-bold text-white">You have no store yet</h2>
          <p className="text-sm text-slate-300">
            A store holds your payout wallets and API key. Create one in Developer mode, and its payments show up here.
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
          <PaymentsFilterForm filters={filters} stores={ctx.stores.map((s) => ({ id: s.id, name: s.name }))} />

          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-tour="payments-totals">
            <div className="min-w-0 p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="text-xs font-semibold text-slate-400">Invoices</dt>
              <dd className="text-xl font-extrabold text-white tabular-metric mt-1">{formatCount(totals.count)}</dd>
              <dd className="text-[11px] text-slate-500 mt-0.5">{filtered ? "Matching these filters" : "All statuses"}</dd>
            </div>
            <div className="min-w-0 p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="text-xs font-semibold text-slate-400">Total amount</dt>
              <dd className="text-xl font-extrabold text-white tabular-metric mt-1 [overflow-wrap:anywhere]">
                {formatUsd(totals.amountUsd)}
              </dd>
              <dd className="text-[11px] text-slate-500 mt-0.5">Every invoice in this view, paid or not</dd>
            </div>
            <div className="min-w-0 p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="text-xs font-semibold text-slate-400">Gross volume</dt>
              <dd className="text-xl font-extrabold text-emerald-300 tabular-metric mt-1 [overflow-wrap:anywhere]">
                {formatUsd(totals.paidGrossUsd)}
              </dd>
              <dd className="text-[11px] text-slate-500 mt-0.5">
                From {formatCount(totals.paidCount)} paid {totals.paidCount === 1 ? "invoice" : "invoices"}
              </dd>
            </div>
            <div className="min-w-0 p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="text-xs font-semibold text-slate-400">Net received</dt>
              <dd className="text-xl font-extrabold text-white tabular-metric mt-1 [overflow-wrap:anywhere]">
                {formatUsd(totals.paidNetUsd)}
              </dd>
              <dd className="text-[11px] text-slate-500 mt-0.5">
                Gross minus {formatUsd(totals.paidFeesUsd)} in Payvify fees
              </dd>
            </div>
          </dl>

          {rows.length > 0 ? (
            <div className="space-y-4">
              <PaymentsTable rows={rows} storeNames={storeNames} showStore={ctx.stores.length > 1} />
              <PaymentsPagination filters={filters} page={page} pages={pages} total={totals.count} />
              {totals.count > EXPORT_LIMIT && (
                <p className="text-xs text-amber-200">
                  The CSV export holds at most {formatCount(EXPORT_LIMIT)} invoices. Narrow the dates to export
                  everything in parts.
                </p>
              )}
            </div>
          ) : filtered ? (
            <div className="p-6 rounded-2xl bg-carbon-900 border border-dashed border-slate-700 space-y-3">
              <h2 className="text-base font-bold text-white">No invoices match these filters</h2>
              <p className="text-sm text-slate-300">
                Check the dates and the spelling, or search for part of an order ID, a transaction hash or a wallet
                address.
              </p>
              <Link
                href="/dashboard/payments"
                className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-semibold bg-carbon-950 border border-slate-700 text-slate-200 hover:text-white"
              >
                Clear filters
              </Link>
            </div>
          ) : (
            <div className="p-6 rounded-2xl bg-carbon-900 border border-dashed border-slate-700 space-y-3">
              <h2 className="text-base font-bold text-white">No payments yet</h2>
              <p className="text-sm text-slate-300">
                Share a payment link, or create invoices from your website with a plugin or the API. Every invoice
                shows up here as soon as it is created.
              </p>
              <div className="flex flex-wrap gap-2">
                <Link
                  href="/dashboard/links"
                  className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                >
                  Create a payment link
                </Link>
                <Link
                  href="/dashboard/integrations"
                  className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-semibold bg-carbon-950 border border-slate-700 text-slate-200 hover:text-white"
                >
                  Plugins and integrations
                </Link>
              </div>
            </div>
          )}
        </>
      )}
    </DashboardPageFrame>
  );
}
