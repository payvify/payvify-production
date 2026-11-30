/**
 * The content of the API reference at /docs: request fields, the network and
 * coin pairs, response and webhook shapes, statuses, errors, limits and the
 * code samples. Kept here, as data, so tests/commercial-pages.test.ts can
 * check it against the code that implements the API (the request schema, the
 * webhook builder, the error mapping, the retry schedule and the 22 rails).
 *
 * Text in backticks is shown as code on the page. Pure data: no database, no
 * server-only imports. Values set in the super admin are written as settings
 * tokens (settings-text.ts): {{fee_limit}}, {{min_invoice}}, {{max_invoice}},
 * {{invoice_expiry}}, {{coin_count}}, {{network_count}}; the /docs page
 * replaces them with the current values. The example payloads and code
 * samples stay literal: they show the formats, not the settings.
 */
import { MAINNET_RAILS } from "../rail-controls";
import { tokenStandardFor } from "../invoice-rail";
import { ALL_SUPPORTED_NETWORKS, type NetworkKey, type SupportedCurrency } from "../chain-constants";

export const API_BASE_URL = "https://payvify.io";
/** The date the reference was last checked against the code (YYYY-MM-DD). */
export const DOCS_UPDATED_AT = "2026-11-30";

export const DOCS_META_TITLE = "API Reference: Crypto Invoices and Signed Webhooks";
export const DOCS_META_DESCRIPTION =
  "Payvify API reference: create invoices in USD or EUR, accept {{coin_count}} coins on {{network_count}} networks, read the status and verify signed webhooks in Node, PHP or Python.";

export interface ApiField {
  name: string;
  type: string;
  /** "Yes", "No", or a condition. */
  required: string;
  description: string;
}

/** Every field POST /api/v1/invoices reads. Unknown fields are ignored. */
export const CREATE_INVOICE_FIELDS: readonly ApiField[] = [
  {
    name: "amount",
    type: "number",
    required: "Yes, unless allow_open_amount is true",
    description:
      "The price, as a JSON number (a string is refused). Rounded to cents. Once converted to US dollars it must be at least the platform minimum, {{min_invoice}} by default, and at most the maximum, {{max_invoice}} by default; a network and coin can have limits of its own.",
  },
  {
    name: "amount_currency",
    type: "\"USD\" | \"EUR\"",
    required: "No (USD)",
    description:
      "The currency of `amount`. With EUR and a customer paying in EURC, the customer sends exactly that many EURC. Every other combination is converted at the live EUR/USD rate: for a fixed invoice when it is created, for a customer-choice invoice again when the customer picks the coin. Without a live rate the request fails with 503 `PRICE_UNAVAILABLE`.",
  },
  {
    name: "currency",
    type: "string",
    required: "No",
    description:
      "The coin: `USDC`, `USDT`, `EURC`, `SOL`, `BTC`, `ETH`, `POL`, `BNB`, `LTC`, `DOGE` or `TRX`. Leave it out to let the customer choose. With `network`, the pair must be one of the 22 in the table below.",
  },
  {
    name: "network",
    type: "string",
    required: "No",
    description:
      "The network: `base`, `polygon`, `arbitrum`, `bsc`, `solana`, `bitcoin`, `litecoin`, `dogecoin` or `tron`. Leave it out to let the customer choose. Given alone, it limits the choice to coins on that network.",
  },
  {
    name: "order_id",
    type: "string",
    required: "Yes",
    description:
      "Your reference for the order, 1 to 128 characters, sent as a JSON string (a number is refused). It is returned in every response and webhook. It does not have to be unique: see Repeating a request.",
  },
  {
    name: "callback_url",
    type: "string (URL)",
    required: "No",
    description:
      "Where Payvify sends the signed webhooks for this invoice: an `https://` or `http://` URL of a public host, up to 500 characters. Left out or empty, the store's webhook URL from Dashboard > Developers is used. The URL is copied onto the invoice when it is created.",
  },
  {
    name: "success_url",
    type: "string (URL)",
    required: "No",
    description:
      "A page of yours that the payment page links to (Return to store) once the invoice is paid. The customer is not redirected automatically, and reaching this page does not prove a payment: rely on the webhook or the status.",
  },
  {
    name: "description",
    type: "string",
    required: "No",
    description:
      "Up to 240 characters, shown to the customer on the payment page next to the order reference and returned in responses.",
  },
  {
    name: "metadata",
    type: "object",
    required: "No",
    description:
      "Your own key-value data, returned in every webhook. At most 4,000 characters as JSON; a larger object is refused with 400 (metadata is larger than 4000 characters), never cut. Payvify may add the keys `aml_flagged`, `aml_risk_category`, `aml_flagged_address` and `aml_screened_at` when a paying wallet is flagged by sanctions screening.",
  },
  {
    name: "allow_open_amount",
    type: "boolean",
    required: "No (false)",
    description:
      "The customer types the amount, in US dollars, on the payment page. Such a link stays open for 30 days; the payment window starts when the amount is entered.",
  },
  {
    name: "settlement_mode",
    type: "\"auto\" | \"router_split\" | \"direct_p2p\"",
    required: "No (auto)",
    description:
      "`auto` and `router_split` both use the PayvifyRouter contract where it is set up for that network and coin, and a direct transfer otherwise. `direct_p2p` is honoured only on the EVM networks and only for stores the platform has allowed to skip the router.",
  },
];

