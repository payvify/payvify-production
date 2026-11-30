"use client";

import React, { useState } from "react";
import { useAdminStepUp } from "./AdminStepUpDialog";
import { useRouter } from "next/navigation";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Server,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import type { SafeAdminRpcEndpointView } from "@/lib/rpc-manager";
import type { NetworkKey } from "@/lib/chains";

const NETWORK_GROUPS: Array<{
  key: NetworkKey;
  title: string;
  chainLabel: string;
  badge: string;
}> = [
  {
    key: "base",
    title: "Base Mainnet",
    chainLabel: "Chain ID 8453",
    badge: "Mainnet L2",
  },
  {
    key: "polygon",
    title: "Polygon Mainnet",
    chainLabel: "Chain ID 137",
    badge: "Mainnet PoS",
  },
  {
    key: "arbitrum",
    title: "Arbitrum One",
    chainLabel: "Chain ID 42161",
    badge: "Mainnet L2",
  },
  {
    key: "bsc",
    title: "BNB Smart Chain",
    chainLabel: "Chain ID 56",
    badge: "Mainnet EVM",
  },
  {
    key: "solana",
    title: "Solana Mainnet",
    chainLabel: "Mainnet-Beta",
    badge: "SVM Slot",
  },
  {
    key: "bitcoin",
    title: "Bitcoin Mainnet",
    chainLabel: "UTXO Mainnet",
    badge: "Esplora REST",
  },
  {
    key: "base_sepolia",
    title: "Base Sepolia",
    chainLabel: "Chain ID 84532",
    badge: "Testnet",
  },
];

interface NewEndpointDraft {
  label: string;
  url: string;
  priority: number;
  is_enabled: boolean;
}

