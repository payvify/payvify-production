import { computeAtomicSplitUnits } from "./chain-constants";

/**
 * Unique payment amounts on static addresses.
 *
 * Every invoice of a store pays the same address. Where a payment is found by
 * its exact amount (direct stablecoin transfers on EVM and TRON, Bitcoin in
 * both of its forms, Litecoin, Dogecoin, TRX, native ETH/POL/BNB, and
 * fee-balance payments into the platform's address), two open invoices asking
 * for the same amount on the same address could each be marked paid by the
 * other's payment. Each such invoice is therefore moved by a small offset, in
 * whole steps of the precision shown to the payer, so no two open invoices
 * share an amount.
 *
 * The database enforces it: a partial UNIQUE index (UNIQUE_AMOUNT_INDEX in
 * db.ts) over open invoices whose offset is set. A write that loses a race
 * fails with a unique violation and is retried with the next free offset.
 *
 * A Bitcoin split-output invoice is recognised by two amounts: the whole
 * amount paid to the store (a QR code or an exchange withdrawal), or the
 * store's share paid beside the fee output. Both are kept apart from every
 * other open invoice's amounts (see paymentMatchAmounts); the index guards the
 * whole amount.
 *
 * Not covered, because they are not matched by amount: a store's Solana
 * invoices (the payment carries the invoice's reference key) and router
 * payments on EVM (matched by the router's event, which names the invoice). A
 * Solana fee-balance payment is covered: it pays the platform's address,
 * which every merchant's fee payment uses, and can arrive as a plain transfer
 * without the reference key.
 *
 * Pure: no database access. invoices.ts loads the amounts in use.
 */

/** Name of the partial unique index that guards open amounts (db.ts). */
export const UNIQUE_AMOUNT_INDEX = "idx_invoices_open_amount_unique";

/** Writes tried before giving up when concurrent invoices keep taking the chosen amount. */
export const UNIQUE_AMOUNT_MAX_ATTEMPTS = 20;

/** Market-priced coins: up to 999 steps (999 satoshis is about a dollar at $100,000 per BTC). */
export const PRICE_QUOTED_MAX_OFFSET_STEPS = 999;

/** Direct stablecoins keep their four-decimal offset of +0.0001 to +0.9998. */
export const STABLECOIN_MAX_OFFSET_STEPS = 9998;

/** Stablecoin offsets start in this window, as they always have. */
export const STABLECOIN_START_WINDOW = { min: 11, max: 95 } as const;

/**
 * Amounts of invoices that expired this recently are avoided while another
 * amount is free: within the late-payment grace period (26 hours, see
 * LATE_PAYMENT_GRACE_MS in invoice-settlement.ts) a payment submitted for the
 * expired invoice may still arrive, and must not look like a payment of a
 * new invoice.
 */
export const RECENTLY_EXPIRED_WINDOW_MS = 26 * 60 * 60 * 1000;

export interface OffsetPlan {
  /** The amount before any offset, in base units. */
  baseUnits: bigint;
  /** One step at the precision shown to the payer, in base units. */
  stepUnits: bigint;
  /** Largest offset, in steps. Steps run from 1 to maxSteps. */
  maxSteps: number;
  /** First step tried; the search wraps around to 1. Defaults to 1 (the smallest offset). */
  startStep?: number;
  /**
   * Every amount a payment of the invoice could be recognised by at these
   * units, when that is more than the units themselves (see
   * paymentMatchAmounts). A step is free only when all of them are.
   */
  matchAmounts?: (units: bigint) => readonly bigint[];
}

export interface OffsetChoice {
  /** The offset in steps (stored as invoices.micro_offset). */
  step: number;
  /** The amount to ask for, in base units. */
  units: bigint;
}

/** The order in which steps are tried: startStep..maxSteps, then 1..startStep-1. */
export function offsetSearchOrder(plan: Pick<OffsetPlan, "maxSteps" | "startStep">): number[] {
  const max = Math.max(1, Math.floor(plan.maxSteps));
  const start = Math.min(max, Math.max(1, Math.floor(plan.startStep ?? 1)));
  const order: number[] = [];
  for (let step = start; step <= max; step++) order.push(step);
  for (let step = 1; step < start; step++) order.push(step);
  return order;
}

/**
 * The first free offset in search order: an amount no open invoice uses
 * (`taken`), preferably one no recently expired invoice used either
 * (`avoid`). Null when every step is taken. Amounts are compared as base-unit
 * strings, the form stored in invoices.pay_amount_units. With
 * `plan.matchAmounts`, every amount the step could be recognised by must be
 * free.
 */