/**
 * Repeating a request: an open invoice of the store (pending, not expired) is
 * returned again with HTTP 200, instead of a new one being created, only when
 * every one of these request fields matches it. Any difference creates a new
 * invoice (201).
 */
export const IDEMPOTENCY_MATCH_FIELDS = [
  "order_id",
  "amount",
  "amount_currency",
  "network",
  "currency",
  "callback_url",
  "success_url",
  "description",
  "metadata",
] as const;

/** How the fee of a payment on this pair is collected, in the default setup. */
export function railFeeCollection(network: NetworkKey, currency: SupportedCurrency): string {
  if (network === "solana") return "Split in one transaction";
  if (network === "bitcoin" || network === "litecoin" || network === "dogecoin" || network === "tron") {
    return "Fee balance";
  }
  if (currency === "ETH" || currency === "POL" || currency === "BNB") return "Fee balance";
  if (currency === "USDC" || currency === "USDT") return "Split by PayvifyRouter";
  // EURC on Base: the router splits it only when the token is on its list.
  return "Split by PayvifyRouter where listed, otherwise fee balance";
}

export interface ApiRailRow {
  network: NetworkKey;
  networkName: string;
  currency: SupportedCurrency;
  standard: string;
  feeCollection: string;
  /** The confirmations the network waits for: the default, or the value set in the super admin. */
  confirmations: number;
  /** True when the super admin has switched the pair, or its whole network, off. */
  paused: boolean;
}

/** What the super admin has set for the network table of /docs. */
export interface ApiRailSettings {
  /** Confirmations per network (getSettingsTextValues); a network left out keeps its default. */
  confirmations?: Partial<Record<NetworkKey, number>>;
  /** Pairs switched off, as "network:CURRENCY" keys (getPausedRailKeys). */
  pausedRails?: readonly string[];
}

/**
 * The 22 network and coin pairs, in the order the payment page shows them.
 * Without settings: the default confirmations (chain-constants.ts) and every
 * pair on.
 */
export function apiRailRows(settings: ApiRailSettings = {}): ApiRailRow[] {
  const paused = new Set(settings.pausedRails ?? []);
  return MAINNET_RAILS.map((rail) => {
    const net = ALL_SUPPORTED_NETWORKS[rail.network];
    const set = settings.confirmations?.[rail.network];
    return {
      network: rail.network,
      networkName: net.name,
      currency: rail.currency,
      standard: tokenStandardFor(rail.network, rail.currency),
      feeCollection: railFeeCollection(rail.network, rail.currency),
      confirmations: typeof set === "number" && Number.isFinite(set) && set > 0 ? Math.round(set) : net.confirmationsRequired,
      paused: paused.has(rail.key),
    };
  });
}

/** True when every row waits for the default number of confirmations of its network. */
export function railConfirmationsAreDefaults(rows: readonly Pick<ApiRailRow, "network" | "confirmations">[]): boolean {
  return rows.every((row) => row.confirmations === ALL_SUPPORTED_NETWORKS[row.network].confirmationsRequired);
}

