import React from "react";
import Link from "next/link";
import { WEBHOOK_MAX_ATTEMPTS } from "@/lib/webhooks";
import type { WebhookDeliveryRow } from "@/app/dashboard/webhooks/deliveries-data";
import { describeNextRetry, WEBHOOK_SWEEP_INTERVAL_MINUTES, type NextRetry } from "./delivery-model";
import { WebhookResendButton } from "./WebhookResendButton";
import { WebhookAttempt } from "./WebhookAttempt";
import { formatUtcDateTime, prettyJson, urlHost } from "../developers/format";

function retryText(retry: NextRetry): { text: string; tone: "muted" | "pending" | "warning" } {
  switch (retry.kind) {
    case "delivered":
      return { text: "None needed: delivered", tone: "muted" };
    case "superseded":
      return { text: "Tried again later: see the newer attempt", tone: "muted" };
    case "event_delivered":
      return { text: "None: another attempt of this event was delivered", tone: "muted" };
    case "event_changed":
      return { text: `None: the invoice is ${retry.status} now, and only its current status is retried`, tone: "muted" };
    case "exhausted":
      return {
        text: `None: all ${retry.attempts} attempts failed. Fix your endpoint, then resend.`,
        tone: "warning",
      };
    case "expired_window":
      return { text: "None: retries stop 7 days after a failure. Resend by hand.", tone: "warning" };
    case "not_retried":
      return { text: "None", tone: "muted" };
    case "scheduled":
      return retry.due
        ? {
            text: `Due now: the next sweep (every ${WEBHOOK_SWEEP_INTERVAL_MINUTES} minutes) sends attempt ${retry.attempt} of ${WEBHOOK_MAX_ATTEMPTS}`,
            tone: "pending",
          }
        : {
            text: `Attempt ${retry.attempt} of ${WEBHOOK_MAX_ATTEMPTS} at the first sweep after ${formatUtcDateTime(retry.at)}`,
            tone: "pending",
          };
  }
}

const TONE: Record<"muted" | "pending" | "warning", string> = {
  muted: "text-slate-400",
  pending: "text-sky-200",
  warning: "text-amber-200",
};

/** The deliveries of one page, newest first. Response bodies and payloads are shown as text (escaped). */
export function WebhookDeliveriesTable({
  rows,
  storeNames,
  showStore,
  nowMs,
}: {
  rows: WebhookDeliveryRow[];
  storeNames: Record<string, string>;
  showStore: boolean;
  nowMs: number;
}) {
  return (
    <div className="table-wrapper" tabIndex={0} role="region" aria-label="Webhook deliveries" data-tour="webhooks-table">
      <table className="responsive-stack">
        <thead>
          <tr>
            <th scope="col">Sent (UTC)</th>
            <th scope="col">Order</th>
            {showStore && <th scope="col">Store</th>}
            <th scope="col">Event</th>
            <th scope="col">Result</th>
            <th scope="col">Attempt</th>
            <th scope="col">Next automatic retry</th>
            <th scope="col">Response</th>
            <th scope="col">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const retry = retryText(
              describeNextRetry({
                success: row.success === 1,
                event: row.event,
                invoiceStatus: row.invoice_status,
                invoiceKind: row.invoice_kind,
                eventAttempt: row.event_attempt,
                eventAttempts: row.event_attempts,
                eventAnySuccess: row.event_any_success === 1,
                lastAttemptAt: row.event_last_at,
                nowMs,
              })
            );
            const excerpt = row.response_body || "";
            return (
              <tr key={row.id}>
                <th scope="row" className="whitespace-nowrap font-normal text-xs">
                  <time dateTime={row.created_at}>{formatUtcDateTime(row.created_at, { seconds: true })}</time>
                </th>
                <td data-label="Order" className="text-xs min-w-[10rem]">
                  <Link
                    href={`/dashboard/payments/${encodeURIComponent(row.invoice_id)}`}
                    className="font-semibold text-emerald-300 hover:underline break-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
                  >
                    {row.order_id || row.invoice_id}
                  </Link>
                  <span className="block font-mono text-[11px] text-slate-500 break-all">{row.invoice_id}</span>
                </td>
                {showStore && (
                  <td data-label="Store" className="text-xs">
                    {storeNames[row.merchant_id] || row.merchant_id}
                  </td>
                )}
                <td data-label="Event" className="font-mono text-xs whitespace-nowrap">
                  {row.event || "unknown"}
                </td>
                <td data-label="Result" className="text-xs whitespace-nowrap">
                  <span
                    className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${
                      row.success === 1
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                        : "bg-rose-500/15 border-rose-500/40 text-rose-200"
                    }`}
                  >
                    {row.success === 1 ? "Delivered" : "Failed"}
                  </span>
                  <span className="block mt-1 text-slate-400 tabular-metric">
                    {row.http_status ? `HTTP ${row.http_status}` : "No response"}
                  </span>
                  <span className="block text-[11px] text-slate-500" title={row.target_url}>
                    to {urlHost(row.target_url)}
                  </span>
                </td>
                <td data-label="Attempt" className="text-xs whitespace-nowrap">
                  <WebhookAttempt attempt={row.event_attempt} max={WEBHOOK_MAX_ATTEMPTS} />
                </td>
                <td data-label="Next retry" className={`text-xs max-w-[15rem] ${TONE[retry.tone]}`}>
                  {retry.text}
                </td>
                <td data-label="Response" className="text-xs max-w-sm">
                  {excerpt ? (
                    <code className="block font-mono text-[11px] text-slate-300 whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {excerpt.length > 160 ? `${excerpt.slice(0, 160)}...` : excerpt}
                    </code>
                  ) : (
                    <span className="text-slate-500">Empty</span>
                  )}
                  <details className="mt-1.5">
                    <summary className="cursor-pointer text-[11px] font-semibold text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded">
                      Full response and payload
                    </summary>
                    <p className="mt-2 text-[11px] font-semibold text-slate-400">Response (first 1,000 bytes)</p>
                    <pre className="mt-1 max-h-48 overflow-auto p-2.5 rounded-lg bg-carbon-950 border border-slate-800 text-[11px] font-mono text-slate-200 whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {excerpt || "(empty)"}
                    </pre>
                    <p className="mt-2 text-[11px] font-semibold text-slate-400">Signed payload</p>
                    <pre className="mt-1 max-h-64 overflow-auto p-2.5 rounded-lg bg-carbon-950 border border-slate-800 text-[11px] font-mono text-emerald-200 whitespace-pre-wrap [overflow-wrap:anywhere]">
                      {prettyJson(row.payload_json)}
                    </pre>
                  </details>
                </td>
                <td data-label="Actions" className="text-xs">
                  <WebhookResendButton invoiceId={row.invoice_id} orderId={row.order_id || row.invoice_id} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
