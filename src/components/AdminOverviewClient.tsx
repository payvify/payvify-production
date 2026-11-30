"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ExternalLink,
  Download,
  AlertTriangle,
  Save,
  Loader2,
  FileCheck2,
  Users,
} from "lucide-react";
import type { InvoiceRow, SecurityLogRow } from "@/lib/db";
import {
  describeSystemControlsChanges,
  mergeUntouched,
  planSystemControlsPatch,
  type SystemControlsValues,
} from "@/lib/admin-networks-view";
import { AdminActionProvider } from "@/components/admin-merchants/AdminActionProvider";
import { ConfirmActionButton } from "@/components/admin-merchants/ConfirmActionButton";

function shortWallet(value: string): string {
  const clean = (value || "").trim();
  return clean.length > 18 ? `${clean.slice(0, 8)}...${clean.slice(-6)}` : clean;
}

function joinedDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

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
  /** Checkout is paused (maintenance_mode or maintenance_checkout_paused). */
  maintenanceMode: boolean;
  maintenanceMessage: string;
  termsVersion: string;
  privacyVersion: string;
  cookiePolicyVersion: string;
}

function systemControlsFrom(state: InitialSystemState): SystemControlsValues {
  return {
    paused: Boolean(state.maintenanceMode),
    message: state.maintenanceMessage ?? "",
    termsVersion: state.termsVersion ?? "",
    privacyVersion: state.privacyVersion ?? "",
    cookiePolicyVersion: state.cookiePolicyVersion ?? "",
  };
}