/**
 * The platform fee on a $1 payment, in words, for the Testing section of
 * /docs: "half a cent" at the 0.5% fee. In cents, the fee on $1 is the fee
 * rate in percent.
 */
export function feeOnOneDollarText(feePercent: number): string {
  if (!Number.isFinite(feePercent) || feePercent <= 0) return "nothing";
  const cents = Math.round(feePercent * 100) / 100;
  if (cents === 0.5) return "half a cent";
  if (cents < 1) return "under a cent";
  if (cents === 1) return "one cent";
  return `${cents} cents`;
}

export interface ApiHeader {
  name: string;
  value: string;
  description: string;
}

/** The headers of every webhook delivery. */
export const WEBHOOK_HEADERS: readonly ApiHeader[] = [
  { name: "Content-Type", value: "application/json", description: "The body is one JSON object." },
  { name: "User-Agent", value: "Payvify-Webhook-Dispatcher/1.0", description: "Useful in firewall rules and logs." },
  {
    name: "X-Payvify-Signature",
    value: "sha256=<hex>",
    description:
      "`sha256=` followed by the lowercase hex HMAC-SHA256 of the raw body, keyed with your full webhook secret, the `whsec_...` string itself.",
  },
  {
    name: "X-Payvify-Event",
    value: "invoice.paid",
    description: "`invoice.` followed by the invoice status the body describes.",
  },
  {
    name: "X-Payvify-Delivery",
    value: "whlog_<20 hex>",
    description:
      "The id of this delivery attempt, shown in your delivery log. Every attempt gets a new one, so do not use it to detect repeats: use `invoice_id`.",
  },
];

/** Every key of the webhook body, in the order it is sent. */
export const WEBHOOK_BODY_FIELDS: readonly ApiField[] = [
  { name: "event", type: "string", required: "Always", description: "`invoice.` followed by the status, for example `invoice.paid`." },
  { name: "invoice_id", type: "string", required: "Always", description: "`inv_` followed by 20 hex characters. Check it against the invoice you stored for the order." },
  { name: "order_id", type: "string", required: "Always", description: "The `order_id` you sent." },
  { name: "merchant_id", type: "string", required: "Always", description: "The id of the store the invoice belongs to." },
  { name: "status", type: "string", required: "Always", description: "`pending`, `confirming`, `paid` or `expired`. Fulfil only on `paid`." },
  { name: "base_amount", type: "number", required: "Always", description: "The value of the invoice in US dollars." },
  { name: "amount_currency", type: "\"USD\" | \"EUR\"", required: "Always", description: "The currency the amount was stated in." },
  {
    name: "requested_amount",
    type: "number | null",
    required: "Always",
    description: "The amount as you stated it, in `amount_currency`. Compare it with the order total; when it is null, compare `base_amount` in US dollars.",
  },
  { name: "pay_amount", type: "string", required: "Always", description: "What the customer was asked to send, in units of the coin, for example `50.00` or `0.00041237`." },
  {
    name: "merchant_amount",
    type: "string",
    required: "Always",
    description: "The part of the payment that is yours, in US dollars. On a payment whose fee goes on your fee balance, the whole amount.",
  },
  {
    name: "fee_amount",
    type: "string",
    required: "Always",
    description: "The fee taken on-chain in this payment, in US dollars; `0.00` when the fee goes on your fee balance instead.",
  },
  { name: "fee_percent", type: "number", required: "Always", description: "The on-chain fee rate of this payment, for example `0.5`; `0` when the fee goes on your fee balance." },
  { name: "currency", type: "string | null", required: "Always", description: "The coin, for example `USDC`. On a customer-choice invoice, the coin the customer picked (null before)." },
  { name: "network", type: "string | null", required: "Always", description: "The network, for example `base`. On a customer-choice invoice, the one the customer picked (null before)." },
  { name: "settlement_mode", type: "string", required: "Always", description: "`router_split` when the fee was split on-chain, `direct_p2p` when the whole payment went to your address." },
  { name: "merchant_wallet", type: "string", required: "Always", description: "Your payout address the payment was made to." },
  { name: "payer_wallet", type: "string | null", required: "Always", description: "The address the payment came from, when known." },
  { name: "tx_hash", type: "string | null", required: "Always", description: "The transaction hash (signature on Solana, transaction id on Bitcoin, Litecoin, Dogecoin and TRON)." },
  { name: "confirmations", type: "number", required: "Always", description: "Confirmations counted when the webhook was sent." },
  { name: "metadata", type: "object", required: "Always", description: "Your `metadata`, `{}` when you sent none, plus the screening keys described above when they apply." },
  { name: "paid_at", type: "string | null", required: "Always", description: "When the invoice became paid (ISO 8601, UTC)." },
  {
    name: "timestamp",
    type: "string",
    required: "Always",
    description: "When this delivery was sent (ISO 8601, UTC). It is inside the signed body: refuse a delivery whose timestamp is more than 15 minutes from your clock.",
  },
];

