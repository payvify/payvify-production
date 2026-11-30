import React from "react";
import Link from "next/link";
import { AlertTriangle, ArrowLeft, ExternalLink, FlaskConical, Info } from "lucide-react";
import { WEBHOOK_MAX_ATTEMPTS } from "@/lib/webhooks";
import {
  ALL_SUPPORTED_NETWORKS,
  getExplorerAddressUrl,
  getExplorerTxUrl,
  type NetworkKey,
} from "@/lib/chain-constants";
import {
  FEE_LEDGER_KIND_LABELS,
  amlFlagFromMetadata,
  buildInvoiceTimeline,
  coinOnNetworkLabel,
  formatMoney,
  formatUsd,
  formatUtcDateTime,
  invoiceFeeSummary,
  invoiceMoney,
  networkName,
  prettyMetadata,
  type InvoiceDetail,
} from "@/lib/merchant-analytics";
import { DashboardPageFrame, DashboardPageHeader } from "@/components/dashboard/DashboardPageHeader";
import { WebhookAttempt } from "@/components/dashboard/webhooks/WebhookAttempt";
import { PaymentStatusPill } from "./PaymentStatusPill";
import { InvoiceTimeline } from "./InvoiceTimeline";
import { CopyButton } from "./CopyButton";
import { ResendWebhookButton } from "./ResendWebhookButton";

const CARD ="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4";
const CARD_TITLE = "text-base font-bold text-white";
const ROW = "grid grid-cols-1 sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)] gap-x-4 gap-y-0.5 py-2.5 border-b border-slate-800/80 last:border-b-0";
const TERM = "text-xs font-semibold text-slate-400";
const VALUE = "text-sm text-slate-100 min-w-0 [overflow-wrap:anywhere]";

/** True for a network this build knows (the explorer links need one). */
export function isKnownNetwork(network: string | null): network is NetworkKey {
  return Boolean(network && Object.prototype.hasOwnProperty.call(ALL_SUPPORTED_NETWORKS, network));
}

function ExternalLinkTo({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
    >
      {children}
      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  );
}

/**
 * Everything about one invoice: status, amounts and fees, timeline, chain data,
 * checkout link, metadata, webhook deliveries (never their signature) and
 * fee-ledger rows. Server component: the page loads the data and checks that
 * the invoice belongs to the merchant before rendering this.
 */
