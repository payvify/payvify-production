import React from "react";
import Form from "next/form";
import Link from "next/link";
import { Search, SlidersHorizontal } from "lucide-react";
import {
  EXPLORER_COINS,
  EXPLORER_NETWORK_OPTIONS,
  INVOICE_STATUSES,
  INVOICE_STATUS_META,
  PAYMENT_SORTS,
  PAYMENT_SORT_LABELS,
  hasActivePaymentFilters,
  paymentFiltersToQuery,
  type PaymentFilters,
} from "@/lib/merchant-analytics";

const LABEL = "block text-xs font-semibold text-slate-300";
const FIELD =
  "w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-400";

/**
 * The explorer's filters as a GET form: the URL holds every filter, so a view
 * can be bookmarked or shared, and the export uses the same values. Works
 * without JavaScript; with it, Next navigates without a full reload.
 */
export function PaymentsFilterForm({
  filters,
  stores,
}: {
  filters: PaymentFilters;
  stores: ReadonlyArray<{ id: string; name: string }>;
}) {
  const active = hasActivePaymentFilters(filters);
  return (
    <Form
      // A new key per filter set resets the fields after "Clear filters".
      key={paymentFiltersToQuery(filters, { page: undefined })}
      action="/dashboard/payments"
      scroll={false}
      aria-label="Filter payments"
      data-tour="payments-filters"
      className="p-4 sm:p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
    >
      <div className="flex items-center gap-2 text-sm font-bold text-white">
        <SlidersHorizontal className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        Filters
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="sm:col-span-2 lg:col-span-4 space-y-1.5">
          <label htmlFor="payments-q" className={LABEL}>
            Search
          </label>
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="payments-q"
              name="q"
              type="search"
              defaultValue={filters.q}
              maxLength={128}
              autoComplete="off"
              spellCheck={false}
              placeholder="Order ID, invoice ID, transaction hash or payer wallet"
              className={`${FIELD} pl-9`}
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="payments-status" className={LABEL}>
            Status
          </label>
          <select id="payments-status" name="status" defaultValue={filters.status} className={FIELD}>
            <option value="">All statuses</option>
            {INVOICE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {INVOICE_STATUS_META[s].label}
              </option>
            ))}
          </select>
        </div>

        {stores.length > 1 && (
          <div className="space-y-1.5">
            <label htmlFor="payments-store" className={LABEL}>
              Store
            </label>
            <select id="payments-store" name="store" defaultValue={filters.store} className={FIELD}>
              <option value="">All stores</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="payments-network" className={LABEL}>
            Network
          </label>
          <select id="payments-network" name="network" defaultValue={filters.network} className={FIELD}>
            <option value="">All networks</option>
            {EXPLORER_NETWORK_OPTIONS.map((n) => (
              <option key={n.value} value={n.value}>
                {n.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="payments-coin" className={LABEL}>
            Coin
          </label>
          <select id="payments-coin" name="coin" defaultValue={filters.coin} className={FIELD}>
            <option value="">All coins</option>
            {EXPLORER_COINS.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="payments-from" className={LABEL}>
            Created from (UTC)
          </label>
          <input id="payments-from" name="from" type="date" defaultValue={filters.from} className={FIELD} />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="payments-to" className={LABEL}>
            Created to (UTC)
          </label>
          <input id="payments-to" name="to" type="date" defaultValue={filters.to} className={FIELD} />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="payments-sort" className={LABEL}>
            Sort
          </label>
          <select id="payments-sort" name="sort" defaultValue={filters.sort} className={FIELD}>
            {PAYMENT_SORTS.map((s) => (
              <option key={s} value={s}>
                {PAYMENT_SORT_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="submit"
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          Apply filters
        </button>
        {active && (
          <Link
            href="/dashboard/payments"
            scroll={false}
            className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-semibold bg-carbon-950 border border-slate-700 text-slate-200 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            Clear filters
          </Link>
        )}
      </div>
    </Form>
  );
}