export interface InvoiceStatusDoc {
  status: "pending" | "confirming" | "paid" | "expired";
  meaning: string;
}

export const INVOICE_STATUSES: readonly InvoiceStatusDoc[] = [
  {
    status: "pending",
    meaning:
      "Waiting for a payment. On a customer-choice invoice the customer may not have picked a coin yet, and `network` is null.",
  },
  {
    status: "confirming",
    meaning:
      "A transaction for the invoice was found and is waiting for the network's confirmations. It goes back to pending if the transaction submitted for it fails or does not pay it.",
  },
  {
    status: "paid",
    meaning: "The payment is final: the right coin, the right amount, your address and enough confirmations. The invoice.paid webhook is sent.",
  },
  {
    status: "expired",
    meaning:
      "The payment window ended without a payment, {{invoice_expiry}} after creation by default. Expiry sends no webhook. For 26 hours afterwards a payment that provably belongs to the invoice (its transaction hash submitted on the payment page, or its Solana reference) can still settle it, and you then receive invoice.paid.",
  },
];

export interface ApiErrorDoc {
  status: number;
  code: string;
  when: string;
}

/** The 503 codes: invoices cannot be made right now for a reason on Payvify's side. */
export const CHECKOUT_PAUSED_CODES = ["CHECKOUT_PAUSED", "CHAIN_PAUSED", "COIN_PAUSED", "PRICE_UNAVAILABLE"] as const;

/** The codes a 400 refusal can carry. */
export const REFUSAL_CODES = [
  "AMOUNT_BELOW_RAIL_MINIMUM",
  "AMOUNT_ABOVE_RAIL_MAXIMUM",
  "AMOUNT_OUTSIDE_RAIL_LIMITS",
  "AMOUNT_BELOW_COIN_MINIMUM",
  "FEE_BALANCE_DUE",
] as const;

/** Error responses of POST /api/v1/invoices. Bodies are JSON: {error, code?, issues?}. */
export const API_ERRORS: readonly ApiErrorDoc[] = [
  { status: 400, code: "", when: "The body is not valid JSON (`Invalid JSON payload.`)." },
  {
    status: 400,
    code: "",
    when: "A field is wrong: `error` is `Validation failed` and `issues` maps each field name to its messages, for example `{\"currency\": [\"ETH is not supported on Polygon Mainnet. ...\"]}`.",
  },
  { status: 400, code: "AMOUNT_BELOW_RAIL_MINIMUM", when: "The amount is below the minimum set for that network and coin." },
  { status: 400, code: "AMOUNT_ABOVE_RAIL_MAXIMUM", when: "The amount is above the maximum set for that network and coin." },
  { status: 400, code: "AMOUNT_OUTSIDE_RAIL_LIMITS", when: "Customer choice: no coin the store accepts takes this amount." },
  { status: 400, code: "AMOUNT_BELOW_COIN_MINIMUM", when: "The amount is too small to pay in that coin, for example less than 1 DOGE. It is refused, never rounded up." },
  {
    status: 400,
    code: "FEE_BALANCE_DUE",
    when: "Your fee balance reached its limit ({{fee_limit}} by default; Payvify can set a different limit for your account, and `error` names the one that applies), which pauses the coins whose fee goes on the balance until you pay it in the dashboard.",
  },
  {
    status: 400,
    code: "",
    when: "Any other refusal, explained in `error`: below the platform minimum or above its maximum, no payout address for that network, a pair that does not exist, or no network that can be offered right now.",
  },
  { status: 401, code: "", when: "`X-Payvify-Key` is missing, does not start with `pvf_live_`, or is not a key of any store." },
  { status: 403, code: "", when: "The account that owns the store is suspended or inactive." },
  { status: 429, code: "", when: "Too many requests from your IP address. The create endpoint sends `Retry-After` in seconds." },
  { status: 500, code: "", when: "A failure on Payvify's side. Nothing was created; try again in a moment." },
  { status: 503, code: "CHECKOUT_PAUSED", when: "The platform has paused checkout, for maintenance for example." },
  { status: 503, code: "CHAIN_PAUSED", when: "New invoices on that network are paused." },
  { status: 503, code: "COIN_PAUSED", when: "That coin is paused on that network. Another coin can still be used." },
  { status: 503, code: "PRICE_UNAVAILABLE", when: "No live price for the coin, or no EUR/USD rate for an amount in euros. Try again shortly." },
];

