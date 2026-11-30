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
 *
 * The limit is set by the operator: a platform-wide default (system setting
 * `fee_balance_limit_usd`, FEE_BALANCE_LIMIT_USD while none is saved) and,
 * for a single account, its own limit (users.fee_balance_limit_usd), which
 * overrides the default. resolveFeeBalanceLimit decides which applies.
 */

/**
 * The default amount owed at which fee-less rails are paused, used while the
 * operator has saved no platform-wide limit. Public pages quote the platform
 * limit in force through the {{fee_limit}} token (settings-text.ts), which is
 * this value only until one is saved.
 */
export const FEE_BALANCE_LIMIT_USD = 5;

/** The smallest limit the operator can set, platform-wide or for one account. */
export const FEE_BALANCE_LIMIT_MIN_USD = 1;

/** The largest limit the operator can set, platform-wide or for one account. */
export const FEE_BALANCE_LIMIT_MAX_USD = 100000;

/** system_settings key of the platform-wide limit, a decimal string in USD. */
export const FEE_BALANCE_LIMIT_SETTING_KEY = "fee_balance_limit_usd";

/**
 * Smallest balance that can be paid off (an invoice below this is not
 * practical). Never above a limit: no limit can be set below
 * FEE_BALANCE_LIMIT_MIN_USD, which is the same amount.
 */
export const FEE_BALANCE_MIN_PAYMENT_USD = 1;

/**
 * Where an account's limit comes from: `default` the platform-wide limit,
 * `custom` a limit the operator set for that account.
 */
export type FeeBalanceLimitSource = "default" | "custom";

export interface FeeBalanceLimit {
  limitUsd: number;
  source: FeeBalanceLimitSource;
}

/** A decimal amount as text: "5", "25.50", ".5", "1e3"; not hex, not "Infinity". */
const DECIMAL_TEXT = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;

/**
 * A limit as the gate uses it: rounded to the cent and kept within
 * FEE_BALANCE_LIMIT_MIN_USD..FEE_BALANCE_LIMIT_MAX_USD. Takes a number or
 * decimal text (a system setting, a NUMERIC column). Null when the value is
 * not a finite number (missing, empty, text, NaN), so the caller can fall
 * back to the next source.
 */
export function clampFeeBalanceLimit(value: unknown): number | null {
  let amount: number;
  if (typeof value === "number") {
    amount = value;
  } else if (typeof value === "string") {
    const clean = value.trim();
    if (!DECIMAL_TEXT.test(clean)) return null;
    amount = Number(clean);
  } else {
    return null;
  }
  if (!Number.isFinite(amount)) return null;
  return Math.min(
    FEE_BALANCE_LIMIT_MAX_USD,
    Math.max(FEE_BALANCE_LIMIT_MIN_USD, roundUsd(amount))
  );
}

/**
 * The limit that applies to an account: its own (`override`, from
 * users.fee_balance_limit_usd) when one is set and valid, otherwise the
 * platform-wide limit (`globalLimitUsd`, ResolvedRuntimeConfig.feeBalanceLimitUsd).
 * An unusable platform value falls back to FEE_BALANCE_LIMIT_USD.
 */
export function resolveFeeBalanceLimit(
  override: number | string | null | undefined,
  globalLimitUsd: number
): FeeBalanceLimit {
  const custom =
    override === null || override === undefined ? null : clampFeeBalanceLimit(override);
  if (custom !== null) return { limitUsd: custom, source: "custom" };
  return {
    limitUsd: clampFeeBalanceLimit(globalLimitUsd) ?? FEE_BALANCE_LIMIT_USD,
    source: "default",
  };
}

/** "$5.00", "$1,250.00". */
export function formatFeeBalanceUsd(value: number): string {
  const amount = Number.isFinite(value) ? value : 0;
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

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
  /** The limit the balance was compared with. */
  limitUsd: number;
  /** True when invoices on rails without an on-chain fee are refused. */
  blocked: boolean;
  /** True when the balance is large enough to pay off. */
  payable: boolean;
}

