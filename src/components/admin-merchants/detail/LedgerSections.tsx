import React from "react";
import Link from "next/link";
import { ExternalLink, Filter, Receipt, Scale } from "lucide-react";
import {
  FEE_LEDGER_KIND_LABELS,
  INVOICE_STATUS_FILTERS,
  formatUsd,
  formatUtc,
  isFeeLimitKnown,
  networkLabel,
  shortenMiddle,
  type MerchantDetail,
} from "@/lib/admin-merchant-detail";
import { ALL_SUPPORTED_NETWORKS } from "@/lib/chain-constants";
import { FeeAdjustForm } from "../FeeAdjustForm";
import { FeeLimitForm } from "../FeeLimitForm";
import { EmptyState, ExternalA, Kpi, Pill, SectionCard, SectionError, TableFrame } from "../ui";
import { invoiceStatusTone } from "../labels";

const STATUS_FILTER_LABELS: Record<string, string> = {
  "": "Any status",
  pending: "Pending",
  confirming: "Confirming",
  paid: "Paid",
  expired: "Expired",
};

/** The latest invoices of the account, filtered from the URL (works without JavaScript). */
export function InvoicesSection({ detail }: { detail: MerchantDetail }) {
  const { filters, rows, total } = detail.invoices;
  const userId = detail.account.id;
  const filtered = Boolean(filters.status || filters.storeId || filters.network);
  const selectClass = "w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-xs text-white";

  return (
    <SectionCard
      id="section-invoices"
      title="Invoices"
      icon={Receipt}
      data-tour="admin-merchant-invoices"
      description={`The latest ${rows.length.toLocaleString("en-US")} of ${total.toLocaleString("en-US")} ${filtered ? "matching " : ""}invoices, newest first. A pending invoice past its window is shown as expired.`}
    >
      {detail.sectionErrors.includes("invoices") ? <SectionError what="The invoice list" /> : null}

      <form
        method="get"
        action={`/admin/merchants/${encodeURIComponent(userId)}#section-invoices`}
        className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[repeat(3,minmax(0,1fr))_auto] gap-3 items-end"
        aria-label="Filter invoices"
      >
        <div className="space-y-1">
          <label htmlFor="inv-status" className="block text-[11px] font-semibold text-slate-300">
            Status
          </label>
          <select id="inv-status" name="inv_status" defaultValue={filters.status} className={selectClass}>
            {INVOICE_STATUS_FILTERS.map((s) => (
              <option key={s || "any"} value={s}>
                {STATUS_FILTER_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="inv-store" className="block text-[11px] font-semibold text-slate-300">
            Store
          </label>
          <select id="inv-store" name="inv_store" defaultValue={filters.storeId} className={selectClass}>
            <option value="">All stores</option>
            {detail.stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label htmlFor="inv-network" className="block text-[11px] font-semibold text-slate-300">
            Network
          </label>
          <select id="inv-network" name="inv_network" defaultValue={filters.network} className={selectClass}>
            <option value="">All networks</option>
            {Object.keys(ALL_SUPPORTED_NETWORKS).map((n) => (
              <option key={n} value={n}>
                {networkLabel(n)}
              </option>
            ))}
            <option value="none">Coin not chosen yet</option>
          </select>
        </div>
        <div className="flex gap-2">
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Filter className="w-3.5 h-3.5" aria-hidden="true" />
            Filter
          </button>
          {filtered ? (
            <Link
              href={`/admin/merchants/${encodeURIComponent(userId)}#section-invoices`}
              className="inline-flex items-center px-3.5 py-2 rounded-lg text-xs font-semibold bg-carbon-800 border border-slate-700 text-slate-200 hover:bg-carbon-700"
            >
              Clear
            </Link>
          ) : null}
        </div>
      </form>

      {rows.length === 0 ? (
        <EmptyState>{filtered ? "No invoice matches these filters." : "This account has not created an invoice yet."}</EmptyState>
      ) : (
        <TableFrame label="Invoices of this account">
          <thead>
            <tr>
              <th scope="col">Created</th>
              <th scope="col">Order</th>
              <th scope="col">Store</th>
              <th scope="col">USD</th>
              <th scope="col">Coin amount</th>
              <th scope="col">Network</th>
              <th scope="col">Status</th>
              <th scope="col">Transaction</th>
              <th scope="col">Checkout</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((inv) => (
              <tr key={inv.id}>
                <th scope="row" className="font-mono whitespace-nowrap">
                  {formatUtc(inv.createdAt)}
                  <span className="block text-[10px] font-normal text-slate-500">{inv.id}</span>
                </th>
                <td data-label="Order" className="font-mono break-all">
                  {inv.orderId}
                  {inv.kind === "fee_settlement" ? (
                    <span className="block mt-1">
                      <Pill tone="info">Fee balance payment</Pill>
                    </span>
                  ) : null}
                </td>
                <td data-label="Store">{inv.storeName}</td>
                <td data-label="USD" className="tabular-metric whitespace-nowrap">
                  {inv.openAmount && inv.baseAmountUsd === 0 ? "Open amount" : formatUsd(inv.baseAmountUsd)}
                  {inv.amountCurrency === "EUR" && inv.requestedAmount !== null ? (
                    <span className="block text-[10px] text-slate-500">
                      Asked EUR {inv.requestedAmount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  ) : null}
                </td>
                <td data-label="Coin amount" className="font-mono whitespace-nowrap">
                  {inv.network && inv.currency ? `${inv.payAmount} ${inv.currency}` : "Customer chooses"}
                </td>
                <td data-label="Network">
                  {networkLabel(inv.network)}
                  {inv.network ? (
                    <span className="block text-[10px] text-slate-500">
                      {inv.settlementMode === "router_split" ? "Fee split on-chain" : "Direct transfer"}
                    </span>
                  ) : null}
                </td>
                <td data-label="Status">
                  <Pill tone={invoiceStatusTone(inv.status)}>{inv.status}</Pill>
                  {inv.overdue ? (
                    <span className="block text-[10px] text-slate-500 mt-1">stored as {inv.storedStatus}</span>
                  ) : null}
                  {inv.paidAt ? (
                    <span className="block text-[10px] text-slate-500 mt-1">paid {formatUtc(inv.paidAt)}</span>
                  ) : null}
                </td>
                <td data-label="Transaction" className="font-mono">
                  {inv.txHash ? (
                    inv.txUrl ? (
                      <ExternalA href={inv.txUrl}>{shortenMiddle(inv.txHash, 10, 6)}</ExternalA>
                    ) : (
                      shortenMiddle(inv.txHash, 10, 6)
                    )
                  ) : (
                    <span className="text-slate-600">-</span>
                  )}
                </td>
                <td data-label="Checkout">
                  <a
                    href={`/pay/${encodeURIComponent(inv.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-emerald-400 hover:underline"
                  >
                    Open <ExternalLink className="w-3 h-3" aria-hidden="true" />
                    <span className="sr-only">checkout of invoice {inv.id}</span>
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
    </SectionCard>
  );
}

/** "Limit $25.00 (custom)" or "Limit $5.00 (platform default)". */
export function feeLimitHint(k: Pick<MerchantDetail["kpis"], "feeLimitUsd" | "feeLimitSource">): string {
  return `Limit ${formatUsd(k.feeLimitUsd)} (${k.feeLimitSource === "custom" ? "custom" : "platform default"})`;
}

/** Every fee ledger entry with the balance after it, the account's limit and the adjust form. */
export function FeeLedgerSection({ detail }: { detail: MerchantDetail }) {
  const k = detail.kpis;
  const { entries, totalEntries } = detail.feeLedger;
  const storeNames = new Map(detail.stores.map((s) => [s.id, s.name]));
  // The account's own limit could not be read: the platform default is not shown as its limit.
  const limitUnknown = !isFeeLimitKnown(detail);
  const atLimit = !limitUnknown && k.feeBalanceAtLimit;

  return (
    <SectionCard
      id="section-fee-ledger"
      title="Fee ledger"
      icon={Scale}
      data-tour="admin-merchant-fee-ledger"
      description="Fees that could not be taken on-chain (Bitcoin, Litecoin, Dogecoin, TRON, native coins and direct EVM transfers), white-label surcharges, payments of the balance and manual adjustments. Positive rows are owed, negative rows are paid or credited."
    >
      {detail.sectionErrors.includes("fee-ledger") ? <SectionError what="The fee ledger" /> : null}
      {limitUnknown ? <SectionError what="This account's own fee balance limit" /> : null}
      <dl className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi
          label="Balance now"
          value={formatUsd(k.feeBalanceUsd)}
          tone={atLimit ? "bad" : k.feeBalanceUsd > 0 ? "warn" : "default"}
          hint={
            limitUnknown
              ? "Limit not known"
              : atLimit
                ? `At the ${formatUsd(k.feeLimitUsd)} limit: direct rails paused`
                : feeLimitHint(k)
          }
        />
        <Kpi label="Accrued" value={formatUsd(k.feeAccrualsUsd)} />
        <Kpi label="Surcharges" value={formatUsd(k.whiteLabelSurchargesUsd)} />
        <Kpi label="Paid" value={formatUsd(k.feePaymentsUsd)} />
        <Kpi label="Adjustments" value={formatUsd(k.feeAdjustmentsUsd)} />
        <Kpi label="Entries" value={totalEntries.toLocaleString("en-US")} />
      </dl>
      {k.feeBalanceRawUsd < 0 ? (
        <p className="text-[11px] text-slate-400">
          The ledger sums to {formatUsd(k.feeBalanceRawUsd)}: the account has credit, shown as a $0.00 balance.
        </p>
      ) : null}

      {/* Hidden while the account's limit cannot be read: the form would show the wrong starting point. */}
      {limitUnknown ? null : (
        <FeeLimitForm
          userId={detail.account.id}
          username={detail.account.username}
          balanceUsd={k.feeBalanceUsd}
          limitUsd={k.feeLimitUsd}
          source={k.feeLimitSource}
          defaultLimitUsd={k.feeLimitDefaultUsd}
        />
      )}

      <FeeAdjustForm
        userId={detail.account.id}
        username={detail.account.username}
        balanceUsd={k.feeBalanceUsd}
        limitUsd={limitUnknown ? null : k.feeLimitUsd}
      />

      {entries.length === 0 ? (
        <EmptyState>No fee ledger entry yet: every fee so far was taken on-chain, or nothing was paid.</EmptyState>
      ) : (
        <>
          {entries.length < totalEntries ? (
            <p className="text-[11px] text-slate-400">
              Showing the latest {entries.length.toLocaleString("en-US")} of {totalEntries.toLocaleString("en-US")} entries.
              The balance column is exact for every row; the JSON export holds more entries.
            </p>
          ) : null}
          <TableFrame label="Fee ledger entries with running balance">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Entry</th>
                <th scope="col">Amount</th>
                <th scope="col">Balance after</th>
                <th scope="col">Invoice</th>
                <th scope="col">Network</th>
                <th scope="col">Note</th>
                <th scope="col">Store</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <th scope="row" className="font-mono whitespace-nowrap">
                    {formatUtc(e.createdAt)}
                  </th>
                  <td data-label="Entry">{FEE_LEDGER_KIND_LABELS[e.kind] ?? e.kind}</td>
                  <td
                    data-label="Amount"
                    className={`tabular-metric whitespace-nowrap ${e.amountUsd < 0 ? "text-emerald-300" : "text-amber-200"}`}
                  >
                    {e.amountUsd > 0 ? "+" : ""}
                    {formatUsd(e.amountUsd, 4)}
                  </td>
                  <td data-label="Balance after" className="tabular-metric whitespace-nowrap">
                    {formatUsd(e.balanceAfterUsd, 4)}
                  </td>
                  <td data-label="Invoice" className="font-mono">
                    {e.invoiceId ? (
                      <a
                        href={`/pay/${encodeURIComponent(e.invoiceId)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-emerald-400 hover:underline break-all"
                      >
                        {e.invoiceId}
                      </a>
                    ) : (
                      <span className="text-slate-600">-</span>
                    )}
                  </td>
                  <td data-label="Network">{e.network ? networkLabel(e.network) : "-"}</td>
                  <td data-label="Note" className="break-words">
                    {e.note || <span className="text-slate-600">-</span>}
                  </td>
                  <td data-label="Store">{storeNames.get(e.storeId) ?? (e.storeId || "-")}</td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        </>
      )}
    </SectionCard>
  );
}
