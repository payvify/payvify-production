"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, CheckCircle2, ShieldCheck, Layers } from "lucide-react";
import type { TranslationDictionary } from "@/i18n/en";

type ProcessorFilter = "all" | "crypto" | "fiat";

interface ProcessorSpecColumn {
  id: string;
  name: string;
  subtitle: string;
  category: "payvify" | "fiat" | "crypto";
  fee: string;
  custody: string;
  kyc: string;
  settlement: string;
  chains: string;
  chargebacks: string;
  ops: string;
}

interface ProcessorComparisonMatrixProps {
  dict: TranslationDictionary;
  activeFeePercent?: number;
}

export function ProcessorComparisonMatrix({
  dict,
  activeFeePercent = 0.5,
}: ProcessorComparisonMatrixProps) {
  const [filter, setFilter] = useState<ProcessorFilter>("all");
  const m = dict.processorMatrix;

  const processors: ProcessorSpecColumn[] = [
    {
      id: "payvify",
      name: "Payvify",
      subtitle: "Non-Custodial Multi-Chain Router",
      category: "payvify",
      fee: `${activeFeePercent.toFixed(2)}% flat ($0/mo)`,
      custody: "100% Non-Custodial ($0.00 held)",
      kyc: "No KYC / No KYB (<60s) + Live On-Chain AML",
      settlement: "Instant (~0.4s Solana · ~2s EVM L2 · Direct BTC)",
      chains: "Base, Polygon, Arbitrum, BNB Chain, Solana, Bitcoin",
      chargebacks: "$0 Chargebacks · 0% Rolling Reserve",
      ops: "Zero-Maintenance Cloud API + 1-File WooCommerce",
    },
    {
      id: "stripe-paypal",
      name: "Stripe / PayPal",
      subtitle: "Traditional Card Gateways",
      category: "fiat",
      fee: "2.9% + $0.30 to 3.49% + $0.49 (+1.5%–4% FX)",
      custody: "Custodial Merchant Balance",
      kyc: "Mandatory Corporate KYB & Underwriting",
      settlement: "T+2 to T+7 Business Days (Bank Cutoffs)",
      chains: "Visa, Mastercard, ACH/SEPA & Card Wallets",
      chargebacks: "$15–$20 Dispute Fee + 5%–15% Rolling Holds",
      ops: "Managed SaaS API & Plugins",
    },
    {
      id: "bitpay",
      name: "BitPay",
      subtitle: "Custodial Fiat Off-Ramp Processor",
      category: "crypto",
      fee: "1.0% – 2.0% + $0.25 (Volume-Tiered)",
      custody: "Custodial (Pooled Before Daily Payout)",
      kyc: "Mandatory Corporate KYB / AML Approval",
      settlement: "Next-Business-Day Bank Wire or Batched Sweep",
      chains: "BTC, ETH, Polygon & Selected Stablecoins",
      chargebacks: "$0 Crypto Disputes · Custodial Hold Exposure",
      ops: "Managed Hosted Checkout",
    },
    {
      id: "coinbase",
      name: "Coinbase Commerce",
      subtitle: "Coinbase Business Ecosystem",
      category: "crypto",
      fee: "1.00% Standard Processing",
      custody: "Managed Account / Custodial Off-Ramp",
      kyc: "Mandatory Business KYB (Regional Limits)",
      settlement: "EVM On-Chain or Scheduled Bank Settlement",
      chains: "EVM Stablecoin Focus (No Native BTC UTXO Router)",
      chargebacks: "$0 Chargebacks · Account Eligibility Locks",
      ops: "Managed Hosted Checkout",
    },
    {
      id: "nowpayments",
      name: "NOWPayments",
      subtitle: "Deposit-Forwarding Altcoin Gateway",
      category: "crypto",
      fee: "0.5% – 1.0% (+ Auto-Conversion Spreads)",
      custody: "Intermediary Deposit Address Forwarding",
      kyc: "Streamlined Crypto · KYC on Thresholds/Fiat",
      settlement: "Deposit Confirm + Forwarding Sweep Delay",
      chains: "300+ Altcoins & Multi-Chain Tokens",
      chargebacks: "$0 Chargebacks · Custodial Sweep Dependency",
      ops: "Managed API & Store Plugins",
    },
    {
      id: "coinpayments",
      name: "CoinPayments",
      subtitle: "Hosted Multi-Coin Wallet Gateway",
      category: "crypto",
      fee: "0.5% – 1.0%+ (+ Withdrawal Network Fees)",
      custody: "Custodial Platform-Held Multi-Coin Wallet",
      kyc: "KYC / Account Verification Tiers Required",
      settlement: "Held in Hosted Balance Until Withdrawal",
      chains: "BTC, EVM & Legacy Altcoins",
      chargebacks: "$0 Chargebacks · Custodial Withdrawal Locks",
      ops: "Managed Hosted Wallet & Plugins",
    },
    {
      id: "btcpay",
      name: "BTCPay Server",
      subtitle: "Self-Hosted Open-Source Node",
      category: "crypto",
      fee: "0.00% Software Fee (+ $15–$35/mo Own VPS)",
      custody: "100% Self-Custodial (Direct to Wallet)",
      kyc: "Zero KYC / Zero Middleman",
      settlement: "Direct Bitcoin / Lightning Block Confirm",
      chains: "Bitcoin & Lightning Native (EVM/SOL via Plugins)",
      chargebacks: "$0 Chargebacks · Zero Custodial Risk",
      ops: "Self-Hosted Docker VPS + Full Node Sync Ops",
    },
  ];

  const visibleColumns = processors.filter((p) => {
    if (p.category === "payvify") return true;
    if (filter === "all") return true;
    return p.category === filter;
  });

  const criteriaRows: Array<{
    key: keyof Pick<
      ProcessorSpecColumn,
      | "fee"
      | "custody"
      | "kyc"
      | "settlement"
      | "chains"
      | "chargebacks"
      | "ops"
    >;
    label: string;
    isTabular?: boolean;
  }> = [
    { key: "fee", label: m.rowFee, isTabular: true },
    { key: "custody", label: m.rowCustody },
    { key: "kyc", label: m.rowKyc },
    { key: "settlement", label: m.rowSettlement },
    { key: "chains", label: m.rowChains },
    { key: "chargebacks", label: m.rowChargebacks },
    { key: "ops", label: m.rowOps },
  ];

  return (
    <div className="p-6 sm:p-8 rounded-3xl surface-bento space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-5">
        <div className="space-y-2.5 max-w-3xl">
          <div className="eyebrow-pill">
            <Layers className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{m.eyebrow}</span>
          </div>
          <h3
            id="processor-comparison-heading"
            className="text-2xl sm:text-3xl font-bold tracking-tight text-white"
          >
            {m.heading}
          </h3>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {m.subheading}
          </p>
        </div>

        <div
          role="group"
          aria-label={m.filterGroupLabel}
          className="inline-flex flex-wrap p-1 rounded-xl bg-carbon-950/90 border border-white/[0.08] self-start lg:self-auto"
        >
          {(
            [
              { id: "all", label: m.filterAll },
              { id: "crypto", label: m.filterCrypto },
              { id: "fiat", label: m.filterFiat },
            ] as const
          ).map((btn) => {
            const active = filter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFilter(btn.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  active
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    : "text-slate-400 hover:text-white border border-transparent"
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* WCAG 2.1 Keyboard-Scrollable Sticky Header + Sticky Row-Header Table */}
      <div
        tabIndex={0}
        role="region"
        aria-labelledby="processor-comparison-heading"
        className="table-wrapper rounded-2xl"
      >
        <table className="min-w-[54rem]">
          <thead>
            <tr>
              <th
                scope="col"
                className="sticky left-0 z-[3] bg-[#101724] min-w-[11.5rem] text-xs uppercase tracking-wider text-slate-300 border-r border-white/[0.08]"
              >
                {m.criterionCol}
              </th>
              {visibleColumns.map((col) => {
                const isPayvify = col.category === "payvify";
                return (
                  <th
                    key={col.id}
                    scope="col"
                    className={`min-w-[13.5rem] align-top ${
                      isPayvify
                        ? "bg-emerald-950/55 border-x border-emerald-500/35 text-emerald-300"
                        : "bg-[#101724] text-slate-200"
                    }`}
                  >
                    <div className="space-y-1 py-0.5">
                      <div className="flex items-center gap-1.5">
                        {isPayvify && (
                          <ShieldCheck
                            className="w-4 h-4 text-emerald-400 shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <span className="text-sm font-bold text-white">
                          {col.name}
                        </span>
                        {isPayvify && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                            {m.recommendedBadge}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-normal text-slate-400 whitespace-normal leading-snug">
                        {col.subtitle}
                      </div>
                    </div>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {criteriaRows.map((row) => (
              <tr key={row.key}>
                <th
                  scope="row"
                  className="text-xs font-semibold text-slate-200 border-r border-white/[0.08] whitespace-normal leading-snug"
                >
                  {row.label}
                </th>
                {visibleColumns.map((col) => {
                  const isPayvify = col.category === "payvify";
                  return (
                    <td
                      key={`${col.id}-${row.key}`}
                      className={`text-xs leading-relaxed align-top ${
                        row.isTabular ? "font-mono tabular-metric" : ""
                      } ${
                        isPayvify
                          ? "bg-emerald-500/[0.06] border-x border-emerald-500/25 text-emerald-100 font-medium"
                          : "text-slate-300"
                      }`}
                    >
                      <div className="flex items-start gap-1.5">
                        {isPayvify && (
                          <CheckCircle2
                            className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                        )}
                        <span>{col[row.key]}</span>
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="pt-1 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <p className="text-[11px] text-slate-400 leading-relaxed max-w-2xl">
          {m.footnote}
        </p>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/compare/payvify-vs-traditional-gateways"
            className="btn-secondary-fintech !min-h-0 px-3.5 py-2 rounded-xl text-xs"
          >
            <span>{m.ctaGateways}</span>
            <ArrowRight className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          </Link>
          <Link
            href="/compare/non-custodial-vs-custodial"
            className="btn-primary-fintech !min-h-0 px-3.5 py-2 rounded-xl text-xs"
          >
            <span>{m.ctaCustody}</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </div>
  );
}
