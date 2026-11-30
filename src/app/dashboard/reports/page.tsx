import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CalendarRange, FileBarChart, Info } from "lucide-react";
import { getMerchantContext, resolveStoreScope } from "@/lib/merchant-scope";
import {
  DashboardPageFrame,
  DashboardPageHeader,
} from "@/components/dashboard/DashboardPageHeader";
import { PrintStatementButton } from "@/components/dashboard/reports/PrintStatementButton";
import { DownloadCsvButton } from "@/components/dashboard/reports/DownloadCsvButton";
import {
  STATEMENT_MONTHS_BACK,
  SUMMARY_MONTHS,
  buildMonthlySummary,
  buildStatement,
  formatCents,
  formatShare,
  listRecentMonths,
  monthLabel,
  parseStatementMonth,
  type DerivedTotals,
} from "@/components/dashboard/reports/statement-model";
import { formatUtcDateTime, railLabel } from "@/components/dashboard/links/link-format";
import { loadMonthlyGroups, loadStatementGroups } from "./statement-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Reports",
  robots: { index: false, follow: false },
};

// Only the statement prints: everything that does not contain it is hidden,
// and its dark theme turns into black on white.
const PRINT_CSS = `
@media print {
  @page { margin: 14mm; }
  html, body { background: #ffffff !important; }
  nav[aria-label="Dashboard sections"], .no-print { display: none !important; }
  body *:not(:has(#payvify-statement)):not(#payvify-statement):not(#payvify-statement *) { display: none !important; }
  body *:has(#payvify-statement) { background: transparent !important; box-shadow: none !important; border-color: transparent !important; }
  #payvify-statement, #payvify-statement * {
    color: #0f172a !important;
    background: transparent !important;
    border-color: #cbd5e1 !important;
    box-shadow: none !important;
    text-shadow: none !important;
  }
  #payvify-statement { border: 0 !important; padding: 0 !important; }
  #payvify-statement .table-wrapper { overflow: visible !important; border: 1px solid #cbd5e1 !important; }
  #payvify-statement thead, #payvify-statement tbody th { position: static !important; }
  #payvify-statement tr, #payvify-statement section { break-inside: avoid; }
}
`;

