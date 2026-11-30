import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import {
  ShieldCheck,
  Scale,
  Cpu,
  FileSpreadsheet,
  SearchCheck,
  Lock,
  ArrowRight,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText, applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";
import { RevealOnScroll } from "@/components/RevealOnScroll";

// The page quotes the fee set in the super admin: it is rendered on each
// request, so no build reads the database.
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "No-KYC & No-KYB Non-Custodial Crypto Gateway Architecture | Automated AML Hygiene",
    description:
      "Understand why Payvify requires zero KYC or KYB onboarding as a strictly non-custodial smart contract interface while enforcing automated OFAC/exploit address screening and full on-chain tax auditability.",
    path: "/no-kyc-compliance",
    keywords: [
      "no KYC crypto payment gateway",
      "no KYB merchant stablecoin processor",
      "non-custodial payment compliance",
      "automated blockchain AML screening",
      "self-custody merchant gateway",
    ],
  });
}

const NO_KYC_FAQS = [
  {
    question:
      "Why does Payvify not require KYC or KYB document uploads at merchant signup?",
    answer:
      "Custodial payment processors collect KYC/KYB documentation because they take possession of merchant funds in accounts or wallets they control. Payvify is non-custodial software: buyers pay directly into your own EVM (0x), Solana (Base58), or Bitcoin (bc1q/bc1p) wallet address, and Payvify never holds customer or merchant funds or private keys. This describes how the product works; it is not legal advice, and the rules that apply to your own business depend on your jurisdiction and activity.",
  },
  {
    question:
      "Does No-KYC mean Payvify ignores sanctions or illicit finance risks?",
    answer:
      "No. Non-custodial architecture eliminates custodial counterparty risk, not compliance hygiene. Payvify enforces built-in automated multi-chain address screening across EVM, Solana, and Bitcoin against publicly published sanctions (such as OFAC SDN designations) and known protocol exploit addresses at both merchant wallet configuration and transaction verification, alongside strict Terms of Service prohibiting unlawful commerce and sanctioned jurisdictions.",
  },
  {
    question:
      "Can Payvify freeze, hold, or place rolling reserves on my settled revenue?",
    answer:
      "No. Settled funds are in your own wallet, which Payvify cannot access. Every invoice settles on-chain from the buyer's wallet to yours, and the router contract takes no custody of a payment and has no function to seize a merchant's funds. What Payvify can do is stop serving an account: pause new invoice creation, suspend an account that breaks the Terms, and refuse to confirm payments from sanctioned addresses.",
  },
  {
    question:
      "How do businesses handle corporate accounting and tax reporting with Payvify?",
    answer:
      "Every settled invoice records immutable on-chain transaction hashes, block timestamps, exact token amounts, payer wallet addresses, and protocol routing fees. Merchants can export structured CSV ledgers directly from /dashboard for integration with corporate ERP, bookkeeping, and tax reporting workflows.",
  },
  {
    question:
      "What happens if a sanctioned or exploit-linked wallet attempts to interact with Payvify?",
    answer:
      "When Payvify's automated AML screening engine operates in Strict Enforcement Mode (the default), sanctioned or exploit-flagged EVM, Solana, and Bitcoin addresses are blocked from being registered as merchant payout destinations (HTTP 403 AML_ADDRESS_BLOCKED) and blocked from completing API invoice verification, with every event recorded in the compliance audit log.",
  },
  {
    question:
      "Are merchants still responsible for their own local tax and business regulations?",
    answer:
      "Yes. Using non-custodial payment software removes third-party custodial underwriting bottlenecks, while each merchant remains responsible for complying with applicable commercial, consumer protection, invoicing, and tax laws in their operating jurisdiction.",
  },
];

const COMPARISON_ROWS: Array<{
  criterion: string;
  custodial: string;
  payvify: string;
}> = [
  {
    criterion: "Fund Custody & Private Keys",
    custodial: "Pooled omnibus hot wallets controlled by third party",
    payvify: "100% merchant self-custody (Hardware / Safe Multisig)",
  },
  {
    criterion: "Merchant Onboarding Time",
    custodial: "7 to 21 days manual KYB underwriting & document review",
    payvify: "Under 60 seconds — connect EVM, Solana, or Bitcoin payout wallet",
  },
  {
    criterion: "Account Freeze & Reserve Risk",
    custodial: "5%–10% rolling reserves & sudden payout holds",
    payvify: "Zero reserves — funds settle atomically per transaction",
  },
  {
    criterion: "Smart Contract Balance Exposure",
    custodial: "Honeypot balance risk on centralized exchange/gateway",
    payvify: "$0.00 stored balance between blocks across all chains",
  },
  {
    criterion: "Sanctions & Exploit Hygiene",
    custodial: "Opaque internal blacklists & retroactive account locks",
    payvify: "Transparent real-time EVM, Solana & Bitcoin AML screening",
  },
  {
    criterion: "Processing Fee Structure",
    custodial: "1.0%–2.9% + $0.30 + withdrawal sweep fees",
    payvify: "{{fee_percent,dp2}} flat atomic routing ($0 monthly, $0 sweep fee)",
  },
  {
    criterion: "Settlement Finality",
    custodial: "T+2 to T+7 business days batch payout",
    payvify: "~2 seconds direct Layer-2 block finality",
  },
  {
    criterion: "Chargeback & Dispute Liability",
    custodial: "$15–$25 dispute penalties + forced reversals (cards)",
    payvify: "Zero chargebacks — merchant-controlled voluntary refunds",
  },
  {
    criterion: "Audit & Tax Trail",
    custodial: "Proprietary internal CSVs dependent on account access",
    payvify: "Public on-chain tx hashes + instant CSV ledger export",
  },
  {
    criterion: "PII Honeypot Surface",
    custodial: "Passports, bank statements & corporate IDs stored centrally",
    payvify: "Zero identity document storage — minimal data footprint",
  },
];

