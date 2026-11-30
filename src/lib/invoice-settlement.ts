import { randomBytes } from "node:crypto";
import type { LockedInvoiceRow } from "./invoice-rail";
import { execute, queryOne, type InvoiceRow } from "./db";
import { getRuntimeConfig } from "./runtime-config";
import { isUtxoNetwork } from "./chain-constants";
import { getStoreSettledVolumeUsd, whiteLabelSurchargePercent } from "./whitelabel";
import { deferTask } from "./defer";
import { notifyPaymentConfirmed, notifyPaymentDetected } from "./telegram-notify";
import { isSameWallet, owedFeePercentIfUncollected } from "./fee-ledger";
import { dispatchInvoiceWebhook } from "./webhooks";
import { recordAffiliateCommissionForInvoice } from "./affiliates";

/**
 * Single place where an invoice changes to `confirming` or `paid`.
 *
 * One on-chain transaction may settle at most one invoice. That rule is enforced
 * here on the transaction the verifier actually resolved (not the one a client
 * claimed), and again by the partial unique index `idx_invoices_paid_tx_unique`,
 * so two concurrent requests cannot both succeed.
 *
 * A hash that a client merely submitted (`submit_tx`) is only a hint for the
 * verifier. It reserves nothing, so it cannot be used to block another invoice.
 */

/** Solana signatures are case-sensitive Base58; EVM hashes and Bitcoin txids are hex. */
export function normalizeTxHashForNetwork(
  network: string,
  txHash: string
): string {
  const clean = (txHash || "").trim();
  return network === "solana" ? clean : clean.toLowerCase();
}

/** SQL expression matching the unique index definition in `db.ts`. */
const NORMALIZED_TX_HASH_SQL =
  "(CASE WHEN network = 'solana' THEN tx_hash ELSE LOWER(tx_hash) END)";

export async function isTxHashSettledOnAnotherInvoice(params: {
  network: string;
  txHash: string;
  invoiceId: string;
}): Promise<boolean> {
  const normalized = normalizeTxHashForNetwork(params.network, params.txHash);
  if (!normalized) return false;

  const row = await queryOne<{ id: string }>(
    `SELECT id FROM invoices
     WHERE network = $1
       AND status = 'paid'
       AND tx_hash IS NOT NULL
       AND ${NORMALIZED_TX_HASH_SQL} = $2
       AND id != $3
     LIMIT 1`,
    [params.network, normalized, params.invoiceId]
  );
  return Boolean(row);
}

function isUniqueViolation(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === "23505"
  );
}

async function reloadInvoice(invoice: InvoiceRow): Promise<InvoiceRow> {
  const reloaded = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoice.id]
  );
  return reloaded ?? invoice;
}

async function runPostSettlementEffects(invoice: InvoiceRow): Promise<void> {
  // Telegram: the merchant's own message, the operator's payment and
  // large-payment alerts, or the fee-balance notice. Sent after the response.
  deferTask("notify-payment-confirmed", () => notifyPaymentConfirmed(invoice.id));

  // A merchant paying their fee balance is not a customer order: no commission,
  // no order webhook.
  if (invoice.kind === "fee_settlement") return;

  await recordAffiliateCommissionForInvoice(invoice.id);
  // The merchant's endpoint may take up to 8 seconds: the webhook goes out
  // after the response, so a status poll or a payment check never waits for
  // it. Cron runs wait for it before they finish (see defer.ts), and a
  // delivery cut off before it was recorded is sent by the next sweep.
  deferTask("dispatch-invoice-webhook", () => dispatchInvoiceWebhook(invoice.id));
}

export type SettlementOutcome =
  /** This call moved the invoice to `paid`, recorded the commission and queued the webhook. */
  | "settled"
  /** The invoice was already `paid`; nothing changed. */
  | "already_paid"
  /** The transaction already settled a different invoice; nothing changed. */
  | "tx_already_used";

