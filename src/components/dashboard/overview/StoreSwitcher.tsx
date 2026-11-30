"use client";

import React from "react";
import { Loader2, Store } from "lucide-react";

/**
 * Chooses the store whose payment methods, white-label checkout and payout
 * wallets the dashboard home shows. Shown only when the account has more than
 * one store. The choice lives in the URL (?store=), so it survives a reload.
 */
export function StoreSwitcher({
  stores,
  selectedId,
  onSelect,
  pending,
}: {
  stores: ReadonlyArray<{ id: string; name: string }>;
  selectedId: string;
  onSelect: (storeId: string) => void;
  pending: boolean;
}) {
  return (
    <div
      data-tour="dash-store-switcher"
      className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4 rounded-2xl bg-carbon-900 border border-slate-800"
    >
      <div className="flex items-center gap-2">
        <Store className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        <label htmlFor="dashboard-store-select" className="text-xs font-semibold text-slate-200">
          Store
        </label>
      </div>
      <select
        id="dashboard-store-select"
        value={selectedId}
        onChange={(e) => onSelect(e.target.value)}
        aria-describedby="dashboard-store-hint"
        className="min-w-0 max-w-full sm:max-w-xs px-3 py-2 rounded-lg bg-carbon-950 border border-slate-700 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
      >
        {stores.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
      <p id="dashboard-store-hint" className="text-[11px] text-slate-400 basis-full sm:basis-auto sm:flex-1 min-w-0">
        Payment methods, white-label checkout and payout wallets below are for this store. Totals above cover all your
        stores.
      </p>
      <span role="status" aria-live="polite" className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
        {pending ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            Loading the store
          </>
        ) : null}
      </span>
    </div>
  );
}
