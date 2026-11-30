"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Ban,
  ShieldCheck,
  ExternalLink,
  Download,
  AlertTriangle,
  Save,
  Loader2,
  FileCheck2,
} from "lucide-react";
import type { InvoiceRow, SecurityLogRow } from "@/lib/db";

export interface AdminUserSummary {
  id: string;
  username: string;
  role: "merchant" | "super_admin";
  status: "active" | "banned";
  is_verified: number;
  two_fa_enabled: number;
  default_payout_wallet: string;
  store_count: number;
  /** Stores with white-label on, paid volume and white-label surcharges recorded. */
  whitelabel_stores?: number;
  settled_usd?: number;
  whitelabel_fees_usd?: number;
  created_at: string;
}

export interface InitialSystemState {
  maintenanceMode: boolean;
  maintenanceMessage: string;
  termsVersion: string;
  privacyVersion: string;
  cookiePolicyVersion: string;
}

export function AdminOverviewClient({
  stats,
  systemState,
  merchants,
  recentInvoices,
  securityLogs,
}: {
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
  merchants: AdminUserSummary[];
  recentInvoices: Array<InvoiceRow & { merchant_name: string }>;
  securityLogs: SecurityLogRow[];
}) {
  const router = useRouter();
  const [subTab, setSubTab] = useState<"merchants" | "invoices" | "logs">(
    "merchants"
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const [maintenanceMode, setMaintenanceMode] = useState(
    systemState.maintenanceMode
  );
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    systemState.maintenanceMessage
  );
  const [termsVersion, setTermsVersion] = useState(systemState.termsVersion);
  const [privacyVersion, setPrivacyVersion] = useState(
    systemState.privacyVersion
  );
  const [cookiePolicyVersion, setCookiePolicyVersion] = useState(
    systemState.cookiePolicyVersion
  );
  const [savingSystem, setSavingSystem] = useState(false);
  const [systemNotice, setSystemNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const moderateUser = async (
    userId: string,
    patch: { is_verified?: boolean; status?: "active" | "banned" }
  ) => {
    setBusyId(userId);
    setSystemNotice(null);
    try {
      const res = await fetch("/api/admin/merchants", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: userId, ...patch }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setSystemNotice({
          type: "error",
          text: (data as { error?: string }).error || "The account could not be updated.",
        });
        return;
      }
      router.refresh();
    } catch {
      setSystemNotice({ type: "error", text: "Network error: the account was not updated." });
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveSystemControls = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSystem(true);
    setSystemNotice(null);
    try {
      const res = await fetch("/api/admin/system", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          maintenance_mode: maintenanceMode,
          // Checkout is paused while either flag is on: both follow this switch.
          maintenance_checkout_paused: maintenanceMode,
          maintenance_message: maintenanceMessage,
          terms_version: termsVersion,
          privacy_version: privacyVersion,
          cookie_policy_version: cookiePolicyVersion,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSystemNotice({
          type: "error",
          text: data.error || "Failed to update system controls.",
        });
        return;
      }
      setSystemNotice({
        type: "success",
        text: "System maintenance state and legal policy versions saved and logged to audit trail.",
      });
      router.refresh();
    } catch {
      setSystemNotice({
        type: "error",
        text: "Network error updating system controls.",
      });
    } finally {
      setSavingSystem(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Analytics KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800">
          <div className="text-xs text-slate-400">
            Gross Merchandise Volume (GMV)
          </div>
          <div className="text-2xl font-extrabold font-mono text-white mt-1">
            ${stats.gmvUsd.toFixed(2)}
          </div>
          <div className="text-[11px] text-emerald-400 mt-1">
            {stats.paidInvoices} paid &middot; {stats.pendingInvoices} pending /{" "}
            {stats.totalInvoices} total
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-carbon-900 border border-emerald-500/35">
          <div className="text-xs text-slate-400">
            Total Protocol Fees Earned
          </div>
          <div className="text-2xl font-extrabold font-mono text-emerald-400 mt-1">
            ${stats.platformFeesEarnedUsd.toFixed(4)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Active Routing Fee: {stats.activeFeePercent.toFixed(2)}%
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800">
          <div className="text-xs text-slate-400">
            Active Stores & Accounts
          </div>
          <div className="text-2xl font-extrabold font-mono text-white mt-1">
            {stats.totalStores}{" "}
            <span className="text-sm text-slate-400">
              ({stats.totalUsers} users)
            </span>
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            100% Non-custodial wallets
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800">
          <div className="text-xs text-slate-400">Total Ad Slot Impressions</div>
          <div className="text-2xl font-extrabold font-mono text-sky-400 mt-1">
            {stats.totalAdImpressions.toLocaleString("en-US")}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Across 6 consent-aware slots
          </div>
        </div>
      </div>

      {/* System Health, Maintenance Mode & Sanitized DB Backup */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSaveSystemControls}
          className="lg:col-span-8 p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <AlertTriangle
                className={`w-5 h-5 ${
                  maintenanceMode ? "text-amber-400" : "text-emerald-400"
                }`}
              />
              <div>
                <h2 className="text-base font-bold text-white">
                  Global Maintenance Mode & Legal Policy Versioning
                </h2>
                <p className="text-xs text-slate-400">
                  Pause new invoice creation during upgrades while preserving active on-chain verifications, or bump policy versions.
                </p>
              </div>
            </div>

            <label className="inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 cursor-pointer text-xs font-bold text-white">
              <input
                type="checkbox"
                checked={maintenanceMode}
                onChange={(e) => setMaintenanceMode(e.target.checked)}
                className="w-4 h-4 accent-amber-400"
              />
              <span>
                {maintenanceMode ? "Maintenance ACTIVE" : "System Operational"}
              </span>
            </label>
          </div>

          {systemNotice && (
            <div
              role="status"
              className={`p-3 rounded-xl border text-xs ${
                systemNotice.type === "success"
                  ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
                  : "bg-rose-950/40 border-rose-500/40 text-rose-200"
              }`}
            >
              {systemNotice.text}
            </div>
          )}

          <div>
            <label
              htmlFor="maintenance-msg-input"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              Public Maintenance Banner / API Response Message
            </label>
            <input
              id="maintenance-msg-input"
              type="text"
              value={maintenanceMessage}
              onChange={(e) => setMaintenanceMessage(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-slate-200"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Terms Version (/terms)
              </label>
              <input
                type="text"
                value={termsVersion}
                onChange={(e) => setTermsVersion(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Privacy Version (/privacy)
              </label>
              <input
                type="text"
                value={privacyVersion}
                onChange={(e) => setPrivacyVersion(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                Cookie Version (Re-prompts Consent)
              </label>
              <input
                type="text"
                value={cookiePolicyVersion}
                onChange={(e) => setCookiePolicyVersion(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-300"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingSystem}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {savingSystem ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Save className="w-3.5 h-3.5" />
              )}
              <span>Save System Controls</span>
            </button>
          </div>
        </form>

        {/* Disaster Recovery Sanitized DB Snapshot */}
        <div className="lg:col-span-4 p-6 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
              <FileCheck2 className="w-4 h-4" />
              <span>Disaster Recovery Snapshot</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Export a complete sanitized JSON snapshot of <code className="font-mono text-emerald-300">PostgreSQL</code> including invoices, stores, masked RPC pools, ad slots, blog articles, and admin audit logs.
            </p>
            <div className="p-3 rounded-xl bg-carbon-950 border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
              <strong className="text-slate-200">Zero-Secret Guarantee:</strong> Password hashes, <code className="font-mono">pvf_user_</code> / <code className="font-mono">pvf_live_</code> ciphertexts, webhook HMAC secrets, and raw RPC API keys are stripped prior to serialization.
            </div>
          </div>

          <a
            href="/api/admin/backup"
            download
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-bold bg-sky-500 text-slate-950 hover:bg-sky-400 transition-colors"
          >
            <Download className="w-4 h-4" />
            <span>Download Sanitized DB Backup (JSON)</span>
          </a>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: "merchants", label: `Merchants (${merchants.length})` },
          {
            id: "invoices",
            label: `Global Invoice Explorer (${recentInvoices.length})`,
          },
          {
            id: "logs",
            label: `Security Event Stream (${securityLogs.length})`,
          },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id as typeof subTab)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold transition-colors ${
              subTab === t.id
                ? "bg-amber-400 text-slate-950"
                : "bg-carbon-900 text-slate-300 border border-slate-800 hover:text-white"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {subTab === "merchants" && (
        <div
          tabIndex={0}
          role="region"
          aria-label="Merchant Accounts Management"
          className="table-wrapper"
        >
          <table className="responsive-stack">
            <thead>
              <tr>
                <th>Username</th>
                <th>Role</th>
                <th>Stores</th>
                <th>2FA</th>
                <th>Status</th>
                <th>Controls</th>
              </tr>
            </thead>
            <tbody>
              {merchants.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-slate-400">
                    No merchant accounts registered yet.
                  </td>
                </tr>
              ) : (
                merchants.map((m) => (
                  <tr key={m.id}>
                    <th scope="row">
                      <div className="flex items-center gap-2">
                        <span>{m.username}</span>
                        {m.is_verified === 1 && (
                          <CheckCircle2
                            className="w-3.5 h-3.5 text-emerald-400"
                            aria-label="Verified"
                          />
                        )}
                      </div>
                    </th>
                    <td data-label="Role" className="font-mono text-xs">
                      {m.role}
                    </td>
                    <td data-label="Stores" className="font-mono text-xs">
                      {m.store_count}
                      {Number(m.whitelabel_stores ?? 0) > 0 && (
                        <span className="block text-[10px] font-sans text-sky-300" title="White-label stores, paid volume and surcharges recorded">
                          White-label x{m.whitelabel_stores}: ${Number(m.settled_usd ?? 0).toLocaleString("en-US", { maximumFractionDigits: 0 })} settled, ${Number(m.whitelabel_fees_usd ?? 0).toFixed(2)} surcharge
                        </span>
                      )}
                    </td>
                    <td data-label="2FA" className="text-xs">
                      {m.two_fa_enabled === 1 ? (
                        <span className="text-emerald-400 font-semibold">
                          Enabled
                        </span>
                      ) : (
                        <span className="text-slate-500">Off</span>
                      )}
                    </td>
                    <td data-label="Status">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          m.status === "active"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {m.status}
                      </span>
                    </td>
                    <td data-label="Controls">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyId === m.id}
                          onClick={() =>
                            moderateUser(m.id, {
                              is_verified: m.is_verified !== 1,
                            })
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-xs text-emerald-300"
                        >
                          <ShieldCheck className="w-3 h-3" />
                          {m.is_verified === 1 ? "Unverify" : "Verify"}
                        </button>
                        {m.role !== "super_admin" && (
                          <button
                            type="button"
                            disabled={busyId === m.id}
                            onClick={() =>
                              moderateUser(m.id, {
                                status:
                                  m.status === "active" ? "banned" : "active",
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-carbon-800 hover:bg-rose-950/60 border border-slate-700 text-xs text-rose-300"
                          >
                            <Ban className="w-3 h-3" />
                            {m.status === "active" ? "Ban" : "Unban"}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "invoices" && (
        <div
          tabIndex={0}
          role="region"
          aria-label="Global Invoice Explorer"
          className="table-wrapper"
        >
          <table className="responsive-stack">
            <thead>
              <tr>
                <th>Invoice ID</th>
                <th>Merchant</th>
                <th>Amount</th>
                <th>Fee Earned</th>
                <th>Network / Mode</th>
                <th>Status</th>
                <th>Link</th>
              </tr>
            </thead>
            <tbody>
              {recentInvoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-slate-400">
                    No invoices generated yet.
                  </td>
                </tr>
              ) : (
                recentInvoices.map((inv) => (
                  <tr key={inv.id}>
                    <th scope="row" className="font-mono text-xs">
                      {inv.id}
                    </th>
                    <td data-label="Merchant" className="text-xs">
                      {inv.merchant_name}
                    </td>
                    <td
                      data-label="Amount"
                      className="font-mono text-xs font-bold text-white"
                    >
                      {Number(inv.allow_open_amount) === 1
                        ? "Open amount"
                        : inv.network
                          ? `${inv.pay_amount} ${inv.currency}`
                          : `${Number(inv.base_amount).toFixed(2)} USD`}
                      <span className="block text-[10px] font-normal text-slate-500">
                        ${Number(inv.base_amount).toFixed(2)}
                      </span>
                    </td>
                    <td
                      data-label="Fee"
                      className="font-mono text-xs text-emerald-400"
                    >
                      {inv.network && Number(inv.fee_amount) > 0 ? `$${Number(inv.fee_amount).toFixed(2)}` : "-"}
                    </td>
                    <td data-label="Network" className="font-mono text-xs">
                      {inv.network
                        ? `${inv.network} (${inv.settlement_mode})`
                        : "customer chooses"}
                    </td>
                    <td data-label="Status">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          inv.status === "paid"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : inv.status === "expired"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-amber-500/20 text-amber-300"
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td data-label="Checkout">
                      <a
                        href={`/pay/${inv.id}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:underline"
                      >
                        View <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {subTab === "logs" && (
        <div
          tabIndex={0}
          role="region"
          aria-label="Security Event Stream"
          className="table-wrapper"
        >
          <table className="responsive-stack">
            <thead>
              <tr>
                <th>Event Type</th>
                <th>Severity</th>
                <th>IP Address</th>
                <th>Details</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {securityLogs.map((log) => (
                <tr key={log.id}>
                  <th scope="row" className="font-mono text-xs">
                    {log.event_type}
                  </th>
                  <td data-label="Severity">
                    <span
                      className={`px-2 py-0.5 rounded text-[11px] font-mono font-semibold ${
                        log.severity === "critical"
                          ? "bg-rose-500/20 text-rose-300"
                          : log.severity === "warning"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {log.severity}
                    </span>
                  </td>
                  <td data-label="IP" className="font-mono text-xs">
                    {log.ip_address}
                  </td>
                  <td data-label="Details" className="text-xs text-slate-300">
                    {log.details}
                  </td>
                  <td
                    data-label="Timestamp"
                    className="font-mono text-xs text-slate-400"
                  >
                    {new Date(log.created_at).toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
