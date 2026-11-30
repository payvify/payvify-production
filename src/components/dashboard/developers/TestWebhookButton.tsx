"use client";

import React, { useState } from "react";
import { CheckCircle2, CircleAlert, Loader2, Send } from "lucide-react";
import { errorText, sendJson } from "./client-api";
import { prettyJson, urlHost } from "./format";

interface TestResult {
  success: boolean;
  httpStatus: number | null;
  responseExcerpt: string;
  durationMs: number;
  invoiceId: string;
  deliveryId: string;
  targetUrl: string;
  payload: string;
}

/**
 * "Send test webhook": POST /api/merchant/webhooks/test sends a signed sample
 * invoice.paid to the store's saved webhook URL; this shows what the endpoint
 * answered.
 */
export function TestWebhookButton({
  storeId,
  savedCallbackUrl,
  tourId,
}: {
  storeId: string;
  /** The URL saved on the store; the test goes there, never to an unsaved value. */
  savedCallbackUrl: string | null;
  tourId?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<TestResult | null>(null);
  const hasUrl = Boolean((savedCallbackUrl || "").trim());

  const send = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    const res = await sendJson("/api/merchant/webhooks/test", "POST", { store_id: storeId });
    setBusy(false);
    if (!res.ok) {
      setError(errorText(res, "The test webhook could not be sent"));
      return;
    }
    const d = res.data;
    setResult({
      success: d.success === true,
      httpStatus: typeof d.http_status === "number" ? d.http_status : null,
      responseExcerpt: typeof d.response_excerpt === "string" ? d.response_excerpt : "",
      durationMs: typeof d.duration_ms === "number" ? d.duration_ms : 0,
      invoiceId: String(d.invoice_id || ""),
      deliveryId: String(d.delivery_id || ""),
      targetUrl: String(d.target_url || ""),
      payload: typeof d.payload === "string" ? d.payload : "",
    });
  };

  return (
    <div className="space-y-3" data-tour={tourId}>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={send}
          disabled={busy || !hasUrl}
          aria-describedby={`test-webhook-help-${storeId}`}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-sky-500/15 border border-sky-500/40 text-sky-100 hover:bg-sky-500/25 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400"
        >
          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Send className="w-4 h-4" aria-hidden="true" />}
          {busy ? "Sending..." : "Send test webhook"}
        </button>
        <p id={`test-webhook-help-${storeId}`} className="text-xs text-slate-400 leading-relaxed max-w-xl">
          {hasUrl
            ? `Sends a signed sample invoice.paid to ${urlHost(savedCallbackUrl)}. It is marked "test": true, its invoice_id starts with inv_test_, and it is not stored as a delivery.`
            : "Save a webhook URL first; the test is sent to the saved URL."}
        </p>
      </div>

      <div role="status" aria-live="polite">
        {error && (
          <p className="p-3 rounded-xl border text-xs bg-rose-950/40 border-rose-500/40 text-rose-200">{error}</p>
        )}
        {result && (
          <div
            className={`p-4 rounded-xl border space-y-3 ${
              result.success ? "bg-emerald-950/30 border-emerald-500/40" : "bg-rose-950/30 border-rose-500/40"
            }`}
          >
            <p
              className={`flex items-center gap-2 text-sm font-semibold ${
                result.success ? "text-emerald-200" : "text-rose-200"
              }`}
            >
              {result.success ? (
                <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              ) : (
                <CircleAlert className="w-4 h-4" aria-hidden="true" />
              )}
              {result.success
                ? `Delivered: your endpoint answered HTTP ${result.httpStatus} in ${result.durationMs} ms.`
                : result.httpStatus
                  ? `Not accepted: your endpoint answered HTTP ${result.httpStatus} in ${result.durationMs} ms. Only a 2xx answer counts as delivered.`
                  : `No answer from your endpoint after ${result.durationMs} ms.`}
            </p>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
              <div className="min-w-0">
                <dt className="text-slate-400">Sent to</dt>
                <dd className="font-mono text-slate-200 break-all">{result.targetUrl}</dd>
              </div>
              <div className="min-w-0">
                <dt className="text-slate-400">Test invoice and delivery</dt>
                <dd className="font-mono text-slate-200 break-all">
                  {result.invoiceId}, {result.deliveryId}
                </dd>
              </div>
            </dl>
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-300">Response (first 1,000 bytes)</p>
              <pre className="max-h-48 overflow-auto p-3 rounded-lg bg-carbon-950 border border-slate-800 text-[11px] font-mono text-slate-200 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {result.responseExcerpt || "(empty)"}
              </pre>
            </div>
            <details className="group">
              <summary className="cursor-pointer text-xs font-semibold text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded">
                Signed body that was sent
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto p-3 rounded-lg bg-carbon-950 border border-slate-800 text-[11px] font-mono text-emerald-200 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {prettyJson(result.payload)}
              </pre>
              <p className="mt-1 text-[11px] text-slate-500">
                Your server must check the X-Payvify-Signature header against the raw body as received, not against this
                formatted copy.
              </p>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}
