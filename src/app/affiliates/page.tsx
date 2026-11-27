import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import {
  ArrowRight,
  CheckCircle2,
  Coins,
  Layers,
  ShieldCheck,
  Users,
} from "lucide-react";
import { LOCALE_COOKIE_NAME, resolveLocale, getDictionary } from "@/i18n";
import { getEffectiveFeePercent, getPlatformSettings } from "@/lib/db";
import { getAffiliateProgramConfig } from "@/lib/affiliates";
import { buildPageMetadata } from "@/lib/schema";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";
import { RevealOnScroll } from "@/components/RevealOnScroll";
import { AffiliateEarningsCalculator } from "@/components/AffiliateEarningsCalculator";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "Crypto Payment Affiliate Program — Earn 20% Recurring USDC & USDT Revenue Share",
    description:
      "Refer SaaS founders, WooCommerce stores, agencies, and freelancers to Payvify and earn 20% of protocol fees across EVM Layer-2s, Solana, and Bitcoin—paid directly in USDC or USDT with a $10 minimum threshold.",
    path: "/affiliates",
    keywords: [
      "crypto payment gateway affiliate program",
      "USDC affiliate revenue share",
      "Web3 SaaS partner program",
      "non-custodial payment processor referral",
      "Payvify affiliates",
    ],
  });
}

const AFFILIATE_FAQS = [
  {
    question: "How is the 20% affiliate revenue share calculated across EVM, Solana, and Bitcoin?",
    answer:
      "Payvify charges a flat 0.50% protocol routing fee on settled merchant invoices. Affiliates earn 20% of that protocol fee by default (equal to 0.10% of gross referred payment volume), normalized into USD at invoice settlement across Base, Polygon, Arbitrum, BNB Chain, Solana, and Bitcoin.",
  },
  {
    question: "What is the minimum payout threshold and which wallets are supported?",
    answer:
      "Commissions from all 6 supported blockchains pool into a single unified USD balance with a low $10.00 minimum threshold. Partners can receive payouts in native USDC or USDT directly to any self-custodied Base, Polygon, Arbitrum, BNB Smart Chain, or Solana wallet.",
  },
  {
    question: "Do partners need to pass KYC or KYB to join the Payvify Affiliate Program?",
    answer:
      "No identity document upload is required to generate your referral link or receive on-chain stablecoin payouts. Every Payvify account automatically receives a unique PVF referral code upon registration, while payout wallet addresses are screened automatically for sanctions/exploit compliance.",
  },
  {
    question: "Are VIP revenue-share tiers available for agencies, WooCommerce developers, and creators?",
    answer:
      "Yes. High-volume technical integrators, WordPress/WooCommerce agencies, and fintech educators can request custom VIP commission overrides (25%–30%+) via /contact.",
  },
];

export default async function AffiliatesPartnerPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = getDictionary(locale);
  const t = dict.affiliates;

  const settings = await getPlatformSettings();
  const activeFee = getEffectiveFeePercent(settings);
  const cfg = await getAffiliateProgramConfig();

  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: t.heroTitle,
          description: t.heroSubtitle,
          path: "/affiliates",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Affiliate Program", path: "/affiliates" },
        ]}
        faqs={AFFILIATE_FAQS}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-16">
        {/* Hero */}
        <header className="space-y-6 max-w-3xl">
          <div className="eyebrow-pill">
            <Users className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{t.heroBadge}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.1]">
            {t.heroTitle}
          </h1>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {t.heroSubtitle}
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/register"
              className="btn-primary-fintech px-6 py-3.5 rounded-xl text-sm"
            >
              <span>{t.heroCtaPrimary}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/dashboard?tab=affiliates"
              className="btn-secondary-fintech px-5 py-3.5 rounded-xl text-sm"
            >
              <span>{t.heroCtaSecondary}</span>
            </Link>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 pt-2">
            <div className="p-4 rounded-2xl surface-card">
              <div className="text-2xl font-extrabold font-mono tabular-metric text-emerald-400">
                {cfg.defaultSharePct}%
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Default Fee Share
              </div>
            </div>
            <div className="p-4 rounded-2xl surface-card">
              <div className="text-2xl font-extrabold font-mono tabular-metric text-white">
                ${cfg.minPayoutUsd}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Unified Min Payout
              </div>
            </div>
            <div className="p-4 rounded-2xl surface-card">
              <div className="text-2xl font-extrabold font-mono tabular-metric text-cyan-300">
                30d
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Attribution Window
              </div>
            </div>
            <div className="p-4 rounded-2xl surface-card">
              <div className="text-2xl font-extrabold font-mono tabular-metric text-white">
                6 Chains
              </div>
              <div className="text-xs text-slate-400 mt-1">
                EVM · Solana · BTC
              </div>
            </div>
          </div>
        </header>

        {/* Interactive Partner Earnings Estimator */}
        <AffiliateEarningsCalculator
          dict={dict}
          defaultSharePct={cfg.defaultSharePct}
          activeFeePercent={activeFee}
        />

        {/* Program Mechanics & Fair-Play Architecture */}
        <RevealOnScroll as="section" className="space-y-6">
          <h2 className="text-2xl sm:text-3xl font-bold text-white">
            Engineered for Developers, Agencies &amp; Fintech Creators
          </h2>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <article className="p-6 rounded-2xl surface-card space-y-2.5">
              <Coins className="w-5 h-5 text-emerald-400" aria-hidden="true" />
              <h3 className="text-base font-bold text-white">
                Unified Cross-Chain USD Accrual
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Whether your referred merchants accept Base USDC, BNB Chain USDT, Solana SOL, or native Bitcoin UTXOs, every settled invoice credits exact USD revenue share into one unified balance—eliminating fragmented dust across chains.
              </p>
            </article>

            <article className="p-6 rounded-2xl surface-card space-y-2.5">
              <Layers className="w-5 h-5 text-cyan-400" aria-hidden="true" />
              <h3 className="text-base font-bold text-white">
                Direct Non-Custodial USDC &amp; USDT Payouts
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Choose Base, Polygon, Arbitrum One, BNB Smart Chain, or Solana Mainnet as your payout rail. Once your balance reaches $10.00, payouts settle directly into your hardware or self-custody wallet with on-chain explorer receipts.
              </p>
            </article>

            <article className="p-6 rounded-2xl surface-card space-y-2.5">
              <CheckCircle2
                className="w-5 h-5 text-emerald-400"
                aria-hidden="true"
              />
              <h3 className="text-base font-bold text-white">
                Idempotent On-Chain Settlement Attribution
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Commissions accrue automatically inside the exact same verification pipeline that dispatches merchant HMAC-SHA256 webhooks, protected by strict per-invoice cryptographic idempotency.
              </p>
            </article>

            <article className="p-6 rounded-2xl surface-card space-y-2.5">
              <ShieldCheck
                className="w-5 h-5 text-emerald-400"
                aria-hidden="true"
              />
              <h3 className="text-base font-bold text-white">
                Privacy-First Tracking &amp; Fair-Play Rules
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Payvify hashes visitor click telemetry using salted SHA-256 (zero raw IP logging), sets a clean first-party attribution cookie, and strictly blocks self-referrals across matching emails or merchant wallets.
              </p>
            </article>
          </div>
        </RevealOnScroll>

        <FaqAccordion
          title="Payvify Affiliate & Partner Program FAQs"
          items={AFFILIATE_FAQS}
        />
      </div>
    </>
  );
}
