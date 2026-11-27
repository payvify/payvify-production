import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import {
  ShieldCheck,
  ArrowRight,
  ArrowUpRight,
  Cpu,
  QrCode,
  Webhook,
  Lock,
  Layers,
  CheckCircle2,
  BookOpen,
  Code2,
  ExternalLink,
  Activity,
  UserCheck,
  Ban,
} from "lucide-react";
import { LOCALE_COOKIE_NAME, resolveLocale, getDictionary } from "@/i18n";
import {
  getPlatformSettings,
  getEffectiveFeePercent,
  query,
  type BlogPostRow,
} from "@/lib/db";
import {
  buildLiveContentWhereClause,
  filterLiveBlogPosts,
} from "@/lib/content-visibility";
import type { Metadata } from "next";
import { SUPPORTED_NETWORKS } from "@/lib/chains";
import { buildPageMetadata } from "@/lib/schema";
import { FeeCalculator } from "@/components/FeeCalculator";
import { FaqAccordion } from "@/components/FaqAccordion";
import { JsonLd } from "@/components/JsonLd";
import { AtomicSplitDiagram } from "@/components/AtomicSplitDiagram";
import { ProcessorComparisonMatrix } from "@/components/ProcessorComparisonMatrix";
import { RevealOnScroll } from "@/components/RevealOnScroll";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "Payvify.io — Non-Custodial Multi-Chain Crypto Payment Processor (EVM, Solana & Bitcoin)",
    description:
      "Accept USDC, USDT, SOL, and BTC globally with 100% non-custodial settlement across Base, Solana, Bitcoin, Polygon, Arbitrum One, and BNB Smart Chain. Flat 0.5% atomic routing, Multi-RPC failover, HMAC-SHA256 webhooks, and WooCommerce integration.",
    path: "/",
    keywords: [
      "non-custodial crypto payment gateway",
      "Solana USDC payment processor",
      "non-custodial Bitcoin payment gateway",
      "Base stablecoin checkout",
      "smart contract payment router",
      "WooCommerce crypto plugin no KYC",
      "Payvify",
    ],
  });
}

const HOME_FAQS = [
  {
    question: "How does Payvify process payments without ever holding merchant funds?",
    answer:
      "Payvify routes payments directly from the buyer's wallet to your self-custodied payout addresses: (1) on EVM Layer-2s, PayvifyRouter.sol splits 99.5% to your 0x wallet and 0.5% to the protocol inside one atomic transaction; (2) on Solana, Phantom and Solflare sign a single atomic multi-instruction transfer (~0.4s finality); and (3) on Bitcoin, buyers pay native BTC directly to your SegWit (bc1q) or Taproot (bc1p) wallet via BIP-21 UTXO verification.",
  },
  {
    question: "Can Payvify increase its platform fee above 5% in the future?",
    answer:
      "No. PayvifyRouter.sol enforces an immutable constant MAX_FEE_BPS = 500 (5.00% maximum cap) compiled directly into the EVM contract bytecode. Any transaction attempting to set a higher fee reverts unconditionally on-chain.",
  },
  {
    question: "Which blockchains and digital assets are supported out of the box?",
    answer:
      "Payvify supports Base Mainnet, Solana Mainnet, Bitcoin Mainnet, Polygon Mainnet, Arbitrum One, and BNB Smart Chain (BSC) across canonical USDC, USDT, native SOL, native BTC, EURC, and ETH—plus Base Sepolia Testnet enabled by default for local sandbox testing.",
  },
  {
    question: "Do customers or merchants need to pass KYC or open custodial accounts?",
    answer:
      "Because Payvify is strictly non-custodial orchestration software that never takes possession of user funds, merchants register in under 60 seconds using their payout wallet and Personal Access Key while automated real-time AML screening checks EVM, Solana Base58, and Bitcoin addresses against public sanctions and exploit registries.",
  },
];