export function pickUniqueOffset(
  plan: OffsetPlan,
  taken: ReadonlySet<string>,
  avoid: ReadonlySet<string> = new Set()
): OffsetChoice | null {
  if (plan.stepUnits <= 0n || plan.baseUnits < 0n) return null;
  const order = offsetSearchOrder(plan);
  const unitsAt = (step: number) => plan.baseUnits + BigInt(step) * plan.stepUnits;
  const keysAt = (step: number): string[] => {
    const units = unitsAt(step);
    return (plan.matchAmounts ? plan.matchAmounts(units) : [units]).map((u) => u.toString());
  };
  for (const step of order) {
    if (keysAt(step).every((key) => !taken.has(key) && !avoid.has(key))) {
      return { step, units: unitsAt(step) };
    }
  }
  // Every amount was used recently: an expired invoice's amount is still
  // better than refusing the invoice.
  for (const step of order) {
    if (keysAt(step).every((key) => !taken.has(key))) return { step, units: unitsAt(step) };
  }
  return null;
}

/**
 * Whether an invoice's payment is matched by its exact amount on a static
 * address, so its amount must be unique among open invoices.
 *
 * - Bitcoin, in both settlement modes: the address scan compares the store's
 *   output with the exact amount. A split-output invoice (`router_split`) is
 *   matched that way too, by the whole amount or by the store's share.
 * - Solana: only a fee-balance payment (`kind` fee_settlement). It pays the
 *   platform's address, which every merchant's fee payment uses, and a plain
 *   transfer without the invoice's reference key can only be told apart by
 *   its exact amount. A store's own Solana payments carry the reference key.
 * - Everywhere else: direct payments; a router payment names its invoice.
 */
export function needsUniqueAmount(params: {
  network: string;
  settlementMode: "router_split" | "direct_p2p";
  /** The invoice's kind (`payment` when not given). */
  kind?: string | null;
}): boolean {
  if (params.network === "bitcoin") return true;
  if (params.network === "solana") return params.kind === "fee_settlement";
  return params.settlementMode === "direct_p2p";
}

/**
 * The amounts, in base units, by which a payment of an invoice can be
 * recognised on its address: the whole amount and, for a Bitcoin split-output
 * invoice, also the store's share, which the payment sends beside the fee
 * output. The verifier compares the store's output with these exactly (see
 * matchUtxoPayment in bitcoin-verifier.ts), so two open invoices on one
 * address must not share any of them. Without this, two split invoices whose
 * amounts differ by one satoshi across a fee step (where the fee grows by one
 * satoshi) would have the same share. Pure.
 */
export function paymentMatchAmounts(params: {
  network: string;
  settlementMode: "router_split" | "direct_p2p";
  /** The fee stored on the invoice, in percent (0 when it carries none). */
  feePercent: number;
  units: bigint;
}): bigint[] {
  if (params.network === "bitcoin" && params.settlementMode === "router_split" && params.units > 0n) {
    const { merchantUnits } = computeAtomicSplitUnits(params.units, params.feePercent);
    if (merchantUnits > 0n && merchantUnits !== params.units) return [params.units, merchantUnits];
  }
  return [params.units];
}

/**
 * The offset plan of a direct stablecoin transfer: the amount in cents, moved
 * in steps of 0.0001 of the coin, so the payer is shown four decimals.
 */
export function stablecoinOffsetPlan(params: {
  /** What the payer sends in the coin's own currency (dollars or euros). */
  pegAmount: number;
  decimals: number;
  startStep: number;
}): OffsetPlan {
  if (!Number.isInteger(params.decimals) || params.decimals < 4) {
    throw new Error("A stablecoin needs at least 4 decimals for a unique amount.");
  }
  const cents = BigInt(Math.round((Number(params.pegAmount) || 0) * 100));
  return {
    baseUnits: cents * 10n ** BigInt(params.decimals - 2),
    stepUnits: 10n ** BigInt(params.decimals - 4),
    maxSteps: STABLECOIN_MAX_OFFSET_STEPS,
    startStep: params.startStep,
  };
}

/**
 * Base units as a decimal with exactly `fractionDigits` decimals, e.g.
 * 25003100n at 6 decimals and 4 digits is "25.0031". Throws when the units
 * carry more precision than that, so the shown amount always equals the units.
 */
export function formatUnitsFixed(units: bigint, decimals: number, fractionDigits: number): string {
  if (units < 0n) throw new Error("Negative amount.");
  if (fractionDigits > decimals) throw new Error("More digits than the coin has.");
  const drop = 10n ** BigInt(decimals - fractionDigits);
  if (units % drop !== 0n) {
    throw new Error("The amount has more precision than it is shown with.");
  }
  const scaled = units / drop;
  if (fractionDigits === 0) return scaled.toString();
  const factor = 10n ** BigInt(fractionDigits);
  const whole = scaled / factor;
  const frac = (scaled % factor).toString().padStart(fractionDigits, "0");
  return `${whole}.${frac}`;
}

/** True for PostgreSQL's unique violation on the open-amount index. */
export function isUniqueAmountViolation(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as { code?: unknown; constraint?: unknown; message?: unknown };
  if (e.code !== "23505") return false;
  if (e.constraint === UNIQUE_AMOUNT_INDEX) return true;
  return typeof e.message === "string" && e.message.includes(UNIQUE_AMOUNT_INDEX);
}
