"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  Copy,
  Check,
  ExternalLink,
  ShieldCheck,
  Users,
  Wallet,
  Loader2,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
} from "lucide-react";
import {
  ALL_SUPPORTED_NETWORKS,
  getExplorerTxUrl,
  type NetworkKey,
} from "@/lib/chain-constants";
import {
  isValidEvmAddressFormat,
  isValidSolanaAddress,
} from "@/lib/address-validation";
import type {
  AffiliatePayoutChain,
  AffiliatePayoutToken,
} from "@/lib/db";
import type { MerchantAffiliateDashboardView } from "@/lib/affiliates";
import type { TranslationDictionary } from "@/i18n/en";

const PAYOUT_CHAINS: Array<{ id: AffiliatePayoutChain; label: string }> = [
  { id: "base", label: "Base Mainnet (EVM)" },
  { id: "polygon", label: "Polygon Mainnet (EVM)" },
  { id: "arbitrum", label: "Arbitrum One (EVM)" },
  { id: "bsc", label: "BNB Smart Chain (BEP-20)" },
  { id: "solana", label: "Solana Mainnet (SPL)" },
];

export function AffiliateDashboardPanel({
  dict,
  initialData,
  appBaseUrl,
}: {
  dict: TranslationDictionary;
  initialData: MerchantAffiliateDashboardView;
  appBaseUrl: string;
}) {
  const t = dict.affiliates;
  const [data, setData] = useState<MerchantAffiliateDashboardView>(initialData);
  const [copiedType, setCopiedType] = useState<"home" | "register" | null>(
    null
  );

  const [chain, setChain] = useState<AffiliatePayoutChain>(
    initialData.payoutChain
  );
  const [token, setToken] = useState<AffiliatePayoutToken>(
    initialData.payoutToken
  );
  const [address, setAddress] = useState<string>(initialData.payoutAddress);
  const [addressTouched, setAddressTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  // Accounts with 2FA confirm a new payout address with a wallet-lock code.
  const [walletOtp, setWalletOtp] = useState("");
  const [needsWalletOtp, setNeedsWalletOtp] = useState(false);
  const requestWalletOtp = async () => {
    try {
      const res = await fetch("/api/merchant/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_wallet_lock_otp" }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) setSaveMessage(json.message || "Code sent.");
      else setSaveError(json.error || "The code could not be sent.");
    } catch {
      setSaveError("Network error: the code was not sent.");
    }
  };

  const baseOrigin = appBaseUrl.replace(/\/$/, "");
  const homeRefUrl = `${baseOrigin}/?ref=${data.referralCode}`;
  const registerRefUrl = `${baseOrigin}/register?ref=${data.referralCode}`;

  const handleCopy = async (text: string, kind: "home" | "register") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      setTimeout(() => setCopiedType(null), 2200);
    } catch {
      // Ignore clipboard unavailability
    }
  };

  const isClientAddressValid =
    !address.trim() ||
    (chain === "solana"
      ? isValidSolanaAddress(address.trim())
      : isValidEvmAddressFormat(address.trim()));

  const handleSavePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddressTouched(true);
    setSaveMessage(null);
    setSaveError(null);

    if (!isClientAddressValid) {
      setSaveError(
        chain === "solana"
          ? "Enter a valid Solana Base58 payout address."
          : "Enter a valid 0x EVM payout address."
      );
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/merchant/affiliates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          payout_chain: chain,
          payout_token: token,
          payout_address: address.trim(),
          wallet_lock_otp: walletOtp.trim() || undefined,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.requires_wallet_otp) setNeedsWalletOtp(true);
        setSaveError(json.error || "Failed to update payout configuration.");
        return;
      }
      setWalletOtp("");
      setNeedsWalletOtp(false);
      if (json.affiliate) {
        setData(json.affiliate);
        setAddress(json.affiliate.payoutAddress || "");
      }
      setSaveMessage(t.savedSuccess);
    } catch {
      setSaveError("Network error while saving affiliate payout settings.");
    } finally {
      setSaving(false);
    }
  };

  const progressRatio = Math.min(
    100,
    Math.round((data.unpaidBalanceUsd / Math.max(1, data.minPayoutUsd)) * 100)
  );
  const isThresholdMet = data.unpaidBalanceUsd >= data.minPayoutUsd;

  return (
    <div className="space-y-8">
      {/* Top Referral Links & Program Overview */}
      <section data-tour="aff-links" className="p-6 sm:p-7 rounded-3xl surface-bento space-y-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="eyebrow-pill">
              <Users className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>
                {data.isVipOverride
                  ? `VIP ${data.activeSharePct}% Revenue Share`
                  : `${data.activeSharePct}% Protocol Revenue Share`}
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-bold text-white">
              {t.panelHeading}
            </h2>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {t.panelSubheading}
            </p>
          </div>

          <Link
            href="/affiliates"
            className="btn-secondary-fintech !min-h-0 px-4 py-2 rounded-xl text-xs self-start lg:self-auto"
          >
            <span>{t.programTermsLink}</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08] space-y-2">
            <div className="text-xs font-semibold text-slate-300">
              {t.landingLinkLabel}
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 rounded-xl bg-carbon-900 border border-slate-800 font-mono text-xs text-emerald-300 truncate select-all">
                {homeRefUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(homeRefUrl, "home")}
                className="btn-secondary-fintech !min-h-0 px-3 py-2 rounded-xl text-xs shrink-0"
              >
                {copiedType === "home" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span>{dict.checkout.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.copyLinkBtn}</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08] space-y-2">
            <div className="text-xs font-semibold text-slate-300">
              {t.directSignupLinkLabel}
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-3 py-2 rounded-xl bg-carbon-900 border border-slate-800 font-mono text-xs text-cyan-300 truncate select-all">
                {registerRefUrl}
              </code>
              <button
                type="button"
                onClick={() => handleCopy(registerRefUrl, "register")}
                className="btn-secondary-fintech !min-h-0 px-3 py-2 rounded-xl text-xs shrink-0"
              >
                {copiedType === "register" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                    <span>{dict.checkout.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t.copyLinkBtn}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Real-Time Telemetry Strip */}
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3.5">
          <div className="p-4 rounded-2xl surface-card">
            <div className="text-xs text-slate-400">{t.statClicks}</div>
            <div className="text-2xl font-extrabold font-mono tabular-metric text-white mt-1">
              {data.totalClicks.toLocaleString("en-US")}
            </div>
          </div>
          <div className="p-4 rounded-2xl surface-card">
            <div className="text-xs text-slate-400">{t.statMerchants}</div>
            <div className="text-2xl font-extrabold font-mono tabular-metric text-white mt-1">
              {data.referredMerchantsCount.toLocaleString("en-US")}
            </div>
          </div>
          <div className="p-4 rounded-2xl surface-card">
            <div className="text-xs text-slate-400">{t.statShareRate}</div>
            <div className="flex items-center gap-2 mt-1">
              <span className="text-2xl font-extrabold font-mono tabular-metric text-emerald-400">
                {data.activeSharePct}%
              </span>
              {data.isVipOverride && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                  VIP
                </span>
              )}
            </div>
          </div>
          <div className="p-4 rounded-2xl surface-card">
            <div className="text-xs text-slate-400">{t.statUnpaid}</div>
            <div className="text-2xl font-extrabold font-mono tabular-metric text-emerald-300 mt-1">
              ${data.unpaidBalanceUsd.toFixed(2)}
            </div>
          </div>
          <div className="p-4 rounded-2xl surface-card col-span-2 lg:col-span-1">
            <div className="text-xs text-slate-400">{t.statLifetime}</div>
            <div className="text-2xl font-extrabold font-mono tabular-metric text-cyan-300 mt-1">
              ${data.lifetimeEarnedUsd.toFixed(2)}
            </div>
          </div>
        </div>

        {/* Native <progress> toward $10.00 Minimum Payout Threshold */}
        <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <label
              htmlFor="affiliate-threshold-progress"
              className="font-semibold text-slate-200"
            >
              {t.thresholdLabel}:{" "}
              <span className="font-mono tabular-metric text-emerald-300">
                ${data.unpaidBalanceUsd.toFixed(2)} / $
                {data.minPayoutUsd.toFixed(2)} USD
              </span>
            </label>
            <span
              role="status"
              className={`px-2.5 py-0.5 rounded-full font-mono text-[11px] font-semibold ${
                isThresholdMet
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "bg-carbon-900 text-slate-400 border border-slate-800"
              }`}
            >
              {isThresholdMet ? t.thresholdReadyBadge : `${progressRatio}%`}
            </span>
          </div>
          <progress
            id="affiliate-threshold-progress"
            className="payvify-progress w-full h-2.5 block"
            value={Math.min(data.unpaidBalanceUsd, data.minPayoutUsd)}
            max={data.minPayoutUsd}
          />
        </div>
      </section>

      {/* Preferred Non-Custodial Payout Configuration */}
      <section data-tour="aff-payout" className="p-6 sm:p-7 rounded-3xl surface-card space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
            <Wallet className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          </div>
          <div>
            <h3 className="text-lg font-bold text-white">
              {t.payoutSettingsTitle}
            </h3>
            <p className="text-xs text-slate-400">{t.payoutSettingsDesc}</p>
          </div>
        </div>

        <form onSubmit={handleSavePayout} className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="aff-payout-chain"
                className="block text-xs font-semibold text-slate-300 mb-1.5"
              >
                {t.payoutNetworkLabel}
              </label>
              <select
                id="aff-payout-chain"
                value={chain}
                onChange={(e) => {
                  setChain(e.target.value as AffiliatePayoutChain);
                  setSaveMessage(null);
                  setSaveError(null);
                }}
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs sm:text-sm text-white focus:outline-none focus:border-emerald-500"
              >
                {PAYOUT_CHAINS.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="aff-payout-token"
                className="block text-xs font-semibold text-slate-300 mb-1.5"
              >
                {t.payoutAssetLabel}
              </label>
              <select
                id="aff-payout-token"
                value={token}
                onChange={(e) =>
                  setToken(e.target.value as AffiliatePayoutToken)
                }
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs sm:text-sm text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="USDC">USDC (USD Coin)</option>
                <option value="USDT">USDT (Tether USD)</option>
              </select>
            </div>

            <div>
              <label
                htmlFor="aff-payout-address"
                className="block text-xs font-semibold text-slate-300 mb-1"
              >
                {t.payoutAddressLabel}
              </label>
              <div className="text-[11px] text-slate-400 mb-1">
                {chain === "solana"
                  ? "Format: Base58 Solana wallet (32-44 chars, case-sensitive)"
                  : "Format: 0x EVM self-custody wallet (42 chars)"}
              </div>
              <input
                id="aff-payout-address"
                type="text"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                aria-invalid={addressTouched && !isClientAddressValid}
                value={address}
                onBlur={() => setAddressTouched(true)}
                onChange={(e) => {
                  setAddress(e.target.value);
                  setSaveMessage(null);
                  setSaveError(null);
                }}
                placeholder={
                  chain === "solana"
                    ? "4Nd1mBQtrMJVYVfKf2PJy9NZUZdTAsp7D4xWLs4gDB4T"
                    : "0x71C7656EC7ab88b098defB751B7401B5f6d8976F"
                }
                className={`w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border text-xs font-mono text-white placeholder:text-slate-600 focus:outline-none ${
                  addressTouched && !isClientAddressValid
                    ? "border-rose-500"
                    : "border-slate-800 focus:border-emerald-500"
                }`}
              />
            </div>
          </div>

          {needsWalletOtp && (
            <div className="p-3 rounded-xl bg-carbon-950 border border-amber-500/40 space-y-2">
              <label htmlFor="aff-wallet-otp" className="block text-xs font-semibold text-amber-200">
                Wallet-lock code (sent to your 2FA channel)
              </label>
              <div className="flex gap-2">
                <input
                  id="aff-wallet-otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  value={walletOtp}
                  onChange={(e) => setWalletOtp(e.target.value)}
                  className="flex-1 px-3 py-2 rounded-lg bg-carbon-900 border border-slate-700 text-sm font-mono text-white"
                />
                <button
                  type="button"
                  onClick={requestWalletOtp}
                  className="px-3 py-2 rounded-lg bg-carbon-800 border border-slate-700 text-xs font-semibold text-slate-200"
                >
                  Send code
                </button>
              </div>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" aria-hidden="true" />
              <span>{saveError}</span>
            </div>
          )}

          {saveMessage && (
            <div
              role="status"
              className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200 flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>{saveMessage}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="inline-flex items-center gap-1.5 text-xs text-slate-400">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
              <span>
                Screened automatically via real-time multi-chain AML checks.
              </span>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="btn-primary-fintech !min-h-0 px-5 py-2.5 rounded-xl text-xs"
            >
              {saving ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Saving...</span>
                </>
              ) : (
                <span>{t.savePayoutBtn}</span>
              )}
            </button>
          </div>
        </form>
      </section>

      {/* Commission Ledger & Payout History */}
      <div data-tour="aff-ledger" className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="space-y-3">
          <h3
            id="aff-commission-ledger-heading"
            className="text-base font-bold text-white"
          >
            {t.commissionLedgerHeading}
          </h3>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="aff-commission-ledger-heading"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Date &amp; Merchant</th>
                  <th>Rail</th>
                  <th>Settled USD</th>
                  <th>Earned USD</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {data.commissions.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="text-center text-xs text-slate-400 py-8"
                    >
                      {t.emptyCommissions}
                    </td>
                  </tr>
                ) : (
                  data.commissions.map((c) => (
                    <tr key={c.id}>
                      <th scope="row" className="text-xs">
                        <div className="font-mono text-white">
                          {c.anonymized_merchant}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {new Date(c.created_at).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </div>
                      </th>
                      <td data-label="Rail" className="font-mono text-xs uppercase">
                        {ALL_SUPPORTED_NETWORKS[c.chain as NetworkKey]
                          ?.shortName || c.chain}{" "}
                        · {c.token}
                      </td>
                      <td
                        data-label="Settled USD"
                        className="font-mono tabular-metric text-xs text-slate-300"
                      >
                        ${c.invoice_usd_amount.toFixed(2)}
                      </td>
                      <td
                        data-label="Earned USD"
                        className="font-mono tabular-metric text-xs font-bold text-emerald-400"
                      >
                        +${c.commission_usd.toFixed(4)}
                      </td>
                      <td data-label="Status" className="text-xs">
                        <span
                          className={`px-2 py-0.5 rounded-full font-mono text-[10px] font-semibold uppercase ${
                            c.status === "paid"
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                              : "bg-amber-500/15 text-amber-300 border border-amber-500/35"
                          }`}
                        >
                          {c.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-3">
          <h3
            id="aff-payout-history-heading"
            className="text-base font-bold text-white"
          >
            {t.payoutHistoryHeading}
          </h3>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="aff-payout-history-heading"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Network</th>
                  <th>TX Receipt</th>
                </tr>
              </thead>
              <tbody>
                {data.payouts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="text-center text-xs text-slate-400 py-8"
                    >
                      {t.emptyPayouts}
                    </td>
                  </tr>
                ) : (
                  data.payouts.map((p) => {
                    const explorerHref = getExplorerTxUrl(
                      p.payout_chain as NetworkKey,
                      p.tx_hash
                    );
                    return (
                      <tr key={p.id}>
                        <th scope="row" className="text-xs font-mono">
                          {new Date(p.created_at).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}
                        </th>
                        <td
                          data-label="Amount"
                          className="font-mono tabular-metric text-xs font-bold text-emerald-400"
                        >
                          ${p.amount_usd.toFixed(2)} {p.payout_token}
                        </td>
                        <td
                          data-label="Network"
                          className="font-mono text-xs uppercase text-slate-300"
                        >
                          {p.payout_chain}
                        </td>
                        <td data-label="Receipt" className="font-mono text-xs">
                          <a
                            href={explorerHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                          >
                            <span>
                              {p.tx_hash.slice(0, 8)}...{p.tx_hash.slice(-6)}
                            </span>
                            <ExternalLink
                              className="w-3 h-3"
                              aria-hidden="true"
                            />
                          </a>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
