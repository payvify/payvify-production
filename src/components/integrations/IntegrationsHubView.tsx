import React from "react";
import Link from "next/link";
import { ArrowRight, Code2, Link2, Puzzle, Blocks } from "lucide-react";
import {
  INTEGRATION_ENTRIES,
  INTEGRATION_GROUPS,
  INTEGRATIONS_HUB_PATH,
  integrationHref,
  integrationsInGroup,
  latestIntegrationUpdate,
  pluginReleaseFor,
} from "@/lib/integrations";
import { applySettingsTextDeep, type SettingsTextValues } from "@/lib/settings-text";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";
import { IntegrationCard } from "./IntegrationCard";
import { HUB_DECISIONS, HUB_INTRO, HUB_META, HUB_WAYS, buildHubFaqs, compareRows } from "./hub-content";

const WAY_ICONS = { plugin: Puzzle, link: Link2, api: Code2 } as const;

/**
 * The integrations hub (/integrations) with the super admin values given:
 * the page reads them on each request, and tests render this with values
 * they choose, without a database.
 *
 * Entry and hub text may quote the super admin settings as tokens
 * ({{fee_percent}}, {{rail_count}}, see settings-text.ts): they are replaced
 * once here, before anything is rendered or put in the structured data, and
 * the coins answer leaves out the pairs switched off.
 */
export function IntegrationsHubView({
  settingsText,
  pausedRails,
}: {
  /** The current values (getSettingsTextValues). */
  settingsText: SettingsTextValues;
  /** The pairs switched off (getPausedRailKeys). */
  pausedRails: readonly string[];
}) {
  const entries = applySettingsTextDeep(INTEGRATION_ENTRIES, settingsText);
  const hub = applySettingsTextDeep(
    { intro: HUB_INTRO, ways: HUB_WAYS, decisions: HUB_DECISIONS, faqs: buildHubFaqs(pausedRails) },
    settingsText
  );
  const rows = compareRows(entries);

  return (
    <>
      <JsonLd
        webPage={{
          type: "CollectionPage",
          name: "Payvify integrations",
          description: HUB_META.description,
          path: INTEGRATIONS_HUB_PATH,
          dateModified: latestIntegrationUpdate(),
        }}
        itemList={{
          name: "Ways to add Payvify to a website",
          description: "Store plugins, payment links and buttons, and API guides for accepting crypto with Payvify.",
          path: INTEGRATIONS_HUB_PATH,
          items: entries.map((entry) => ({
            name: entry.heroTitle,
            url: integrationHref(entry),
            description: entry.metaDescription,
          })),
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Integrations", path: INTEGRATIONS_HUB_PATH },
        ]}
        faqs={[...hub.faqs]}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-16">
        <header className="space-y-6 max-w-3xl">
          <div className="eyebrow-pill">
            <Blocks className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>Integrations</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            Add crypto payments to any website
          </h1>
          <p className="text-base sm:text-lg text-slate-300 leading-relaxed">{hub.intro}</p>
        </header>

        <section aria-labelledby="ways-heading" className="space-y-6">
          <h2 id="ways-heading" className="text-2xl font-bold text-white">
            Three ways to accept Payvify
          </h2>
          <ul className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {hub.ways.map((way) => {
              const Icon = WAY_ICONS[way.id];
              return (
                <li key={way.id} className="relative p-6 rounded-2xl surface-card flex flex-col gap-3">
                  <Icon className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                  <h3 className="text-lg font-bold text-white">
                    <a
                      href={`#${way.group}`}
                      className="after:absolute after:inset-0 after:rounded-2xl focus-visible:outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-emerald-400"
                    >
                      {way.title}
                    </a>
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">{way.text}</p>
                  <span className="mt-auto inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300" aria-hidden="true">
                    See the guides <ArrowRight className="w-3.5 h-3.5" />
                  </span>
                </li>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="compare-heading" className="space-y-5" data-tour="integrations-compare">
          <div className="space-y-2 max-w-3xl">
            <h2 id="compare-heading" className="text-2xl font-bold text-white">
              Compare the three ways
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Times are for a first setup by someone following the guide, with the Payvify account already created.
            </p>
          </div>
          <div tabIndex={0} role="region" aria-labelledby="compare-heading" className="table-wrapper">
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th scope="col">Way</th>
                  <th scope="col">Setup time</th>
                  <th scope="col">Coding needed</th>
                  <th scope="col">Orders update automatically</th>
                  <th scope="col">Best for</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.way}>
                    <th scope="row" className="!whitespace-normal !align-top text-sm">
                      {row.way}
                    </th>
                    <td data-label="Setup time" className="!align-top text-sm">
                      {row.setupTime}
                    </td>
                    <td data-label="Coding needed" className="!align-top text-sm">
                      {row.coding}
                    </td>
                    <td
                      data-label="Orders update automatically"
                      className={`!align-top text-sm ${row.automatic ? "text-emerald-200" : "text-amber-200"}`}
                    >
                      {row.ordersUpdate}
                    </td>
                    <td data-label="Best for" className="!align-top text-sm text-slate-300 min-w-[14rem]">
                      {row.bestFor}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="space-y-14" data-tour="integrations-groups">
          {INTEGRATION_GROUPS.map((group) => {
            const groupEntries = integrationsInGroup(group.id, entries);
            if (groupEntries.length === 0) return null;
            return (
              <section key={group.id} aria-labelledby={group.id} className="space-y-5">
                <div className="space-y-2 max-w-3xl">
                  <h2 id={group.id} className="text-2xl font-bold text-white scroll-mt-24">
                    {group.title}
                  </h2>
                  <p className="text-sm text-slate-300 leading-relaxed">{group.description}</p>
                </div>
                <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {groupEntries.map((entry) => (
                    <IntegrationCard key={entry.slug} entry={entry} release={pluginReleaseFor(entry)} />
                  ))}
                </ul>
              </section>
            );
          })}
        </div>

        <section aria-labelledby="decide-heading" className="space-y-5" data-tour="integrations-decide">
          <h2 id="decide-heading" className="text-2xl font-bold text-white">
            Which one should I use?
          </h2>
          <ul className="space-y-3">
            {hub.decisions.map((d) => (
              <li key={d.situation} className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2">
                <p className="text-sm sm:text-base font-semibold text-white">{d.situation}</p>
                <p className="text-sm text-slate-300 leading-relaxed">{d.advice}</p>
                <ul className="flex flex-wrap gap-2 pt-1" aria-label={`Guides for: ${d.situation}`}>
                  {d.links.map((link) => (
                    <li key={link.href}>
                      <Link
                        href={link.href}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-950 border border-emerald-500/30 text-emerald-200 hover:bg-emerald-950/40 hover:text-white"
                      >
                        {link.label}
                        <ArrowRight className="w-3 h-3" aria-hidden="true" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </section>

        <FaqAccordion title="Questions about integrations" items={[...hub.faqs]} />

        <section aria-labelledby="hub-start-heading" className="pv-closing space-y-4">
          <h2 id="hub-start-heading" className="text-2xl sm:text-3xl font-extrabold text-white">
            Create your account, then pick a guide
          </h2>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
            The account is free and takes a minute. Every guide starts from it, and every payment goes straight to your
            own wallet. There is no test network: try it with a real $1 payment in USDC on Base or Solana.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/register" className="btn-primary-fintech px-5 py-3 rounded-xl text-sm">
              <span>Create a free account</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link href="/docs" className="btn-secondary-fintech px-5 py-3 rounded-xl text-sm">
              Read the API reference
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
