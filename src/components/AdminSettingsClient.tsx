"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Gauge,
  Loader2,
  Lock,
  Power,
  Save,
  Sliders,
} from "lucide-react";
import type { PlatformSettingsRow } from "@/lib/db";
import { ALL_SUPPORTED_NETWORKS, type NetworkKey } from "@/lib/chain-constants";
import { mergeUntouched } from "@/lib/admin-networks-view";
import { FEE_BALANCE_LIMIT_USD } from "@/lib/fee-ledger";
import {
  FEE_LIMIT_APPLIES_TO,
  FEE_LIMIT_INPUT_RANGE,
  describeDefaultFeeLimitDrop,
  feeLimitInputText,
  formatLimitUsd,
  lowersFeeLimit,
  parseFeeLimitInput,
  type DefaultFeeLimitPreview,
} from "./admin-merchants/fee-limit";
import { ActionDialog } from "./admin-merchants/ActionDialog";

export interface InitialOperationalPolicy {
  maintenanceCheckoutPaused: boolean;
  maintenanceMessage: string;
  chainEnabled: Record<NetworkKey, boolean>;
  platformFeeBps: number;
  promoZeroFee: boolean;
  invoiceExpiryMinutes: number;
  minInvoiceUsd: number;
  maxInvoiceUsd: number;
  /** Kept for callers; confirmations are edited in Networks & Coins now. */
  confirmations: Record<NetworkKey, number>;
  /** Extra fee on white-label stores, in basis points. */
  whitelabelSurchargeBps: number;
  /** Settled volume per store after which white-label is free. */
  whitelabelFreeThresholdUsd: number;
  /**
   * Platform default fee balance limit in US dollars (system_settings
   * fee_balance_limit_usd, runtime feeBalanceLimitUsd). $5 when not given.
   */
  feeBalanceLimitUsd?: number;
  /**
   * True when the saved fee_balance_limit_usd is not an amount the runtime can
   * use (it fell back to feeBalanceLimitUsd). Saving the field then rewrites it
   * even when the amount shown is unchanged, which is the repair the system
   * check asks for (feeLimitSettingIsUnusable).
   */
  feeBalanceLimitSavedUnusable?: boolean;
}

/** What the confirmation before a lower platform default shows. */
interface FeeLimitDrop {
  fromUsd: number;
  toUsd: number;
  /** Null when the accounts could not be counted. */
  preview: DefaultFeeLimitPreview | null;
}

/**
 * Counts the accounts that follow the platform default and would be at
 * `toUsd` (GET /api/admin/settings?fee_limit_preview=). Null when that fails:
 * the confirmation then says the count is not known.
 */
