"use client";

import React, { useEffect, useState } from "react";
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
  /** What kind of URL the pool expects, shown under the URL field. */
  urlHint: string;
  urlPlaceholder: string;
}> = [
  {
    key: "base",
    title: "Base Mainnet",
    chainLabel: "Chain ID 8453",
    badge: "EVM JSON-RPC",
    urlHint: "An EVM JSON-RPC endpoint for Base (chain ID 8453).",
    urlPlaceholder: "https://base-mainnet.example.com/your-key",
  },
  {
    key: "polygon",
    title: "Polygon Mainnet",
    chainLabel: "Chain ID 137",
    badge: "EVM JSON-RPC",
    urlHint: "An EVM JSON-RPC endpoint for Polygon PoS (chain ID 137).",
    urlPlaceholder: "https://polygon-mainnet.example.com/your-key",
  },
  {
    key: "arbitrum",
    title: "Arbitrum One",
    chainLabel: "Chain ID 42161",
    badge: "EVM JSON-RPC",
    urlHint: "An EVM JSON-RPC endpoint for Arbitrum One (chain ID 42161).",
    urlPlaceholder: "https://arbitrum-mainnet.example.com/your-key",
  },
  {
    key: "bsc",
    title: "BNB Smart Chain",
    chainLabel: "Chain ID 56",
    badge: "EVM JSON-RPC",
    urlHint: "An EVM JSON-RPC endpoint for BNB Smart Chain (chain ID 56).",
    urlPlaceholder: "https://bsc-mainnet.example.com/your-key",
  },
  {
    key: "solana",
    title: "Solana Mainnet",
    chainLabel: "Mainnet-Beta",
    badge: "Solana JSON-RPC",
    urlHint: "A Solana mainnet JSON-RPC endpoint. The first three enabled ones are also used by the legacy Solana settings.",
    urlPlaceholder: "https://solana-mainnet.example.com/your-key",
  },
  {
    key: "bitcoin",
    title: "Bitcoin Mainnet",
    chainLabel: "UTXO Mainnet",
    badge: "Esplora REST",
    urlHint: "The base URL of an Esplora REST API, for example https://mempool.space/api.",
    urlPlaceholder: "https://mempool.space/api",
  },
  {
    key: "litecoin",
    title: "Litecoin Mainnet",
    chainLabel: "UTXO Mainnet",
    badge: "Esplora REST",
    urlHint: "The base URL of a Litecoin Esplora REST API, for example https://litecoinspace.org/api.",
    urlPlaceholder: "https://litecoinspace.org/api",
  },
  {
    key: "dogecoin",
    title: "Dogecoin Mainnet",
    chainLabel: "UTXO Mainnet",
    badge: "dogechain v3 API",
    urlHint: "The base URL of an API with the dogechain.com v3 interface, for example https://dogechain.com/api/v3.",
    urlPlaceholder: "https://dogechain.com/api/v3",
  },
  {
    key: "tron",
    title: "TRON Mainnet",
    chainLabel: "TRC-20",
    badge: "TRON HTTP API",
    urlHint: "The base URL of a TRON HTTP API (wallet and walletsolidity paths), for example https://tron-rpc.publicnode.com.",
    urlPlaceholder: "https://tron-rpc.publicnode.com",
  },
  {
    key: "base_sepolia",
    title: "Base Sepolia",
    chainLabel: "Chain ID 84532",
    badge: "Testnet",
    urlHint: "Test network only. payvify.io refuses testnet invoices whatever is set here.",
    urlPlaceholder: "https://base-sepolia.example.com/your-key",
  },
];

const NETWORK_TITLES = new Map<string, string>(NETWORK_GROUPS.map((g) => [g.key, g.title]));

interface NewEndpointDraft {
  label: string;
  url: string;
  priority: number;
  is_enabled: boolean;
}

