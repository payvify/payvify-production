"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  AlertTriangle,
  BarChart3,
  ClipboardList,
  Coins,
  FileText,
  HeartPulse,
  KeyRound,
  Lock,
  Mail,
  Megaphone,
  Server,
  ShieldCheck,
  Sliders,
  Users,
  Wallet,
} from "lucide-react";
import type {
  AdSlotRow,
  AdminAuditLogRow,
  AmlScreenedAddressRow,
  AmlScreeningEventRow,
  BlogPostRow,
  ContactMessageRow,
  GuideRow,
  InvoiceRow,
  PlatformSettingsRow,
  SecurityLogRow,
} from "@/lib/db";
import type { AmlEnforcementMode } from "@/lib/aml-screening";
import type { SafeAdminRpcEndpointView } from "@/lib/rpc-manager";
import type { MultiChainAdminSettingsView } from "@/lib/admin-multichain-settings";
import type { DeployerGasInspectionSummary } from "@/lib/deployer-gas";
import type { AdminAffiliatesOverview } from "@/lib/affiliates";
import type { AdminWebhookDeliveryView } from "@/app/api/admin/audit/route";
import type {
  SafeAdminIntegrationsView,
  TreasuryMisconfigurationWarning,
} from "@/lib/runtime-config";
import type { SafeAdmin2FaStatus } from "@/lib/totp";
import {
  AdminOverviewClient,
  type AdminUserSummary,
  type InitialSystemState,
} from "./AdminOverviewClient";
import { AdminRpcClient } from "./AdminRpcClient";
import {
  AdminSettingsClient,
  type InitialOperationalPolicy,
} from "./AdminSettingsClient";
import { AdminIntegrationsClient } from "./AdminIntegrationsClient";
import { AdminWalletsClient } from "./AdminWalletsClient";
import { AdminFeeBalancesPanel } from "./AdminFeeBalancesPanel";
import { AdminSecurity2FaClient } from "./AdminSecurity2FaClient";
import { AdminAdsClient } from "./AdminAdsClient";
import {
  AdminBlogClient,
  type AdminAutoDripLabels,
} from "./AdminBlogClient";
import { AdminAuditClient } from "./AdminAuditClient";
import { AdminAmlClient } from "./AdminAmlClient";
import { AdminAffiliatesClient } from "./AdminAffiliatesClient";
import { AdminInboxClient } from "./AdminInboxClient";
import { AdminNetworksClient, type NetworksPanelTarget } from "./AdminNetworksClient";
import { AdminSystemCheckClient } from "./AdminSystemCheckClient";
import type { AdminNetworksView } from "@/lib/admin-networks-view";

export type AdminTabId =
  | "overview"
  | "networks"
  | "rpc"
  | "integrations"
  | "wallets"
  | "security"
  | "operations"
  | "aml"
  | "affiliates"
  | "inbox"
  | "ads"
  | "blog"
  | "audit"
  | "system";

const ADMIN_TABS: Array<{
  id: AdminTabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "overview", label: "Overview", icon: BarChart3 },
  { id: "networks", label: "Networks & Coins", icon: Coins },
  { id: "rpc", label: "Multi-RPC Pool", icon: Server },
  { id: "integrations", label: "API Vault", icon: KeyRound },
  { id: "wallets", label: "Wallets & Contracts", icon: Wallet },
  { id: "security", label: "Security & 2FA", icon: Lock },
  { id: "operations", label: "Kill-Switches & Fees", icon: Sliders },
  { id: "aml", label: "AML Screening", icon: ShieldCheck },
  { id: "affiliates", label: "Affiliates", icon: Users },
  { id: "inbox", label: "Inbox", icon: Mail },
  { id: "ads", label: "Ad Slots", icon: Megaphone },
  { id: "blog", label: "Blog & Guides CMS", icon: FileText },
  { id: "audit", label: "Audit Trail", icon: ClipboardList },
  { id: "system", label: "System check", icon: HeartPulse },
];

