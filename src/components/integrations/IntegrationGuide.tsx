import React from "react";
import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Clock,
  Gauge,
  Info,
  Layers,
  RefreshCw,
  TriangleAlert,
} from "lucide-react";
import type { IntegrationPageEntry, PluginRelease } from "@/lib/integrations/types";
import { applySettingsText, applySettingsTextDeep, type SettingsTextValues } from "@/lib/settings-text";
import { withPausedPairsNote } from "@/lib/paused-pairs-text";
import {
  INTEGRATION_CATEGORY_LABELS,
  INTEGRATION_METHOD_LABELS,
  INTEGRATION_METHOD_NOUNS,
  INTEGRATIONS_HUB_PATH,
  formatDuration,
  isPackageMethod,
  updatesOrdersAutomatically,
} from "@/lib/integrations";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";
import { CopyCodeButton } from "@/components/CopyCodeButton";
import { InlineText, RichText } from "./RichText";
import { PaymentFlowFigure } from "./PaymentFlowFigure";
import { PluginDownloadCard } from "./PluginDownloadCard";
import { CoinNetworkGrid } from "./CoinNetworkGrid";
import { integrationGuideSchema, plainFaqs } from "./guide-schema";

const LANGUAGE_LABELS: Record<string, string> = {
  bash: "Shell",
  php: "PHP",
  javascript: "JavaScript",
  typescript: "TypeScript",
  python: "Python",
  ruby: "Ruby",
  go: "Go",
  html: "HTML",
  json: "JSON",
  text: "Text",
};

function SectionHeading({ id, children, lead }: { id: string; children: React.ReactNode; lead?: React.ReactNode }) {
  return (
    <div className="space-y-2 max-w-3xl">
      <h2 id={id} className="text-xl sm:text-2xl font-bold text-white scroll-mt-24">
        {children}
      </h2>
      {lead ? <div className="text-sm sm:text-base text-slate-300 leading-relaxed">{lead}</div> : null}
    </div>
  );
}

/**
 * One integration guide, from its registry entry: hero, at a glance, the
 * download (plugins), how the payment flows, the steps with a check each,
 * code samples, coins, troubleshooting, limitations, FAQ and related links.
 * A server component; the only client code is the copy buttons.
 *
 * Entry text may quote super admin settings as tokens ({{fee_limit}},
 * {{fee_percent}}, {{invoice_expiry}}, {{rail_count}}, see settings-text.ts).
 * They are replaced here, before anything is rendered or put in the
 * structured data, with `settingsText`: the current values, read by the page
 * with getSettingsTextValues().
 */