/** What the server answered after a save, with the submitted values where a field is missing. */
function savedSystemControls(data: Record<string, unknown>, submitted: SystemControlsValues): SystemControlsValues {
  const text = (value: unknown, fallback: string) => (typeof value === "string" ? value : fallback);
  return {
    paused:
      typeof data.maintenance_checkout_paused === "boolean" ? data.maintenance_checkout_paused : submitted.paused,
    message: text(data.maintenance_message, submitted.message),
    termsVersion: text(data.terms_version, submitted.termsVersion),
    privacyVersion: text(data.privacy_version, submitted.privacyVersion),
    cookiePolicyVersion: text(data.cookie_policy_version, submitted.cookiePolicyVersion),
  };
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
  /** `merchant_user_id`, when the page sends it, links the store to its owner's account page. */
  recentInvoices: Array<InvoiceRow & { merchant_name: string; merchant_user_id?: string | null }>;
  securityLogs: SecurityLogRow[];
}) {
  const router = useRouter();
  const [subTab, setSubTab] = useState<"merchants" | "invoices" | "logs">(
    "merchants"
  );

  // What the form shows and the server values it last synced to (baseline),
  // kept in one state so they always move together. Only the fields that
  // differ from the baseline are sent, so this tab can never undo a pause or
  // a message set in Kill-Switches & Fees.
  const [sys, setSys] = useState<{ baseline: SystemControlsValues; form: SystemControlsValues }>(() => {
    const values = systemControlsFrom(systemState);
    return { baseline: values, form: values };
  });
  const sysForm = sys.form;
  const sysBaseline = sys.baseline;
  const setSysField = <K extends keyof SystemControlsValues>(key: K, value: SystemControlsValues[K]) =>
    setSys((prev) => ({ ...prev, form: { ...prev.form, [key]: value } }));

  // Every admin tab stays mounted, and router.refresh() keeps client state:
  // after a change on any tab, the fields the admin has not touched here
  // take the server's new value; the admin's own unsaved edits stay.
  const systemPropsKey = JSON.stringify(systemControlsFrom(systemState));
  useEffect(() => {
    const incoming = JSON.parse(systemPropsKey) as SystemControlsValues;
    setSys((prev) => ({ baseline: incoming, form: mergeUntouched(prev.form, prev.baseline, incoming) }));
  }, [systemPropsKey]);

  const [savingSystem, setSavingSystem] = useState(false);
  const [systemNotice, setSystemNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const pendingPlan = planSystemControlsPatch(sysBaseline, sysForm);
  const systemDirty = !pendingPlan.ok || Object.keys(pendingPlan.payload).length > 0;
  const pauseChanged = sysForm.paused !== sysBaseline.paused;

  const handleSaveSystemControls = async (e: React.FormEvent) => {
    e.preventDefault();
    setSystemNotice(null);
    const submitted = sysForm;
    const plan = planSystemControlsPatch(sysBaseline, submitted);
    if (!plan.ok) {
      setSystemNotice({ type: "error", text: plan.error });
      return;
    }
    if (Object.keys(plan.payload).length === 0) {
      setSystemNotice({ type: "success", text: "Nothing changed, so nothing was saved." });
      return;
    }

    setSavingSystem(true);
    try {
      const res = await fetch("/api/admin/system", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(plan.payload),
      });
      const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        setSystemNotice({
          type: "error",
          text: typeof data.error === "string" && data.error ? data.error : "Failed to update system controls.",
        });
        return;
      }
      const saved = savedSystemControls(data, submitted);
      // Edits typed while the request ran stay; everything else is the server's.
      setSys((prev) => ({ baseline: saved, form: mergeUntouched(prev.form, submitted, saved) }));
      const changed = Array.isArray(data.changed_keys)
        ? describeSystemControlsChanges(data.changed_keys.map(String), saved)
        : plan.described;
      const pauseSaved = changed.some((c) => c === "checkout paused" || c === "checkout resumed");
      setSystemNotice({
        type: "success",
        text:
          changed.length === 0
            ? "The server already had these values, so nothing was changed."
            : `Saved: ${changed.join(", ")}.${
                pauseSaved ? " New invoices follow it at once; open invoices are still verified." : ""
              } The change is in the audit trail.`,
      });
      router.refresh();
    } catch {
      setSystemNotice({
        type: "error",
        text: "Network error: the system controls were not saved.",
      });
    } finally {
      setSavingSystem(false);
    }
  };

  return (
    <AdminActionProvider>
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
                  sysForm.paused ? "text-amber-400" : "text-emerald-400"
                }`}
                aria-hidden="true"
              />
              <div>
                <h2 className="text-base font-bold text-white">
                  Global Maintenance Mode & Legal Policy Versioning
                </h2>
                <p className="text-xs text-slate-400">
                  Pause new invoice creation during upgrades while preserving active on-chain verifications, or bump policy versions. The pause is the same switch as in Kill-Switches &amp; Fees; only the fields you change here are saved.
                </p>
              </div>
            </div>

            <label
              className={`inline-flex items-center gap-2.5 px-3.5 py-2 rounded-xl bg-carbon-950 border cursor-pointer text-xs font-bold text-white ${
                pauseChanged ? "border-amber-400/60" : "border-slate-800"
              }`}
            >
              <input
                type="checkbox"
                checked={sysForm.paused}
                onChange={(e) => setSysField("paused", e.target.checked)}
                className="w-4 h-4 accent-amber-400"
              />
              <span>
                {sysForm.paused ? "Maintenance ACTIVE" : "System Operational"}
              </span>
              {pauseChanged && <span className="font-normal text-amber-300">(not saved)</span>}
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
              maxLength={500}
              value={sysForm.message}
              onChange={(e) => setSysField("message", e.target.value)}
              className={`w-full px-3.5 py-2 rounded-xl bg-carbon-950 border text-xs text-slate-200 ${
                sysForm.message.trim() !== sysBaseline.message.trim() ? "border-amber-400/60" : "border-slate-800"
              }`}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="overview-terms-version"
                className="block text-[11px] font-semibold text-slate-400 mb-1"
              >
                Terms Version (/terms)
              </label>
              <input
                id="overview-terms-version"
                type="text"
                maxLength={20}
                value={sysForm.termsVersion}
                onChange={(e) => setSysField("termsVersion", e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label
                htmlFor="overview-privacy-version"
                className="block text-[11px] font-semibold text-slate-400 mb-1"
              >
                Privacy Version (/privacy)
              </label>
              <input
                id="overview-privacy-version"
                type="text"
                maxLength={20}
                value={sysForm.privacyVersion}
                onChange={(e) => setSysField("privacyVersion", e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label
                htmlFor="overview-cookie-version"
                className="block text-[11px] font-semibold text-slate-400 mb-1"
              >
                Cookie Version (Re-prompts Consent)
              </label>
              <input
                id="overview-cookie-version"
                type="text"
                maxLength={20}
                value={sysForm.cookiePolicyVersion}
                onChange={(e) => setSysField("cookiePolicyVersion", e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-300"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3">
            {systemDirty && <span className="text-[11px] text-amber-300">Unsaved changes</span>}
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
              Export a sanitized JSON snapshot of <code className="font-mono text-emerald-300">PostgreSQL</code>: accounts (with Telegram and referral fields), stores with all payout addresses and white-label settings, invoices, the fee ledger, webhook deliveries, affiliate records, security and admin audit logs, contact messages, AML lists, content, settings and masked RPC pools. Large tables keep their newest rows; the file lists any table that reached its cap.
            </p>
            <div className="p-3 rounded-xl bg-carbon-950 border border-slate-800 text-[11px] text-slate-400 leading-relaxed">
              <strong className="text-slate-200">No secrets:</strong> password and personal key hashes, encrypted emails, <code className="font-mono">pvf_live_</code> API keys, webhook secrets and signatures, Vault and 2FA secrets, visitor and IP hashes, and raw RPC URLs are left out.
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
      <div className="flex flex-wrap items-center gap-2">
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
        <Link
          href="/admin/merchants"
          data-tour="admin-overview-merchant-directory"
          className="sm:ml-auto inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-carbon-900 text-emerald-300 border border-emerald-500/35 hover:border-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
        >
          <Users className="w-3.5 h-3.5" aria-hidden="true" />
          Open merchant directory
        </Link>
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
                <th>Joined</th>
                <th>Default wallet</th>
                <th>Controls</th>
              </tr>
            </thead>
            <tbody>
              {merchants.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-8 text-slate-400">
                    No merchant accounts registered yet.
                  </td>
                </tr>
              ) : (
                merchants.map((m) => (
                  <tr key={m.id}>
                    <th scope="row">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/admin/merchants/${encodeURIComponent(m.id)}`}
                          className="text-emerald-300 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
                        >
                          {m.username}
                        </Link>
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
                    <td data-label="Joined" className="font-mono text-xs whitespace-nowrap">
                      {joinedDate(m.created_at)}
                    </td>
                    <td data-label="Default wallet" className="font-mono text-xs">
                      {m.default_payout_wallet ? (
                        <span title={m.default_payout_wallet}>{shortWallet(m.default_payout_wallet)}</span>
                      ) : (
                        <span className="text-slate-500">None</span>
                      )}
                    </td>
                    <td data-label="Controls">
                      <div className="flex flex-wrap items-center gap-2">
                        <ConfirmActionButton
                          label={m.is_verified === 1 ? "Unverify" : "Verify"}
                          icon="shield"
                          title={
                            m.is_verified === 1
                              ? `Remove the verified badge from ${m.username}?`
                              : `Mark ${m.username} as verified?`
                          }
                          description={[
                            m.is_verified === 1
                              ? "The verified badge disappears from the account's dashboard and public profile."
                              : "Shows the verified badge on the account's dashboard and public profile. It does not change fees or limits.",
                          ]}
                          confirmLabel={m.is_verified === 1 ? "Remove badge" : "Mark as verified"}
                          endpoint={{ kind: "moderation" }}
                          body={{ user_id: m.id, is_verified: m.is_verified !== 1 }}
                          reason="optional"
                          successMessage={
                            m.is_verified === 1
                              ? `Verified badge removed from ${m.username}.`
                              : `${m.username} is marked as verified.`
                          }
                        />
                        {m.role !== "super_admin" && (
                          <ConfirmActionButton
                            label={m.status === "active" ? "Ban" : "Unban"}
                            icon={m.status === "active" ? "ban" : "unlock"}
                            tone={m.status === "active" ? "danger" : "default"}
                            title={m.status === "active" ? `Ban ${m.username}?` : `Reinstate ${m.username}?`}
                            description={
                              m.status === "active"
                                ? [
                                    "The account's sessions end at once, and signing in, creating invoices (dashboard and API), the public payment page and payment links are blocked.",
                                    "Invoices created before the ban can still be paid and their webhooks are still sent. Payvify never holds the merchant's funds, so nothing is frozen on-chain.",
                                  ]
                                : ["The account can sign in, create invoices and receive payments on its public page again."]
                            }
                            confirmLabel={m.status === "active" ? "Ban account" : "Unban account"}
                            endpoint={{ kind: "moderation" }}
                            body={{ user_id: m.id, status: m.status === "active" ? "banned" : "active" }}
                            reason="optional"
                            successMessage={
                              m.status === "active" ? `${m.username} is banned.` : `${m.username} is active again.`
                            }
                          />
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
                      {inv.merchant_user_id ? (
                        <Link
                          href={`/admin/merchants/${encodeURIComponent(inv.merchant_user_id)}`}
                          className="text-emerald-300 hover:underline"
                          title="Open the account that owns this store"
                        >
                          {inv.merchant_name}
                        </Link>
                      ) : (
                        <Link
                          href={`/admin/merchants?q=${encodeURIComponent(inv.merchant_id)}`}
                          className="text-emerald-300 hover:underline"
                          title="Find the account that owns this store"
                        >
                          {inv.merchant_name}
                        </Link>
                      )}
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
                <th>Account</th>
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
                  <td data-label="Account" className="font-mono text-xs">
                    {log.user_id ? (
                      <Link
                        href={`/admin/merchants/${encodeURIComponent(log.user_id)}`}
                        className="text-emerald-300 hover:underline break-all"
                      >
                        {log.user_id}
                      </Link>
                    ) : (
                      <span className="text-slate-500">-</span>
                    )}
                  </td>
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
    </AdminActionProvider>
  );
}