export interface RateLimitDoc {
  endpoint: string;
  limit: string;
  note: string;
}

export const RATE_LIMITS: readonly RateLimitDoc[] = [
  { endpoint: "POST /api/v1/invoices", limit: "120 per minute per IP address", note: "Counted before the key is checked. Answers 429 with Retry-After." },
  { endpoint: "GET /api/v1/invoices/{invoice_id}", limit: "180 per minute per IP address", note: "Poll each open invoice every 30 to 60 seconds, not faster." },
  { endpoint: "POST /api/v1/invoices/{invoice_id}", limit: "60 per minute per IP address", note: "Actions of the payment page; an integration does not need them." },
  { endpoint: "POST /api/verify-payment", limit: "60 per minute per IP address", note: "Used by the payment page to check a transaction hash." },
];

/** The wait before each automatic retry of a failed webhook, after the attempt before it. */
export const WEBHOOK_RETRY_WAITS_MINUTES = [2, 10, 30, 120] as const;
export const WEBHOOK_TOTAL_ATTEMPTS = 5;
export const WEBHOOK_TIMEOUT_SECONDS = 8;
export const WEBHOOK_SWEEP_EVERY_MINUTES = 15;
export const WEBHOOK_TIMESTAMP_WINDOW_MINUTES = 15;
export const METADATA_LIMIT_CHARS = 4000;

// ---------------------------------------------------------------------------
// Examples
// ---------------------------------------------------------------------------

const EXAMPLE_INVOICE_ID = "inv_8c1f0e2b9a7d4c3e5f60";
const EXAMPLE_ORDER_ID = "ORD-2026-9041";
// Illustrative values in the real formats (checked by tests/commercial-pages.test.ts).
export const EXAMPLE_INVOICE_ID_FORMAT = /^inv_[0-9a-f]{20}$/;
const EXAMPLE_WALLET = "0x5a1c9b7d2e4f6083a1c5e7d9b2f4a6c8e0d19e3f";
const EXAMPLE_PAYER = "0x8d3e5f7a9b1c2d4e6f8a0b2c4d6e8f0a1b3c5d7e";
const EXAMPLE_TX = "0x8c1e5b0d9f2a47c3e6b1d8f0a2c4e6b8d0f1a3c5e7b9d2f4a6c8e0b1d3f54b2d";
const EXAMPLE_ROUTER = "0x3f6a9c2e7b1d4f8a0c5e9b2d6f1a3c7e9b4d2f60";
const EXAMPLE_BYTES32 = "0x9b2d4f6a8c0e1b3d5f7a9c2e4b6d8f0a1c3e5b7d9f2a4c6e8b0d1f3a5c7e9b2d";

export const CURL_CREATE_CUSTOMER_CHOICE = `curl -X POST ${API_BASE_URL}/api/v1/invoices \\
  -H "Content-Type: application/json" \\
  -H "X-Payvify-Key: $PAYVIFY_API_KEY" \\
  -d '{
    "amount": 50.00,
    "amount_currency": "USD",
    "order_id": "${EXAMPLE_ORDER_ID}",
    "description": "Pro plan, annual",
    "callback_url": "https://shop.example/payvify/webhook",
    "success_url": "https://shop.example/thank-you",
    "metadata": { "customer_id": "cust_8821" }
  }'`;

