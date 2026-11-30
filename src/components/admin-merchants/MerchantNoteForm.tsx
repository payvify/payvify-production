"use client";

import React, { useId, useState } from "react";
import { Loader2, NotebookPen } from "lucide-react";
import { useAdminActions } from "./AdminActionProvider";

const MAX_NOTE = 2000;

/**
 * Adds an internal note to the account. Notes are admin audit rows
 * (ADMIN_MERCHANT_NOTE) and are never shown to the merchant. No step-up: a note
 * changes nothing.
 */
export function MerchantNoteForm({ userId }: { userId: string }) {
  const { send, notify, refresh } = useAdminActions();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fieldId = useId();
  const hintId = useId();

  return (
    <form
      data-tour="admin-merchant-note-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const text = note.trim();
        if (text.length < 3) {
          setError("Write the note (at least 3 characters).");
          return;
        }
        setError(null);
        setBusy(true);
        const result = await send({ kind: "merchant", userId }, { action: "add_note", note: text });
        setBusy(false);
        if (result.ok) {
          setNote("");
          notify("success", "Note added.");
          refresh();
        } else {
          setError(result.error);
        }
      }}
      className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2.5"
    >
      <label htmlFor={fieldId} className="flex items-center gap-2 text-xs font-bold text-white">
        <NotebookPen className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        Add a note
      </label>
      <textarea
        id={fieldId}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={3}
        maxLength={MAX_NOTE}
        aria-describedby={hintId}
        className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs text-white placeholder:text-slate-600 focus:border-emerald-500/60 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40"
        placeholder="What was agreed, what to watch for, links to the ticket"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p id={hintId} className="text-[11px] text-slate-500">
          Internal: visible to super admins only, kept in the audit log. Do not paste keys or passwords. {note.length}/
          {MAX_NOTE}
        </p>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : null}
          Add note
        </button>
      </div>
      {error ? (
        <p role="alert" className="text-[11px] text-rose-300">
          {error}
        </p>
      ) : null}
    </form>
  );
}