/**
 * Marks an invoice paid with a transaction the verifier has matched on-chain,
 * then fires the affiliate commission, merchant webhook and large-invoice alert
 * exactly once.
 */
export async function settleInvoiceAsPaid(params: {
  invoice: LockedInvoiceRow;
  txHash: string;
  payerWallet?: string | null;
  confirmations: number;
  metadataJson: string | null;
  /**
   * Pass `false` when the verifier matched a payment in which the merchant
   * received the whole amount and the protocol fee was not paid (a Solana Pay QR
   * or manual transfer cannot split). The invoice is then recorded as a direct
   * payment with no fee, so the ledger, the webhook and affiliate commissions
   * all reflect what actually happened on-chain.
   */
  feeCollected?: boolean;
}): Promise<{ outcome: SettlementOutcome; invoice: InvoiceRow }> {
  const { invoice } = params;
  const txHash = params.txHash.trim();
  const recordWithoutFee =
    params.feeCollected === false && invoice.settlement_mode === "router_split";
  const fullMerchantAmount =
    Number(invoice.base_amount)
      .toFixed(6)
      .replace(/0+$/, "")
      .replace(/\.$/, "") || "0";

  if (
    await isTxHashSettledOnAnotherInvoice({
      network: invoice.network,
      txHash,
      invoiceId: invoice.id,
    })
  ) {
    return { outcome: "tx_already_used", invoice };
  }

  // What to record as owed if this payment settles with no on-chain fee. The
  // ledger row is written by the same statement that marks the invoice paid, so
  // a payment can never be recorded without its fee, or the fee twice.
  const runtime = await getRuntimeConfig();
  const owedFeePercent = owedFeePercentIfUncollected({
    kind: invoice.kind ?? "payment",
    platformFeePercent: runtime.effectiveFeePercent,
    merchantIsTreasury: isSameWallet(
      invoice.network,
      invoice.merchant_wallet,
      runtime.treasuries[invoice.network as keyof typeof runtime.treasuries]
    ),
  });

  // The white-label surcharge (whitelabel.ts), from the store's volume before
  // this invoice. Read with SELECT * so it also works before the columns exist.
  let surchargePercent = 0;
  if ((invoice.kind ?? "payment") !== "fee_settlement") {
    const store = await queryOne<Record<string, unknown>>("SELECT * FROM merchants WHERE id = $1", [invoice.merchant_id]);
    if (Number(store?.is_whitelabel ?? 0) === 1) {
      surchargePercent = whiteLabelSurchargePercent({
        enabled: true,
        settledVolumeUsd: await getStoreSettledVolumeUsd(invoice.merchant_id),
        thresholdUsd: runtime.whitelabelFreeThresholdUsd,
        surchargeBps: runtime.whitelabelSurchargeBps,
      });
    }
  }

  let rowCount = 0;
  try {
    const res = await queryOne<{ updated: number }>(
      `WITH upd AS (
         UPDATE invoices
         SET status = 'paid',
             tx_hash = $1,
             payer_wallet = COALESCE($2, payer_wallet),
             confirmations = $3,
             metadata_json = $4,
             paid_at = $5,
             tx_verified_at = $5,
             settlement_mode = CASE WHEN $7::boolean THEN 'direct_p2p' ELSE settlement_mode END,
             fee_percent = CASE WHEN $7::boolean THEN 0 ELSE fee_percent END,
             fee_amount = CASE WHEN $7::boolean THEN '0.00' ELSE fee_amount END,
             merchant_amount = CASE WHEN $7::boolean THEN $8 ELSE merchant_amount END,
             treasury_wallet = CASE WHEN $7::boolean THEN '' ELSE treasury_wallet END
         WHERE id = $6 AND status != 'paid' AND network = $11
         RETURNING id, merchant_id, base_amount, network, settlement_mode, kind
       ),
       ledger AS (
         INSERT INTO fee_ledger
           (id, user_id, merchant_id, kind, amount_usd, invoice_id, network, note, created_at)
         SELECT $9, m.user_id, upd.merchant_id,
                CASE WHEN upd.kind = 'fee_settlement' THEN 'payment' ELSE 'accrual' END,
                CASE WHEN upd.kind = 'fee_settlement'
                     THEN -ROUND(upd.base_amount::numeric, 6)
                     ELSE ROUND(upd.base_amount::numeric * $10::numeric / 100, 6) END,
                upd.id, upd.network,
                CASE WHEN upd.kind = 'fee_settlement'
                     THEN 'Fee balance payment'
                     ELSE 'Platform fee not collected on-chain' END,
                $5
         FROM upd
         JOIN merchants m ON m.id = upd.merchant_id
         WHERE upd.kind = 'fee_settlement'
            OR (
              upd.settlement_mode = 'direct_p2p'
              AND ROUND(upd.base_amount::numeric * $10::numeric / 100, 6) > 0
            )
         ON CONFLICT DO NOTHING
         RETURNING 1
       ),
       surcharge AS (
         INSERT INTO fee_ledger
           (id, user_id, merchant_id, kind, amount_usd, invoice_id, network, note, created_at)
         SELECT $12, m.user_id, upd.merchant_id, 'surcharge',
                ROUND(upd.base_amount::numeric * $13::numeric / 100, 6),
                upd.id, upd.network, 'White-label surcharge', $5
         FROM upd
         JOIN merchants m ON m.id = upd.merchant_id
         WHERE $13::numeric > 0
           AND upd.kind <> 'fee_settlement'
           AND ROUND(upd.base_amount::numeric * $13::numeric / 100, 6) > 0
         ON CONFLICT DO NOTHING
         RETURNING 1
       )
       SELECT (SELECT COUNT(*) FROM upd)::int AS updated`,
      [
        txHash,
        params.payerWallet ?? null,
        params.confirmations,
        params.metadataJson,
        new Date().toISOString(),
        invoice.id,
        recordWithoutFee,
        fullMerchantAmount,
        `fl_${randomBytes(12).toString("hex")}`,
        owedFeePercent,
        invoice.network,
        `fl_${randomBytes(12).toString("hex")}`,
        surchargePercent,
      ]
    );
    rowCount = Number(res?.updated ?? 0);
  } catch (err) {
    // Lost a race against another invoice settling with the same transaction.
    if (isUniqueViolation(err)) {
      return { outcome: "tx_already_used", invoice };
    }
    throw err;
  }

  const reloaded = await reloadInvoice(invoice);
  if (rowCount === 0) {
    return { outcome: "already_paid", invoice: reloaded };
  }

  await runPostSettlementEffects(reloaded);
  return { outcome: "settled", invoice: reloaded };
}

