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
}): Promise<{ outcome: SettlementOutcome; invoice: InvoiceRow }> {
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

  let rowCount = 0;
  try {
    const res = await execute(
      `UPDATE invoices
       SET status = 'paid',
           tx_hash = $1,
           payer_wallet = COALESCE($2, payer_wallet),
           confirmations = $3,
           metadata_json = $4,
           paid_at = $5
       WHERE id = $6 AND status != 'paid'`,
      [
        txHash,
        params.payerWallet ?? null,
        params.confirmations,
        params.metadataJson,
        new Date().toISOString(),
        invoice.id,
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
  await execute(
    `UPDATE invoices
     SET tx_hash = NULL, status = 'pending'
     WHERE id = $1 AND status = 'confirming' AND tx_hash = $2`,
    [invoice.id, invoice.tx_hash]
  );
  return reloadInvoice(invoice);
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
         metadata_json = $4
     WHERE id = $5 AND status != 'paid'`,
    [
      txHash,
      params.payerWallet ?? null,
      params.confirmations,
      params.metadataJson,
      invoice.id,
    ]
  );

  return { outcome: "confirming", invoice: await reloadInvoice(invoice) };
}