export default async function HomePage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = getDictionary(locale);

  const settings = await getPlatformSettings();
  const activeFee = getEffectiveFeePercent(settings);

  const { clause: liveBlogClause, nowIso: liveNowIso } =
    buildLiveContentWhereClause(undefined, 1);
  const rawLatestPosts = await query<
    Pick<
      BlogPostRow,
      | "title"
      | "slug"
      | "meta_description"
      | "category"
      | "reading_time"
      | "author_name"
      | "published_at"
      | "is_published"
      | "publish_status"
      | "scheduled_for"
    >
  >(
    `SELECT title, slug, meta_description, category, reading_time, author_name, published_at, is_published, publish_status, scheduled_for
     FROM blog_posts
     WHERE is_published = 1 AND ${liveBlogClause}
     ORDER BY published_at DESC`,
    [liveNowIso]
  );
   const allLivePosts = filterLiveBlogPosts(rawLatestPosts);
   const latestPosts = allLivePosts.slice(0, 3);
   const liveArticleCount = allLivePosts.length;

  const networks = Object.values(SUPPORTED_NETWORKS);

  return (
    <>
      <JsonLd
        includeSoftwareApp
        feePercent={activeFee}
        breadcrumbs={[{ name: "Home", path: "/" }]}
        faqs={HOME_FAQS}
        howTo={{
          name: "How to Accept Non-Custodial USDC & USDT Payments with Payvify",
          description:
            "Start accepting multi-chain stablecoin payments in under 5 minutes via REST API, payment links, or WooCommerce.",
          totalTimeIso: "PT5M",
          steps: [
            {
              name: "Register & Back Up Your Personal Access Key",
              text: "Create a merchant account with your 0x payout wallet and save your 256-bit Personal Access Key.",
            },
            {
              name: "Configure Store Wallets & Webhook Secret",
              text: "Copy your Merchant Store API Key (pvf_live_...) and HMAC-SHA256 Webhook Secret (whsec_...) from /dashboard.",
            },
            {
              name: "Create Invoices via API, Dashboard, or WooCommerce",
              text: "Call POST /api/v1/invoices or install payvify-woocommerce.php to generate hosted checkout links.",
            },
            {
              name: "Receive Instant Direct Wallet Settlement",
              text: "Funds arrive directly in your wallet within 1-3 seconds as Payvify verifies blocks and dispatches signed webhooks.",
            },
          ],
        }}
      />

      <div className="relative overflow-hidden">
        {/* Decorative Masked Precision Grid & Ambient Spotlight (strictly aria-hidden) */}
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[44rem] hero-grid-backdrop"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 -top-24 -translate-x-1/2 w-[56rem] h-[24rem] rounded-full bg-gradient-to-r from-emerald-500/15 via-cyan-500/10 to-emerald-500/10 blur-3xl"
        />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-20 space-y-24">
          {/* HERO SECTION */}
          <section className="text-center max-w-4xl mx-auto space-y-8">
            <div className="eyebrow-pill">
              <ShieldCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              <span>{dict.hero.badge}</span>
            </div>

            <h1 className="text-4xl sm:text-5xl lg:text-[3.65rem] font-extrabold tracking-tight text-slate-50 leading-[1.08]">
              {dict.hero.title}
            </h1>

            <p className="text-base sm:text-lg text-slate-300 max-w-3xl mx-auto leading-relaxed">
              {dict.hero.subtitle}
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3.5 pt-2">
              <Link
                href="/register"
                className="btn-primary-fintech px-6 py-3.5 rounded-xl text-sm"
              >
                <span>{dict.hero.ctaPrimary}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <Link
                href="/docs"
                className="btn-secondary-fintech px-6 py-3.5 rounded-xl text-sm"
              >
                <Code2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>{dict.hero.ctaSecondary}</span>
              </Link>
              <Link
                href="/no-kyc-compliance"
                className="inline-flex items-center gap-2 px-5 py-3.5 rounded-xl text-sm font-semibold bg-carbon-900/80 text-emerald-300 border border-emerald-500/30 hover:border-emerald-400/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] transition-colors"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                <span>No-KYC &amp; AML Architecture</span>
              </Link>
            </div>

            {/* Supported Chains & Assets Monochrome-to-Hover Strip */}
            <div className="pt-2 flex flex-wrap items-center justify-center gap-2 text-xs">
              {[
                { label: "Base", href: "/networks/base" },
                { label: "Solana", href: "/networks/solana" },
                { label: "Bitcoin", href: "/networks/bitcoin" },
                { label: "Polygon", href: "/networks/polygon" },
                { label: "Arbitrum One", href: "/networks/arbitrum" },
                { label: "BNB Chain", href: "/networks/bnb-chain" },
              ].map((chain) => (
                <Link
                  key={chain.href}
                  href={chain.href}
                  className="px-3 py-1 rounded-full font-mono text-slate-400 bg-carbon-900/75 border border-white/[0.08] hover:text-emerald-300 hover:border-emerald-500/40 transition-colors"
                >
                  {chain.label}
                </Link>
              ))}
              <span className="text-slate-600 px-1" aria-hidden="true">
                /
              </span>
              {[
                { label: "USDC", href: "/accept/usdc" },
                { label: "USDT", href: "/accept/usdt" },
                { label: "SOL", href: "/accept/sol" },
                { label: "BTC", href: "/accept/btc" },
                { label: "EURC", href: "/accept/eurc" },
                { label: "ETH", href: "/accept/eth" },
              ].map((asset) => (
                <Link
                  key={asset.href}
                  href={asset.href}
                  className="px-3 py-1 rounded-full font-mono font-semibold text-slate-300 bg-carbon-900/75 border border-white/[0.08] hover:text-cyan-300 hover:border-cyan-400/45 transition-colors"
                >
                  {asset.label}
                </Link>
              ))}
            </div>

            {/* Animated Atomic Split Settlement Visualizer */}
            <div className="max-w-5xl mx-auto">
              <AtomicSplitDiagram
                feePercent={activeFee}
                labels={dict.heroDiagram}
              />
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-4 text-left">
              <div className="p-5 rounded-2xl surface-card">
                <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-metric text-emerald-400">
                  {activeFee.toFixed(2)}%
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {dict.hero.statFeeLabel}
                </div>
              </div>
              <div className="p-5 rounded-2xl surface-card">
                <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-metric text-white">
                  0.00%
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {dict.hero.statCustodyLabel}
                </div>
              </div>
              <div className="p-5 rounded-2xl surface-card">
                <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-metric text-cyan-400">
                  ~2 sec
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {dict.hero.statFinalityLabel}
                </div>
              </div>
              <div className="p-5 rounded-2xl surface-card">
                <div className="text-2xl sm:text-3xl font-extrabold font-mono tabular-metric text-white">
                  Zero
                </div>
                <div className="text-xs text-slate-400 mt-1">
                  {dict.hero.statChargebackLabel}
                </div>
              </div>
            </div>
          </section>

          {/* ASYMMETRIC 2026 NEO-FINTECH BENTO GRID */}
          <RevealOnScroll as="section" className="space-y-8 scroll-mt-24">
            <div className="max-w-3xl">
              <div className="eyebrow-pill mb-3">
                <Cpu className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>{dict.homeBento.eyebrow}</span>
              </div>
              <h2 className="text-3xl sm:text-4xl font-bold tracking-tight text-white">
                {dict.homeBento.heading}
              </h2>
              <p className="text-sm sm:text-base text-slate-400 mt-3 leading-relaxed">
                {dict.homeBento.subheading}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-6 lg:grid-cols-12 gap-5">
              {/* Large Primary Bento Tile (7 cols) */}
              <article className="md:col-span-6 lg:col-span-7 p-7 rounded-3xl surface-bento flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-3">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      PayvifyRouter.sol · ^0.8.20
                    </span>
                    <span className="font-mono tabular-metric text-xs text-emerald-400 font-bold">
                      MAX_FEE_BPS = 500
                    </span>
                  </div>
                  <h3 className="text-xl sm:text-2xl font-bold text-white">
                    {dict.homeBento.custodyTitle}
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {dict.homeBento.custodyDesc}
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08] space-y-3">
                  <div className="flex items-center justify-between text-xs font-mono tabular-metric">
                    <span className="text-emerald-300 font-semibold">
                      {(100 - activeFee).toFixed(1)}% Merchant Treasury
                    </span>
                    <span className="text-slate-400">
                      {activeFee.toFixed(1)}% Protocol
                    </span>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-carbon-900 overflow-hidden flex gap-0.5">
                    <div
                      className="h-full rounded-l-full bg-gradient-to-r from-emerald-500 to-cyan-400"
                      style={{ width: `${Math.max(90, 100 - activeFee)}%` }}
                    />
                    <div
                      className="h-full rounded-r-full bg-slate-600"
                      style={{ width: `${Math.max(1, activeFee)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1 text-xs">
                    <span className="text-slate-400">
                      {dict.homeBento.custodyHeldLabel}
                    </span>
                    <strong className="font-mono tabular-metric text-emerald-400">
                      $0.00
                    </strong>
                  </div>
                </div>
              </article>

              {/* Large Secondary Bento Tile (5 cols) */}
              <article className="md:col-span-6 lg:col-span-5 p-7 rounded-3xl surface-bento flex flex-col justify-between space-y-6">
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                      <ShieldCheck
                        className="w-5 h-5 text-emerald-400"
                        aria-hidden="true"
                      />
                    </div>
                    <Link
                      href="/no-kyc-compliance"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                    >
                      <span>Architecture Pillar</span>
                      <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                  <h3 className="text-xl font-bold text-white">
                    <Link
                      href="/no-kyc-compliance"
                      className="hover:text-emerald-300 transition-colors"
                    >
                      {dict.homeBento.noKycTitle}
                    </Link>
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    {dict.homeBento.noKycDesc}
                  </p>
                </div>

                <div className="flex flex-wrap gap-2 pt-2">
                  {[
                    dict.homeBento.noKycPill1,
                    dict.homeBento.noKycPill2,
                    dict.homeBento.noKycPill3,
                  ].map((pill) => (
                    <span
                      key={pill}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-carbon-950/90 border border-white/[0.08] text-xs font-medium text-slate-200"
                    >
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-emerald-400 shrink-0"
                        aria-hidden="true"
                      />
                      <span>{pill}</span>
                    </span>
                  ))}
                </div>
              </article>

              {/* Compact Bento Tile 1 (3 cols): Multi-RPC Failover */}
              <article className="md:col-span-3 lg:col-span-3 p-6 rounded-2xl surface-bento flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
                    <Activity
                      className="w-4 h-4 text-cyan-400"
                      aria-hidden="true"
                    />
                  </div>
                  <h3 className="text-base font-bold text-white">
                    <Link
                      href="/status"
                      className="hover:text-emerald-300 transition-colors"
                    >
                      {dict.homeBento.rpcTitle}
                    </Link>
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {dict.homeBento.rpcDesc}
                  </p>
                </div>
                <Link
                  href="/status"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                >
                  <span>Live Telemetry</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </article>

              {/* Compact Bento Tile 2 (3 cols): WooCommerce & REST API */}
              <article className="md:col-span-3 lg:col-span-3 p-6 rounded-2xl surface-bento flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                    <Code2
                      className="w-4 h-4 text-emerald-400"
                      aria-hidden="true"
                    />
                  </div>
                  <h3 className="text-base font-bold text-white">
                    <Link
                      href="/docs"
                      className="hover:text-emerald-300 transition-colors"
                    >
                      {dict.homeBento.apiTitle}
                    </Link>
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {dict.homeBento.apiDesc}
                  </p>
                </div>
                <Link
                  href="/docs"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <span>API &amp; Plugin Docs</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </article>

              {/* Compact Bento Tile 3 (3 cols): Public /@username Profiles */}
              <article className="md:col-span-3 lg:col-span-3 p-6 rounded-2xl surface-bento flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                    <UserCheck
                      className="w-4 h-4 text-emerald-400"
                      aria-hidden="true"
                    />
                  </div>
                  <h3 className="text-base font-bold text-white">
                    <Link
                      href="/solutions/freelancers"
                      className="hover:text-emerald-300 transition-colors"
                    >
                      {dict.homeBento.profileTitle}
                    </Link>
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {dict.homeBento.profileDesc}
                  </p>
                </div>
                <Link
                  href="/solutions/freelancers"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                >
                  <span>Freelancer Links</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </article>

              {/* Compact Bento Tile 4 (3 cols): Zero Chargebacks */}
              <article className="md:col-span-3 lg:col-span-3 p-6 rounded-2xl surface-bento flex flex-col justify-between space-y-4">
                <div className="space-y-2.5">
                  <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center">
                    <Ban
                      className="w-4 h-4 text-cyan-400"
                      aria-hidden="true"
                    />
                  </div>
                  <h3 className="text-base font-bold text-white">
                    <Link
                      href="/compare/crypto-vs-cards-and-wires"
                      className="hover:text-emerald-300 transition-colors"
                    >
                      {dict.homeBento.chargebackTitle}
                    </Link>
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {dict.homeBento.chargebackDesc}
                  </p>
                </div>
                <Link
                  href="/compare/crypto-vs-cards-and-wires"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200"
                >
                  <span>Cost Benchmark</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </article>
            </div>
          </RevealOnScroll>

        {/* FIRST-PRINCIPLES MULTI-CHAIN SETTLEMENT ARCHITECTURE + PROCESSOR MATRIX */}
        <RevealOnScroll as="section" className="space-y-10 scroll-mt-24">
          <div id="architecture" className="max-w-3xl scroll-mt-24">
            <div className="text-xs font-mono uppercase tracking-widest text-emerald-400 mb-2">
              {dict.processorMatrix.archEyebrow}
            </div>
            <h2 className="text-3xl font-bold tracking-tight text-white">
              {dict.processorMatrix.archHeading}
            </h2>
            <p className="text-sm sm:text-base text-slate-400 mt-3 leading-relaxed">
              {dict.processorMatrix.archSubheading}
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="p-7 rounded-2xl bg-carbon-900 border border-emerald-500/35 space-y-5 payvify-spotlight-card">
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                  <Cpu className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  EVM Router + Solana Atomic
                </span>
              </div>
              <h3 className="text-xl font-bold text-white">
                1. Atomic Smart Contract &amp; Multi-Instruction Split
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                On EVM Layer-2s (<code className="text-emerald-300 font-mono">PayvifyRouter.sol</code>) and Solana Mainnet (2-instruction Phantom/Solflare transactions),{" "}
                <strong>{(100 - activeFee).toFixed(2)}%</strong> transfers straight to your self-custodied treasury and{" "}
                <strong>{activeFee.toFixed(2)}%</strong> routes to the protocol inside a single atomic block or ~0.4s slot.
              </p>
              <ul className="space-y-2 text-xs text-slate-300 pt-2 border-t border-slate-800">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>OpenZeppelin ReentrancyGuard + SafeERC20 &amp; canonical SPL mint verification</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Immutable MAX_FEE_BPS = 500 (5.00% hardcoded Solidity ceiling)</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Replay-protected per invoice digest &amp; Base58 signature</span>
                </li>
              </ul>
            </div>

            <div className="p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5 payvify-spotlight-card">
              <div className="flex items-center justify-between">
                <div className="w-11 h-11 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center">
                  <QrCode className="w-5 h-5 text-sky-400" aria-hidden="true" />
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-mono font-semibold bg-sky-500/15 text-sky-300 border border-sky-500/30">
                  Bitcoin UTXO + Direct P2P QR
                </span>
              </div>
              <h3 className="text-xl font-bold text-white">
                2. Direct Bitcoin UTXO &amp; Universal P2P Settlement
              </h3>
              <p className="text-sm text-slate-300 leading-relaxed">
                Accept native Layer-1 Bitcoin via BIP-21 QR codes straight to your SegWit (<code className="text-sky-300 font-mono">bc1q</code>) or Taproot (<code className="text-sky-300 font-mono">bc1p</code>) wallet with 546-satoshi dust protection, plus deterministic 4-decimal P2P QR transfers for mobile and exchange senders.
              </p>
              <ul className="space-y-2 text-xs text-slate-300 pt-2 border-t border-slate-800">
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                  <span>Redundant Esplora BTC verification (mempool.space + blockstream.info)</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                  <span>Instant mempool (0/1) detection &amp; live ERC-20 / SPL indexing</span>
                </li>
                <li className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-sky-400 shrink-0" aria-hidden="true" />
                  <span>Zero smart contract deployment or full-node VPS required</span>
                </li>
              </ul>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5 pt-2">
            <div className="p-5 rounded-xl bg-carbon-900/60 border border-slate-800/80">
              <Webhook className="w-5 h-5 text-emerald-400 mb-3" aria-hidden="true" />
              <h4 className="text-sm font-bold text-white mb-1">
                HMAC-SHA256 Signed Webhooks
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                Every settled EVM, Solana, or Bitcoin invoice dispatches a signed JSON POST event (<code className="font-mono">X-Payvify-Signature</code>) with full HTTP status logging and one-click replay.
              </p>
            </div>
            <div className="p-5 rounded-xl bg-carbon-900/60 border border-slate-800/80">
              <Lock className="w-5 h-5 text-emerald-400 mb-3" aria-hidden="true" />
              <h4 className="text-sm font-bold text-white mb-1">
                AES-256-GCM &amp; 2FA Wallet Locks
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                API keys and webhook secrets are encrypted at rest via AES-256-GCM, and multi-chain payout wallet updates require fresh 6-digit OTP confirmation.
              </p>
            </div>
            <div className="p-5 rounded-xl bg-carbon-900/60 border border-slate-800/80">
              <Layers className="w-5 h-5 text-emerald-400 mb-3" aria-hidden="true" />
              <h4 className="text-sm font-bold text-white mb-1">
                Drop-In WooCommerce Plugin
              </h4>
              <p className="text-xs text-slate-400 leading-relaxed">
                Download our single-file <code className="font-mono">payvify-woocommerce.php</code> gateway at{" "}
                 <Link href="/docs/woocommerce" className="text-emerald-400 underline">
                   /docs/woocommerce
                 </Link>{" "}
                 and enable multi-chain crypto checkout on WordPress in minutes.
               </p>
             </div>
           </div>

          {/* Researched 2026 Multi-Processor Comparison Matrix */}
          <ProcessorComparisonMatrix
            dict={dict}
            activeFeePercent={activeFee}
          />
        </RevealOnScroll>

        {/* SUPPORTED NETWORKS & STABLECOINS MATRIX */}
        <section className="space-y-6">
          <div>
            <div className="text-xs font-mono uppercase tracking-widest text-emerald-400 mb-2">
              Canonical Multi-Chain Whitelist
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
              Supported Networks &amp; Verified Asset Contracts
            </h2>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-label="Supported Networks and Verified Asset Contracts"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Network</th>
                  <th>Chain / Network ID</th>
                  <th>USDC / Primary Asset</th>
                  <th>USDT / Secondary Asset</th>
                  <th>Decimals</th>
                  <th>Avg Gas / Fee</th>
                </tr>
              </thead>
              <tbody>
                {networks.map((net) => (
                  <tr key={net.key}>
                    <th scope="row">
                      <div className="flex items-center gap-2">
                        <span>{net.name}</span>
                        {net.isTestnet && (
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/20 text-amber-300 border border-amber-500/30">
                            TESTNET
                          </span>
                        )}
                      </div>
                    </th>
                    <td data-label="Chain ID" className="font-mono text-xs">
                      {net.chainId}
                    </td>
                    <td data-label="USDC / Primary" className="font-mono text-xs">
                      <a
                        href={`${net.explorerUrl}/token/${net.tokens.USDC.address}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                      >
                        {net.tokens.USDC.address.slice(0, 10)}...
                        {net.tokens.USDC.address.slice(-6)}
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </td>
                    <td data-label="USDT / Secondary" className="font-mono text-xs">
                      <a
                        href={`${net.explorerUrl}/token/${net.tokens.USDT.address}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                      >
                        {net.tokens.USDT.address.slice(0, 10)}...
                        {net.tokens.USDT.address.slice(-6)}
                        <ExternalLink className="w-3 h-3" aria-hidden="true" />
                      </a>
                    </td>
                    <td data-label="Decimals" className="font-mono text-xs">
                      {net.tokens.USDC.decimals}
                    </td>
                    <td data-label="Avg Gas" className="font-mono text-xs text-emerald-300">
                      {net.avgGasUsd}
                    </td>
                  </tr>
                ))}
                <tr>
                  <th scope="row">
                    <Link
                      href="/networks/solana"
                      className="text-emerald-400 hover:underline"
                    >
                      Solana Mainnet
                    </Link>
                  </th>
                  <td data-label="Chain ID" className="font-mono text-xs">
                    Mainnet-Beta
                  </td>
                  <td data-label="USDC / Primary" className="font-mono text-xs">
                    <a
                      href="https://solscan.io/token/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-emerald-400 hover:text-emerald-300"
                    >
                      EPjFWdd5...yTDt1v (SPL USDC)
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </td>
                  <td data-label="USDT / Secondary" className="font-mono text-xs">
                    <a
                      href="https://solscan.io/token/Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                    >
                      Es9vMFrz...BenwNYB + SOL
                      <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    </a>
                  </td>
                  <td data-label="Decimals" className="font-mono text-xs">
                    6 / 9
                  </td>
                  <td data-label="Avg Gas" className="font-mono text-xs text-emerald-300">
                    ~$0.0005
                  </td>
                </tr>
                <tr>
                  <th scope="row">
                    <Link
                      href="/networks/bitcoin"
                      className="text-emerald-400 hover:underline"
                    >
                      Bitcoin Mainnet
                    </Link>
                  </th>
                  <td data-label="Chain ID" className="font-mono text-xs">
                    Bitcoin L1 (UTXO)
                  </td>
                  <td data-label="USDC / Primary" className="font-mono text-xs text-amber-300">
                    Native BTC (BIP-21 URI)
                  </td>
                  <td data-label="USDT / Secondary" className="font-mono text-xs text-slate-300">
                    SegWit bc1q · Taproot bc1p
                  </td>
                  <td data-label="Decimals" className="font-mono text-xs">
                    8 (Sats)
                  </td>
                  <td data-label="Avg Gas" className="font-mono text-xs text-emerald-300">
                    ~$0.80 - $2.50
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* INTERACTIVE 0.5% FEE & SAVINGS CALCULATOR */}
        <div id="calculator" className="scroll-mt-24">
          <FeeCalculator dict={dict} platformFeePercent={activeFee} />
        </div>

        {/* RESEARCH & TECHNICAL BLOG PREVIEW */}
        <section className="space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-widest text-emerald-400 mb-2">
                <BookOpen className="w-3.5 h-3.5" />
                <span>Engineering & Cryptographic Research</span>
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Deep-Dive Architecture & Integration Guides
              </h2>
            </div>
            <Link
              href="/blog"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-400 hover:text-emerald-300"
            >
              <span>
                {dict.homeBento.viewAllArticles} ({liveArticleCount})
              </span>
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {latestPosts.map((post) => (
              <article
                key={post.slug}
                className="p-6 rounded-2xl surface-card flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span className="px-2.5 py-0.5 rounded-full bg-carbon-850 border border-white/[0.08] text-emerald-300 font-medium">
                      {post.category}
                    </span>
                    <span className="font-mono tabular-metric">
                      {post.reading_time} min read
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-white leading-snug">
                    <Link
                      href={`/blog/${post.slug}`}
                      className="hover:text-emerald-400 transition-colors"
                    >
                      {post.title}
                    </Link>
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed line-clamp-3">
                    {post.meta_description}
                  </p>
                </div>
                <div className="pt-5 mt-5 border-t border-white/[0.08] flex items-center justify-between text-xs text-slate-400">
                  <span>By {post.author_name}</span>
                  <Link
                    href={`/blog/${post.slug}`}
                    className="font-semibold text-emerald-400 hover:text-emerald-300"
                  >
                    Read Guide &rarr;
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* HOMEPAGE FAQ ACCORDION */}
        <div className="max-w-4xl mx-auto">
          <FaqAccordion
            title="Non-Custodial Gateway Architecture FAQs"
            items={HOME_FAQS}
          />
        </div>
        </div>
      </div>
    </>
  );
}
