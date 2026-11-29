import { query, type InvoiceRow } from "./db";
import { isRailLocked, type LockedInvoiceRow } from "./invoice-rail";
import { getRuntimeConfig } from "./runtime-config";
import { isEvmNetwork, isNativeEvmAsset, verifyInvoiceOnChain } from "./chains";
import {
  findSolanaSignaturesForInvoice,
  verifySolanaPayment,
} from "./solana-verifier";
import { verifyBitcoinPayment } from "./bitcoin-verifier";
import {
  appendAmlFlagToInvoiceMetadata,
  checkAddressAmlRisk,
} from "./aml-screening";
import {
  LATE_PAYMENT_GRACE_MS,
  getInvoiceVerificationWindow,
  isTxHashSettledOnAnotherInvoice,
  markInvoiceConfirming,
  releaseRejectedTxHint,
  settleInvoiceAsPaid,
} from "./invoice-settlement";

/**
 * Looks for this invoice's payment on-chain and, when found, records it.
 *
 * One function for every caller that needs "check this invoice now": the
 * checkout page's polling, the merchant-facing status API and the maintenance
 * sweep. Detection therefore no longer depends on a payer keeping a tab open.
 *
 * While the payment window is open every detection method applies. For a
 * recently expired invoice (see `getInvoiceVerificationWindow`) only evidence
 * tied to this invoice is used: a transaction hash submitted for it, or its
 * Solana reference key.
 */
