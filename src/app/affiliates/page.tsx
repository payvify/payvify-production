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
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { renderSettingsDictionary } from "@/i18n/server";
import { getEffectiveFeePercent, getPlatformSettings } from "@/lib/db";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText, formatUsdForText } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";
import { RevealOnScroll } from "@/components/RevealOnScroll";
import { AffiliateEarningsCalculator } from "@/components/AffiliateEarningsCalculator";
import { buildAffiliateFaqs } from "./affiliate-faqs";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title:
      "Crypto Payment Affiliate Program — Earn {{affiliate_share}} Recurring USDC & USDT Revenue Share",
    description:
      "Refer SaaS founders, WooCommerce stores, agencies, and freelancers to Payvify and earn {{affiliate_share}} of protocol fees across EVM Layer-2s, Solana, and Bitcoin—paid directly in USDC or USDT with {{affiliate_min_payout,a}} minimum threshold.",
    path: "/affiliates",
    keywords: [
      "crypto payment gateway affiliate program",
      "USDC affiliate revenue share",
      "Web3 SaaS partner program",
      "non-custodial payment processor referral",
      "Payvify affiliates",
    ],
    settingsText: await getSettingsTextValues(),
  });
}

export default async function AffiliatesPartnerPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);

  // The share, the minimum payout and the fee set in the super admin, for the
  // dictionary, the FAQs, the figures and the estimator alike.
  const [settings, settingsText] = await Promise.all([getPlatformSettings(), getSettingsTextValues()]);
  const activeFee = getEffectiveFeePercent(settings);
  const dict = renderSettingsDictionary(locale, settingsText);
  const t = dict.affiliates;
  const faqs = buildAffiliateFaqs(settingsText);

  return (
    <>
      <JsonLd
        settingsText={settingsText}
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
        faqs={faqs}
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
                {settingsText.affiliateSharePercent}%
              </div>
              <div className="text-xs text-slate-400 mt-1">
                Default Fee Share
              </div>
            </div>
            <div className="p-4 rounded-2xl surface-card">
              <div className="text-2xl font-extrabold font-mono tabular-metric text-white">
                {formatUsdForText(settingsText.affiliateMinPayoutUsd)}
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
                {settingsText.networkCount} {settingsText.networkCount === 1 ? "Chain" : "Chains"}
              </div>
              <div className="text-xs text-slate-400 mt-1">
                EVM · Solana · UTXO · TRON
              </div>
            </div>
          </div>
        </header>

        {/* Interactive Partner Earnings Estimator */}
        <AffiliateEarningsCalculator
          dict={dict}
          defaultSharePct={settingsText.affiliateSharePercent}
          activeFeePercent={activeFee}
          minPayoutUsd={settingsText.affiliateMinPayoutUsd}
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
                {applySettingsText(
                  "Choose Base, Polygon, Arbitrum One, BNB Smart Chain, or Solana Mainnet as your payout rail. Once your balance reaches {{affiliate_min_payout,dp2}}, payouts settle directly into your hardware or self-custody wallet with on-chain explorer receipts.",
                  settingsText
                )}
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
          items={faqs}
        />
      </div>
    </>
  );
}