export function AdminCommandCenterClient({
  initialTab = "overview",
  stats,
  systemState,
  operationalPolicy,
  integrationsView,
  admin2FaStatus,
  telegramBotConfigured,
  defaultTelegramChatId,
  treasuryWarnings,
  merchants,
  recentInvoices,
  securityLogs,
  rpcEndpoints,
  enabledChains,
  platformSettings,
  multiChainSettings,
  deployerGasInitial,
  adSlots,
  blogPosts,
  guides,
  failedWebhooks,
  auditLogs,
  availableAuditActions,
  amlMode,
  amlAddresses,
  amlEvents,
  affiliatesOverview,
  contactMessages,
  initialUnreadCount,
  adminAutoDripLabels,
  networksView = null,
  networksViewError = null,
}: {
  initialTab?: AdminTabId;
  stats: {
    gmvUsd: number;
    platformFeesEarnedUsd: number;
    activeFeePercent: number;
    totalUsers: number;
    totalStores: number;
    totalInvoices: number;
    paidInvoices: number;
    pendingInvoices: number;
    totalAdImpressions: number;
  };
  systemState: InitialSystemState;
  operationalPolicy: InitialOperationalPolicy;
  integrationsView: SafeAdminIntegrationsView;
  admin2FaStatus: SafeAdmin2FaStatus;
  telegramBotConfigured: boolean;
  defaultTelegramChatId: string;
  treasuryWarnings: TreasuryMisconfigurationWarning;
  merchants: AdminUserSummary[];
  recentInvoices: Array<InvoiceRow & { merchant_name: string }>;
  securityLogs: SecurityLogRow[];
  rpcEndpoints: SafeAdminRpcEndpointView[];
  enabledChains: string[];
  platformSettings: PlatformSettingsRow;
  multiChainSettings?: MultiChainAdminSettingsView;
  deployerGasInitial?: DeployerGasInspectionSummary;
  adSlots: AdSlotRow[];
  blogPosts: BlogPostRow[];
  guides: GuideRow[];
  failedWebhooks: AdminWebhookDeliveryView[];
  auditLogs: AdminAuditLogRow[];
  availableAuditActions: string[];
  amlMode: AmlEnforcementMode;
  amlAddresses: AmlScreenedAddressRow[];
  amlEvents: AmlScreeningEventRow[];
  affiliatesOverview: AdminAffiliatesOverview;
  contactMessages: ContactMessageRow[];
  initialUnreadCount: number;
  adminAutoDripLabels?: Partial<AdminAutoDripLabels>;
  /** Built on the server for the Networks & Coins tab; null when it could not be built. */
  networksView?: AdminNetworksView | null;
  networksViewError?: string | null;
}) {
  const [activeTab, setActiveTab] = useState<AdminTabId>(initialTab);
  // Tabs whose content loads its own data are mounted on their first visit
  // and then kept, so opening the page does not run their requests.
  const [visitedTabs, setVisitedTabs] = useState<ReadonlySet<AdminTabId>>(() => new Set([initialTab]));
  useEffect(() => {
    setVisitedTabs((prev) => (prev.has(activeTab) ? prev : new Set([...prev, activeTab])));
  }, [activeTab]);

  /** Switches tab and, when given, brings one field or section of it into view. */
  const openTab = useCallback((tab: AdminTabId, focusId?: string) => {
    setActiveTab(tab);
    if (typeof window === "undefined") return;
    window.setTimeout(() => {
      const target = focusId ? document.getElementById(focusId) : null;
      if (target) {
        target.scrollIntoView({ block: "center" });
        target.focus({ preventScroll: true });
      } else {
        document.getElementById(`admin-tab-${tab}`)?.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
    }, 60);
  }, []);
  const openFromNetworks = useCallback(
    (tab: NetworksPanelTarget, focusId?: string) => openTab(tab, focusId),
    [openTab]
  );
  // The guided tour switches tabs on this page (components/GuidedTour.tsx).
  useEffect(() => {
    const onActivate = (e: Event) => {
      const value = (e as CustomEvent<Record<string, string>>).detail?.tab;
      if (value && ADMIN_TABS.map((t) => t.id as string).includes(value)) setActiveTab(value as never);
    };
    window.addEventListener("payvify:tour-activate", onActivate);
    return () => window.removeEventListener("payvify:tour-activate", onActivate);
  }, []);
  const [unreadCount, setUnreadCount] = useState<number>(initialUnreadCount);

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number
  ) => {
    let nextIdx: number | null = null;
    if (e.key === "ArrowRight") {
      nextIdx = (idx + 1) % ADMIN_TABS.length;
    } else if (e.key === "ArrowLeft") {
      nextIdx = (idx - 1 + ADMIN_TABS.length) % ADMIN_TABS.length;
    } else if (e.key === "Home") {
      nextIdx = 0;
    } else if (e.key === "End") {
      nextIdx = ADMIN_TABS.length - 1;
    }
    if (nextIdx !== null) {
      e.preventDefault();
      const target = ADMIN_TABS[nextIdx];
      setActiveTab(target.id);
      const btn = document.getElementById(`admin-tab-${target.id}`);
      btn?.focus();
      btn?.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
  };

  return (
    <div className="space-y-4">
      {/* Global Safety & Readiness Banner */}
      {(treasuryWarnings.hasWarnings || admin2FaStatus.active_mode === "none") && (
        <div className="p-4 rounded-2xl bg-amber-950/35 border border-amber-500/40 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 text-xs text-amber-100">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              {treasuryWarnings.hasWarnings && (
                <div>
                  <strong className="text-amber-300">
                    Treasury Configuration Notice:
                  </strong>{" "}
                  {[
                    ...treasuryWarnings.placeholderEvmChains.map(
                      (c) => `${c} (Seed Placeholder)`
                    ),
                    ...treasuryWarnings.emptyNonEvmChains.map(
                      (c) => `${c} (Empty)`
                    ),
                  ].join(", ")}
                </div>
              )}
              {admin2FaStatus.active_mode === "none" && (
                <div>
                  <strong className="text-amber-300">
                    2FA Enrollment Recommended:
                  </strong>{" "}
                  Enroll an Authenticator app (RFC 6238 TOTP) or Telegram Bot OTP and save your 10 single-use recovery codes.
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {treasuryWarnings.hasWarnings && (
              <button
                type="button"
                onClick={() => setActiveTab("wallets")}
                className="px-3 py-1.5 rounded-lg bg-amber-400/20 border border-amber-400/40 text-xs font-bold text-amber-300 hover:bg-amber-400/30"
              >
                Configure Wallets &rarr;
              </button>
            )}
            {admin2FaStatus.active_mode === "none" && (
              <button
                type="button"
                onClick={() => setActiveTab("security")}
                className="px-3 py-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 text-xs font-bold text-emerald-300 hover:bg-emerald-500/30"
              >
                Enroll 2FA &rarr;
              </button>
            )}
          </div>
        </div>
      )}

      {/* Accessible Horizontal Tablist */}
      <div
        role="tablist"
        aria-label="Super Admin Control Center Modules"
        className="payvify-tablist border-b border-slate-800 bg-carbon-900/70 rounded-t-2xl px-2"
      >
        {ADMIN_TABS.map((tab, idx) => {
          const Icon = tab.icon;
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              id={`admin-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={isSelected}
              tabIndex={isSelected ? 0 : -1}
              onClick={(e) => {
                setActiveTab(tab.id);
                e.currentTarget.scrollIntoView({
                  block: "nearest",
                  inline: "nearest",
                });
              }}
              onKeyDown={(e) => handleTabKeyDown(e, idx)}
              className="inline-flex items-center gap-2 px-3.5 py-3.5 text-xs font-semibold text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 -outline-offset-2 whitespace-nowrap"
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {tab.id === "inbox" && unreadCount > 0 && (
                <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500 text-slate-950">
                  {unreadCount}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Tab Panels */}
      <div>
        <div
          role="tabpanel"
          aria-labelledby="admin-tab-overview"
          hidden={activeTab !== "overview"}
        >
          <div className="pt-4">
            <AdminOverviewClient
              stats={stats}
              systemState={systemState}
              merchants={merchants}
              recentInvoices={recentInvoices}
              securityLogs={securityLogs}
            />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-networks"
          hidden={activeTab !== "networks"}
        >
          <div className="pt-4">
            <AdminNetworksClient
              initialView={networksView}
              loadError={networksViewError}
              active={activeTab === "networks"}
              onOpenTab={openFromNetworks}
            />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-rpc"
          hidden={activeTab !== "rpc"}
        >
          <div className="pt-4">
            <AdminRpcClient
              initialEndpoints={rpcEndpoints}
              initialEnabledChains={enabledChains}
            />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-integrations"
          hidden={activeTab !== "integrations"}
        >
          <div className="pt-4">
            <AdminIntegrationsClient initialIntegrations={integrationsView} />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-wallets"
          hidden={activeTab !== "wallets"}
        >
          <div className="pt-4">
            <AdminWalletsClient
              initialSettings={platformSettings}
              initialMultiChainSettings={multiChainSettings}
              initialDeployerGas={deployerGasInitial}
              initialWarnings={treasuryWarnings}
              active={activeTab === "wallets"}
            />
            {activeTab === "wallets" && <AdminFeeBalancesPanel />}
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-security"
          hidden={activeTab !== "security"}
        >
          <div className="pt-4">
            <AdminSecurity2FaClient
              initialStatus={admin2FaStatus}
              telegramBotConfigured={telegramBotConfigured}
              defaultChatId={defaultTelegramChatId}
            />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-operations"
          hidden={activeTab !== "operations"}
        >
          <div className="pt-4">
            <AdminSettingsClient
              initialSettings={platformSettings}
              initialPolicy={operationalPolicy}
              onOpenNetworksTab={() => openTab("networks")}
            />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-aml"
          hidden={activeTab !== "aml"}
        >
          <div className="pt-4">
            <AdminAmlClient
              initialMode={amlMode}
              initialAddresses={amlAddresses}
              initialEvents={amlEvents}
            />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-affiliates"
          hidden={activeTab !== "affiliates"}
        >
          <div className="pt-4">
            <AdminAffiliatesClient initialOverview={affiliatesOverview} />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-inbox"
          hidden={activeTab !== "inbox"}
        >
          <div className="pt-4">
            <AdminInboxClient
              initialMessages={contactMessages}
              onUnreadCountChange={setUnreadCount}
            />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-ads"
          hidden={activeTab !== "ads"}
        >
          <div className="pt-4">
            <AdminAdsClient initialSlots={adSlots} />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-blog"
          hidden={activeTab !== "blog"}
        >
          <div className="pt-4">
            <AdminBlogClient
              initialPosts={blogPosts}
              initialGuides={guides}
              labels={adminAutoDripLabels}
            />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-audit"
          hidden={activeTab !== "audit"}
        >
          <div className="pt-4">
            <AdminAuditClient
              initialFailedWebhooks={failedWebhooks}
              initialAuditLogs={auditLogs}
              initialAvailableActions={availableAuditActions}
            />
          </div>
        </div>

        <div
          role="tabpanel"
          aria-labelledby="admin-tab-system"
          hidden={activeTab !== "system"}
        >
          <div className="pt-4">
            {visitedTabs.has("system") && <AdminSystemCheckClient />}
          </div>
        </div>
      </div>
    </div>
  );
}