export async function verifyAndSettleInvoice(
  invoiceInput: InvoiceRow
): Promise<InvoiceRow> {
  // The customer has not chosen a network yet: there is nothing to look for.
  if (!isRailLocked(invoiceInput)) {
    return invoiceInput;
  }
  let invoice: LockedInvoiceRow = invoiceInput;
  const window = getInvoiceVerificationWindow(invoice);
  if (window === "closed") {
    return invoice;
  }
  const late = window === "late";

  const invoiceId = invoice.id;
  const invoiceNetwork = invoice.network;
  const isTxAvailable = async (txHash: string): Promise<boolean> =>
    !(await isTxHashSettledOnAnotherInvoice({
      network: invoiceNetwork,
      txHash,
      invoiceId,
    }));

  if (invoice.network === "solana") {
    if (
      invoice.currency !== "SOL" &&
      invoice.currency !== "USDC" &&
      invoice.currency !== "USDT" &&
      invoice.currency !== "EURC"
    ) {
      return invoice;
    }
    const currency = invoice.currency;
    const hintedSignature = invoice.tx_hash;

    // Candidates: the signature the payer submitted (browser wallet or manual
    // paste), then any transaction carrying this invoice's Solana Pay reference
    // key. The second is how a QR payment from a phone is found.
    const candidates: string[] = hintedSignature ? [hintedSignature] : [];
    for (const sig of await findSolanaSignaturesForInvoice(invoice.id, 5)) {
      if (!candidates.includes(sig)) candidates.push(sig);
    }

    for (const signature of candidates) {
      if (!(await isTxAvailable(signature))) {
        if (signature === hintedSignature) {
          const released = await releaseRejectedTxHint(invoice);
          if (!isRailLocked(released)) return released;
          invoice = released;
        }
        continue;
      }

      const solRes = await verifySolanaPayment({
        signature,
        currency,
        expectedTotalUnits: invoice.pay_amount_units,
        feePercent: Number(invoice.fee_percent),
        merchantSolanaAddress: invoice.merchant_wallet,
        treasurySolanaAddress: invoice.treasury_wallet,
        invoiceId: invoice.id,
        createdAtIso: invoice.created_at,
      });

      if (!solRes.matched || solRes.amlBlocked) {
        // A transaction that failed on-chain, or that belongs to another
        // invoice, will never pay this one: free the invoice for another try.
        if (
          signature === hintedSignature &&
          (solRes.reason === "TX_FAILED_ONCHAIN" ||
            solRes.reason === "TX_BELONGS_TO_ANOTHER_INVOICE")
        ) {
          const released = await releaseRejectedTxHint(invoice);
          if (!isRailLocked(released)) return released;
          invoice = released;
        }
        continue;
      }

      const metaJson = solRes.amlFlagged
        ? appendAmlFlagToInvoiceMetadata(
            invoice.metadata_json,
            solRes.amlFlagged.riskCategory,
            solRes.amlFlagged.address
          )
        : invoice.metadata_json;

      const settlement = await settleInvoiceAsPaid({
        invoice,
        txHash: solRes.txHash ?? signature,
        payerWallet: solRes.payerWallet ?? null,
        confirmations: solRes.confirmations ?? 1,
        metadataJson: metaJson,
        feeCollected: solRes.feeCollected,
      });
      if (settlement.outcome !== "tx_already_used") {
        return settlement.invoice;
      }
    }
    return invoice;
  }

  if (invoice.network === "bitcoin") {
    // Past the window there is no address scan: every invoice of a store pays
    // the same address, so only an explicitly submitted txid is considered.
    if (late && !invoice.tx_hash) {
      return invoice;
    }

    const runtime = await getRuntimeConfig();
    const btcRes = await verifyBitcoinPayment({
      txid: invoice.tx_hash,
      expectedTotalSats: invoice.pay_amount_units,
      feePercent: Number(invoice.fee_percent),
      merchantBitcoinAddress: invoice.merchant_wallet,
      treasuryBitcoinAddress: invoice.treasury_wallet,
      btcFeeMode: runtime.btcFeeMode,
      btcMinConfirmations: runtime.confirmationsRequired.bitcoin,
      createdAtIso: invoice.created_at,
      invoiceId: invoice.id,
      isTxAvailable,
    });

    if (!btcRes.matched || btcRes.amlBlocked || !btcRes.txHash) {
      if (invoice.tx_hash && btcRes.reason === "TX_ALREADY_USED") {
        const released = await releaseRejectedTxHint(invoice);
        if (!isRailLocked(released)) return released;
        invoice = released;
      }
      return invoice;
    }

    const metaJson = btcRes.amlFlagged
      ? appendAmlFlagToInvoiceMetadata(
          invoice.metadata_json,
          btcRes.amlFlagged.riskCategory,
          btcRes.amlFlagged.address
        )
      : invoice.metadata_json;

    const settlement =
      btcRes.status === "paid"
        ? await settleInvoiceAsPaid({
            invoice,
            txHash: btcRes.txHash,
            payerWallet: btcRes.payerWallet ?? null,
            confirmations: btcRes.confirmations ?? 1,
            metadataJson: metaJson,
          })
        : await markInvoiceConfirming({
            invoice,
            txHash: btcRes.txHash,
            payerWallet: btcRes.payerWallet ?? null,
            confirmations: btcRes.confirmations ?? 0,
            metadataJson: metaJson,
          });
    return settlement.invoice;
  }

  if (isEvmNetwork(invoice.network)) {
    // Past the window the amount-based log scan is off: another invoice may be
    // using this amount now. A submitted hash is still checked.
    if (late && !invoice.tx_hash) {
      return invoice;
    }
    // A native coin payment is found by its transaction hash only.
    if (!invoice.tx_hash && isNativeEvmAsset(invoice.token_address)) {
      return invoice;
    }

    const verification = await verifyInvoiceOnChain({
      network: invoice.network,
      settlementMode: invoice.settlement_mode,
      tokenAddress: invoice.token_address,
      merchantWallet: invoice.merchant_wallet,
      routerAddress: invoice.router_address,
      invoiceBytes32: invoice.invoice_bytes32,
      expectedUnits: invoice.pay_amount_units,
      submittedTxHash: invoice.tx_hash,
      createdBlock: invoice.created_block,
      isTxHashAvailable: isTxAvailable,
      scanLogs: !late,
    });

    if (!verification.matched || !verification.txHash) {
      // The submitted transaction was mined and reverted, or mined without
      // paying this invoice: it will never pay it. Dropping it puts the invoice
      // back to pending, so the right transaction can be submitted, and a
      // customer-chosen network can be changed again.
      if (
        (verification.submittedTxFailed || verification.submittedTxMismatch) &&
        invoice.tx_hash
      ) {
        const released = await releaseRejectedTxHint(invoice);
        if (!isRailLocked(released)) return released;
        invoice = released;
      }
      return invoice;
    }

    let metadataJson = invoice.metadata_json;
    if (verification.payerWallet) {
      const aml = await checkAddressAmlRisk(verification.payerWallet, {
        chainScope: invoice.network,
        logContext: "invoice_verify_payer",
        invoiceId: invoice.id,
      });
      if (aml.blocked) {
        return invoice;
      }
      if (aml.flagged && aml.match) {
        metadataJson = appendAmlFlagToInvoiceMetadata(
          invoice.metadata_json,
          aml.match.risk_category,
          verification.payerWallet
        );
      }
    }

    const settlement =
      verification.status === "paid"
        ? await settleInvoiceAsPaid({
            invoice,
            txHash: verification.txHash,
            payerWallet: verification.payerWallet ?? null,
            confirmations: verification.confirmations ?? 1,
            metadataJson,
          })
        : await markInvoiceConfirming({
            invoice,
            txHash: verification.txHash,
            payerWallet: verification.payerWallet ?? null,
            confirmations: verification.confirmations ?? 1,
            metadataJson,
          });
    return settlement.invoice;
  }

  return invoice;
}

