"use client";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { useAdminStepUp } from "./AdminStepUpDialog";
import { Loader2, RefreshCw } from "lucide-react";
import { describeFeeBalance, type FeeBalanceState } from "@/lib/fee-ledger";

export interface AccountBalance {
  user_id: string;
  username: string;
  store_names: string;
  /** The raw ledger sum (6 decimals); negative when the account is in credit. */
  balance_usd: number;
  accrued_usd: number;
  paid_usd: number;
  last_entry_at: string | null;
  /** The server's own answer (describeFeeBalance), when GET /api/admin/fees sends it. */
  blocked?: boolean;
}

export interface StoreRow {
  id: string;
  name: string;
  owner: string | null;
  /** The owner's user id, when GET /api/admin/fees sends it. */
  owner_id?: string | null;
  allow_direct_settlement: boolean;
}

export interface FeesResponse {
  limit_usd: number;
  balances: AccountBalance[];
  stores: StoreRow[];
}

/** The rails a balance at the limit pauses: every rail whose fee is not taken in the payment. */
const DIRECT_RAILS = "Bitcoin, Litecoin, Dogecoin, TRON (USDT and TRX), native ETH, POL and BNB, and any direct transfer";

/** The name listAccountFeeBalances gives an account whose user row no longer exists. */
const DELETED_ACCOUNT_LABEL = "(deleted account)";

