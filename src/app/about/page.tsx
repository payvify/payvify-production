import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import {
  ShieldCheck,
  BookCheck,
  Cpu,
  Users,
  ArrowRight,
  Layers,
  Activity,
  Scale,
} from "lucide-react";
import { getEffectiveFeePercent, getPlatformSettings } from "@/lib/db";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { JsonLd } from "@/components/JsonLd";

/** {{fee_limit}} is the fee balance limit set in the super admin, replaced when the page renders. */
const DIRECT_SETTLEMENT_TEXT =
  "Bitcoin payments, and stablecoin payments on a network where no router is deployed, travel peer-to-peer straight to your wallet address. The platform fee cannot be taken from such a payment on-chain, so it is added to a fee balance shown in your dashboard. When that balance reaches {{fee_limit}}, those payment methods pause until you pay it; payments through the router are never affected.";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return buildPageMetadata({
    title:
      "About Payvify — Non-Custodial Philosophy, {{fee_percent}} Revenue Model & Architecture",
    description:
      "Learn about Payvify's mission, strictly non-custodial EVM smart contract routing philosophy, transparent {{fee_percent}} fee model with zero spreads or fund custody, and technical architecture.",
    path: "/about",
    keywords: [
      "About Payvify",
      "non-custodial payment architecture",
      "{{fee_percent}} crypto gateway",
      "sovereign stablecoin checkout",
    ],
    settingsText: await getSettingsTextValues(),
  });
}

export default async function AboutPage() {
  const [settings, settingsText] = await Promise.all([getPlatformSettings(), getSettingsTextValues()]);
  const activeFee = getEffectiveFeePercent(settings);

  return (
    <>
      <JsonLd
        settingsText={settingsText}
        webPage={{
          type: "AboutPage",
          name: "About Payvify — Non-Custodial Crypto Payment Infrastructure",
          description:
            "Mission, non-custodial engineering philosophy, transparent {{fee_percent}} revenue model, and technical architecture behind Payvify.io.",
          path: "/about",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "About Payvify", path: "/about" },
        ]}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-12">
        <header className="space-y-4 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Sovereign Non-Custodial Commerce</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Engineering Sovereign, Non-Custodial Payment Rails for the Open Internet
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Payvify.io builds non-custodial stablecoin routing software and EVM smart contracts so B2B companies, SaaS founders, e-commerce stores, and independent freelancers can settle global USD-denominated revenue directly into their own wallets—without custodial intermediaries, rolling reserves, or arbitrary account freezes.
          </p>
        </header>

        {/* Core Pillars */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2.5">
            <Cpu className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">
              Zero-Custody Philosophy
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Payvify is strictly a software orchestration and EVM RPC verification layer. We never generate custodial deposit private keys, never pool merchant balances, and never hold funds for even a single block.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2.5">
            <Users className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">
              Transparent {activeFee.toFixed(2)}% Revenue Model
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Zero monthly subscriptions, zero setup fees, and zero hidden FX conversion spreads. Our protocol routing fee is {activeFee.toFixed(2)}% per settled transaction and is cryptographically bounded in Solidity (<code className="font-mono">MAX_FEE_BPS = 500</code>).
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2.5">
            <Layers className="w-5 h-5 text-emerald-400" />
            <h2 className="text-base font-bold text-white">
              Resilient Multi-RPC Stack
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Every blockchain read executes across an AES-256-GCM encrypted Multi-RPC Failover Pool with 4,500 ms circuit breakers across Base, Polygon, Arbitrum One, and BNB Smart Chain.
            </p>
          </div>
        </section>

        {/* Transparent Revenue & Non-Custodial Architecture Breakdown */}
        <section className="p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
          <div className="flex items-center gap-2.5">
            <Scale className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">
              How Payvify Earns Revenue Without Holding Your Money
            </h2>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Custodial crypto payment processors collect your customer&apos;s payment into a wallet they control, take their fees and any conversion spread, and pay you out afterwards. Payvify replaces that with on-chain math:
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-sm text-slate-300">
            <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
              <div className="font-bold text-emerald-300">
                1. Atomic Solidity Router Split (router_split)
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                When a buyer pays via Web3 wallet, <code className="font-mono">PayvifyRouter.sol</code> transfers {(100 - activeFee).toFixed(2)}% directly to your configured EVM wallet and {activeFee.toFixed(2)}% to the Payvify treasury inside the exact same block.
              </p>
            </div>
            <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
              <div className="font-bold text-sky-300">
                2. Direct P2P Micro-Decimal Settlement (direct_p2p)
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {applySettingsText(DIRECT_SETTLEMENT_TEXT, settingsText)}
              </p>
            </div>
          </div>
        </section>

        {/* Governance & Trust Links */}
        <section className="p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
          <div className="flex items-center gap-2.5">
            <BookCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">
              Governance, Security Verification &amp; Editorial Independence
            </h2>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Payment infrastructure demands verifiable trust. Explore our public engineering commitments, live RPC status telemetry, and YMYL editorial review standards:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
            <Link
              href="/security"
              className="p-4 rounded-xl bg-carbon-950 border border-slate-800 hover:border-emerald-500/40 transition-colors space-y-1.5"
            >
              <div className="text-xs font-bold text-white flex items-center justify-between">
                <span>Security Architecture</span>
                <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <p className="text-[11px] text-slate-400">
                Smart contract invariants, AES-256-GCM vault, replay guards &amp; disclosure policy.
              </p>
            </Link>

            <Link
              href="/editorial-policy"
              className="p-4 rounded-xl bg-carbon-950 border border-slate-800 hover:border-emerald-500/40 transition-colors space-y-1.5"
            >
              <div className="text-xs font-bold text-white flex items-center justify-between">
                <span>YMYL Editorial Policy</span>
                <ArrowRight className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <p className="text-[11px] text-slate-400">
                Dual technical review, on-chain fact-checking &amp; strict ad separation.
              </p>
            </Link>

            <Link
              href="/status"
              className="p-4 rounded-xl bg-carbon-950 border border-slate-800 hover:border-emerald-500/40 transition-colors space-y-1.5"
            >
              <div className="text-xs font-bold text-white flex items-center justify-between">
                <span>Live Network Status</span>
                <Activity className="w-3.5 h-3.5 text-emerald-400" />
              </div>
              <p className="text-[11px] text-slate-400">
                Real-time Multi-RPC pool latency and synced block heights across every supported chain.
              </p>
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