/**
 * Drops a submitted hash that turned out to belong to another invoice's
 * settlement and returns the invoice to `pending`, so it can still be paid with
 * a different transaction or expire normally instead of staying `confirming`.
 */
export async function releaseRejectedTxHint(
  invoice: InvoiceRow
): Promise<InvoiceRow> {
  if (!invoice.tx_hash) return invoice;
  // An invoice already past its window stays expired; only the hint is dropped.
  await execute(
    `UPDATE invoices
     SET tx_hash = NULL,
         tx_verified_at = NULL,
         status = CASE WHEN status = 'confirming' THEN 'pending' ELSE status END
     WHERE id = $1 AND status IN ('confirming', 'pending', 'expired') AND tx_hash = $2`,
    [invoice.id, invoice.tx_hash]
  );
  return reloadInvoice(invoice);
}

/**
 * How long after its payment window closes an invoice can still be settled by a
 * payment that demonstrably belongs to it. The payment sweep runs every 15
 * minutes; the period is longer than a day so that even the daily maintenance
 * run alone (should the sweep schedule stop) checks every expired invoice.
 */
export const LATE_PAYMENT_GRACE_MS = 26 * 60 * 60 * 1000;

export type InvoiceVerificationWindow =
  /** Payment window open: every detection method applies. */
  | "open"
  /**
   * Window closed recently. Only evidence tied to this invoice is accepted: a
   * transaction hash submitted for it, or its Solana reference key. Amount-based
   * scans are off, because another invoice may now be using the same amount.
   */
  | "late"
  /** Paid, or expired beyond the grace period. */
  | "closed";

