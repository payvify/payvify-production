import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import {
  ShieldCheck,
  ArrowRight,
  ArrowUpRight,
  Cpu,
  CheckCircle2,
  Code2,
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
import { buildPageMetadata } from "@/lib/schema";
import { FeeCalculator } from "@/components/FeeCalculator";
import { FaqAccordion } from "@/components/FaqAccordion";
import { JsonLd } from "@/components/JsonLd";
import { SettlementReceipt } from "@/components/home/SettlementReceipt";
import { PaymentJourney } from "@/components/home/PaymentJourney";
import { MoneyFlowSchematic } from "@/components/home/MoneyFlowSchematic";
import { CoverageMatrix } from "@/components/home/CoverageMatrix";
import { DeveloperShowcase } from "@/components/home/DeveloperShowcase";
import { SecurityControls } from "@/components/home/SecurityControls";
import { ClosingCta } from "@/components/home/ClosingCta";
import { ProcessorComparisonMatrix } from "@/components/ProcessorComparisonMatrix";
import { RevealOnScroll } from "@/components/RevealOnScroll";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title: "Payvify: Non-Custodial Crypto Payment Gateway for Merchants",
    description:
      "Accept USDC, USDT, BTC, SOL, ETH, TRX, LTC and DOGE straight into your own wallet on 9 networks, from Base and Solana to TRON. No custody, no chargebacks.",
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

const HERO_NETWORKS = [
  { label: "Base", href: "/networks/base" },
  { label: "Polygon", href: "/networks/polygon" },
  { label: "Arbitrum", href: "/networks/arbitrum" },
  { label: "BNB Chain", href: "/networks/bnb-chain" },
  { label: "Solana", href: "/networks/solana" },
  { label: "Bitcoin", href: "/networks/bitcoin" },
  { label: "Litecoin", href: "/networks/litecoin" },
  { label: "Dogecoin", href: "/networks/dogecoin" },
  { label: "TRON", href: "/networks/tron" },
];

/** The homepage FAQs, with the fee as it is configured right now. */
function buildHomeFaqs(feePercent: number) {
  const fee = Number(feePercent.toFixed(2));
  const net = Number((100 - feePercent).toFixed(2));
  return [
    {
      question: "How does Payvify process payments without ever holding merchant funds?",
      answer: `Customers pay from their own wallet straight to your payout address. On Base, Polygon, Arbitrum One and BNB Chain, USDC and USDT pass through PayvifyRouter, a contract that sends ${net}% to you and ${fee}% to Payvify in the same transaction. On Solana the checkout builds one transaction that carries both transfers. On Bitcoin, Litecoin, Dogecoin and TRON the whole payment goes to your address and the ${fee}% is added to your fee balance. At no point does a Payvify account hold your money.`,
    },
    {
      question: "Which payment methods can my customers use?",
      answer: "USDC, USDT, EURC, SOL, BTC, ETH, POL, BNB, LTC, DOGE and TRX, across Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON. You turn on the networks you want and add a payout address for each; your customer chooses from those on the payment page.",
    },
    {
      question: "How does Payvify collect its fee on Bitcoin, Litecoin, Dogecoin and TRON?",
      answer: `An ordinary wallet can't split one payment on these networks between two recipients, so the whole payment goes to you and the ${fee}% is added to your fee balance, which your dashboard shows at all times. When it reaches $5, payments on these networks, and ETH, POL and BNB sent as native coins, pause until you pay the balance in USDC or USDT. They turn back on as soon as that payment confirms.`,
    },
    {
      question: "When does a payment count as paid?",
      answer: "Only once it is final on its network: by default 2 or 3 blocks on the EVM networks, a confirmed transaction on Solana, 1 block on Bitcoin, 2 on Litecoin, 6 on Dogecoin and a solidified block on TRON. Payvify also checks the token contract, the exact amount and the receiving address, and refuses a transaction already used for another invoice. Only then does it send the invoice.paid webhook.",
    },
    {
      question: "Can Payvify increase its platform fee above 5% in the future?",
      answer: "Not on the router. PayvifyRouter.sol has a constant MAX_FEE_BPS = 500 (5.00%) compiled into its bytecode, and any attempt to set a higher fee reverts on-chain.",
    },
    {
      question: "Do customers or merchants need to pass KYC or open custodial accounts?",
      answer: "No. Payvify is non-custodial software that never takes possession of funds, so merchants sign up in about a minute with a payout wallet and a Personal Access Key, without uploading documents. Payout addresses and paying wallets on every supported network are screened automatically against public sanctions and exploit lists. Merchants remain responsible for the rules that apply to their own business.",
    },
    {
      question: "Can I show my own brand on the payment page?",
      answer: "Yes. White-label checkout shows your store name, logo and colour instead of Payvify's branding and removes Payvify's ads from the page. It adds 0.5% per payment on top of the standard fee until the store has settled $20,000, and is free from then on.",
    },
    {
      question: "How do I test before taking customer payments?",
      answer: "With a small real payment. Create a $1 invoice and pay it yourself with USDC on Base or Solana, where the network fee is under a cent and the 0.5% fee is half a cent. The payment page, the on-chain checks and the signed webhook behave exactly as they will for your customers.",
    },
  ];
}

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

  const homeFaqs = buildHomeFaqs(activeFee);

  return (
    <>
      <JsonLd
        includeSoftwareApp
        feePercent={activeFee}
        breadcrumbs={[{ name: "Home", path: "/" }]}
        faqs={homeFaqs}
        howTo={{
          name: "How to Accept Non-Custodial Crypto Payments with Payvify",
          description:
            "Start accepting crypto payments in USD or EUR in under 5 minutes via the REST API, payment links, or a store plugin such as WooCommerce.",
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
              name: "Create Invoices via API, Dashboard, or a Store Plugin",
              text: "Call POST /api/v1/invoices, create a payment link in the dashboard, or install the WooCommerce plugin or another store plugin to generate hosted checkout links.",
            },
            {
              name: "Receive Instant Direct Wallet Settlement",
              text: "The payment goes straight to your wallet; Payvify confirms it on-chain and sends your server a signed invoice.paid webhook.",
            },
          ],
        }}
      />

      <div className="relative pv-clip-x">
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
          {/* HERO: what Payvify does, next to the receipt of a payment it never held */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-10 items-start">
            <div className="lg:col-span-7 space-y-7">
              <p className="pv-kicker">
                <span className="payvify-status-dot" aria-hidden="true" />
                <span>{dict.hero.badge}</span>
              </p>

              <h1 className="pv-display">{dict.hero.title}</h1>

              <p className="text-base sm:text-lg text-slate-300 leading-relaxed max-w-[60ch]">
                {dict.hero.subtitle}
              </p>

              <div className="flex flex-wrap items-center gap-3">
                <Link href="/register" className="btn-primary-fintech px-6 py-3.5 rounded-xl text-sm">
                  <span>{dict.hero.ctaPrimary}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </Link>
                <Link href="/docs" className="btn-secondary-fintech px-6 py-3.5 rounded-xl text-sm">
                  <Code2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  <span>{dict.hero.ctaSecondary}</span>
                </Link>
              </div>

              <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-slate-300">
                {[
                  `${activeFee.toFixed(2)}% per payment, no monthly fee`,
                  "Sign up without documents",
                  "Paid straight to your wallet",
                ].map((fact) => (
                  <li key={fact} className="inline-flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <span>{fact}</span>
                  </li>
                ))}
              </ul>

              <ul aria-label="Supported networks" className="flex flex-wrap gap-1.5 text-xs pt-1">
                {HERO_NETWORKS.map((n) => (
                  <li key={n.href}>
                    <Link
                      href={n.href}
                      className="inline-block px-2.5 py-1 rounded-full text-slate-300 bg-carbon-900/75 border border-white/[0.08] hover:text-emerald-300 hover:border-emerald-500/40 transition-colors"
                    >
                      {n.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-5 lg:pt-12">
              <SettlementReceipt feePercent={activeFee} />
            </div>
          </section>

          <PaymentJourney />

          <MoneyFlowSchematic feePercent={activeFee} />

          {/* ASYMMETRIC 2026 NEO-FINTECH BENTO GRID */}
          <RevealOnScroll as="section" className="cv-auto space-y-8 scroll-mt-24">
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

        {/* NETWORKS, COINS AND HOW EACH ONE SETTLES */}
        <CoverageMatrix />

        {/* PAYVIFY AGAINST OTHER WAYS TO GET PAID */}
        <RevealOnScroll className="cv-auto scroll-mt-24">
          <ProcessorComparisonMatrix dict={dict} activeFeePercent={activeFee} />
        </RevealOnScroll>

        {/* INTERACTIVE 0.5% FEE & SAVINGS CALCULATOR */}
        <div id="calculator" className="scroll-mt-24">
          <FeeCalculator dict={dict} platformFeePercent={activeFee} />
        </div>

        <DeveloperShowcase />

        <SecurityControls />

        {/* RESEARCH & TECHNICAL BLOG PREVIEW */}
        <section className="cv-auto space-y-8">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="max-w-3xl">
              <h2 className="pv-h2">Guides and research from the team</h2>
              <p className="pv-lead">
                How the router works, how to reconcile crypto revenue, how each network settles, and
                what we learned building a gateway that never holds funds.
              </p>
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
            title="Questions merchants ask before switching"
            items={homeFaqs}
          />
        </div>

        <ClosingCta feePercent={activeFee} />
        </div>
      </div>
    </>
  );
}