/** An account's balance against its own limit (getFeeBalanceForUser). */
export interface AccountFeeBalanceState extends FeeBalanceState {
  /** Whether `limitUsd` is the platform-wide limit or one set for this account. */
  limitSource: FeeBalanceLimitSource;
}

/**
 * An amount in US dollars rounded to the cent exactly as PostgreSQL's
 * ROUND(numeric, 2) rounds the ledger sum in the admin counts
 * (FEE_BALANCES_SQL in admin-merchant-detail.ts): on the decimal value, with
 * half a cent rounded away from zero. The amount is first taken to whole
 * micro-dollars, the ledger's own precision (NUMERIC(18,6)), which is exact
 * for any balance below a billion dollars. Rounding the binary value instead
 * (Math.round(x * 100)) turns a ledger sum of 9.995 into $9.99, because
 * 9.995 * 100 is 999.4999999999999 in floating point, while the SQL makes it
 * $10.00: the gate and the admin would then disagree at a $10 limit.
 */
export function roundUsd(value: number): number {
  const micros = Math.round((Number(value) || 0) * 1_000_000);
  const cents = Math.floor((Math.abs(micros) + 5_000) / 10_000);
  if (cents === 0) return 0;
  return (micros < 0 ? -cents : cents) / 100;
}

/**
 * The balance as the gate sees it: rounded to the cent (roundUsd, the same
 * rounding as the SQL counts), and compared with `limitUsd` (the account's
 * limit; the default when left out). The limit is kept within the range an
 * operator can set, so `payable` is never false for a balance that is
 * `blocked`.
 */
export function describeFeeBalance(
  rawBalanceUsd: number,
  limitUsd: number = FEE_BALANCE_LIMIT_USD
): FeeBalanceState {
  const balanceUsd = Math.max(0, roundUsd(rawBalanceUsd));
  const limit = clampFeeBalanceLimit(limitUsd) ?? FEE_BALANCE_LIMIT_USD;
  return {
    balanceUsd,
    limitUsd: limit,
    blocked: balanceUsd >= limit,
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

/**
 * What the store is told when a rail is paused for an unpaid balance: where
 * the merchant creates invoices (dashboard and API key). It names the
 * balance and `limitUsd`, the account's own limit (FeeBalanceState.limitUsd);
 * the default is named only when it is left out. A payer is never shown it:
 * see feeBalanceDuePayerMessage.
 */
export function feeBalanceDueMessage(params: {
  network: string;
  balanceUsd: number;
  limitUsd?: number;
}): string {
  const RAIL_NAMES: Record<string, string> = {
    bitcoin: "Bitcoin payments",
    litecoin: "Litecoin payments",
    dogecoin: "Dogecoin payments",
    tron: "TRON payments",
    solana: "Solana payments",
  };
  const rail = RAIL_NAMES[params.network] ?? "Direct transfers";
  const limit = clampFeeBalanceLimit(params.limitUsd ?? FEE_BALANCE_LIMIT_USD) ?? FEE_BALANCE_LIMIT_USD;
  return `${rail} are paused for this store: its Payvify fee balance has reached ${formatFeeBalanceUsd(
    params.balanceUsd
  )} (limit ${formatFeeBalanceUsd(
    limit
  )}). The store owner can pay the balance from the dashboard to turn them back on.`;
}

/**
 * What a payer is told when the coin they picked is paused by the store's fee
 * balance, on the checkout's own actions (choosing the coin, entering the
 * amount), which anyone with the invoice link can call. It says what to do
 * and nothing about the store's account: not its balance, and not the limit
 * Payvify set for it, which can be a private commercial term.
 * `canChooseAnotherCoin` is false when the store fixed the coin itself.
 */
export function feeBalanceDuePayerMessage(params: { canChooseAnotherCoin: boolean }): string {
  return params.canChooseAnotherCoin
    ? "This store cannot take payments in this coin right now. Choose another coin."
    : "This store cannot take payments in this coin right now. Ask the store for another way to pay.";
}

export class FeeBalanceDueError extends Error {
  public readonly code = "FEE_BALANCE_DUE";
  constructor(message: string) {
    super(message);
    this.name = "FeeBalanceDueError";
  }
}
