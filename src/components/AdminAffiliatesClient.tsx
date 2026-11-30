"use client";

import React, { useState } from "react";
import { useAdminStepUp } from "./AdminStepUpDialog";
import {
  CheckCircle2,
  Copy,
  Check,
  Download,
  ExternalLink,
  Loader2,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Users,
} from "lucide-react";
import { getExplorerTxUrl, type NetworkKey } from "@/lib/chain-constants";
import { toCsvRow } from "@/lib/csv";
import type {
  AdminAffiliatesOverview,
  AdminAffiliateRowSummary,
} from "@/lib/affiliates";

export function AdminAffiliatesClient({
  initialOverview,
}: {
  initialOverview: AdminAffiliatesOverview;
}) {
  const { stepUpFetch, stepUpDialog } = useAdminStepUp();
  const [overview, setOverview] =
    useState<AdminAffiliatesOverview>(initialOverview);

  const [enabled, setEnabled] = useState(initialOverview.config.enabled);
  const [defaultSharePct, setDefaultSharePct] = useState(
    String(initialOverview.config.defaultSharePct)
  );
  const [minPayoutUsd, setMinPayoutUsd] = useState(
    String(initialOverview.config.minPayoutUsd)
  );
  const [savingSettings, setSavingSettings] = useState(false);

  const [activePayoutUserId, setActivePayoutUserId] = useState<string | null>(
    null
  );
  const [payoutTxHash, setPayoutTxHash] = useState("");
  const [payoutNotes, setPayoutNotes] = useState("");
  const [submittingPayout, setSubmittingPayout] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [vipInputs, setVipInputs] = useState<Record<string, string>>({});
  const [savingVipUserId, setSavingVipUserId] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    setFeedback(null);
    try {
      const res = await stepUpFetch("/api/admin/affiliates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_settings",
          enabled,
          default_share_pct: Number(defaultSharePct) || 20,
          min_payout_usd: Number(minPayoutUsd) || 10,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error || "Failed to update affiliate program settings.",
        });
        return;
      }
      setOverview(json.overview);
      setFeedback({
        type: "ok",
        text: "Global affiliate program settings saved and audited.",
      });
    } catch {
      setFeedback({ type: "err", text: "Network error updating settings." });
    } finally {
      setSavingSettings(false);
    }
  };

  const handleExportCsv = () => {
    const cleanEligible = overview.eligibleQueue.filter(
      (r) => r.payout_address && r.aml_clean
    );
    const header =
      "affiliate_id,username,referral_code,chain,token,payout_address,amount_usd";
    const lines = cleanEligible.map((r) =>
      toCsvRow([
        r.user_id,
        r.username,
        r.referral_code,
        r.payout_chain,
        r.payout_token,
        r.payout_address,
        r.unpaid_usd.toFixed(6),
      ])
    );
    const csv = [header, ...lines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `payvify-affiliate-payout-batch-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleRecordPayout = async (row: AdminAffiliateRowSummary) => {
    if (!payoutTxHash.trim()) return;
    setSubmittingPayout(true);
    setFeedback(null);
    try {
      const res = await stepUpFetch("/api/admin/affiliates", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          affiliate_user_id: row.user_id,
          tx_hash: payoutTxHash.trim(),
          notes: payoutNotes.trim() || undefined,
          // The figures (and the CSV) were read at this time, for this amount.
          cutoff: overview.generated_at,
          expected_amount_usd: row.unpaid_usd,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error || "Failed to record affiliate payout.",
        });
        return;
      }
      setOverview(json.overview);
      setActivePayoutUserId(null);
      setPayoutTxHash("");
      setPayoutNotes("");
      setFeedback({
        type: "ok",
        text: `Recorded $${Number(json.amount_usd).toFixed(2)} payout for @${row.username} (${json.settled_count} commissions marked paid).`,
      });
    } catch {
      setFeedback({ type: "err", text: "Network error recording payout." });
    } finally {
      setSubmittingPayout(false);
    }
  };

  const handleSetVipOverride = async (
    userId: string,
    overridePct: number | null
  ) => {
    setSavingVipUserId(userId);
    setFeedback(null);
    try {
      const res = await stepUpFetch("/api/admin/affiliates", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_vip_override",
          affiliate_user_id: userId,
          override_pct: overridePct,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: json.error || "Failed to update VIP rate override.",
        });
        return;
      }
      setOverview(json.overview);
      setFeedback({
        type: "ok",
        text:
          overridePct === null
            ? "Reset affiliate rate to global default."
            : `Updated VIP revenue share override to ${overridePct}%.`,
      });
    } catch {
      setFeedback({ type: "err", text: "Network error updating VIP rate." });
    } finally {
      setSavingVipUserId(null);
    }
  };

  const filteredDirectory = overview.affiliates.filter((a) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      a.username.toLowerCase().includes(q) ||
      a.referral_code.toLowerCase().includes(q) ||
      a.payout_address.toLowerCase().includes(q)
    );
  });

  return (
    <>
      {stepUpDialog}
    <div className="space-y-8">
      {feedback && (
        <div
          role={feedback.type === "err" ? "alert" : "status"}
          className={`p-4 rounded-xl border text-xs font-medium flex items-center gap-2 ${
            feedback.type === "ok"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {feedback.type === "ok" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Global Program Controls */}
      <form
        onSubmit={handleSaveSettings}
        className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-4 h-4 text-emerald-400" />
            <h2 className="text-base font-bold text-white">
              Non-Custodial Affiliate Program Controls (Zero Server Private Keys)
            </h2>
          </div>
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={enabled}
              onChange={(e) => setEnabled(e.target.checked)}
              className="w-4 h-4 accent-emerald-500 rounded"
            />
            <span>Affiliate Accrual Active</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 items-end">
          <div>
            <label
              htmlFor="admin-aff-default-pct"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              Default Revenue Share (% of Protocol Fee)
            </label>
            <input
              id="admin-aff-default-pct"
              type="number"
              min={1}
              max={80}
              step={1}
              value={defaultSharePct}
              onChange={(e) => setDefaultSharePct(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label
              htmlFor="admin-aff-min-usd"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              Minimum Payout Threshold (USD)
            </label>
            <input
              id="admin-aff-min-usd"
              type="number"
              min={1}
              max={10000}
              step={1}
              value={minPayoutUsd}
              onChange={(e) => setMinPayoutUsd(e.target.value)}
              className="w-full px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
            />
          </div>

          <button
            type="submit"
            disabled={savingSettings}
            className="btn-primary-fintech !min-h-0 px-5 py-2.5 rounded-xl text-xs"
          >
            {savingSettings ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <span>Save Program Parameters</span>
            )}
          </button>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          The public affiliate page, its earnings calculator and the guides quote the default share and the minimum
          payout, and show a new value on their own within 15 seconds.
        </p>
      </form>

      {/* Eligible Batch Payout Queue */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-emerald-500/35 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3
              id="admin-eligible-payouts-heading"
              className="text-base font-bold text-white"
            >
              Eligible Payout Queue (&ge; $
              {overview.config.minPayoutUsd.toFixed(2)} USD) &middot;{" "}
              <span className="font-mono text-emerald-400">
                {overview.eligibleQueue.length}
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Export CSV for Safe / Disperse / Phantom batch sending from your hardware wallet, then record the on-chain TX hash.
            </p>
          </div>

          <button
            type="button"
            disabled={overview.eligibleQueue.length === 0}
            onClick={handleExportCsv}
            className="btn-secondary-fintech !min-h-0 px-4 py-2 rounded-xl text-xs disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Export Payout Batch CSV</span>
          </button>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="admin-eligible-payouts-heading"
          className="table-wrapper"
        >
          <table className="min-w-[48rem]">
            <thead>
              <tr>
                <th>Affiliate</th>
                <th>Unpaid USD</th>
                <th>Rail &amp; Token</th>
                <th>Verified Payout Address</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {overview.eligibleQueue.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="text-center text-xs text-slate-400 py-8"
                  >
                    No affiliates currently exceed the $
                    {overview.config.minPayoutUsd.toFixed(2)} payout threshold.
                  </td>
                </tr>
              ) : (
                overview.eligibleQueue.map((row) => {
                  const isExpanded = activePayoutUserId === row.user_id;
                  return (
                    <React.Fragment key={row.user_id}>
                      <tr>
                        <th scope="row" className="text-xs">
                          <div className="font-bold text-white">
                            @{row.username}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {row.referral_code} &middot;{" "}
                            {row.pending_commissions_count} invoices
                          </div>
                        </th>
                        <td className="font-mono tabular-metric text-sm font-extrabold text-emerald-400">
                          ${row.unpaid_usd.toFixed(2)}
                        </td>
                        <td className="font-mono text-xs uppercase text-slate-200">
                          {row.payout_chain} &middot; {row.payout_token}
                        </td>
                        <td className="font-mono text-xs">
                          {row.payout_address ? (
                            <div className="flex items-center gap-2">
                              <span className="text-slate-200">
                                {row.payout_address.slice(0, 10)}...
                                {row.payout_address.slice(-6)}
                              </span>
                              <button
                                type="button"
                                onClick={async () => {
                                  await navigator.clipboard.writeText(
                                    row.payout_address
                                  );
                                  setCopiedAddr(row.user_id);
                                  setTimeout(() => setCopiedAddr(null), 1800);
                                }}
                                className="p-1 rounded bg-carbon-950 border border-slate-800 text-slate-300 hover:text-white"
                                title="Copy payout address"
                              >
                                {copiedAddr === row.user_id ? (
                                  <Check className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                              {row.aml_clean ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                                  <ShieldCheck className="w-3 h-3" />
                                  AML Clean
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                  AML Blocked
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-amber-300">
                              Awaiting wallet setup
                            </span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            disabled={!row.payout_address || !row.aml_clean}
                            onClick={() => {
                              setActivePayoutUserId(
                                isExpanded ? null : row.user_id
                              );
                              setPayoutTxHash("");
                              setPayoutNotes("");
                            }}
                            className="px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                          >
                            {isExpanded ? "Cancel" : "Record Payout"}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={5} className="bg-carbon-950/90 p-4">
                            <div className="flex flex-col sm:flex-row items-stretch sm:items-end gap-3">
                              <div className="flex-1">
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  On-Chain Payout TX Hash / Solana Signature *
                                </label>
                                <input
                                  type="text"
                                  value={payoutTxHash}
                                  onChange={(e) =>
                                    setPayoutTxHash(e.target.value)
                                  }
                                  placeholder={
                                    row.payout_chain === "solana"
                                      ? "5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYj..."
                                      : "0x..."
                                  }
                                  className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-700 text-xs font-mono text-white"
                                />
                              </div>
                              <div className="sm:w-56">
                                <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                                  Batch Note (Optional)
                                </label>
                                <input
                                  type="text"
                                  value={payoutNotes}
                                  onChange={(e) =>
                                    setPayoutNotes(e.target.value)
                                  }
                                  placeholder="Monthly Safe batch"
                                  className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-700 text-xs text-white"
                                />
                              </div>
                              <button
                                type="button"
                                disabled={
                                  submittingPayout || !payoutTxHash.trim()
                                }
                                onClick={() => handleRecordPayout(row)}
                                className="px-4 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40"
                              >
                                {submittingPayout
                                  ? "Recording..."
                                  : "Confirm Mark Paid"}
                              </button>
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* All Affiliates Directory & VIP Override Controls */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            <h3
              id="admin-all-affiliates-heading"
              className="text-base font-bold text-white"
            >
              All Affiliates Directory &amp; VIP Share Overrides
            </h3>
          </div>

          <div className="relative sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search username, code, or wallet..."
              className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
            />
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-labelledby="admin-all-affiliates-heading"
          className="table-wrapper"
        >
          <table className="min-w-[52rem]">
            <thead>
              <tr>
                <th>Merchant / Code</th>
                <th>Clicks / Signups</th>
                <th>Unpaid / Paid USD</th>
                <th>Active Share</th>
                <th>VIP Override (%)</th>
              </tr>
            </thead>
            <tbody>
              {filteredDirectory.map((a) => {
                const inputVal =
                  vipInputs[a.user_id] ??
                  (a.affiliate_rate_override !== null
                    ? String(Math.round(a.affiliate_rate_override * 100))
                    : "");
                return (
                  <tr key={a.user_id}>
                    <th scope="row" className="text-xs">
                      <div className="font-bold text-white">@{a.username}</div>
                      <div className="font-mono text-[11px] text-emerald-400">
                        {a.referral_code}
                      </div>
                    </th>
                    <td className="font-mono tabular-metric text-xs text-slate-300">
                      {a.clicks_count} clicks &middot;{" "}
                      {a.referred_merchants_count} signups
                    </td>
                    <td className="font-mono tabular-metric text-xs">
                      <span className="text-emerald-300 font-semibold">
                        ${a.unpaid_usd.toFixed(2)}
                      </span>{" "}
                      /{" "}
                      <span className="text-slate-400">
                        ${a.paid_usd.toFixed(2)}
                      </span>
                    </td>
                    <td className="font-mono text-xs">
                      <span className="font-bold text-white">
                        {a.effective_share_pct}%
                      </span>{" "}
                      {a.affiliate_rate_override !== null && (
                        <span className="ml-1 px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-300">
                          VIP
                        </span>
                      )}
                    </td>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={90}
                          placeholder={`${overview.config.defaultSharePct}%`}
                          aria-label={`VIP override percent for ${a.username}`}
                          value={inputVal}
                          onChange={(e) =>
                            setVipInputs((prev) => ({
                              ...prev,
                              [a.user_id]: e.target.value,
                            }))
                          }
                          className="w-20 px-2.5 py-1 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                        />
                        <button
                          type="button"
                          disabled={savingVipUserId === a.user_id || !inputVal}
                          onClick={() =>
                            handleSetVipOverride(a.user_id, Number(inputVal))
                          }
                          className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 hover:bg-emerald-500/30 disabled:opacity-40"
                        >
                          Set
                        </button>
                        {a.affiliate_rate_override !== null && (
                          <button
                            type="button"
                            disabled={savingVipUserId === a.user_id}
                            onClick={() => {
                              setVipInputs((prev) => ({
                                ...prev,
                                [a.user_id]: "",
                              }));
                              handleSetVipOverride(a.user_id, null);
                            }}
                            className="px-2 py-1 rounded-lg text-xs text-slate-400 hover:text-white border border-slate-800"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Recent Completed Batch Payouts */}
      {overview.recentPayouts.length > 0 && (
        <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
          <h3
            id="admin-recent-payouts-heading"
            className="text-sm font-bold text-white"
          >
            Completed Affiliate Payout Receipts
          </h3>
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="admin-recent-payouts-heading"
            className="table-wrapper"
          >
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Affiliate</th>
                  <th>Amount</th>
                  <th>Chain</th>
                  <th>TX Hash</th>
                </tr>
              </thead>
              <tbody>
                {overview.recentPayouts.map((p) => (
                  <tr key={p.id}>
                    <th scope="row" className="font-mono text-xs">
                      {new Date(p.created_at).toISOString().slice(0, 10)}
                    </th>
                    <td className="text-xs font-semibold text-white">
                      @{p.username}
                    </td>
                    <td className="font-mono tabular-metric text-xs font-bold text-emerald-400">
                      ${p.amount_usd.toFixed(2)} {p.payout_token}
                    </td>
                    <td className="font-mono text-xs uppercase text-slate-300">
                      {p.payout_chain}
                    </td>
                    <td className="font-mono text-xs">
                      <a
                        href={getExplorerTxUrl(
                          p.payout_chain as NetworkKey,
                          p.tx_hash
                        )}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                      >
                        <span>
                          {p.tx_hash.slice(0, 10)}...{p.tx_hash.slice(-6)}
                        </span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
    </>
  );
}
