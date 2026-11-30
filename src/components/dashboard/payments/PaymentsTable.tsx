import React from "react";
import Link from "next/link";
import { PaymentStatusPill } from "./PaymentStatusPill";
import {
  coinOnNetworkLabel,
  formatUtcDateTime,
  invoiceAmountUsdLabel,
  requestedAmountLabel,
  shortenMiddle,
  type PaymentListRow,
} from "@/lib/merchant-analytics";

/** The amount the payer sends, as stored; nothing until a network and an amount are set. */
function coinAmount(row: PaymentListRow): string {
  if (!row.network || !row.currency) return "";
  const amount = (row.pay_amount || "").trim();
  if (!amount || !(Number(amount) > 0)) return "";
  return `${amount} ${row.currency}`;
}

/**
 * One page of invoices. Each row's order id links to the payment's detail page.
 * Under 600 px wide the rows become stacked cards (globals.css responsive-stack).
 */
export function PaymentsTable({
  rows,
  storeNames,
  showStore,
}: {
  rows: PaymentListRow[];
  storeNames: Record<string, string>;
  showStore: boolean;
}) {
  return (
    <div className="table-wrapper" tabIndex={0} role="region" aria-label="Payments" data-tour="payments-table">
      <table className="responsive-stack">
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Created (UTC)</th>
            <th scope="col">Amount (USD)</th>
            <th scope="col">Coin amount</th>
            <th scope="col">Coin and network</th>
            <th scope="col">Status</th>
            {showStore && <th scope="col">Store</th>}
            <th scope="col">Payer</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const requested = requestedAmountLabel(row);
            const coin = coinAmount(row);
            return (
              <tr key={row.id}>
                {/* globals.css keeps table headers on one line; a long order id must wrap. */}
                <th scope="row" className="min-w-[10rem] max-w-[18rem] !whitespace-normal">
                  <Link
                    href={`/dashboard/payments/${encodeURIComponent(row.id)}`}
                    className="font-semibold text-emerald-300 hover:text-emerald-200 hover:underline break-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 rounded"
                  >
                    {row.order_id || row.id}
                  </Link>
                  <span className="block font-mono text-[11px] font-normal text-slate-500 break-all">{row.id}</span>
                </th>
                <td data-label="Created" className="whitespace-nowrap">
                  <time dateTime={row.created_at}>{formatUtcDateTime(row.created_at)}</time>
                </td>
                <td data-label="Amount" className="tabular-metric whitespace-nowrap">
                  {invoiceAmountUsdLabel(row)}
                  {requested && <span className="block text-[11px] text-slate-500">{requested}</span>}
                </td>
                <td data-label="Coin amount" className="font-mono text-xs break-all">
                  {coin || <span className="text-slate-500 font-sans">Not set yet</span>}
                </td>
                <td data-label="Coin and network">
                  {coinOnNetworkLabel({
                    currency: row.currency,
                    network: row.network,
                    customerRail: row.customer_rail,
                  })}
                </td>
                <td data-label="Status">
                  <PaymentStatusPill status={row.status} />
                </td>
                {showStore && <td data-label="Store">{storeNames[row.merchant_id] || row.merchant_id}</td>}
                <td data-label="Payer">
                  {row.payer_wallet ? (
                    <span title={row.payer_wallet} className="font-mono text-xs">
                      {shortenMiddle(row.payer_wallet)}
                    </span>
                  ) : (
                    <span className="text-slate-500">Not known yet</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