export function getInvoiceVerificationWindow(
  invoice: Pick<InvoiceRow, "status" | "expires_at" | "allow_open_amount"> & {
    network?: InvoiceRow["network"];
  },
  nowMs = Date.now()
): InvoiceVerificationWindow {
  if (Number(invoice.allow_open_amount) === 1) return "closed";
  // No network chosen yet: there is no payment to look for.
  if (invoice.network === null) return "closed";
  if (invoice.status === "pending" || invoice.status === "confirming") {
    return "open";
  }
  if (invoice.status === "expired") {
    const expiredAt = Date.parse(invoice.expires_at);
    if (
      Number.isFinite(expiredAt) &&
      nowMs - expiredAt <= LATE_PAYMENT_GRACE_MS
    ) {
      return "late";
    }
  }
  return "closed";
}

/**
 * Records a transaction the verifier has matched on-chain but that has not yet
 * reached the required confirmation depth.
 */
export async function markInvoiceConfirming(params: {
  invoice: LockedInvoiceRow;
  txHash: string;
  payerWallet?: string | null;
  confirmations: number;
  metadataJson: string | null;
}): Promise<{ outcome: "confirming" | "tx_already_used"; invoice: InvoiceRow }> {
  const { invoice } = params;
  const txHash = params.txHash.trim();

  if (
    await isTxHashSettledOnAnotherInvoice({
      network: invoice.network,
      txHash,
      invoiceId: invoice.id,
    })
  ) {
    return { outcome: "tx_already_used", invoice };
  }

  const verifiedAt = new Date().toISOString();
  const values = [
    txHash,
    params.payerWallet ?? null,
    params.confirmations,
    params.metadataJson,
    invoice.id,
    verifiedAt,
    invoice.network,
  ];
  let updated: { tx_verified_at: string | null } | null;
  try {
    updated = await queryOne<{ tx_verified_at: string | null }>(
      `UPDATE invoices
       SET status = 'confirming',
           tx_hash = $1,
           payer_wallet = COALESCE($2, payer_wallet),
           confirmations = $3,
           metadata_json = $4,
           tx_verified_at = COALESCE(tx_verified_at, $6)
       WHERE id = $5 AND status != 'paid' AND network = $7
       RETURNING tx_verified_at`,
      values
    );
  } catch (err) {
    // An expired invoice whose late payment was matched to it (a submitted
    // hash) cannot reopen while a newer open invoice asks for the same amount
    // on the same address (idx_invoices_open_amount_unique). Its progress is
    // recorded without reopening it; the late-payment window still settles it
    // once the confirmations are reached (expired -> paid leaves the index).
    if (!isUniqueViolation(err)) throw err;
    updated = await queryOne<{ tx_verified_at: string | null }>(
      `UPDATE invoices
       SET tx_hash = $1,
           payer_wallet = COALESCE($2, payer_wallet),
           confirmations = $3,
           metadata_json = $4,
           tx_verified_at = COALESCE(tx_verified_at, $6)
       WHERE id = $5 AND status != 'paid' AND network = $7
       RETURNING tx_verified_at`,
      values
    );
  }

  // The first time this payment is seen (the stored timestamp is the one just
  // written), the merchant hears about it once; later polls only add confirmations.
  if (isUtxoNetwork(invoice.network) && updated?.tx_verified_at === verifiedAt) {
    deferTask("notify-payment-detected", () => notifyPaymentDetected(invoice.id));
  }

  return { outcome: "confirming", invoice: await reloadInvoice(invoice) };
}
