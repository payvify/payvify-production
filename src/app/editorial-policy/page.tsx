import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import {
  BookCheck,
  CheckCircle2,
  FileSearch,
  RefreshCw,
  ShieldCheck,
  Split,
  UserCheck,
} from "lucide-react";
import { buildPageMetadata } from "@/lib/schema";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "YMYL & E-E-A-T Technical Editorial Policy | Fact-Checking & Ad Independence",
    description:
      "How technical and financial guides on Payvify.io are researched, verified against canonical EVM smart contracts, dual-reviewed by security engineers, and separated from advertising.",
    path: "/editorial-policy",
    keywords: [
      "Payvify editorial policy",
      "YMYL crypto security standards",
      "E-E-A-T technical review",
      "smart contract fact checking",
    ],
  });
}

const EDITORIAL_FAQS = [
  {
    question: "Who writes and reviews technical guides on Payvify.io?",
    answer:
      "Articles are written by the Payvify team that works on the subject (security, protocol, product or research) and are checked by a second Payvify team before publication. Bylines name the team, not an individual. No article has been reviewed by an outside auditor, and none claims to be.",
  },
  {
    question: "How are token contract addresses and code examples verified?",
    answer:
      "All ERC-20 contract addresses (USDC and USDT across Base, Polygon, Arbitrum One, and BNB Smart Chain) are cross-checked against official issuer registries (Circle and Tether) and verified block explorers. Code examples in Solidity, TypeScript, and PHP are compiled and tested prior to publication.",
  },
  {
    question: "Do advertisers or sponsored ad slots influence Payvify articles?",
    answer:
      "Never. Payvify maintains a strict firewall between its 6 clearly labeled advertising slots and its engineering editorial content. Advertisers cannot purchase favorable technical comparisons, alter security assessments, or bypass dual peer review.",
  },
];

export default function EditorialPolicyPage() {
  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: "Payvify YMYL & E-E-A-T Technical Editorial Policy",
          description:
            "Standards for primary authorship, on-chain fact-checking, dual peer review, protocol update cadence, and strict advertising independence on Payvify.io.",
          path: "/editorial-policy",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Editorial Policy", path: "/editorial-policy" },
        ]}
        faqs={EDITORIAL_FAQS}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-12">
        <header className="space-y-4 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
            <BookCheck className="w-3.5 h-3.5" />
            <span>YMYL &amp; E-E-A-T Governance</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Technical Editorial Policy, On-Chain Fact-Checking &amp; Advertising Firewall
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Payment routing, smart contract allowances, and cryptographic key handling directly affect merchant solvency and buyer funds (<strong className="text-white">Your Money or Your Life — YMYL</strong>). Every guide published on{" "}
            <Link href="/blog" className="text-emerald-400 underline">
              payvify.io/blog
            </Link>{" "}
            and{" "}
            <Link href="/docs" className="text-emerald-400 underline">
              payvify.io/docs
            </Link>{" "}
            is governed by four mandatory verification pillars.
          </p>
        </header>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <UserCheck className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              1. First-Hand Engineering Authorship (Experience &amp; Expertise)
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Every guide states which Payvify team wrote it and what that team works on. The teams build and run the gateway the articles describe, so instructions are tested against the live product rather than written from second-hand sources.
            </p>
          </section>

          <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <FileSearch className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              2. Canonical On-Chain &amp; Primary Specification Fact-Checking
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Every stablecoin contract address, EIP standard (EIP-20, EIP-55, EIP-1193), gas benchmark, and cryptographic algorithm (AES-256-GCM, NIST FIPS 198-1 HMAC-SHA256) is cited directly to primary specifications and canonical block explorers.
            </p>
          </section>

          <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <ShieldCheck className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              3. Second-Team Technical Review
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Before a guide is published, a second Payvify team checks its code, webhook verification snippets, fee calculations and security claims. This is an internal review, not an independent audit. Both the publication date and the <strong>Last Technically Reviewed</strong> date are shown at the top of every article.
            </p>
          </section>

          <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <Split className="w-6 h-6 text-emerald-400" />
            <h2 className="text-lg font-bold text-white">
              4. Strict Separation Between Editorial &amp; Ad Slots
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Payvify operates 6 clearly designated banner placements managed separately from editorial content. Sponsored placements never alter code recommendations, security warnings, fee comparisons, or citation selection.
            </p>
          </section>
        </div>

        {/* Continuous Protocol Audit & Corrections */}
        <section className="p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
          <div className="flex items-center gap-2.5">
            <RefreshCw className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">
              Protocol Upgrade Cadence &amp; Correction Policy
            </h2>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Blockchain networks, EIP specifications, and stablecoin contracts evolve continuously (for example, Circle&apos;s transition from bridged USDC.e to native USDC on Polygon and Arbitrum). Our editorial team re-audits published guides whenever:
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm text-slate-300">
            {[
              "A supported Layer-2 network updates finality rules or gas fee mechanics (e.g., EIP-4844 blob pricing)",
              "Circle or Tether migrates canonical ERC-20 contract addresses or decimal specifications",
              "OpenZeppelin, viem, or WooCommerce releases security advisories or HPOS API updates",
              "A reader or auditor reports a technical inaccuracy (verified and updated within 48 hours)",
            ].map((rule, idx) => (
              <div key={idx} className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                <span>{rule}</span>
              </div>
            ))}
          </div>
        </section>

        <FaqAccordion
          title="Editorial Standards & Review FAQs"
          items={EDITORIAL_FAQS}
        />
      </div>
    </>
  );
}