function dayLabel(day: string): string {
  const date = new Date(`${day}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return day;
  return date.toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function Amount({ cents, negative = false }: { cents: number; negative?: boolean }) {
  return (
    <span className="font-mono tabular-nums whitespace-nowrap">
      {formatCents(negative && cents !== 0 ? -cents : cents)}
    </span>
  );
}

function StatementLines({ totals }: { totals: DerivedTotals }) {
  const lines: Array<{ label: string; hint: string; cents: number; negative?: boolean; strong?: boolean }> = [
    {
      label: "Gross volume",
      hint: "What customers paid, in US dollars at the rate used when each invoice was priced.",
      cents: totals.grossCents,
      strong: true,
    },
    {
      label: "On-chain fees",
      hint: "Taken inside the payment by the router contract or the Solana split; never reached your wallet.",
      cents: totals.onChainFeeCents,
      negative: true,
    },
    {
      label: "Received in your wallets",
      hint: "Gross volume minus on-chain fees.",
      cents: totals.receivedCents,
    },
    {
      label: "Fee-balance accruals",
      hint: "The fee on payments that could not carry it on-chain (Bitcoin, Litecoin, Dogecoin, TRON, native coins, direct transfers). Added to your fee balance.",
      cents: totals.accrualCents,
      negative: true,
    },
    {
      label: "White-label surcharges",
      hint: "The white-label fee on payments made before the free threshold. Added to your fee balance.",
      cents: totals.surchargeCents,
      negative: true,
    },
    {
      label: "Net after all fees",
      hint: "Gross volume minus every fee above.",
      cents: totals.netCents,
      strong: true,
    },
  ];
  return (
    <dl className="divide-y divide-slate-800 rounded-xl border border-slate-800 bg-carbon-950">
      {lines.map((line) => (
        <div key={line.label} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 px-4 py-3">
          <dt className="min-w-0 flex-1">
            <span className={`block text-sm ${line.strong ? "font-bold text-white" : "text-slate-200"}`}>
              {line.label}
            </span>
            <span className="block text-[11px] text-slate-500 leading-relaxed">{line.hint}</span>
          </dt>
          <dd className={`text-sm ${line.strong ? "font-bold text-white" : "text-slate-200"}`}>
            <Amount cents={line.cents} negative={line.negative} />
          </dd>
        </div>
      ))}
    </dl>
  );
}

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string | string[]; store?: string | string[] }>;
}) {
  const ctx = await getMerchantContext();
  if (!ctx) redirect("/login");

  const sp = await searchParams;
  const rawMonth = Array.isArray(sp.month) ? sp.month[0] : sp.month;
  const rawStore = (Array.isArray(sp.store) ? sp.store[0] : sp.store) || "";

  const now = new Date();
  const months = listRecentMonths(now, STATEMENT_MONTHS_BACK);
  const parsedMonth = parseStatementMonth(rawMonth, now);
  const month = parsedMonth ?? months[0];
  const monthWasInvalid = Boolean(rawMonth) && !parsedMonth;

  const selectedStore = rawStore ? ctx.stores.find((s) => s.id === rawStore) ?? null : null;
  const scope = resolveStoreScope(ctx.storeIds, selectedStore?.id ?? null);
  const scopeLabel = selectedStore ? selectedStore.name : ctx.stores.length > 1 ? "All stores" : ctx.stores[0]?.name ?? "No store";

  const summaryMonths = listRecentMonths(now, SUMMARY_MONTHS);
  const [groupRows, monthRows] = await Promise.all([
    loadStatementGroups(scope, month),
    loadMonthlyGroups(scope, summaryMonths),
  ]);
  const statement = buildStatement(month, groupRows);
  const summary = buildMonthlySummary(summaryMonths, monthRows);
  const summaryTotals = summary.reduce(
    (acc, line) => ({
      count: acc.count + line.count,
      grossCents: acc.grossCents + line.grossCents,
      feesCents: acc.feesCents + line.feesCents,
      netCents: acc.netCents + line.netCents,
    }),
    { count: 0, grossCents: 0, feesCents: 0, netCents: 0 }
  );

  const query = (m: string) =>
    `?month=${encodeURIComponent(m)}${selectedStore ? `&store=${encodeURIComponent(selectedStore.id)}` : ""}`;
  const csvHref = `/api/merchant/reports${query(month)}&format=csv`;
  const generatedAt = formatUtcDateTime(now.toISOString());
  const hasStores = ctx.stores.length > 0;
  const t = statement.totals;

  return (
    <DashboardPageFrame>
      {/* Static CSS (no user input), injected as is so selectors are not escaped. */}
      <style dangerouslySetInnerHTML={{ __html: PRINT_CSS }} />
      <DashboardPageHeader
        title="Reports"
        description="Monthly statements of what your customers paid, the fees, and what you keep, by coin and by day. A payment counts in the month it was paid; all times are UTC and all amounts are in US dollars."
      />

      {!hasStores ? (
        <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 text-sm text-slate-300">
          Your account has no store yet, so there is nothing to report. Create a store with a payout
          wallet (Developers, Stores), then share a{" "}
          <Link href="/dashboard/links" className="text-emerald-300 font-semibold hover:underline">
            payment link
          </Link>
          .
        </div>
      ) : (
        <>
          <form
            method="get"
            data-tour="reports-filters"
            className="no-print flex flex-wrap items-end gap-3 p-4 rounded-2xl bg-carbon-900 border border-slate-800"
          >
            <div className="min-w-[11rem] flex-1 sm:flex-none">
              <label htmlFor="report-month" className="block text-xs font-semibold text-slate-300 mb-1.5">
                Month
              </label>
              <select
                id="report-month"
                name="month"
                defaultValue={month}
                className="w-full px-3 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
              >
                {months.map((m) => (
                  <option key={m} value={m}>
                    {monthLabel(m)}
                  </option>
                ))}
              </select>
            </div>
            {ctx.stores.length > 1 && (
              <div className="min-w-[11rem] flex-1 sm:flex-none">
                <label htmlFor="report-store" className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Store
                </label>
                <select
                  id="report-store"
                  name="store"
                  defaultValue={selectedStore?.id ?? ""}
                  className="w-full px-3 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
                >
                  <option value="">All stores</option>
                  {ctx.stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
            >
              <CalendarRange className="w-4 h-4" aria-hidden="true" />
              Show statement
            </button>
          </form>

          {monthWasInvalid && (
            <p role="status" className="no-print p-3 rounded-xl border bg-amber-950/30 border-amber-500/40 text-xs text-amber-200">
              Statements go back {STATEMENT_MONTHS_BACK} months, so {monthLabel(month)} is shown instead.
            </p>
          )}
          {rawStore && !selectedStore && (
            <p role="status" className="no-print p-3 rounded-xl border bg-amber-950/30 border-amber-500/40 text-xs text-amber-200">
              That store is not one of yours, so all your stores are shown.
            </p>
          )}

          <section
            id="payvify-statement"
            data-tour="reports-statement"
            aria-labelledby="statement-title"
            className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6"
          >
            <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800">
              <div className="space-y-1 min-w-0">
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
                  <FileBarChart className="w-4 h-4" aria-hidden="true" />
                  Payvify statement
                </p>
                <h2 id="statement-title" className="text-xl font-extrabold text-white">
                  {statement.label}
                </h2>
                <p className="text-xs text-slate-400">
                  {scopeLabel} &middot; @{ctx.auth.user.username} &middot; Generated {generatedAt}
                </p>
              </div>
              <div data-tour="reports-actions" className="no-print flex flex-wrap items-start gap-2">
                <DownloadCsvButton href={csvHref} fallbackName={`payvify-statement-${month}.csv`} />
                <PrintStatementButton />
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: "Gross volume", value: formatCents(t.grossCents) },
                { label: "Fees", value: formatCents(t.feesCents) },
                { label: "Net after all fees", value: formatCents(t.netCents) },
                { label: "Payments", value: t.count.toLocaleString("en-US") },
              ].map((card) => (
                <div key={card.label} className="p-4 rounded-xl bg-carbon-950 border border-slate-800">
                  <p className="text-[11px] text-slate-400">{card.label}</p>
                  <p className="mt-1 text-lg sm:text-xl font-extrabold font-mono text-white tabular-nums break-all">
                    {card.value}
                  </p>
                </div>
              ))}
            </div>

            {t.count === 0 ? (
              <div className="p-5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-slate-300 space-y-2">
                <p>
                  No payments were completed in {statement.label}
                  {selectedStore ? ` for ${selectedStore.name}` : ""}.
                </p>
                <p className="text-xs text-slate-400 no-print">
                  Choose another month above, or share a{" "}
                  <Link href="/dashboard/links" className="text-emerald-300 font-semibold hover:underline">
                    payment link
                  </Link>{" "}
                  to get paid.
                </p>
              </div>
            ) : (
              <>
                <StatementLines totals={t} />

                <section aria-labelledby="statement-coins" className="space-y-3">
                  <h3 id="statement-coins" className="text-sm font-bold text-white">
                    By coin and network
                  </h3>
                  <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="statement-coins">
                    <table className="responsive-stack">
                      <thead>
                        <tr>
                          <th scope="col">Coin and network</th>
                          <th scope="col">Payments</th>
                          <th scope="col">Gross</th>
                          <th scope="col">Fees</th>
                          <th scope="col">Net</th>
                          <th scope="col">Share</th>
                        </tr>
                      </thead>
                      <tbody className="text-xs">
                        {statement.byRail.map((line) => (
                          <tr key={`${line.network}:${line.currency}`}>
                            <th scope="row">{railLabel(`${line.network}:${line.currency}`)}</th>
                            <td data-label="Payments" className="font-mono">{line.count}</td>
                            <td data-label="Gross"><Amount cents={line.grossCents} /></td>
                            <td data-label="Fees"><Amount cents={line.feesCents} negative /></td>
                            <td data-label="Net"><Amount cents={line.netCents} /></td>
                            <td data-label="Share" className="font-mono">{formatShare(line.share)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>

                <section aria-labelledby="statement-days" className="space-y-3">
                  <h3 id="statement-days" className="text-sm font-bold text-white">
                    By day (UTC)
                  </h3>
                  <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="statement-days">
                    <table className="responsive-stack">
                      <thead>
                        <tr>
                          <th scope="col">Day</th>
                          <th scope="col">Payments</th>
                          <th scope="col">Gross</th>
                          <th scope="col">Fees</th>
                          <th scope="col">Net</th>
                        </tr>
                      </thead>
                      <tbody className="text-xs">
                        {statement.byDay.map((line) => (
                          <tr key={line.day}>
                            <th scope="row">{dayLabel(line.day)}</th>
                            <td data-label="Payments" className="font-mono">{line.count}</td>
                            <td data-label="Gross"><Amount cents={line.grossCents} /></td>
                            <td data-label="Fees"><Amount cents={line.feesCents} negative /></td>
                            <td data-label="Net"><Amount cents={line.netCents} /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <p className="text-[11px] text-slate-500">Days without payments are not listed.</p>
                </section>
              </>
            )}

            <p className="flex gap-2 text-[11px] text-slate-500 leading-relaxed">
              <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Paid customer payments only: payments of your own fee balance are not income and are
                left out. Every amount is rounded to the cent per payment. Payvify is non-custodial:
                payments went straight to your wallets, and fee-balance amounts are settled
                separately from the fee balance card on the dashboard home.
              </span>
            </p>
          </section>

          <section
            data-tour="reports-summary"
            aria-labelledby="summary-title"
            className="no-print p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
          >
            <div>
              <h2 id="summary-title" className="text-base font-bold text-white">
                Last 12 months
              </h2>
              <p className="text-xs text-slate-400">{scopeLabel}. Open a month for its full statement.</p>
            </div>
            <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="summary-title">
              <table className="responsive-stack">
                <thead>
                  <tr>
                    <th scope="col">Month</th>
                    <th scope="col">Payments</th>
                    <th scope="col">Gross</th>
                    <th scope="col">Fees</th>
                    <th scope="col">Net</th>
                    <th scope="col">
                      <span className="sr-only">Statement</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="text-xs">
                  {summary.map((line) => (
                    <tr key={line.month} aria-current={line.month === month ? "true" : undefined}>
                      <th scope="row" className={line.month === month ? "text-emerald-300" : undefined}>
                        {line.label}
                      </th>
                      <td data-label="Payments" className="font-mono">{line.count}</td>
                      <td data-label="Gross"><Amount cents={line.grossCents} /></td>
                      <td data-label="Fees"><Amount cents={line.feesCents} negative /></td>
                      <td data-label="Net"><Amount cents={line.netCents} /></td>
                      <td data-label="Statement">
                        <Link
                          href={`/dashboard/reports${query(line.month)}`}
                          className="font-semibold text-emerald-300 hover:underline"
                          aria-label={`Statement for ${line.label}`}
                        >
                          View
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="text-xs">
                    <th scope="row" className="text-white">
                      12 months
                    </th>
                    <td data-label="Payments" className="font-mono font-bold">{summaryTotals.count}</td>
                    <td data-label="Gross" className="font-bold"><Amount cents={summaryTotals.grossCents} /></td>
                    <td data-label="Fees" className="font-bold"><Amount cents={summaryTotals.feesCents} negative /></td>
                    <td data-label="Net" className="font-bold"><Amount cents={summaryTotals.netCents} /></td>
                    <td />
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </>
      )}
    </DashboardPageFrame>
  );
}
