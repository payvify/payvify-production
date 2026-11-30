"use client";

import React, { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import { ActionDialog, ReasonField } from "./ActionDialog";
import { useAdminActions } from "./AdminActionProvider";
import { CopyButton } from "./CopyButton";

/**
 * Shows the masked email and, after confirmation and step-up, the real one.
 * The server decrypts it, records the view in the admin audit log and on the
 * account's security timeline, and never logs the address itself.
 */
export function RevealEmailButton({
  userId,
  emailMasked,
  emailOnFile,
}: {
  userId: string;
  emailMasked: string | null;
  emailOnFile: boolean;
}) {
  const { send, notify } = useAdminActions();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [email, setEmail] = useState<string | null>(null);

  if (!emailOnFile) {
    return <span className="text-slate-500">No email on file</span>;
  }

  const reveal = async () => {
    setError(null);
    setOpen(false);
    setBusy(true);
    const result = await send(
      { kind: "merchant", userId },
      reason.trim() ? { action: "reveal_email", reason: reason.trim() } : { action: "reveal_email" }
    );
    setBusy(false);
    if (result.ok && typeof result.data.email === "string") {
      setEmail(result.data.email);
      setReason("");
      notify("info", "Email revealed. The view is recorded in the audit log.");
      return;
    }
    if (result.cancelled) {
      notify("info", "Cancelled. The email stays hidden.");
      return;
    }
    setError(result.error || "The email could not be revealed.");
    setOpen(true);
  };

  return (
    <span className="inline-flex flex-wrap items-center gap-2" data-tour="admin-merchant-reveal-email">
      {email ? (
        <>
          <span className="font-mono text-white break-all">{email}</span>
          <CopyButton value={email} label="Copy email" />
          <button
            type="button"
            onClick={() => setEmail(null)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-carbon-800 border border-slate-700 text-[11px] font-semibold text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            <EyeOff className="w-3 h-3" aria-hidden="true" />
            Hide
          </button>
        </>
      ) : (
        <>
          <span className="font-mono text-slate-300">{emailMasked ?? "Stored, but could not be read"}</span>
          <button
            type="button"
            onClick={() => {
              setError(null);
              setOpen(true);
            }}
            disabled={busy}
            aria-haspopup="dialog"
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-carbon-800 border border-slate-700 text-[11px] font-semibold text-emerald-300 hover:border-emerald-500/50 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
          >
            {busy ? (
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" />
            ) : (
              <Eye className="w-3 h-3" aria-hidden="true" />
            )}
            Reveal
          </button>
        </>
      )}
      {open ? (
        <ActionDialog
          title="Reveal this account's email address?"
          confirmLabel="Reveal email"
          busy={busy}
          error={error}
          onCancel={() => setOpen(false)}
          onConfirm={reveal}
        >
          <p>
            The address is decrypted on the server and shown on this page only. The view is recorded in the admin
            audit log with your name and on the account&apos;s security timeline; the address itself is never logged.
          </p>
          <ReasonField mode="optional" value={reason} onChange={setReason} />
        </ActionDialog>
      ) : null}
    </span>
  );
}
