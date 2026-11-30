"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";

/**
 * Sends the invoice's webhook again, with its current status, through the
 * existing POST /api/merchant/webhooks/resend (rate limited there), then
 * reloads the delivery list.
 */
export function ResendWebhookButton({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const resend = async () => {
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/merchant/webhooks/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoice_id: invoiceId }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        success?: boolean;
        http_status?: number | null;
      };
      if (!res.ok) {
        setResult({ ok: false, text: data.error || `The webhook could not be sent (HTTP ${res.status}).` });
        return;
      }
      const status = data.http_status ? `HTTP ${data.http_status}` : "no response";
      setResult(
        data.success
          ? { ok: true, text: `Delivered: your endpoint answered ${status}.` }
          : { ok: false, text: `Sent, but your endpoint answered ${status}. See the delivery below.` }
      );
      startRefresh(() => router.refresh());
    } catch {
      setResult({ ok: false, text: "The webhook could not be sent: check your connection and try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={resend}
        disabled={busy}
        data-tour="payment-resend-webhook"
        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-carbon-950 border border-slate-700 text-white hover:border-emerald-500/50 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
      >
        {busy || refreshing ? (
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        ) : (
          <Send className="w-4 h-4" aria-hidden="true" />
        )}
        Resend webhook
      </button>
      <p
        role="status"
        aria-live="polite"
        className={`text-xs ${result ? (result.ok ? "text-emerald-300" : "text-rose-300") : ""}`}
      >
        {result?.text}
      </p>
    </div>
  );
}
