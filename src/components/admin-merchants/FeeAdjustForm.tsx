"use client";

import React, { useId, useState } from "react";
import { Loader2, Scale } from "lucide-react";
import { ActionDialog } from "./ActionDialog";
import { useAdminActions } from "./AdminActionProvider";

function usd(value: number): string {
  return `$${Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/**
 * "Adjust balance": forgives part of the fee balance or adds to it. The change
 * is an `adjustment` row in the fee ledger with the note, written through
 * recordFeeAdjustment, so it is part of the merchant's own ledger.
 */
export function FeeAdjustForm({
  userId,
  username,
  balanceUsd,
  limitUsd,
}: {
  userId: string;
  username: string;
  balanceUsd: number;
  /** The account's limit in force; null when it could not be read. */
  limitUsd: number | null;
}) {
  const { send, notify, refresh } = useAdminActions();
  const [direction, setDirection] = useState<"forgive" | "add">("forgive");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const amountId = useId();
  const noteId = useId();
  const directionId = useId();
  const hintId = useId();

  const parsedAmount = Number(amount);
  const amountValid =
    amount.trim() !== "" && Number.isFinite(parsedAmount) && parsedAmount > 0 && parsedAmount <= 100000;
  const noteValid = note.trim().length >= 3 && note.trim().length <= 240;
  const signed = direction === "forgive" ? -parsedAmount : parsedAmount;
  const projected = Math.max(0, Math.round((balanceUsd + (amountValid ? signed : 0)) * 100) / 100);

  const confirm = async () => {
    setError(null);
    // Close first: the step-up prompt cannot be used behind a modal dialog.
    setOpen(false);
    setBusy(true);
    const result = await send(
      { kind: "merchant", userId },
      { action: "adjust_fee_balance", amount_usd: Math.round(signed * 1_000_000) / 1_000_000, note: note.trim() }
    );
    setBusy(false);
    if (result.ok) {
      const newBalance = typeof result.data.balance_usd === "number" ? result.data.balance_usd : projected;
      notify("success", `Fee balance adjusted. It is now ${usd(newBalance)}.`);
      setAmount("");
      setNote("");
      refresh();
      return;
    }
    if (result.cancelled) {
      notify("info", "Cancelled. The fee balance was not changed.");
      return;
    }
    setError(result.error);
    setOpen(true);
  };

  return (
    <>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!amountValid || !noteValid) {
            setError(
              !amountValid ? "Give an amount between $0.01 and $100,000." : "Give a note (3 to 240 characters)."
            );
            return;
          }
          setError(null);
          setOpen(true);
        }}
        className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-3"
        data-tour="admin-merchant-fee-adjust"
        aria-describedby={hintId}
      >
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <Scale className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          Adjust balance
        </div>
        <p id={hintId} className="text-[11px] text-slate-400 leading-relaxed">
          Recorded as an adjustment in the fee ledger with your note. Write the note for the merchant: ledger entries
          and their notes can be shown to them.{" "}
          {limitUsd === null ? (
            <>
              Direct rails pause while the balance is at or above this account&apos;s limit, which could not be read
              just now.
            </>
          ) : (
            <>
              Direct rails pause while the balance is {usd(limitUsd)} or more (this account&apos;s limit).
            </>
          )}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,10rem)_minmax(0,9rem)_1fr] gap-3">
          <div className="space-y-1">
            <label htmlFor={directionId} className="block text-[11px] font-semibold text-slate-300">
              Change
            </label>
            <select
              id={directionId}
              value={direction}
              onChange={(e) => setDirection(e.target.value === "add" ? "add" : "forgive")}
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs text-white"
            >
              <option value="forgive">Forgive (lower it)</option>
              <option value="add">Add to it</option>
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor={amountId} className="block text-[11px] font-semibold text-slate-300">
              Amount (USD)
            </label>
            <input
              id={amountId}
              type="number"
              inputMode="decimal"
              min="0.01"
              max="100000"
              step="0.01"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
              placeholder="2.50"
            />
          </div>
          <div className="space-y-1">
            <label htmlFor={noteId} className="block text-[11px] font-semibold text-slate-300">
              Note <span className="font-normal text-slate-500">(required, shown in the ledger)</span>
            </label>
            <input
              id={noteId}
              type="text"
              value={note}
              maxLength={240}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs text-white"
              placeholder="Goodwill credit for the outage on 28 November"
            />
          </div>
        </div>
        {error && !open ? (
          <p role="alert" className="text-[11px] text-rose-300">
            {error}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-[11px] text-slate-400">
            Now {usd(balanceUsd)}
            {amountValid ? <> &middot; after the change about {usd(projected)}</> : null}
          </p>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : null}
            Adjust balance
          </button>
        </div>
      </form>

      {/* Outside the form above: the dialog has its own form, and forms cannot nest. */}
      {open ? (
        <ActionDialog
          title={
            direction === "forgive"
              ? `Forgive ${usd(parsedAmount)} of @${username}'s fee balance?`
              : `Add ${usd(parsedAmount)} to @${username}'s fee balance?`
          }
          tone="warning"
          confirmLabel="Adjust balance"
          busy={busy}
          error={error}
          onCancel={() => setOpen(false)}
          onConfirm={confirm}
        >
          <p>
            The balance goes from {usd(balanceUsd)} to about {usd(projected)}. A balance below zero is kept as credit
            and shown as $0.00.
          </p>
          <p>Note: {note.trim()}</p>
        </ActionDialog>
      ) : null}
    </>
  );
}