export function PaymentDetailView({
  detail,
  confirmationsRequired,
  platformFeePercent,
  appBaseUrl,
}: {
  detail: InvoiceDetail;
  /** Confirmations the invoice's network needs (runtime setting); null without a network. */
  confirmationsRequired: number | null;
  /** The platform fee today, for the estimate on unpaid direct invoices. */
  platformFeePercent: number;
  /** For example https://payvify.io, without a trailing slash. */
  appBaseUrl: string;
}) {
  const inv = detail.invoice;
  const network = isKnownNetwork(inv.network) ? inv.network : null;
  const accrualUsd = detail.ledger.filter((r) => r.kind === "accrual").reduce((s, r) => s + r.amount_usd, 0);
  const surchargeUsd = detail.ledger.filter((r) => r.kind === "surcharge").reduce((s, r) => s + r.amount_usd, 0);
  const money = invoiceMoney({
    baseAmount: inv.base_amount,
    feeAmount: inv.fee_amount,
    merchantAmount: inv.merchant_amount,
    accrualUsd,
    surchargeUsd,
  });
  const paid = inv.status === "paid";
  const openAmountPending = inv.allow_open_amount === 1 && !(inv.base_amount > 0);
  const amountCurrency = (inv.amount_currency || "USD").toUpperCase() === "EUR" ? "EUR" : "USD";
  const requestedAmount = inv.requested_amount ?? null;
  const isFeeSettlement = inv.kind === "fee_settlement";
  const isTestnet = inv.network === "base_sepolia";
  const aml = amlFlagFromMetadata(inv.metadata_json);
  const metadata = prettyMetadata(inv.metadata_json);
  const timeline = buildInvoiceTimeline(inv, { confirmationsRequired });
  const checkoutUrl = `${appBaseUrl}/pay/${encodeURIComponent(inv.id)}`;
  const webhookUrl = (inv.callback_url || inv.store_callback_url || "").trim();
  const coinAmount =
    network && inv.currency && Number(inv.pay_amount) > 0 ? `${inv.pay_amount} ${inv.currency}` : null;
  // A payment found on-chain no longer expires: show when it was found instead.
  const secondDate: { label: string; at: string | null } = paid
    ? { label: "Paid", at: inv.paid_at }
    : inv.status === "expired"
      ? { label: "Expired", at: inv.expires_at }
      : inv.status === "confirming" && inv.tx_verified_at
        ? { label: "Payment found", at: inv.tx_verified_at }
        : { label: "Expires", at: inv.expires_at };
  const feeSummary = invoiceFeeSummary({
    status: inv.status,
    kind: inv.kind,
    settlementMode: inv.settlement_mode,
    network: inv.network,
    feePercent: inv.fee_percent,
    money,
    platformFeePercent,
  });

  return (
    <DashboardPageFrame>
      <Link
        href="/dashboard/payments"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
      >
        <ArrowLeft className="w-4 h-4" aria-hidden="true" />
        All payments
      </Link>

      <DashboardPageHeader
        title="Payment details"
        description={
          <>
            Order <strong className="text-slate-200 break-all">{inv.order_id}</strong> in {inv.store_name}. Invoice{" "}
            <code className="font-mono text-xs text-slate-300 break-all">{inv.id}</code>.
          </>
        }
        actions={
          <>
            <a
              href={checkoutUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
            >
              Open checkout
              <ExternalLink className="w-4 h-4" aria-hidden="true" />
              <span className="sr-only">(opens in a new tab)</span>
            </a>
            <CopyButton value={checkoutUrl} label="Copy checkout link" />
          </>
        }
      />

      {/* Status header */}
      <section
        aria-label="Status"
        data-tour="payment-status"
        className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-wrap items-center justify-between gap-5"
      >
        <div className="space-y-2 min-w-0">
          <PaymentStatusPill status={inv.status} size="md" />
          <p className="text-3xl font-extrabold text-white tabular-metric">
            {openAmountPending ? "Amount not entered yet" : formatUsd(inv.base_amount)}
          </p>
          {amountCurrency === "EUR" && requestedAmount !== null && (
            <p className="text-sm text-slate-300">{formatMoney(requestedAmount, "EUR")} requested, valued in US dollars</p>
          )}
          <p className="text-xs text-slate-400">
            {coinOnNetworkLabel({ currency: inv.currency, network: inv.network, customerRail: inv.customer_rail })}
            {coinAmount ? `, ${coinAmount}` : ""}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-xs">
          <div>
            <dt className="text-slate-400">Created</dt>
            <dd className="text-slate-100 font-semibold">{formatUtcDateTime(inv.created_at)}</dd>
          </div>
          <div>
            <dt className="text-slate-400">{secondDate.label}</dt>
            <dd className="text-slate-100 font-semibold">{formatUtcDateTime(secondDate.at) || "Not recorded"}</dd>
          </div>
        </dl>
      </section>

      {isFeeSettlement && (
        <div role="note" className="p-4 rounded-xl border text-xs bg-sky-950/40 border-sky-500/40 text-sky-100 flex gap-2">
          <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
          <p>
            This invoice paid your Payvify fee balance. It is not a customer payment, so it is not counted in your
            income, payments or exports.
          </p>
        </div>
      )}
      {isTestnet && (
        <div role="note" className="p-4 rounded-xl border text-xs bg-amber-950/40 border-amber-500/40 text-amber-100 flex gap-2">
          <FlaskConical className="w-4 h-4 shrink-0" aria-hidden="true" />
          <p>
            Base Sepolia is a test network: this invoice was never real money and is left out of your totals. Payvify has
            no test mode on payvify.io; to try the flow, pay a real $1 invoice in USDC on Base or Solana.
          </p>
        </div>
      )}
      {aml && (
        <div
          role="alert"
          data-tour="payment-aml"
          className="p-4 rounded-xl border text-xs bg-rose-950/40 border-rose-500/40 text-rose-100 space-y-1.5"
        >
          <p className="flex items-center gap-2 font-bold">
            <AlertTriangle className="w-4 h-4" aria-hidden="true" />
            Flagged by the address screening
          </p>
          <p>
            The payer&apos;s address matched a sanctions or risk list when it was screened. Check this payment before you
            deliver anything, and contact support if you need help.
          </p>
          <dl className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
            <div>
              <dt className="text-rose-300">Category</dt>
              <dd className="font-semibold">{aml.category || "Not given"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-rose-300">Address</dt>
              <dd className="font-mono break-all">{aml.address || "Not given"}</dd>
            </div>
            <div>
              <dt className="text-rose-300">Screened</dt>
              <dd>{formatUtcDateTime(aml.screenedAt) || "Not recorded"}</dd>
            </div>
          </dl>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6 min-w-0">
          <section aria-labelledby="amount-heading" className={CARD} data-tour="payment-amounts">
            <h2 id="amount-heading" className={CARD_TITLE}>
              Amount
            </h2>
            <dl>
              <div className={ROW}>
                <dt className={TERM}>Amount requested</dt>
                <dd className={VALUE}>
                  {openAmountPending
                    ? "The customer enters the amount"
                    : amountCurrency === "EUR" && requestedAmount !== null
                      ? formatMoney(requestedAmount, "EUR")
                      : formatUsd(inv.base_amount)}
                  {inv.allow_open_amount === 1 && !openAmountPending ? " (entered by the customer)" : ""}
                </dd>
              </div>
              <div className={ROW}>
                <dt className={TERM}>Value in US dollars</dt>
                <dd className={`${VALUE} tabular-metric`}>{openAmountPending ? "Not known yet" : formatUsd(money.grossUsd)}</dd>
              </div>
              <div className={ROW}>
                <dt className={TERM}>Coin amount</dt>
                <dd className={`${VALUE} font-mono`}>
                  {coinAmount ?? <span className="font-sans text-slate-400">Set when the network and coin are chosen</span>}
                </dd>
              </div>
              <div className={ROW}>
                <dt className={TERM}>Platform fee</dt>
                <dd className={VALUE}>{feeSummary}</dd>
              </div>
              <div className={ROW}>
                <dt className={TERM}>White-label surcharge</dt>
                <dd className={VALUE}>{money.surchargeUsd > 0 ? `${formatUsd(money.surchargeUsd)}, added to your fee balance` : "None"}</dd>
              </div>
              <div className={ROW}>
                <dt className={TERM}>Sent to your wallet</dt>
                <dd className={`${VALUE} tabular-metric`}>{paid ? formatUsd(money.inWalletUsd) : "Nothing yet"}</dd>
              </div>
              <div className={ROW}>
                <dt className={TERM}>You keep after all fees</dt>
                <dd className="text-sm min-w-0 tabular-metric font-bold text-emerald-300">
                  {paid ? formatUsd(money.netUsd) : "Nothing yet"}
                </dd>
              </div>
            </dl>
          </section>

          <section aria-labelledby="timeline-heading" className={CARD}>
            <h2 id="timeline-heading" className={CARD_TITLE}>
              Timeline
            </h2>
            <InvoiceTimeline steps={timeline} />
          </section>

          <section aria-labelledby="chain-heading" className={CARD} data-tour="payment-transaction">
            <h2 id="chain-heading" className={CARD_TITLE}>
              Transaction and wallets
            </h2>
            <dl>
              <div className={ROW}>
                <dt className={TERM}>Network</dt>
                <dd className={VALUE}>
                  {network ? ALL_SUPPORTED_NETWORKS[network].name : inv.customer_rail === 1 ? "Chosen by the customer at checkout" : "Not set"}
                </dd>
              </div>
              {network && (
                <div className={ROW}>
                  <dt className={TERM}>Settlement</dt>
                  <dd className={VALUE}>
                    {inv.settlement_mode === "router_split"
                      ? "Split on-chain: the fee is taken inside the payment"
                      : "Straight to your wallet: any fee goes on your fee balance"}
                  </dd>
                </div>
              )}
              <div className={ROW}>
                <dt className={TERM}>Transaction</dt>
                <dd className={`${VALUE} space-y-1`}>
                  {inv.tx_hash ? (
                    <>
                      <span className="block font-mono text-xs break-all">{inv.tx_hash}</span>
                      {network && (
                        <ExternalLinkTo href={getExplorerTxUrl(network, inv.tx_hash)}>
                          View on the {networkName(network)} explorer
                        </ExternalLinkTo>
                      )}
                      {!inv.tx_verified_at && inv.status !== "paid" && (
                        <span className="block text-xs text-amber-200">
                          Submitted by the payer and not matched on-chain yet.
                        </span>
                      )}
                    </>
                  ) : (
                    <span className="text-slate-400">No transaction yet</span>
                  )}
                </dd>
              </div>
              <div className={ROW}>
                <dt className={TERM}>Payer wallet</dt>
                <dd className={`${VALUE} space-y-1`}>
                  {inv.payer_wallet ? (
                    <>
                      <span className="block font-mono text-xs break-all">{inv.payer_wallet}</span>
                      {network && (
                        <ExternalLinkTo href={getExplorerAddressUrl(network, inv.payer_wallet)}>View address</ExternalLinkTo>
                      )}
                    </>
                  ) : (
                    <span className="text-slate-400">Not known yet</span>
                  )}
                </dd>
              </div>
              <div className={ROW}>
                <dt className={TERM}>Your receiving wallet</dt>
                <dd className={`${VALUE} space-y-1`}>
                  {inv.merchant_wallet ? (
                    <>
                      <span className="block font-mono text-xs break-all">{inv.merchant_wallet}</span>
                      {network && (
                        <ExternalLinkTo href={getExplorerAddressUrl(network, inv.merchant_wallet)}>View address</ExternalLinkTo>
                      )}
                    </>
                  ) : (
                    <span className="text-slate-400">Set when the customer chooses the coin</span>
                  )}
                </dd>
              </div>
            </dl>
          </section>
        </div>

        <div className="space-y-6 min-w-0">
          <section aria-labelledby="checkout-heading" className={CARD}>
            <h2 id="checkout-heading" className={CARD_TITLE}>
              Checkout link
            </h2>
            <p className="font-mono text-xs text-slate-200 break-all p-3 rounded-lg bg-carbon-950 border border-slate-800">
              {checkoutUrl}
            </p>
            <div className="flex flex-wrap gap-2">
              <CopyButton value={checkoutUrl} label="Copy link" />
              <ExternalLinkTo href={checkoutUrl}>Open</ExternalLinkTo>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {paid
                ? "Paid. Anyone with the link now sees that this invoice is paid."
                : inv.status === "expired"
                  ? "This invoice has expired. If the customer still wants to pay, create a new invoice."
                  : inv.status === "confirming"
                    ? "A payment for this invoice is being confirmed on-chain."
                    : `Can be paid until ${formatUtcDateTime(inv.expires_at)}.`}
            </p>
          </section>

          <section aria-labelledby="details-heading" className={CARD}>
            <h2 id="details-heading" className={CARD_TITLE}>
              Description and metadata
            </h2>
            <div className="space-y-1.5">
              <p className={TERM}>Description</p>
              <p className="text-sm text-slate-200 whitespace-pre-wrap [overflow-wrap:anywhere]">
                {inv.description || <span className="text-slate-400">None</span>}
              </p>
            </div>
            <div className="space-y-1.5">
              <p className={TERM}>Metadata</p>
              {metadata ? (
                <>
                  <pre
                    tabIndex={0}
                    aria-label="Invoice metadata"
                    className="max-h-80 overflow-auto p-3 rounded-lg bg-carbon-950 border border-slate-800 text-[11px] leading-relaxed font-mono text-slate-200 whitespace-pre-wrap [overflow-wrap:anywhere] focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
                  >
                    {metadata.text}
                  </pre>
                  {!metadata.valid && (
                    <p className="text-[11px] text-amber-200">
                      Shown as stored: metadata is cut at 4,000 characters, which made it invalid JSON.
                    </p>
                  )}
                </>
              ) : (
                <p className="text-sm text-slate-400">None</p>
              )}
            </div>
            {inv.success_url && (
              <div className="space-y-1.5">
                <p className={TERM}>Return link after payment</p>
                <p className="font-mono text-xs text-slate-200 break-all">{inv.success_url}</p>
              </div>
            )}
          </section>
        </div>
      </div>

      <section aria-labelledby="webhooks-heading" className={CARD} data-tour="payment-webhooks">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <h2 id="webhooks-heading" className={CARD_TITLE}>
              Webhook deliveries
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
              Payvify sends <code className="font-mono">invoice.paid</code> to your webhook URL when the invoice is paid.
              A resend sends the current status. Each event gets up to {WEBHOOK_MAX_ATTEMPTS} delivery attempts, resends
              included. After the last one Payvify stops retrying; a resend by hand still sends the event and shows
              here as a manual resend.
            </p>
          </div>
          <Link href="/dashboard/webhooks" className="text-xs font-semibold text-emerald-300 hover:underline">
            All deliveries
          </Link>
        </div>

        {!isFeeSettlement &&
          (webhookUrl ? (
            <div className="space-y-1">
              <p className="text-xs text-slate-400">
                Sent to <span className="font-mono text-slate-200 break-all">{webhookUrl}</span>
              </p>
              <ResendWebhookButton invoiceId={inv.id} />
            </div>
          ) : (
            <p className="text-sm text-slate-300">
              This store has no webhook URL, so nothing is sent.{" "}
              <Link href="/dashboard/developers" className="text-emerald-300 font-semibold hover:underline">
                Add one in Developers
              </Link>
              .
            </p>
          ))}

        {detail.deliveries.length === 0 ? (
          <p className="text-sm text-slate-400 rounded-xl border border-dashed border-slate-700 p-4">
            No webhook has been sent for this invoice yet.
          </p>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Webhook deliveries of this invoice">
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th scope="col">Sent (UTC)</th>
                  <th scope="col">Event</th>
                  <th scope="col">Result</th>
                  <th scope="col">HTTP status</th>
                  <th scope="col">Attempt</th>
                  <th scope="col">Response</th>
                </tr>
              </thead>
              <tbody>
                {detail.deliveries.map((d) => (
                  <tr key={d.id}>
                    <th scope="row" className="whitespace-nowrap font-normal">
                      <time dateTime={d.created_at}>{formatUtcDateTime(d.created_at, { seconds: true })}</time>
                    </th>
                    <td data-label="Event" className="font-mono text-xs">
                      {d.event}
                    </td>
                    <td data-label="Result">
                      <span
                        className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-semibold ${
                          d.success === 1
                            ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                            : "bg-rose-500/15 border-rose-500/40 text-rose-200"
                        }`}
                      >
                        {d.success === 1 ? "Delivered" : "Failed"}
                      </span>
                    </td>
                    <td data-label="HTTP status" className="tabular-metric">
                      {d.http_status ? d.http_status : "No response"}
                    </td>
                    <td data-label="Attempt" className="whitespace-nowrap">
                      <WebhookAttempt attempt={d.event_attempt} max={WEBHOOK_MAX_ATTEMPTS} />
                    </td>
                    <td data-label="Response" className="max-w-md">
                      {d.response_excerpt ? (
                        <code className="block font-mono text-[11px] text-slate-300 whitespace-pre-wrap [overflow-wrap:anywhere]">
                          {d.response_excerpt.length > 240 ? `${d.response_excerpt.slice(0, 240)}...` : d.response_excerpt}
                        </code>
                      ) : (
                        <span className="text-slate-500">Empty</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="ledger-heading" className={CARD} data-tour="payment-fee-ledger">
        <div className="space-y-1">
          <h2 id="ledger-heading" className={CARD_TITLE}>
            Fee balance entries
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed max-w-2xl">
            Fees that could not be taken inside the payment (Bitcoin, Litecoin, Dogecoin, TRON, native coins and direct
            transfers) and white-label surcharges are added to your fee balance.
          </p>
        </div>
        {detail.ledger.length === 0 ? (
          <p className="text-sm text-slate-400 rounded-xl border border-dashed border-slate-700 p-4">
            {paid && money.onchainFeeUsd > 0
              ? "None: the fee of this payment was taken on-chain."
              : "No fee balance entries for this invoice."}
          </p>
        ) : (
          <div className="table-wrapper" tabIndex={0} role="region" aria-label="Fee balance entries of this invoice">
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th scope="col">Recorded (UTC)</th>
                  <th scope="col">Type</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Note</th>
                </tr>
              </thead>
              <tbody>
                {detail.ledger.map((row) => (
                  <tr key={row.id}>
                    <th scope="row" className="whitespace-nowrap font-normal">
                      <time dateTime={row.created_at}>{formatUtcDateTime(row.created_at)}</time>
                    </th>
                    <td data-label="Type">{FEE_LEDGER_KIND_LABELS[row.kind] ?? row.kind}</td>
                    <td data-label="Amount" className="tabular-metric">
                      {formatUsd(row.amount_usd)}
                    </td>
                    <td data-label="Note" className="text-slate-300">
                      {row.note || ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </DashboardPageFrame>
  );
}
