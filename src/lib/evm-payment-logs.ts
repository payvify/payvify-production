import {
  decodeEventLog,
  encodeEventTopics,
  parseAbiItem,
  type Hex,
} from "viem";

/**
 * Pure matchers that decide whether a set of EVM logs proves an invoice was paid.
 *
 * Kept free of database and RPC imports so the rules can be unit-tested with
 * synthetic logs. Every field that identifies a payment is checked here:
 * emitting contract, event signature, recipient, token and amount. A log that
 * merely carries the invoice id, or merely names the merchant in an indexed
 * topic (an ERC-20 `Approval` does that), is not a payment.
 */

export const PAYMENT_ROUTED_EVENT = parseAbiItem(
  "event PaymentRouted(bytes32 indexed invoiceId, address indexed merchant, address indexed payer, address token, uint256 totalAmount, uint256 merchantAmount, uint256 feeAmount)"
);

export const ERC20_TRANSFER_EVENT = parseAbiItem(
  "event Transfer(address indexed from, address indexed to, uint256 value)"
);

const PAYMENT_ROUTED_TOPIC0 = encodeEventTopics({
  abi: [PAYMENT_ROUTED_EVENT],
  eventName: "PaymentRouted",
})[0].toLowerCase();

const ERC20_TRANSFER_TOPIC0 = encodeEventTopics({
  abi: [ERC20_TRANSFER_EVENT],
  eventName: "Transfer",
})[0].toLowerCase();

/** Minimal log shape shared by transaction receipts and `eth_getLogs` results. */
export interface RawEvmLog {
  address: string;
  topics: readonly string[];
  data: string;
}

export interface RouterPaymentMatch {
  payer: string;
  totalAmount: bigint;
  merchantAmount: bigint;
  feeAmount: bigint;
}

export interface DirectTransferMatch {
  from: string;
  value: bigint;
}

/**
 * Finds a `PaymentRouted` event emitted by the platform router that settles this
 * exact invoice: same invoice id, same merchant payout wallet, same token, and at
 * least the invoiced gross amount.
 *
 * `PayvifyRouter.processPayment` can be called by anyone with any merchant and any
 * amount, so the invoice id alone proves nothing about who was paid or how much.
 */
export function findRouterPaymentLog(
  logs: readonly RawEvmLog[],
  expected: {
    routerAddress: string;
    invoiceBytes32: string;
    merchantWallet: string;
    tokenAddress: string;
    minTotalUnits: bigint;
  }
): RouterPaymentMatch | null {
  const router = expected.routerAddress.toLowerCase();
  const invoiceId = expected.invoiceBytes32.toLowerCase();
  const merchant = expected.merchantWallet.toLowerCase();
  const token = expected.tokenAddress.toLowerCase();

  if (expected.minTotalUnits <= 0n) return null;

  for (const log of logs) {
    if (log.address.toLowerCase() !== router) continue;
    if (log.topics[0]?.toLowerCase() !== PAYMENT_ROUTED_TOPIC0) continue;

    let args: {
      invoiceId: Hex;
      merchant: string;
      payer: string;
      token: string;
      totalAmount: bigint;
      merchantAmount: bigint;
      feeAmount: bigint;
    };
    try {
      args = decodeEventLog({
        abi: [PAYMENT_ROUTED_EVENT],
        eventName: "PaymentRouted",
        data: log.data as Hex,
        topics: log.topics as [Hex, ...Hex[]],
        strict: true,
      }).args;
    } catch {
      continue;
    }

    if (args.invoiceId.toLowerCase() !== invoiceId) continue;
    if (args.merchant.toLowerCase() !== merchant) continue;
    if (args.token.toLowerCase() !== token) continue;
    if (args.totalAmount < expected.minTotalUnits) continue;

    return {
      payer: args.payer,
      totalAmount: args.totalAmount,
      merchantAmount: args.merchantAmount,
      feeAmount: args.feeAmount,
    };
  }

  return null;
}

/**
 * Finds an ERC-20 `Transfer` emitted by the invoiced token contract that moves
 * exactly the invoiced units to the merchant payout wallet.
 *
 * The event signature is checked explicitly: `Approval(owner, spender, value)` has
 * the same topic layout, so an `approve(merchant, amount)` call would otherwise
 * look like a payment without moving any funds.
 */
export function findDirectTransferLog(
  logs: readonly RawEvmLog[],
  expected: {
    tokenAddress: string;
    merchantWallet: string;
    exactUnits: bigint;
  }
): DirectTransferMatch | null {
  const token = expected.tokenAddress.toLowerCase();
  const merchant = expected.merchantWallet.toLowerCase();

  if (expected.exactUnits <= 0n) return null;

  for (const log of logs) {
    if (log.address.toLowerCase() !== token) continue;
    if (log.topics[0]?.toLowerCase() !== ERC20_TRANSFER_TOPIC0) continue;

    let args: { from: string; to: string; value: bigint };
    try {
      args = decodeEventLog({
        abi: [ERC20_TRANSFER_EVENT],
        eventName: "Transfer",
        data: log.data as Hex,
        topics: log.topics as [Hex, ...Hex[]],
        strict: true,
      }).args;
    } catch {
      continue;
    }

    if (args.to.toLowerCase() !== merchant) continue;
    if (args.value !== expected.exactUnits) continue;

    return { from: args.from, value: args.value };
  }

  return null;
}

/**
 * A payment cannot precede its invoice. When the creation block is known, a
 * transaction mined before it is rejected so a historical transfer of the same
 * amount cannot be presented as payment for a new invoice.
 */
export function isMinedAtOrAfterInvoiceCreation(
  txBlockNumber: bigint,
  createdBlock: string | null | undefined
): boolean {
  const raw = (createdBlock || "").trim();
  if (!/^\d+$/.test(raw)) return true;
  return txBlockNumber >= BigInt(raw);
}
