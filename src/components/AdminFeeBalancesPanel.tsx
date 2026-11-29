"use client";

import { useCallback, useEffect, useState } from "react";
import { useAdminStepUp } from "./AdminStepUpDialog";
import { Loader2, RefreshCw } from "lucide-react";

interface AccountBalance {
  user_id: string;
  username: string;
  store_names: string;
  balance_usd: number;
  accrued_usd: number;
  paid_usd: number;
  last_entry_at: string | null;
}

interface StoreRow {
  id: string;
  name: string;
  owner: string | null;
  allow_direct_settlement: boolean;
}

interface FeesResponse {
  limit_usd: number;
  balances: AccountBalance[];
  stores: StoreRow[];
}

/**
 * Operator view of fees that could not be taken on-chain: what each account
 * owes, and which stores may take EVM payments without the router.
 */
export function AdminFeeBalancesPanel() {
  const { stepUpFetch, stepUpDialog } = useAdminStepUp();
  const [data, setData] = useState<FeesResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/fees", { cache: "no-store" });
      if (res.ok) {
        setData((await res.json()) as FeesResponse);
        setMessage(null);
      } else {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setMessage(json.error || "Could not load fee balances.");
      }
    } catch {
      setMessage("Could not load fee balances.");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function setDirect(store: StoreRow, allow: boolean) {
    if (
      allow &&
      !window.confirm(
        `Allow "${store.name}" to take USDC/USDT by direct transfer? The platform fee is then not taken on-chain; it is added to the store's fee balance instead.`
      )
    ) {
      return;
    }
    setBusy(store.id);
    try {
      const res = await stepUpFetch("/api/admin/fees", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ merchant_id: store.id, allow_direct_settlement: allow }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setMessage(json.error || "Could not update the store.");
      }
    } catch {
      setMessage("Network error: the store was not updated.");
    } finally {
      setBusy(null);
    }
    await load();
  }

  async function forgive(account: AccountBalance) {
    const note = window.prompt(
      `Forgive the $${account.balance_usd.toFixed(2)} fee balance of ${account.username}? Enter the reason (it is kept in the ledger):`
    );
    if (!note || note.trim().length < 3) return;
    setBusy(account.user_id);
    try {
      const res = await stepUpFetch("/api/admin/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: account.user_id,
          amount_usd: -account.balance_usd,
          note: note.trim(),
        }),
      });
      if (!res.ok) {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setMessage(json.error || "Could not record the adjustment.");
      }
    } catch {
      setMessage("Network error: the adjustment was not recorded.");
    } finally {
      setBusy(null);
    }
    await load();
  }

  return (
    <>
      {stepUpDialog}
    <section className="mt-8 rounded-2xl border border-slate-800 bg-carbon-900/60 p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-white">
            Fees not taken on-chain
          </h2>
          <p className="mt-1 text-xs text-slate-400 leading-relaxed max-w-3xl">
            USDC and USDT payments through the router pay the fee to the
            treasury inside the customer&apos;s transaction. Bitcoin payments, Solana
            payments sent by hand and direct EVM transfers cannot, so their fee
            is recorded here as owed by the merchant. At $
            {(data?.limit_usd ?? 5).toFixed(2)} those payment methods pause for
            that account until the balance is paid.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs text-slate-200 hover:text-white"
        >
          {loading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <RefreshCw className="h-3.5 w-3.5" />
          )}
          Refresh
        </button>
      </div>

      {message && <p className="mt-3 text-xs text-red-300">{message}</p>}

      <h3 className="mt-5 text-xs font-semibold uppercase tracking-wide text-slate-400">
        Balances
      </h3>
      {data && data.balances.length === 0 ? (
        <p className="mt-2 text-xs text-slate-400">
          No account owes a fee. Nothing has been paid on a rail without an
          on-chain fee yet.
        </p>
      ) : (
        <div className="mt-2 overflow-x-auto">
          <table className="w-full text-left text-xs text-slate-200">
            <thead className="text-slate-400">
              <tr>
                <th className="py-2 pr-4 font-medium">Account</th>
                <th className="py-2 pr-4 font-medium">Stores</th>
                <th className="py-2 pr-4 font-medium text-right">Owed</th>
                <th className="py-2 pr-4 font-medium text-right">Accrued</th>
                <th className="py-2 pr-4 font-medium text-right">Paid</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 font-medium" />
              </tr>
            </thead>
            <tbody>
              {(data?.balances ?? []).map((account) => {
                const owed = Math.max(0, account.balance_usd);
                const blocked = owed >= (data?.limit_usd ?? 5);
                return (
                  <tr key={account.user_id} className="border-t border-slate-800">
                    <td className="py-2 pr-4 break-all">{account.username}</td>
                    <td className="py-2 pr-4">{account.store_names}</td>
                    <td className="py-2 pr-4 text-right font-mono text-white">
                      ${owed.toFixed(2)}
                    </td>
                    <td className="py-2 pr-4 text-right font-mono">
                      ${account.accrued_usd.toFixed(2)}
                    </td>
                    <td className="py-2 pr-4 text-right font-mono">
                      ${account.paid_usd.toFixed(2)}
                    </td>
                    <td className="py-2 pr-4">
                      {blocked ? (
                        <span className="text-amber-300">Bitcoin paused</span>
                      ) : (
                        <span className="text-slate-400">Active</span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      {owed > 0 && (
                        <button
                          type="button"
                          disabled={busy === account.user_id}
                          onClick={() => void forgive(account)}
                          className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:text-white disabled:opacity-50"
                        >
                          Forgive
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <h3 className="mt-6 text-xs font-semibold uppercase tracking-wide text-slate-400">
        Direct EVM transfers per store
      </h3>
      <p className="mt-1 text-xs text-slate-400 leading-relaxed max-w-3xl">
        Off by default: every USDC/USDT invoice goes through the router wherever
        one is deployed. Turn it on only for a store whose customers cannot use
        a browser wallet (payments from an exchange, for instance).
      </p>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-left text-xs text-slate-200">
          <tbody>
            {(data?.stores ?? []).map((store) => (
              <tr key={store.id} className="border-t border-slate-800">
                <td className="py-2 pr-4">{store.name}</td>
                <td className="py-2 pr-4 break-all text-slate-400">
                  {store.owner || ""}
                </td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    disabled={busy === store.id}
                    onClick={() => void setDirect(store, !store.allow_direct_settlement)}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50 ${
                      store.allow_direct_settlement
                        ? "bg-amber-500/20 text-amber-200"
                        : "border border-slate-700 text-slate-200"
                    }`}
                  >
                    {store.allow_direct_settlement
                      ? "Direct allowed — turn off"
                      : "Router only — allow direct"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
    </>
  );
}
