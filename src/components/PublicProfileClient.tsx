"use client";

import React, { useState } from "react";
import {
  ShieldCheck,
  CheckCircle2,
  DollarSign,
  ArrowRight,
  RotateCcw,
  ExternalLink,
  Loader2,
} from "lucide-react";
import Link from "next/link";
import { DEFAULT_INVOICE_NETWORK, isTestnetEnabled } from "@/lib/testnet";
import { CheckoutClient, type CheckoutInvoiceData } from "./CheckoutClient";
import {
  ALL_SUPPORTED_NETWORKS,
  type NetworkKey,
  type SupportedCurrency,
} from "@/lib/chain-constants";
import type { TranslationDictionary } from "@/i18n/en";
import { PayvifyLogo } from "./PayvifyLogo";

interface PublicProfileClientProps {
  dict: TranslationDictionary;
  freelancer: {
    username: string;
    bio: string | null;
    isVerified: boolean;
    payoutWalletPreview: string;
    hasSolanaWallet?: boolean;
    hasBitcoinWallet?: boolean;
  };
  activeFeePercent: number;
}

export function PublicProfileClient({
  dict,
  freelancer,
  activeFeePercent,
}: PublicProfileClientProps) {
  const [amount, setAmount] = useState<string>("50.00");
  const [currency, setCurrency] = useState<SupportedCurrency>("USDC");
  const [network, setNetwork] = useState<NetworkKey>(DEFAULT_INVOICE_NETWORK);
  const [note, setNote] = useState<string>("");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [activeInvoice, setActiveInvoice] =
    useState<CheckoutInvoiceData | null>(null);

  const numericAmount = Number(amount) || 0;
  const routingFee = (numericAmount * activeFeePercent) / 100;
  const netToFreelancer = Math.max(0, numericAmount - routingFee);

  const handleStartCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch(
        `/api/public/pay/${encodeURIComponent(freelancer.username)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: Number(amount),
            currency,
            network,
            note,
          }),
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Could not start checkout.");
        return;
      }

      setActiveInvoice(data.invoice as CheckoutInvoiceData);
    } catch {
      setError("Network error while initializing direct crypto checkout.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      {/* Freelancer Identity Card */}
      <div className="p-6 sm:p-8 rounded-3xl surface-card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-lg font-extrabold font-mono text-emerald-400 uppercase">
              {freelancer.username.slice(0, 2)}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-extrabold text-white">
                  @{freelancer.username}
                </h1>
                {freelancer.isVerified && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {dict.publicProfile.verifiedBadge}
                  </span>
                )}
              </div>
              <div className="text-xs font-mono text-slate-400 mt-0.5">
                Destination: {freelancer.payoutWalletPreview}
              </div>
            </div>
          </div>

          <span className="eyebrow-pill">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            {dict.publicProfile.directSettlementBadge}
          </span>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed pt-2 border-t border-white/[0.08]">
          {freelancer.bio ||
            `Pay invoices, retainers, or project milestones directly to @${freelancer.username} in USDC or USDT with instant non-custodial blockchain confirmation.`}
        </p>
      </div>

      {/* Embedded Direct Crypto Checkout Widget */}
      {activeInvoice ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => setActiveInvoice(null)}
              className="inline-flex items-center gap-1.5 text-slate-400 hover:text-white font-semibold"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Change Amount or Network
            </button>
            <a
              href={`/pay/${activeInvoice.invoice_id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-emerald-400 hover:underline"
            >
              Standalone Invoice #{activeInvoice.invoice_id}
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>

          <CheckoutClient initialInvoice={activeInvoice} dict={dict} />
        </div>
      ) : (
        <form
          onSubmit={handleStartCheckout}
          className="p-6 sm:p-8 rounded-3xl surface-bento space-y-5"
        >
          <h2 className="text-lg font-bold text-white">
            {dict.publicProfile.widgetTitle}
          </h2>

          {/* Preset Amounts */}
          <div className="grid grid-cols-5 gap-2">
            {["10.00", "25.00", "50.00", "100.00", "250.00"].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setAmount(preset)}
                className={`py-2 px-2 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                  amount === preset
                    ? "bg-emerald-500/20 border-emerald-500 text-emerald-300"
                    : "bg-carbon-950 border-slate-800 text-slate-300 hover:text-white"
                }`}
              >
                ${Number(preset)}
              </button>
            ))}
          </div>

          <div>
            <label
              htmlFor="pub-pay-amount"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              {dict.publicProfile.amountLabel} *
            </label>
            <div className="relative">
              <DollarSign
                className="w-4 h-4 text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                id="pub-pay-amount"
                type="number"
                step="0.01"
                min="0.50"
                max="1000000"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                className="w-full pl-9 pr-4 py-3 rounded-xl bg-carbon-950 border border-slate-800 text-xl font-bold font-mono text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="pub-pay-currency"
                className="block text-xs font-semibold text-slate-300 mb-1.5"
              >
                Settlement Asset
              </label>
              <select
                id="pub-pay-currency"
                value={currency}
                onChange={(e) =>
                  setCurrency(e.target.value as SupportedCurrency)
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
              >
                {(
                  ALL_SUPPORTED_NETWORKS[network]?.supportedCurrencies || [
                    "USDC",
                    "USDT",
                  ]
                ).map((sym) => (
                  <option key={sym} value={sym}>
                    {sym === "USDC"
                      ? "USDC (USD Coin)"
                      : sym === "USDT"
                        ? "USDT (Tether USD)"
                        : sym === "EURC"
                          ? "EURC (Euro Coin)"
                        : sym === "SOL"
                          ? "SOL (Native Solana)"
                          : "BTC (Native Bitcoin)"}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="pub-pay-network"
                className="block text-xs font-semibold text-slate-300 mb-1.5"
              >
                Settlement Network
              </label>
              <select
                id="pub-pay-network"
                value={network}
                onChange={(e) => {
                  const nextNet = e.target.value as NetworkKey;
                  setNetwork(nextNet);
                  const allowed =
                    ALL_SUPPORTED_NETWORKS[nextNet]?.supportedCurrencies || [
                      "USDC",
                    ];
                  if (!allowed.includes(currency)) {
                    setCurrency(allowed[0]);
                  }
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
              >
                <option value="base">Base Mainnet (~$0.004 gas)</option>
                {freelancer.hasSolanaWallet && (
                  <option value="solana">
                    Solana Mainnet (~$0.0005 fee, ~0.4s)
                  </option>
                )}
                {freelancer.hasBitcoinWallet && (
                  <option value="bitcoin">Bitcoin Mainnet (Direct UTXO)</option>
                )}
                <option value="polygon">Polygon Mainnet (~$0.008 gas)</option>
                <option value="arbitrum">Arbitrum One (~$0.01 gas)</option>
                <option value="bsc">BNB Smart Chain (BSC)</option>
                {isTestnetEnabled() && (
                  <option value="base_sepolia">
                    Base Sepolia Testnet (Sandbox)
                  </option>
                )}
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="pub-pay-note"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              {dict.publicProfile.noteLabel}
            </label>
            <input
              id="pub-pay-note"
              type="text"
              maxLength={180}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g., Invoice #204 or UI Consultation"
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          {/* Transparent 0.5% Fee Breakdown */}
          <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08] space-y-1.5 text-xs font-mono tabular-metric">
            <div className="flex justify-between text-slate-400">
              <span>Gross Payment:</span>
              <span className="text-white">
                ${numericAmount.toFixed(2)} {currency}
              </span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Platform Routing Fee ({activeFeePercent.toFixed(2)}%):</span>
              <span>${routingFee.toFixed(2)}</span>
            </div>
            <div className="flex justify-between pt-1.5 border-t border-white/[0.08] text-emerald-400 font-bold">
              <span>Net Direct to @{freelancer.username}:</span>
              <span>
                ${netToFreelancer.toFixed(2)} {currency}
              </span>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 px-5 rounded-xl text-sm btn-primary-fintech disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Initializing Non-Custodial Checkout...</span>
              </>
            ) : (
              <>
                <span>{dict.publicProfile.payNowBtn}</span>
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      )}

      <div className="flex items-center justify-center gap-2 pt-2 text-xs text-slate-400">
        <span>Routed non-custodially by</span>
        <Link href="/" className="hover:opacity-90 transition-opacity">
          <PayvifyLogo variant="full" size="sm" />
        </Link>
      </div>
    </div>
  );
}
