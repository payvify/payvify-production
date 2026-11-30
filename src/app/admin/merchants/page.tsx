import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { ChevronLeft, ChevronRight, Search, Users } from "lucide-react";
import { getUnlockedSuperAdmin } from "@/lib/admin-guard";
import {
  directoryHref,
  formatUsd,
  formatUtc,
  isDirectoryFiltered,
  pageCount,
  parseMerchantDirectoryQuery,
  type SearchParamsRecord,
} from "@/lib/admin-merchant-detail";
import { loadMerchantDirectory, type MerchantDirectoryData } from "./_lib/directory-data";
import { EmptyState, Kpi, Pill, TableFrame } from "@/components/admin-merchants/ui";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Merchant Directory",
  robots: { index: false, follow: false },
};

const SELECT_CLASS = "w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-xs text-white";

/** "$5" for whole dollars, "$12.50" otherwise. */
function limitText(value: number): string {
  return Number.isInteger(value) ? formatUsd(value, 0) : formatUsd(value);
}

export default async function MerchantDirectoryPage({
  searchParams,
}: {
  searchParams: Promise<SearchParamsRecord>;
}) {
  // Must run before any data is loaded; the layout alone does not protect this page.
  const admin = await getUnlockedSuperAdmin();
  if (!admin) return null;

  const query = parseMerchantDirectoryQuery(await searchParams);

  // A failed read shows a notice instead of an error page.
  let data: MerchantDirectoryData | null = null;
  try {
    data = await loadMerchantDirectory(query);
  } catch (err) {
    console.error("[Payvify Admin] Merchant directory failed:", err instanceof Error ? err.message : err);
  }

  const pages = data ? pageCount(data.total, data.pageSize) : 1;
  const firstRow = data && data.total > 0 ? (query.page - 1) * data.pageSize + 1 : 0;
  const lastRow = data ? Math.min(data.total, (query.page - 1) * data.pageSize + data.rows.length) : 0;
  const filtered = isDirectoryFiltered(query);

  return (
    <div className="space-y-6 min-w-0">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <h2 className="flex items-center gap-2 text-xl sm:text-2xl font-extrabold text-white">
            <Users className="w-6 h-6 text-emerald-400" aria-hidden="true" />
            Merchant directory
          </h2>
          <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
            Every account with its stores, settled volume, fee balance and last sign-in. Open an account for its
            full detail: stores and payout addresses, invoices, fee ledger, webhooks, security log and admin actions.
          </p>
        </div>
        <Link
          href="/admin"
          className="text-xs font-semibold text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
        >
          Back to the Master Control Center
        </Link>
      </header>

      {data ? (
        <dl data-tour="admin-merchant-directory-kpis" className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <Kpi label="Accounts" value={data.kpis.accounts.toLocaleString("en-US")} />
          <Kpi label="Active" value={data.kpis.active.toLocaleString("en-US")} tone="good" />
          <Kpi label="Banned" value={data.kpis.banned.toLocaleString("en-US")} tone={data.kpis.banned > 0 ? "bad" : "default"} />
          <Kpi label="Stores" value={data.kpis.stores.toLocaleString("en-US")} />
          <Kpi label="Settled volume" value={formatUsd(data.kpis.volumeUsd)} hint="Paid customer invoices, test network excluded" />
          <Kpi
            label="At their fee limit"
            value={data.kpis.atFeeLimit.toLocaleString("en-US")}
            tone={data.kpis.atFeeLimit > 0 ? "warn" : "default"}
            hint={`Direct rails paused until paid. Default ${limitText(data.defaultFeeLimitUsd)}${
              data.kpis.customFeeLimits > 0
                ? `; ${data.kpis.customFeeLimits.toLocaleString("en-US")} with a custom limit`
                : ""
            }`}
          />
        </dl>
      ) : null}

      <form
        method="get"
        action="/admin/merchants"
        role="search"
        aria-label="Search and filter accounts"
        data-tour="admin-merchant-directory-filters"
        className="p-4 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3"
      >
        <div className="space-y-1">
          <label htmlFor="dir-q" className="block text-[11px] font-semibold text-slate-300">
            Search
          </label>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate-500" aria-hidden="true" />
            <input
              id="dir-q"
              name="q"
              type="search"
              defaultValue={query.q}
              maxLength={120}
              placeholder="Username, user id, store name, store id or any payout address (partial match)"
              className="w-full pl-9 pr-3 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-xs text-white placeholder:text-slate-600"
            />
          </div>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
          <div className="space-y-1">
            <label htmlFor="dir-status" className="block text-[11px] font-semibold text-slate-300">
              Status
            </label>
            <select id="dir-status" name="status" defaultValue={query.status} className={SELECT_CLASS}>
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="banned">Banned</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="dir-role" className="block text-[11px] font-semibold text-slate-300">
              Role
            </label>
            <select id="dir-role" name="role" defaultValue={query.role} className={SELECT_CLASS}>
              <option value="">Any role</option>
              <option value="merchant">Merchant</option>
              <option value="super_admin">Super admin</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="dir-twofa" className="block text-[11px] font-semibold text-slate-300">
              2FA
            </label>
            <select id="dir-twofa" name="twofa" defaultValue={query.twofa} className={SELECT_CLASS}>
              <option value="">On or off</option>
              <option value="on">On</option>
              <option value="off">Off</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="dir-wl" className="block text-[11px] font-semibold text-slate-300">
              White-label
            </label>
            <select id="dir-wl" name="whitelabel" defaultValue={query.whitelabel} className={SELECT_CLASS}>
              <option value="">Any</option>
              <option value="yes">Has a white-label store</option>
              <option value="no">No white-label store</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="dir-fee" className="block text-[11px] font-semibold text-slate-300">
              Fee balance
            </label>
            <select id="dir-fee" name="fee" defaultValue={query.fee} className={SELECT_CLASS}>
              <option value="">Any</option>
              <option value="owing">Owes a balance</option>
              <option value="at_limit">At their limit</option>
              <option value="custom_limit">Has a custom limit</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="dir-sort" className="block text-[11px] font-semibold text-slate-300">
              Sort by
            </label>
            <select id="dir-sort" name="sort" defaultValue={query.sort} className={SELECT_CLASS}>
              <option value="newest">Newest first</option>
              <option value="volume">Settled volume</option>
              <option value="invoices">Paid invoices</option>
              <option value="last_login">Last sign-in</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            Search
          </button>
          {filtered || query.sort !== "newest" ? (
            <Link
              href="/admin/merchants"
              className="inline-flex items-center px-4 py-2 rounded-lg text-xs font-semibold bg-carbon-800 border border-slate-700 text-slate-200 hover:bg-carbon-700"
            >
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      {!data ? (
        <p role="status" className="p-4 rounded-xl border border-rose-500/40 bg-rose-950/40 text-xs text-rose-200">
          The directory could not be loaded just now. Reload the page to try again.
        </p>
      ) : (
        <section aria-labelledby="dir-results" className="space-y-3" data-tour="admin-merchant-directory">
          <h3 id="dir-results" className="text-xs text-slate-400" aria-live="polite">
            {data.total === 0
              ? filtered
                ? "No account matches these filters."
                : "No account yet."
              : data.rows.length === 0
                ? `No accounts on page ${query.page.toLocaleString("en-US")}: there are ${pages.toLocaleString("en-US")} pages.`
                : `Showing ${firstRow.toLocaleString("en-US")} to ${lastRow.toLocaleString("en-US")} of ${data.total.toLocaleString("en-US")} accounts`}
          </h3>

          {data.rows.length === 0 ? (
            data.total > 0 ? (
              <EmptyState>
                This page is past the last one.{" "}
                <Link href={directoryHref(query, { page: pages })} className="text-emerald-400 underline">
                  Go to page {pages}
                </Link>
                .
              </EmptyState>
            ) : null
          ) : (
            <TableFrame label="Merchant accounts">
              <thead>
                <tr>
                  <th scope="col">Account</th>
                  <th scope="col">Status</th>
                  <th scope="col">Verified</th>
                  <th scope="col">2FA</th>
                  <th scope="col">Stores</th>
                  <th scope="col">Settled volume</th>
                  <th scope="col">Paid invoices</th>
                  <th scope="col">Fee balance</th>
                  <th scope="col">Last sign-in</th>
                  <th scope="col">Joined</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((m) => {
                  const balance = Math.max(0, Math.round(m.fee_balance_usd * 100) / 100);
                  return (
                    <tr key={m.id}>
                      <th scope="row" className="min-w-[10rem]">
                        <Link
                          href={`/admin/merchants/${encodeURIComponent(m.id)}`}
                          className="text-emerald-400 hover:underline font-semibold break-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
                        >
                          @{m.username}
                        </Link>
                        <span className="block text-[10px] font-mono font-normal text-slate-500 break-all">{m.id}</span>
                        {m.role === "super_admin" ? (
                          <span className="block mt-1">
                            <Pill tone="warn">Super admin</Pill>
                          </span>
                        ) : null}
                      </th>
                      <td data-label="Status">
                        <Pill tone={m.status === "active" ? "good" : "bad"}>{m.status}</Pill>
                      </td>
                      <td data-label="Verified">{m.is_verified === 1 ? "Yes" : "No"}</td>
                      <td data-label="2FA">
                        {m.two_fa_enabled === 1 ? (
                          <span className="text-emerald-400 font-semibold">On</span>
                        ) : (
                          <span className="text-slate-500">Off</span>
                        )}
                      </td>
                      <td data-label="Stores" className="tabular-metric">
                        {m.store_count}
                        {m.whitelabel_stores > 0 ? (
                          <span className="block text-[10px] text-sky-300">{m.whitelabel_stores} white-label</span>
                        ) : null}
                      </td>
                      <td data-label="Settled volume" className="tabular-metric whitespace-nowrap">
                        {formatUsd(m.settled_usd)}
                      </td>
                      <td data-label="Paid invoices" className="tabular-metric">
                        {m.paid_count.toLocaleString("en-US")}
                      </td>
                      <td data-label="Fee balance" className="tabular-metric whitespace-nowrap">
                        {m.fee_at_limit ? <Pill tone="bad">{formatUsd(balance)} at limit</Pill> : formatUsd(balance)}
                        {m.fee_limit_source === "custom" ? (
                          <span className="block text-[10px] text-sky-300">Custom limit {formatUsd(m.fee_limit_usd)}</span>
                        ) : null}
                      </td>
                      <td data-label="Last sign-in" className="font-mono whitespace-nowrap">
                        {m.last_login_at ? formatUtc(m.last_login_at) : <span className="text-slate-500">Never</span>}
                      </td>
                      <td data-label="Joined" className="font-mono whitespace-nowrap">
                        {formatUtc(m.created_at, { dateOnly: true })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </TableFrame>
          )}

          {pages > 1 ? (
            <nav aria-label="Directory pages" className="flex flex-wrap items-center justify-between gap-3">
              {query.page > 1 ? (
                <Link
                  href={directoryHref(query, { page: Math.min(query.page - 1, pages) })}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-carbon-800 border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-carbon-700"
                  rel="prev"
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  Previous
                </Link>
              ) : (
                <span />
              )}
              <span className="text-xs text-slate-400">
                Page {Math.min(query.page, pages).toLocaleString("en-US")} of {pages.toLocaleString("en-US")}
              </span>
              {query.page < pages ? (
                <Link
                  href={directoryHref(query, { page: query.page + 1 })}
                  className="inline-flex items-center gap-1 px-3.5 py-2 rounded-lg bg-carbon-800 border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-carbon-700"
                  rel="next"
                >
                  Next
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>
      )}
    </div>
  );
}
