import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  Cpu,
  Server,
  ArrowRight,
  ExternalLink,
  CheckCircle2,
  Activity,
} from "lucide-react";
import {
  NETWORKS_COMMERCIAL_DATA,
  NETWORKS_COMMERCIAL_LIST,
  type NetworkPageEntry,
} from "@/lib/commercial/networks-data";
import {
  coinOfLabel,
  finalityForLiveCount,
  getLiveRails,
  networkCoins,
  networkPausedText,
} from "@/lib/commercial/live-rails";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText, applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { PausedNotice } from "@/components/commercial/PausedNotice";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";
import { RevealOnScroll } from "@/components/RevealOnScroll";
import { SettlementLaneFigure } from "@/components/home/MoneyFlowSchematic";

/** Networks where the whole payment goes to the merchant and the fee goes on the balance. */
const DIRECT_RAILS: Partial<Record<NetworkPageEntry["internalChainKey"], { coin: string; wallet: string }>> = {
  bitcoin: { coin: "BTC", wallet: "Bitcoin" },
  litecoin: { coin: "LTC", wallet: "Litecoin" },
  dogecoin: { coin: "DOGE", wallet: "Dogecoin" },
  tron: { coin: "USDT", wallet: "TRON" },
};

const NATIVE_COIN: Partial<Record<NetworkPageEntry["internalChainKey"], string>> = {
  base: "ETH",
  arbitrum: "ETH",
  polygon: "POL",
  bsc: "BNB",
};

/** How a payment settles on this network. {{fee_limit}} is replaced when the page renders. */
function settlementText(entry: NetworkPageEntry): string {
  const direct = DIRECT_RAILS[entry.internalChainKey];
  if (direct) {
    return `An ordinary ${direct.wallet} wallet can't split one payment between two recipients, so the whole amount goes to your address. Payvify checks the payment on-chain and adds its {{fee_percent}} to your fee balance. When the balance reaches {{fee_limit}}, ${entry.name} payments pause until you pay it in USDC or USDT from your dashboard, and they turn back on as soon as that payment confirms.`;
  }
  if (entry.internalChainKey === "solana") {
    return "On Solana the checkout builds one transaction that carries two transfers: {{net_percent}} of the payment to your address and {{fee_percent}} to Payvify, for USDC, USDT, EURC and SOL alike. Either both transfers happen or neither does, so nothing ever waits in between.";
  }
  const native = NATIVE_COIN[entry.internalChainKey];
  return `On ${entry.name}, USDC and USDT pass through PayvifyRouter, a contract that sends {{net_percent}} of each payment to your address and {{fee_percent}} to Payvify in the same transaction, and that caps its own fee at 5%.${native ? ` ${native} sent as a native coin goes to you in full, with the fee added to your fee balance.` : ""}`;
}

export const dynamicParams = false;

/**
 * Rendered on each request: the page quotes the super admin settings (the
 * fee, the fee balance limit, confirmations, the networks and coins switched
 * on), read from the database, which a build never touches.
 */
export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return NETWORKS_COMMERCIAL_LIST.map((n) => ({ chain: n.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ chain: string }>;
}): Promise<Metadata> {
  const { chain } = await params;
  const entry = NETWORKS_COMMERCIAL_DATA[chain as NetworkPageEntry["slug"]];
  if (!entry) {
    return buildPageMetadata({
      title: "Network Not Found | Payvify",
      description: "Requested blockchain payment processor page was not found.",
      path: `/networks/${chain}`,
    });
  }

  const settingsText = await getSettingsTextValues();
  return buildPageMetadata({
    title: applySettingsText(entry.metaTitle, settingsText),
    description: applySettingsText(entry.metaDescription, settingsText),
    path: `/networks/${entry.slug}`,
    keywords: [
      `${entry.name} crypto payment gateway`,
      `accept USDC on ${entry.name}`,
      `${entry.name} merchant processor`,
      `non-custodial ${entry.name} checkout`,
    ],
  });
}