export const CURL_CREATE_FIXED = `curl -X POST ${API_BASE_URL}/api/v1/invoices \\
  -H "Content-Type: application/json" \\
  -H "X-Payvify-Key: $PAYVIFY_API_KEY" \\
  -d '{
    "amount": 50.00,
    "order_id": "${EXAMPLE_ORDER_ID}",
    "network": "base",
    "currency": "USDC"
  }'`;

/** 201 (or 200) for an invoice whose customer chooses the coin. */
export const RESPONSE_CUSTOMER_CHOICE_EXAMPLE = {
  invoice_id: EXAMPLE_INVOICE_ID,
  order_id: EXAMPLE_ORDER_ID,
  description: "Pro plan, annual",
  allow_open_amount: false,
  status: "pending",
  payment_url: `${API_BASE_URL}/pay/${EXAMPLE_INVOICE_ID}`,
  expires_at: "2026-11-30T12:30:00.000Z",
  created_at: "2026-11-30T12:00:00.000Z",
  checkout_mode: "customer_selects_rail",
  base_amount: 50,
  amount_currency: "USD",
  requested_amount: 50,
  customer_choice: {
    network: null,
    currency: null,
    // A store with a Base payout address only.
    offered: [
      { network: "base", currency: "USDC" },
      { network: "base", currency: "USDT" },
      { network: "base", currency: "EURC" },
      { network: "base", currency: "ETH" },
    ],
  },
  payment_instructions: null,
};

/** 201 (or 200) for an invoice with a fixed network and coin. */
export const RESPONSE_FIXED_EXAMPLE = {
  invoice_id: EXAMPLE_INVOICE_ID,
  order_id: EXAMPLE_ORDER_ID,
  description: null,
  allow_open_amount: false,
  status: "pending",
  payment_url: `${API_BASE_URL}/pay/${EXAMPLE_INVOICE_ID}`,
  expires_at: "2026-11-30T12:30:00.000Z",
  created_at: "2026-11-30T12:00:00.000Z",
  checkout_mode: "fixed",
  base_amount: 50,
  amount_currency: "USD",
  requested_amount: 50,
  payment_instructions: {
    settlement_mode: "router_split",
    payment_family: "evm",
    network: "base",
    network_name: "Base Mainnet",
    chain_id: 8453,
    currency: "USDC",
    token_address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    token_decimals: 6,
    base_amount: 50,
    pay_amount: "50.00",
    pay_amount_units: "50000000",
    fee_percent: 0.5,
    fee_amount: "0.25",
    merchant_amount: "49.75",
    merchant_pay_amount: "49.75",
    fee_pay_amount: "0.25",
    merchant_amount_units: "49750000",
    fee_amount_units: "250000",
    merchant_wallet: EXAMPLE_WALLET,
    treasury_wallet: "",
    router_address: EXAMPLE_ROUTER,
    invoice_bytes32: EXAMPLE_BYTES32,
    solana_reference: null,
    payment_memo: null,
  },
};

/** GET /api/v1/invoices/{id} before the customer has chosen (complete). */
export const STATUS_AWAITING_CHOICE_EXAMPLE = {
  invoice_id: EXAMPLE_INVOICE_ID,
  order_id: EXAMPLE_ORDER_ID,
  description: "Pro plan, annual",
  allow_open_amount: false,
  merchant_name: "Northwind Studio",
  status: "pending",
  checkout_mode: "customer_selects_rail",
  customer_rail: true,
  rail_selected: false,
  customer_choice: { network: null, currency: null },
  base_amount: 50,
  amount_currency: "USD",
  requested_amount: 50,
  network: null,
  currency: null,
  pay_amount: null,
  tx_hash: null,
  paid_at: null,
  expires_at: "2026-11-30T12:30:00.000Z",
  created_at: "2026-11-30T12:00:00.000Z",
};

