"use client";

import React, { useId, useState } from "react";
import { Gauge, Loader2, RotateCcw } from "lucide-react";
import { describeFeeBalance } from "@/lib/fee-ledger";
import { ActionDialog, ReasonField } from "./ActionDialog";
import { useAdminActions } from "./AdminActionProvider";
import {
  FEE_LIMIT_APPLIES_TO,
  FEE_LIMIT_INPUT_RANGE,
  FEE_LIMIT_PAUSED_RAILS,
  describeLimitEffect,
  feeLimitInputText,
  formatLimitUsd,
  parseFeeLimitInput,
} from "./fee-limit";

type PendingChange = { kind: "custom"; limitUsd: number } | { kind: "default" };

/**
 * The account's fee balance limit: the one in force and where it comes from,
 * "Set a custom limit" and, while it has one, "Use the platform default".
 * Both ask for a reason and for step-up (master PIN or 2FA code), and are
 * sent as set_fee_balance_limit to POST /api/admin/merchants/[userId].
 */
export function FeeLimitForm({
  userId,
  username,
  balanceUsd,
  limitUsd,
  source,
  defaultLimitUsd,
}: {
  userId: string;
  username: string;
  /** The balance owed, rounded to the cent and never negative. */
  balanceUsd: number;
  /** The limit in force for the account. */
  limitUsd: number;
  source: "default" | "custom";
  /** The platform default, from Kill-Switches & Fees. */
  defaultLimitUsd: number;
}) {
  const { send, notify, refresh } = useAdminActions();
  const [input, setInput] = useState(source === "custom" ? feeLimitInputText(limitUsd) : "");
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const inputId = useId();
  const hintId = useId();
  const rangeId = useId();
  const errorId = useId();

  const isCustom = source === "custom";
  const nextLimitUsd = pending ? (pending.kind === "custom" ? pending.limitUsd : defaultLimitUsd) : limitUsd;

  const openCustom = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseFeeLimitInput(input);
    if (!parsed.ok) {
      setFormError(parsed.error);
      return;
    }
    if (isCustom && Math.round(parsed.value * 100) === Math.round(limitUsd * 100)) {
      setFormError(`This account's limit is already ${formatLimitUsd(limitUsd)}.`);
      return;
    }
    setFormError(null);
    setDialogError(null);
    setPending({ kind: "custom", limitUsd: parsed.value });
  };

  const openDefault = () => {
    setFormError(null);
    setDialogError(null);
    setPending({ kind: "default" });
  };

  const confirm = async () => {
    if (!pending) return;
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setDialogError("Give a reason (at least 3 characters).");
      return;
    }
    const change = pending;
    setDialogError(null);
    // Close first: the step-up prompt cannot be used behind a modal dialog.
    setPending(null);
    setBusy(true);
    const result = await send(
      { kind: "merchant", userId },
      {
        action: "set_fee_balance_limit",
        limit_usd: change.kind === "custom" ? change.limitUsd : null,
        reason: trimmed,
      }
    );
    setBusy(false);
    if (result.ok) {
      const data = result.data;
      const applied =
        typeof data.limit_usd === "number" ? data.limit_usd : change.kind === "custom" ? change.limitUsd : defaultLimitUsd;
      const paused =
        typeof data.blocked === "boolean" ? data.blocked : describeFeeBalance(balanceUsd, applied).blocked;
      const state = paused
        ? "Its balance has reached it, so the direct rails are paused until it is paid."
        : "Its direct rails are on while the balance stays below it.";
      if (data.changed === false) {
        notify("info", `Nothing changed: @${username}'s limit is already ${formatLimitUsd(applied)}.`);
      } else if (change.kind === "custom") {
        notify("success", `@${username}'s fee balance limit is now ${formatLimitUsd(applied)}. ${state}`);
      } else {
        notify("success", `@${username} follows the platform default limit of ${formatLimitUsd(applied)} again. ${state}`);
        setInput("");
      }
      setReason("");
      refresh();
      return;
    }
    if (result.cancelled) {
      notify("info", "Cancelled. The fee balance limit was not changed.");
      return;
    }
    // Open again with the server's answer and the reason kept.
    setDialogError(result.error);
    setPending(change);
  };

  return (
    <>
      <form
        onSubmit={openCustom}
        noValidate
        className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-3"
        data-tour="admin-merchant-fee-limit"
        aria-describedby={hintId}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-bold text-white">
            <Gauge className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            Fee balance limit
          </div>
          <span
            className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${
              isCustom ? "bg-sky-500/20 text-sky-300" : "bg-slate-800 text-slate-300"
            }`}
          >
            {isCustom ? "Custom for this account" : "Platform default"}
          </span>
        </div>

        <p className="text-sm text-white">
          {isCustom ? (
            <>
              Custom for this account: <span className="font-mono font-bold">{formatLimitUsd(limitUsd)}</span>
              <span className="block text-[11px] text-slate-400 font-normal">
                Platform default: {formatLimitUsd(defaultLimitUsd)}
              </span>
            </>
          ) : (
            <>
              Platform default: <span className="font-mono font-bold">{formatLimitUsd(limitUsd)}</span>
            </>
          )}
        </p>

        <p id={hintId} className="text-[11px] text-slate-400 leading-relaxed">
          When the balance reaches the limit, the account&apos;s {FEE_LIMIT_PAUSED_RAILS} pause until it is paid, and
          so does its white-label branding; USDC and USDT through the router keep working. A change applies at once, in
          both directions, to {FEE_LIMIT_APPLIES_TO}. The platform default is set in Kill-Switches &amp; Fees.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,12rem)_auto_auto] gap-2 sm:items-end">
          <div className="space-y-1">
            <label htmlFor={inputId} className="block text-[11px] font-semibold text-slate-300">
              Custom limit (USD)
            </label>
            <input
              id={inputId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={input}
              onChange={(e) => {
                setInput(e.target.value);
                if (formError) setFormError(null);
              }}
              aria-invalid={formError ? true : undefined}
              aria-describedby={formError ? `${rangeId} ${errorId}` : rangeId}
              placeholder="25"
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white placeholder:text-slate-600"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : null}
            Set a custom limit
          </button>
          {isCustom ? (
            <button
              type="button"
              onClick={openDefault}
              disabled={busy}
              aria-haspopup="dialog"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-slate-200 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              Use the platform default
            </button>
          ) : null}
        </div>
        {/* Always there, so the field is described before anything is sent. */}
        <p id={rangeId} className="text-[11px] text-slate-500">
          From {FEE_LIMIT_INPUT_RANGE}, in dollars and cents.
        </p>
        {formError ? (
          <p id={errorId} role="alert" className="text-[11px] text-rose-300">
            {formError}
          </p>
        ) : null}
      </form>

      {/* Outside the form above: the dialog has its own form, and forms cannot nest. */}
      {pending ? (
        <ActionDialog
          title={
            pending.kind === "custom"
              ? `Set @${username}'s fee balance limit to ${formatLimitUsd(pending.limitUsd)}?`
              : `Use the platform default limit for @${username}?`
          }
          tone="warning"
          confirmLabel={pending.kind === "custom" ? "Set the limit" : "Use the platform default"}
          busy={busy}
          error={dialogError}
          onCancel={() => setPending(null)}
          onConfirm={confirm}
        >
          <p>
            {pending.kind === "custom"
              ? `The limit goes from ${formatLimitUsd(limitUsd)}${isCustom ? " (custom)" : " (platform default)"} to ${formatLimitUsd(
                  pending.limitUsd
                )} for this account only.`
              : `The custom limit of ${formatLimitUsd(limitUsd)} is removed: the account follows the platform default of ${formatLimitUsd(
                  defaultLimitUsd
                )}, and any later change to the default.`}
          </p>
          <p>{describeLimitEffect(balanceUsd, limitUsd, nextLimitUsd)}</p>
          <p>
            The merchant sees the new limit on their dashboard, and their security page shows that Payvify support
            changed it, without your name or the reason.
          </p>
          <ReasonField mode="required" value={reason} onChange={setReason} />
        </ActionDialog>
      ) : null}
    </>
  );
}
