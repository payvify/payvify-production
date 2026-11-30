import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  ShieldCheck,
  ArrowRight,
  Zap,
  Layers,
  CheckCircle2,
  Code2,
  QrCode,
  ShoppingBag,
} from "lucide-react";
import {
  ACCEPT_TOKENS_DATA,
  ACCEPT_TOKEN_LIST,
  type AcceptTokenEntry,
  type SupportedAssetNetworkRow,
} from "@/lib/commercial/accept-data";
import { coinPausedText, finalityForLiveCount, getLiveRails } from "@/lib/commercial/live-rails";
import { NETWORKS_COMMERCIAL_DATA, type NetworkPageEntry } from "@/lib/commercial/networks-data";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText, applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { PausedBadge, PausedNotice } from "@/components/commercial/PausedNotice";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";
import { RevealOnScroll } from "@/components/RevealOnScroll";
import { SettlementLaneFigure } from "@/components/home/MoneyFlowSchematic";

/**
 * Coins that settle one way on every network they use. USDT and EURC are
 * split on some networks and paid in full on others, so they get no diagram.
 * {{fee_percent}}, {{net_percent}} and {{fee_limit}} are the fee and the fee
 * balance limit set in the super admin (replaced when the page renders, see
 * settings-text.ts).
 */
const COIN_LANES: Partial<Record<AcceptTokenEntry["slug"], { kind: "split" | "direct"; text: string }>> = {
  usdc: { kind: "split", text: "USDC is split on-chain on every network: one transaction sends {{net_percent}} to your address and {{fee_percent}} to Payvify, through PayvifyRouter on the EVM networks and as two transfers in one Solana transaction." },
  sol: { kind: "split", text: "SOL payments are split in a single Solana transaction: {{net_percent}} to your address and {{fee_percent}} to Payvify, both or neither." },
  btc: { kind: "direct", text: "An ordinary Bitcoin wallet can't split one payment between two recipients, so the whole amount goes to your address and Payvify adds its {{fee_percent}} to your fee balance. At {{fee_limit}}, Bitcoin payments pause until you pay the balance in USDC or USDT." },
  eth: { kind: "direct", text: "PayvifyRouter moves tokens, not native coins, so an ETH payment on Base or Arbitrum One goes to your address in full and Payvify adds its {{fee_percent}} to your fee balance. At {{fee_limit}}, ETH payments pause until you pay the balance in USDC or USDT." },
  pol: { kind: "direct", text: "PayvifyRouter moves tokens, not native coins, so a POL payment goes to your Polygon address in full and Payvify adds its {{fee_percent}} to your fee balance. At {{fee_limit}}, POL payments pause until you pay the balance in USDC or USDT." },
  bnb: { kind: "direct", text: "PayvifyRouter moves tokens, not native coins, so a BNB payment goes to your BNB Smart Chain address in full and Payvify adds its {{fee_percent}} to your fee balance. At {{fee_limit}}, BNB payments pause until you pay the balance in USDC or USDT." },
  ltc: { kind: "direct", text: "The whole Litecoin payment goes to your address and Payvify adds its {{fee_percent}} to your fee balance. At {{fee_limit}}, Litecoin payments pause until you pay the balance in USDC or USDT." },
  doge: { kind: "direct", text: "The whole Dogecoin payment goes to your address and Payvify adds its {{fee_percent}} to your fee balance. At {{fee_limit}}, Dogecoin payments pause until you pay the balance in USDC or USDT." },
  trx: { kind: "direct", text: "The whole TRX payment goes to your TRON address and Payvify adds its {{fee_percent}} to your fee balance. At {{fee_limit}}, TRON payments pause until you pay the balance in USDC or USDT." },
};

/** "an ETH payment", "a USDC payment": symbols read letter by letter that start with a vowel sound. */
function articleFor(symbol: string): "a" | "an" {
  return symbol === "ETH" || symbol === "LTC" ? "an" : "a";
}

/** "USDC (USD Coin)", or just "BNB" when the name is the symbol. */
function coinLabel(entry: Pick<AcceptTokenEntry, "symbol" | "name">): string {
  return entry.name === entry.symbol ? entry.symbol : `${entry.symbol} (${entry.name})`;
}

