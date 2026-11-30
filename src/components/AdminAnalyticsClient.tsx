"use client";

import React, { useRef, useState } from "react";
import {
  ChartLine,
  Compass,
  FileText,
  Globe,
  Link2,
  Loader2,
  Megaphone,
  MonitorSmartphone,
  RefreshCw,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react";
import {
  ANALYTICS_LIVE_WINDOW_MINUTES,
  ANALYTICS_RANGE_DAYS,
  ANALYTICS_RETENTION_DAYS,
  DEFAULT_ANALYTICS_RANGE_DAYS,
  type AnalyticsCampaignRow,
  type AnalyticsRangeDays,
  type AnalyticsRow,
  type VisitAnalyticsReport,
} from "@/lib/analytics";
import { AdminAnalyticsChart, formatCount, formatDayLabel } from "./AdminAnalyticsChart";

const LOAD_ERROR = "Visit statistics could not be loaded. Try again in a moment.";

export function AdminAnalyticsClient({
  initialReport,
}: {
  initialReport: VisitAnalyticsReport | null;
}) {
  const [report, setReport] = useState<VisitAnalyticsReport | null>(initialReport);
  const [range, setRange] = useState<AnalyticsRangeDays>(
    initialReport?.rangeDays ?? DEFAULT_ANALYTICS_RANGE_DAYS
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(initialReport ? null : LOAD_ERROR);
  const pending = useRef<AbortController | null>(null);

  const load = async (days: AnalyticsRangeDays) => {
    // Only the latest request may update the page, so a slow answer for a
    // range the admin has already left never overwrites the current one.
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setRange(days);
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/admin/analytics?days=${days}`, {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => null)) as
        | (VisitAnalyticsReport & { error?: string })
        | null;
      if (!res.ok || !data || !Array.isArray(data.daily)) {
        setError(data?.error || LOAD_ERROR);
        return;
      }
      setReport(data);
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setError("Network error: visit statistics were not updated.");
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setLoading(false);
      }
    }
  };

  const totals = report?.totals;

  return (
    <div className="space-y-6">
      <section className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <ChartLine className="w-5 h-5 mt-0.5 text-emerald-400 shrink-0" aria-hidden="true" />
          <div>
            <h2 className="text-base font-bold text-white">Visitor Analytics</h2>
            <p className="text-xs text-slate-400">
              {report
                ? `${formatDayLabel(report.from)} to ${formatDayLabel(report.to)}, days in UTC. Updated ${report.generatedAt.slice(11, 16)} UTC.`
                : "Cookie-less page views counted on payvify.io."}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Date range"
            className="inline-flex rounded-xl border border-slate-800 bg-carbon-950 p-1"
          >
            {ANALYTICS_RANGE_DAYS.map((days) => (
              <button
                key={days}
                type="button"
                aria-pressed={range === days}
                disabled={loading && range === days}
                onClick={() => load(days)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  range === days
                    ? "bg-emerald-500 text-slate-950"
                    : "text-slate-300 hover:text-white hover:bg-carbon-800"
                }`}
              >
                Last {days} days
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => load(range)}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-carbon-950 border border-slate-800 text-slate-200 hover:border-emerald-500/40 hover:text-white disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>Refresh</span>
          </button>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="p-3 rounded-xl border text-xs bg-rose-950/40 border-rose-500/40 text-rose-200"
        >
          {error}
        </div>
      )}

      {report && totals && (
        // While a range loads, the previous figures stay in place, dimmed, so
        // nothing jumps.
        <div
          aria-busy={loading}
          className={`space-y-6 transition-opacity ${loading ? "opacity-60" : "opacity-100"}`}
        >
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatTile
              label="Page views"
              value={totals.views}
              note={`Last ${report.rangeDays} days`}
              accent
            />
            <StatTile
              label="Unique visitors"
              value={totals.visitors}
              note="Counted once per day, summed"
            />
            <StatTile
              label="Views today"
              value={totals.viewsToday}
              note={`${formatCount(totals.visitorsToday)} ${
                totals.visitorsToday === 1 ? "visitor" : "visitors"
              } since 00:00 UTC`}
            />
            <StatTile
              label="Live visitors"
              value={totals.liveVisitors}
              note={`Active in the last ${ANALYTICS_LIVE_WINDOW_MINUTES} minutes`}
              live
            />
          </div>

          <section className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white">Daily page views and visitors</h3>
              <p className="text-xs text-slate-400">
                Hover, tap or use the arrow keys on the chart to read a day.
              </p>
            </div>
            <AdminAnalyticsChart daily={report.daily} />
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <BreakdownTable
              title="Top pages"
              icon={FileText}
              labelHeader="Page"
              rows={report.pages}
              mono
              empty="No page views in this range."
            />
            <BreakdownTable
              title="Top referrers"
              icon={Link2}
              labelHeader="Site"
              rows={report.referrers}
              empty="No visits from other sites in this range."
              note="Arrivals from other sites. Direct visits and links within payvify.io are not listed."
            />
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <BreakdownTable
              title="Countries"
              icon={Globe}
              labelHeader="Country"
              rows={report.countries}
              shareOf={totals.visitors}
              empty="No countries in this range."
            />
            <BreakdownTable
              title="Devices"
              icon={MonitorSmartphone}
              labelHeader="Device"
              rows={report.devices}
              shareOf={totals.visitors}
              empty="No devices in this range."
            />
            <BreakdownTable
              title="Browsers"
              icon={Compass}
              labelHeader="Browser"
              rows={report.browsers}
              shareOf={totals.visitors}
              empty="No browsers in this range."
            />
          </div>

          <CampaignTable rows={report.campaigns} />

          <section className="p-5 rounded-2xl bg-carbon-900 border border-emerald-500/30 space-y-2">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <h3>How visits are counted</h3>
            </div>
            <ul className="list-disc pl-5 space-y-1 text-xs text-slate-300 leading-relaxed">
              <li>No cookies and no browser storage. IP addresses and user agents are never stored.</li>
              <li>
                A visitor is told apart by a hash made with a random key that changes every UTC day
                and is then deleted, so the same person counts once per day and visits cannot be
                linked across days.
              </li>
              <li>
                Bots, crawlers, monitoring tools and headless browsers are left out, as are admin and
                API pages and visits to local or preview servers.
              </li>
              <li>
                Checkouts are grouped as /pay/[invoice] and public profiles as /u/[username]; invoice
                ids and usernames are never kept. Page views are deleted after{" "}
                {ANALYTICS_RETENTION_DAYS} days.
              </li>
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}

function StatTile({
  label,
  value,
  note,
  accent = false,
  live = false,
}: {
  label: string;
  value: number;
  note: string;
  accent?: boolean;
  live?: boolean;
}) {
  return (
    <div
      className={`p-5 rounded-2xl bg-carbon-900 border ${
        accent ? "border-emerald-500/35" : "border-slate-800"
      }`}
    >
      <div className="flex items-center gap-1.5 text-xs text-slate-400">
        {live && (
          <span
            aria-hidden="true"
            className={`inline-block w-1.5 h-1.5 rounded-full ${
              value > 0 ? "bg-emerald-400 motion-safe:animate-pulse" : "bg-slate-600"
            }`}
          />
        )}
        <span>{label}</span>
      </div>
      <div
        className={`text-2xl font-extrabold font-mono mt-1 ${
          accent ? "text-emerald-400" : "text-white"
        }`}
      >
        {formatCount(value)}
      </div>
      <div className="text-[11px] text-slate-400 mt-1">{note}</div>
    </div>
  );
}

function BreakdownTable({
  title,
  icon: Icon,
  labelHeader,
  rows,
  empty,
  note,
  mono = false,
  shareOf,
}: {
  title: string;
  icon: LucideIcon;
  labelHeader: string;
  rows: AnalyticsRow[];
  empty: string;
  note?: string;
  mono?: boolean;
  /** When given, each row also shows its share of this many visitors. */
  shareOf?: number;
}) {
  const top = rows.reduce((max, row) => Math.max(max, row.visitors), 0);
  return (
    <section className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3 min-w-0">
      <div className="flex items-center gap-2">
        <Icon className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        <h3 className="text-sm font-bold text-white">{title}</h3>
      </div>
      {note && <p className="text-[11px] text-slate-400">{note}</p>}
      {rows.length === 0 ? (
        <p className="text-xs text-slate-400 py-4">{empty}</p>
      ) : (
        <table className="w-full text-xs">
          <caption className="sr-only">
            {title}: visitors and page views in the selected range
          </caption>
          <thead>
            <tr className="text-slate-400">
              <th scope="col" className="pb-2 text-left font-semibold">{labelHeader}</th>
              <th scope="col" className="pb-2 pl-3 text-right font-semibold">Visitors</th>
              <th scope="col" className="pb-2 pl-3 text-right font-semibold">Views</th>
              {shareOf !== undefined && (
                <th scope="col" className="pb-2 pl-3 text-right font-semibold">Share</th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.label}|${row.detail ?? ""}`} className="border-t border-slate-800/70 align-top">
                <th scope="row" className="py-2 pr-2 text-left font-medium text-slate-200 max-w-0 w-full">
                  <div className="flex items-baseline gap-1.5 min-w-0">
                    <span className={`min-w-0 truncate ${mono ? "font-mono" : ""}`} title={row.label}>
                      {row.label}
                    </span>
                    {row.detail && (
                      <span className="shrink-0 font-mono text-[10px] text-slate-400">{row.detail}</span>
                    )}
                  </div>
                  {/* Ranked by visitors: the bar is each row against the first. */}
                  <div aria-hidden="true" className="mt-1.5 h-1 rounded-full bg-carbon-800">
                    <div
                      className="h-1 rounded-full bg-emerald-500/70"
                      style={{ width: `${top > 0 ? Math.max(2, (row.visitors / top) * 100) : 0}%` }}
                    />
                  </div>
                </th>
                <td className="py-2 pl-3 text-right tabular-nums text-slate-200">
                  {formatCount(row.visitors)}
                </td>
                <td className="py-2 pl-3 text-right tabular-nums text-slate-400">
                  {formatCount(row.views)}
                </td>
                {shareOf !== undefined && (
                  <td className="py-2 pl-3 text-right tabular-nums text-slate-400">
                    {shareOf > 0 ? `${Math.round((row.visitors / shareOf) * 100)}%` : "0%"}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function CampaignTable({ rows }: { rows: AnalyticsCampaignRow[] }) {
  const tag = (value: string | null) =>
    value ? (
      <span className="font-mono text-slate-200 break-all">{value}</span>
    ) : (
      <span className="italic text-slate-400">not set</span>
    );
  return (
    <section className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
      <div className="flex items-center gap-2">
        <Megaphone className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        <h3 className="text-sm font-bold text-white">UTM campaigns</h3>
      </div>
      <p className="text-[11px] text-slate-400">
        Views of links tagged with utm_source, utm_medium or utm_campaign.
      </p>
      {rows.length === 0 ? (
        <p className="text-xs text-slate-400 py-4">No tagged visits in this range.</p>
      ) : (
        <div tabIndex={0} role="region" aria-label="UTM campaigns" className="table-wrapper">
          <table className="responsive-stack">
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Medium</th>
                <th scope="col">Campaign</th>
                <th scope="col" className="text-right">Visitors</th>
                <th scope="col" className="text-right">Views</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${row.source}|${row.medium}|${row.campaign}`}>
                  <th scope="row" className="text-xs">{tag(row.source)}</th>
                  <td data-label="Medium" className="text-xs">{tag(row.medium)}</td>
                  <td data-label="Campaign" className="text-xs">{tag(row.campaign)}</td>
                  <td data-label="Visitors" className="text-xs text-right tabular-nums">
                    {formatCount(row.visitors)}
                  </td>
                  <td data-label="Views" className="text-xs text-right tabular-nums text-slate-400">
                    {formatCount(row.views)}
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
