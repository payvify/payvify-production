"use client";

import React, { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Send } from "lucide-react";
import { errorText, sendJson } from "../developers/client-api";
import { describeWebhookAttempt } from "../developers/format";

/**
 * Resends an invoice's webhook with its current status through
 * POST /api/merchant/webhooks/resend (20 per 10 minutes), then reloads the
 * list so the new delivery shows.
 */
export function WebhookResendButton({ invoiceId, orderId }: { invoiceId: string; orderId: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  const resend = async () => {
    setBusy(true);
    setResult(null);
    const res = await sendJson("/api/merchant/webhooks/resend", "POST", { invoice_id: invoiceId });
    setBusy(false);
    if (!res.ok) {
      setResult({ ok: false, text: errorText(res, "Not sent") });
      return;
    }
    const status = typeof res.data.http_status === "number" && res.data.http_status > 0 ? `HTTP ${res.data.http_status}` : "no response";
    // "attempt 3 of 5", or "a manual resend after 5 attempts": never "6 of 5".
    const attempt =
      typeof res.data.attempt === "number" && typeof res.data.max_attempts === "number"
        ? `, ${describeWebhookAttempt(res.data.attempt, res.data.max_attempts).phrase}`
        : "";
    setResult(
      res.data.success === true
        ? { ok: true, text: `Delivered (${status}${attempt}).` }
        : { ok: false, text: `Sent, your endpoint answered ${status}${attempt}.` }
    );
    startRefresh(() => router.refresh());
  };

  return (
    <div className="flex flex-col items-start gap-1">
      <button
        type="button"
        onClick={resend}
        disabled={busy}
        aria-label={`Resend the webhook of order ${orderId}`}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-carbon-800 border border-slate-700 text-slate-100 hover:bg-carbon-700 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
      >
        {busy || refreshing ? (
          <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
        ) : (
          <Send className="w-3.5 h-3.5" aria-hidden="true" />
        )}
        Resend
      </button>
      <p
        role="status"
        aria-live="polite"
        className={`text-[11px] max-w-[14rem] ${result ? (result.ok ? "text-emerald-300" : "text-rose-300") : "sr-only"}`}
      >
        {result?.text ?? ""}
      </p>
    </div>
  );
}