const emptyDraft = (priority = 3): NewEndpointDraft => ({ label: "", url: "", priority, is_enabled: true });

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

  // Other tabs change networks and endpoints too: follow the server's values
  // after every router.refresh() so this tab never shows a stale switch.
  const endpointsKey = JSON.stringify(initialEndpoints);
  const chainsKey = initialEnabledChains.join(",");
  useEffect(() => {
    setEndpoints(initialEndpoints);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [endpointsKey]);
  useEffect(() => {
    setEnabledChains(initialEnabledChains);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chainsKey]);

  const [newForms, setNewForms] = useState<Record<NetworkKey, NewEndpointDraft>>(
    {
      base: emptyDraft(),
      solana: emptyDraft(4),
      bitcoin: emptyDraft(),
      litecoin: emptyDraft(),
      dogecoin: emptyDraft(),
      tron: emptyDraft(),
      polygon: emptyDraft(),
      arbitrum: emptyDraft(),
      bsc: emptyDraft(),
      base_sepolia: emptyDraft(),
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
  const [togglingChain, setTogglingChain] = useState<NetworkKey | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const toggleChainEnabled = async (chainKey: NetworkKey, checked: boolean) => {
    setBanner(null);
    const previous = enabledChains;
    const nextChains = checked
      ? Array.from(new Set([...enabledChains, chainKey]))
      : enabledChains.filter((k) => k !== chainKey);

    setEnabledChains(nextChains);
    setTogglingChain(chainKey);
    try {
      // Only the switch that was clicked is sent.
      const res = await fetch("/api/admin/system", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [`chain_enabled_${chainKey}`]: checked,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setEnabledChains(previous);
        setBanner({
          type: "error",
          text: data.error || "Failed to update chain routing status.",
        });
        return;
      }
      setEnabledChains(data.enabled_chains || nextChains);
      setBanner({
        type: "success",
        text: `${NETWORK_TITLES.get(chainKey) ?? chainKey} ${checked ? "is on again for new invoices" : "is paused for new invoices; open invoices are still verified"}.`,
      });
      router.refresh();
    } catch {
      setEnabledChains(previous);
      setBanner({ type: "error", text: "Network error toggling chain state." });
    } finally {
      setTogglingChain(null);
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
        [chainKey]: emptyDraft(
          Math.min(
            5,
            (data.endpoints?.filter((x: SafeAdminRpcEndpointView) => x.chain_key === chainKey).length || 2) + 1
          )
        ),
      }));
      setEndpoints(data.endpoints);
      setBanner({
        type: "success",
        text: `Encrypted and added "${draft.label.trim()}" to the ${NETWORK_TITLES.get(chainKey) ?? chainKey} failover pool.`,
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
    } catch {
      setBanner({ type: "error", text: "Network error: the endpoint was not updated." });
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
    } catch {
      setBanner({ type: "error", text: "Network error: the endpoint was not updated." });
    } finally {
      setBusyId(null);
    }
  };

  const deleteEndpoint = async (ep: SafeAdminRpcEndpointView) => {
    const networkTitle = NETWORK_TITLES.get(ep.chain_key) ?? ep.chain_key;
    const sameChain = endpoints.filter((e) => e.chain_key === ep.chain_key && e.id !== ep.id && e.is_enabled);
    const consequence =
      sameChain.length === 0
        ? "No other endpoint of yours is left on this network: the built-in public endpoints will be used."
        : `${sameChain.length} other enabled endpoint${sameChain.length === 1 ? "" : "s"} stay${sameChain.length === 1 ? "s" : ""} in the pool.`;
    if (
      !window.confirm(
        `Delete "${ep.label}" from the ${networkTitle} pool? Its encrypted URL is removed and cannot be recovered. ${consequence}`
      )
    ) {
      return;
    }
    setBusyId(ep.id);
    setBanner(null);
    try {
      const res = await stepUpFetch(
        `/api/admin/rpc?id=${encodeURIComponent(ep.id)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.endpoints) {
        setEndpoints(data.endpoints);
        if (editingId === ep.id) setEditingId(null);
        setBanner({
          type: "success",
          text: `Removed "${ep.label}" and re-indexed the ${networkTitle} priority pool.`,
        });
        router.refresh();
      } else {
        setBanner({
          type: "error",
          text: data.error || `Could not delete "${ep.label}".`,
        });
      }
    } catch {
      setBanner({ type: "error", text: `Network error: "${ep.label}" was not deleted.` });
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
          const height = item.chain_key === "solana" ? "slot" : "block";
          setBanner({
            type: item.ok ? "success" : "error",
            text: item.ok
              ? `Passed: ${item.label} (${NETWORK_TITLES.get(item.chain_key) ?? item.chain_key}) answered in ${item.latency_ms} ms at ${height} ${Number(item.block_number).toLocaleString("en-US")}.`
              : `Failed: ${item.label} (${NETWORK_TITLES.get(item.chain_key) ?? item.chain_key}) is in cooldown: ${item.error}`,
          });
        }
      } else {
        setBanner({ type: "error", text: data.error || "The endpoint test could not run." });
      }
    } catch {
      setBanner({ type: "error", text: "Network error: the endpoint test could not run." });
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
        const results: Array<{ ok: boolean; chain_key: string }> = data.results || [];
        const total = results.length;
        const healthy = results.filter((r) => r.ok).length;
        const networks = new Set(results.map((r) => r.chain_key)).size;
        setBanner({
          type: healthy === total ? "success" : "error",
          text:
            total === 0
              ? "No endpoints are added yet: every network uses its built-in public endpoints."
              : `Test complete: ${healthy} of ${total} endpoints passed, across ${networks} network${networks === 1 ? "" : "s"}.`,
        });
      } else {
        setBanner({ type: "error", text: data.error || "The endpoint sweep could not run." });
      }
    } catch {
      setBanner({ type: "error", text: "Network error: the endpoint sweep could not run." });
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
            Add, edit, rotate, prioritize, disable, clear cooldowns, or live-probe the endpoints payments are verified through on Base, Polygon, Arbitrum, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON, without touching <code className="font-mono">.env</code>. Your endpoints are tried first, in priority order; the built-in public endpoints follow. All endpoint URLs are encrypted at rest with <strong className="text-slate-200">AES-256-GCM</strong> and masked in DOM/API responses.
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
          aria-live="polite"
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
          const labelId = `rpc-new-label-${group.key}`;
          const urlId = `rpc-new-url-${group.key}`;
          const priorityId = `rpc-new-priority-${group.key}`;
          const hintId = `rpc-new-hint-${group.key}`;

          return (
            <section
              key={group.key}
              id={`rpc-network-${group.key}`}
              tabIndex={-1}
              aria-labelledby={`rpc-network-title-${group.key}`}
              className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5 focus:outline-none"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 id={`rpc-network-title-${group.key}`} className="text-base font-bold text-white">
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
                      {chainEps.length === 0
                        ? "No endpoints of yours yet: the built-in public endpoints are used."
                        : `${chainEps.length} of 5 encrypted endpoints configured, tried before the built-in public ones.`}
                    </div>
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-carbon-950 border border-slate-800 cursor-pointer text-xs font-semibold text-white">
                  <input
                    type="checkbox"
                    checked={isChainOn}
                    disabled={togglingChain === group.key}
                    onChange={(e) =>
                      toggleChainEnabled(group.key, e.target.checked)
                    }
                    aria-label={`${group.title} on for new invoices`}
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
                          <span className="inline-flex items-center gap-1 text-slate-300 break-all">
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
                          aria-label={`Test ${ep.label}`}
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
                          aria-expanded={editingId === ep.id}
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
                          onClick={() => void deleteEndpoint(ep)}
                          aria-label={`Delete ${ep.label}`}
                          title="Delete endpoint"
                          className="p-2 rounded-lg bg-carbon-900 hover:bg-rose-950/60 border border-slate-800 text-rose-300 disabled:opacity-50"
                        >
                          {busyId === ep.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="w-3.5 h-3.5" />
                          )}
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
                          <label htmlFor={`rpc-edit-label-${ep.id}`} className="block text-[11px] text-slate-400 mb-1">
                            Provider Label
                          </label>
                          <input
                            id={`rpc-edit-label-${ep.id}`}
                            type="text"
                            required
                            minLength={2}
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
                          <label htmlFor={`rpc-edit-url-${ep.id}`} className="block text-[11px] text-slate-400 mb-1">
                            Replace HTTPS URL (Leave blank to keep existing encrypted URL)
                          </label>
                          <input
                            id={`rpc-edit-url-${ep.id}`}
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
                          <label htmlFor={`rpc-edit-priority-${ep.id}`} className="block text-[11px] text-slate-400 mb-1">
                            Priority
                          </label>
                          <select
                            id={`rpc-edit-priority-${ep.id}`}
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
                            className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-60"
                          >
                            <Save className="w-3 h-3" />
                            <span>Save</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingId(null)}
                            aria-label="Cancel editing"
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
                    <label htmlFor={labelId} className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Provider Label
                    </label>
                    <input
                      id={labelId}
                      type="text"
                      required
                      minLength={2}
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
                    <label htmlFor={urlId} className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Endpoint URL (encrypted with AES-256-GCM)
                    </label>
                    <input
                      id={urlId}
                      type="url"
                      required
                      spellCheck={false}
                      placeholder={group.urlPlaceholder}
                      aria-describedby={hintId}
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
                    <label htmlFor={priorityId} className="block text-[11px] font-semibold text-slate-400 mb-1">
                      Priority &amp; State
                    </label>
                    <div className="flex items-center gap-2">
                      <select
                        id={priorityId}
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
                        aria-label={`Enable the new ${group.title} endpoint immediately`}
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
                  <p id={hintId} className="sm:col-span-12 text-[11px] text-slate-500 leading-relaxed">
                    {group.urlHint}
                  </p>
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
