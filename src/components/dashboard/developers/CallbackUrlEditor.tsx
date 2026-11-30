"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Save } from "lucide-react";
import { errorText, sendJson } from "./client-api";

/**
 * The store's webhook URL. Saves with PATCH /api/merchant/stores
 * {store_id, callback_url}, which changes the URL and nothing else.
 */
export function CallbackUrlEditor({
  storeId,
  initialUrl,
  onSaved,
}: {
  storeId: string;
  initialUrl: string | null;
  onSaved?: (url: string | null) => void;
}) {
  const router = useRouter();
  const [value, setValue] = useState(initialUrl || "");
  const [saved, setSaved] = useState(initialUrl || "");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const inputId = `callback-url-${storeId}`;
  const dirty = value.trim() !== saved.trim();

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const next = value.trim();
    if (next && !/^https?:\/\//i.test(next)) {
      setMessage({ ok: false, text: "The webhook URL must start with https:// (or http://)." });
      return;
    }
    setBusy(true);
    setMessage(null);
    const res = await sendJson("/api/merchant/stores", "PATCH", { store_id: storeId, callback_url: next });
    setBusy(false);
    if (!res.ok) {
      setMessage({ ok: false, text: errorText(res, "The webhook URL was not saved") });
      return;
    }
    setSaved(next);
    setValue(next);
    setMessage({ ok: true, text: next ? "Webhook URL saved." : "Webhook URL removed: this store sends no webhooks now." });
    onSaved?.(next || null);
    router.refresh();
  };

  return (
    <form onSubmit={save} className="space-y-2" noValidate>
      <label htmlFor={inputId} className="block text-xs font-semibold text-slate-300">
        Webhook URL
      </label>
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          id={inputId}
          type="url"
          inputMode="url"
          spellCheck={false}
          autoComplete="off"
          maxLength={500}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="https://yourstore.example/api/webhooks/payvify"
          aria-describedby={`${inputId}-hint ${inputId}-status`}
          className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-carbon-950 border border-slate-700 text-xs font-mono text-white placeholder:text-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-400"
        />
        <button
          type="submit"
          disabled={busy || !dirty}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" /> : <Save className="w-3.5 h-3.5" aria-hidden="true" />}
          Save URL
        </button>
      </div>
      <p id={`${inputId}-hint`} className="text-[11px] text-slate-500 leading-relaxed">
        Payvify sends a signed POST here when an invoice of this store is paid. Public https addresses only; redirects
        are not followed. An invoice created with its own callback_url (plugins send one) uses that instead. Invoices
        that already have a webhook URL keep it; a new URL applies to invoices created from now on.
      </p>
      <p
        id={`${inputId}-status`}
        role="status"
        aria-live="polite"
        className={`text-xs ${message ? (message.ok ? "text-emerald-300" : "text-rose-300") : "sr-only"}`}
      >
        {message?.text ?? ""}
      </p>
    </form>
  );
}
