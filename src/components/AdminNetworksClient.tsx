"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Coins,
  ExternalLink,
  Info,
  Loader2,
  Lock,
  RefreshCw,
  Save,
  Server,
  Undo2,
  Wallet,
} from "lucide-react";
import { useAdminStepUp } from "./AdminStepUpDialog";
import {
  railLimitConflict,
  type AdminNetworksView,
  type CoinControlView,
  type CoverageRow,
  type NetworkCardView,
} from "@/lib/admin-networks-view";
import type { NetworkKey, SupportedCurrency } from "@/lib/chain-constants";

/** Tabs this panel can send the admin to. */
export type NetworksPanelTarget = "wallets" | "rpc" | "operations";

interface CoinDraft {
  enabled?: boolean;
  /** Raw text of the input; "" means the global limit. */
  min?: string;
  max?: string;
}

interface NetworkDraft {
  chain_enabled?: boolean;
  confirmations?: string;
  coins?: Partial<Record<SupportedCurrency, CoinDraft>>;
}

type Drafts = Partial<Record<NetworkKey, NetworkDraft>>;

const MAX_LIMIT_USD = 10_000_000;

function usd(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function limitText(value: number | null): string {
  return value === null ? "" : String(value);
}

function shortAddress(address: string): string {
  return address.length > 18 ? `${address.slice(0, 8)}...${address.slice(-6)}` : address;
}

/** Validates a limit input: "" (global) or a positive amount with at most 2 decimals. */
function limitInputError(raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return "Use a dollar amount with at most 2 decimals.";
  const value = Number(text);
  if (!(value > 0)) return "Use an amount above 0, or leave it empty for the global limit.";
  if (value > MAX_LIMIT_USD) return `At most ${usd(MAX_LIMIT_USD)}.`;
  return null;
}

function isDraftEmpty(draft: NetworkDraft | undefined): boolean {
  if (!draft) return true;
  if (draft.chain_enabled !== undefined || draft.confirmations !== undefined) return false;
  return !draft.coins || Object.values(draft.coins).every((c) => !c || Object.keys(c).length === 0);
}

/**
 * Puts the chain and price reads of the last live load on top of a newer
 * view: the controls come from the newer view, the router answer and the
 * prices from the live one (they do not change when a switch is saved).
 */
function overlayLive(view: AdminNetworksView, live: AdminNetworksView | null): AdminNetworksView {
  if (!live) return view;
  const liveCards = new Map(live.networks.map((n) => [n.network, n]));
  const networks: NetworkCardView[] = view.networks.map((card) => {
    const liveCard = liveCards.get(card.network);
    if (!liveCard) return card;
    const liveCoins = new Map(liveCard.coins.map((c) => [c.currency, c]));
    const sameRouter = Boolean(
      card.router &&
        liveCard.router &&
        card.router.effective.toLowerCase() === liveCard.router.effective.toLowerCase()
    );
    // The live answers about the fee (EURC on the router, a router charging
    // 0 bps) hold only while the inputs they were computed from are the same.
    const sameFeeInputs =
      (card.router ? sameRouter : true) &&
      card.fee_wallet.usable === liveCard.fee_wallet.usable &&
      card.fee_wallet.effective === liveCard.fee_wallet.effective &&
      view.fee.platform_fee_bps === live.fee.platform_fee_bps;
    return {
      ...card,
      fee_summary: sameFeeInputs ? liveCard.fee_summary : card.fee_summary,
      router: card.router && sameRouter ? { ...card.router, onchain: liveCard.router!.onchain } : card.router,
      coins: card.coins.map((coin) => {
        const liveCoin = liveCoins.get(coin.currency);
        if (!liveCoin) return coin;
        return {
          ...coin,
          price: liveCoin.price,
          fee: sameFeeInputs ? liveCoin.fee : coin.fee,
        };
      }),
    };
  });
  const coverage: CoverageRow[] = networks.flatMap((card) =>
    card.coins.map((coin) => ({
      ...coin,
      network_name: card.name,
      network_enabled: card.enabled,
      fee_wallet_set: card.fee_wallet.usable,
    }))
  );
  return { ...view, networks, coverage, live: live.live };
}

function StatusPill({ card }: { card: NetworkCardView }) {
  const tone =
    card.status === "on"
      ? "bg-emerald-500/20 text-emerald-300"
      : card.status === "paused"
        ? "bg-rose-500/20 text-rose-300"
        : "bg-amber-500/20 text-amber-300";
  return (
    <span className={`px-2.5 py-0.5 rounded-full font-mono text-[11px] font-semibold ${tone}`}>
      {card.status_label}
    </span>
  );
}

function OnOffPill({ on, onLabel = "On", offLabel = "Off" }: { on: boolean; onLabel?: string; offLabel?: string }) {
  return (
    <span
      className={`inline-block px-2 py-0.5 rounded-full font-mono text-[11px] font-semibold ${
        on ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
      }`}
    >
      {on ? onLabel : offLabel}
    </span>
  );
}

function FeeMethodBadge({ coin }: { coin: CoinControlView }) {
  const tone =
    coin.fee.method === "router" || coin.fee.method === "solana_split" || coin.fee.method === "btc_split"
      ? "text-emerald-300"
      : coin.fee.method === "none"
        ? "text-slate-400"
        : "text-amber-300";
  return (
    <span className={`text-[11px] font-semibold ${tone}`} title={coin.fee.note ?? undefined}>
      {coin.fee.label}
    </span>
  );
}

/** The range an invoice in this coin must fit, and the server's words on which limits apply. */
function LimitsText({ coin }: { coin: CoinControlView }) {
  return (
    <span className="font-mono text-[11px] text-slate-200">
      {coin.no_amount_fits ? (
        <span className="font-sans font-semibold text-rose-300">No amount fits</span>
      ) : coin.effective.min_usd === coin.effective.max_usd ? (
        `${usd(coin.effective.min_usd)} only`
      ) : (
        `${usd(coin.effective.min_usd)} to ${usd(coin.effective.max_usd)}`
      )}
      <span className={`block text-[10px] font-sans ${coin.limit_conflict ? "text-rose-300" : "text-slate-500"}`}>
        {coin.limit_note}
      </span>
    </span>
  );
}

export function AdminNetworksClient({
  initialView,
  loadError,
  active = true,
  onOpenTab,
}: {
  initialView: AdminNetworksView | null;
  loadError?: string | null;
  /** The tab is visible: router contracts and prices are read the first time. */
  active?: boolean;
  onOpenTab?: (tab: NetworksPanelTarget, focusId?: string) => void;
}) {
  const router = useRouter();
  const { stepUpFetch, stepUpDialog } = useAdminStepUp();
  const [view, setView] = useState<AdminNetworksView | null>(initialView);
  const [liveView, setLiveView] = useState<AdminNetworksView | null>(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [saving, setSaving] = useState<NetworkKey | null>(null);
  const [messages, setMessages] = useState<Partial<Record<NetworkKey, { type: "success" | "error"; text: string }>>>({});
  const [pageError, setPageError] = useState<string | null>(loadError ?? null);
  const [reloading, setReloading] = useState(false);

  // A newer view from the server (router.refresh() after a change on any tab)
  // replaces the shown controls; unsaved edits stay in their drafts.
  const initialGeneratedAt = initialView?.generated_at ?? "";
  useEffect(() => {
    if (!initialView) return;
    setView((current) => (!current || initialView.generated_at > current.generated_at ? initialView : current));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialGeneratedAt]);

  const loadLive = useCallback(async (refresh: boolean) => {
    setLiveLoading(true);
    setLiveError(null);
    try {
      const res = await fetch(`/api/admin/networks?live=1${refresh ? "&refresh=1" : ""}`, { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { view?: AdminNetworksView; error?: string };
      if (!res.ok || !data.view) {
        setLiveError(data.error || "Could not read the router contracts and prices.");
        return;
      }
      const fresh = data.view;
      setLiveView(fresh);
      setView((current) => (!current || fresh.generated_at > current.generated_at ? fresh : current));
      setPageError(null);
    } catch {
      setLiveError("Network error reading the router contracts and prices.");
    } finally {
      setLiveLoading(false);
    }
  }, []);

  const liveRequested = useRef(false);
  useEffect(() => {
    if (!active || liveRequested.current || !view) return;
    liveRequested.current = true;
    void loadLive(false);
  }, [active, view, loadLive]);

  const reload = async () => {
    setReloading(true);
    try {
      const res = await fetch("/api/admin/networks", { cache: "no-store" });
      const data = (await res.json().catch(() => ({}))) as { view?: AdminNetworksView; error?: string };
      if (res.ok && data.view) {
        setView(data.view);
        setPageError(null);
      } else {
        setPageError(data.error || "Could not load the networks view.");
      }
    } catch {
      setPageError("Network error loading the networks view.");
    } finally {
      setReloading(false);
    }
  };

  if (!view) {
    return (
      <section className="p-6 rounded-2xl bg-carbon-900 border border-rose-500/40 space-y-3" role="alert">
        <div className="flex items-center gap-2 text-rose-200 text-sm font-bold">
          <AlertTriangle className="w-4 h-4" />
          <span>Networks &amp; Coins could not be loaded</span>
        </div>
        <p className="text-xs text-slate-300">
          {pageError || "The settings could not be read."} Nothing was changed.
        </p>
        <button
          type="button"
          onClick={() => void reload()}
          disabled={reloading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
        >
          {reloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          <span>Try again</span>
        </button>
      </section>
    );
  }

  const shown = overlayLive(view, liveView);

  const updateDraft = (network: NetworkKey, update: (draft: NetworkDraft) => NetworkDraft) => {
    setDrafts((prev) => {
      const next = update({ ...(prev[network] ?? {}), coins: { ...(prev[network]?.coins ?? {}) } });
      const out = { ...prev };
      if (isDraftEmpty(next)) delete out[network];
      else out[network] = next;
      return out;
    });
    setMessages((prev) => ({ ...prev, [network]: undefined }));
  };

  const setChainDraft = (card: NetworkCardView, value: boolean) =>
    updateDraft(card.network, (d) => {
      if (value === card.enabled) delete d.chain_enabled;
      else d.chain_enabled = value;
      return d;
    });

  const setConfirmationsDraft = (card: NetworkCardView, value: string) =>
    updateDraft(card.network, (d) => {
      if (value.trim() === String(card.confirmations.value)) delete d.confirmations;
      else d.confirmations = value;
      return d;
    });

  const setCoinDraft = (card: NetworkCardView, coin: CoinControlView, field: keyof CoinDraft, value: boolean | string) =>
    updateDraft(card.network, (d) => {
      const coins = d.coins ?? {};
      const entry: CoinDraft = { ...(coins[coin.currency] ?? {}) };
      const original =
        field === "enabled" ? coin.enabled : field === "min" ? limitText(coin.limit.min_usd) : limitText(coin.limit.max_usd);
      const same = typeof value === "string" ? value.trim() === String(original) : value === original;
      if (same) delete entry[field];
      else (entry as Record<string, boolean | string>)[field] = value;
      if (Object.keys(entry).length === 0) delete coins[coin.currency];
      else coins[coin.currency] = entry;
      d.coins = coins;
      return d;
    });

  const discard = (network: NetworkKey) => {
    setDrafts((prev) => {
      const out = { ...prev };
      delete out[network];
      return out;
    });
    setMessages((prev) => ({ ...prev, [network]: undefined }));
  };

  /** Problems with a card's unsaved edits, by field id. */
  const draftErrors = (card: NetworkCardView): Record<string, string> => {
    const errors: Record<string, string> = {};
    const draft = drafts[card.network];
    if (!draft) return errors;
    if (draft.confirmations !== undefined) {
      const text = draft.confirmations.trim();
      const n = Number(text);
      if (!/^\d+$/.test(text) || n < card.confirmations.min || n > card.confirmations.max) {
        errors.confirmations = `A whole number from ${card.confirmations.min} to ${card.confirmations.max}.`;
      }
    }
    for (const coin of card.coins) {
      const cd = draft.coins?.[coin.currency];
      const minText = cd?.min ?? limitText(coin.limit.min_usd);
      const maxText = cd?.max ?? limitText(coin.limit.max_usd);
      const minErr = cd?.min !== undefined ? limitInputError(cd.min) : null;
      const maxErr = cd?.max !== undefined ? limitInputError(cd.max) : null;
      if (minErr) errors[`${coin.currency}:min`] = minErr;
      if (maxErr) errors[`${coin.currency}:max`] = maxErr;
      if (minErr || maxErr) continue;
      if (minText.trim() && maxText.trim() && Number(minText) > Number(maxText)) {
        errors[`${coin.currency}:min`] = "The minimum is above the maximum.";
        continue;
      }
      // The server's rule: limits being edited must fit the global range.
      // Limits saved earlier are not re-checked here, so a coin switch alone
      // is never held back by them.
      if (cd?.min === undefined && cd?.max === undefined) continue;
      const conflict = railLimitConflict(
        {
          minUsd: minText.trim() ? Number(minText.trim()) : null,
          maxUsd: maxText.trim() ? Number(maxText.trim()) : null,
        },
        { minUsd: shown.global_limits.min_usd, maxUsd: shown.global_limits.max_usd }
      );
      if (conflict?.kind === "min_above_global_max") {
        errors[`${coin.currency}:min`] = `Above the global maximum of ${usd(conflict.global_usd)}: no invoice could be paid in this coin.`;
      } else if (conflict?.kind === "max_below_global_min") {
        errors[`${coin.currency}:max`] = `Below the global minimum of ${usd(conflict.global_usd)}: no invoice can be that small.`;
      }
    }
    return errors;
  };

  const save = async (card: NetworkCardView) => {
    const draft = drafts[card.network];
    if (!draft) return;
    const errors = draftErrors(card);
    if (Object.keys(errors).length > 0) {
      setMessages((prev) => ({ ...prev, [card.network]: { type: "error", text: "Fix the highlighted fields first." } }));
      return;
    }
    const patch: {
      network: NetworkKey;
      chain_enabled?: boolean;
      confirmations?: number;
      coins?: Record<string, { enabled?: boolean; min_usd?: number | null; max_usd?: number | null }>;
    } = { network: card.network };
    if (draft.chain_enabled !== undefined) patch.chain_enabled = draft.chain_enabled;
    if (draft.confirmations !== undefined) patch.confirmations = Number(draft.confirmations.trim());
    for (const coin of card.coins) {
      const cd = draft.coins?.[coin.currency];
      if (!cd) continue;
      const entry: { enabled?: boolean; min_usd?: number | null; max_usd?: number | null } = {};
      if (cd.enabled !== undefined) entry.enabled = cd.enabled;
      if (cd.min !== undefined) entry.min_usd = cd.min.trim() ? Number(cd.min.trim()) : null;
      if (cd.max !== undefined) entry.max_usd = cd.max.trim() ? Number(cd.max.trim()) : null;
      if (Object.keys(entry).length > 0) {
        patch.coins = { ...(patch.coins ?? {}), [coin.currency]: entry };
      }
    }

    setSaving(card.network);
    setMessages((prev) => ({ ...prev, [card.network]: undefined }));
    try {
      const init: RequestInit = {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      };
      // Confirmations decide when a payment counts: they need the master PIN
      // or a 2FA code. Switches and limits do not.
      let res = patch.confirmations !== undefined
        ? await stepUpFetch("/api/admin/networks", init)
        : await fetch("/api/admin/networks", init);
      if (res.status === 403 && patch.confirmations === undefined) {
        const body = (await res.clone().json().catch(() => ({}))) as { code?: string };
        if (body.code === "STEP_UP_REQUIRED") res = await stepUpFetch("/api/admin/networks", init);
      }
      const data = (await res.json().catch(() => ({}))) as {
        updated?: boolean;
        summary?: string[];
        view?: AdminNetworksView;
        error?: string;
      };
      if (!res.ok) {
        setMessages((prev) => ({
          ...prev,
          [card.network]: { type: "error", text: data.error || "The changes were not saved." },
        }));
        return;
      }
      if (data.view) {
        const fresh = data.view;
        setView((current) => (!current || fresh.generated_at >= current.generated_at ? fresh : current));
      }
      discard(card.network);
      setMessages((prev) => ({
        ...prev,
        [card.network]: {
          type: "success",
          text: data.updated
            ? `Saved: ${(data.summary ?? []).join("; ")}.`
            : "Nothing had changed, so nothing was saved.",
        },
      }));
      router.refresh();
    } catch {
      setMessages((prev) => ({
        ...prev,
        [card.network]: { type: "error", text: "Network error: the changes were not saved." },
      }));
    } finally {
      setSaving(null);
    }
  };

  const liveLabel = shown.live.loaded_at
    ? `Router contracts and prices read at ${new Date(shown.live.loaded_at).toLocaleTimeString()}.`
    : liveLoading
      ? "Reading the router contracts and prices..."
      : "Router contracts and prices are not read yet.";

  // Coins whose saved limits fall outside the global range, for example after
  // the global range was changed in Kill-Switches & Fees.
  const limitConflicts = shown.coverage.filter((row) => row.limit_conflict !== null);

  return (
    <>
      {stepUpDialog}
      <div className="space-y-6">
        {/* Summary */}
        <section
          data-tour="networks-summary"
          className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <Coins className="w-5 h-5 text-emerald-400" aria-hidden="true" />
                <h2 className="text-xl font-bold text-white">Networks &amp; Coins</h2>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed max-w-3xl">
                Every network and every coin customers can pay with, how the platform fee is taken on each, and the
                switches and limits for each one. Turning a network or a coin off stops new invoices and new customer
                choices on it at once; invoices already created keep being verified and settled. Limits per coin can
                only narrow the global range. Confirmations need your master PIN or a 2FA code. The counts of networks,
                coins and network and coin pairs on the public pages, the docs and the guides include only what is on.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadLive(true)}
              disabled={liveLoading}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-60 shrink-0"
            >
              {liveLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
              <span>{liveLoading ? "Reading contracts and prices..." : "Refresh live data"}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800">
              <div className="text-[11px] text-slate-400">Coins offered</div>
              <div className="text-lg font-bold font-mono text-white">
                {shown.totals.offered} of {shown.totals.rails}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800">
              <div className="text-[11px] text-slate-400">Networks on</div>
              <div className="text-lg font-bold font-mono text-white">
                {shown.totals.networks_on} of {shown.totals.networks}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800">
              <div className="text-[11px] text-slate-400">Platform fee</div>
              <div className="text-lg font-bold font-mono text-white">
                {shown.fee.promo_zero_fee
                  ? "0% (promotion)"
                  : `${(shown.fee.platform_fee_bps / 100).toFixed(2)}%`}
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800">
              <div className="text-[11px] text-slate-400">Global invoice range</div>
              <div className="text-sm font-bold font-mono text-white">
                {usd(shown.global_limits.min_usd)} to {usd(shown.global_limits.max_usd)}
              </div>
            </div>
          </div>
          {limitConflicts.length > 0 && (
            <p
              data-tour="networks-limit-conflicts"
              className="flex items-start gap-2 p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 leading-relaxed"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                {`${limitConflicts.length === 1 ? "One coin has" : `${limitConflicts.length} coins have`} limits outside the global invoice range (${usd(
                  shown.global_limits.min_usd
                )} to ${usd(shown.global_limits.max_usd)}): ${limitConflicts
                  .map((row) => `${row.currency} on ${row.network_name}${row.no_amount_fits ? " (no amount fits)" : ""}`)
                  .join(", ")}. Change the limits in the network's card below, or the global range in Kill-Switches & Fees.`}
              </span>
            </p>
          )}
          <p className="text-[11px] text-slate-500" aria-live="polite">
            {liveLabel}
            {liveError ? ` ${liveError}` : ""}
          </p>
        </section>

        {/* Coverage matrix */}
        <section
          data-tour="networks-coverage"
          aria-labelledby="networks-coverage-title"
          className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
            <div>
              <h2 id="networks-coverage-title" className="text-base font-bold text-white">
                Coverage of all {shown.totals.rails} coins
              </h2>
              <p className="text-xs text-slate-400">
                Saved state. Edit a row in its network&apos;s card below.
              </p>
            </div>
          </div>
          <div tabIndex={0} role="region" aria-label="Coverage of every network and coin" className="table-wrapper">
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Coin</th>
                  <th>Network</th>
                  <th>Coin switch</th>
                  <th>Limits (USD)</th>
                  <th>Fee</th>
                  <th>Fee wallet</th>
                  <th>Contract or mint</th>
                  <th>Price</th>
                </tr>
              </thead>
              <tbody>
                {shown.coverage.map((row) => (
                  <tr key={row.rail_key}>
                    <th scope="row" className="text-xs">
                      <span className="block font-bold text-white">
                        {row.currency} on {row.network_name}
                      </span>
                      <span className="block text-[10px] font-normal text-slate-500">{row.token_standard}</span>
                    </th>
                    <td data-label="Network">
                      <OnOffPill on={row.network_enabled} offLabel="Paused" />
                    </td>
                    <td data-label="Coin switch">
                      <OnOffPill on={row.enabled} />
                    </td>
                    <td data-label="Limits">
                      <LimitsText coin={row} />
                    </td>
                    <td data-label="Fee">
                      <FeeMethodBadge coin={row} />
                    </td>
                    <td data-label="Fee wallet" className="text-[11px]">
                      {row.fee_wallet_set ? (
                        <span className="text-emerald-300">Set</span>
                      ) : (
                        <span className="text-amber-300">Missing</span>
                      )}
                    </td>
                    <td data-label="Contract" className="text-[11px] font-mono">
                      {row.contract ? (
                        row.explorer_url ? (
                          <a
                            href={row.explorer_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                            aria-label={`${row.currency} contract on ${row.network_name} in the block explorer`}
                          >
                            {shortAddress(row.contract)}
                            <ExternalLink className="w-3 h-3" aria-hidden="true" />
                          </a>
                        ) : (
                          shortAddress(row.contract)
                        )
                      ) : (
                        <span className="font-sans text-slate-400">Native coin</span>
                      )}
                    </td>
                    <td data-label="Price" className="text-[11px]">
                      <span
                        className={
                          row.price.state === "unavailable"
                            ? "text-rose-300"
                            : row.price.state === "not_checked"
                              ? "text-slate-500"
                              : "text-slate-200"
                        }
                      >
                        {row.price.state === "not_checked" && liveLoading ? "Checking..." : row.price.label}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* One card per network */}
        <div data-tour="networks-cards" className="space-y-6">
          {shown.networks.map((card) => {
            const draft = drafts[card.network];
            const dirty = !isDraftEmpty(draft);
            const errors = draftErrors(card);
            const netOn = draft?.chain_enabled ?? card.enabled;
            const confText = draft?.confirmations ?? String(card.confirmations.value);
            const confirmationsChanged = draft?.confirmations !== undefined;
            const message = messages[card.network];
            const idBase = `network-${card.network}`;
            return (
              <section
                key={card.network}
                id={`${idBase}-card`}
                aria-labelledby={`${idBase}-title`}
                className={`p-6 rounded-2xl bg-carbon-900 border space-y-5 ${
                  dirty ? "border-amber-500/40" : "border-slate-800"
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 id={`${idBase}-title`} className="text-base font-bold text-white">
                      {card.name}
                    </h3>
                    <span className="px-2 py-0.5 rounded bg-carbon-950 border border-slate-800 text-[11px] font-mono text-slate-400">
                      {card.chain_label}
                    </span>
                    <StatusPill card={card} />
                  </div>
                  <label
                    className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl border cursor-pointer text-xs font-semibold ${
                      netOn ? "bg-carbon-950 border-emerald-500/30 text-white" : "bg-rose-950/25 border-rose-500/40 text-rose-200"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={netOn}
                      onChange={(e) => setChainDraft(card, e.target.checked)}
                      className="w-4 h-4 accent-emerald-500"
                    />
                    <span>{netOn ? "Network on" : "Network paused"}</span>
                    {draft?.chain_enabled !== undefined && <span className="text-amber-300">(not saved)</span>}
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                  {/* Confirmations */}
                  <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor={`${idBase}-confirmations`} className="text-xs font-semibold text-slate-300">
                        Confirmations
                      </label>
                      {card.confirmations.editable && (
                        <span className="inline-flex items-center gap-1 text-[10px] text-amber-300">
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          Step-up
                        </span>
                      )}
                    </div>
                    {card.confirmations.editable ? (
                      <>
                        <input
                          id={`${idBase}-confirmations`}
                          type="number"
                          inputMode="numeric"
                          min={card.confirmations.min}
                          max={card.confirmations.max}
                          step={1}
                          value={confText}
                          aria-invalid={Boolean(errors.confirmations)}
                          aria-describedby={`${idBase}-confirmations-note`}
                          onChange={(e) => setConfirmationsDraft(card, e.target.value)}
                          className={`w-full px-3 py-2 rounded-lg bg-carbon-900 border text-xs font-mono text-white ${
                            errors.confirmations ? "border-rose-500/60" : confirmationsChanged ? "border-amber-500/50" : "border-slate-800"
                          }`}
                        />
                        <p id={`${idBase}-confirmations-note`} className="text-[11px] text-slate-400 leading-relaxed">
                          {errors.confirmations ?? `${card.confirmations.note} From ${card.confirmations.min} to ${card.confirmations.max}; saving a change asks for your master PIN or a 2FA code.`}
                        </p>
                      </>
                    ) : (
                      <p id={`${idBase}-confirmations`} className="text-[11px] text-slate-200 leading-relaxed">
                        {card.confirmations.note}
                      </p>
                    )}
                  </div>

                  {/* Fee */}
                  <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
                    <div className="text-xs font-semibold text-slate-300">How the fee is taken</div>
                    <p className="text-[11px] text-slate-200 leading-relaxed">{card.fee_summary}</p>
                  </div>

                  {/* Fee wallet */}
                  <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-300">Fee wallet</div>
                      <span
                        className={`text-[11px] font-mono ${
                          card.fee_wallet.usable ? "text-emerald-400" : "text-amber-300"
                        }`}
                      >
                        {card.fee_wallet.status_label}
                      </span>
                    </div>
                    {card.fee_wallet.effective ? (
                      card.fee_wallet.explorer_url ? (
                        <a
                          href={card.fee_wallet.explorer_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-300 hover:underline break-all"
                        >
                          {card.fee_wallet.effective}
                          <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                        </a>
                      ) : (
                        <div className="text-[11px] font-mono text-slate-300 break-all">{card.fee_wallet.effective}</div>
                      )
                    ) : (
                      <div className="text-[11px] text-slate-500">None in use</div>
                    )}
                    {card.fee_wallet.differs && card.fee_wallet.saved && (
                      <div className="text-[11px] text-slate-400 break-all">
                        Saved value: <span className="font-mono">{card.fee_wallet.saved}</span>
                      </div>
                    )}
                    <p className="text-[11px] text-slate-400 leading-relaxed">{card.fee_wallet.purpose}</p>
                    <button
                      type="button"
                      onClick={() => onOpenTab?.("wallets", `wallet-treasury-${card.network}`)}
                      disabled={!onOpenTab}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300 disabled:opacity-50"
                    >
                      <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Edit in Wallets &amp; Contracts</span>
                    </button>
                  </div>

                  {/* Router (EVM) or RPC */}
                  {card.router ? (
                    <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
                      <div className="text-xs font-semibold text-slate-300">Router contract</div>
                      {card.router.valid ? (
                        card.router.explorer_url ? (
                          <a
                            href={card.router.explorer_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-300 hover:underline break-all"
                          >
                            {card.router.effective}
                            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </a>
                        ) : (
                          <div className="text-[11px] font-mono text-slate-300 break-all">{card.router.effective}</div>
                        )
                      ) : (
                        <div className="text-[11px] text-slate-400">
                          {card.router.effective ? "The saved router is not a valid address." : "No router contract set."}
                        </div>
                      )}
                      {card.router.source === "env" && (
                        <div className="text-[11px] text-sky-300">From the environment variable {card.router.env_key}.</div>
                      )}
                      {card.router.onchain.state === "ok" && card.router.onchain.fee_bps !== null && (
                        <div className="text-[11px] text-slate-200">
                          On-chain fee:{" "}
                          <span className="font-mono font-bold text-white">
                            {card.router.onchain.fee_bps} bps ({(card.router.onchain.fee_bps / 100).toFixed(2)}%)
                          </span>
                          {card.router.onchain.version && (
                            <span className="text-slate-400"> &middot; version {card.router.onchain.version}</span>
                          )}
                        </div>
                      )}
                      {card.router.onchain.state === "unreadable" && (
                        <div className="text-[11px] text-rose-300">
                          Could not read the contract: every endpoint failed or the address is not a PayvifyRouter.
                        </div>
                      )}
                      {card.router.onchain.state === "not_loaded" && (
                        <div className="text-[11px] text-slate-500">
                          {liveLoading ? "Reading the contract..." : "On-chain fee not read yet."}
                        </div>
                      )}
                      {card.router.onchain.notes.map((note) => (
                        <p
                          key={note}
                          className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed"
                        >
                          {note}
                        </p>
                      ))}
                    </div>
                  ) : null}

                  <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-semibold text-slate-300">RPC endpoints</div>
                      <span
                        className={`text-[11px] font-mono ${
                          card.rpc.state === "healthy"
                            ? "text-emerald-400"
                            : card.rpc.state === "degraded"
                              ? "text-amber-300"
                              : "text-slate-400"
                        }`}
                      >
                        {card.rpc.state === "healthy"
                          ? "Healthy"
                          : card.rpc.state === "degraded"
                            ? "Degraded"
                            : "Built-in only"}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-200 leading-relaxed">{card.rpc.summary}</p>
                    {card.rpc.last_checked_at && (
                      <p className="text-[11px] text-slate-500">
                        Last checked {new Date(card.rpc.last_checked_at).toLocaleString()}.
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={() => onOpenTab?.("rpc", `rpc-network-${card.network}`)}
                      disabled={!onOpenTab}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-[11px] font-semibold text-sky-300 disabled:opacity-50"
                    >
                      <Server className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Open in Multi-RPC Pool</span>
                    </button>
                  </div>
                </div>

                {/* Coins */}
                <div
                  tabIndex={0}
                  role="region"
                  aria-label={`Coins on ${card.name}`}
                  className="table-wrapper"
                >
                  <table className="responsive-stack">
                    <thead>
                      <tr>
                        <th>Coin</th>
                        <th>Contract or mint</th>
                        <th>Decimals</th>
                        <th>Price</th>
                        <th>Fee</th>
                        <th>On</th>
                        <th>Min USD</th>
                        <th>Max USD</th>
                      </tr>
                    </thead>
                    <tbody>
                      {card.coins.map((coin) => {
                        const cd = draft?.coins?.[coin.currency];
                        const coinOn = cd?.enabled ?? coin.enabled;
                        const minValue = cd?.min ?? limitText(coin.limit.min_usd);
                        const maxValue = cd?.max ?? limitText(coin.limit.max_usd);
                        const minError = errors[`${coin.currency}:min`];
                        const maxError = errors[`${coin.currency}:max`];
                        const rowId = `${idBase}-${coin.currency}`;
                        // Saved limits outside the global range; hidden while the admin edits them.
                        const savedConflict =
                          cd?.min === undefined && cd?.max === undefined ? coin.limit_conflict : null;
                        const minConflict = savedConflict?.kind === "min_above_global_max";
                        const maxConflict = savedConflict?.kind === "max_below_global_min";
                        return (
                          <tr key={coin.rail_key}>
                            <th scope="row" className="text-xs">
                              <span className="block font-bold text-white">{coin.currency}</span>
                              <span className="block text-[10px] font-normal text-slate-500">
                                {coin.token_standard} &middot; {coin.name}
                              </span>
                              {savedConflict && (
                                <span
                                  id={`${rowId}-limit-conflict`}
                                  className="block mt-1 max-w-[16rem] text-[10px] font-normal text-rose-300 leading-relaxed"
                                >
                                  {coin.limit_note}
                                </span>
                              )}
                            </th>
                            <td data-label="Contract" className="text-[11px] font-mono">
                              {coin.contract ? (
                                coin.explorer_url ? (
                                  <a
                                    href={coin.explorer_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 text-sky-300 hover:underline"
                                  >
                                    {shortAddress(coin.contract)}
                                    <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                  </a>
                                ) : (
                                  shortAddress(coin.contract)
                                )
                              ) : (
                                <span className="font-sans text-slate-400">Native coin</span>
                              )}
                            </td>
                            <td data-label="Decimals" className="text-[11px] font-mono">
                              {coin.decimals}
                            </td>
                            <td data-label="Price" className="text-[11px]">
                              <span className={coin.price.state === "unavailable" ? "text-rose-300" : "text-slate-300"}>
                                {coin.price.state === "not_checked" && liveLoading ? "Checking..." : coin.price.label}
                              </span>
                            </td>
                            <td data-label="Fee">
                              <FeeMethodBadge coin={coin} />
                              {coin.fee.note && (
                                <span className="block text-[10px] text-slate-500 leading-relaxed max-w-[16rem]">
                                  {coin.fee.note}
                                </span>
                              )}
                            </td>
                            <td data-label="On">
                              <label className="inline-flex items-center gap-1.5 text-[11px]">
                                <input
                                  type="checkbox"
                                  checked={coinOn}
                                  onChange={(e) => setCoinDraft(card, coin, "enabled", e.target.checked)}
                                  aria-label={`${coin.currency} on ${card.short_name} on`}
                                  className="w-4 h-4 accent-emerald-500"
                                />
                                <span className={coinOn ? "text-emerald-300" : "text-rose-300"}>{coinOn ? "On" : "Off"}</span>
                                {cd?.enabled !== undefined && <span className="text-amber-300">(not saved)</span>}
                              </label>
                            </td>
                            <td data-label="Min USD">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={minValue}
                                placeholder="Global"
                                aria-label={`Minimum invoice in USD for ${coin.currency} on ${card.short_name}`}
                                aria-invalid={Boolean(minError) || minConflict}
                                aria-describedby={
                                  minError ? `${rowId}-min-error` : minConflict ? `${rowId}-limit-conflict` : undefined
                                }
                                onChange={(e) => setCoinDraft(card, coin, "min", e.target.value)}
                                className={`w-24 px-2 py-1.5 rounded-lg bg-carbon-900 border text-xs font-mono text-white placeholder:text-slate-600 ${
                                  minError || minConflict
                                    ? "border-rose-500/60"
                                    : cd?.min !== undefined
                                      ? "border-amber-500/50"
                                      : "border-slate-800"
                                }`}
                              />
                              {minError && (
                                <span id={`${rowId}-min-error`} className="block mt-1 text-[10px] text-rose-300">
                                  {minError}
                                </span>
                              )}
                            </td>
                            <td data-label="Max USD">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={maxValue}
                                placeholder="Global"
                                aria-label={`Maximum invoice in USD for ${coin.currency} on ${card.short_name}`}
                                aria-invalid={Boolean(maxError) || maxConflict}
                                aria-describedby={
                                  maxError ? `${rowId}-max-error` : maxConflict ? `${rowId}-limit-conflict` : undefined
                                }
                                onChange={(e) => setCoinDraft(card, coin, "max", e.target.value)}
                                className={`w-28 px-2 py-1.5 rounded-lg bg-carbon-900 border text-xs font-mono text-white placeholder:text-slate-600 ${
                                  maxError || maxConflict
                                    ? "border-rose-500/60"
                                    : cd?.max !== undefined
                                      ? "border-amber-500/50"
                                      : "border-slate-800"
                                }`}
                              />
                              {maxError && (
                                <span id={`${rowId}-max-error`} className="block mt-1 text-[10px] text-rose-300">
                                  {maxError}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-h-[1.25rem]" role="status" aria-live="polite">
                    {message && (
                      <span
                        className={`inline-flex items-start gap-1.5 text-xs ${
                          message.type === "success" ? "text-emerald-300" : "text-rose-300"
                        }`}
                      >
                        {message.type === "success" ? (
                          <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                        ) : (
                          <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" aria-hidden="true" />
                        )}
                        {message.text}
                      </span>
                    )}
                    {!message && dirty && (
                      <span className="text-xs text-amber-300">
                        Unsaved changes{confirmationsChanged ? ": saving asks for your master PIN or a 2FA code" : ""}.
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => discard(card.network)}
                      disabled={!dirty || saving === card.network}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-700 text-xs font-semibold text-slate-200 disabled:opacity-40"
                    >
                      <Undo2 className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Discard</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void save(card)}
                      disabled={!dirty || saving === card.network}
                      className="inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      {saving === card.network ? (
                        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Save className="w-4 h-4" aria-hidden="true" />
                      )}
                      <span>Save {card.short_name}</span>
                    </button>
                  </div>
                </div>
              </section>
            );
          })}
        </div>

        <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="inline-flex items-start gap-2 text-xs text-slate-400 leading-relaxed">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-slate-500" aria-hidden="true" />
            <span>
              Base Sepolia (testnet) is not listed: payvify.io refuses testnet invoices whatever its switch says. Its
              switch is in Kill-Switches &amp; Fees, {shown.testnet.enabled ? "where it is on" : "where it is off"}.
            </span>
          </p>
          {onOpenTab && (
            <button
              type="button"
              onClick={() => onOpenTab("operations")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-700 text-xs font-semibold text-slate-200 shrink-0"
            >
              <span>Open Kill-Switches &amp; Fees</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    </>
  );
}
