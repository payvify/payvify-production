"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Circle,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Link2,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";
import type { InvoiceRow, MerchantRow } from "@/lib/db";
import type { TranslationDictionary } from "@/i18n/en";
import {
  UI_PREFS_STORAGE_KEY,
  useCookieConsent,
} from "./CookieConsentProvider";

type SafeStore = Omit<
  MerchantRow,
  "api_key_hash" | "api_key_encrypted" | "webhook_secret_encrypted"
>;

/** The description of the $1 invoice the checklist creates; also how it is found again. */
export const TEST_PAYMENT_DESCRIPTION = "Test payment ($1, real)";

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
  /** From the server's totals over the whole history; the invoice list holds the latest only. */
  hasPaidInvoice?: boolean;
  /** The store the $1 test invoice is created for (the store selected on the page). */
  testStoreId?: string;
}

export function OnboardingChecklist({
  dict,
  user,
  stores,
  invoices,
  hasPaidInvoice,
  testStoreId,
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
  const step4Done = hasPaidInvoice ?? invoices.some((inv) => inv.status === "paid");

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
      // Plain English on purpose: there is no test mode, and this step must say so.
      title: "First payment received",
      desc: "There is no test mode: every payment is real and goes straight to your wallet. Share a payment link, or pay a $1 invoice yourself to see what your customers see. USDC on Base or Solana costs the least in network fees.",
    },
  ];

  const completedCount = steps.filter((s) => s.done).length;
  const allComplete = completedCount === 4;

  const [collapsed, setCollapsed] = useState<boolean>(allComplete);
  const [dismissed, setDismissed] = useState<boolean>(false);
  const [creatingTest, setCreatingTest] = useState<boolean>(false);
  const [testError, setTestError] = useState<string | null>(null);
  const [createdTestId, setCreatedTestId] = useState<string | null>(null);

  // An unpaid $1 test invoice is reused instead of creating another. The page
  // expires overdue invoices before rendering, so "pending" can still be paid.
  const openTestInvoice = invoices.find(
    (inv) =>
      inv.description === TEST_PAYMENT_DESCRIPTION &&
      (inv.status === "pending" || inv.status === "confirming")
  );
  const testInvoiceId = createdTestId ?? openTestInvoice?.id ?? null;
  const testStore = stores.find((s) => s.id === testStoreId) ?? stores[0];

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

  const handleCreateTestPayment = async () => {
    if (!testStore) {
      setTestError("Create a store first: your payout wallet is set on the store.");
      return;
    }
    setTestError(null);
    setCreatingTest(true);
    try {
      // No network and no coin: the checkout lets you pick any coin this store accepts.
      const res = await fetch("/api/merchant/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchant_id: testStore.id,
          amount: 1,
          amount_currency: "USD",
          order_id: `TEST-${Date.now().toString(36).toUpperCase()}`,
          description: TEST_PAYMENT_DESCRIPTION,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as { invoice_id?: string; error?: string };
      if (!res.ok || !data.invoice_id) {
        setTestError(
          data.error || `The test invoice could not be created (HTTP ${res.status}). Try again in a minute.`
        );
        return;
      }
      setCreatedTestId(data.invoice_id);
      router.refresh();
    } catch {
      setTestError("The test invoice could not be created: check your connection and try again.");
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
            aria-expanded={!collapsed}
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
      <div
        className="w-full h-1.5 rounded-full bg-carbon-950 overflow-hidden"
        role="progressbar"
        aria-label={dict.onboardingChecklist.heading}
        aria-valuemin={0}
        aria-valuemax={4}
        aria-valuenow={completedCount}
      >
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
              data-tour={step.num === 4 ? "dash-first-payment" : undefined}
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
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <Circle className="w-4 h-4 text-slate-600 shrink-0" aria-hidden="true" />
                  )}
                  <span className="sr-only">{step.done ? "Done" : "Not done yet"}</span>
                </div>
                <div className="text-xs font-bold text-white leading-snug">
                  {step.title}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {step.desc}
                </p>
              </div>

              {step.num === 4 && !step.done && (
                <div className="space-y-2">
                  <Link
                    href="/dashboard/links"
                    className="inline-flex w-full items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                  >
                    <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Create your first payment link</span>
                  </Link>

                  {testInvoiceId ? (
                    <a
                      href={`/pay/${encodeURIComponent(testInvoiceId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex w-full items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-900 border border-emerald-500/40 text-emerald-200 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                    >
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Open your $1 test checkout</span>
                    </a>
                  ) : (
                    <button
                      type="button"
                      disabled={creatingTest || !testStore}
                      onClick={handleCreateTestPayment}
                      className="inline-flex w-full items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-900 border border-slate-700 text-slate-200 hover:text-white disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                    >
                      {creatingTest ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      )}
                      <span>{TEST_PAYMENT_DESCRIPTION}</span>
                    </button>
                  )}

                  {testInvoiceId && (
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      A real $1 invoice for {testStore?.name ?? "your store"}. Paying it sends the money to your own
                      wallet; the usual platform fee applies.
                    </p>
                  )}
                  {testError && (
                    <p role="alert" className="text-[11px] text-rose-300 leading-relaxed">
                      {testError}
                    </p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