/** The network key behind a row of the networks table ("bnb-chain" is bsc). */
function rowNetworkKey(row: Pick<SupportedAssetNetworkRow, "chainSlug">): NetworkPageEntry["internalChainKey"] | null {
  return row.chainSlug ? NETWORKS_COMMERCIAL_DATA[row.chainSlug as NetworkPageEntry["slug"]]?.internalChainKey ?? null : null;
}

export const dynamicParams = false;

/**
 * Rendered on each request: the page quotes the super admin settings (the
 * fee, the fee balance limit, confirmations, the networks and coins switched
 * on), read from the database, which a build never touches.
 */
export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return ACCEPT_TOKEN_LIST.map((item) => ({ token: item.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  const entry = ACCEPT_TOKENS_DATA[token as AcceptTokenEntry["slug"]];
  if (!entry) {
    return buildPageMetadata({
      title: "Asset Not Found | Payvify",
      description: "Requested crypto payment asset page was not found.",
      path: `/accept/${token}`,
    });
  }

  const settingsText = await getSettingsTextValues();
  return buildPageMetadata({
    title: applySettingsText(entry.metaTitle, settingsText),
    description: applySettingsText(entry.metaDescription, settingsText),
    path: `/accept/${entry.slug}`,
    keywords: [
      `accept ${entry.symbol} payments`,
      `${entry.symbol} payment gateway`,
      `non-custodial ${entry.symbol} processor`,
      `accept ${entry.name} no KYC`,
      `WooCommerce ${entry.symbol} plugin`,
    ],
  });
}

/**
 * The text quotes super admin settings as tokens ({{fee_percent}},
 * {{fee_limit}}, {{confirmations:polygon,noun}}, ...), replaced here with the
 * current values, in the page and in its structured data. A coin the admin
 * switched off, on one network or on all of them, is shown as paused.
 */
export default async function AcceptTokenPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const rawEntry = ACCEPT_TOKENS_DATA[token as AcceptTokenEntry["slug"]];
  if (!rawEntry) {
    notFound();
  }
  const [settingsText, rails] = await Promise.all([getSettingsTextValues(), getLiveRails()]);
  const entry = applySettingsTextDeep(rawEntry, settingsText);
  const rawLane = COIN_LANES[entry.slug];
  const lane = rawLane ? { kind: rawLane.kind, text: applySettingsText(rawLane.text, settingsText) } : undefined;

  /** Whether customers can pay in this coin on a row's network now (rows without a network page count as on). */
  const rowOn = (row: Pick<SupportedAssetNetworkRow, "chainSlug">) => {
    const key = rowNetworkKey(row);
    return key === null || rails.pairOn(key, entry.symbol);
  };
  const coinPaused = !entry.supportedNetworks.some(rowOn);
  const pausedText = coinPausedText(
    entry.symbol,
    entry.supportedNetworks.map((row) => ({ name: row.network, key: rowNetworkKey(row) })),
    rails
  );

  const vol = entry.sampleMonthlyVolumeUsd;
  const txCount = Math.round(vol / 100);
  const cardCost = Math.round(vol * 0.029 + txCount * 0.3);
  const payvifyCost = Math.round((vol * settingsText.feePercent) / 100);
  const annualSaved = Math.max(0, (cardCost - payvifyCost) * 12);

  return (
    <>
      <JsonLd
        includeSoftwareApp
        feePercent={settingsText.feePercent}
        settingsText={settingsText}
        service={{
          name: `Accept ${coinLabel(entry)} Non-Custodial Payment Gateway`,
          description: entry.metaDescription,
          serviceType: `Non-Custodial ${entry.symbol} Payment Processing`,
          path: `/accept/${entry.slug}`,
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          {
            name: `Accept ${entry.symbol}`,
            path: `/accept/${entry.slug}`,
          },
        ]}
        faqs={entry.faqs}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-14">
        {/* Hero */}
        <header className="space-y-5 max-w-3xl">
          <div className="eyebrow-pill">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{entry.badge}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            {entry.heroTitle}
          </h1>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {entry.heroSubtitle}
          </p>

          {pausedText && <PausedNotice text={pausedText} tourId="coin-paused-notice" />}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/register"
              className="btn-primary-fintech px-5 py-3 rounded-xl text-sm"
            >
              <span>{coinPaused ? "Create Merchant Account" : `Start Accepting ${entry.symbol}`}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/no-kyc-compliance"
              className="btn-secondary-fintech px-5 py-3 rounded-xl text-sm"
            >
              <span>No-KYC &amp; AML Architecture</span>
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3">
            <div className="p-4 rounded-2xl surface-card">
              <div className="text-xs text-slate-400">Settlement Speed</div>
              <div className="text-lg font-extrabold font-mono tabular-metric text-emerald-400 mt-0.5">
                {entry.settlementSpeed}
              </div>
            </div>
            <div className="p-4 rounded-2xl surface-card">
              <div className="text-xs text-slate-400">Typical Network Gas</div>
              <div className="text-lg font-extrabold font-mono tabular-metric text-cyan-300 mt-0.5">
                {entry.typicalGasRange}
              </div>
            </div>
            <div className="p-4 rounded-2xl surface-card">
              <div className="text-xs text-slate-400">Protocol Routing Fee</div>
              <div className="text-lg font-extrabold font-mono tabular-metric text-white mt-0.5">
                {applySettingsText("{{fee_percent,dp2}} ($0/mo)", settingsText)}
              </div>
            </div>
          </div>
        </header>

        {/* Peg / Volatility & Why Merchants Choose */}
        <RevealOnScroll as="section" className="space-y-6">
          <div className="p-6 rounded-2xl bg-carbon-900/80 border border-slate-800 space-y-2">
            <div className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-emerald-400">
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Asset &amp; Treasury Mechanics</span>
            </div>
            <h2 className="text-xl font-bold text-white">
              Why Global Merchants Choose {coinLabel(entry)}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {entry.pegAndVolatilityProfile}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {entry.whyMerchantsChoose.map((item) => (
              <div
                key={item.title}
                className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2.5 payvify-spotlight-card"
              >
                <CheckCircle2
                  className="w-5 h-5 text-emerald-400"
                  aria-hidden="true"
                />
                <h3 className="text-base font-bold text-white">{item.title}</h3>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {item.description}
                </p>
              </div>
            ))}
          </div>
        </RevealOnScroll>

        {/* Where the money goes */}
        {lane && (
          <RevealOnScroll as="section" className="space-y-6">
            <div className="max-w-3xl space-y-3">
              <h2 className="text-2xl font-bold text-white">
                Where {articleFor(entry.symbol)} {entry.symbol} payment goes
              </h2>
              <p className="text-sm sm:text-base text-slate-300 leading-relaxed">{lane.text}</p>
            </div>
            <div className={`pv-lane ${lane.kind === "direct" ? "pv-lane-direct" : "pv-lane-split"}`}>
              <SettlementLaneFigure
                kind={lane.kind}
                coin={entry.symbol}
                feePercent={settingsText.feePercent}
                feeLimitUsd={settingsText.feeLimitUsd}
              />
            </div>
          </RevealOnScroll>
        )}

        {/* Supported Networks Matrix */}
        <RevealOnScroll as="section" className="space-y-4">
          <div>
            <h2
              id="asset-networks-heading"
              className="text-2xl font-bold text-white"
            >
              Supported Blockchain Networks for {entry.symbol} Settlement
            </h2>
            <p className="text-xs sm:text-sm text-slate-400 mt-1">
              Every payment is checked on-chain, on the network listed here, before the invoice is marked paid.
            </p>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="asset-networks-heading"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Network</th>
                  <th>Chain / Network ID</th>
                  <th>Decimals</th>
                  <th>Finality</th>
                  <th>Avg Gas</th>
                  <th>Verified Contract / Standard</th>
                </tr>
              </thead>
              <tbody>
                {entry.supportedNetworks.map((net) => {
                  const key = rowNetworkKey(net);
                  return (
                    <tr key={net.network}>
                      <th scope="row">
                        {net.chainSlug ? (
                          <Link
                            href={`/networks/${net.chainSlug}`}
                            className="text-emerald-400 hover:underline"
                          >
                            {net.network}
                          </Link>
                        ) : (
                          net.network
                        )}
                        {!rowOn(net) && <PausedBadge />}
                      </th>
                      <td data-label="Chain ID" className="font-mono text-xs">
                        {net.chainId}
                      </td>
                      <td data-label="Decimals" className="font-mono text-xs">
                        {net.decimals}
                      </td>
                      <td data-label="Finality" className="font-mono text-xs">
                        {key ? finalityForLiveCount(net.finality, key, settingsText) : net.finality}
                      </td>
                      <td
                        data-label="Avg Gas"
                        className="font-mono text-xs text-emerald-300"
                      >
                        {net.avgGas}
                      </td>
                      <td data-label="Contract" className="font-mono text-xs">
                        {net.contractNote}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </RevealOnScroll>

        {/* 3-Step Integration Flow + Compact Fee Savings Preview */}
        <RevealOnScroll as="section" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
            <div className="flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-emerald-400">
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>Three Ways to Integrate</span>
            </div>
            <h2 className="text-xl font-bold text-white">
              Accept {entry.symbol} via Payment Links, Store Plugins, or REST API
            </h2>
            <div className="space-y-4">
              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <QrCode
                    className="w-4 h-4 text-emerald-400"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    1. No-Code Payment Links &amp; /@username Page
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                    Generate fixed or client-entered links with PDF invoice QR codes in 10 seconds inside{" "}
                    <Link
                      href="/solutions/freelancers"
                      className="text-emerald-400 underline"
                    >
                      Freelancer Mode
                    </Link>
                    .
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center shrink-0">
                  <ShoppingBag
                    className="w-4 h-4 text-sky-400"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    2. Store Plugins for WooCommerce and More
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                    Install the free plugin for your shop software from{" "}
                    <Link
                      href="/integrations"
                      className="text-emerald-400 underline"
                    >
                      Integrations
                    </Link>
                    , such as the{" "}
                    <Link
                      href="/docs/woocommerce"
                      className="text-emerald-400 underline"
                    >
                      WooCommerce plugin
                    </Link>
                    . Orders are marked paid automatically once {entry.symbol} payments confirm.
                  </p>
                </div>
              </div>

              <div className="flex items-start gap-3.5">
                <div className="w-9 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center shrink-0">
                  <Code2
                    className="w-4 h-4 text-emerald-400"
                    aria-hidden="true"
                  />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white">
                    3. Developer REST API v1 &amp; Signed Webhooks
                  </h3>
                  <p className="text-xs text-slate-300 mt-0.5 leading-relaxed">
                    Create programmatic invoices with{" "}
                    <code className="font-mono">POST /api/v1/invoices</code> and{" "}
                    <Link href="/docs" className="text-emerald-400 underline">
                      constant-time HMAC-SHA256 callbacks
                    </Link>
                    .
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Compact Fee Savings Card */}
          <div className="p-6 rounded-2xl bg-emerald-950/25 border border-emerald-500/40 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="text-xs font-mono uppercase tracking-wider text-emerald-300">
                Fee Savings Snapshot
              </div>
              <h3 className="text-lg font-bold text-white">
                At ${vol.toLocaleString("en-US")}/mo Volume
              </h3>
              <div className="space-y-2 text-xs pt-1">
                <div className="flex justify-between py-2 border-b border-slate-800/80 text-slate-300">
                  <span>Card Rails (2.9% + $0.30):</span>
                  <span className="font-mono text-rose-300">
                    ${cardCost.toLocaleString("en-US")}/mo
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-800/80 text-white font-semibold">
                  <span>{applySettingsText(`Payvify ${entry.symbol} ({{fee_percent}}):`, settingsText)}</span>
                  <span className="font-mono text-emerald-400">
                    ${payvifyCost.toLocaleString("en-US")}/mo
                  </span>
                </div>
              </div>
              <div className="pt-2">
                <div className="text-xs text-slate-400">
                  Estimated Annual Net Savings
                </div>
                <div className="text-3xl font-extrabold font-mono text-emerald-400 mt-0.5">
                  +${annualSaved.toLocaleString("en-US")}/yr
                </div>
              </div>
            </div>

            <Link
              href="/#calculator"
              className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
            >
              <span>Open Full Fee Calculator</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </RevealOnScroll>

        {/* Cross-Browse Other Assets */}
        <section className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400 font-medium mr-1">
            Explore Supported Assets:
          </span>
          {ACCEPT_TOKEN_LIST.map((other) => (
            <Link
              key={other.slug}
              href={`/accept/${other.slug}`}
              aria-current={other.slug === entry.slug ? "page" : undefined}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors ${
                other.slug === entry.slug
                  ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                  : "bg-carbon-900 border-slate-800 text-slate-300 hover:text-white"
              }`}
            >
              {rails.coinOn(other.symbol) ? `Accept ${other.symbol}` : `Accept ${other.symbol} (paused)`}
            </Link>
          ))}
        </section>

        <FaqAccordion
          title={`Accepting ${entry.symbol} Payments — Technical FAQs`}
          items={entry.faqs}
        />
      </div>
    </>
  );
}
