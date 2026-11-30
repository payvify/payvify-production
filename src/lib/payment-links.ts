import crypto from "node:crypto";
import { deriveSubkey } from "./security";
import { isKnownRailKey } from "./rail-controls";

/**
 * Payment links: the merchant's public page (/@username) with the amount,
 * currency, note and coin filled in from the query string.
 *
 *   https://payvify.io/@alice?amount=49&cur=USD&note=Logo%20design&coin=solana:USDC&sig=...
 *
 * With a valid `sig` the four values are locked: the page shows them as set
 * by the merchant and the payment API refuses any other values sent with that
 * signature. Without a `sig`, or with one that does not match, they are only
 * a suggestion the payer can edit, and nothing claims they were set by the
 * merchant.
 *
 * A signature is not a lock on the page itself: anyone can remove it, or open
 * /@username without it, and pay any amount. The public pay API therefore
 * stores `amount_locked` in each invoice's metadata (true only when a valid
 * signature came with the payment), and the dashboard tells merchants to
 * check the amount of each payment.
 *
 * The signature is HMAC-SHA256 with a key derived from the master key
 * (deriveSubkey("payvify-payment-link-v1")) over the canonical string
 *
 *   v1|<username lowercase>|<amount with 2 decimals>|<USD|EUR>|<note>|<coin or "">
 *
 * encoded as base64url (43 characters) and compared in constant time. The
 * note is the only free text and the coin can never contain "|", so the
 * string is unambiguous. Links never expire and can be paid any number of
 * times; changing the master key invalidates every signed link.
 *
 * Server only (node:crypto and the master key). Client code gets finished
 * URLs from POST /api/merchant/payment-links.
 */

export const PAYMENT_LINK_KEY_LABEL = "payvify-payment-link-v1";
/** Longest note, in characters; the same limit as the note on the public page. */
export const PAYMENT_LINK_NOTE_MAX = 180;
/** Largest amount a link can carry (the API's own ceiling; runtime limits apply on top). */
export const PAYMENT_LINK_MAX_AMOUNT = 10_000_000;
/** Query values longer than this are ignored as garbage. */
const MAX_QUERY_VALUE_LENGTH = 1000;
const SIGNATURE_RE = /^[A-Za-z0-9_-]{43}$/;
const AMOUNT_STRING_RE = /^\d{1,9}(?:\.\d{1,2})?$/;

export type PaymentLinkCurrency = "USD" | "EUR";

/** The four values a link carries, in canonical form. */
export interface PaymentLinkValues {
  /** Rounded to cents; null when absent or invalid. */
  amount: number | null;
  currency: PaymentLinkCurrency;
  /** Single line, trimmed, at most PAYMENT_LINK_NOTE_MAX characters; "" when absent. */
  note: string;
  /** "network:CURRENCY" of a mainnet rail, or "" for every coin the store accepts. */
  coin: string;
}

export function normalizePaymentLinkUsername(username: unknown): string {
  return String(username ?? "")
    .trim()
    .replace(/^@/, "")
    .toLowerCase();
}

/** A positive amount rounded to cents, or null. Strings must look like "49" or "49.50". */
export function normalizePaymentLinkAmount(raw: unknown): number | null {
  let value: number;
  if (typeof raw === "number") {
    value = raw;
  } else if (typeof raw === "string") {
    const text = raw.trim();
    if (!AMOUNT_STRING_RE.test(text)) return null;
    value = Number(text);
  } else {
    return null;
  }
  if (!Number.isFinite(value) || value <= 0 || value > PAYMENT_LINK_MAX_AMOUNT) return null;
  const cents = Math.round(value * 100);
  if (cents <= 0) return null;
  return cents / 100;
}

export function normalizePaymentLinkCurrency(raw: unknown): PaymentLinkCurrency {
  return String(raw ?? "").trim().toUpperCase() === "EUR" ? "EUR" : "USD";
}

/**
 * One line of plain text: control and invisible direction characters
 * removed, angle brackets dropped, runs of white space collapsed, at most
 * PAYMENT_LINK_NOTE_MAX characters. Applying it twice gives the same result,
 * which the signature relies on.
 */
