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
 * Whether a new invoice would settle with no on-chain fee, which is what the
 * balance limit pauses. Bitcoin always qualifies: an ordinary wallet cannot
 * split a payment between two recipients.
 */
export function isFeeUncollectableRail(params: {
  network: string;
  family: "evm" | "solana" | "bitcoin" | "tron";
  resolvedMode: "router_split" | "direct_p2p";
}): boolean {
  // No ordinary wallet splits a UTXO payment or a TRON transfer between two
  // recipients: the fee always goes on the balance.
  if (params.family === "bitcoin" || params.family === "tron") return true;
  if (params.family === "evm") return params.resolvedMode === "direct_p2p";
  return false;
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
