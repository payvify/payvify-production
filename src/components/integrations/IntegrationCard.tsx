import React from "react";
import Link from "next/link";
import type { IntegrationPageEntry, PluginRelease } from "@/lib/integrations/types";
import { INTEGRATION_METHOD_LABELS, formatDuration, integrationHref } from "@/lib/integrations";

/**
 * A card on the hub. The whole card is clickable through the heading link
 * (stretched over the card), so the accessible name stays the platform name.
 */
export function IntegrationCard({
  entry,
  release,
}: {
  entry: IntegrationPageEntry;
  release?: PluginRelease;
}) {
  const time = formatDuration(entry.timeMinutes);
  return (
    <li className="relative flex flex-col gap-3 p-5 rounded-2xl surface-card">
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-base font-bold text-white leading-snug">
          <Link
            href={integrationHref(entry)}
            className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-emerald-400"
          >
            {entry.name}
          </Link>
        </h3>
        {release ? (
          <span className="shrink-0 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 font-mono text-[11px] text-emerald-200">
            v{release.version}
          </span>
        ) : null}
      </div>
      <p className="text-sm text-slate-300 leading-relaxed line-clamp-3">{entry.heroSubtitle}</p>
      <dl className="mt-auto flex flex-wrap gap-1.5 text-[11px] font-semibold">
        <div>
          <dt className="sr-only">Method</dt>
          <dd className="px-2 py-1 rounded-md bg-carbon-950 border border-white/[0.08] text-slate-200">
            {INTEGRATION_METHOD_LABELS[entry.method]}
          </dd>
        </div>
        <div>
          <dt className="sr-only">Difficulty</dt>
          <dd className="px-2 py-1 rounded-md bg-carbon-950 border border-white/[0.08] text-slate-300">{entry.difficulty}</dd>
        </div>
        {time ? (
          <div>
            <dt className="sr-only">Time</dt>
            <dd className="px-2 py-1 rounded-md bg-carbon-950 border border-white/[0.08] text-slate-300">{time}</dd>
          </div>
        ) : null}
      </dl>
    </li>
  );
}
