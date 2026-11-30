import { execute, query, type InvoiceRow } from "./db";
import { isRailLocked, type LockedInvoiceRow } from "./invoice-rail";
import { getRuntimeConfig } from "./runtime-config";
import { isEvmNetwork, isNativeEvmAsset, isUtxoNetwork, verifyInvoiceOnChain } from "./chains";
import { verifyTronPayment } from "./tron-verifier";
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
import { requiresProvenOwnPayment } from "./fee-ledger";

/**
 * Whether the platform fee travelled on-chain with a matched payment, as
 * `settleInvoiceAsPaid` expects it: `false` records the payment without an
 * on-chain fee (it then goes on the fee balance), `undefined` keeps the
 * invoice's settlement as it is.
 *
 * Bitcoin and Solana splits are checked by their verifiers. Litecoin,
 * Dogecoin and TRON have no split form, so a row stored as a split (which
 * current code never creates) is recorded without the fee rather than losing
 * it. EVM router payments are proven by the router's own event.
 */
export function resolveFeeCollected(params: {
  network: string;
  settlementMode: "router_split" | "direct_p2p";
  verifierFeeCollected?: boolean;
}): boolean | undefined {
  if (params.settlementMode !== "router_split") return undefined;
  if (
    params.network === "litecoin" ||
    params.network === "dogecoin" ||
    params.network === "tron"
  ) {
    return false;
  }
  return params.verifierFeeCollected;
}

const SEARCH_INTERVAL_MS = 15_000;
const lastSearchAt = new Map<string, number>();