export default async function NoKycCompliancePage() {
  // The fee in the comparison and the text is the one set in the super admin.
  const settingsText = await getSettingsTextValues();
  const comparisonRows = applySettingsTextDeep(COMPARISON_ROWS, settingsText);

  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: "Payvify No-KYC & No-KYB Non-Custodial Architecture & AML Screening",
          description:
            "Architectural and compliance overview explaining why non-custodial smart contract payment routing requires zero KYC/KYB custodial onboarding while maintaining automated AML sanctions screening and full on-chain auditability.",
          path: "/no-kyc-compliance",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "No-KYC & AML Architecture", path: "/no-kyc-compliance" },
        ]}
        faqs={NO_KYC_FAQS}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-14">
        {/* Hero Header */}
        <header className="space-y-5 max-w-3xl">
          <div className="eyebrow-pill">
            <Scale className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>Non-Custodial Software Boundary · Real-Time AML Hygiene</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.14]">
            Why Payvify Requires Zero KYC / KYB — And How It Stays AML-Protected
          </h1>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            Legitimate global SaaS founders, WooCommerce merchants, agencies, and independent creators shouldn&apos;t wait two weeks for banking underwriting or risk sudden rolling-reserve freezes just to accept digital dollars. Payvify eliminates custodial middlemen at the protocol layer while maintaining institutional sanctions hygiene and full accounting transparency.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/register"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
            >
              <span>Deploy Merchant Account in 60s</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href="/security"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl text-sm font-semibold bg-carbon-900 border border-slate-700 text-slate-200 hover:border-slate-500 transition-colors"
            >
              <span>Inspect Smart Contract Security</span>
            </Link>
          </div>
        </header>

        {/* Architectural Distinction: Non-Custodial Software vs Custodial Intermediary */}
        <section className="p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
          <div className="flex items-center gap-2.5 text-emerald-400 text-xs font-mono uppercase tracking-wider">
            <Cpu className="w-4 h-4" aria-hidden="true" />
            <span>Architectural Separation of Powers</span>
          </div>
          <h2 className="text-2xl font-bold text-white">
            Why Non-Custodial Routing Software Does Not Require Custodial Onboarding
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-sm text-slate-300 leading-relaxed">
            <div className="space-y-3">
              <p>
                Traditional payment processors and custodial crypto gateways collect extensive KYC/KYB dossiers because they sit <strong>inside the flow of funds</strong>: customer payments land in the processor&apos;s bank account or pooled omnibus hot wallet, where the processor holds an IOU balance on your behalf before batching withdrawals days later.
              </p>
              <p>
                That custodial design creates two structural hazards for legitimate businesses: (1) multi-week onboarding bottlenecks that lock out global founders, and (2) centralized honeypots of both pooled funds and sensitive identity documents.
              </p>
            </div>
            <div className="space-y-3">
              <p>
                <strong>Payvify never touches, pools, or controls your funds.</strong> Payvify provides deterministic invoicing APIs, EIP-681 QR generation, Multi-RPC blockchain indexing, and an immutable Solidity splitter contract (<code className="font-mono text-emerald-300">PayvifyRouter.sol</code>) that routes <strong>{applySettingsText("{{net_percent}}", settingsText)}</strong> directly from the buyer&apos;s wallet to your self-custodied address inside the same block.
              </p>
              <p>
                Because Payvify never holds private keys or customer balances at any point in time, there is no custodial account to underwrite, no reserve pool to freeze, and no centralized PII vault to breach.
              </p>
            </div>
          </div>
        </section>

        {/* 4 Pillars of Real AML & Compliance Readiness */}
        <RevealOnScroll as="section" className="space-y-6">
          <div className="max-w-3xl space-y-2">
            <div className="text-xs font-mono uppercase tracking-widest text-emerald-400">
              Enterprise Integrity Without Friction
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold text-white">
              Four Layers of Built-In AML Hygiene &amp; Audit Readiness
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Self-custody is built for sovereign legitimate commerce—never opacity. Every Payvify deployment enforces verifiable on-chain and application-layer safeguards:
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3 payvify-spotlight-card">
              <SearchCheck className="w-6 h-6 text-emerald-400" aria-hidden="true" />
              <h3 className="text-lg font-bold text-white">
                1. Automated Sanctions &amp; Exploit Screening
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Payvify&apos;s built-in <code className="font-mono text-emerald-300">aml-screening</code> engine automatically screens EVM, Solana, and Bitcoin addresses against publicly designated sanctions lists (such as OFAC SDN designations) and known bridge/protocol exploit addresses during both merchant payout wallet setup and incoming transaction verification.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3 payvify-spotlight-card">
              <ShieldCheck className="w-6 h-6 text-emerald-400" aria-hidden="true" />
              <h3 className="text-lg font-bold text-white">
                2. 100% Public On-Chain Traceability (Zero Mixing)
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {applySettingsText(
                  "Payvify supports exclusively transparent public blockchains ({{network_list}}) and their canonical assets ({{coin_list}}). Every payment produces an immutable block explorer receipt linking payer wallet, invoice digest, and merchant treasury—with zero coin-mixing or obfuscation pools.",
                  settingsText
                )}
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3 payvify-spotlight-card">
              <FileSpreadsheet className="w-6 h-6 text-emerald-400" aria-hidden="true" />
              <h3 className="text-lg font-bold text-white">
                3. Exportable Tax &amp; Corporate Accounting Ledgers
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {applySettingsText(
                  "Both Freelancer and Developer workspaces maintain a real-time ledger recording gross USD-equivalent stablecoin volume, exact {{fee_percent}} protocol routing fees, net wallet inflows, UTC timestamps, and explorer links—exportable in one click as structured CSV files for CPAs and tax filings.",
                  settingsText
                )}
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3 payvify-spotlight-card">
              <Lock className="w-6 h-6 text-emerald-400" aria-hidden="true" />
              <h3 className="text-lg font-bold text-white">
                4. Strict Terms &amp; Prohibited-Use Governance
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Our <Link href="/terms" className="text-emerald-400 underline">Terms &amp; Conditions</Link> strictly prohibit sanctioned persons, restricted jurisdictions, stolen funds, fraud, and unlawful goods. Super Admin compliance controls allow immediate API access revocation for abusive integrations—while never touching self-custodied on-chain funds.
              </p>
            </div>
          </div>
        </RevealOnScroll>

        {/* Side-by-Side Comparison Matrix */}
        <RevealOnScroll as="section" className="space-y-5">
          <div className="space-y-1.5">
            <h2
              id="compliance-comparison-heading"
              className="text-2xl sm:text-3xl font-bold text-white"
            >
              Custodial Processors vs. Payvify Non-Custodial Interface
            </h2>
            <p className="text-xs sm:text-sm text-slate-400">
              Objective architectural comparison across custody, onboarding speed, AML hygiene, and treasury control.
            </p>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="compliance-comparison-heading"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Evaluation Criterion</th>
                  <th>Custodial Gateways (KYB + Pooled Hold)</th>
                  <th>Payvify Non-Custodial Router</th>
                </tr>
              </thead>
              <tbody>
                {comparisonRows.map((row) => (
                  <tr key={row.criterion}>
                    <th scope="row" className="text-xs sm:text-sm">
                      {row.criterion}
                    </th>
                    <td
                      data-label="Custodial Gateways"
                      className="text-xs text-slate-400"
                    >
                      <span className="inline-flex items-start gap-2">
                        <XCircle
                          className="w-4 h-4 text-rose-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{row.custodial}</span>
                      </span>
                    </td>
                    <td
                      data-label="Payvify Non-Custodial"
                      className="text-xs text-emerald-200 font-medium"
                    >
                      <span className="inline-flex items-start gap-2">
                        <CheckCircle2
                          className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{row.payvify}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </RevealOnScroll>

        {/* Cross-Links Bar */}
        <section className="p-6 rounded-2xl bg-carbon-900/80 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">
              Verify Our Legal, Privacy &amp; Technical Documentation
            </h2>
            <p className="text-xs text-slate-400">
              Review our complete multilingual governance framework and REST API specifications.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-semibold">
            <Link
              href="/terms"
              className="px-3.5 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-slate-200 hover:border-emerald-500/50"
            >
              Terms &amp; Conditions
            </Link>
            <Link
              href="/privacy"
              className="px-3.5 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-slate-200 hover:border-emerald-500/50"
            >
              GDPR Privacy Policy
            </Link>
            <Link
              href="/docs"
              className="px-3.5 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-slate-200 hover:border-emerald-500/50"
            >
              REST API v1 Docs
            </Link>
            <Link
              href="/contact"
              className="px-3.5 py-2 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/25"
            >
              Compliance Inquiries
            </Link>
          </div>
        </section>

        <FaqAccordion
          title="No-KYC, Non-Custodial Boundary & AML Screening FAQs"
          items={NO_KYC_FAQS}
        />
      </div>
    </>
  );
}
