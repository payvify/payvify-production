import crypto from "node:crypto";

/**
 * Ties a Solana payment to one invoice.
 *
 * A Solana transfer carries no invoice identifier by itself, and every invoice
 * of a store pays the same wallet. Two standard Solana Pay fields close that gap:
 *
 * - `reference`: a public key unique to the invoice, added as a read-only
 *   account to the transfer. The server can then find the payment with
 *   `getSignaturesForAddress(reference)` without the payer reporting anything.
 * - `memo`: `payvify:<invoice id>`, recorded by the SPL Memo program.
 *
 * Both are derived from the invoice id, so nothing extra is stored.
 *
 * Server-side only (uses node:crypto). The checkout receives the two values in
 * the serialized invoice.
 */

const BASE58_ALPHABET =
  "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export function base58Encode(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";

  let leadingZeros = 0;
  while (leadingZeros < bytes.length && bytes[leadingZeros] === 0) {
    leadingZeros++;
  }

  let value = 0n;
  for (const byte of bytes) {
    value = (value << 8n) | BigInt(byte);
  }

  let encoded = "";
  while (value > 0n) {
    encoded = BASE58_ALPHABET[Number(value % 58n)] + encoded;
    value /= 58n;
  }

  return "1".repeat(leadingZeros) + encoded;
}

export const SOLANA_MEMO_PREFIX = "payvify:";

export function buildSolanaPaymentMemo(invoiceId: string): string {
  return `${SOLANA_MEMO_PREFIX}${invoiceId}`;
}

/**
 * Deterministic 32-byte reference key for an invoice, Base58-encoded. It never
 * signs and holds nothing; it only has to be unique and reproducible.
 */
export function deriveSolanaReference(invoiceId: string): string {
  const digest = crypto
    .createHash("sha256")
    .update(`payvify:solana-reference:v1:${invoiceId}`, "utf8")
    .digest();
  return base58Encode(digest);
}

export type SolanaBindingVerdict =
  /** Carries this invoice's reference key or memo. */
  | "bound"
  /** Carries a Payvify memo for a different invoice: never acceptable here. */
  | "other_invoice"
  /** A plain transfer with no Payvify marker (manual or exchange withdrawal). */
  | "unbound";

/**
 * Decides whose payment a transaction is. A transaction built by the checkout
 * (browser wallet or Solana Pay QR) carries the invoice's markers, so it can
 * only ever settle that invoice, whoever submits its signature.
 */
export function evaluateSolanaInvoiceBinding(params: {
  accountKeys: readonly string[];
  memos: readonly string[];
  invoiceId: string;
}): SolanaBindingVerdict {
  const reference = deriveSolanaReference(params.invoiceId);
  const expectedMemo = buildSolanaPaymentMemo(params.invoiceId);
  const payvifyMemos = params.memos
    .map((memo) => (memo || "").trim())
    .filter((memo) => memo.startsWith(SOLANA_MEMO_PREFIX));

  if (
    params.accountKeys.includes(reference) ||
    payvifyMemos.includes(expectedMemo)
  ) {
    return "bound";
  }
  if (payvifyMemos.length > 0) {
    return "other_invoice";
  }
  return "unbound";
}

/**
 * Decides whether the balance changes of a transaction pay an invoice.
 *
 * When a treasury split is configured the checkout's browser-wallet path sends
 * two transfers (merchant share and protocol fee). A Solana Pay QR or a manual
 * transfer can only send one, so the whole amount arriving at the merchant is
 * also accepted; the invoice is then recorded with no protocol fee collected.
 * Rejecting it would leave a payer who paid in full with an unpaid invoice.
 *
 * With `exact`, every amount must be met exactly instead of at least: the
 * rule for a transfer that is not bound to its invoice, paid into an address
 * other merchants' payments also reach (see requiresProvenOwnPayment in
 * fee-ledger.ts). Its exact amount, unique among the open invoices on that
 * address, is then what ties it to the invoice.
 */
export function classifySolanaReceipts(params: {
  merchantDelta: bigint;
  treasuryDelta: bigint;
  totalUnits: bigint;
  merchantUnits: bigint;
  feeUnits: bigint;
  splitConfigured: boolean;
  exact?: boolean;
}): { matched: boolean; feeCollected: boolean } {
  if (params.totalUnits <= 0n) {
    return { matched: false, feeCollected: false };
  }
  const meets = (received: bigint, expected: bigint): boolean =>
    params.exact ? received === expected : received >= expected;

  if (params.splitConfigured && params.feeUnits > 0n) {
    if (
      meets(params.merchantDelta, params.merchantUnits) &&
      meets(params.treasuryDelta, params.feeUnits)
    ) {
      return { matched: true, feeCollected: true };
    }
  }

  return {
    matched: meets(params.merchantDelta, params.totalUnits),
    feeCollected: false,
  };
}