export function IntegrationGuide({
  entry: rawEntry,
  release,
  path,
  settingsText,
  pausedRails,
  extraDownload,
  afterDownload,
}: {
  entry: IntegrationPageEntry;
  release?: PluginRelease;
  /** The canonical path of this page. */
  path: string;
  /** The current super admin values the entry text quotes (getSettingsTextValues). */
  settingsText: SettingsTextValues;
  /** The pairs the super admin has switched off (getPausedRailKeys), marked Paused in the coin grid. */
  pausedRails?: readonly string[];
  /** More download options shown inside the download box. */
  extraDownload?: React.ReactNode;
  /** Shown right after the download box (for example the plugin source). */
  afterDownload?: React.ReactNode;
}) {
  const withValues = applySettingsTextDeep(rawEntry, settingsText);
  // Text that lists every pair a plugin supports ("22 network and coin
  // pairs: ...") stays true of the plugin; while the super admin has pairs
  // switched off, it is followed by the ones customers cannot choose now. The
  // same text reaches the page and the structured data.
  const paused = pausedRails ?? [];
  const entry: IntegrationPageEntry = paused.length
    ? {
        ...withValues,
        coinsNote: withPausedPairsNote(withValues.coinsNote, paused),
        faqs: withValues.faqs.map((faq) => ({ ...faq, answer: withPausedPairsNote(faq.answer, paused) })),
      }
    : withValues;
  const automatic = updatesOrdersAutomatically(entry.method);
  // A page that passes its own download options (the single WooCommerce PHP
  // file) always shows the download box, even before a package is built.
  const hasPlugin =
    Boolean(entry.pluginSlug) || isPackageMethod(entry.method) || Boolean(release) || extraDownload !== undefined;
  const packageNoun = INTEGRATION_METHOD_NOUNS[entry.method];
  const codeSamples = entry.codeSamples ?? [];
  const limitations = entry.limitations ?? [];
  const faqs = plainFaqs(entry);

  const toc: Array<{ id: string; label: string }> = [
    ...(hasPlugin ? [{ id: "download", label: "Download" }] : []),
    { id: "how-it-works", label: "How it works" },
    ...(entry.steps.length ? [{ id: "steps", label: "Steps" }] : []),
    ...(codeSamples.length ? [{ id: "code", label: "Code" }] : []),
    { id: "coins", label: "Coins" },
    ...(entry.troubleshooting.length ? [{ id: "troubleshooting", label: "Troubleshooting" }] : []),
    ...(limitations.length ? [{ id: "limitations", label: "Limitations" }] : []),
    ...(faqs.length ? [{ id: "faq", label: "FAQ" }] : []),
  ];

  return (
    <>
      <JsonLd {...integrationGuideSchema(entry, release, path)} />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14 space-y-14">
        <nav aria-label="Breadcrumb" className="text-xs text-slate-400">
          <ol className="flex flex-wrap items-center gap-1.5">
            <li>
              <Link href="/" className="hover:text-emerald-300">
                Home
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="w-3.5 h-3.5" />
            </li>
            <li>
              <Link href={INTEGRATIONS_HUB_PATH} className="hover:text-emerald-300">
                Integrations
              </Link>
            </li>
            <li aria-hidden="true">
              <ChevronRight className="w-3.5 h-3.5" />
            </li>
            <li>
              <span aria-current="page" className="text-slate-200">
                {entry.name}
              </span>
            </li>
          </ol>
        </nav>

        <header className="space-y-5 max-w-3xl">
          <div className="eyebrow-pill">
            <Layers className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>
              {INTEGRATION_CATEGORY_LABELS[entry.category]} · {INTEGRATION_METHOD_LABELS[entry.method]}
            </span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            {entry.heroTitle}
          </h1>
          <p className="text-base sm:text-lg text-slate-300 leading-relaxed">{entry.heroSubtitle}</p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <a
              href={hasPlugin ? "#download" : entry.steps.length ? "#steps" : "#how-it-works"}
              className="btn-primary-fintech px-5 py-3 rounded-xl text-sm"
            >
              <span>{hasPlugin ? `Get the ${entry.name} ${packageNoun}` : "Start with step 1"}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </a>
            <Link href="/register" className="btn-secondary-fintech px-5 py-3 rounded-xl text-sm">
              Create a free account
            </Link>
          </div>
        </header>

        <section aria-labelledby="glance-heading" className="space-y-6">
          <h2 id="glance-heading" className="sr-only">
            At a glance
          </h2>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="flex items-center gap-1.5 text-xs text-slate-400">
                <Clock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Time
              </dt>
              <dd className="mt-1 text-sm font-semibold text-white">{formatDuration(entry.timeMinutes) || "Varies"}</dd>
            </div>
            <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="flex items-center gap-1.5 text-xs text-slate-400">
                <Gauge className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Difficulty
              </dt>
              <dd className="mt-1 text-sm font-semibold text-white">{entry.difficulty}</dd>
            </div>
            <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="flex items-center gap-1.5 text-xs text-slate-400">
                <Layers className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Method
              </dt>
              <dd className="mt-1 text-sm font-semibold text-white">{INTEGRATION_METHOD_LABELS[entry.method]}</dd>
            </div>
            <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="flex items-center gap-1.5 text-xs text-slate-400">
                <RefreshCw className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Orders update automatically
              </dt>
              <dd className={`mt-1 text-sm font-semibold ${automatic ? "text-emerald-300" : "text-amber-200"}`}>
                {automatic ? "Yes" : "No, you match payments yourself"}
              </dd>
            </div>
          </dl>

          {entry.summary ? <RichText text={entry.summary} className="max-w-3xl" /> : null}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {entry.requirements.length > 0 && (
              <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
                <h3 className="text-sm font-bold text-white">What you need</h3>
                <ul className="space-y-2">
                  {entry.requirements.map((req) => (
                    <li key={req} className="flex gap-2 text-sm text-slate-300 leading-relaxed">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        <InlineText text={req} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {entry.bestFor.length > 0 && (
              <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
                <h3 className="text-sm font-bold text-white">Best for</h3>
                <ul className="space-y-2">
                  {entry.bestFor.map((item) => (
                    <li key={item} className="flex gap-2 text-sm text-slate-300 leading-relaxed">
                      <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                      <span className="min-w-0">
                        <InlineText text={item} />
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </section>

        {toc.length > 2 && (
          <nav aria-label="On this page">
            <ul className="flex flex-wrap gap-2">
              {toc.map((item) => (
                <li key={item.id}>
                  <a
                    href={`#${item.id}`}
                    className="inline-flex px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-900 border border-slate-800 text-slate-300 hover:text-white hover:border-emerald-500/40"
                  >
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {hasPlugin && (
          <section aria-labelledby="download" className="space-y-5">
            <SectionHeading id="download">
              Download the {entry.name} {packageNoun}
            </SectionHeading>
            <PluginDownloadCard platformName={entry.name} release={release}>
              {extraDownload}
            </PluginDownloadCard>
            {afterDownload}
          </section>
        )}

        <section aria-labelledby="how-it-works" className="space-y-5">
          <SectionHeading id="how-it-works">How the payment flows</SectionHeading>
          <PaymentFlowFigure name={entry.name} method={entry.method} category={entry.category} settingsText={settingsText} />
        </section>

        {entry.steps.length > 0 && (
          <section aria-labelledby="steps" className="space-y-5" data-tour="integration-steps">
            <SectionHeading
              id="steps"
              lead={`${entry.steps.length} steps. Each one ends with a check, so you know it worked before you move on.`}
            >
              Step by step
            </SectionHeading>
            <ol className="space-y-4">
              {entry.steps.map((step, i) => (
                <li key={step.title} className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800">
                  <div className="flex items-start gap-4">
                    <span
                      aria-hidden="true"
                      className="shrink-0 w-8 h-8 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 font-mono text-sm font-bold flex items-center justify-center"
                    >
                      {i + 1}
                    </span>
                    <div className="min-w-0 flex-1 space-y-3">
                      <h3 className="text-base sm:text-lg font-bold text-white leading-snug">
                        <span className="sr-only">Step {i + 1}: </span>
                        {step.title}
                      </h3>
                      <RichText text={step.body} />
                      <p className="flex gap-2.5 p-3 rounded-xl bg-emerald-950/30 border border-emerald-500/25 text-sm text-emerald-50 leading-relaxed">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                        <span className="min-w-0 [overflow-wrap:anywhere]">
                          <strong className="font-semibold text-emerald-300">Check: </strong>
                          <InlineText text={step.check} />
                        </span>
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        )}

        {codeSamples.length > 0 && (
          <section aria-labelledby="code" className="cv-auto space-y-5">
            <SectionHeading
              id="code"
              lead="Copy the samples into your project and replace the database functions with your own. Keys come from environment variables, never from code."
            >
              Code
            </SectionHeading>
            <div className="space-y-6">
              {codeSamples.map((sample, i) => {
                const labelId = `code-sample-${i + 1}`;
                return (
                  <figure key={sample.label} className="pv-code" id={`code-${i + 1}`}>
                    <figcaption className="pv-code-title flex flex-wrap items-center justify-between gap-2">
                      <span id={labelId} className="min-w-0 [overflow-wrap:anywhere]">
                        <span className="font-mono text-emerald-400">{i + 1}.</span> {sample.label}{" "}
                        <span className="text-slate-400">({LANGUAGE_LABELS[sample.language] ?? sample.language})</span>
                      </span>
                      <CopyCodeButton code={sample.code} label="Copy code" />
                    </figcaption>
                    <pre tabIndex={0} role="region" aria-labelledby={labelId} className="max-h-[36rem]">
                      <code>{sample.code}</code>
                    </pre>
                  </figure>
                );
              })}
            </div>
          </section>
        )}

        <section aria-labelledby="coins" className="cv-auto space-y-5">
          <SectionHeading id="coins" lead={entry.coinsNote ? <InlineText text={entry.coinsNote} /> : undefined}>
            Coins and networks
          </SectionHeading>
          <CoinNetworkGrid settingsText={settingsText} pausedRails={pausedRails} />
        </section>

        {entry.troubleshooting.length > 0 && (
          <section aria-labelledby="troubleshooting" className="cv-auto space-y-5">
            <SectionHeading id="troubleshooting">Troubleshooting</SectionHeading>
            <div tabIndex={0} role="region" aria-labelledby="troubleshooting" className="table-wrapper">
              <table className="responsive-stack">
                <thead>
                  <tr>
                    <th scope="col">What you see</th>
                    <th scope="col">Why it happens</th>
                    <th scope="col">What to do</th>
                  </tr>
                </thead>
                <tbody>
                  {entry.troubleshooting.map((row) => (
                    <tr key={row.symptom}>
                      <th scope="row" className="!whitespace-normal !align-top min-w-[11rem] text-sm">
                        <InlineText text={row.symptom} />
                      </th>
                      <td data-label="Why it happens" className="!align-top text-sm text-slate-300 min-w-[12rem]">
                        <InlineText text={row.cause} />
                      </td>
                      <td data-label="What to do" className="!align-top text-sm text-slate-200 min-w-[14rem]">
                        <InlineText text={row.fix} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {limitations.length > 0 && (
          <section aria-labelledby="limitations" className="cv-auto space-y-5">
            <SectionHeading id="limitations">Limitations</SectionHeading>
            <ul className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {limitations.map((item) => (
                <li key={item} className="flex gap-2.5 p-4 rounded-xl bg-carbon-900 border border-amber-500/20 text-sm text-slate-300 leading-relaxed">
                  <TriangleAlert className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" aria-hidden="true" />
                  <span className="min-w-0">
                    <InlineText text={item} />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {faqs.length > 0 && (
          <div id="faq" className="scroll-mt-24">
            <FaqAccordion title={`${entry.name} questions`} items={faqs} />
          </div>
        )}

        {entry.related.length > 0 && (
          <section aria-labelledby="related-heading" className="space-y-4">
            <h2 id="related-heading" className="text-xl font-bold text-white">
              Related pages
            </h2>
            <ul className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {entry.related.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="flex items-center justify-between gap-3 h-full p-4 rounded-xl bg-carbon-900 border border-slate-800 text-sm font-semibold text-slate-200 hover:text-white hover:border-emerald-500/40"
                  >
                    <span>{link.label}</span>
                    <ArrowRight className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section aria-labelledby="start-heading" className="pv-closing space-y-4">
          <h2 id="start-heading" className="text-2xl sm:text-3xl font-extrabold text-white">
            Start accepting crypto with {entry.name}
          </h2>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed max-w-2xl">
            {applySettingsText(
              "A Payvify account is free. You pay {{fee_percent}} per payment and nothing per month, and every payment goes straight to your own wallet.",
              settingsText
            )}
          </p>
          <p className="flex gap-2 text-xs text-slate-400 leading-relaxed max-w-2xl">
            <Info className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>
              payvify.io has no test network: to try it, make a real $1 payment in USDC on Base or Solana from your own
              wallet.
            </span>
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link href="/register" className="btn-primary-fintech px-5 py-3 rounded-xl text-sm">
              <span>Create a free account</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link href={INTEGRATIONS_HUB_PATH} className="btn-secondary-fintech px-5 py-3 rounded-xl text-sm">
              All integrations
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
