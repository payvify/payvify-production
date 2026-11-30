import React from "react";

export interface RevenueDay {
  /** YYYY-MM-DD (UTC). */
  day: string;
  grossUsd: number;
  count: number;
}

export interface RevenueMethod {
  currency: string;
  network: string;
  count: number;
  grossUsd: number;
}

const NETWORK_NAMES: Record<string, string> = {
  base: "Base",
  polygon: "Polygon",
  arbitrum: "Arbitrum One",
  bsc: "BNB Smart Chain",
  solana: "Solana",
  bitcoin: "Bitcoin",
  litecoin: "Litecoin",
  dogecoin: "Dogecoin",
  tron: "TRON",
  base_sepolia: "Base Sepolia (test)",
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function usd(value: number, digits = 2): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;
}

function dayLabel(day: string): string {
  const [, m, d] = day.split("-").map(Number);
  return `${MONTHS[m - 1] ?? ""} ${d}`;
}

/** A round axis maximum above the largest value: 1, 2 or 5 times a power of ten. */
function niceMax(value: number): number {
  if (value <= 0) return 100;
  const power = 10 ** Math.floor(Math.log10(value));
  for (const step of [1, 2, 5, 10]) {
    if (value <= step * power) return step * power;
  }
  return 10 * power;
}

/**
 * The last `days` UTC days ending today, with zero for days without payments.
 * The query behind `rows` must start at 00:00 UTC of the first of these days
 * (merchant-analytics buildPeriodWindow), or the chart and its totals disagree.
 */
export function fillRevenueDays(rows: RevenueDay[], days = 30, now = new Date()): RevenueDay[] {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  const out: RevenueDay[] = [];
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  for (let i = days - 1; i >= 0; i--) {
    const day = new Date(end - i * 86_400_000).toISOString().slice(0, 10);
    out.push(byDay.get(day) ?? { day, grossUsd: 0, count: 0 });
  }
  return out;
}

const H = 200;
const M = { top: 12, right: 12, bottom: 26, left: 56 };

function bestDay(days: RevenueDay[]): RevenueDay {
  return days.reduce((a, d) => (d.grossUsd > a.grossUsd ? d : a), days[0] ?? { day: "", grossUsd: 0, count: 0 });
}

/** How many bars apart the day labels are, so they never overlap. */
function labelStep(dayCount: number, compact: boolean): number {
  if (dayCount <= 7) return compact ? 2 : 1;
  if (dayCount <= 14) return compact ? 4 : 2;
  if (dayCount <= 31) return compact ? 10 : 5;
  return compact ? 30 : 15;
}

