import React from "react";
import Link from "next/link";
import { applySettingsText, type SettingsTextValues } from "@/lib/settings-text";
import {
  FEE_BADGE_LABEL,
  PAUSED_BADGE_LABEL,
  PAUSED_LEGEND,
  coinsByNetwork,
  feeLegend,
  mainnetRailCount,
  type FeeCollection,
} from "./coins";

const FEE_BADGE_CLASS: Record<FeeCollection, string> = {
  split: "bg-emerald-950/40 border-emerald-500/30 text-emerald-200",
  "split-when-listed": "bg-sky-950/40 border-sky-500/30 text-sky-200",
  balance: "bg-amber-950/30 border-amber-500/30 text-amber-200",
};

/**
 * Every coin a customer can pay with, grouped by network, with the token
 * standard their wallet or exchange shows and how the platform fee is
 * collected. `settingsText` holds the current super admin values
 * (getSettingsTextValues on the server); the legend quotes the fee and the
 * fee balance limit from it. `pausedRails` lists the pairs the super admin
 * has switched off (getPausedRailKeys): they stay in the grid, marked Paused.
 */
export function CoinNetworkGrid({
  settingsText,
  pausedRails = [],
}: {
  settingsText: SettingsTextValues;
  pausedRails?: readonly string[];
}) {
  const groups = coinsByNetwork();
  const paused = new Set(pausedRails);
  const anyPaused = groups.some((group) => group.coins.some((coin) => paused.has(coin.key)));
  const legend = anyPaused ? [feeLegend(groups), PAUSED_LEGEND].join(" ") : feeLegend(groups);
  return (
    <div className="space-y-5" data-tour="integration-coins">
      <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4" aria-label={`${mainnetRailCount()} network and coin pairs on ${groups.length} networks`}>
        {groups.map((group) => (
          <li key={group.network} className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <h3 className="text-sm font-bold text-white">
              {group.href ? (
                <Link href={group.href} className="hover:text-emerald-300 underline-offset-2 hover:underline">
                  {group.name}
                </Link>
              ) : (
                group.name
              )}
            </h3>
            <ul className="space-y-2">
              {group.coins.map((coin) => (
                <li key={coin.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm">
                  <span className={`font-mono font-semibold ${paused.has(coin.key) ? "text-slate-400" : "text-emerald-200"}`}>
                    {coin.currency}
                  </span>
                  <span className="flex flex-wrap items-center gap-1.5 text-xs">
                    {paused.has(coin.key) ? (
                      <span className="px-2 py-0.5 rounded-md bg-carbon-950 border border-slate-500/50 text-slate-200 font-semibold">
                        {PAUSED_BADGE_LABEL}
                      </span>
                    ) : null}
                    <span className="px-2 py-0.5 rounded-md bg-carbon-950 border border-white/[0.08] text-slate-300">
                      {coin.standard}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md border ${FEE_BADGE_CLASS[coin.fee]}`}>
                      {FEE_BADGE_LABEL[coin.fee]}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-400 leading-relaxed max-w-3xl">{applySettingsText(legend, settingsText)}</p>
    </div>
  );
}
