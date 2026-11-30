"use client";

import React, { useState, useEffect, useOptimistic, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Briefcase,
  Code2,
  CheckCircle2,
  X,
  Sparkles,
  Users,
} from "lucide-react";
import type { MerchantRow, InvoiceRow } from "@/lib/db";
import type { RecentWebhookDelivery } from "@/lib/merchant-analytics";
import type { MerchantAffiliateDashboardView } from "@/lib/affiliates";
import type { TranslationDictionary } from "@/i18n/en";
import { FreelancerWorkspace } from "./FreelancerWorkspace";
import { DeveloperWorkspace } from "./DeveloperWorkspace";
import { FeeBalanceNotice } from "./FeeBalanceNotice";
import { TelegramNotificationsCard } from "./TelegramNotificationsCard";
import { AffiliateDashboardPanel } from "./AffiliateDashboardPanel";
import { OnboardingChecklist } from "./OnboardingChecklist";
import { PaymentMethodsPanel } from "./PaymentMethodsPanel";
import { WhiteLabelCard } from "./WhiteLabelCard";
import { StoreSwitcher } from "./dashboard/overview/StoreSwitcher";
import type { WhiteLabelStatus } from "@/lib/whitelabel";
import type { PaymentMethod } from "@/lib/payment-methods";
import type { FeeBalanceLimit } from "@/lib/fee-ledger";

type SafeStore = Omit<
  MerchantRow,
  "api_key_hash" | "api_key_encrypted" | "webhook_secret_encrypted"
>;

interface MerchantDashboardProps {
  dict: TranslationDictionary;
  user: {
    id: string;
    username: string;
    role: "merchant" | "super_admin";
    is_verified: boolean;
    two_fa_enabled: boolean;
    telegram_chat_id: string | null;
    default_payout_wallet: string;
    dashboard_mode: "freelancer" | "developer";
    bio: string | null;
    mode_onboarded: boolean;
    /** The guided tour was turned off ("Don't show again"). */
    tour_dismissed: boolean;
  };
  stores: SafeStore[];
  /**
   * The store the store-specific panels and the workspaces show: the one named
   * by ?store= when the merchant owns it, otherwise the first store.
   */
  selectedStoreId: string | null;
  invoices: InvoiceRow[];
  /** What customers of the selected store can pay with right now. */
  paymentMethods: PaymentMethod[] | null;
  /**
   * The account's fee-balance limit and whether Payvify set it for this
   * account (getFeeBalanceForUser); the platform default when left out.
   */
  feeBalanceLimit?: FeeBalanceLimit;
  /** White-label settings and progress of the selected store. */
  whiteLabel?: WhiteLabelStatus | null;
  whitelabelSurchargeBps?: number;
  /** Totals over the whole history (paid customer payments only); Gross - Fees = Net. */
  earnings: { paidCount: number; grossUsd: number; feesUsd: number; netUsd: number };
  /** The Overview (KPIs, chart, recent activity), rendered on the server. */
  overview?: React.ReactNode;
  /** The latest webhook deliveries (no signature), each with its place among its event's deliveries. */
  webhookLogs: RecentWebhookDelivery[];
  /** Delivery attempts Payvify makes per event (WEBHOOK_MAX_ATTEMPTS), for "2 of 5". */
  webhookMaxAttempts: number;
  affiliateData: MerchantAffiliateDashboardView;
  initialTab?: "freelancer" | "developer" | "affiliates";
  hasTelegramBotToken: boolean;
  activeFeePercent: number;
  /** The payment window of fixed-amount invoices, in minutes (runtime setting). */
  invoiceExpiryMinutes?: number;
  appBaseUrl: string;
}