export function normalizePaymentLinkNote(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let text = raw
    .normalize("NFC")
    .replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")
    // Zero-width and direction-control characters (they could disguise the note).
    .replace(/[\u{200B}-\u{200F}\u{202A}-\u{202E}\u{2060}-\u{2064}\u{2066}-\u{2069}\u{FEFF}]/gu, "")
    .replace(/[<>]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  const chars = Array.from(text);
  if (chars.length > PAYMENT_LINK_NOTE_MAX) {
    text = chars.slice(0, PAYMENT_LINK_NOTE_MAX).join("").normalize("NFC").trim();
  }
  return text;
}

/** "network:CURRENCY" for a known mainnet rail, else "" (every coin). */
export function normalizePaymentLinkCoin(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const text = raw.trim();
  if (!text || text.toLowerCase() === "any") return "";
  const parts = text.split(":");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return "";
  const key = `${parts[0].trim().toLowerCase()}:${parts[1].trim().toUpperCase()}`;
  return isKnownRailKey(key) ? key : "";
}

export function normalizePaymentLinkValues(raw: {
  amount?: unknown;
  currency?: unknown;
  note?: unknown;
  coin?: unknown;
}): PaymentLinkValues {
  return {
    amount: normalizePaymentLinkAmount(raw.amount),
    currency: normalizePaymentLinkCurrency(raw.currency),
    note: normalizePaymentLinkNote(raw.note),
    coin: normalizePaymentLinkCoin(raw.coin),
  };
}

/** The exact string that is signed. Throws when there is no valid amount. */
export function canonicalPaymentLinkString(params: {
  username: string;
  amount: unknown;
  currency?: unknown;
  note?: unknown;
  coin?: unknown;
}): string {
  const values = normalizePaymentLinkValues(params);
  if (values.amount === null) {
    throw new Error("A signed payment link needs an amount.");
  }
  const username = normalizePaymentLinkUsername(params.username);
  if (!username) throw new Error("A payment link needs a username.");
  return [
    "v1",
    username,
    values.amount.toFixed(2),
    values.currency,
    values.note,
    values.coin,
  ].join("|");
}

/** base64url HMAC-SHA256 of the canonical string (43 characters). */
export function signPaymentLink(params: {
  username: string;
  amount: unknown;
  currency?: unknown;
  note?: unknown;
  coin?: unknown;
}): string {
  const canonical = canonicalPaymentLinkString(params);
  return crypto
    .createHmac("sha256", deriveSubkey(PAYMENT_LINK_KEY_LABEL))
    .update(canonical, "utf8")
    .digest("base64url");
}

/**
 * True only when `sig` was made by Payvify for exactly these values. Values
 * are compared in canonical form, so "49" and "49.00" are the same amount.
 * Never throws.
 */
export function verifyPaymentLink(params: {
  username: string;
  amount: unknown;
  currency?: unknown;
  note?: unknown;
  coin?: unknown;
  sig: unknown;
}): boolean {
  if (typeof params.sig !== "string") return false;
  const given = params.sig.trim();
  if (!SIGNATURE_RE.test(given)) return false;
  let expected: string;
  try {
    expected = signPaymentLink(params);
  } catch {
    return false;
  }
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(given, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** "49" for whole amounts, "49.50" otherwise. */
export function formatPaymentLinkAmountParam(amount: number): string {
  const cents = Math.round(amount * 100);
  return cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2);
}

function encodeQueryValue(value: string): string {
  // ":" is legal in a query string and keeps "coin=solana:USDC" readable.
  return encodeURIComponent(value).replace(/%3A/gi, ":");
}

/**
 * The full link. With `locked` the link is signed and needs an amount;
 * without it the values are only a prefill the payer can change. Empty
 * values are left out of the URL.
 */
export function buildPaymentLink(params: {
  baseUrl: string;
  username: string;
  amount?: number | string | null;
  currency?: PaymentLinkCurrency | string | null;
  note?: string | null;
  coin?: string | null;
  locked: boolean;
}): string {
  const displayName = String(params.username ?? "").trim().replace(/^@/, "");
  if (!displayName) throw new Error("A payment link needs a username.");
  const values = normalizePaymentLinkValues(params);
  if (params.locked && values.amount === null) {
    throw new Error("A locked payment link needs an amount.");
  }
  const base = String(params.baseUrl || "").trim().replace(/\/+$/, "");
  const path = `${base}/@${encodeURIComponent(displayName)}`;

  const query: Array<[string, string]> = [];
  if (values.amount !== null) {
    query.push(["amount", formatPaymentLinkAmountParam(values.amount)]);
    query.push(["cur", values.currency]);
  } else if (values.currency === "EUR") {
    query.push(["cur", "EUR"]);
  }
  if (values.note) query.push(["note", values.note]);
  if (values.coin) query.push(["coin", values.coin]);
  if (params.locked) {
    query.push([
      "sig",
      signPaymentLink({ username: displayName, ...values }),
    ]);
  }
  if (query.length === 0) return path;
  return `${path}?${query.map(([k, v]) => `${k}=${encodeQueryValue(v)}`).join("&")}`;
}

// ---------------------------------------------------------------------------
// Errors of the public pay API (POST /api/public/pay/{username})
// ---------------------------------------------------------------------------

/** Invoices cannot be made right now for a reason on the platform's side (HTTP 503). */
const PUBLIC_PAY_PAUSE_CODES: ReadonlySet<string> = new Set([
  "CHECKOUT_PAUSED",
  "CHAIN_PAUSED",
  "COIN_PAUSED",
  "PRICE_UNAVAILABLE",
]);

/** The amount does not fit the coin or the network; the text is written for the payer (HTTP 400). */
const PUBLIC_PAY_AMOUNT_CODES: ReadonlySet<string> = new Set([
  "AMOUNT_BELOW_RAIL_MINIMUM",
  "AMOUNT_ABOVE_RAIL_MAXIMUM",
  "AMOUNT_OUTSIDE_RAIL_LIMITS",
  "AMOUNT_BELOW_COIN_MINIMUM",
]);

/** Plain refusals of invoice creation whose text is written for whoever pays, passed on as they are. */
const PUBLIC_PAY_PAYER_MESSAGES: readonly RegExp[] = [
  /^Minimum invoice amount is \$[0-9][0-9,]*(?:\.[0-9]+)?\.$/,
  /^Maximum single invoice amount is \$[0-9][0-9,]*(?:\.[0-9]+)?\.$/,
  /^Too many open invoices ask for this amount on this payout address right now\./,
];

/**
 * Refusals caused by the seller's setup (no valid payout address, a network
 * that is not offered). Their text is written for the store owner, so the
 * payer gets a message of their own.
 */
const PUBLIC_PAY_SELLER_SETUP_MESSAGES: readonly RegExp[] = [
  /^Merchant store does not have a valid /,
  /^This store has no payout address on a network that is open right now\./,
  /^This store cannot be paid with the network or coin chosen/,
  /^No network or coin can be offered for this invoice right now\./,
  /^Testnet invoices are disabled/,
  /^Customers are only offered mainnet networks\./,
];

/** What a payer is told when the server failed; the real error goes to the server log only. */
export const PUBLIC_PAY_FAILURE_MESSAGE =
  "The payment could not be started right now. Try again in a moment.";

const PUBLIC_PAY_PAUSED_FALLBACK = "Payments are paused right now. Try again later.";

export interface PublicPayErrorResponse {
  status: number;
  body: { error: string; code?: string };
  /** True when the error is unexpected: log it on the server, never send its text. */
  internal: boolean;
}

function errorCode(err: unknown): string {
  if (!err || typeof err !== "object") return "";
  const code = (err as { code?: unknown }).code;
  return typeof code === "string" ? code : "";
}

/**
 * How POST /api/public/pay/{username} answers an error. Anyone can call that
 * route, so only refusals written for payers are passed on (with their
 * machine-readable code); a refusal caused by the seller's setup or fee
 * balance gets a payer message that does not reveal the seller's account; and
 * every other error (database, network, anything unexpected) becomes a
 * generic 500 whose text says nothing about the server. Pure.
 */
export function publicPayErrorResponse(
  err: unknown,
  context: { username?: string | null; coinChosen?: boolean } = {}
): PublicPayErrorResponse {
  const code = errorCode(err);
  const message = err instanceof Error ? err.message.trim() : "";
  const seller = context.username ? `@${context.username}` : "This seller";
  const sellerRefusal = context.coinChosen
    ? `${seller} cannot take payments in this coin right now. Choose another coin.`
    : `${seller} cannot receive payments here right now. Ask them for another way to pay.`;

  if (err instanceof Error && PUBLIC_PAY_PAUSE_CODES.has(code)) {
    return {
      status: 503,
      body: { error: message || PUBLIC_PAY_PAUSED_FALLBACK, code },
      internal: false,
    };
  }
  if (err instanceof Error && message && PUBLIC_PAY_AMOUNT_CODES.has(code)) {
    return { status: 400, body: { error: message, code }, internal: false };
  }
  if (err instanceof Error && code === "FEE_BALANCE_DUE") {
    // The store's own message names its fee balance; the payer only needs to know what to do.
    return { status: 400, body: { error: sellerRefusal, code }, internal: false };
  }
  if (message && PUBLIC_PAY_PAYER_MESSAGES.some((re) => re.test(message))) {
    return { status: 400, body: { error: message }, internal: false };
  }
  if (message && PUBLIC_PAY_SELLER_SETUP_MESSAGES.some((re) => re.test(message))) {
    return { status: 400, body: { error: sellerRefusal }, internal: false };
  }
  return { status: 500, body: { error: PUBLIC_PAY_FAILURE_MESSAGE }, internal: true };
}

export interface PaymentLinkQuery {
  values: PaymentLinkValues;
  /** The raw signature, "" when absent. */
  sig: string;
  /** True when the URL carried any of the link parameters. */
  hasParams: boolean;
}

/** Reads the link parameters from a page's searchParams (first value of each). */
export function readPaymentLinkQuery(
  searchParams: Record<string, string | string[] | undefined> | null | undefined
): PaymentLinkQuery {
  const first = (key: string): string => {
    const raw = searchParams?.[key];
    const value = Array.isArray(raw) ? raw[0] : raw;
    if (typeof value !== "string" || value.length > MAX_QUERY_VALUE_LENGTH) return "";
    return value;
  };
  const amount = first("amount");
  const cur = first("cur");
  const note = first("note");
  const coin = first("coin");
  const sig = first("sig").trim();
  return {
    values: normalizePaymentLinkValues({ amount, currency: cur, note, coin }),
    sig,
    hasParams: Boolean(amount || cur || note || coin || sig),
  };
}