/** GET /api/v1/invoices/{id} once paid (the fields an integration reads). */
export const STATUS_PAID_EXAMPLE = {
  invoice_id: EXAMPLE_INVOICE_ID,
  order_id: EXAMPLE_ORDER_ID,
  status: "paid",
  checkout_mode: "customer_selects_rail",
  rail_selected: true,
  base_amount: 50,
  amount_currency: "USD",
  requested_amount: 50,
  pay_amount: "50.00",
  currency: "USDC",
  network: "base",
  settlement_mode: "router_split",
  tx_hash: EXAMPLE_TX,
  tx_explorer_url: `https://basescan.org/tx/${EXAMPLE_TX}`,
  payer_wallet: EXAMPLE_PAYER,
  confirmations: 2,
  confirmations_required: 2,
  success_url: "https://shop.example/thank-you",
  paid_at: "2026-11-30T12:04:12.000Z",
  expires_at: "2026-11-30T12:30:00.000Z",
};

/** An invoice.paid webhook body: every key, in the order it is sent. */
export const WEBHOOK_BODY_EXAMPLE = {
  event: "invoice.paid",
  invoice_id: EXAMPLE_INVOICE_ID,
  order_id: EXAMPLE_ORDER_ID,
  merchant_id: "mrc_2b7e41c09d5a8f3e6c10",
  status: "paid",
  base_amount: 50,
  amount_currency: "USD",
  requested_amount: 50,
  pay_amount: "50.00",
  merchant_amount: "49.75",
  fee_amount: "0.25",
  fee_percent: 0.5,
  currency: "USDC",
  network: "base",
  settlement_mode: "router_split",
  merchant_wallet: EXAMPLE_WALLET,
  payer_wallet: EXAMPLE_PAYER,
  tx_hash: EXAMPLE_TX,
  confirmations: 2,
  metadata: { customer_id: "cust_8821" },
  paid_at: "2026-11-30T12:04:12.000Z",
  timestamp: "2026-11-30T12:04:13.000Z",
};

export function prettyJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

export const NODE_WEBHOOK_SAMPLE = `// npm install express; run with node --env-file=.env server.mjs
import crypto from "node:crypto";
import express from "express";

// The full whsec_... value. An HMAC keyed with an empty or wrong value proves
// nothing, so the server refuses to start without the real secret.
const SECRET = process.env.PAYVIFY_WEBHOOK_SECRET ?? "";
if (!SECRET.startsWith("whsec_")) {
  throw new Error("PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_");
}

const app = express();

// The raw body, exactly as sent: declare this route before express.json().
app.post("/payvify/webhook", express.raw({ type: "application/json" }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const expected = Buffer.from("sha256=" + crypto.createHmac("sha256", SECRET).update(raw).digest("hex"));
  const received = Buffer.from(req.get("X-Payvify-Signature") || "", "utf8");
  // Compare bytes, never string lengths: timingSafeEqual throws on buffers of different sizes.
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
    return res.status(401).send("bad signature");
  }

  let event;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    return res.status(400).send("bad json");
  }
  const sentAt = Date.parse(event.timestamp);
  if (!Number.isFinite(sentAt) || Math.abs(Date.now() - sentAt) > 15 * 60 * 1000) {
    return res.status(400).send("stale");
  }
  if (event.test === true) return res.status(200).send("test received"); // Send test webhook
  if (event.status !== "paid") return res.status(200).send("ignored");

  try {
    // Your code: find the order by event.order_id, check that event.invoice_id is the
    // invoice you stored for it and that the amount matches, then mark it paid once.
    await markOrderPaid(event);
  } catch (error) {
    console.error("Payvify webhook", event.invoice_id, error);
    return res.status(500).send("try again"); // Payvify retries the delivery
  }
  res.status(200).send("ok"); // within 8 seconds
});

app.listen(3000);`;

export const PHP_WEBHOOK_SAMPLE = `<?php
// payvify-webhook.php
// The full whsec_... value. PHP-FPM clears the environment by default: pass it with
// env[PAYVIFY_WEBHOOK_SECRET] = whsec_... in the pool file (SetEnv on Apache).
$secret = (string) getenv('PAYVIFY_WEBHOOK_SECRET');
if (strncmp($secret, 'whsec_', 6) !== 0) {
    // Never verify without the real secret: an HMAC keyed with '' can be forged by anyone.
    http_response_code(500);
    exit('webhook secret not configured');
}

$raw      = (string) file_get_contents('php://input');
$expected = 'sha256=' . hash_hmac('sha256', $raw, $secret);
$received = (string) ($_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ?? '');

if (!hash_equals($expected, $received)) {
    http_response_code(401);
    exit('bad signature');
}

$event = json_decode($raw, true);
$sent  = is_array($event) && is_string($event['timestamp'] ?? null) ? strtotime($event['timestamp']) : false;
if ($sent === false || abs(time() - $sent) > 15 * 60) {
    http_response_code(400);
    exit('stale or malformed');
}
if (($event['test'] ?? false) === true) {
    exit('test received'); // Send test webhook: 200, change nothing
}
if (($event['status'] ?? '') === 'paid') {
    // Your code: find the order by $event['order_id'], check that $event['invoice_id']
    // is the invoice you stored for it and that the amount matches, then mark it paid once.
    mark_order_paid($event);
}
http_response_code(200);
echo 'ok';`;