/** True when this invoice's address search may run now (and records it). */
function claimSearchSlot(invoiceId: string): boolean {
  const now = Date.now();
  const last = lastSearchAt.get(invoiceId) ?? 0;
  if (now - last < SEARCH_INTERVAL_MS) return false;
  lastSearchAt.set(invoiceId, now);
  if (lastSearchAt.size > 5000) {
    for (const [id, at] of lastSearchAt) if (now - at > SEARCH_INTERVAL_MS) lastSearchAt.delete(id);
  }
  return true;
}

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

  // The free Dogecoin and TRON APIs allow about one request a second: their
  // address searches run at most every 15 seconds per invoice (a submitted
  // transaction id is still checked on every poll).
  if (
    (invoice.network === "dogecoin" || invoice.network === "tron") &&
    !invoice.tx_hash &&
    !claimSearchSlot(invoice.id)
  ) {
    return invoice;
  }

  const invoiceId = invoice.id;
  const invoiceNetwork = invoice.network;
  const isTxAvailable = async (txHash: string): Promise<boolean> =>
    !(await isTxHashSettledOnAnotherInvoice({
      network: invoiceNetwork,
      txHash,
      invoiceId,
    }));
  // A fee balance payment shares the platform's address with every other
  // merchant's: only a transaction bound to it, or for exactly its amount,
  // may settle it (see requiresProvenOwnPayment).
  const provenOnly = requiresProvenOwnPayment(invoice);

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
        requireExactUnlessBound: provenOnly,
      });

      if (!solRes.matched || solRes.amlBlocked) {
        // A transaction that failed on-chain, that belongs to another invoice,
        // or that pays another amount than this invoice's exact one will never
        // pay this one: free the invoice for another try.
        if (
          signature === hintedSignature &&
          (solRes.reason === "TX_FAILED_ONCHAIN" ||
            solRes.reason === "TX_BELONGS_TO_ANOTHER_INVOICE" ||
            solRes.reason === "AMOUNT_MISMATCH")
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

  if (invoice.network === "tron") {
    // Past the window the amount search is off, as on the other chains.
    if (late && !invoice.tx_hash) {
      return invoice;
    }
    const tronRes = await verifyTronPayment({
      currency: invoice.currency === "TRX" ? "TRX" : "USDT",
      txid: invoice.tx_hash,
      expectedUnits: invoice.pay_amount_units,
      merchantAddress: invoice.merchant_wallet,
      createdAtIso: invoice.created_at,
      invoiceId: invoice.id,
      isTxAvailable,
      exactAmount: provenOnly,
    });
    if (!tronRes.matched || tronRes.amlBlocked || !tronRes.txHash) {
      // A submitted id that is final but does not pay this invoice is released.
      if (
        invoice.tx_hash &&
        (tronRes.reason === "TX_ALREADY_USED" ||
          tronRes.reason === "NOT_A_PAYMENT_TO_MERCHANT" ||
          tronRes.reason === "TX_PREDATES_INVOICE" ||
          tronRes.reason === "MALFORMED_TXID" ||
          tronRes.reason === "AMOUNT_MISMATCH")
      ) {
        const released = await releaseRejectedTxHint(invoice);
        if (!isRailLocked(released)) return released;
        invoice = released;
      }
      return invoice;
    }
    const metaJson = tronRes.amlFlagged
      ? appendAmlFlagToInvoiceMetadata(
          invoice.metadata_json,
          tronRes.amlFlagged.riskCategory,
          tronRes.amlFlagged.address
        )
      : invoice.metadata_json;
    const settlement = await settleInvoiceAsPaid({
      invoice,
      txHash: tronRes.txHash,
      payerWallet: tronRes.payerWallet ?? null,
      confirmations: 1,
      metadataJson: metaJson,
      feeCollected: resolveFeeCollected({
        network: invoice.network,
        settlementMode: invoice.settlement_mode,
      }),
    });
    return settlement.invoice;
  }

  if (isUtxoNetwork(invoice.network)) {
    // Past the window there is no address scan: every invoice of a store pays
    // the same address, so only an explicitly submitted txid is considered.
    if (late && !invoice.tx_hash) {
      return invoice;
    }

    const runtime = await getRuntimeConfig();
    const btcRes = await verifyBitcoinPayment({
      chain: invoice.network,
      txid: invoice.tx_hash,
      expectedTotalSats: invoice.pay_amount_units,
      feePercent: Number(invoice.fee_percent),
      merchantBitcoinAddress: invoice.merchant_wallet,
      treasuryBitcoinAddress: invoice.treasury_wallet,
      // The fee mode this invoice was created with, never the live setting:
      // a split invoice needs the treasury output to count as fee-paid.
      settlementMode: invoice.settlement_mode,
      btcMinConfirmations: runtime.confirmationsRequired[invoice.network],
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
            feeCollected: resolveFeeCollected({
              network: invoice.network,
              settlementMode: invoice.settlement_mode,
              verifierFeeCollected: btcRes.feeCollected,
            }),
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
  /** False while invoices are taken in the older order (no `last_scanned_at` column). */
  fairOrder: boolean;
}

/*
 * The invoices the sweep looks at: open ones, and recently expired ones that
 * carry a submitted hash or can be found by their Solana reference. `$1` is
 * the start of the late-payment grace period. The two queries differ only in
 * their order; both are written out in full so the SQL check can read them.
 */
const SWEEP_CANDIDATES_FAIR_SQL = `SELECT * FROM invoices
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
     ORDER BY last_scanned_at ASC NULLS FIRST, created_at ASC
     LIMIT $2`;

const SWEEP_CANDIDATES_LEGACY_SQL = `SELECT * FROM invoices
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
     LIMIT $2`;

/** Postgres "undefined_column": `invoices.last_scanned_at` is not there yet. */
function isUndefinedColumnError(err: unknown): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { code?: unknown }).code === "42703"
  );
}

/** Set when `last_scanned_at` was found missing; tried again after a while. */
let scanStampMissingUntil = 0;
const scanStampAvailable = () => Date.now() >= scanStampMissingUntil;
const markScanStampMissing = () => {
  scanStampMissingUntil = Date.now() + 10 * 60_000;
};

/**
 * The invoices to check in this run. They are taken in turn: those never
 * checked first, then those checked longest ago, so a backlog larger than one
 * run cannot leave the same invoices unchecked run after run.
 */
async function selectSweepCandidates(
  graceStartIso: string,
  maxInvoices: number
): Promise<InvoiceRow[]> {
  if (scanStampAvailable()) {
    try {
      return await query<InvoiceRow>(SWEEP_CANDIDATES_FAIR_SQL, [graceStartIso, maxInvoices]);
    } catch (err) {
      if (!isUndefinedColumnError(err)) throw err;
      markScanStampMissing();
      console.error(
        "[Payvify Sweep] invoices.last_scanned_at is missing; using the previous order until it exists."
      );
    }
  }
  return await query<InvoiceRow>(SWEEP_CANDIDATES_LEGACY_SQL, [graceStartIso, maxInvoices]);
}

/**
 * Records that the sweep checked an invoice, before the check itself: an
 * invoice whose check fails or hangs still moves to the back of the queue.
 */
async function stampInvoiceScanned(invoiceId: string): Promise<void> {
  if (!scanStampAvailable()) return;
  try {
    await execute("UPDATE invoices SET last_scanned_at = $1 WHERE id = $2", [
      new Date().toISOString(),
      invoiceId,
    ]);
  } catch (err) {
    if (isUndefinedColumnError(err)) {
      markScanStampMissing();
      return;
    }
    throw err;
  }
}

/**
 * Re-checks invoices that may have been paid while nobody was watching: open
 * invoices, and recently expired ones that carry a submitted transaction hash
 * or can be looked up by their Solana reference key.
 *
 * Run by the payment sweep schedule (every 15 minutes) and by the daily
 * maintenance. How quickly an unattended payment is noticed is therefore that
 * interval; the work per run is bounded by `maxInvoices` and `deadlineMs`.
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

  const rows = await selectSweepCandidates(graceStartIso, maxInvoices);

  const result: InvoiceSweepResult = {
    checked: 0,
    settled: 0,
    confirming: 0,
    errors: 0,
    stoppedEarly: false,
    fairOrder: scanStampAvailable(),
  };

  for (const row of rows) {
    if (Date.now() > deadlineMs) {
      result.stoppedEarly = true;
      break;
    }
    result.checked++;
    try {
      await stampInvoiceScanned(row.id);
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
