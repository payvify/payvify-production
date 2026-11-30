"use client";

import React, { useState } from "react";
import { Loader2, Send } from "lucide-react";
import { requestOneTimeCode } from "./client-api";

/**
 * "Send code" plus the 6-digit field, for actions that need a fresh code on
 * accounts with two-factor authentication. The code arrives in the account's
 * Telegram chat and is valid for 5 minutes, once.
 */
export function OneTimeCodeField({
  id,
  value,
  onChange,
  disabled = false,
  hint = "Your account uses two-factor authentication. Send a code to your Telegram chat and enter it here.",
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  hint?: string;
}) {
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [sent, setSent] = useState(false);

  const send = async () => {
    setSending(true);
    setNote(null);
    const result = await requestOneTimeCode();
    setSending(false);
    setNote(result);
    if (result.ok) setSent(true);
  };

  return (
    <div className="p-4 rounded-xl bg-carbon-950 border border-emerald-500/30 space-y-2.5">
      <label htmlFor={id} className="block text-xs font-semibold text-slate-200">
        One-time code
      </label>
      <p id={`${id}-hint`} className="text-xs text-slate-400 leading-relaxed">
        {hint}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          pattern="[0-9]{6}"
          spellCheck={false}
          value={value}
          disabled={disabled}
          aria-describedby={`${id}-hint ${id}-note`}
          onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))}
          placeholder="6 digits"
          className="w-36 px-3 py-2 rounded-lg bg-carbon-900 border border-slate-700 text-sm font-mono tracking-widest text-white placeholder:text-slate-600 placeholder:tracking-normal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-400"
        />
        <button
          type="button"
          onClick={send}
          disabled={sending || disabled}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-carbon-800 border border-slate-700 text-slate-100 hover:bg-carbon-700 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          {sending ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <Send className="w-3.5 h-3.5" aria-hidden="true" />
          )}
          {sent ? "Send a new code" : "Send code"}
        </button>
      </div>
      <p
        id={`${id}-note`}
        role="status"
        aria-live="polite"
        className={`text-xs ${note ? (note.ok ? "text-emerald-300" : "text-rose-300") : "sr-only"}`}
      >
        {note?.text ?? ""}
      </p>
    </div>
  );
}