/**
 * The text quotes super admin settings as tokens ({{fee_percent}},
 * {{fee_limit}}, {{blocks:bitcoin}}, ...), replaced here with the current
 * values, in the page and in its structured data. A network or coin the
 * admin switched off is shown as paused, and the finality card shows the
 * confirmations the platform requires now.
 */
export default async function NetworkProcessorPage({
  params,
}: {
  params: Promise<{ chain: string }>;
}) {
  const { chain } = await params;
  const rawEntry = NETWORKS_COMMERCIAL_DATA[chain as NetworkPageEntry["slug"]];
  if (!rawEntry) {
    notFound();
  }
  const [settingsText, rails] = await Promise.all([getSettingsTextValues(), getLiveRails()]);
  const entry = applySettingsTextDeep(rawEntry, settingsText);
  const key = entry.internalChainKey;
  const coins = networkCoins(key);
  const networkPaused = !rails.networkOn(key);
  const pausedText = networkPausedText(entry.name, key, rails);

  return (
    <>
      <JsonLd
        includeSoftwareApp
        feePercent={settingsText.feePercent}
        settingsText={settingsText}
        service={{
          name: `${entry.name} Non-Custodial Crypto Payment Gateway`,
          description: entry.metaDescription,
          serviceType: `${entry.name} Blockchain Payment Routing`,
          path: `/networks/${entry.slug}`,
        }}
        webPage={{
          type: "WebPage",
          name: entry.heroTitle,
          description: entry.metaDescription,
          path: `/networks/${entry.slug}`,
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: entry.name, path: `/networks/${entry.slug}` },
        ]}
        faqs={entry.faqs}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-14">
        <header className="space-y-5 max-w-3xl">
          <div className="eyebrow-pill">
            <Cpu className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{entry.badge}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            {entry.heroTitle}
          </h1>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {entry.heroSubtitle}
          </p>

          {pausedText && <PausedNotice text={pausedText} tourId="network-paused-notice" />}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/register"
              className="btn-primary-fintech px-5 py-3 rounded-xl text-sm"
            >
              <span>{networkPaused ? "Create Merchant Account" : `Enable ${entry.name} Checkout`}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/status"
              className="btn-secondary-fintech px-5 py-3 rounded-xl text-sm"
            >
              <Activity className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>View Live {entry.name} RPC Status</span>
            </Link>
          </div>
        </header>

        {/* Technical Specifications Card */}
        <section className="p-7 rounded-3xl surface-card space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold text-white">
              {entry.name} Settlement Specifications
            </h2>
            <a
              href={entry.specs.explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400 hover:underline"
            >
              <span>{entry.specs.explorerUrl.replace("https://", "")}</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08]">
              <div className="text-xs text-slate-400">
                {entry.specs.chainIdLabel || "EVM Chain ID"}
              </div>
              <div className="text-xl font-extrabold font-mono tabular-metric text-white mt-1">
                {entry.specs.chainId}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08]">
              <div className="text-xs text-slate-400">Avg Block / Slot Time</div>
              <div className="text-xl font-extrabold font-mono tabular-metric text-emerald-400 mt-1">
                {entry.specs.avgBlockTime}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08]">
              <div className="text-xs text-slate-400">Avg Buyer Gas / Fee</div>
              <div className="text-xl font-extrabold font-mono tabular-metric text-cyan-300 mt-1">
                {entry.specs.avgGasFee}
              </div>
            </div>
            <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08]">
              <div className="text-xs text-slate-400">Finality Threshold</div>
              <div className="text-xl font-extrabold font-mono tabular-metric text-white mt-1">
                {entry.specs.finalityLabel
                  ? finalityForLiveCount(entry.specs.finalityLabel, key, settingsText)
                  : applySettingsText(`{{blocks:${key}}}`, settingsText)}
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="text-slate-400">
              Architecture:{" "}
              <strong className="text-slate-200">
                {entry.specs.architectureType}
              </strong>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {entry.specs.supportedTokens.map((tok) => {
                const coin = coinOfLabel(tok, coins);
                const paused = coin ? !rails.pairOn(key, coin) : networkPaused;
                return (
                  <span
                    key={tok}
                    className={`px-2.5 py-1 rounded-md bg-carbon-950 border border-slate-800 font-mono ${
                      paused ? "text-slate-400" : "text-emerald-300"
                    }`}
                  >
                    {paused ? `${tok} (paused)` : tok}
                  </span>
                );
              })}
            </div>
          </div>
        </section>

        {/* Where the money goes on this network */}
        <RevealOnScroll as="section" className="space-y-6">
          <div className="max-w-3xl space-y-3">
            <h2 className="text-2xl font-bold text-white">Where the money goes on {entry.name}</h2>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              {applySettingsText(settlementText(entry), settingsText)}
            </p>
          </div>
          <div className={`pv-lane ${DIRECT_RAILS[entry.internalChainKey] ? "pv-lane-direct" : "pv-lane-split"}`}>
            <SettlementLaneFigure
              kind={DIRECT_RAILS[entry.internalChainKey] ? "direct" : "split"}
              coin={DIRECT_RAILS[entry.internalChainKey]?.coin ?? "USDC"}
              feePercent={settingsText.feePercent}
              feeLimitUsd={settingsText.feeLimitUsd}
            />
          </div>
        </RevealOnScroll>

        {/* Multi-RPC Failover Reliability Summary */}
        <RevealOnScroll
          as="section"
          className="p-6 rounded-2xl bg-carbon-900/85 border border-emerald-500/35 flex flex-col sm:flex-row sm:items-center justify-between gap-5"
        >
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-emerald-400">
              <Server className="w-4 h-4" aria-hidden="true" />
              <span>Multi-RPC Circuit-Breaker Uptime</span>
            </div>
            <h2 className="text-lg font-bold text-white">
              Zero Single-Provider RPC Bottlenecks on {entry.name}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {entry.rpcReliabilityNote}
            </p>
          </div>
          <div className="flex flex-col sm:items-end gap-2 shrink-0">
            <Link
              href="/status"
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors text-center"
            >
              Inspect Live Telemetry
            </Link>
            <Link
              href="/security"
              className="text-xs font-semibold text-emerald-400 hover:underline"
            >
              Test Failover Simulator &rarr;
            </Link>
          </div>
        </RevealOnScroll>

        {/* Ideal Merchant Use Cases */}
        <RevealOnScroll as="section" className="space-y-6">
          <h2 className="text-2xl font-bold text-white">
            Ideal Merchant Workloads on {entry.name}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {entry.idealUseCases.map((uc) => (
              <div
                key={uc.title}
                className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2.5 payvify-spotlight-card"
              >
                <CheckCircle2
                  className="w-5 h-5 text-emerald-400"
                  aria-hidden="true"
                />
                <h3 className="text-base font-bold text-white">{uc.title}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {uc.description}
                </p>
              </div>
            ))}
          </div>
        </RevealOnScroll>

        {/* Cross-Browse Supported Networks */}
        <section className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400 font-medium mr-1">
            Supported Settlement Networks:
          </span>
          {NETWORKS_COMMERCIAL_LIST.map((other) => (
            <Link
              key={other.slug}
              href={`/networks/${other.slug}`}
              aria-current={other.slug === entry.slug ? "page" : undefined}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors ${
                other.slug === entry.slug
                  ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                  : "bg-carbon-900 border-slate-800 text-slate-300 hover:text-white"
              }`}
            >
              {rails.networkOn(other.internalChainKey) ? other.name : `${other.name} (paused)`}
            </Link>
          ))}
        </section>

        <FaqAccordion
          title={`${entry.name} Payment Processing FAQs`}
          items={entry.faqs}
        />
      </div>
    </>
  );
}
