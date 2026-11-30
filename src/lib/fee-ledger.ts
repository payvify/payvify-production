/**
 * Platform fees that could not be taken on-chain.
 *
 * On EVM the router contract takes the fee inside the payer's transaction, and
 * on Solana the payment carries a second transfer to the treasury. Where neither
 * can be enforced — a Bitcoin payment, a Solana payment sent by hand to the
 * merchant, an EVM transfer on a network with no router — the merchant receives
 * the whole amount and the fee is recorded here as owed. Once the amount owed
 * reaches the limit, the merchant can no longer open invoices on those rails
 * until it is paid; rails that take the fee on-chain keep working.
 *
 * The ledger is signed: a positive row is a fee owed, a negative row a payment
 * or credit. The balance is the sum, per account (all of a user's stores
 * together, so opening a second store does not reset it).
 */

/** Amount owed at which fee-less rails are paused. */
export const FEE_BALANCE_LIMIT_USD = 5;

/** Smallest balance that can be paid off (an invoice below this is not practical). */
export const FEE_BALANCE_MIN_PAYMENT_USD = 1;

export const FEE_SETTLEMENT_ORDER_PREFIX = "FEE-";

export type InvoiceKind = "payment" | "fee_settlement";

/**
 * What a ledger row records: `accrual` a fee owed on a payment that could not
 * carry it on-chain, `surcharge` the white-label surcharge on a payment,
 * `payment` a fee balance payment (negative), `adjustment` a correction by the
 * operator (either sign).
 */
export type FeeLedgerKind = "accrual" | "payment" | "adjustment" | "surcharge";

/** How each kind of ledger row is named to the merchant. */
export const FEE_LEDGER_KIND_LABELS: Record<FeeLedgerKind, string> = {
  accrual: "Fee owed on a payment",
  surcharge: "White-label surcharge",
  payment: "Fee balance payment",
  adjustment: "Adjustment by Payvify",
};

/** Rows that belong to one customer payment, which the merchant can open. */
export function feeLedgerKindRefersToPayment(kind: string): boolean {
  return kind === "accrual" || kind === "surcharge";
}

export interface FeeBalanceState {
  /** Amount owed in USD, never negative. */
  balanceUsd: number;
  limitUsd: number;
  /** True when invoices on rails without an on-chain fee are refused. */
  blocked: boolean;
  /** True when the balance is large enough to pay off. */
  payable: boolean;
}