export function AdminRpcClient({
  initialEndpoints,
  initialEnabledChains,
}: {
  initialEndpoints: SafeAdminRpcEndpointView[];
  initialEnabledChains: string[];
}) {
  const { stepUpFetch, stepUpDialog } = useAdminStepUp();
  const router = useRouter();
  const [endpoints, setEndpoints] =
    useState<SafeAdminRpcEndpointView[]>(initialEndpoints);
  const [enabledChains, setEnabledChains] =
    useState<string[]>(initialEnabledChains);

  const [newForms, setNewForms] = useState<Record<NetworkKey, NewEndpointDraft>>(
    {
      base: { label: "", url: "", priority: 3, is_enabled: true },
      solana: { label: "", url: "", priority: 4, is_enabled: true },
      bitcoin: { label: "", url: "", priority: 3, is_enabled: true },
      litecoin: { label: "", url: "", priority: 3, is_enabled: true },
      dogecoin: { label: "", url: "", priority: 3, is_enabled: true },
      tron: { label: "", url: "", priority: 3, is_enabled: true },
      polygon: { label: "", url: "", priority: 3, is_enabled: true },
      arbitrum: { label: "", url: "", priority: 3, is_enabled: true },
      bsc: { label: "", url: "", priority: 3, is_enabled: true },
      base_sepolia: { label: "", url: "", priority: 3, is_enabled: true },
    }
  );

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<{
    label: string;
    url: string;
    priority: number;
    is_enabled: boolean;
  }>({ label: "", url: "", priority: 1, is_enabled: true });

  const [testingId, setTestingId] = useState<string | null>(null);
  const [testingAll, setTestingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [addingChain, setAddingChain] = useState<NetworkKey | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const toggleChainEnabled = async (chainKey: NetworkKey, checked: boolean) => {
    setBanner(null);
    const nextChains = checked
      ? Array.from(new Set([...enabledChains, chainKey]))
      : enabledChains.filter((k) => k !== chainKey);

    setEnabledChains(nextChains);
    try {
      const res = await fetch("/api/admin/system", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [`chain_enabled_${chainKey}`]: checked,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEnabledChains(enabledChains);
        setBanner({
          type: "error",
          text: data.error || "Failed to update chain routing status.",
        });
        return;
      }
      setEnabledChains(data.enabled_chains || nextChains);
      setBanner({
        type: "success",
        text: `${checked ? "Enabled" : "Paused"} ${chainKey} for new invoice creation.`,
      });
      router.refresh();
    } catch {
      setEnabledChains(enabledChains);
      setBanner({ type: "error", text: "Network error toggling chain state." });
    }
  };

  const handleAddEndpoint = async (
    e: React.FormEvent,
    chainKey: NetworkKey
  ) => {
    e.preventDefault();
    const draft = newForms[chainKey];
    if (!draft.label.trim() || !draft.url.trim()) return;

    setAddingChain(chainKey);
    setBanner(null);
    try {
      const res = await stepUpFetch("/api/admin/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chain_key: chainKey,
          label: draft.label.trim(),
          url: draft.url.trim(),
          priority: draft.priority,
          is_enabled: draft.is_enabled,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to add RPC endpoint.",
        });
        return;
      }

      setNewForms((prev) => ({
        ...prev,
        [chainKey]: {
          label: "",
          url: "",
          priority: Math.min(5, (data.endpoints?.filter((x: SafeAdminRpcEndpointView) => x.chain_key === chainKey).length || 2) + 1),
          is_enabled: true,
        },
      }));
      setEndpoints(data.endpoints);
      setBanner({
        type: "success",
        text: `Encrypted and added "${draft.label.trim()}" to ${chainKey} failover pool.`,
      });
      router.refresh();
    } catch {
      setBanner({ type: "error", text: "Network error adding RPC endpoint." });
    } finally {
      setAddingChain(null);
    }
  };

  const startEditEndpoint = (ep: SafeAdminRpcEndpointView) => {
    setEditingId(ep.id);
    setEditDraft({
      label: ep.label,
      url: "",
      priority: ep.priority,
      is_enabled: ep.is_enabled,
    });
  };

  const saveEditEndpoint = async (e: React.FormEvent, id: string) => {
    e.preventDefault();
    setBusyId(id);
    setBanner(null);
    try {
      const res = await stepUpFetch("/api/admin/rpc", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "edit",
          id,
          label: editDraft.label.trim(),
          url: editDraft.url.trim() || undefined,
          priority: editDraft.priority,
          is_enabled: editDraft.is_enabled,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to update RPC endpoint.",
        });
        return;
      }
      setEndpoints(data.endpoints);
      setEditingId(null);
      setEditDraft({ label: "", url: "", priority: 1, is_enabled: true });
      setBanner({
        type: "success",
        text: "Updated RPC endpoint (URL encrypted with AES-256-GCM and cache invalidated).",
      });
      router.refresh();
    } finally {
      setBusyId(null);
    }
  };

  const patchEndpoint = async (payload: {
    action: "toggle" | "move_up" | "move_down" | "reset_cooldown";
    id: string;
    is_enabled?: boolean;
  }) => {
    setBusyId(payload.id);
    setBanner(null);
    try {
      const res = await stepUpFetch("/api/admin/rpc", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.endpoints) {
        setEndpoints(data.endpoints);
        router.refresh();
      } else {
        setBanner({
          type: "error",
          text: data.error || "Failed to update RPC endpoint.",
        });
      }
    } finally {
      setBusyId(null);
    }
  };

  const deleteEndpoint = async (id: string, label: string) => {
    setBusyId(id);
    setBanner(null);
    try {
      const res = await stepUpFetch(
        `/api/admin/rpc?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.endpoints) {
        setEndpoints(data.endpoints);
        setBanner({
          type: "success",
          text: `Removed "${label}" and re-indexed priority pool.`,
        });
        router.refresh();
      }
    } finally {
      setBusyId(null);
    }
  };

  const handleTestSingle = async (id: string) => {
    setTestingId(id);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/rpc/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.endpoints) {
        setEndpoints(data.endpoints);
        const item = data.results?.[0];
        if (item) {
          setBanner({
            type: item.ok ? "success" : "error",
            text: item.ok
              ? `PASS — ${item.label} (${item.chain_key}): ${item.latency_ms} ms, Height/Slot #${item.block_number}`
              : `FAIL — ${item.label} (${item.chain_key}) placed in cooldown: ${item.error}`,
          });
        }
      }
    } finally {
      setTestingId(null);
    }
  };

  const handleTestAll = async () => {
    setTestingAll(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/rpc/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.endpoints) {
        setEndpoints(data.endpoints);
        const total = data.results?.length || 0;
        const healthy = (data.results || []).filter(
          (r: { ok: boolean }) => r.ok
        ).length;
        setBanner({
          type: healthy === total ? "success" : "error",
          text: `Live RPC Sweep Complete: ${healthy}/${total} endpoints PASS across 7 networks.`,
        });
      }
    } finally {
      setTestingAll(false);
    }
  };

  const renderStatusBadge = (ep: SafeAdminRpcEndpointView) => {
    if (!ep.is_enabled) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-800 text-slate-400">
          Disabled
        </span>
      );
    }
    if (ep.status === "healthy") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/20 text-emerald-300">
          <CheckCircle2 className="w-3 h-3" />
          PASS / Healthy
        </span>
      );
    }
    if (ep.status === "cooldown") {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/20 text-amber-300">
          <Clock className="w-3 h-3" />
          FAIL / Cooldown
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/20 text-rose-300">
        <XCircle className="w-3 h-3" />
        FAIL
      </span>
    );
  };

  return (
    <>
      {stepUpDialog}
    <div className="space-y-6">
      {/* Header & Test All RPCs */}
      <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Server className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">
              Self-Service Multi-Chain RPC Manager &amp; Circuit-Breaker Pool
            </h2>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed max-w-3xl">
            Add, edit, rotate, prioritize, disable, clear cooldowns, or live-probe RPC endpoints across EVM, Solana, and Bitcoin without touching <code className="font-mono">.env</code>. All endpoint URLs are encrypted at rest with <strong className="text-slate-200">AES-256-GCM</strong> and masked in DOM/API responses.
          </p>
        </div>

        <button
          type="button"
          disabled={testingAll}
          onClick={handleTestAll}
          className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 shrink-0"
        >
          {testingAll ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Testing All RPCs...</span>
            </>
          ) : (
            <>
              <Activity className="w-4 h-4" />
              <span>Test All RPCs</span>
            </>
          )}
        </button>
      </div>

      {banner && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-xs ${
            banner.type === "success"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Per-Network Cards */}
      <div className="space-y-6">
        {NETWORK_GROUPS.map((group) => {
          const chainEps = endpoints.filter((e) => e.chain_key === group.key);
          const isChainOn = enabledChains.includes(group.key);
          const draft = newForms[group.key];

          return (
            <section
              key={group.key}
              className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h2 className="text-base font-bold text-white">
                        {group.title}
                      </h2>
                      <span className="px-2 py-0.5 rounded bg-carbon-950 border border-slate-800 text-[11px] font-mono text-slate-400">
                        {group.chainLabel}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[11px] font-semibold text-emerald-300">
                        {group.badge}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {chainEps.length} / 5 encrypted endpoints configured &middot; Automatic failover active
                    </div>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-carbon-950 border border-slate-800 cursor-pointer text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    checked={isChainOn}
                    onChange={(e) =>
                      toggleChainEnabled(group.key, e.target.checked)
                    }
                    className="w-4 h-4 accent-emerald-500"
                  />
                  <span>{isChainOn ? "Chain Enabled" : "Chain Paused"}</span>
                </label>
              </div>

              {/* Endpoints List */}
              <div className="space-y-3">
                {chainEps.map((ep, idx) => (
                  <div
                    key={ep.id}
                    className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-3"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-[11px] font-mono font-bold text-amber-300">
                            P{ep.priority}
                          </span>
                          <span className="text-sm font-bold text-white">
                            {ep.label}
                          </span>
                          {renderStatusBadge(ep)}
                          {ep.last_latency_ms !== null && (
                            <span className="text-[11px] font-mono text-emerald-400">
                              {ep.last_latency_ms} ms
                            </span>
                          )}
                          {ep.last_block_number && (
                            <span className="text-[11px] font-mono text-sky-400">
                              {group.key === "solana" ? "Slot" : "Height"} #
                              {Number(ep.last_block_number).toLocaleString(
                                "en-US"
                              )}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-400">
                          <span className="inline-flex items-center gap-1 text-slate-300">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                            {ep.masked_url}
                          </span>
                          {ep.failure_count > 0 && (
                            <span className="text-amber-300">
                              Failures: {ep.failure_count}
                            </span>
                          )}
                          {ep.cooldown_until && ep.status === "cooldown" && (
                            <span className="text-amber-300">
                              Until{" "}
                              {new Date(ep.cooldown_until).toLocaleTimeString()}
                            </span>
                          )}
                        </div>

                        {ep.last_error && (
                          <div className="text-[11px] font-mono text-rose-300 bg-rose-950/30 border border-rose-500/30 rounded-lg px-2.5 py-1 break-all">
                            Last Error: {ep.last_error}
                          </div>
                        )}
                      </div>

                      {/* Endpoint Action Controls */}
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0 || busyId === ep.id}
                          onClick={() =>
                            patchEndpoint({ action: "move_up", id: ep.id })
                          }
                          aria-label={`Move ${ep.label} up in priority`}
                          title="Move Up Priority"
                          className="p-2 rounded-lg bg-carbon-900 hover:bg-carbon-800 border border-slate-800 text-slate-300 disabled:opacity-35"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={
                            idx === chainEps.length - 1 || busyId === ep.id
                          }
                          onClick={() =>
                            patchEndpoint({ action: "move_down", id: ep.id })
                          }
                          aria-label={`Move ${ep.label} down in priority`}
                          title="Move Down Priority"
                          className="p-2 rounded-lg bg-carbon-900 hover:bg-carbon-800 border border-slate-800 text-slate-300 disabled:opacity-35"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          disabled={testingId === ep.id}
                          onClick={() => handleTestSingle(ep.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-semibold text-sky-300"
                        >
                          {testingId === ep.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Activity className="w-3.5 h-3.5" />
                          )}
                          <span>Test</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            editingId === ep.id
                              ? setEditingId(null)
                              : startEditEndpoint(ep)
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-carbon-900 hover:bg-carbon-800 border border-slate-800 text-xs font-semibold text-slate-200"
                        >
                          <Edit3 className="w-3 h-3" />
                          <span>{editingId === ep.id ? "Cancel" : "Edit"}</span>
                        </button>

                        {(ep.status !== "healthy" || ep.failure_count > 0) && (
                          <button
                            type="button"
                            disabled={busyId === ep.id}
                            onClick={() =>
                              patchEndpoint({
                                action: "reset_cooldown",
                                id: ep.id,
                              })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-xs font-semibold text-amber-300"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Clear Cooldown</span>
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={busyId === ep.id}
                          onClick={() =>
                            patchEndpoint({
                              action: "toggle",
                              id: ep.id,
                              is_enabled: !ep.is_enabled,
                            })
                          }
                          className="px-2.5 py-1.5 rounded-lg bg-carbon-900 hover:bg-carbon-800 border border-slate-800 text-xs font-semibold text-slate-300"
                        >
                          {ep.is_enabled ? "Disable" : "Enable"}
                        </button>

                        <button
                          type="button"
                          disabled={busyId === ep.id}
                          onClick={() => deleteEndpoint(ep.id, ep.label)}
                          aria-label={`Delete ${ep.label}`}
                          className="p-2 rounded-lg bg-carbon-900 hover:bg-rose-950/60 border border-slate-800 text-rose-300"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {/* Inline Edit Form */}
                    {editingId === ep.id && (
                      <form
                        onSubmit={(e) => saveEditEndpoint(e, ep.id)}
                        className="pt-3 border-t border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end"
                      >
                        <div className="md:col-span-3">
                          <label className="block text-[11px] text-slate-400 mb-1">
                            Provider Label
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={80}
                            value={editDraft.label}
                            onChange={(e) =>
                              setEditDraft((d) => ({
                                ...d,
                                label: e.target.value,
                              }))
                            }
                            className="w-full px-3 py-1.5 rounded-lg bg-carbon-900 border border-slate-700 text-xs text-white"
                          />
                        </div>

                        <div className="md:col-span-5">
                          <label className="block text-[11px] text-slate-400 mb-1">
                            Replace HTTPS URL (Leave blank to keep existing encrypted URL)
                          </label>
                          <input
                            type="url"
                            spellCheck={false}
                            value={editDraft.url}
                            onChange={(e) =>
                              setEditDraft((d) => ({
                                ...d,
                                url: e.target.value,
                              }))
                            }
                            placeholder={ep.masked_url}
                            className="w-full px-3 py-1.5 rounded-lg bg-carbon-900 border border-slate-700 text-xs font-mono text-emerald-300"
                          />
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-[11px] text-slate-400 mb-1">
                            Priority
                          </label>
                          <select
                            value={editDraft.priority}
                            onChange={(e) =>
                              setEditDraft((d) => ({
                                ...d,
                                priority: Number(e.target.value),
                              }))
                            }
                            className="w-full px-2.5 py-1.5 rounded-lg bg-carbon-900 border border-slate-700 text-xs font-mono text-white"
                          >
                            {[1, 2, 3, 4, 5].map((p) => (
                              <option key={p} value={p}>
                                P{p}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="md:col-span-2 flex items-center gap-1.5">
                          <button
                            type="submit"
                            disabled={busyId === ep.id}
                            className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400"
                          >
                            <Save className="w-3 h-3" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            className="p-1.5 rounded-lg bg-carbon-900 border border-slate-700 text-slate-400"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                ))}
              </div>

              {/* Add Endpoint Form */}
              {chainEps.length < 5 ? (
                <form
                  onSubmit={(e) => handleAddEndpoint(e, group.key)}
                  className="pt-2 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
                >
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Provider Label
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={80}
                      placeholder="QuickNode Failover"
                      value={draft.label}
                      onChange={(e) =>
                        setNewForms((prev) => ({
                          ...prev,
                          [group.key]: {
                            ...prev[group.key],
                            label: e.target.value,
                          },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                    />
                  </div>

                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      HTTPS RPC / Esplora URL (AES-256-GCM Encrypted)
                    </label>
                    <input
                      type="url"
                      required
                      spellCheck={false}
                      placeholder="https://..."
                      value={draft.url}
                      onChange={(e) =>
                        setNewForms((prev) => ({
                          ...prev,
                          [group.key]: {
                            ...prev[group.key],
                            url: e.target.value,
                          },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-300"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Priority &amp; State
                    </label>
                    <div className="flex items-center gap-2">
                      <select
                        value={draft.priority}
                        onChange={(e) =>
                          setNewForms((prev) => ({
                            ...prev,
                            [group.key]: {
                              ...prev[group.key],
                              priority: Number(e.target.value),
                            },
                          }))
                        }
                        className="flex-1 px-2.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                      >
                        <option value={1}>P1 (Primary)</option>
                        <option value={2}>P2 (Failover 1)</option>
                        <option value={3}>P3 (Failover 2)</option>
                        <option value={4}>P4</option>
                        <option value={5}>P5</option>
                      </select>
                      <input
                        type="checkbox"
                        title="Enable immediately"
                        checked={draft.is_enabled}
                        onChange={(e) =>
                          setNewForms((prev) => ({
                            ...prev,
                            [group.key]: {
                              ...prev[group.key],
                              is_enabled: e.target.checked,
                            },
                          }))
                        }
                        className="w-4 h-4 accent-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={addingChain === group.key}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                    >
                      {addingChain === group.key ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Plus className="w-3.5 h-3.5" />
                      )}
                      <span>Add RPC</span>
                    </button>
                  </div>
                </form>
              ) : (
                <div className="text-xs text-amber-300 font-medium pt-1">
                  Maximum of 5 custom RPC endpoints configured for {group.title}. Delete an endpoint to add another.
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
    </>
  );
}