function usd(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Whole micro-dollars: the ledger keeps 6 decimals (NUMERIC(18,6)). */
function toMicros(value: number): number {
  return Math.round((Number(value) || 0) * 1_000_000);
}

/**
 * What the invoice gate decides for an account: describeFeeBalance, the
 * function the server runs on the same ledger sum, so the amount is rounded
 * to cents before it is compared with the limit (a sum of 4.996 is $5.00 and
 * pauses the direct rails). When the API sends its own `blocked`, that answer
 * is shown as it is.
 */
export function feeBalanceStatus(account: Pick<AccountBalance, "balance_usd" | "blocked">): {
  owedUsd: number;
  blocked: boolean;
} {
  const state = describeFeeBalance(Number(account.balance_usd) || 0);
  return {
    owedUsd: state.balanceUsd,
    blocked: typeof account.blocked === "boolean" ? account.blocked : state.blocked,
  };
}

/**
 * What forgiving `amountUsd` (as typed, in dollars and cents) of an account's
 * raw ledger balance does: whether it clears the whole balance (the amount
 * shown, rounded to cents, also clears the fractions of a cent the ledger
 * keeps), the amount to send, and the balance afterwards as the gate will
 * see it. Worked out in micro-dollars, as the ledger stores it.
 */
export function previewForgive(
  balanceUsd: number,
  amountUsd: number
): { forgivesAll: boolean; amountUsd: number; after: FeeBalanceState } {
  const owed = describeFeeBalance(Number(balanceUsd) || 0).balanceUsd;
  const forgivesAll = amountUsd >= owed - 1e-9;
  const sentMicros = forgivesAll ? Math.max(0, toMicros(balanceUsd)) : toMicros(amountUsd);
  return {
    forgivesAll,
    amountUsd: sentMicros / 1_000_000,
    after: describeFeeBalance((toMicros(balanceUsd) - sentMicros) / 1_000_000),
  };
}

const LINK_CLASS =
  "text-emerald-300 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded";

/** The account's name, linked to its page in the merchant directory. */
function AccountName({ userId, username }: { userId: string; username: string }) {
  if (!userId || username === DELETED_ACCOUNT_LABEL) {
    return (
      <span>
        {username}
        {userId && <span className="block text-[10px] font-mono text-slate-500">{userId}</span>}
      </span>
    );
  }
  return (
    <Link href={`/admin/merchants/${encodeURIComponent(userId)}`} className={LINK_CLASS}>
      {username}
    </Link>
  );
}

/** Amount entered in the forgive dialog, or null when it is not a valid amount. */
function parseAmount(raw: string): number | null {
  const text = raw.trim().replace(/^\$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/**
 * Operator view of fees that could not be taken on-chain: what each account
 * owes, and which stores may take EVM payments without the router.
 * `initialData` is shown until the first load finishes (it always runs).
 */
export function AdminFeeBalancesPanel({ initialData = null }: { initialData?: FeesResponse | null }) {
  const { stepUpFetch, stepUpDialog } = useAdminStepUp();
  const [data, setData] = useState<FeesResponse | null>(initialData);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [forgiving, setForgiving] = useState<AccountBalance | null>(null);
  const [amountInput, setAmountInput] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [dialogError, setDialogError] = useState<string | null>(null);
  const dialogTitleId = useId();
  const amountId = useId();
  const noteId = useId();
  const amountRef = useRef<HTMLInputElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/fees", { cache: "no-store" });
      if (res.ok) {
        setData((await res.json()) as FeesResponse);
      } else {
        const json = (await res.json().catch(() => ({}))) as { error?: string };
        setMessage({ type: "error", text: json.error || "Could not load fee balances." });
      }
    } catch {
      setMessage({ type: "error", text: "Could not load fee balances." });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (forgiving) amountRef.current?.focus();
  }, [forgiving]);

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
        setMessage({ type: "error", text: json.error || "Could not update the store." });
      } else {
        setMessage(null);
      }
    } catch {
      setMessage({ type: "error", text: "Network error: the store was not updated." });
    } finally {
      setBusy(null);
    }
    await load();
  }

  function openForgive(account: AccountBalance, opener: HTMLElement) {
    openerRef.current = opener;
    setForgiving(account);
    setAmountInput(feeBalanceStatus(account).owedUsd.toFixed(2));
    setNoteInput("");
    setDialogError(null);
  }

  function closeForgive() {
    setForgiving(null);
    setDialogError(null);
    openerRef.current?.focus();
  }

  const parsedAmount = parseAmount(amountInput);
  // The amount owed as the server rounds it (the figure shown everywhere).
  const forgivingOwed = forgiving ? feeBalanceStatus(forgiving).owedUsd : 0;
  const preview =
    forgiving !== null && parsedAmount !== null ? previewForgive(forgiving.balance_usd, parsedAmount) : null;

  async function confirmForgive(e: FormEvent) {
    e.preventDefault();
    if (!forgiving) return;
    if (parsedAmount === null) {
      setDialogError("Enter an amount in dollars with at most 2 decimals, for example 2.50.");
      return;
    }
    if (parsedAmount > forgivingOwed + 1e-9) {
      setDialogError(`The amount cannot be more than the ${usd(forgivingOwed)} owed.`);
      return;
    }
    const note = noteInput.trim();
    if (note.length < 3 || note.length > 240) {
      setDialogError("Give a reason of 3 to 240 characters. It is kept in the ledger.");
      return;
    }
    const plan = previewForgive(forgiving.balance_usd, parsedAmount);
    if (!(plan.amountUsd > 0)) {
      setDialogError("There is nothing to forgive on this account.");
      return;
    }
    setBusy(forgiving.user_id);
    setDialogError(null);
    try {
      const res = await stepUpFetch("/api/admin/fees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: forgiving.user_id,
          amount_usd: -plan.amountUsd,
          note,
        }),
      });
      const json = (await res.json().catch(() => ({}))) as { error?: string; balance_usd?: number };
      if (!res.ok) {
        setDialogError(json.error || "Could not record the adjustment.");
        return;
      }
      const owedNow = typeof json.balance_usd === "number" ? describeFeeBalance(json.balance_usd) : plan.after;
      setMessage({
        type: "success",
        text: `Forgave ${usd(plan.amountUsd)} of ${forgiving.username}'s fee balance. Owed now: ${usd(owedNow.balanceUsd)}${
          owedNow.blocked ? "; its direct rails stay paused" : ""
        }.`,
      });
      closeForgive();
      await load();
    } catch {
      setDialogError("Network error: the adjustment was not recorded.");
    } finally {
      setBusy(null);
    }
  }

  const limitUsd = data?.limit_usd ?? 5;

  return (
    <>
      {stepUpDialog}
    <section
      data-tour="fee-balances-panel"
      className="mt-8 rounded-2xl border border-slate-800 bg-carbon-900/60 p-5"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-bold text-white">
            Fees not taken on-chain
          </h2>
          <p className="mt-1 text-xs text-slate-400 leading-relaxed max-w-3xl">
            USDC and USDT payments through the router, and Solana payments made
            at the checkout, pay the fee inside the customer&apos;s transaction.
            Payments on Bitcoin, Litecoin, Dogecoin and TRON, in native ETH, POL
            and BNB, Solana payments sent by hand and direct EVM transfers
            cannot, so their fee is recorded here as owed by the merchant. At{" "}
            {usd(limitUsd)} those direct rails pause for that account until the
            balance is paid; rails that take the fee in the payment keep working.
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

      {message && (
        <p
          role="status"
          aria-live="polite"
          className={`mt-3 text-xs ${message.type === "success" ? "text-emerald-300" : "text-red-300"}`}
        >
          {message.text}
        </p>
      )}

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
                <th className="py-2 font-medium">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(data?.balances ?? []).map((account) => {
                // The same rounding and threshold as the server's gate.
                const { owedUsd: owed, blocked } = feeBalanceStatus(account);
                return (
                  <tr key={account.user_id} className="border-t border-slate-800 align-top">
                    <td className="py-2 pr-4 break-all">
                      <AccountName userId={account.user_id} username={account.username} />
                    </td>
                    <td className="py-2 pr-4">{account.store_names}</td>
                    <td className="py-2 pr-4 text-right font-mono text-white">
                      {usd(owed)}
                    </td>
                    <td className="py-2 pr-4 text-right font-mono">
                      {usd(account.accrued_usd)}
                    </td>
                    <td className="py-2 pr-4 text-right font-mono">
                      {usd(account.paid_usd)}
                    </td>
                    <td className="py-2 pr-4">
                      {blocked ? (
                        <span className="text-amber-300">
                          <span className="font-semibold">Direct rails paused</span>
                          <span className="block text-[11px] text-amber-200/80 leading-relaxed">
                            {DIRECT_RAILS}
                          </span>
                        </span>
                      ) : (
                        <span className="text-slate-400">Active</span>
                      )}
                    </td>
                    <td className="py-2 text-right">
                      {owed > 0 && (
                        <button
                          type="button"
                          disabled={busy === account.user_id}
                          onClick={(e) => openForgive(account, e.currentTarget)}
                          aria-label={`Forgive part or all of the fee balance of ${account.username}`}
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
          <thead className="sr-only">
            <tr>
              <th scope="col">Store</th>
              <th scope="col">Owner account</th>
              <th scope="col">Direct transfers</th>
            </tr>
          </thead>
          <tbody>
            {(data?.stores ?? []).map((store) => (
              <tr key={store.id} className="border-t border-slate-800">
                <td className="py-2 pr-4">{store.name}</td>
                <td className="py-2 pr-4 break-all text-slate-400">
                  {store.owner ? (
                    store.owner_id ? (
                      <AccountName userId={store.owner_id} username={store.owner} />
                    ) : (
                      // Without the owner's id, the directory finds the account by store id.
                      <Link
                        href={`/admin/merchants?q=${encodeURIComponent(store.id)}`}
                        title="Find the account that owns this store"
                        className={LINK_CLASS}
                      >
                        {store.owner}
                      </Link>
                    )
                  ) : (
                    ""
                  )}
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

      {forgiving && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby={dialogTitleId}
          className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
          onKeyDown={(e) => {
            if (e.key === "Escape") closeForgive();
          }}
        >
          <form
            onSubmit={confirmForgive}
            className="w-full max-w-md p-6 rounded-2xl bg-carbon-900 border border-slate-700 shadow-2xl space-y-4"
          >
            <h2 id={dialogTitleId} className="text-base font-bold text-white">
              Forgive part of a fee balance
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              <span className="font-semibold text-white break-all">{forgiving.username}</span> owes{" "}
              <span className="font-mono text-white">{usd(forgivingOwed)}</span>. The amount you forgive is
              recorded in the ledger as a credit with your reason; it cannot be undone except by a new
              adjustment.
            </p>
            <label htmlFor={amountId} className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Amount to forgive (USD)</span>
              <input
                id={amountId}
                ref={amountRef}
                inputMode="decimal"
                autoComplete="off"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                aria-invalid={parsedAmount === null}
                className="w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-sm font-mono text-white"
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => setAmountInput(forgivingOwed.toFixed(2))}
                className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:text-white"
              >
                All ({usd(forgivingOwed)})
              </button>
              <button
                type="button"
                onClick={() => setAmountInput((Math.floor((forgivingOwed / 2) * 100) / 100).toFixed(2))}
                className="rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:text-white"
              >
                Half
              </button>
            </div>
            <label htmlFor={noteId} className="block space-y-1">
              <span className="text-[11px] font-semibold text-slate-400">Reason (kept in the ledger)</span>
              <input
                id={noteId}
                type="text"
                minLength={3}
                maxLength={240}
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                placeholder="For example: goodwill after the outage on 28 November"
                className="w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-sm text-white"
              />
            </label>
            <p className="text-xs text-slate-300" aria-live="polite">
              {preview === null
                ? "Enter an amount to see what stays owed."
                : `Owed after this: ${usd(preview.after.balanceUsd)}${
                    preview.after.blocked ? " (direct rails stay paused)" : ""
                  }.`}
            </p>
            {dialogError && (
              <p role="alert" className="text-xs text-rose-300">
                {dialogError}
              </p>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={closeForgive}
                className="px-3.5 py-2 rounded-lg bg-carbon-800 border border-slate-700 text-xs font-semibold text-slate-200"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy === forgiving.user_id || parsedAmount === null}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold disabled:opacity-50"
              >
                {busy === forgiving.user_id && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {preview === null ? "Forgive" : `Forgive ${usd(preview.forgivesAll ? forgivingOwed : preview.amountUsd)}`}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
