import React from "react";
import Link from "next/link";
import {
  ArrowDownRight,
  ArrowUpRight,
  Clock3,
  FileBarChart,
  Link2,
  Minus,
  Puzzle,
  ReceiptText,
} from "lucide-react";
import { MerchantRevenuePanel, fillRevenueDays } from "@/components/MerchantRevenuePanel";
import { PaymentStatusPill } from "@/components/dashboard/payments/PaymentStatusPill";
import {
  OVERVIEW_PERIODS,
  PERIOD_DAYS,
  activityEvent,
  coinOnNetworkLabel,
  formatUtcDateTime,
  formatUtcDay,
  invoiceAmountUsdLabel,
  type KpiCard,
  type KpiChange,
  type OverviewData,
  type OverviewPeriod,
} from "@/lib/merchant-analytics";

/**
 * The top of the dashboard home: period links (no client code), the seven KPI
 * cards against the previous period, the daily chart and the latest activity.
 * Server component; every figure comes from merchant-analytics.
 */

const TONE_CLASS: Record<KpiChange["tone"], string> = {
  good: "text-emerald-300",
  bad: "text-rose-300",
  neutral: "text-slate-400",
};

function ChangeBadge({ change }: { change: KpiChange | null }) {
  if (!change) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
        <Clock3 className="w-3.5 h-3.5" aria-hidden="true" />
        Right now
      </span>
    );
  }
  const Icon = change.direction === "up" ? ArrowUpRight : change.direction === "down" ? ArrowDownRight : Minus;
  return (
    <span
      title={change.description}
      className={`inline-flex items-center gap-1 text-[11px] font-semibold ${TONE_CLASS[change.tone]}`}
    >
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />
      <span aria-hidden="true">{change.text}</span>
      <span className="sr-only">{change.description}</span>
    </span>
  );
}

function periodHref(period: OverviewPeriod, storeParam: string | null | undefined): string {
  const params = new URLSearchParams({ period });
  if (storeParam) params.set("store", storeParam);
  return `/dashboard?${params.toString()}`;
}

const SHORTCUTS = [
  { href: "/dashboard/payments", label: "All payments", icon: ReceiptText },
  { href: "/dashboard/links", label: "Create a payment link", icon: Link2 },
  { href: "/dashboard/integrations", label: "Plugins and integrations", icon: Puzzle },
  { href: "/dashboard/reports", label: "Monthly statements", icon: FileBarChart },
] as const;

