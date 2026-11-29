import { execute, queryOne, type InvoiceRow } from "./db";
import { getRuntimeConfig, sendAdminTelegramAlert } from "./runtime-config";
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
  await recordAffiliateCommissionForInvoice(invoice.id);
  await dispatchInvoiceWebhook(invoice.id);

  const runtime = await getRuntimeConfig();
  if (Number(invoice.base_amount) >= runtime.alerts.largeInvoiceThresholdUsd) {
    void sendAdminTelegramAlert("largeInvoicePaid", [
      `Large Invoice Settled: ${invoice.id}`,
      `Amount: $${Number(invoice.base_amount).toFixed(2)} (${invoice.pay_amount} ${invoice.currency})`,
      `Network: ${invoice.network}`,
    ]);
  }
}

export type SettlementOutcome =
  /** This call moved the invoice to `paid` and dispatched webhook / commission. */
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
  invoice: InvoiceRow;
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

  let rowCount = 0;
  try {
    const res = await execute(
      `UPDATE invoices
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
       WHERE id = $6 AND status != 'paid'`,
      [
        txHash,
        params.payerWallet ?? null,
        params.confirmations,
        params.metadataJson,
        new Date().toISOString(),
        invoice.id,
        recordWithoutFee,
        fullMerchantAmount,
      ]
    );
    rowCount = res.rowCount;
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
 * payment that demonstrably belongs to it. Longer than a day so that even a
 * once-daily maintenance run checks every expired invoice at least once.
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
  invoice: Pick<InvoiceRow, "status" | "expires_at" | "allow_open_amount">,
  nowMs = Date.now()
): InvoiceVerificationWindow {
  if (Number(invoice.allow_open_amount) === 1) return "closed";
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
  invoice: InvoiceRow;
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

  await execute(
    `UPDATE invoices
     SET status = 'confirming',
         tx_hash = $1,
         payer_wallet = COALESCE($2, payer_wallet),
         confirmations = $3,
         metadata_json = $4,
         tx_verified_at = COALESCE(tx_verified_at, $6)
     WHERE id = $5 AND status != 'paid'`,
    [
      txHash,
      params.payerWallet ?? null,
      params.confirmations,
      params.metadataJson,
      invoice.id,
      new Date().toISOString(),
    ]
  );

  return { outcome: "confirming", invoice: await reloadInvoice(invoice) };
}