async function readFeeLimitDrop(toUsd: number): Promise<{ preview: DefaultFeeLimitPreview; currentUsd: number } | null> {
  try {
    const res = await fetch(`/api/admin/settings?fee_limit_preview=${encodeURIComponent(toUsd.toFixed(2))}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as {
      fee_limit_preview?: { current_limit_usd?: unknown; at_limit_now?: unknown; at_limit_after?: unknown };
    } | null;
    const p = data?.fee_limit_preview;
    if (!p || typeof p.at_limit_now !== "number" || typeof p.at_limit_after !== "number") return null;
    return {
      preview: { atLimitNow: p.at_limit_now, atLimitAfter: p.at_limit_after },
      currentUsd: typeof p.current_limit_usd === "number" ? p.current_limit_usd : Number.NaN,
    };
  } catch {
    return null;
  }
}

/** Every network with its real coins, mainnets first, then the test network. */
const TOGGLE_NETWORKS: NetworkKey[] = [
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "solana",
  "bitcoin",
  "litecoin",
  "dogecoin",
  "tron",
  "base_sepolia",
];

const CHAIN_TOGGLE_ITEMS: Array<{ key: NetworkKey; label: string; coins: string; testnet: boolean }> =
  TOGGLE_NETWORKS.map((key) => {
    const net = ALL_SUPPORTED_NETWORKS[key];
    return {
      key,
      label: net.isTestnet ? `${net.name} (testnet)` : net.name,
      coins: net.supportedCurrencies.join(" / "),
      testnet: net.isTestnet,
    };
  });

interface KillSwitchValues {
  paused: boolean;
  message: string;
  chains: Record<NetworkKey, boolean>;
}

interface PolicyValues {
  feeBps: number;
  promoZeroFee: boolean;
  expiryMinutes: number;
  minUsd: number;
  maxUsd: number;
  wlSurchargeBps: number;
  wlFreeThresholdUsd: number;
  /** The fee balance limit as typed (validated with parseFeeLimitInput before it is sent). */
  feeLimit: string;
}

function killSwitchValuesFrom(p: InitialOperationalPolicy): KillSwitchValues {
  const chains = {} as Record<NetworkKey, boolean>;
  for (const key of TOGGLE_NETWORKS) chains[key] = Boolean(p.chainEnabled?.[key]);
  return { paused: p.maintenanceCheckoutPaused, message: p.maintenanceMessage, chains };
}

function policyValuesFrom(p: InitialOperationalPolicy, settings: PlatformSettingsRow): PolicyValues {
  return {
    feeBps: p.platformFeeBps ?? Math.round(settings.fee_percent * 100),
    promoZeroFee: p.promoZeroFee,
    expiryMinutes: p.invoiceExpiryMinutes,
    minUsd: p.minInvoiceUsd,
    maxUsd: p.maxInvoiceUsd,
    wlSurchargeBps: p.whitelabelSurchargeBps,
    wlFreeThresholdUsd: p.whitelabelFreeThresholdUsd,
    feeLimit: feeLimitInputText(
      typeof p.feeBalanceLimitUsd === "number" && Number.isFinite(p.feeBalanceLimitUsd)
        ? p.feeBalanceLimitUsd
        : FEE_BALANCE_LIMIT_USD
    ),
  };
}

export function AdminSettingsClient({
  initialSettings,
  initialPolicy,
  onOpenNetworksTab,
}: {
  initialSettings: PlatformSettingsRow;
  initialPolicy: InitialOperationalPolicy;
  /** Switches the Master Control Center to Networks & Coins; without it a link is used. */
  onOpenNetworksTab?: () => void;
}) {
  const router = useRouter();

  // Kill-switches: what the server has (baseline) and what the form shows,
  // kept in one state so they always move together.
  const [ks, setKs] = useState<{ baseline: KillSwitchValues; form: KillSwitchValues }>(() => {
    const v = killSwitchValuesFrom(initialPolicy);
    return { baseline: v, form: v };
  });
  const ksBaseline = ks.baseline;
  const ksForm = ks.form;
  const setKsForm = (update: (prev: KillSwitchValues) => KillSwitchValues) =>
    setKs((prev) => ({ ...prev, form: update(prev.form) }));
  const [savingKillSwitch, setSavingKillSwitch] = useState(false);

  // Protocol fee & invoice policy, same pattern.
  const [policy, setPolicyState] = useState<{ baseline: PolicyValues; form: PolicyValues }>(() => {
    const v = policyValuesFrom(initialPolicy, initialSettings);
    return { baseline: v, form: v };
  });
  const policyBaseline = policy.baseline;
  const policyForm = policy.form;

  // Follow the server after router.refresh() (another tab may have changed a
  // value): fields the admin has not touched take the new value.
  const ksPropsKey = JSON.stringify(killSwitchValuesFrom(initialPolicy));
  useEffect(() => {
    const incoming = JSON.parse(ksPropsKey) as KillSwitchValues;
    setKs((prev) => ({ baseline: incoming, form: mergeUntouched(prev.form, prev.baseline, incoming) }));
  }, [ksPropsKey]);
  const policyPropsKey = JSON.stringify(policyValuesFrom(initialPolicy, initialSettings));
  useEffect(() => {
    const incoming = JSON.parse(policyPropsKey) as PolicyValues;
    setPolicyState((prev) => ({ baseline: incoming, form: mergeUntouched(prev.form, prev.baseline, incoming) }));
  }, [policyPropsKey]);

  const [stepUpPin, setStepUpPin] = useState("");
  const [stepUpCode, setStepUpCode] = useState("");
  const [savingPolicy, setSavingPolicy] = useState(false);

  // A saved default the runtime cannot use: the field counts as changed until
  // it is saved, so saving the amount shown replaces the unusable value.
  const savedFeeLimitUnusable = Boolean(initialPolicy.feeBalanceLimitSavedUnusable);
  const [feeLimitNeedsRepair, setFeeLimitNeedsRepair] = useState(savedFeeLimitUnusable);
  useEffect(() => {
    setFeeLimitNeedsRepair(savedFeeLimitUnusable);
  }, [savedFeeLimitUnusable]);

  // The confirmation shown before a lower platform default is saved.
  const [feeLimitDrop, setFeeLimitDrop] = useState<FeeLimitDrop | null>(null);
  const [checkingFeeLimitDrop, setCheckingFeeLimitDrop] = useState(false);

  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const changedChains = TOGGLE_NETWORKS.filter((c) => ksForm.chains[c] !== ksBaseline.chains[c]);
  const ksDirty =
    ksForm.paused !== ksBaseline.paused ||
    ksForm.message.trim() !== ksBaseline.message.trim() ||
    changedChains.length > 0;

  const handleSaveKillSwitches = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);

    // Only what the admin changed is sent: a switch left alone here can never
    // undo a change made on another tab.
    const payload: Record<string, unknown> = {};
    const described: string[] = [];
    if (ksForm.paused !== ksBaseline.paused) {
      payload.maintenance_checkout_paused = ksForm.paused;
      payload.maintenance_mode = ksForm.paused;
      described.push(ksForm.paused ? "checkout paused" : "checkout resumed");
    }
    const message = ksForm.message.trim();
    if (message !== ksBaseline.message.trim()) {
      if (message.length < 5) {
        setBanner({ type: "error", text: "The pause message must be at least 5 characters." });
        return;
      }
      payload.maintenance_message = message;
      described.push("pause message");
    }
    for (const c of changedChains) {
      payload[`chain_enabled_${c}`] = ksForm.chains[c];
      described.push(`${ALL_SUPPORTED_NETWORKS[c].shortName} ${ksForm.chains[c] ? "on" : "off"}`);
    }
    if (Object.keys(payload).length === 0) {
      setBanner({ type: "success", text: "Nothing changed, so nothing was saved." });
      return;
    }

    setSavingKillSwitch(true);
    try {
      const res = await fetch("/api/admin/system", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to save operational kill-switches.",
        });
        return;
      }
      const saved: KillSwitchValues = {
        paused: Boolean(data.maintenance_checkout_paused),
        message: typeof data.maintenance_message === "string" ? data.maintenance_message : message,
        chains: { ...ksForm.chains, ...(data.chain_enabled || {}) },
      };
      setKs({ baseline: saved, form: saved });
      setBanner({
        type: "success",
        text: `Saved: ${described.join(", ")}. New invoices follow it at once; open invoices are still verified.`,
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

  const feeChanged =
    policyForm.feeBps !== policyBaseline.feeBps || policyForm.promoZeroFee !== policyBaseline.promoZeroFee;
  const whitelabelChanged =
    policyForm.wlSurchargeBps !== policyBaseline.wlSurchargeBps ||
    policyForm.wlFreeThresholdUsd !== policyBaseline.wlFreeThresholdUsd;
  const limitsChanged =
    policyForm.expiryMinutes !== policyBaseline.expiryMinutes ||
    policyForm.minUsd !== policyBaseline.minUsd ||
    policyForm.maxUsd !== policyBaseline.maxUsd;
  // The fee balance limit is compared as an amount: "5" and "5.00" are the same limit.
  const feeLimitInput = parseFeeLimitInput(policyForm.feeLimit);
  const feeLimitBaseline = parseFeeLimitInput(policyBaseline.feeLimit);
  const feeLimitChanged =
    feeLimitNeedsRepair ||
    !feeLimitInput.ok ||
    !feeLimitBaseline.ok ||
    Math.round(feeLimitInput.value * 100) !== Math.round(feeLimitBaseline.value * 100);
  const needsStepUp = feeChanged || whitelabelChanged || feeLimitChanged;

  const handleSavePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setBanner(null);

    if (!feeChanged && !whitelabelChanged && !limitsChanged && !feeLimitChanged) {
      setBanner({ type: "success", text: "Nothing changed, so nothing was saved." });
      return;
    }
    if (policyForm.minUsd > policyForm.maxUsd) {
      setBanner({ type: "error", text: "The minimum invoice amount cannot be above the maximum." });
      return;
    }
    if (feeLimitChanged && !feeLimitInput.ok) {
      setBanner({ type: "error", text: `Fee balance limit: ${feeLimitInput.error}` });
      return;
    }
    if (needsStepUp && !stepUpPin.trim() && !stepUpCode.trim()) {
      setBanner({
        type: "error",
        text: "Changing the fee, the promotion, the white-label values or the fee balance limit needs your master PIN or a current 2FA code below.",
      });
      return;
    }

    // A lower default can pause many accounts at once: confirm it first, with
    // how many accounts that follow the default it pauses.
    if (
      feeLimitChanged &&
      feeLimitInput.ok &&
      feeLimitBaseline.ok &&
      lowersFeeLimit(feeLimitBaseline.value, feeLimitInput.value)
    ) {
      setCheckingFeeLimitDrop(true);
      const counted = await readFeeLimitDrop(feeLimitInput.value);
      setCheckingFeeLimitDrop(false);
      const fromUsd = counted && Number.isFinite(counted.currentUsd) ? counted.currentUsd : feeLimitBaseline.value;
      // The default may have changed elsewhere since this page loaded: compare with the one in force.
      if (lowersFeeLimit(fromUsd, feeLimitInput.value)) {
        setFeeLimitDrop({ fromUsd, toUsd: feeLimitInput.value, preview: counted?.preview ?? null });
        return;
      }
    }

    await submitPolicy();
  };

  const submitPolicy = async () => {
    const payload: Record<string, unknown> = {};
    if (policyForm.feeBps !== policyBaseline.feeBps) {
      payload.platform_fee_bps = policyForm.feeBps;
      payload.fee_percent = policyForm.feeBps / 100;
    }
    if (policyForm.promoZeroFee !== policyBaseline.promoZeroFee) payload.promo_zero_fee = policyForm.promoZeroFee;
    if (policyForm.expiryMinutes !== policyBaseline.expiryMinutes) payload.invoice_expiry_minutes = policyForm.expiryMinutes;
    if (policyForm.minUsd !== policyBaseline.minUsd) payload.min_invoice_usd = policyForm.minUsd;
    if (policyForm.maxUsd !== policyBaseline.maxUsd) payload.max_invoice_usd = policyForm.maxUsd;
    if (policyForm.wlSurchargeBps !== policyBaseline.wlSurchargeBps) payload.whitelabel_surcharge_bps = policyForm.wlSurchargeBps;
    if (policyForm.wlFreeThresholdUsd !== policyBaseline.wlFreeThresholdUsd) {
      payload.whitelabel_free_threshold_usd = policyForm.wlFreeThresholdUsd;
    }
    if (feeLimitChanged && feeLimitInput.ok) payload.fee_balance_limit_usd = feeLimitInput.value;
    if (stepUpPin.trim()) payload.master_pin = stepUpPin;
    if (stepUpCode.trim()) payload.two_fa_code = stepUpCode;

    setSavingPolicy(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to save protocol fee & invoice policy.",
        });
        return;
      }

      const saved: PolicyValues = {
        ...policyForm,
        promoZeroFee: data.settings ? Number(data.settings.promo_zero_fee) === 1 : policyForm.promoZeroFee,
        feeBps: typeof data.policy?.platform_fee_bps === "number" ? data.policy.platform_fee_bps : policyForm.feeBps,
        expiryMinutes:
          typeof data.policy?.invoice_expiry_minutes === "number"
            ? data.policy.invoice_expiry_minutes
            : policyForm.expiryMinutes,
        minUsd: typeof data.policy?.min_invoice_usd === "number" ? data.policy.min_invoice_usd : policyForm.minUsd,
        maxUsd: typeof data.policy?.max_invoice_usd === "number" ? data.policy.max_invoice_usd : policyForm.maxUsd,
        feeLimit:
          typeof data.policy?.fee_balance_limit_usd === "number"
            ? feeLimitInputText(data.policy.fee_balance_limit_usd)
            : policyForm.feeLimit,
      };
      setPolicyState({ baseline: saved, form: saved });
      setStepUpPin("");
      setStepUpCode("");
      if (feeLimitChanged) setFeeLimitNeedsRepair(false);
      const savedLimit = parseFeeLimitInput(saved.feeLimit);
      setBanner({
        type: "success",
        text: feeLimitChanged
          ? `Saved the fee and invoice policy. New invoices use it at once, and within 15 seconds the fee balance limit of ${
              savedLimit.ok ? formatLimitUsd(savedLimit.value) : `$${saved.feeLimit}`
            } applies to every account without a limit of its own and shows on the public pages, docs and guides.`
          : "Saved the fee and invoice policy. New invoices use it at once, and the public pages, docs and guides show the new values within 15 seconds.",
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

  const setPolicy = <K extends keyof PolicyValues>(key: K, value: PolicyValues[K]) =>
    setPolicyState((prev) => ({ ...prev, form: { ...prev.form, [key]: value } }));

  return (
    <>
      <div className="space-y-8">
        {banner && (
          <div
            role="status"
            aria-live="polite"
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
          data-tour="ops-kill-switches"
          className="p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <Power
                className={`w-5 h-5 ${
                  ksForm.paused ? "text-rose-400" : "text-emerald-400"
                }`}
              />
              <div>
                <h2 className="text-xl font-bold text-white">
                  Operational Kill-Switches (Global &amp; Per-Chain)
                </h2>
                <p className="text-xs text-slate-400">
                  Pause new invoice creation globally or per blockchain with clean HTTP 503 responses while keeping paid receipts, <code className="font-mono">/admin</code>, <code className="font-mono">/guides</code>, and <code className="font-mono">/blog</code> 100% online. Only the switches you change are saved.
                </p>
              </div>
            </div>

            <label
              className={`inline-flex items-center gap-2.5 px-4 py-2 rounded-xl border cursor-pointer text-xs font-bold ${
                ksForm.paused
                  ? "bg-rose-950/50 border-rose-500/50 text-rose-200"
                  : "bg-carbon-950 border-slate-800 text-emerald-300"
              }`}
            >
              <input
                type="checkbox"
                checked={ksForm.paused}
                onChange={(e) => setKsForm((prev) => ({ ...prev, paused: e.target.checked }))}
                className="w-4 h-4 accent-rose-500"
              />
              <span>
                {ksForm.paused
                  ? "GLOBAL CHECKOUT PAUSED (HTTP 503)"
                  : "Global Checkout Operational"}
              </span>
            </label>
          </div>

          <div>
            <label
              htmlFor="ops-pause-message"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              HTTP 503 Maintenance / Pause Message Returned to API &amp; Checkout Callers
            </label>
            <input
              id="ops-pause-message"
              type="text"
              minLength={5}
              maxLength={500}
              value={ksForm.message}
              onChange={(e) => setKsForm((prev) => ({ ...prev, message: e.target.value }))}
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-slate-200"
            />
          </div>

          <fieldset>
            <legend className="text-xs font-semibold text-slate-300 mb-2.5">
              Per-Chain Invoice Creation Toggles
            </legend>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {CHAIN_TOGGLE_ITEMS.map((c) => {
                const enabled = Boolean(ksForm.chains[c.key]);
                const changed = enabled !== Boolean(ksBaseline.chains[c.key]);
                return (
                  <label
                    key={c.key}
                    className={`p-3.5 rounded-xl border flex items-center justify-between gap-2 cursor-pointer text-xs font-semibold ${
                      enabled
                        ? "bg-carbon-950 border-emerald-500/30 text-white"
                        : "bg-rose-950/25 border-rose-500/40 text-rose-200"
                    } ${changed ? "ring-1 ring-amber-400/60" : ""}`}
                  >
                    <span className="min-w-0">
                      <span className="block">{c.label}</span>
                      <span className="block mt-0.5 text-[11px] font-mono font-normal text-slate-400">
                        {c.coins}
                      </span>
                      {c.testnet && (
                        <span className="block mt-0.5 text-[11px] font-normal text-slate-400">
                          payvify.io refuses testnet invoices whatever this switch says.
                        </span>
                      )}
                      {changed && (
                        <span className="block mt-0.5 text-[11px] font-normal text-amber-300">
                          Not saved yet
                        </span>
                      )}
                    </span>
                    <input
                      type="checkbox"
                      checked={enabled}
                      onChange={(e) =>
                        setKsForm((prev) => ({
                          ...prev,
                          chains: { ...prev.chains, [c.key]: e.target.checked },
                        }))
                      }
                      className="w-4 h-4 accent-emerald-500 shrink-0"
                    />
                  </label>
                );
              })}
            </div>
            <p className="mt-2.5 text-[11px] text-slate-500 leading-relaxed">
              Single coins (for example TRX on TRON) and per-coin limits are switched in Networks &amp; Coins. The
              counts of networks, coins and network and coin pairs on the public pages, the docs and the guides
              include only what is switched on.
            </p>
          </fieldset>

          <div className="flex flex-wrap items-center justify-end gap-3">
            {ksDirty && <span className="text-[11px] text-amber-300">Unsaved changes</span>}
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

        {/* 2. Protocol Fee, Invoice Limits */}
        <form
          onSubmit={handleSavePolicy}
          className="p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6"
        >
          <div className="flex items-center gap-2.5 pb-4 border-b border-slate-800">
            <Sliders className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-xl font-bold text-white">
                Protocol Fee (BPS) &amp; Invoice Window
              </h2>
              <p className="text-xs text-slate-400">
                Capped at <code className="font-mono">500 bps (5.00%)</code>. Changes apply immediately to new invoices.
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
                  {policyForm.promoZeroFee
                    ? "0 bps (0.00% PROMO)"
                    : `${policyForm.feeBps} bps (${(policyForm.feeBps / 100).toFixed(2)}%)`}
                </span>
              </div>
              <input
                id="admin-fee-bps"
                type="range"
                min={0}
                max={500}
                step={5}
                value={policyForm.feeBps}
                onChange={(e) => setPolicy("feeBps", Number(e.target.value))}
                className="w-full h-2 rounded-lg bg-slate-800 payvify-slider"
              />
              <div className="flex justify-between text-[11px] font-mono text-slate-500">
                <span>0 bps</span>
                <span>50 bps (0.50% Default)</span>
                <span>250 bps</span>
                <span>500 bps (Max)</span>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-200/90 p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/25">
                The fee applies to every payment. On Base, Polygon, Arbitrum and
                BNB Smart Chain, USDC and USDT go through the PayvifyRouter
                contract, which splits the payment at the rate stored in the
                contract; invoices through a router are priced with that rate,
                and changing it needs the contract owner wallet to call{" "}
                <code className="font-mono">setFeeBps</code> on each router
                (Wallets &amp; Contracts shows what every contract charges). On
                Solana, once a Solana fee wallet is set, the checkout adds a
                second transfer of the fee to it at this rate. On Bitcoin,
                Litecoin, Dogecoin and TRON, for native ETH, POL and BNB, and for
                direct transfers the merchant receives the whole amount and the
                fee at this rate goes on the merchant&apos;s fee balance.
              </p>
              <p className="text-[11px] leading-relaxed text-slate-400">
                The public pages, the docs, the guides and the blog quote this
                rate, also while the 0% promotion is on, so keep the routers at
                the same rate; the welcome email states the fee in force. A new
                rate shows there within 15 seconds, with no deploy.
              </p>
            </div>

            <label className="p-5 rounded-xl bg-carbon-950 border border-slate-800 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={policyForm.promoZeroFee}
                onChange={(e) => setPolicy("promoZeroFee", e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-emerald-500 rounded"
              />
              <div>
                <div className="text-sm font-bold text-white">
                  Activate 0% Promo Fee Override
                </div>
                <div className="text-xs text-slate-400 mt-1 leading-relaxed">
                  Sets the fee to 0 for new invoices on every network, so merchants keep the whole amount and nothing goes on their fee balance. Router contracts keep their own stored rate; while the promotion is on, invoices skip the router.
                </div>
              </div>
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
              <label htmlFor="ops-expiry" className="block text-xs font-semibold text-slate-300">
                Invoice Expiry Window (Minutes)
              </label>
              <input
                id="ops-expiry"
                type="number"
                min={5}
                max={1440}
                required
                value={policyForm.expiryMinutes}
                onChange={(e) => setPolicy("expiryMinutes", Number(e.target.value) || 30)}
                className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
              />
            </div>

            <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
              <label htmlFor="ops-min-usd" className="block text-xs font-semibold text-slate-300">
                Minimum Invoice Amount (USD)
              </label>
              <input
                id="ops-min-usd"
                type="number"
                step="0.01"
                min={0.1}
                max={100000}
                required
                value={policyForm.minUsd}
                onChange={(e) => setPolicy("minUsd", Number(e.target.value) || 0.5)}
                className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
              />
            </div>

            <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
              <label htmlFor="ops-max-usd" className="block text-xs font-semibold text-slate-300">
                Maximum Invoice Amount (USD)
              </label>
              <input
                id="ops-max-usd"
                type="number"
                step="1"
                min={1}
                max={10000000}
                required
                value={policyForm.maxUsd}
                onChange={(e) => setPolicy("maxUsd", Number(e.target.value) || 1000000)}
                className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <p className="md:col-span-3 text-[11px] text-slate-500 leading-relaxed">
              Limits per coin, set in Networks &amp; Coins, can only narrow this range: an invoice must fit both. A coin
              whose own limits end up outside the new range is flagged there. The public pages, the docs and the guides
              quote the invoice window and these limits and show a new value on their own within 15 seconds.
            </p>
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
                value={policyForm.wlSurchargeBps}
                onChange={(e) =>
                  setPolicy("wlSurchargeBps", Math.max(0, Math.min(200, Math.round(Number(e.target.value) || 0))))
                }
                className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
              />
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Added to the fee on stores that show their own brand at checkout, until
                the store has settled the amount on the right. {policyForm.wlSurchargeBps} bps ={" "}
                {(policyForm.wlSurchargeBps / 100).toFixed(2)}%. It goes on the store's fee balance.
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
                value={policyForm.wlFreeThresholdUsd}
                onChange={(e) =>
                  setPolicy("wlFreeThresholdUsd", Math.max(0, Math.min(10000000, Number(e.target.value) || 0)))
                }
                className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
              />
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Counted per store from its paid invoices. Set 0 to make white-label free
                for every store. Changing either value needs the Master PIN or 2FA code below.
                The public pages, the docs and the guides quote both values and show a new
                value on their own within 15 seconds.
              </p>
            </div>
          </div>

          <div
            data-tour="ops-fee-balance-limit"
            className={`p-4 rounded-xl bg-carbon-950 border grid grid-cols-1 md:grid-cols-[minmax(0,15rem)_1fr] gap-4 ${
              feeLimitChanged ? "border-amber-500/40" : "border-slate-800"
            }`}
          >
            <div className="space-y-1.5">
              <label htmlFor="admin-fee-limit" className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
                <Gauge className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                Fee balance limit (USD)
              </label>
              <input
                id="admin-fee-limit"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                required
                value={policyForm.feeLimit}
                onChange={(e) => setPolicy("feeLimit", e.target.value)}
                aria-invalid={feeLimitInput.ok ? undefined : true}
                aria-describedby={`admin-fee-limit-note${feeLimitNeedsRepair ? " admin-fee-limit-repair" : ""} admin-fee-limit-help`}
                className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
              />
              <p
                id="admin-fee-limit-note"
                className={`text-[11px] ${feeLimitInput.ok ? "text-slate-500" : "text-rose-300"}`}
                aria-live="polite"
              >
                {feeLimitInput.ok
                  ? `From ${FEE_LIMIT_INPUT_RANGE}. Built-in default: $${FEE_BALANCE_LIMIT_USD}.`
                  : feeLimitInput.error}
              </p>
              {feeLimitNeedsRepair ? (
                <p id="admin-fee-limit-repair" className="text-[11px] text-amber-300">
                  The saved value is not a limit Payvify can use, so{" "}
                  {feeLimitBaseline.ok ? formatLimitUsd(feeLimitBaseline.value) : "the built-in default"} applies. Save
                  to store the amount shown.
                </p>
              ) : null}
            </div>
            <div id="admin-fee-limit-help" className="text-[11px] text-slate-400 leading-relaxed space-y-1.5">
              <p>
                Payments whose fee cannot be taken on-chain (Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL and
                BNB, and direct transfers) add the fee to the merchant&apos;s fee balance. When an account&apos;s balance
                reaches this limit, those payment methods pause for that account until the balance is paid, and so
                does its white-label branding; USDC and USDT through the router keep working. A new value applies
                within 15 seconds, in both directions, to {FEE_LIMIT_APPLIES_TO}. Lowering it asks you to confirm and
                says how many accounts it pauses.
              </p>
              <p>
                A custom limit set on a merchant&apos;s profile (Merchants, then the account&apos;s Fee ledger section)
                overrides this default for that account. The public pages, the docs, the integration guides, the
                guides and the blog quote this default and show a new value on their own within 15 seconds, with no
                deploy. The welcome email new merchants receive states it too. Changing it needs the Master PIN or 2FA
                code below.
              </p>
            </div>
          </div>

          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <p className="text-xs text-slate-300 leading-relaxed">
              Confirmations per network are set in <strong className="text-white">Networks &amp; Coins</strong>,
              on each network&apos;s card, with step-up verification.
            </p>
            {onOpenNetworksTab ? (
              <button
                type="button"
                onClick={onOpenNetworksTab}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300 shrink-0"
              >
                <span>Open Networks &amp; Coins</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <a
                href="/admin?tab=networks"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300 shrink-0"
              >
                <span>Open Networks &amp; Coins</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </a>
            )}
          </div>

          {/* Step-up for the fee and white-label values */}
          <div className="p-5 rounded-xl bg-carbon-950 border border-amber-500/35 space-y-3">
            <div className="flex items-center gap-2 text-amber-300 text-xs font-bold">
              <Lock className="w-3.5 h-3.5" />
              <span>
                Step-up verification: needed to change the platform fee, the 0% promotion, the white-label surcharge and threshold, or the fee balance limit. Expiry and invoice limits save without it.
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input
                type="password"
                autoComplete="off"
                aria-label="Master PIN"
                value={stepUpPin}
                onChange={(e) => setStepUpPin(e.target.value)}
                placeholder="ADMIN_MASTER_PIN"
                className="px-3.5 py-2 rounded-xl bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
              />
              <input
                type="text"
                autoComplete="one-time-code"
                aria-label="2FA or recovery code"
                value={stepUpCode}
                onChange={(e) => setStepUpCode(e.target.value)}
                placeholder="OR 6-digit 2FA / Recovery Code"
                className="px-3.5 py-2 rounded-xl bg-carbon-900 border border-slate-800 text-xs font-mono text-emerald-400"
              />
              <button
                type="submit"
                disabled={savingPolicy || checkingFeeLimitDrop}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                {savingPolicy || checkingFeeLimitDrop ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Save className="w-4 h-4" />
                )}
                <span>Save Fee &amp; Invoice Policy</span>
              </button>
            </div>
            {needsStepUp && (
              <p className="text-[11px] text-amber-200/90">
                Your change includes the fee, the white-label values or the fee balance limit: enter the master PIN or a
                2FA code before saving.
              </p>
            )}
          </div>
        </form>
      </div>

      {/* Outside the forms above: the dialog has its own form, and forms cannot nest. */}
      {feeLimitDrop ? (
        <ActionDialog
          title={`Lower the fee balance limit to ${formatLimitUsd(feeLimitDrop.toUsd)}?`}
          tone="warning"
          confirmLabel="Lower the limit"
          busy={savingPolicy}
          onCancel={() => setFeeLimitDrop(null)}
          onConfirm={() => {
            setFeeLimitDrop(null);
            void submitPolicy();
          }}
        >
          <p>
            The platform default goes from {formatLimitUsd(feeLimitDrop.fromUsd)} to{" "}
            {formatLimitUsd(feeLimitDrop.toUsd)} for every account without a limit of its own. Accounts with their own
            limit keep it.
          </p>
          <p>
            {describeDefaultFeeLimitDrop({
              currentLimitUsd: feeLimitDrop.fromUsd,
              proposedLimitUsd: feeLimitDrop.toUsd,
              preview: feeLimitDrop.preview,
            })}
          </p>
          {feeChanged || whitelabelChanged || limitsChanged ? (
            <p>Your other changes to the fee and invoice policy are saved with it.</p>
          ) : null}
        </ActionDialog>
      ) : null}
    </>
  );
}
