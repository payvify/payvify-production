"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import type { InvoiceRow, MerchantRow } from "@/lib/db";
import { DEFAULT_INVOICE_NETWORK } from "@/lib/testnet";
import type { TranslationDictionary } from "@/i18n/en";
import {
  UI_PREFS_STORAGE_KEY,
  useCookieConsent,
} from "./CookieConsentProvider";

type SafeStore = Omit<
  MerchantRow,
  "api_key_hash" | "api_key_encrypted" | "webhook_secret_encrypted"
>;

interface OnboardingChecklistProps {
  dict: TranslationDictionary;
  user: {
    id: string;
    username: string;
    default_payout_wallet: string;
    bio: string | null;
  };
  stores: SafeStore[];
  invoices: InvoiceRow[];
}

export function OnboardingChecklist({
  dict,
  user,
  stores,
  invoices,
}: OnboardingChecklistProps) {
  const router = useRouter();
  const { consent } = useCookieConsent();

  // Compute live 4-step readiness directly from real PostgreSQL state
  const step1Done = Boolean(user.id && user.username);
  const step2Done =
    Boolean(
      user.default_payout_wallet &&
        user.default_payout_wallet.startsWith("0x") &&
        user.default_payout_wallet.length === 42
    ) ||
    stores.some(
      (s) => s.wallet_base?.startsWith("0x") && s.wallet_base.length === 42
    );
  const step3Done =
    invoices.length > 0 ||
    Boolean(user.bio && user.bio.trim().length > 0) ||
    stores.length > 1 ||
    stores.some((s) => Boolean(s.callback_url?.trim() || s.website_url?.trim()));
  const step4Done = invoices.some((inv) => inv.status === "paid");

  const steps = [
    {
      num: 1,
      done: step1Done,
      title: dict.onboardingChecklist.step1Title,
      desc: dict.onboardingChecklist.step1Desc,
    },
    {
      num: 2,
      done: step2Done,
      title: dict.onboardingChecklist.step2Title,
      desc: dict.onboardingChecklist.step2Desc,
    },
    {
      num: 3,
      done: step3Done,
      title: dict.onboardingChecklist.step3Title,
      desc: dict.onboardingChecklist.step3Desc,
    },
    {
      num: 4,
      done: step4Done,
      title: dict.onboardingChecklist.step4Title,
      desc: dict.onboardingChecklist.step4Desc,
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const allComplete = completedCount === 4;

  const [collapsed, setCollapsed] = useState<boolean>(allComplete);
  const [dismissed, setDismissed] = useState<boolean>(false);
  const [creatingTest, setCreatingTest] = useState<boolean>(false);

  useEffect(() => {
    if (allComplete) {
      setCollapsed(true);
    }
    if (!consent.functional || typeof window === "undefined") return;
    try {
      const raw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          checklistCollapsed?: boolean;
          checklistDismissed?: boolean;
        };
        if (typeof parsed.checklistCollapsed === "boolean") {
          setCollapsed(parsed.checklistCollapsed);
        }
        if (parsed.checklistDismissed === true && allComplete) {
          setDismissed(true);
        }
      }
    } catch {
      // Ignore malformed storage
    }
  }, [allComplete, consent.functional]);

  const persistUiPref = (patch: {
    checklistCollapsed?: boolean;
    checklistDismissed?: boolean;
  }) => {
    if (!consent.functional || typeof window === "undefined") return;
    try {
      const existingRaw = window.localStorage.getItem(UI_PREFS_STORAGE_KEY);
      const existing = existingRaw ? JSON.parse(existingRaw) : {};
      window.localStorage.setItem(
        UI_PREFS_STORAGE_KEY,
        JSON.stringify({ ...existing, ...patch })
      );
    } catch {
      // Ignore storage errors
    }
  };

  const handleOpenOrCreateTestCheckout = async () => {
    const existingPending = invoices.find(
      (inv) => inv.status === "pending" || inv.status === "confirming"
    );
    if (existingPending) {
      window.open(`/pay/${existingPending.id}`, "_blank", "noopener,noreferrer");
      return;
    }

    const primaryStore = stores[0];
    if (!primaryStore) return;

    setCreatingTest(true);
    try {
      const res = await fetch("/api/merchant/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchant_id: primaryStore.id,
          amount: 10,
          currency: "USDC",
          network: DEFAULT_INVOICE_NETWORK,
          order_id: `QUICKSTART-${Date.now().toString().slice(-5)}`,
          description: "Example checkout (no payment needed)",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.invoice_id) {
        router.refresh();
        window.open(`/pay/${data.invoice_id}`, "_blank", "noopener,noreferrer");
      }
    } finally {
      setCreatingTest(false);
    }
  };

  if (dismissed) return null;

  // Compact Verified Badge when all 4 steps are complete and collapsed
  if (allComplete && collapsed) {
    return (
      <div className="px-4 py-3 rounded-2xl bg-emerald-950/30 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-xs font-bold text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{dict.onboardingChecklist.readyBadge}</span>
          </span>
          <span className="text-xs text-slate-300 font-mono">
            4 / 4 {dict.onboardingChecklist.progressLabel}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCollapsed(false);
              persistUiPref({ checklistCollapsed: false });
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-900 border border-slate-800 text-slate-300 hover:text-white"
          >
            <span>{dict.onboardingChecklist.expandBtn}</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setDismissed(true);
              persistUiPref({ checklistDismissed: true });
            }}
            aria-label={dict.onboardingChecklist.dismissBtn}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  const progressPct = Math.round((completedCount / 4) * 100);

  return (
    <section
      aria-label={dict.onboardingChecklist.heading}
      className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-base font-bold text-white">
              {dict.onboardingChecklist.heading}
            </h2>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-xs font-mono font-bold text-emerald-300">
              {completedCount} / 4 {dict.onboardingChecklist.progressLabel}
            </span>
          </div>
          <p className="text-xs text-slate-400">
            {dict.onboardingChecklist.subheading}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !collapsed;
              setCollapsed(next);
              persistUiPref({ checklistCollapsed: next });
            }}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-950 border border-slate-800 text-slate-300 hover:text-white"
          >
            <span>
              {collapsed
                ? dict.onboardingChecklist.expandBtn
                : dict.onboardingChecklist.collapseBtn}
            </span>
            {collapsed ? (
              <ChevronDown className="w-3.5 h-3.5" />
            ) : (
              <ChevronUp className="w-3.5 h-3.5" />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setDismissed(true);
              persistUiPref({ checklistDismissed: true });
            }}
            aria-label={dict.onboardingChecklist.dismissBtn}
            title={dict.onboardingChecklist.dismissBtn}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-1.5 rounded-full bg-carbon-950 overflow-hidden">
        <div
          className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-300"
          style={{ width: `${progressPct}%` }}
        />
      </div>

      {!collapsed && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {steps.map((step) => (
            <div
              key={step.num}
              className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                step.done
                  ? "bg-emerald-950/20 border-emerald-500/35"
                  : "bg-carbon-950 border-slate-800"
              }`}
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-slate-500">
                    0{step.num}
                  </span>
                  {step.done ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-600 shrink-0" />
                  )}
                </div>
                <div className="text-xs font-bold text-white leading-snug">
                  {step.title}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {step.desc}
                </p>
              </div>

              {step.num === 4 && !step.done && (
                <button
                  type="button"
                  disabled={creatingTest}
                  onClick={handleOpenOrCreateTestCheckout}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  {creatingTest ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <ExternalLink className="w-3.5 h-3.5" />
                  )}
                  <span>{dict.onboardingChecklist.step4Cta}</span>
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