export function roundUsd(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function describeFeeBalance(rawBalanceUsd: number): FeeBalanceState {
  const balanceUsd = Math.max(0, roundUsd(rawBalanceUsd));
  return {
    balanceUsd,
    limitUsd: FEE_BALANCE_LIMIT_USD,
    blocked: balanceUsd >= FEE_BALANCE_LIMIT_USD,
    payable: balanceUsd >= FEE_BALANCE_MIN_PAYMENT_USD,
  };
}

/**
 * The fee rate to record as owed if an invoice settles without the fee having
 * been paid on-chain, or 0 when nothing is owed: the platform charges no fee at
 * the moment, the merchant is the platform itself (paid straight into the
 * treasury), or the invoice is a payment of the fee balance.
 */
export function owedFeePercentIfUncollected(params: {
  kind: InvoiceKind;
  platformFeePercent: number;
  merchantIsTreasury: boolean;
}): number {
  if (params.kind === "fee_settlement") return 0;
  if (params.merchantIsTreasury) return 0;
  const fee = Number(params.platformFeePercent);
  if (!Number.isFinite(fee) || fee <= 0) return 0;
  return fee;
}

/**
 * Whether only a payment that is provably this invoice's may settle it.
 *
 * A fee balance payment (`fee_settlement`) goes into the platform's own
 * address, and so does every other merchant's fee payment on that network.
 * Accepting "at least the amount", as a store's own invoices do, would let one
 * merchant settle their invoice with a transaction another merchant sent for
 * theirs. Such an invoice is therefore settled only by a transaction bound to
 * it (its Solana reference key or memo) or one for exactly its amount, which
 * is unique among the open invoices on that address (unique-amounts.ts).
 */
export function requiresProvenOwnPayment(invoice: { kind?: string | null }): boolean {
  return invoice.kind === "fee_settlement";
}

/** Whether two wallet addresses on a network are the same wallet. */
export function isSameWallet(
  network: string,
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const left = (a || "").trim();
  const right = (b || "").trim();
  if (!left || !right) return false;
  if (network === "solana") return left === right;
  if (network === "bitcoin" || network === "litecoin" || network === "dogecoin" || network === "tron") {
    // bech32 is case-insensitive; base58 addresses (legacy, Dogecoin, TRON) are not.
    const isBech32 = (v: string) => /^(bc1|ltc1)/i.test(v);
    return isBech32(left) && isBech32(right)
      ? left.toLowerCase() === right.toLowerCase()
      : left === right;
  }
  return left.toLowerCase() === right.toLowerCase();
}

/**
 * Whether a new invoice can settle with no on-chain fee, which is what the
 * balance limit pauses. `resolvedMode` is the settlement the invoice gets:
 * `router_split` means the fee travels on-chain to the treasury.
 *
 * - TRON, Litecoin and Dogecoin are always paid straight to the merchant.
 * - Bitcoin, in both modes. The split-output mode asks for a second output to
 *   the treasury, but nothing enforces it: the checkout's QR code and an
 *   exchange withdrawal pay the whole amount to the merchant, and that
 *   payment is accepted with the fee added to the balance (see
 *   matchUtxoPayment in bitcoin-verifier.ts). A small invoice also loses the
 *   split to the dust limit when it is priced.
 * - EVM carries it through the router; a direct transfer (no router, a token
 *   the router does not take, or a native coin) does not.
 * - Solana carries it as a second transfer when a treasury is configured; with
 *   no valid treasury the whole payment goes to the merchant.
 */
export function isFeeUncollectableRail(params: {
  network: string;
  family: "evm" | "solana" | "bitcoin" | "tron";
  resolvedMode: "router_split" | "direct_p2p";
}): boolean {
  if (params.family === "tron" || params.family === "bitcoin") return true;
  return params.resolvedMode !== "router_split";
}

/**
 * The payment methods the balance limit pauses, and those it never touches,
 * as the merchant is told them. Solana belongs to the second group only while
 * it carries the fee on-chain (a Solana treasury is set); see
 * `isFeeUncollectableRail`. Bitcoin is always paused, whatever `bitcoin`
 * says: a QR code or exchange payment carries no fee output. The flag is
 * still accepted so that older callers keep working.
 */
export function feeBalanceRailGroups(feeOnChain: {
  bitcoin?: boolean;
  solana: boolean;
}): { paused: string[]; unaffected: string[] } {
  const paused: string[] = ["Bitcoin"];
  const unaffected: string[] = ["USDC and USDT through the Payvify router"];
  paused.push("Litecoin", "Dogecoin", "TRON (USDT and TRX)", "ETH, POL and BNB");
  if (feeOnChain.solana) unaffected.push("Solana");
  else paused.push("Solana");
  paused.push("Any coin sent by direct transfer");
  return { paused, unaffected };
}

/** What a merchant or a payer is told when a rail is paused for an unpaid balance. */
export function feeBalanceDueMessage(params: {
  network: string;
  balanceUsd: number;
}): string {
  const RAIL_NAMES: Record<string, string> = {
    bitcoin: "Bitcoin payments",
    litecoin: "Litecoin payments",
    dogecoin: "Dogecoin payments",
    tron: "TRON payments",
    solana: "Solana payments",
  };
  const rail = RAIL_NAMES[params.network] ?? "Direct transfers";
  return `${rail} are paused for this store: its Payvify fee balance has reached $${params.balanceUsd.toFixed(
    2
  )} (limit $${FEE_BALANCE_LIMIT_USD.toFixed(
    2
  )}). The store owner can pay the balance from the dashboard to turn them back on.`;
}

export class FeeBalanceDueError extends Error {
  public readonly code = "FEE_BALANCE_DUE";
  constructor(message: string) {
    super(message);
    this.name = "FeeBalanceDueError";
  }
}
