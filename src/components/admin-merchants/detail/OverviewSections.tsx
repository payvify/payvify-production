import React from "react";
import { ChartLine, Gauge } from "lucide-react";
import { MerchantRevenuePanel } from "@/components/MerchantRevenuePanel";
import {
  formatPercent,
  formatUsd,
  formatUtc,
  isFeeLimitKnown,
  networkLabel,
  type MerchantDetail,
} from "@/lib/admin-merchant-detail";
import { EmptyState, Kpi, SectionCard, SectionError, TableFrame } from "../ui";

/** The account's numbers at a glance: volume, conversion, open invoices and fees. */
export function OverviewSection({ detail }: { detail: MerchantDetail }) {
  const k = detail.kpis;
  const failed = detail.sectionErrors.includes("overview");
  // Without the account's own limit, whether the balance reached it is not known either.
  const limitKnown = isFeeLimitKnown(detail);
  const atLimit = limitKnown && k.feeBalanceAtLimit;
  return (
    <SectionCard
      id="section-overview"
      title="Overview"
      icon={Gauge}
      data-tour="admin-merchant-kpis"
      description="Customer payments across all of this account's stores. Fee balance payments and the test network are left out. Amounts are the USD value when each invoice was created."
    >
      {failed ? <SectionError what="The invoice figures" /> : null}
      <dl className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">
        <Kpi
          label="Lifetime volume"
          value={formatUsd(k.lifetimeVolumeUsd)}
          hint={k.lastPaidAt ? `Last paid ${formatUtc(k.lastPaidAt, { dateOnly: true })}` : "No paid invoice yet"}
        />
        <Kpi
          label="Last 30 days"
          value={formatUsd(k.volume30dUsd)}
          hint={`${k.paid30dCount.toLocaleString("en-US")} payments, UTC days`}
        />
        <Kpi label="Paid invoices" value={k.paidCount.toLocaleString("en-US")} hint={`${k.invoiceCount.toLocaleString("en-US")} created in total`} />
        <Kpi
          label="Conversion"
          value={formatPercent(k.conversion)}
          hint={`Paid / (paid + expired): ${k.paidCount.toLocaleString("en-US")} / ${(k.paidCount + k.expiredCount).toLocaleString("en-US")}`}
        />
        <Kpi
          label="Average payment"
          value={k.averagePaymentUsd === null ? "n/a" : formatUsd(k.averagePaymentUsd)}
        />
        <Kpi
          label="Open invoices"
          value={k.openCount.toLocaleString("en-US")}
          hint={`${formatUsd(k.openUsd)} waiting (open-amount links count as $0)`}
        />
        <Kpi label="Fees taken on-chain" value={formatUsd(k.onChainFeesUsd)} hint="Router and Solana splits" />
        <Kpi
          label="Fee balance accruals"
          value={formatUsd(k.feeAccrualsUsd)}
          hint="Fees owed on direct payments"
        />
        <Kpi
          label="White-label surcharges"
          value={formatUsd(k.whiteLabelSurchargesUsd)}
          hint="Recorded on the fee balance"
        />
        <Kpi
          label="Fee balance now"
          value={formatUsd(k.feeBalanceUsd)}
          tone={atLimit ? "bad" : k.feeBalanceUsd > 0 ? "warn" : "default"}
          hint={
            !limitKnown
              ? `Limit not known (this account's own limit could not be read); paid so far ${formatUsd(k.feePaymentsUsd)}`
              : atLimit
                ? `At its ${formatUsd(k.feeLimitUsd)} limit (${k.feeLimitSource === "custom" ? "custom" : "platform default"}): direct rails are paused`
                : `Limit ${formatUsd(k.feeLimitUsd)} (${k.feeLimitSource === "custom" ? "custom for this account" : "platform default"}); paid so far ${formatUsd(k.feePaymentsUsd)}`
          }
        />
        <Kpi label="Unique payer wallets" value={k.uniquePayers.toLocaleString("en-US")} hint="On paid invoices" />
        <Kpi
          label="First invoice"
          value={k.firstInvoiceAt ? formatUtc(k.firstInvoiceAt, { dateOnly: true }) : "None"}
          hint={k.feeAdjustmentsUsd !== 0 ? `Manual fee adjustments ${formatUsd(k.feeAdjustmentsUsd)}` : undefined}
        />
      </dl>
    </SectionCard>
  );
}

/** The 30-day chart (the merchant's own revenue panel) and the coin and network mix. */
export function RevenueSection({ detail }: { detail: MerchantDetail }) {
  const { days, methods30d, lifetimeMix } = detail.revenue;
  const lifetimeTotal = lifetimeMix.reduce((sum, m) => sum + m.grossUsd, 0);
  const failed = detail.sectionErrors.includes("revenue");

  return (
    <div id="section-revenue" className="scroll-mt-36 space-y-4 min-w-0">
      {failed ? <SectionError what="The revenue figures" /> : null}
      {/* The merchant's own revenue panel, with the same window and figures they see. */}
      <MerchantRevenuePanel
        days={days}
        methods={methods30d}
        periodDays={30}
        headingLevel={2}
        className=""
        emptyHint="Nothing to chart for this account yet."
      />

      <SectionCard
        id="section-revenue-mix"
        title="Coin and network mix, all time"
        icon={ChartLine}
        description="Every paid customer invoice by what it was paid with."
      >
        {lifetimeMix.length === 0 ? (
          <EmptyState>No paid customer invoice yet.</EmptyState>
        ) : (
          <TableFrame label="Paid volume by coin and network, all time">
            <thead>
              <tr>
                <th scope="col">Paid with</th>
                <th scope="col">Network</th>
                <th scope="col">Payments</th>
                <th scope="col">Volume</th>
                <th scope="col">Share</th>
                <th scope="col">Fees on-chain</th>
              </tr>
            </thead>
            <tbody>
              {lifetimeMix.map((m) => (
                <tr key={`${m.currency}-${m.network}`}>
                  <th scope="row">{m.currency}</th>
                  <td data-label="Network">{networkLabel(m.network)}</td>
                  <td data-label="Payments" className="tabular-metric">
                    {m.count.toLocaleString("en-US")}
                  </td>
                  <td data-label="Volume" className="tabular-metric">
                    {formatUsd(m.grossUsd)}
                  </td>
                  <td data-label="Share" className="tabular-metric">
                    {lifetimeTotal > 0 ? formatPercent(m.grossUsd / lifetimeTotal) : "0%"}
                  </td>
                  <td data-label="Fees on-chain" className="tabular-metric">
                    {formatUsd(m.onChainFeesUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        )}
      </SectionCard>
    </div>
  );
}