export function DashboardOverview({
  data,
  cards,
  period,
  storeNames,
  storeParam,
  now,
}: {
  data: OverviewData;
  cards: KpiCard[];
  period: OverviewPeriod;
  /** Store id -> name, for the activity list; names are shown when there is more than one store. */
  storeNames: Record<string, string>;
  /** Kept in the period links when the page URL names a store. */
  storeParam?: string | null;
  now?: Date;
}) {
  const storeCount = Object.keys(storeNames).length;
  const days = PERIOD_DAYS[period];
  const chartDays = fillRevenueDays(data.days, days, now ?? new Date(data.window.currentEnd));
  const scopeText = storeCount > 1 ? `All ${storeCount} stores` : storeCount === 1 ? "Your store" : "No store yet";

  return (
    <section aria-labelledby="overview-heading" data-tour="dash-overview" className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 id="overview-heading" className="text-lg font-bold text-white">
            Overview
          </h2>
          <p className="text-xs text-slate-400 mt-1 leading-relaxed">
            {scopeText}, {formatUtcDay(data.window.firstDay)} to {formatUtcDay(data.window.lastDay)} (UTC). Changes compare
            with the previous {days} days up to the same time of day.
          </p>
        </div>
        <nav aria-label="Overview period" data-tour="dash-period">
          <ul className="inline-flex p-1 gap-1 rounded-xl bg-carbon-900 border border-slate-800">
            {OVERVIEW_PERIODS.map((p) => {
              const active = p === period;
              return (
                <li key={p}>
                  <Link
                    href={periodHref(p, storeParam)}
                    scroll={false}
                    aria-current={active ? "true" : undefined}
                    className={`inline-flex items-center px-3 py-2 rounded-lg text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
                      active ? "bg-emerald-500/15 text-emerald-300" : "text-slate-400 hover:text-white"
                    }`}
                  >
                    <span className="sr-only">Last </span>
                    {PERIOD_DAYS[p]} days
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </div>

      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3" data-tour="dash-kpis">
        {cards.map((card) => (
          <div
            key={card.id}
            className="min-w-0 p-3.5 sm:p-4 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col gap-1"
          >
            <dt className="text-[11px] sm:text-xs font-semibold text-slate-400">{card.label}</dt>
            <dd className="text-lg sm:text-2xl font-extrabold text-white tabular-metric [overflow-wrap:anywhere]">
              {card.value}
            </dd>
            <dd>
              <ChangeBadge change={card.change} />
            </dd>
            <dd className="text-[11px] text-slate-500 leading-snug">{card.detail}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-start">
        <div className="xl:col-span-2 min-w-0">
          <MerchantRevenuePanel
            days={chartDays}
            methods={data.methods}
            periodDays={days}
            headingLevel={3}
            className=""
            emptyHint="Share a payment link or create an invoice, and the chart fills in as customers pay."
          />
        </div>

        <section
          aria-labelledby="recent-activity-heading"
          data-tour="dash-recent-activity"
          className="min-w-0 rounded-2xl bg-carbon-900 border border-slate-800 p-5 sm:p-6 space-y-3"
        >
          <div className="flex items-center justify-between gap-3">
            <h3 id="recent-activity-heading" className="text-base font-bold text-white">
              Recent activity
            </h3>
            <Link
              href="/dashboard/payments"
              className="text-xs font-semibold text-emerald-300 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
            >
              All payments
            </Link>
          </div>
          {data.recent.length === 0 ? (
            <div className="text-sm text-slate-300 rounded-xl border border-dashed border-slate-700 p-4 space-y-2">
              <p>No invoices yet. Invoices you create, and payments as they arrive, show up here.</p>
              <Link href="/dashboard/links" className="inline-block text-xs font-semibold text-emerald-300 hover:underline">
                Create your first payment link
              </Link>
            </div>
          ) : (
            <ol className="divide-y divide-slate-800/80">
              {data.recent.map((row) => {
                const event = activityEvent(row);
                const storeName = storeCount > 1 ? storeNames[row.merchant_id] : "";
                return (
                  <li key={row.id}>
                    <Link
                      href={`/dashboard/payments/${encodeURIComponent(row.id)}`}
                      className="group flex items-start justify-between gap-3 py-3 rounded-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                    >
                      <div className="min-w-0 space-y-1">
                        <PaymentStatusPill status={row.status} />
                        <p className="text-sm font-semibold text-white truncate group-hover:text-emerald-300">
                          {row.order_id}
                        </p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {coinOnNetworkLabel({
                            currency: row.currency,
                            network: row.network,
                            customerRail: row.customer_rail,
                          })}
                          {storeName ? ` · ${storeName}` : ""}
                        </p>
                      </div>
                      <div className="text-right shrink-0 space-y-1 max-w-[50%]">
                        <p className="text-sm font-bold text-white tabular-metric">{invoiceAmountUsdLabel(row)}</p>
                        <p className="text-[11px] text-slate-500">
                          {event.label}{" "}
                          <time dateTime={event.at} className="whitespace-nowrap">
                            {formatUtcDateTime(event.at)}
                          </time>
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </div>

      <nav aria-label="Dashboard shortcuts" className="flex flex-wrap gap-2" data-tour="dash-shortcuts">
        {SHORTCUTS.map(({ href, label, icon: Icon }) => (
          <Link
            key={href}
            href={href}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold bg-carbon-900 border border-slate-800 text-slate-200 hover:text-white hover:border-slate-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Icon className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            {label}
          </Link>
        ))}
      </nav>
    </section>
  );
}
