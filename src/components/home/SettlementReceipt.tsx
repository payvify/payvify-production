import React from "react";

const EXAMPLE_TOTAL = 1250;

function money(value: number): string {
  return value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * The homepage's signature object: the paper receipt of an example invoice.
 * It prints when the page opens, goes from "waiting" to "paid" and gets
 * stamped. Pure CSS (.pv-receipt in globals.css): no JavaScript, and every
 * row has its final size from the first paint, so nothing moves the layout.
 * Visitors who prefer reduced motion see the paid receipt straight away.
 * `baseConfirmations` is the number of blocks Base waits for, as set in the
 * super admin (2 by default).
 */
export function SettlementReceipt({
  feePercent,
  baseConfirmations = 2,
}: {
  feePercent: number;
  baseConfirmations?: number;
}) {
  const safeFee = Number.isFinite(feePercent) && feePercent > 0 ? feePercent : 0;
  const fee = Math.round(EXAMPLE_TOTAL * safeFee) / 100;
  const net = EXAMPLE_TOTAL - fee;
  const blocks = Number.isInteger(baseConfirmations) && baseConfirmations > 0 ? baseConfirmations : 2;

  return (
    <figure className="pv-receipt-figure">
      <div className="pv-receipt-wrap">
        <div className="pv-receipt">
          <div className="pv-receipt-head">
            <div>
              <div className="pv-receipt-brand">Payvify</div>
              <div className="pv-ink-muted">Payment receipt</div>
            </div>
            <div className="text-right min-w-0 [overflow-wrap:anywhere]">
              <div className="pv-ink-muted">Invoice</div>
              <div>inv_3f9c2a71d04e8b6a5c17</div>
            </div>
          </div>

          <dl className="pv-receipt-rows">
            <div>
              <dt>Merchant</dt>
              <dd>Northwind Studio</dd>
            </div>
            <div>
              <dt>Order</dt>
              <dd>A-1042</dd>
            </div>
            <div>
              <dt>Amount</dt>
              <dd>{money(EXAMPLE_TOTAL)} USD</dd>
            </div>
            <div>
              <dt>Paid with</dt>
              <dd>USDC on Base</dd>
            </div>
          </dl>

          <hr className="pv-rule" />

          <dl className="pv-receipt-rows">
            <div>
              <dt>
                To your wallet <span className="pv-ink-muted">0x5A1c...9e3F</span>
              </dt>
              <dd className="pv-ink-strong">{money(net)}</dd>
            </div>
            <div>
              <dt>Payvify fee ({safeFee.toFixed(2)}%)</dt>
              <dd>{money(fee)}</dd>
            </div>
          </dl>
          <div className="pv-split" aria-hidden="true">
            <span
              className="pv-split-fill"
              style={{ width: `${Math.max(0, Math.min(100, 100 - safeFee))}%` }}
            />
          </div>
          <div className="pv-held">
            <dl className="pv-receipt-rows">
              <div>
                <dt>Held by Payvify</dt>
                <dd>0.00</dd>
              </div>
            </dl>
            <div className="pv-stamp" aria-hidden="true">
              Paid
            </div>
          </div>

          <hr className="pv-rule" />

          <dl className="pv-receipt-rows">
            <div>
              <dt>Status</dt>
              <dd className="pv-states">
                <span className="pv-state pv-state-1" aria-hidden="true">
                  <i className="pv-dot pv-dot-wait" />
                  Waiting for payment
                </span>
                <span className="pv-state pv-state-2" aria-hidden="true">
                  <i className="pv-dot pv-dot-seen" />
                  {`Seen on Base, 1 of ${blocks}`}
                </span>
                <span className="pv-state pv-state-3">
                  <i className="pv-dot pv-dot-paid" />
                  {`Paid, ${blocks} of ${blocks} ${blocks === 1 ? "block" : "blocks"}`}
                </span>
              </dd>
            </div>
            <div className="pv-at-seen">
              <dt>Transaction</dt>
              <dd>0x8c1e...4b2d</dd>
            </div>
            <div className="pv-at-done">
              <dt>Webhook</dt>
              <dd>invoice.paid, 200 OK</dd>
            </div>
          </dl>
        </div>
      </div>
      <figcaption className="pv-receipt-caption">
        {fee > 0 ? (
          <>
            Example: a ${money(EXAMPLE_TOTAL)} invoice paid in USDC on Base. ${money(net)} reaches
            the merchant&apos;s wallet in the same transaction that pays the ${money(fee)} fee, and
            Payvify holds nothing at any point.
          </>
        ) : (
          <>
            Example: a ${money(EXAMPLE_TOTAL)} invoice paid in USDC on Base. The whole amount
            reaches the merchant&apos;s wallet, and Payvify holds nothing at any point.
          </>
        )}
      </figcaption>
    </figure>
  );
}
