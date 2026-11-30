"use client";

import React, { useState, useMemo } from "react";
import { useAdminStepUp } from "./AdminStepUpDialog";
import {
  ShieldAlert,
  ShieldCheck,
  Plus,
  Trash2,
  Search,
  CheckCircle2,
  PauseCircle,
  AlertTriangle,
} from "lucide-react";
import type { AmlScreenedAddressRow, AmlScreeningEventRow } from "@/lib/db";
import type { AmlEnforcementMode } from "@/lib/aml-screening";

interface AdminAmlClientProps {
  initialMode: AmlEnforcementMode;
  initialAddresses: AmlScreenedAddressRow[];
  initialEvents: AmlScreeningEventRow[];
}

export function AdminAmlClient({
  initialMode,
  initialAddresses,
  initialEvents,
}: AdminAmlClientProps) {
  const { stepUpFetch, stepUpDialog } = useAdminStepUp();
  const [mode, setMode] = useState<AmlEnforcementMode>(initialMode);
  const [addresses, setAddresses] =
    useState<AmlScreenedAddressRow[]>(initialAddresses);
  const [events] = useState<AmlScreeningEventRow[]>(initialEvents);

  const [addressesInput, setAddressesInput] = useState("");
  const [riskCategory, setRiskCategory] = useState<
    "sanctions" | "exploit" | "scam" | "custom_block"
  >("sanctions");
  const [chainScope, setChainScope] = useState<
    | "all"
    | "base"
    | "polygon"
    | "arbitrum"
    | "bsc"
    | "solana"
    | "bitcoin"
    | "base_sepolia"
  >("all");
  const [reason, setReason] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const filteredAddresses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return addresses;
    return addresses.filter(
      (a) =>
        a.address.toLowerCase().includes(q) ||
        a.risk_category.toLowerCase().includes(q) ||
        a.source.toLowerCase().includes(q) ||
        (a.reason || "").toLowerCase().includes(q)
    );
  }, [addresses, searchQuery]);

  const handleSetMode = async (nextMode: AmlEnforcementMode) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await stepUpFetch("/api/admin/aml", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_mode",
          enforcement_mode: nextMode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({
          type: "err",
          text: data.error || "Failed to update enforcement mode.",
        });
        return;
      }
      setMode(data.enforcement_mode);
      setStatusMsg({
        type: "ok",
        text: `Updated AML enforcement mode to "${data.enforcement_mode}".`,
      });
    } catch {
      setStatusMsg({ type: "err", text: "Network error updating AML mode." });
    } finally {
      setBusy(false);
    }
  };

  const handleImportAddresses = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addressesInput.trim()) return;
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/admin/aml", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          addresses_input: addressesInput,
          chain_scope: chainScope,
          risk_category: riskCategory,
          reason: reason.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({
          type: "err",
          text: data.error || "Failed to import addresses.",
        });
        return;
      }
      setAddresses(data.addresses);
      setAddressesInput("");
      setReason("");
      setStatusMsg({
        type: "ok",
        text: `Imported ${data.imported_count} address(es) into active AML watchlist.`,
      });
    } catch {
      setStatusMsg({ type: "err", text: "Network error importing addresses." });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (row: AmlScreenedAddressRow) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await stepUpFetch("/api/admin/aml", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "toggle_address",
          id: row.id,
          is_active: row.is_active !== 1,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.addresses) {
        setAddresses(data.addresses);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (id: string) => {
    setBusy(true);
    setStatusMsg(null);
    try {
      const res = await stepUpFetch(`/api/admin/aml?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.addresses) {
        setAddresses(data.addresses);
        setStatusMsg({
          type: "ok",
          text: "Removed address from AML screening registry.",
        });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {stepUpDialog}
    <div className="space-y-8">
      {/* Enforcement Mode Selector */}
      <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-emerald-400">
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>Real-Time Sanctions &amp; Exploit Guard</span>
            </div>
            <h2 className="text-lg font-bold text-white">
              AML Screening Enforcement Policy
            </h2>
            <p className="text-xs text-slate-400 max-w-2xl">
              Controls how <code className="font-mono">checkAddressAmlRisk()</code> handles matched addresses during merchant payout wallet configuration and live invoice payer verification.
            </p>
          </div>

          <div
            role="group"
            aria-label="AML Enforcement Mode"
            className="inline-flex flex-wrap gap-2 p-1.5 rounded-xl bg-carbon-950 border border-slate-800"
          >
            {(
              [
                {
                  id: "strict",
                  label: "Strict Block (Recommended)",
                  badgeClass:
                    "bg-emerald-500/20 text-emerald-300 border-emerald-500/45",
                },
                {
                  id: "flag_only",
                  label: "Flag Only (Metadata)",
                  badgeClass:
                    "bg-amber-500/20 text-amber-300 border-amber-500/45",
                },
                {
                  id: "disabled",
                  label: "Disabled",
                  badgeClass: "bg-rose-500/20 text-rose-300 border-rose-500/45",
                },
              ] as const
            ).map((opt) => {
              const active = mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  onClick={() => handleSetMode(opt.id)}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold border transition-colors ${
                    active
                      ? opt.badgeClass
                      : "border-transparent text-slate-400 hover:text-white"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {statusMsg && (
          <div
            role="status"
            aria-live="polite"
            className={`p-3 rounded-xl text-xs border ${
              statusMsg.type === "ok"
                ? "bg-emerald-950/35 border-emerald-500/40 text-emerald-200"
                : "bg-rose-950/35 border-rose-500/40 text-rose-200"
            }`}
          >
            {statusMsg.text}
          </div>
        )}
      </div>

      {/* Add / Bulk Import Screened Addresses */}
      <form
        onSubmit={handleImportAddresses}
        className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Plus className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          <h3 className="text-base font-bold text-white">
            Add or Bulk-Import Screened Multi-Chain Addresses
          </h3>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="lg:col-span-2 space-y-1.5">
            <label
              htmlFor="aml-addresses-input"
              className="block text-xs font-semibold text-slate-300"
            >
              EVM (0x...), Solana (Base58), or Bitcoin (bc1q / bc1p / 1 / 3) Addresses
            </label>
            <textarea
              id="aml-addresses-input"
              name="addresses_input"
              rows={3}
              required
              value={addressesInput}
              onChange={(e) => setAddressesInput(e.target.value)}
              placeholder="0xd90e2f925da726b50c4ed8d0fb90ad053324f31b&#10;7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU&#10;bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq"
              spellCheck={false}
              className="w-full p-3 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div className="space-y-3">
            <div className="space-y-1">
              <label
                htmlFor="aml-risk-category"
                className="block text-xs font-semibold text-slate-300"
              >
                Risk Category
              </label>
              <select
                id="aml-risk-category"
                name="risk_category"
                value={riskCategory}
                onChange={(e) =>
                  setRiskCategory(
                    e.target.value as
                      | "sanctions"
                      | "exploit"
                      | "scam"
                      | "custom_block"
                  )
                }
                className="w-full px-3 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="sanctions">Sanctions (OFAC / UN / EU)</option>
                <option value="exploit">Protocol Exploit / Bridge Hack</option>
                <option value="scam">Phishing / Scam Drainer</option>
                <option value="custom_block">Custom Compliance Block</option>
              </select>
            </div>

            <div className="space-y-1">
              <label
                htmlFor="aml-chain-scope"
                className="block text-xs font-semibold text-slate-300"
              >
                Network Scope
              </label>
              <select
                id="aml-chain-scope"
                name="chain_scope"
                value={chainScope}
                onChange={(e) =>
                  setChainScope(
                    e.target.value as
                      | "all"
                      | "base"
                      | "polygon"
                      | "arbitrum"
                      | "bsc"
                      | "solana"
                      | "bitcoin"
                      | "base_sepolia"
                  )
                }
                className="w-full px-3 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white focus:outline-none focus:border-emerald-500"
              >
                <option value="all">All supported networks</option>
                <option value="base">Base Mainnet</option>
                <option value="polygon">Polygon Mainnet</option>
                <option value="arbitrum">Arbitrum One</option>
                <option value="bsc">BNB Smart Chain</option>
                <option value="solana">Solana Mainnet</option>
                <option value="bitcoin">Bitcoin Mainnet</option>
                <option value="litecoin">Litecoin Mainnet</option>
                <option value="dogecoin">Dogecoin Mainnet</option>
                <option value="tron">TRON Mainnet</option>
                <option value="base_sepolia">Base Sepolia</option>
              </select>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
          <div className="flex-1 space-y-1">
            <label
              htmlFor="aml-reason"
              className="block text-xs font-semibold text-slate-300"
            >
              Audit Reference / Reason (Optional)
            </label>
            <input
              id="aml-reason"
              name="reason"
              type="text"
              maxLength={300}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Public OFAC SDN Designation or Incident Report Reference"
              className="w-full px-3 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors whitespace-nowrap"
          >
            Import Screened Address(es)
          </button>
        </div>
      </form>

      {/* Screened Addresses Registry Table */}
      <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-bold text-white">
              Screened EVM Watchlist ({filteredAddresses.length})
            </h3>
            <p className="text-xs text-slate-400">
              Includes seeded public OFAC reference contracts and custom compliance blocks.
            </p>
          </div>

          <search className="relative w-full sm:w-72">
            <Search
              className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2"
              aria-hidden="true"
            />
            <label htmlFor="aml-search-input" className="sr-only">
              Filter AML addresses
            </label>
            <input
              id="aml-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter 0x address, category, reason..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </search>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="AML Screened Watchlist"
          className="table-wrapper"
        >
          <table className="responsive-stack">
            <thead>
              <tr>
                <th>Address</th>
                <th>Category</th>
                <th>Scope</th>
                <th>Source / Reason</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredAddresses.map((item) => (
                <tr key={item.id}>
                  <th scope="row" className="font-mono text-xs">
                    {item.address}
                  </th>
                  <td data-label="Category">
                    <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
                      {item.risk_category}
                    </span>
                  </td>
                  <td data-label="Scope" className="font-mono text-xs">
                    {item.chain_scope}
                  </td>
                  <td data-label="Reason" className="text-xs text-slate-300">
                    <div className="font-mono text-[11px] text-slate-400">
                      {item.source}
                    </div>
                    {item.reason && <div>{item.reason}</div>}
                  </td>
                  <td data-label="Status">
                    {item.is_active === 1 ? (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                        <CheckCircle2
                          className="w-3.5 h-3.5"
                          aria-hidden="true"
                        />
                        Active
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500">
                        <PauseCircle
                          className="w-3.5 h-3.5"
                          aria-hidden="true"
                        />
                        Paused
                      </span>
                    )}
                  </td>
                  <td data-label="Actions">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleToggleActive(item)}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-carbon-950 border border-slate-700 text-slate-200 hover:border-emerald-500"
                      >
                        {item.is_active === 1 ? "Pause" : "Enable"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleDelete(item.id)}
                        aria-label={`Delete ${item.address}`}
                        className="p-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-rose-400 hover:border-rose-500"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {filteredAddresses.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="text-center text-xs text-slate-500 py-6"
                  >
                    No screened addresses matched your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Recent AML Screening Events Log */}
      <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-amber-400" aria-hidden="true" />
          <h3 className="text-base font-bold text-white">
            Recent Automated Screening Hits ({events.length})
          </h3>
        </div>

        {events.length === 0 ? (
          <p className="text-xs text-slate-400">
            Zero sanctioned or exploit wallet hits recorded. Screening is actively guarding wallet saves and invoice settlements.
          </p>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label="Recent AML Screening Events"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Matched Address</th>
                  <th>Context</th>
                  <th>Invoice</th>
                  <th>Action</th>
                  <th>Category</th>
                </tr>
              </thead>
              <tbody>
                {events.map((ev) => (
                  <tr key={ev.id}>
                    <th scope="row" className="font-mono text-xs">
                      {ev.created_at.slice(0, 19).replace("T", " ")}
                    </th>
                    <td data-label="Address" className="font-mono text-xs">
                      {ev.address}
                    </td>
                    <td data-label="Context" className="font-mono text-xs">
                      {ev.context}
                    </td>
                    <td data-label="Invoice" className="font-mono text-xs">
                      {ev.invoice_id || "—"}
                    </td>
                    <td data-label="Action">
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          ev.action_taken === "blocked"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/20 text-amber-300"
                        }`}
                      >
                        <AlertTriangle
                          className="w-3 h-3"
                          aria-hidden="true"
                        />
                        {ev.action_taken}
                      </span>
                    </td>
                    <td data-label="Category" className="font-mono text-xs">
                      {ev.risk_category || "sanctions"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
    </>
  );
}