export function MerchantDashboardClient({
  dict,
  user,
  stores,
  selectedStoreId,
  invoices,
  paymentMethods,
  feeBalanceLimit,
  whiteLabel,
  whitelabelSurchargeBps = 50,
  earnings,
  overview,
  webhookLogs,
  webhookMaxAttempts,
  affiliateData,
  initialTab,
  hasTelegramBotToken,
  activeFeePercent,
  invoiceExpiryMinutes,
  appBaseUrl,
}: MerchantDashboardProps) {
  const router = useRouter();
  const [mode, setMode] = useState<"freelancer" | "developer" | "affiliates">(
    initialTab || user.dashboard_mode || "freelancer"
  );
  // The guided tour switches tabs on this page (components/GuidedTour.tsx).
  useEffect(() => {
    const onActivate = (e: Event) => {
      const value = (e as CustomEvent<Record<string, string>>).detail?.tab;
      if (value && ["freelancer", "developer", "affiliates"].includes(value)) setMode(value as never);
    };
    window.addEventListener("payvify:tour-activate", onActivate);
    return () => window.removeEventListener("payvify:tour-activate", onActivate);
  }, []);
  const [showOnboarding, setShowOnboarding] = useState<boolean>(
    !user.mode_onboarded
  );
  const [switching, setSwitching] = useState<boolean>(false);

  // The selected store comes from the server (?store=). While the page for a
  // newly chosen store loads, the select already shows it.
  const selectedStore = stores.find((s) => s.id === selectedStoreId) ?? stores[0];
  const [storePending, startStoreTransition] = useTransition();
  const [shownStoreId, setShownStoreId] = useOptimistic(selectedStore?.id ?? "");
  const handleSelectStore = (storeId: string) => {
    if (!stores.some((s) => s.id === storeId) || storeId === selectedStore?.id) return;
    startStoreTransition(() => {
      setShownStoreId(storeId);
      const params = new URLSearchParams(window.location.search);
      params.set("store", storeId);
      router.replace(`/dashboard?${params.toString()}`, { scroll: false });
    });
  };
  // The Developer workspace opens on its first store: give it the selected one first.
  const developerStores = selectedStore
    ? [selectedStore, ...stores.filter((s) => s.id !== selectedStore.id)]
    : stores;

  const handleSelectMode = async (nextMode: "freelancer" | "developer") => {
    setMode(nextMode);
    setShowOnboarding(false);
    setSwitching(true);

    try {
      await fetch("/api/user/mode", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: nextMode,
          dismiss_onboarding: true,
        }),
      });
      router.refresh();
    } catch {
      // The mode is applied on this page; it is saved again on the next switch.
    } finally {
      setSwitching(false);
    }
  };

  const handleDismissOnboarding = async () => {
    setShowOnboarding(false);
    try {
      await fetch("/api/user/mode", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ dismiss_onboarding: true }),
      });
      router.refresh();
    } catch {
      // Hidden on this page; it comes back only if the dismissal was not saved.
    }
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">
      {/* TOP BAR: Unified Identity + Dual-Mode Segmented Switcher */}
      {/* The guided tour button lives in the dashboard nav (DashboardNav), so it works on every dashboard page. */}
      <div data-tour="dash-header" className="flex flex-col lg:flex-row lg:items-center justify-between gap-5 pb-6 border-b border-slate-800">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              @{user.username}
            </h1>
            {user.is_verified && (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Verified
              </span>
            )}
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono bg-carbon-900 border border-slate-800 text-slate-400">
              {activeFeePercent.toFixed(2)}% Atomic Router
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Public Payment Handle:{" "}
            <a
              href={`/@${encodeURIComponent(user.username)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-emerald-400 hover:underline break-all"
            >
              {appBaseUrl}/@{user.username}
            </a>{" "}
            &middot; 2FA Lock:{" "}
            <strong
              className={
                user.two_fa_enabled ? "text-emerald-400" : "text-amber-300"
              }
            >
              {user.two_fa_enabled ? "ACTIVE" : "OFF"}
            </strong>
          </p>
        </div>

        {/* Segmented Dual-Mode Switcher */}
        <div
          role="tablist"
          aria-label="Dashboard Workspace Mode"
          className="payvify-tablist inline-flex p-1 rounded-2xl bg-carbon-900 border border-slate-800 self-start lg:self-auto"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === "freelancer"}
            disabled={switching}
            onClick={() => handleSelectMode("freelancer")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors ${
              mode === "freelancer"
                ? "bg-carbon-800 text-emerald-300"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Briefcase className="w-4 h-4" />
            <span>{dict.dashboard.modeFreelancer}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === "developer"}
            disabled={switching}
            onClick={() => handleSelectMode("developer")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors ${
              mode === "developer"
                ? "bg-carbon-800 text-emerald-300"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Code2 className="w-4 h-4" />
            <span>{dict.dashboard.modeDeveloper}</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={mode === "affiliates"}
            disabled={switching}
            onClick={() => setMode("affiliates")}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold transition-colors ${
              mode === "affiliates"
                ? "bg-carbon-800 text-emerald-300"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Users className="w-4 h-4" />
            <span>{dict.affiliates.dashboardTab}</span>
          </button>
        </div>
      </div>

      {/* First-Login Dismissible Onboarding Workflow Selector (next to the mode switcher it explains) */}
      {showOnboarding && (
        <div className="p-6 rounded-2xl bg-gradient-to-r from-emerald-950/40 via-carbon-900 to-carbon-900 border border-emerald-500/35 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
              <Sparkles className="w-3.5 h-3.5" />
              <span>{dict.dashboard.onboardingTitle}</span>
            </div>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              {dict.dashboard.onboardingDesc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => handleSelectMode("freelancer")}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
            >
              {dict.dashboard.useFreelancerBtn}
            </button>
            <button
              type="button"
              onClick={() => handleSelectMode("developer")}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-white transition-colors"
            >
              {dict.dashboard.useDeveloperBtn}
            </button>
            <button
              type="button"
              onClick={handleDismissOnboarding}
              title={dict.dashboard.dismissBanner}
              aria-label={dict.dashboard.dismissBanner}
              className="p-2 rounded-xl text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* A blocked fee balance pauses payment methods: it stays above everything else. */}
      {mode !== "affiliates" && <FeeBalanceNotice />}

      {mode !== "affiliates" && overview}

      {/* DB-Driven 4-Step Quick Start Progress Checklist */}
      <OnboardingChecklist
        dict={dict}
        user={{
          id: user.id,
          username: user.username,
          default_payout_wallet: user.default_payout_wallet,
          bio: user.bio,
        }}
        stores={stores}
        invoices={invoices}
        hasPaidInvoice={earnings.paidCount > 0}
        testStoreId={selectedStore?.id}
      />

      {mode !== "affiliates" && stores.length > 1 && selectedStore && (
        <StoreSwitcher
          stores={stores.map((s) => ({ id: s.id, name: s.name }))}
          selectedId={shownStoreId || selectedStore.id}
          onSelect={handleSelectStore}
          pending={storePending}
        />
      )}

      {mode !== "affiliates" && selectedStore && (paymentMethods || whiteLabel) && (
        <div
          aria-busy={storePending || undefined}
          className={`space-y-6 transition-opacity ${storePending ? "opacity-60" : ""}`}
        >
          {paymentMethods && (
            <PaymentMethodsPanel
              methods={paymentMethods}
              storeName={selectedStore.name}
              feeBalanceLimit={feeBalanceLimit}
            />
          )}

          {whiteLabel && (
            <WhiteLabelCard
              key={selectedStore.id}
              storeId={selectedStore.id}
              storeName={selectedStore.name}
              initialStatus={whiteLabel}
              surchargeBps={whitelabelSurchargeBps}
            />
          )}
        </div>
      )}

      {/* Active Workspace Panel */}
      {mode === "affiliates" ? (
        <AffiliateDashboardPanel
          dict={dict}
          initialData={affiliateData}
          appBaseUrl={appBaseUrl}
        />
      ) : mode === "freelancer" ? (
        <>
        <FreelancerWorkspace
          key={selectedStore?.id ?? "no-store"}
          dict={dict}
          user={{
            id: user.id,
            username: user.username,
            role: user.role,
            is_verified: user.is_verified,
            two_fa_enabled: user.two_fa_enabled,
            bio: user.bio,
          }}
          primaryStore={selectedStore}
          invoices={invoices}
          activeFeePercent={activeFeePercent}
          appBaseUrl={appBaseUrl}
          earnings={earnings}
          invoiceExpiryMinutes={invoiceExpiryMinutes}
        />
        <div className="mt-6 max-w-3xl">
          <TelegramNotificationsCard />
        </div>
        </>
      ) : (
        <DeveloperWorkspace
          key={selectedStore?.id ?? "no-store"}
          dict={dict}
          user={{
            id: user.id,
            username: user.username,
            role: user.role,
            is_verified: user.is_verified,
            two_fa_enabled: user.two_fa_enabled,
            telegram_chat_id: user.telegram_chat_id,
            default_payout_wallet: user.default_payout_wallet,
          }}
          stores={developerStores}
          invoices={invoices}
          webhookLogs={webhookLogs}
          webhookMaxAttempts={webhookMaxAttempts}
          hasTelegramBotToken={hasTelegramBotToken}
        />
      )}
    </div>
  );
}
