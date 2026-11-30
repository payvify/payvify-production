import React from "react";
import Form from "next/form";
import Link from "next/link";
import { Search, SlidersHorizontal } from "lucide-react";
import {
  WEBHOOK_EVENTS,
  WEBHOOK_EVENT_LABELS,
  hasActiveWebhookFilters,
  webhookFiltersToQuery,
  type WebhookFilters,
} from "./delivery-model";

const LABEL = "block text-xs font-semibold text-slate-300";
const FIELD =
  "w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-700 text-sm text-white placeholder:text-slate-500 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-400";

/**
 * Filters as a GET form: the URL holds them, so a view can be bookmarked and
 * it works without JavaScript.
 */
export function WebhookFilterForm({
  filters,
  stores,
}: {
  filters: WebhookFilters;
  stores: ReadonlyArray<{ id: string; name: string }>;
}) {
  const active = hasActiveWebhookFilters(filters);
  return (
    <Form
      key={webhookFiltersToQuery(filters, { page: 1 })}
      action="/dashboard/webhooks"
      scroll={false}
      aria-label="Filter webhook deliveries"
      data-tour="webhooks-filters"
      className="p-4 sm:p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
    >
      <div className="flex items-center gap-2 text-sm font-bold text-white">
        <SlidersHorizontal className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        Filters
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3">
        <div className="sm:col-span-2 lg:col-span-3 xl:col-span-2 space-y-1.5">
          <label htmlFor="webhooks-q" className={LABEL}>
            Search
          </label>
          <div className="relative">
            <Search
              className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="webhooks-q"
              name="q"
              type="search"
              defaultValue={filters.q}
              maxLength={128}
              autoComplete="off"
              spellCheck={false}
              placeholder="Order ID or invoice ID"
              className={`${FIELD} pl-9`}
            />
          </div>
        </div>

        {stores.length > 1 && (
          <div className="space-y-1.5">
            <label htmlFor="webhooks-store" className={LABEL}>
              Store
            </label>
            <select id="webhooks-store" name="store" defaultValue={filters.store} className={FIELD}>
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
          <label htmlFor="webhooks-result" className={LABEL}>
            Result
          </label>
          <select id="webhooks-result" name="result" defaultValue={filters.result} className={FIELD}>
            <option value="">Delivered and failed</option>
            <option value="success">Delivered (2xx)</option>
            <option value="failure">Failed</option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="webhooks-event" className={LABEL}>
            Event
          </label>
          <select id="webhooks-event" name="event" defaultValue={filters.event} className={FIELD}>
            <option value="">All events</option>
            {WEBHOOK_EVENTS.map((e) => (
              <option key={e} value={e}>
                {WEBHOOK_EVENT_LABELS[e]}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="webhooks-from" className={LABEL}>
            Sent from (UTC)
          </label>
          <input id="webhooks-from" name="from" type="date" defaultValue={filters.from} className={FIELD} />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="webhooks-to" className={LABEL}>
            Sent to (UTC)
          </label>
          <input id="webhooks-to" name="to" type="date" defaultValue={filters.to} className={FIELD} />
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
            href="/dashboard/webhooks"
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
