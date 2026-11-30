"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Loader2,
  Lock,
  Power,
  Save,
  Sliders,
} from "lucide-react";
import type { PlatformSettingsRow } from "@/lib/db";
import type { NetworkKey } from "@/lib/chains";

export interface InitialOperationalPolicy {
  maintenanceCheckoutPaused: boolean;
  maintenanceMessage: string;
  chainEnabled: Record<NetworkKey, boolean>;
  platformFeeBps: number;
  promoZeroFee: boolean;
  invoiceExpiryMinutes: number;
  minInvoiceUsd: number;
  maxInvoiceUsd: number;
  confirmations: Record<NetworkKey, number>;
  /** Extra fee on white-label stores, in basis points. */
  whitelabelSurchargeBps: number;
  /** Settled volume per store after which white-label is free. */
  whitelabelFreeThresholdUsd: number;
}

const CHAIN_TOGGLE_ITEMS: Array<{ key: NetworkKey; label: string }> = [
  { key: "base", label: "Base Mainnet (USDC / USDT)" },
  { key: "polygon", label: "Polygon Mainnet (USDC / USDT)" },
  { key: "arbitrum", label: "Arbitrum One (USDC / USDT)" },
  { key: "bsc", label: "BNB Smart Chain (USDT / USDC)" },
  { key: "solana", label: "Solana Mainnet (USDC / USDT / SOL)" },
  { key: "bitcoin", label: "Bitcoin Mainnet (Native BTC)" },
  { key: "litecoin", label: "Litecoin Mainnet (Native LTC)" },
  { key: "dogecoin", label: "Dogecoin Mainnet (Native DOGE)" },
  { key: "tron", label: "TRON (USDT TRC-20 / TRX)" },
  { key: "base_sepolia", label: "Base Sepolia (Testnet)" },
];