export interface InvoiceSweepResult {
  checked: number;
  settled: number;
  confirming: number;
  errors: number;
  stoppedEarly: boolean;
}

/**
 * Re-checks invoices that may have been paid while nobody was watching: open
 * invoices, and recently expired ones that carry a submitted transaction hash
 * or can be looked up by their Solana reference key.
 *
 * Run from the maintenance cron. How quickly an unattended payment is noticed
 * is therefore the cron interval; the work per run is bounded by `maxInvoices`
 * and `deadlineMs`.
 */
export async function sweepInvoicesAwaitingPayment(options?: {
  maxInvoices?: number;
  deadlineMs?: number;
}): Promise<InvoiceSweepResult> {
  const maxInvoices = Math.max(1, Math.min(200, options?.maxInvoices ?? 40));
  const deadlineMs = options?.deadlineMs ?? Date.now() + 25_000;
  const graceStartIso = new Date(
    Date.now() - LATE_PAYMENT_GRACE_MS
  ).toISOString();

  const rows = await query<InvoiceRow>(
    `SELECT * FROM invoices
     WHERE allow_open_amount = 0
       AND network IS NOT NULL
       AND NOT (tx_hash IS NULL AND token_address IN ('native_eth', 'native_pol', 'native_bnb'))
       AND (
         status IN ('pending', 'confirming')
         OR (
           status = 'expired'
           AND expires_at > $1
           AND (tx_hash IS NOT NULL OR network = 'solana')
         )
       )
     ORDER BY
       CASE
         WHEN status = 'confirming' THEN 0
         WHEN tx_hash IS NOT NULL THEN 1
         ELSE 2
       END,
       created_at DESC
     LIMIT $2`,
    [graceStartIso, maxInvoices]
  );

  const result: InvoiceSweepResult = {
    checked: 0,
    settled: 0,
    confirming: 0,
    errors: 0,
    stoppedEarly: false,
  };

  for (const row of rows) {
    if (Date.now() > deadlineMs) {
      result.stoppedEarly = true;
      break;
    }
    result.checked++;
    try {
      const updated = await verifyAndSettleInvoice(row);
      if (updated.status === "paid" && row.status !== "paid") {
        result.settled++;
      } else if (
        updated.status === "confirming" &&
        updated.tx_verified_at &&
        !row.tx_verified_at
      ) {
        result.confirming++;
      }
    } catch (err) {
      result.errors++;
      console.error(
        `[Payvify Sweep] Verification failed for ${row.id}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  return result;
}
