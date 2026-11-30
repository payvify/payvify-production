"use client";

import React, { useState } from "react";
import {
  Ban,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  ShieldOff,
  ToggleLeft,
  ToggleRight,
  Unlock,
  type LucideIcon,
} from "lucide-react";
import { ActionDialog, ReasonField } from "./ActionDialog";
import { useAdminActions, type AdminActionEndpoint } from "./AdminActionProvider";

const ICONS = {
  ban: Ban,
  check: CheckCircle2,
  key: KeyRound,
  refresh: RefreshCw,
  send: Send,
  shield: ShieldCheck,
  shieldOff: ShieldOff,
  toggleOn: ToggleRight,
  toggleOff: ToggleLeft,
  unlock: Unlock,
} satisfies Record<string, LucideIcon>;

export type ConfirmActionIcon = keyof typeof ICONS;

export interface ConfirmActionButtonProps {
  label: string;
  /** Dialog heading, phrased as the question being confirmed. */
  title: string;
  /** What will happen, one paragraph per entry. */
  description: string[];
  confirmLabel: string;
  endpoint: AdminActionEndpoint;
  /** Sent as JSON; `reason` is added from the dialog when given. */
  body: Record<string, unknown>;
  successMessage: string;
  reason?: "required" | "optional" | "none";
  tone?: "default" | "danger" | "warning";
  icon?: ConfirmActionIcon;
  /** The response is a webhook delivery result (POST /api/admin/audit). */
  resultKind?: "webhook";
  disabled?: boolean;
  /** Shown next to the button while it is disabled. */
  disabledHint?: string;
  size?: "sm" | "md";
}

const BUTTON_TONES = {
  default: "text-emerald-300 hover:border-emerald-500/50",
  danger: "text-rose-300 hover:border-rose-500/50 hover:bg-rose-950/40",
  warning: "text-amber-300 hover:border-amber-500/50",
} as const;

function webhookOutcome(data: Record<string, unknown>): { ok: boolean; text: string } {
  const status = typeof data.httpStatus === "number" ? data.httpStatus : null;
  if (data.dispatched === false) {
    return { ok: false, text: typeof data.error === "string" ? data.error : "The webhook was not sent." };
  }
  if (data.success === true) {
    return { ok: true, text: `Webhook delivered: the store answered HTTP ${status ?? "2xx"}.` };
  }
  return {
    ok: false,
    text: status
      ? `Webhook sent, but the store's server answered HTTP ${status}. The attempt is in the list below.`
      : `Webhook sent, but the store's server could not be reached${typeof data.error === "string" ? ` (${data.error})` : ""}.`,
  };
}

/**
 * A button that asks for confirmation (and a reason when the action needs
 * one), then runs the action through the page's AdminActionProvider. If the
 * server refuses, the dialog opens again with the error and the reason kept.
 */
export function ConfirmActionButton({
  label,
  title,
  description,
  confirmLabel,
  endpoint,
  body,
  successMessage,
  reason: reasonMode = "none",
  tone = "default",
  icon,
  resultKind,
  disabled = false,
  disabledHint,
  size = "sm",
}: ConfirmActionButtonProps) {
  const { send, notify, refresh } = useAdminActions();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const Icon = icon ? ICONS[icon] : null;

  const submit = async () => {
    const trimmed = reason.trim();
    if (reasonMode === "required" && trimmed.length < 3) {
      setError("Give a reason (at least 3 characters).");
      return;
    }
    setError(null);
    // Close first: the step-up prompt cannot be used behind a modal dialog.
    setOpen(false);
    setBusy(true);
    const payload = reasonMode !== "none" && trimmed ? { ...body, reason: trimmed } : { ...body };
    const result = await send(endpoint, payload);
    setBusy(false);
    if (result.ok) {
      if (resultKind === "webhook") {
        const outcome = webhookOutcome(result.data);
        notify(outcome.ok ? "success" : "error", outcome.text);
      } else {
        notify("success", successMessage);
      }
      setReason("");
      refresh();
      return;
    }
    if (result.cancelled) {
      notify("info", "Cancelled. Nothing was changed.");
      return;
    }
    setError(result.error);
    setOpen(true);
  };

  const sizeClass = size === "md" ? "px-3.5 py-2 text-xs" : "px-2.5 py-1.5 text-[11px]";

  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={() => {
          setError(null);
          setOpen(true);
        }}
        disabled={busy || disabled}
        aria-haspopup="dialog"
        className={`inline-flex items-center gap-1.5 rounded-lg bg-carbon-800 hover:bg-carbon-700 border border-slate-700 font-semibold disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${sizeClass} ${BUTTON_TONES[tone]}`}
      >
        {busy ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        ) : Icon ? (
          <Icon className="w-3.5 h-3.5" aria-hidden="true" />
        ) : null}
        <span>{label}</span>
      </button>
      {disabled && disabledHint ? <span className="text-[11px] text-slate-500">{disabledHint}</span> : null}
      {open ? (
        <ActionDialog
          title={title}
          tone={tone}
          confirmLabel={confirmLabel}
          busy={busy}
          error={error}
          onCancel={() => setOpen(false)}
          onConfirm={submit}
        >
          {description.map((paragraph, index) => (
            <p key={index}>{paragraph}</p>
          ))}
          {reasonMode !== "none" ? <ReasonField mode={reasonMode} value={reason} onChange={setReason} /> : null}
        </ActionDialog>
      ) : null}
    </span>
  );
}