/** One bar per day. Drawn at two widths so the labels stay readable on phones. */
function DailyBars({
  days,
  width,
  labelEvery,
  className,
  label,
}: {
  days: RevenueDay[];
  width: number;
  labelEvery: number;
  className: string;
  label: string;
}) {
  const best = bestDay(days);
  const max = niceMax(best.grossUsd);
  const plotW = width - M.left - M.right;
  const plotH = H - M.top - M.bottom;
  const slot = plotW / Math.max(1, days.length);
  const barW = Math.max(2, slot * 0.62);
  const y = (v: number) => M.top + plotH - (v / max) * plotH;
  return (
    <svg viewBox={`0 0 ${width} ${H}`} className={className} role="img" aria-label={label}>
      {[0, 0.5, 1].map((f) => (
        <g key={f}>
          <line
            x1={M.left}
            x2={width - M.right}
            y1={y(max * f)}
            y2={y(max * f)}
            stroke={f === 0 ? "#334155" : "#1E293B"}
            strokeWidth={1}
          />
          <text x={M.left - 8} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill="#94a3b8">
            {usd(max * f, 0)}
          </text>
        </g>
      ))}
      {days.map((d, i) => {
        const h = (d.grossUsd / max) * plotH;
        const x = M.left + i * slot + (slot - barW) / 2;
        return (
          <g key={d.day}>
            <rect
              x={x}
              y={M.top + plotH - h}
              width={barW}
              height={Math.max(0, h)}
              rx={2}
              fill={d.day === best.day ? "#34d399" : "#10b981"}
              opacity={d.grossUsd > 0 ? 1 : 0}
            >
              <title>{`${dayLabel(d.day)}: ${usd(d.grossUsd)} from ${d.count} payment${d.count === 1 ? "" : "s"}`}</title>
            </rect>
            {(i % labelEvery === 0 || i === days.length - 1) && (
              <text x={x + barW / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#94a3b8">
                {dayLabel(d.day)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/**
 * Paid customer payments of the last `periodDays` days (30 unless told
 * otherwise) and what they were paid with. Rendered on the server as plain SVG:
 * nothing to download or hydrate, and the figures are in a table as well for
 * screen readers.
 */
export function MerchantRevenuePanel({
  days,
  methods,
  periodDays,
  headingLevel = 2,
  className = "mb-6",
  emptyHint = "Create a payment link or an invoice below and the chart fills in as customers pay.",
}: {
  days: RevenueDay[];
  methods: RevenueMethod[];
  /** Days covered, for the text; defaults to the number of days given. */
  periodDays?: number;
  headingLevel?: 2 | 3;
  /** Classes added to the outer section (spacing). */
  className?: string;
  /** What to do next, shown when there are no payments. */
  emptyHint?: string;
}) {
  const span = periodDays ?? (days.length || 30);
  const total = days.reduce((s, d) => s + d.grossUsd, 0);
  const count = days.reduce((s, d) => s + d.count, 0);
  const best = bestDay(days);
  // The share of each row is of the period's whole volume, not of the rows shown.
  const shareBase = Math.max(total, methods.reduce((s, m) => s + m.grossUsd, 0));
  const chartLabel = `Daily payments over the last ${span} days: ${usd(total)} from ${count} payments; the best day was ${dayLabel(best.day)} with ${usd(best.grossUsd)}.`;
  const Heading = headingLevel === 3 ? "h3" : "h2";

  return (
    <section
      data-tour="revenue"
      aria-labelledby="revenue-heading"
      className={[className, "rounded-2xl bg-carbon-900 border border-slate-800 p-5 sm:p-6 space-y-5"]
        .filter(Boolean)
        .join(" ")}
    >
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Heading id="revenue-heading" className="text-base font-bold text-white">
            Payments in the last {span} days
          </Heading>
          <p className="text-xs text-slate-400 mt-1">
            Paid customer invoices, valued in US dollars when each invoice was created. Days are UTC.
          </p>
        </div>
        <dl className="flex gap-6 sm:text-right">
          <div>
            <dt className="text-[11px] text-slate-400">Received</dt>
            <dd className="text-lg font-extrabold text-emerald-300 tabular-metric">{usd(total)}</dd>
          </div>
          <div>
            <dt className="text-[11px] text-slate-400">Payments</dt>
            <dd className="text-lg font-extrabold text-white tabular-metric">{count.toLocaleString("en-US")}</dd>
          </div>
        </dl>
      </div>

      {count === 0 ? (
        <p className="text-sm text-slate-300 rounded-xl border border-dashed border-slate-700 p-5">
          No paid invoices in the last {span} days. {emptyHint}
        </p>
      ) : (
        <>
          <DailyBars
            days={days}
            width={720}
            labelEvery={labelStep(days.length, false)}
            className="hidden sm:block w-full h-auto"
            label={chartLabel}
          />
          <DailyBars
            days={days}
            width={360}
            labelEvery={labelStep(days.length, true)}
            className="sm:hidden w-full h-auto"
            label={chartLabel}
          />
        </>
      )}

      {methods.length > 0 && (
        <div
          className="table-wrapper"
          tabIndex={0}
          role="region"
          aria-label={`Payments by coin and network, last ${span} days`}
        >
          <table className="responsive-stack">
            <thead>
              <tr>
                <th scope="col">Paid with</th>
                <th scope="col">Network</th>
                <th scope="col">Payments</th>
                <th scope="col">Amount</th>
                <th scope="col">Share</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((m) => (
                <tr key={`${m.currency}-${m.network}`}>
                  <th scope="row">{m.currency}</th>
                  <td data-label="Network">{NETWORK_NAMES[m.network] ?? m.network}</td>
                  <td data-label="Payments" className="tabular-metric">
                    {m.count.toLocaleString("en-US")}
                  </td>
                  <td data-label="Amount" className="tabular-metric">
                    {usd(m.grossUsd)}
                  </td>
                  <td data-label="Share" className="tabular-metric">
                    {shareBase > 0 ? `${((m.grossUsd / shareBase) * 100).toFixed(1)}%` : "0%"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