export function AdminSettingsClient({
  initialSettings,
  initialPolicy,
}: {
  initialSettings: PlatformSettingsRow;
  initialPolicy: InitialOperationalPolicy;
}) {
  const router = useRouter();

  // Kill-Switches
  const [checkoutPaused, setCheckoutPaused] = useState(
    initialPolicy.maintenanceCheckoutPaused
  );
  const [pauseMessage, setPauseMessage] = useState(
    initialPolicy.maintenanceMessage
  );
  const [chainEnabled, setChainEnabled] = useState<Record<NetworkKey, boolean>>(
    initialPolicy.chainEnabled
  );
  const [savingKillSwitch, setSavingKillSwitch] = useState(false);

  // Protocol Fee & Invoice Policy
  const [feeBps, setFeeBps] = useState<number>(
    initialPolicy.platformFeeBps ?? Math.round(initialSettings.fee_percent * 100)
  );
  const [promoZeroFee, setPromoZeroFee] = useState<boolean>(
    initialPolicy.promoZeroFee
  );
  const [expiryMinutes, setExpiryMinutes] = useState<number>(
    initialPolicy.invoiceExpiryMinutes
  );
  const [minUsd, setMinUsd] = useState<number>(initialPolicy.minInvoiceUsd);
  const [maxUsd, setMaxUsd] = useState<number>(initialPolicy.maxInvoiceUsd);
  const [confirmations, setConfirmations] = useState<
    Record<NetworkKey, number>
  >(initialPolicy.confirmations);

  const [wlSurchargeBps, setWlSurchargeBps] = useState<number>(initialPolicy.whitelabelSurchargeBps);
  const [wlFreeThresholdUsd, setWlFreeThresholdUsd] = useState<number>(initialPolicy.whitelabelFreeThresholdUsd);

  const [stepUpPin, setStepUpPin] = useState("");
  const [stepUpCode, setStepUpCode] = useState("");
  const [savingPolicy, setSavingPolicy] = useState(false);

  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleSaveKillSwitches = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingKillSwitch(true);
    setBanner(null);

    try {
      const res = await fetch("/api/admin/system", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maintenance_checkout_paused: checkoutPaused,
          maintenance_mode: checkoutPaused,
          maintenance_message: pauseMessage,
          chain_enabled_base: chainEnabled.base,
          chain_enabled_polygon: chainEnabled.polygon,
          chain_enabled_arbitrum: chainEnabled.arbitrum,
          chain_enabled_bsc: chainEnabled.bsc,
          chain_enabled_solana: chainEnabled.solana,
          chain_enabled_bitcoin: chainEnabled.bitcoin,
          chain_enabled_litecoin: chainEnabled.litecoin,
          chain_enabled_dogecoin: chainEnabled.dogecoin,
          chain_enabled_tron: chainEnabled.tron,
          chain_enabled_base_sepolia: chainEnabled.base_sepolia,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to save operational kill-switches.",
        });
        return;
      }
      if (data.chain_enabled) {
        setChainEnabled(data.chain_enabled);
      }
      setBanner({
        type: "success",
        text: "Operational kill-switches persisted to Supabase and Runtime Config cache invalidated immediately.",
      });
      router.refresh();
    } catch {
      setBanner({
        type: "error",
        text: "Network error saving kill-switches.",
      });
    } finally {
      setSavingKillSwitch(false);
    }
  };

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    setBanner(null);

    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform_fee_bps: feeBps,
          fee_percent: feeBps / 100,
          promo_zero_fee: promoZeroFee,
          invoice_expiry_minutes: expiryMinutes,
          min_invoice_usd: minUsd,
          max_invoice_usd: maxUsd,
          whitelabel_surcharge_bps: wlSurchargeBps,
          whitelabel_free_threshold_usd: wlFreeThresholdUsd,
          confirmations_base: confirmations.base,
          confirmations_polygon: confirmations.polygon,
          confirmations_arbitrum: confirmations.arbitrum,
          confirmations_bsc: confirmations.bsc,
          confirmations_solana: confirmations.solana,
          confirmations_bitcoin: confirmations.bitcoin,
          confirmations_litecoin: confirmations.litecoin,
          confirmations_dogecoin: confirmations.dogecoin,
          confirmations_base_sepolia: confirmations.base_sepolia,
          master_pin: stepUpPin || undefined,
          two_fa_code: stepUpCode || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to save protocol fee & invoice policy.",
        });
        return;
      }

      setStepUpPin("");
      setStepUpCode("");
      setBanner({
        type: "success",
        text: "Saved Protocol Fee (BPS), Invoice Expiry, Min/Max USD Limits, and Per-Chain Confirmation Policies.",
      });
      router.refresh();
    } catch {
      setBanner({
        type: "error",
        text: "Network error saving protocol policies.",
      });
    } finally {
      setSavingPolicy(false);
    }
  };

  return (
    <div className="space-y-8">
      {banner && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-xs sm:text-sm ${
            banner.type === "success"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* 1. Global & Per-Chain Kill-Switches */}
      <form
        onSubmit={handleSaveKillSwitches}
        className="p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Power
              className={`w-5 h-5 ${
                checkoutPaused ? "text-rose-400" : "text-emerald-400"
              }`}
            />
            <div>
              <h2 className="text-xl font-bold text-white">
                Operational Kill-Switches (Global &amp; Per-Chain)
              </h2>
              <p className="text-xs text-slate-400">
                Pause new invoice creation globally or per blockchain with clean HTTP 503 responses while keeping paid receipts, <code className="font-mono">/admin</code>, <code className="font-mono">/guides</code>, and <code className="font-mono">/blog</code> 100% online.
              </p>
            </div>
          </div>

          <label
            className={`inline-flex items-center gap-2.5 px-4 py-2 rounded-xl border cursor-pointer text-xs font-bold ${
              checkoutPaused
                ? "bg-rose-950/50 border-rose-500/50 text-rose-200"
                : "bg-carbon-950 border-slate-800 text-emerald-300"
            }`}
          >
            <input
              type="checkbox"
              checked={checkoutPaused}
              onChange={(e) => setCheckoutPaused(e.target.checked)}
              className="w-4 h-4 accent-rose-500"
            />
            <span>
              {checkoutPaused
                ? "GLOBAL CHECKOUT PAUSED (HTTP 503)"
                : "Global Checkout Operational"}
            </span>
          </label>
        </div>

        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1.5">
            HTTP 503 Maintenance / Pause Message Returned to API &amp; Checkout Callers
          </label>
          <input
            type="text"
            value={pauseMessage}
            onChange={(e) => setPauseMessage(e.target.value)}
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-slate-200"
          />
        </div>

        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2.5">
            Per-Chain Invoice Creation Toggles
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {CHAIN_TOGGLE_ITEMS.map((c) => {
              const enabled = Boolean(chainEnabled[c.key]);
              return (
                <label
                  key={c.key}
                  className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer text-xs font-semibold ${
                    enabled
                      ? "bg-carbon-950 border-emerald-500/30 text-white"
                      : "bg-rose-950/25 border-rose-500/40 text-rose-200"
                  }`}
                >
                  <span>{c.label}</span>
                  <input
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) =>
                      setChainEnabled((prev) => ({
                        ...prev,
                        [c.key]: e.target.checked,
                      }))
                    }
                    className="w-4 h-4 accent-emerald-500"
                  />
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingKillSwitch}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
          >
            {savingKillSwitch ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <AlertTriangle className="w-4 h-4" />
            )}
            <span>Apply Kill-Switch Configuration</span>
          </button>
        </div>
      </form>

      {/* 2. Protocol Fee, Invoice Limits & Confirmation Policy */}
      <form
        onSubmit={handleSavePolicy}
        className="p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6"
      >
        <div className="flex items-center gap-2.5 pb-4 border-b border-slate-800">
          <Sliders className="w-5 h-5 text-emerald-400" />
          <div>
            <h2 className="text-xl font-bold text-white">
              Protocol Fee (BPS), Invoice Window &amp; Finality Confirmations
            </h2>
            <p className="text-xs text-slate-400">
              Capped cryptographically at <code className="font-mono">500 bps (5.00%)</code>. Changes apply immediately to new invoices.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
          <div className="p-5 rounded-xl bg-carbon-950 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <label
                htmlFor="admin-fee-bps"
                className="text-xs font-semibold text-slate-300"
              >
                Platform Routing Fee (<code className="font-mono">platform_fee_bps</code>)
              </label>
              <span className="text-xl font-extrabold font-mono text-emerald-400">
                {promoZeroFee
                  ? "0 bps (0.00% PROMO)"
                  : `${feeBps} bps (${(feeBps / 100).toFixed(2)}%)`}
              </span>
            </div>
            <input
              id="admin-fee-bps"
              type="range"
              min={0}
              max={500}
              step={5}
              value={feeBps}
              onChange={(e) => setFeeBps(Number(e.target.value))}
              className="w-full h-2 rounded-lg bg-slate-800 payvify-slider"
            />
            <div className="flex justify-between text-[11px] font-mono text-slate-500">
              <span>0 bps</span>
              <span>50 bps (0.50% Default)</span>
              <span>250 bps</span>
              <span>500 bps (Max)</span>
            </div>
            <p className="text-[11px] leading-relaxed text-amber-200/90 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25">
              This setting sets the fee on Solana and Bitcoin. On Base, Polygon,
              Arbitrum and BSC the fee is charged by each PayvifyRouter
              contract at the rate stored in the contract, and invoices there
              are priced with that rate. To change it, the contract owner wallet
              must call <code className="font-mono">setFeeBps</code> on each
              router. Wallets &rarr; On-Chain Inspection shows what every
              contract charges right now.
            </p>
          </div>

          <label className="p-5 rounded-xl bg-carbon-950 border border-slate-800 flex items-start gap-3 cursor-pointer">
            <input
              type="checkbox"
              checked={promoZeroFee}
              onChange={(e) => setPromoZeroFee(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-emerald-500 rounded"
            />
            <div>
              <div className="text-sm font-bold text-white">
                Activate 0% Promo Fee Override
              </div>
              <div className="text-xs text-slate-400 mt-1 leading-relaxed">
                Temporarily sets effective fee to 0 bps across all new invoices so merchants retain 100.00% of gross settlement volume.
              </div>
            </div>
          </label>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              Invoice Expiry Window (Minutes)
            </label>
            <input
              type="number"
              min={5}
              max={1440}
              required
              value={expiryMinutes}
              onChange={(e) => setExpiryMinutes(Number(e.target.value) || 30)}
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
          </div>

          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              Minimum Invoice Amount (USD)
            </label>
            <input
              type="number"
              step="0.01"
              min={0.1}
              max={100000}
              required
              value={minUsd}
              onChange={(e) => setMinUsd(Number(e.target.value) || 0.5)}
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
          </div>

          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              Maximum Invoice Amount (USD)
            </label>
            <input
              type="number"
              step="1"
              min={1}
              max={10000000}
              required
              value={maxUsd}
              onChange={(e) => setMaxUsd(Number(e.target.value) || 1000000)}
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <label htmlFor="admin-wl-bps" className="block text-xs font-semibold text-slate-300">
              White-label surcharge (basis points)
            </label>
            <input
              id="admin-wl-bps"
              type="number"
              min={0}
              max={200}
              step={5}
              required
              value={wlSurchargeBps}
              onChange={(e) => setWlSurchargeBps(Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0))))}
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Added to the fee on stores that show their own brand at checkout, until
              the store has settled the amount on the right. {wlSurchargeBps} bps ={" "}
              {(wlSurchargeBps / 100).toFixed(2)}%. It goes on the store's fee balance.
            </p>
          </div>
          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <label htmlFor="admin-wl-threshold" className="block text-xs font-semibold text-slate-300">
              White-label is free after this settled volume (USD)
            </label>
            <input
              id="admin-wl-threshold"
              type="number"
              min={0}
              max={10000000}
              step={1000}
              required
              value={wlFreeThresholdUsd}
              onChange={(e) => setWlFreeThresholdUsd(Math.max(0, Math.min(10000000, Number(e.target.value) || 0)))}
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Counted per store from its paid invoices. Set 0 to make white-label free
              for every store. Changing either value needs the Master PIN or 2FA code below.
            </p>
          </div>
        </div>

        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2.5">
            Required On-Chain Block / Slot Confirmations Per Network
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {(
              [
                ["base", "Base"],
                ["polygon", "Polygon"],
                ["arbitrum", "Arbitrum"],
                ["bsc", "BSC"],
                ["solana", "Solana"],
                ["bitcoin", "Bitcoin"],
                ["litecoin", "Litecoin"],
                ["dogecoin", "Dogecoin"],
                ["base_sepolia", "Sepolia"],
              ] as Array<[NetworkKey, string]>
            ).map(([k, label]) => (
              <div
                key={k}
                className="p-3 rounded-xl bg-carbon-950 border border-slate-800 space-y-1"
              >
                <label className="block text-[11px] font-semibold text-slate-400">
                  {label}
                </label>
                <input
                  type="number"
                  min={1}
                  max={k === "polygon" ? 128 : k === "bitcoin" ? 12 : k === "litecoin" ? 24 : k === "dogecoin" ? 60 : 64}
                  value={confirmations[k]}
                  onChange={(e) =>
                    setConfirmations((prev) => ({
                      ...prev,
                      [k]: Math.max(1, Number(e.target.value) || 1),
                    }))
                  }
                  className="w-full px-2.5 py-1.5 rounded bg-carbon-900 border border-slate-800 text-xs font-mono text-emerald-300"
                />
              </div>
            ))}
          </div>
        </div>

        {/* Step-up when fee changes */}
        <div className="p-5 rounded-xl bg-carbon-950 border border-amber-500/35 space-y-3">
          <div className="flex items-center gap-2 text-amber-300 text-xs font-bold">
            <Lock className="w-3.5 h-3.5" />
            <span>
              Step-Up Verification (Required when modifying Platform Fee BPS or Promo Mode)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <input
              type="password"
              autoComplete="off"
              value={stepUpPin}
              onChange={(e) => setStepUpPin(e.target.value)}
              placeholder="ADMIN_MASTER_PIN"
              className="px-3.5 py-2 rounded-xl bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
            <input
              type="text"
              autoComplete="one-time-code"
              value={stepUpCode}
              onChange={(e) => setStepUpCode(e.target.value)}
              placeholder="OR 6-digit 2FA / Recovery Code"
              className="px-3.5 py-2 rounded-xl bg-carbon-900 border border-slate-800 text-xs font-mono text-emerald-400"
            />
            <button
              type="submit"
              disabled={savingPolicy}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 inline-flex items-center justify-center gap-2"
            >
              {savingPolicy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>Save Fee &amp; Invoice Policy</span>
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
