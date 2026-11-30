"use client";

import React, { useEffect, useId, useRef } from "react";
import { Loader2, X } from "lucide-react";

/**
 * A confirmation dialog on the native <dialog> element: focus moves into it
 * and back to the button that opened it, Escape closes it, and the page behind
 * cannot be used while it is open.
 *
 * Mount it only while it should be open. It closes itself before a step-up
 * prompt appears (the caller unmounts it), because a modal dialog would make
 * that prompt unusable.
 */
export function ActionDialog({
  title,
  tone = "default",
  confirmLabel,
  busy = false,
  error,
  confirmDisabled = false,
  onCancel,
  onConfirm,
  children,
}: {
  title: string;
  tone?: "default" | "danger" | "warning";
  confirmLabel: string;
  busy?: boolean;
  error?: string | null;
  confirmDisabled?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  children?: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  const errorId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    // Start in the first field that asks for something, else on the dialog's buttons.
    dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  const confirmClass =
    tone === "danger"
      ? "bg-rose-500 hover:bg-rose-400 text-white"
      : tone === "warning"
        ? "bg-amber-400 hover:bg-amber-300 text-slate-950"
        : "bg-emerald-500 hover:bg-emerald-400 text-slate-950";

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={error ? errorId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onCancel();
      }}
      className="w-[calc(100%-2rem)] max-w-lg max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl bg-carbon-900 border border-slate-700 text-slate-100 p-0 shadow-2xl"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy && !confirmDisabled) onConfirm();
        }}
        className="p-5 sm:p-6 space-y-4"
      >
        <div className="flex items-start justify-between gap-3">
          <h2 id={titleId} className="text-base font-bold text-white leading-snug">
            {title}
          </h2>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close"
            className="p-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-3 text-xs text-slate-300 leading-relaxed">{children}</div>

        {error ? (
          <p
            id={errorId}
            role="alert"
            className="p-3 rounded-xl border border-rose-500/40 bg-rose-950/40 text-xs text-rose-200"
          >
            {error}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="px-3.5 py-2 rounded-lg bg-carbon-800 border border-slate-700 text-xs font-semibold text-slate-200 hover:bg-carbon-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || confirmDisabled}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${confirmClass}`}
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : null}
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}

/** The reason field used by every confirmation dialog. */
export function ReasonField({
  mode,
  value,
  onChange,
  label,
}: {
  mode: "required" | "optional";
  value: string;
  onChange: (value: string) => void;
  label?: string;
}) {
  const id = useId();
  const hintId = useId();
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-[11px] font-semibold text-slate-300">
        {label ?? "Reason"}{" "}
        <span className="font-normal text-slate-500">{mode === "required" ? "(required)" : "(optional)"}</span>
      </label>
      <textarea
        id={id}
        data-autofocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={mode === "required"}
        minLength={mode === "required" ? 3 : undefined}
        maxLength={500}
        rows={3}
        aria-describedby={hintId}
        className="w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-700 text-xs text-white placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
        placeholder="For example: ticket 4821, merchant asked by email"
      />
      <p id={hintId} className="text-[11px] text-slate-500">
        Kept in the admin audit log with your name. The merchant does not see it.
      </p>
    </div>
  );
}
