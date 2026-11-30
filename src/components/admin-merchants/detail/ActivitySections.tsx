import React from "react";
import { Fingerprint, Webhook } from "lucide-react";
import {
  formatPercent,
  formatUtc,
  shortenMiddle,
  type MerchantDetail,
} from "@/lib/admin-merchant-detail";
import { ConfirmActionButton } from "../ConfirmActionButton";
import { EmptyState, Fact, Kpi, Pill, SectionCard, SectionError, TableFrame } from "../ui";
import { severityTone } from "../labels";

/** The last webhook deliveries of every store, with "Retry" on the newest attempt of each invoice. */
export function WebhooksSection({ detail }: { detail: MerchantDetail }) {
  const w = detail.webhooks;
  const storeNames = new Map(detail.stores.map((s) => [s.id, s.name]));
  const newestPerInvoice = new Set<string>();
  const seen = new Set<string>();
  for (const row of w.rows) {
    if (seen.has(row.invoiceId)) continue;
    seen.add(row.invoiceId);
    newestPerInvoice.add(row.id);
  }

  return (
    <SectionCard
      id="section-webhooks"
      title="Webhooks"
      icon={Webhook}
      data-tour="admin-merchant-webhooks"
      description="Signed order updates sent to the stores' callback URLs. Each payment event gets up to 5 delivery attempts in total; the attempt number counts every delivery of the invoice, including manual resends. Signatures are never shown."
    >
      {detail.sectionErrors.includes("webhooks") ? <SectionError what="The webhook deliveries" /> : null}
      <dl className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Kpi
          label="Attempt success rate"
          value={formatPercent(w.successRate)}
          tone={w.successRate !== null && w.successRate < 0.9 ? "warn" : "default"}
          hint={`${w.delivered.toLocaleString("en-US")} of ${w.attempts.toLocaleString("en-US")} attempts`}
        />
        <Kpi
          label="Invoices delivered"
          value={`${w.invoicesDelivered.toLocaleString("en-US")} / ${w.invoices.toLocaleString("en-US")}`}
          hint="At least one successful attempt"
        />
        <Kpi label="Last failure" value={w.lastFailureAt ? formatUtc(w.lastFailureAt, { dateOnly: true }) : "None"} />
        <Kpi label="Shown below" value={w.rows.length.toLocaleString("en-US")} hint="Latest deliveries" />
      </dl>

      {w.rows.length === 0 ? (
        <EmptyState>No webhook delivery yet. Stores without a callback URL receive none.</EmptyState>
      ) : (
        <TableFrame label="Webhook deliveries">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Invoice</th>
              <th scope="col">Event</th>
              <th scope="col">HTTP</th>
              <th scope="col">Attempt</th>
              <th scope="col">Result</th>
              <th scope="col">Sent to</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {w.rows.map((row) => (
              <tr key={row.id}>
                <th scope="row" className="font-mono whitespace-nowrap">
                  {formatUtc(row.createdAt)}
                </th>
                <td data-label="Invoice" className="font-mono">
                  <a
                    href={`/pay/${encodeURIComponent(row.invoiceId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-emerald-400 hover:underline break-all"
                  >
                    {row.invoiceId}
                  </a>
                  <span className="block text-[10px] font-sans text-slate-500">{storeNames.get(row.storeId) ?? row.storeId}</span>
                </td>
                <td data-label="Event" className="font-mono">
                  {row.event ?? "unknown"}
                </td>
                <td data-label="HTTP" className="font-mono">
                  {row.httpStatus ?? "no answer"}
                </td>
                <td data-label="Attempt" className="tabular-metric">
                  #{row.attempt}
                </td>
                <td data-label="Result">
                  <Pill tone={row.success ? "good" : "bad"}>{row.success ? "Delivered" : "Failed"}</Pill>
                  {!row.success && row.responseExcerpt ? (
                    <span className="block mt-1 text-[10px] text-slate-500 break-words" title={row.responseExcerpt}>
                      {row.responseExcerpt.slice(0, 120)}
                    </span>
                  ) : null}
                </td>
                <td data-label="Sent to" className="font-mono break-all" title={row.targetUrl}>
                  {shortenMiddle(row.targetUrl, 28, 12)}
                </td>
                <td data-label="Action">
                  {newestPerInvoice.has(row.id) ? (
                    <ConfirmActionButton
                      label="Retry"
                      icon="send"
                      title={`Send the webhook of ${row.invoiceId} again?`}
                      description={[
                        "The invoice's current status is sent to the store's callback URL as a new, signed delivery. The store's server must cope with repeats: it may already have handled this order.",
                      ]}
                      confirmLabel="Send again"
                      endpoint={{ kind: "webhook_retry" }}
                      body={{ invoice_id: row.invoiceId }}
                      resultKind="webhook"
                      successMessage="Webhook sent."
                    />
                  ) : (
                    <span className="text-slate-600">-</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
    </SectionCard>
  );
}

/** Security log of the account: sign-ins and their addresses, refused sign-ins and every event. */
export function SecuritySection({ detail }: { detail: MerchantDetail }) {
  const s = detail.security;
  return (
    <SectionCard
      id="section-security"
      title="Security timeline"
      icon={Fingerprint}
      data-tour="admin-merchant-security"
      description="Events recorded under this account, including actions Payvify support took on it (recorded as admin-console)."
    >
      {detail.sectionErrors.includes("security") ? <SectionError what="Part of the security log" /> : null}
      <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Fact label="Last sign-in">
          {detail.lastSignIn
            ? `${formatUtc(detail.lastSignIn.at)} from ${detail.lastSignIn.ip || "an unknown address"}`
            : "No sign-in recorded"}
        </Fact>
        <Fact label="Refused sign-ins, last 30 days">
          <span className={s.failedLast30d > 0 ? "text-amber-300 font-semibold" : ""}>
            {s.failedLast30d.toLocaleString("en-US")}
          </span>
        </Fact>
        <Fact label="Addresses used to sign in">{s.ipSummary.length.toLocaleString("en-US")}</Fact>
      </dl>

      <div className="space-y-2">
        <h3 className="text-xs font-bold text-slate-200">Sign-in addresses</h3>
        {s.ipSummary.length === 0 ? (
          <EmptyState>No sign-in recorded for this account.</EmptyState>
        ) : (
          <TableFrame label="Addresses this account signed in from">
            <thead>
              <tr>
                <th scope="col">IP address</th>
                <th scope="col">Sign-ins</th>
                <th scope="col">Refused</th>
                <th scope="col">First seen</th>
                <th scope="col">Last seen</th>
                <th scope="col">Last browser</th>
              </tr>
            </thead>
            <tbody>
              {s.ipSummary.slice(0, 50).map((ip) => (
                <tr key={ip.ip}>
                  <th scope="row" className="font-mono break-all">
                    {ip.ip}
                  </th>
                  <td data-label="Sign-ins" className="tabular-metric">
                    {ip.signIns}
                  </td>
                  <td data-label="Refused" className={`tabular-metric ${ip.failures > 0 ? "text-amber-300" : ""}`}>
                    {ip.failures}
                  </td>
                  <td data-label="First seen" className="font-mono whitespace-nowrap">
                    {formatUtc(ip.firstSeen)}
                  </td>
                  <td data-label="Last seen" className="font-mono whitespace-nowrap">
                    {formatUtc(ip.lastSeen)}
                  </td>
                  <td data-label="Last browser" className="break-words text-slate-400" title={ip.lastUserAgent ?? undefined}>
                    {ip.lastUserAgent ? ip.lastUserAgent.slice(0, 80) : "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
      </div>

      {s.recentFailures.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-slate-200">Refused sign-ins, last 30 days</h3>
          <TableFrame label="Refused sign-ins in the last 30 days">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Event</th>
                <th scope="col">IP address</th>
                <th scope="col">Browser</th>
              </tr>
            </thead>
            <tbody>
              {s.recentFailures.map((f, index) => (
                <tr key={`${f.created_at}-${index}`}>
                  <th scope="row" className="font-mono whitespace-nowrap">
                    {formatUtc(f.created_at)}
                  </th>
                  <td data-label="Event" className="font-mono">
                    {f.event_type}
                  </td>
                  <td data-label="IP address" className="font-mono break-all">
                    {f.ip_address || "-"}
                  </td>
                  <td data-label="Browser" className="break-words text-slate-400">
                    {(f.user_agent || "-").slice(0, 80)}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        </div>
      ) : null}

      <div className="space-y-2">
        <h3 className="text-xs font-bold text-slate-200">All events (latest {s.timeline.length})</h3>
        {s.timeline.length === 0 ? (
          <EmptyState>No security event recorded under this account.</EmptyState>
        ) : (
          <TableFrame label="Security events of this account">
            <thead>
              <tr>
                <th scope="col">Time</th>
                <th scope="col">Event</th>
                <th scope="col">Severity</th>
                <th scope="col">IP address</th>
                <th scope="col">Browser</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {s.timeline.map((e) => (
                <tr key={e.id}>
                  <th scope="row" className="font-mono whitespace-nowrap">
                    {formatUtc(e.createdAt)}
                  </th>
                  <td data-label="Event" className="font-mono break-all">
                    {e.eventType}
                  </td>
                  <td data-label="Severity">
                    <Pill tone={severityTone(e.severity)}>{e.severity}</Pill>
                  </td>
                  <td data-label="IP address" className="font-mono break-all">
                    {e.ipAddress}
                  </td>
                  <td data-label="Browser" className="break-words text-slate-400" title={e.userAgent ?? undefined}>
                    {e.userAgent ? e.userAgent.slice(0, 60) : "-"}
                  </td>
                  <td data-label="Details" className="break-words">
                    {e.details}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
      </div>
    </SectionCard>
  );
}
