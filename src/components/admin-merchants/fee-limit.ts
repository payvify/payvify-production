import { FEE_BALANCE_LIMIT_MAX_USD, FEE_BALANCE_LIMIT_MIN_USD, describeFeeBalance } from "@/lib/fee-ledger";

/**
 * Reading a fee balance limit typed by the super admin, in the merchant
 * profile and in Kill-Switches & Fees. The rule is the server's
 * (FeeBalanceLimitUsdSchema in admin-merchant-detail.ts): US dollars from $1
 * to $100,000 with at most two decimals. Pure, and safe to import from client
 * components: it pulls in no validation library.
 */

export type FeeLimitInput = { ok: true; value: number } | { ok: false; error: string };

/** "$1 to $100,000". */
export const FEE_LIMIT_INPUT_RANGE = `$${FEE_BALANCE_LIMIT_MIN_USD.toLocaleString("en-US")} to $${FEE_BALANCE_LIMIT_MAX_USD.toLocaleString("en-US")}`;

/** A limit as typed ("25", "12.50", "$7.5"), or why it is not one. */
export function parseFeeLimitInput(raw: string): FeeLimitInput {
  const text = String(raw ?? "").trim().replace(/^\$\s*/, "");
  if (!text) return { ok: false, error: `Enter a limit from ${FEE_LIMIT_INPUT_RANGE}.` };
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return { ok: false, error: "Enter the limit in dollars and cents, for example 25 or 12.50." };
  }
  const value = Number(text);
  if (!Number.isFinite(value) || value < FEE_BALANCE_LIMIT_MIN_USD || value > FEE_BALANCE_LIMIT_MAX_USD) {
    return { ok: false, error: `The limit must be from ${FEE_LIMIT_INPUT_RANGE}.` };
  }
  return { ok: true, value: Math.round(value * 100) / 100 };
}

/** The text an input starts with for a limit: 5 is "5", 12.5 is "12.50". */
export function feeLimitInputText(value: number): string {
  if (!Number.isFinite(value)) return "";
  return Number.isInteger(value) ? String(value) : value.toFixed(2);
}

/** "$5.00", "$100,000.00". */
export function formatLimitUsd(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `$${safe.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The rails a balance at the limit pauses, as the merchant's dashboard names them. */
export const FEE_LIMIT_PAUSED_RAILS = "Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL and BNB, and direct transfers";

/**
 * When a new limit applies, in both directions (lower pauses, higher turns
 * back on), as the invoice gate checks it: every new invoice, and a checkout
 * already open whose customer has not yet chosen the coin or entered the
 * amount. A checkout whose coin and amount are set keeps them.
 */
export const FEE_LIMIT_APPLIES_TO =
  "new invoices, and checkouts already open where the customer has not yet chosen the coin or entered the amount; a checkout whose coin and amount are already set is not affected";

/** Accounts that follow the platform default, at its limit now and after a proposed change. */
export interface DefaultFeeLimitPreview {
  atLimitNow: number;
  atLimitAfter: number;
}

/**
 * Whether a new platform default is lower than the one in force, compared in
 * cents. Lowering it can pause accounts at once, so it is confirmed first.
 */
export function lowersFeeLimit(currentUsd: number, proposedUsd: number): boolean {
  return Math.round(proposedUsd * 100) < Math.round(currentUsd * 100);
}

/**
 * What lowering the platform default from `currentLimitUsd` to
 * `proposedLimitUsd` does, for the confirmation before it is saved: how many
 * accounts that follow the default the change pauses, and how many already
 * are. `preview` null: the count could not be read, and the text says so.
 * Accounts with a limit of their own are not affected and not counted.
 */
export function describeDefaultFeeLimitDrop(params: {
  currentLimitUsd: number;
  proposedLimitUsd: number;
  preview: DefaultFeeLimitPreview | null;
}): string {
  const from = formatLimitUsd(params.currentLimitUsd);
  const to = formatLimitUsd(params.proposedLimitUsd);
  const paused = (one: boolean) => {
    const whose = one ? "its" : "their";
    return `${whose} ${FEE_LIMIT_PAUSED_RAILS}, and ${whose} white-label branding`;
  };
  if (!params.preview) {
    return `How many accounts this pauses could not be read just now. Every account that follows the default and owes ${to} or more is paused within 15 seconds (${paused(true)}) until it pays.`;
  }
  const count = (value: number) => Math.max(0, Math.floor(Number(value) || 0));
  const now = count(params.preview.atLimitNow);
  const newly = Math.max(0, count(params.preview.atLimitAfter) - now);
  const already =
    now === 0
      ? ""
      : ` ${now === 1 ? "1 account is" : `${now.toLocaleString("en-US")} accounts are`} already paused at the ${from} limit.`;
  if (newly === 0) {
    return `No account that follows the default owes at least ${to} but less than ${from}, so this change pauses none.${already}`;
  }
  const who =
    newly === 1
      ? "1 account that follows the default owes"
      : `${newly.toLocaleString("en-US")} accounts that follow the default owe`;
  return `${who} at least ${to} but less than ${from}. Within 15 seconds ${paused(newly === 1)} pause until ${
    newly === 1 ? "it pays" : "they pay"
  }.${already}`;
}

/**
 * What a new limit does to an account's rails right now, in two sentences.
 * The invoice gate compares the balance (rounded to the cent) with the limit
 * on every new invoice, so a change takes effect at once in both directions.
 */
export function describeLimitEffect(balanceUsd: number, currentLimitUsd: number, nextLimitUsd: number): string {
  const now = describeFeeBalance(balanceUsd, currentLimitUsd);
  const next = describeFeeBalance(balanceUsd, nextLimitUsd);
  const owes = `The account owes ${formatLimitUsd(next.balanceUsd)}.`;
  const at = formatLimitUsd(nextLimitUsd);
  if (next.blocked && now.blocked) return `${owes} At ${at} its ${FEE_LIMIT_PAUSED_RAILS} stay paused until it pays.`;
  if (next.blocked) return `${owes} At ${at} its ${FEE_LIMIT_PAUSED_RAILS} pause at once, until it pays.`;
  if (now.blocked) return `${owes} At ${at} its ${FEE_LIMIT_PAUSED_RAILS} turn back on at once.`;
  return `${owes} Its ${FEE_LIMIT_PAUSED_RAILS} stay on until the balance reaches ${at}.`;
}