export const PYTHON_WEBHOOK_SAMPLE = `# pip install flask; the same checks work in Django or FastAPI
import hashlib, hmac, json, os
from datetime import datetime, timezone
from flask import Flask, abort, request

# The full whsec_... value. An HMAC keyed with an empty or wrong value proves
# nothing, so the app refuses to start without the real secret.
SECRET = os.environ.get("PAYVIFY_WEBHOOK_SECRET", "")
if not SECRET.startswith("whsec_"):
    raise RuntimeError("PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_")

app = Flask(__name__)

@app.post("/payvify/webhook")
def payvify_webhook():
    raw = request.get_data()  # the raw bytes, before any JSON parsing
    expected = "sha256=" + hmac.new(SECRET.encode(), raw, hashlib.sha256).hexdigest()
    received = request.headers.get("X-Payvify-Signature", "")
    if not hmac.compare_digest(expected.encode(), received.encode()):  # bytes: odd input cannot raise
        abort(401)

    event = json.loads(raw)
    sent = datetime.fromisoformat(event["timestamp"].replace("Z", "+00:00"))
    if abs((datetime.now(timezone.utc) - sent).total_seconds()) > 15 * 60:
        abort(400)
    if event.get("test") is True:
        return "test received", 200  # Send test webhook
    if event["status"] == "paid":
        # Your code: find the order by event["order_id"], check that event["invoice_id"]
        # is the invoice you stored for it and that the amount matches, then mark it paid once.
        mark_order_paid(event)
    return "ok", 200`;

export const NODE_POLL_SAMPLE = `// The fallback when webhooks are blocked: no key needed.
const res = await fetch("${API_BASE_URL}/api/v1/invoices/" + encodeURIComponent(invoiceId));
if (res.ok) {
  const invoice = await res.json();
  if (invoice.status === "paid") {
    // Same checks as the webhook: invoice_id, amount, then mark the order paid once.
  }
}`;

export interface DocsFaq {
  question: string;
  answer: string;
}

export const DOCS_FAQS: readonly DocsFaq[] = [
  {
    question: "How do I authenticate requests to POST /api/v1/invoices?",
    answer:
      "Send the store's API key in the X-Payvify-Key header. It starts with pvf_live_ and is shown in Dashboard > Developers. Call the API from your server only: anyone who has the key can create invoices for your store.",
  },
  {
    question: "What if my firewall blocks Payvify's webhooks?",
    answer:
      "Poll GET /api/v1/invoices/{invoice_id} for the orders that are still waiting. It needs no key, and every request also checks the blockchain for that invoice, so polling alone detects payments. Every Payvify store plugin does this as a fallback.",
  },
  {
    question: "How do I avoid fulfilling an order twice?",
    answer:
      "Deliveries can repeat, and X-Payvify-Delivery changes on every attempt. Store the invoice_id with the order, accept only a webhook whose invoice_id matches it, and change the order only while it is still awaiting payment.",
  },
  {
    question: "Is there a testnet or sandbox?",
    answer:
      "No. payvify.io has no testnet. Test with a real $1 invoice paid in USDC on Base or Solana, where the network fee is under a cent, and use Send test webhook in Dashboard > Developers to exercise your webhook handler without paying. The test goes to the webhook URL saved for the store on that page.",
  },
  {
    question: "What happens if a customer pays less than the amount?",
    answer:
      "An underpayment never matches the invoice. It stays pending and then expires, and nothing is marked paid. The coins that were sent are in your own wallet, so any refund is sent by you.",
  },
];
