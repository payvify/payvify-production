import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NETWORKS_COMMERCIAL_LIST, NETWORKS_COMMERCIAL_DATA } from "../src/lib/commercial/networks-data";
import { ACCEPT_TOKEN_LIST, ACCEPT_TOKENS_DATA } from "../src/lib/commercial/accept-data";
import { SOLUTIONS_INDUSTRY_DATA, SOLUTIONS_INDUSTRY_LIST } from "../src/lib/commercial/solutions-data";
import { COMPARE_PAGES_LIST } from "../src/lib/commercial/compare-data";
import * as apiRef from "../src/lib/commercial/api-reference";
import {
  ALL_SUPPORTED_NETWORKS,
  PRICE_QUOTED_CURRENCIES,
  computeAtomicSplitUnits,
  type NetworkKey,
  type SupportedCurrency,
} from "../src/lib/chain-constants";
import { MAINNET_RAILS } from "../src/lib/rail-controls";
import { CUSTOMER_RAIL_NETWORKS } from "../src/lib/invoice-rail";
import {
  BaseCreateInvoiceSchema,
  CheckoutPausedError,
  METADATA_MAX_CHARS,
  coinPausedMessage,
  invoiceErrorResponse,
  noRailFitsAmount,
  railLimitViolation,
  serializeInvoiceAwaitingRail,
} from "../src/lib/invoices";
import { FeeBalanceDueError } from "../src/lib/fee-ledger";
import { CoinAmountTooSmallError } from "../src/lib/price-feed";
import {
  WEBHOOK_MAX_ATTEMPTS,
  buildInvoiceWebhookPayload,
  webhookRetryBackoffMs,
} from "../src/lib/webhooks";
import type { InvoiceRow, PlatformSettingsRow } from "../src/lib/db";
import { buildSearchTitle } from "../src/lib/schema";
import {
  SETTINGS_TOKENS,
  applySettingsText,
  findSettingsTokens,
  hasSettingsTokens,
  type SettingsTextValues,
} from "../src/lib/settings-text";
import { VERIFY_WEBHOOK as HOME_WEBHOOK_SAMPLE } from "../src/components/home/DeveloperShowcase";
import { MoneyFlowSchematic, SettlementLaneFigure } from "../src/components/home/MoneyFlowSchematic";
import { buildHomeFaqs } from "../src/components/home/home-faqs";
import ApiDocsPage, { dynamic as docsDynamic, generateMetadata as docsMetadata } from "../src/app/docs/page";
import AcceptTokenPage, {
  dynamic as acceptDynamic,
  dynamicParams as acceptDynamicParams,
  generateMetadata as acceptMetadata,
} from "../src/app/accept/[token]/page";
import NetworkProcessorPage, {
  dynamic as networkDynamic,
  dynamicParams as networkDynamicParams,
  generateMetadata as networkMetadata,
} from "../src/app/networks/[chain]/page";
import IndustrySolutionPage, {
  dynamic as solutionDynamic,
  dynamicParams as solutionDynamicParams,
  generateMetadata as solutionMetadata,
} from "../src/app/solutions/[industry]/page";
import ComparePage, {
  dynamic as compareDynamic,
  dynamicParams as compareDynamicParams,
  generateMetadata as compareMetadata,
} from "../src/app/compare/[slug]/page";

// Nothing here may reach a database: the pages read the super admin settings
// from the runtime settings cache, which withFeeLimit fills.
delete process.env.DATABASE_URL;

const ROOT = join(__dirname, "..");

const PLATFORM_ROW: PlatformSettingsRow = {
  id: 1,
  fee_percent: 0.5,
  promo_zero_fee: 0,
  treasury_base: "",
  treasury_polygon: "",
  treasury_arbitrum: "",
  treasury_bsc: "",
  treasury_base_sepolia: "",
  router_base: "",
  router_polygon: "",
  router_arbitrum: "",
  router_bsc: "",
  router_base_sepolia: "",
  updated_at: "2026-11-30T00:00:00.000Z",
};

/**
 * Runs `run` as if the super admin had saved `feeLimitUsd` as the fee balance
 * limit: the runtime settings cache holds it, so getSettingsTextValues() in
 * the pages returns it without a database.
 */
async function withFeeLimit<T>(feeLimitUsd: number, run: () => Promise<T> | T): Promise<T> {
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const saved = globalThis.__payvifyRuntimeConfigCache;
  globalThis.__payvifyRuntimeConfigCache = {
    expiresAt: Date.now() + 60_000,
    data: buildResolvedConfig(PLATFORM_ROW, { fee_balance_limit_usd: feeLimitUsd.toFixed(2) }),
  };
  try {
    return await run();
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
  }
}

/** The values the pages get when the super admin has set a $150 limit (production on 2026-11-30). */
const SETTINGS_150: SettingsTextValues = { feeLimitUsd: 150, feePercent: 0.5 };

/** "$5" or "$5.00" as an amount, not "$50", "$5,000" or "$5.50". */
const LITERAL_FIVE_DOLLARS = /\$5(?:\.00)?(?!\d|,\d|\.\d)/;

/** Words that make a sentence about the fee balance limit. */
const FEE_LIMIT_CONTEXT = /fee balance|\bpause|\blimit\b|\bowed\b/i;

/** Every string inside a value, however deeply nested. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => strings(v, out));
  return out;
}

const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

test("every network page describes a network Payvify actually supports", () => {
  for (const page of NETWORKS_COMMERCIAL_LIST) {
    assert.ok(page.internalChainKey in ALL_SUPPORTED_NETWORKS, `${page.slug}: unknown chain ${page.internalChainKey}`);
    assert.ok(page.faqs.length >= 3, `${page.slug}: too few FAQs`);
    assert.ok(page.idealUseCases.length >= 3, `${page.slug}: too few use cases`);
    const net = ALL_SUPPORTED_NETWORKS[page.internalChainKey];
    assert.equal(page.specs.confirmationsRequired, net.confirmationsRequired, `${page.slug}: default confirmations`);
    if (typeof page.specs.chainId === "number" && net.family === "evm") {
      assert.equal(page.specs.chainId, net.chainId, `${page.slug}: chain id`);
    }
  }
  for (const key of ["tron", "litecoin", "dogecoin"] as const) {
    assert.ok(NETWORKS_COMMERCIAL_LIST.some((p) => p.internalChainKey === key), `no page for ${key}`);
  }
  // One page per network a customer can pay on.
  assert.deepEqual(
    [...new Set(NETWORKS_COMMERCIAL_LIST.map((p) => p.internalChainKey))].sort(),
    [...CUSTOMER_RAIL_NETWORKS].sort()
  );
});

test("each EVM network page lists its native coin among the tokens", () => {
  const natives: Record<string, string> = { base: "ETH", polygon: "POL", arbitrum: "ETH", bsc: "BNB" };
  for (const page of NETWORKS_COMMERCIAL_LIST) {
    const coin = natives[page.internalChainKey];
    if (!coin) continue;
    assert.ok(page.specs.supportedTokens.some((t) => t.startsWith(coin)), `${page.slug}: ${coin} missing from supported tokens`);
  }
});

test("every coin page links only to network pages that exist", () => {
  for (const coin of ACCEPT_TOKEN_LIST) {
    for (const row of coin.supportedNetworks) {
      if (row.chainSlug) {
        assert.ok(row.chainSlug in NETWORKS_COMMERCIAL_DATA, `${coin.slug}: links to missing /networks/${row.chainSlug}`);
      }
    }
  }
  for (const symbol of ["TRX", "LTC", "DOGE"]) {
    assert.ok(ACCEPT_TOKEN_LIST.some((c) => c.symbol === symbol), `no coin page for ${symbol}`);
    assert.ok((PRICE_QUOTED_CURRENCIES as readonly string[]).includes(symbol), `${symbol} is not priced`);
  }
  assert.ok(
    ACCEPT_TOKEN_LIST.find((c) => c.slug === "usdt")?.supportedNetworks.some((r) => r.chainSlug === "tron"),
    "the USDT page does not list TRON"
  );
});

test("there is a coin page for every coin, listing exactly the networks that accept it", () => {
  const coins = new Set<SupportedCurrency>(MAINNET_RAILS.map((r) => r.currency));
  assert.equal(coins.size, 11);
  for (const symbol of coins) {
    const page = ACCEPT_TOKEN_LIST.find((c) => c.symbol === symbol);
    assert.ok(page, `no /accept page for ${symbol}`);
    assert.equal(page.slug, symbol.toLowerCase());
    const expected = MAINNET_RAILS.filter((r) => r.currency === symbol)
      .map((r) => r.network)
      .sort();
    const listed = page.supportedNetworks
      .map((row) => {
        assert.ok(row.chainSlug, `${page.slug}: ${row.network} has no network page link`);
        return NETWORKS_COMMERCIAL_DATA[row.chainSlug as keyof typeof NETWORKS_COMMERCIAL_DATA].internalChainKey as NetworkKey;
      })
      .sort();
    assert.deepEqual(listed, expected, `${page.slug}: networks on the page differ from the networks that accept ${symbol}`);
    for (const row of page.supportedNetworks) {
      const key = NETWORKS_COMMERCIAL_DATA[row.chainSlug as keyof typeof NETWORKS_COMMERCIAL_DATA].internalChainKey;
      const asset = ALL_SUPPORTED_NETWORKS[key].assets[symbol];
      assert.ok(asset, `${page.slug}: ${symbol} is not an asset of ${key}`);
      assert.equal(row.decimals, asset.decimals, `${page.slug}: decimals on ${key}`);
    }
  }
});

test("the ETH, POL and BNB pages say how native coins are paid and charged", () => {
  for (const slug of ["eth", "pol", "bnb"] as const) {
    const page = ACCEPT_TOKENS_DATA[slug];
    const text = strings(page).join(" ");
    assert.ok((PRICE_QUOTED_CURRENCIES as readonly string[]).includes(page.symbol), `${slug}: not a priced coin`);
    assert.match(text, /fee balance/, `${slug}: the fee balance is not explained`);
    assert.match(text, /transaction hash/, `${slug}: matching by transaction hash is not explained`);
    assert.ok(text.includes(SETTINGS_TOKENS.feeLimit), `${slug}: the fee balance limit ({{fee_limit}}) is not mentioned`);
    assert.doesNotMatch(text, /split (on-chain|by PayvifyRouter)|router splits/i, `${slug}: native coins are never split`);
    for (const row of page.supportedNetworks) assert.match(row.contractNote, /^Native /);
  }
});

test("titles and descriptions of the network and coin pages fit search results", () => {
  const pages = [...NETWORKS_COMMERCIAL_LIST, ...ACCEPT_TOKEN_LIST];
  const slugs = new Set<string>();
  for (const p of pages) {
    const key = `${"symbol" in p ? "accept" : "networks"}/${p.slug}`;
    assert.ok(!slugs.has(key), `duplicate ${key}`);
    slugs.add(key);
    // Measured as rendered (settings tokens such as {{fee_percent}} at the values the text was written with).
    const description = applySettingsText(p.metaDescription);
    assert.ok(description.length >= 70 && description.length <= 155, `${key}: description is ${description.length} characters`);
    assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(p.heroTitle + p.metaDescription), `${key}: emoji`);
  }
  // Longer descriptions are cut with an ellipsis by clampDescription.
  for (const s of SOLUTIONS_INDUSTRY_LIST) {
    const description = applySettingsText(s.metaDescription);
    assert.ok(description.length <= 155, `solutions/${s.slug}: description is ${description.length} characters`);
  }
});

test("the typed pages suggest no testnet and use the WooCommerce plugin's real webhook address", () => {
  const all = strings([NETWORKS_COMMERCIAL_LIST, ACCEPT_TOKEN_LIST, SOLUTIONS_INDUSTRY_LIST, COMPARE_PAGES_LIST]);
  for (const text of all) {
    assert.doesNotMatch(text, /Sepolia|faucet|sandbox|simulator|Simulate Testnet/i, `testnet wording: ${text.slice(0, 80)}`);
    // The only mentions of a testnet say there is none, or describe address validation.
    for (const m of text.matchAll(/testnet/gi)) {
      const around = text.slice(Math.max(0, m.index! - 4), m.index! + 16).toLowerCase();
      assert.ok(/no testnet|testnet strings/.test(around), `testnet suggestion: ${text.slice(0, 80)}`);
    }
    assert.doesNotMatch(text, /wc_gateway_payvify/, `wrong webhook address: ${text.slice(0, 80)}`);
    assert.doesNotMatch(text, /Download payvify-woocommerce\.php/, `the plugin download is a zip: ${text.slice(0, 80)}`);
    assert.doesNotMatch(text, /\baudited\b/i, `the router is not audited: ${text.slice(0, 80)}`);
    assert.ok(!EMOJI.test(text), `emoji: ${text.slice(0, 40)}`);
  }
  const woo = strings(SOLUTIONS_INDUSTRY_DATA.woocommerce).join(" ");
  assert.match(woo, /\?wc-api=wc_payvify_gateway/);
  assert.match(woo, /USD or EUR|US dollars or euros/);
  assert.match(woo, /payvify-woocommerce\.zip/);
});

// --- The API reference (/docs) against the code that implements the API ----

const SAMPLE_INVOICE = {
  id: "inv_0123456789abcdef0123",
  merchant_id: "mrc_test",
  order_id: "ORDER-1",
  base_amount: 50,
  amount_currency: "USD",
  requested_amount: 50,
  pay_amount: "50.00",
  pay_amount_units: "50000000",
  fee_percent: 0.5,
  fee_amount: "0.25",
  merchant_amount: "49.75",
  currency: "USDC",
  network: "base",
  settlement_mode: "router_split",
  merchant_wallet: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  payer_wallet: "0xcccccccccccccccccccccccccccccccccccccccc",
  tx_hash: `0x${"a".repeat(64)}`,
  confirmations: 2,
  metadata_json: JSON.stringify({ customer_id: "cust_1" }),
  status: "paid",
  paid_at: "2026-11-30T12:04:12.000Z",
  expires_at: "2026-11-30T12:30:00.000Z",
  created_at: "2026-11-30T12:00:00.000Z",
  description: null,
  allow_open_amount: 0,
  rail_network_filter: null,
  rail_currency_filter: null,
} as unknown as InvoiceRow;

test("the documented request fields are exactly the fields the API reads", () => {
  const documented = apiRef.CREATE_INVOICE_FIELDS.map((f) => f.name).sort();
  const schema = Object.keys(BaseCreateInvoiceSchema.shape).sort();
  assert.deepEqual(documented, schema);
  assert.equal(apiRef.METADATA_LIMIT_CHARS, METADATA_MAX_CHARS);
  for (const f of apiRef.CREATE_INVOICE_FIELDS) assert.ok(f.description.length > 40, `${f.name}: description too short`);
});

test("the documented webhook body has every key the dispatcher sends, in order", () => {
  const sent = Object.keys(buildInvoiceWebhookPayload(SAMPLE_INVOICE, "2026-11-30T12:04:13.000Z"));
  assert.deepEqual(apiRef.WEBHOOK_BODY_FIELDS.map((f) => f.name), sent);
  assert.deepEqual(Object.keys(apiRef.WEBHOOK_BODY_EXAMPLE), sent);
  assert.ok(sent.includes("amount_currency") && sent.includes("requested_amount"));
  const headers = apiRef.WEBHOOK_HEADERS.map((h) => h.name);
  for (const h of ["X-Payvify-Signature", "X-Payvify-Event", "X-Payvify-Delivery"]) assert.ok(headers.includes(h), `${h} not documented`);
});

test("the documented status shape before a choice is the one the API returns", () => {
  const awaiting = serializeInvoiceAwaitingRail(
    { ...SAMPLE_INVOICE, status: "pending", paid_at: null } as unknown as InvoiceRow,
    "Northwind Studio"
  );
  assert.deepEqual(Object.keys(apiRef.STATUS_AWAITING_CHOICE_EXAMPLE), Object.keys(awaiting));
  assert.deepEqual(
    apiRef.INVOICE_STATUSES.map((s) => s.status),
    ["pending", "confirming", "paid", "expired"]
  );
});

test("the network and coin table is the 22 pairs customers can pay with", () => {
  const rows = apiRef.apiRailRows();
  assert.equal(rows.length, 22);
  assert.deepEqual(
    rows.map((r) => `${r.network}:${r.currency}`),
    MAINNET_RAILS.map((r) => r.key)
  );
  for (const r of rows) {
    if (["bitcoin", "litecoin", "dogecoin", "tron"].includes(r.network) || ["ETH", "POL", "BNB"].includes(r.currency)) {
      assert.equal(r.feeCollection, "Fee balance", `${r.network}:${r.currency}`);
    }
  }
});

test("the documented error codes are the ones the API answers with", () => {
  const documented = new Set(apiRef.API_ERRORS.map((e) => `${e.status}:${e.code}`));
  for (const code of apiRef.CHECKOUT_PAUSED_CODES) {
    const res = invoiceErrorResponse(new CheckoutPausedError("paused", code), "x");
    assert.equal(res.status, 503);
    assert.equal(res.body.code, code);
    assert.ok(documented.has(`503:${code}`), `${code} not documented`);
  }
  for (const code of apiRef.REFUSAL_CODES) {
    const res = invoiceErrorResponse(Object.assign(new Error("refused"), { code }), "x");
    assert.equal(res.status, 400);
    assert.equal(res.body.code, code);
    assert.ok(documented.has(`400:${code}`), `${code} not documented`);
  }
  for (const status of [400, 401, 403, 429, 500, 503]) {
    assert.ok(apiRef.API_ERRORS.some((e) => e.status === status), `HTTP ${status} not documented`);
  }
});

test("each refusal code is documented with the HTTP status the API answers for the real error", () => {
  const documented = new Map(apiRef.API_ERRORS.filter((e) => e.code).map((e) => [e.code, e.status]));
  const below = railLimitViolation({ amountUsd: 1, minUsd: 5, maxUsd: 100, currency: "USDC", networkName: "Base Mainnet" });
  const above = railLimitViolation({ amountUsd: 500, minUsd: 5, maxUsd: 100, currency: "USDT", networkName: "Polygon Mainnet" });
  assert.ok(below && above);
  // The errors the invoice code itself throws, not look-alikes.
  const cases: Array<[string, unknown]> = [
    ["COIN_PAUSED", new CheckoutPausedError(coinPausedMessage("USDC", "Base Mainnet"), "COIN_PAUSED")],
    ["AMOUNT_BELOW_RAIL_MINIMUM", below],
    ["AMOUNT_ABOVE_RAIL_MAXIMUM", above],
    ["AMOUNT_OUTSIDE_RAIL_LIMITS", noRailFitsAmount([below, above])],
    ["AMOUNT_BELOW_COIN_MINIMUM", new CoinAmountTooSmallError("DOGE", 0.2)],
    ["FEE_BALANCE_DUE", new FeeBalanceDueError("Bitcoin payments are paused for this store.")],
  ];
  for (const [code, err] of cases) {
    const res = invoiceErrorResponse(err, "x");
    assert.equal(res.body.code, code, `${code} is not sent as the code`);
    assert.ok(documented.has(code), `${code} is missing from /docs`);
    assert.equal(documented.get(code), res.status, `/docs gives ${code} HTTP ${documented.get(code)}, the API answers ${res.status}`);
  }
});

/** The visible text of a server-rendered page, one line per element. */
function pageText(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

test("/docs: an open invoice comes back with 200 only when the whole request matches", async () => {
  assert.deepEqual(
    [...apiRef.IDEMPOTENCY_MATCH_FIELDS],
    ["order_id", "amount", "amount_currency", "network", "currency", "callback_url", "success_url", "description", "metadata"]
  );
  const fields = new Set(Object.keys(BaseCreateInvoiceSchema.shape));
  for (const f of apiRef.IDEMPOTENCY_MATCH_FIELDS) assert.ok(fields.has(f), `${f} is not a request field`);
  const text = pageText(renderToStaticMarkup(await withFeeLimit(150, () => ApiDocsPage())));
  assert.match(
    text,
    /returned with HTTP 200 instead of a second one being created, but only when the whole request matches it: the same order_id, amount, amount_currency, network, currency, callback_url, success_url, description and metadata\./
  );
  assert.match(text, /a change to any of those fields/);
  // The other facts this round changed on the page.
  assert.match(text, /EURC on Base goes through PayvifyRouter only when the contract lists the EURC token/);
  assert.match(text, /Refuse to verify without the secret/);
  assert.match(text, /Send test webhook there to exercise your handler without paying: the test goes to the saved URL/);
  for (const code of ["COIN_PAUSED", "AMOUNT_BELOW_RAIL_MINIMUM", "AMOUNT_ABOVE_RAIL_MAXIMUM", "AMOUNT_OUTSIDE_RAIL_LIMITS", "AMOUNT_BELOW_COIN_MINIMUM", "FEE_BALANCE_DUE"]) {
    assert.ok(text.includes(code), `${code} is not shown on /docs`);
  }
});

test("/docs: the fee balance limit is the one set in the super admin, and can be set per account", async () => {
  const html = renderToStaticMarkup(await withFeeLimit(150, () => ApiDocsPage()));
  const text = pageText(html);
  assert.match(text, /When the balance reaches its limit, \$150 by default, those coins pause until you pay it in USDC or USDT/);
  assert.match(text, /Payvify can set a different limit for your account; the dashboard always shows the limit that applies to you\./);
  assert.match(text, /it pauses with those coins when the balance reaches its limit\./);
  assert.doesNotMatch(text, LITERAL_FIVE_DOLLARS, "the page still says $5");
  assert.ok(!html.includes("{{"), "a raw token reached /docs");
  const due = apiRef.API_ERRORS.find((e) => e.code === "FEE_BALANCE_DUE");
  assert.ok(due);
  assert.match(due.when, /reached its limit \(\{\{fee_limit\}\} by default; Payvify can set a different limit for your account/);
  assert.match(text, /reached its limit \(\$150 by default; Payvify can set a different limit for your account/);
  // A later change shows on the next request.
  const later = pageText(renderToStaticMarkup(await withFeeLimit(40, () => ApiDocsPage())));
  assert.match(later, /When the balance reaches its limit, \$40 by default/);
  assert.match(later, /reached its limit \(\$40 by default;/);
  const meta = await withFeeLimit(150, () => docsMetadata());
  assert.ok(!JSON.stringify(meta).includes("{{"));
});

// --- Webhook verification samples on /docs and the homepage -----------------

/** A check that the secret starts with whsec_, in any language the samples use. */
const SECRET_PREFIX_GUARD =
  /\.startsWith\("whsec_"\)|\.startswith\("whsec_"\)|\.start_with\?\("whsec_"\)|strncmp\(\$\w+, 'whsec_', 6\)|str_starts_with\(\$\w+, 'whsec_'\)|strings\.HasPrefix\(\w+, "whsec_"\)/;
/** Where a sample computes the HMAC. */
const HMAC_CALL = /createHmac\(|hash_hmac\(|hmac\.new\(|OpenSSL::HMAC|hmac\.New\(/;

function assertGuardsSecret(code: string, label: string): void {
  const hmac = HMAC_CALL.exec(code);
  assert.ok(hmac, `${label}: no HMAC computation found`);
  const guard = SECRET_PREFIX_GUARD.exec(code);
  assert.ok(guard, `${label}: never checks that the secret starts with whsec_`);
  assert.ok(guard.index < hmac.index, `${label}: the secret is checked only after the HMAC is computed`);
}

test("every webhook sample on /docs and the homepage refuses to verify without a whsec_ secret", () => {
  const samples: Record<string, string> = {
    "/docs Node.js": apiRef.NODE_WEBHOOK_SAMPLE,
    "/docs PHP": apiRef.PHP_WEBHOOK_SAMPLE,
    "/docs Python": apiRef.PYTHON_WEBHOOK_SAMPLE,
    "homepage Node.js": HOME_WEBHOOK_SAMPLE,
  };
  for (const [label, code] of Object.entries(samples)) assertGuardsSecret(code, label);
  // PHP-FPM clears the environment by default (getenv() then returns false).
  assert.match(apiRef.PHP_WEBHOOK_SAMPLE, /env\[PAYVIFY_WEBHOOK_SECRET\]/);
  assert.match(apiRef.PHP_WEBHOOK_SAMPLE, /http_response_code\(500\)/);
  // Python: bytes on both sides, so a non-ASCII header cannot raise TypeError.
  assert.match(apiRef.PYTHON_WEBHOOK_SAMPLE, /compare_digest\(expected\.encode\(\), received\.encode\(\)\)/);
  // Node: the lengths compared are those of the buffers given to timingSafeEqual.
  for (const code of [apiRef.NODE_WEBHOOK_SAMPLE, HOME_WEBHOOK_SAMPLE]) {
    assert.doesNotMatch(code, /timingSafeEqual\(Buffer\.from\(/);
    assert.match(code, /timingSafeEqual\(received, expected\)/);
  }
});

const SECRET_ENV = "PAYVIFY_WEBHOOK_SECRET";

/** Runs `run` with PAYVIFY_WEBHOOK_SECRET set to `value` (deleted when undefined), then restores it. */
async function withSecret<T>(value: string | undefined, run: () => Promise<T>): Promise<T> {
  const before = process.env[SECRET_ENV];
  if (value === undefined) delete process.env[SECRET_ENV];
  else process.env[SECRET_ENV] = value;
  try {
    return await run();
  } finally {
    if (before === undefined) delete process.env[SECRET_ENV];
    else process.env[SECRET_ENV] = before;
  }
}

/** Evaluates a JavaScript sample as a fresh ES module. */
function importSample(code: string): Promise<Record<string, unknown>> {
  const source = `// ${crypto.randomUUID()}\n${code}`;
  return import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
}

function signBody(secret: string, body: string): string {
  return "sha256=" + crypto.createHmac("sha256", secret).update(body).digest("hex");
}

/** A header as long as a real signature in characters, but longer in bytes. */
const NON_ASCII_SIGNATURE = "sha256=é" + "a".repeat(63);

function webhookBody(extra: Record<string, unknown>): string {
  return JSON.stringify({ event: "invoice.paid", invoice_id: "inv_0123456789abcdef0123", status: "paid", timestamp: new Date().toISOString(), ...extra });
}

interface FakeResponse {
  statusCode: number;
  body: unknown;
  status(code: number): FakeResponse;
  send(body: unknown): FakeResponse;
}
type ExpressHandler = (req: { body: unknown; get(name: string): string | undefined }, res: FakeResponse) => unknown;

/** Loads the /docs Express sample with a stand-in for express; returns its webhook handler. */
async function loadDocsNodeSample(): Promise<ExpressHandler> {
  const importLine = 'import express from "express";';
  assert.ok(apiRef.NODE_WEBHOOK_SAMPLE.includes(importLine));
  const routes: ExpressHandler[] = [];
  const app = {
    post: (_path: string, ...handlers: ExpressHandler[]) => void routes.push(handlers[handlers.length - 1]),
    use: () => undefined,
    listen: () => undefined,
  };
  (globalThis as Record<string, unknown>).__payvifyFakeExpress = Object.assign(() => app, { raw: () => () => undefined, json: () => () => undefined });
  await importSample(apiRef.NODE_WEBHOOK_SAMPLE.replace(importLine, "const express = globalThis.__payvifyFakeExpress;"));
  assert.equal(routes.length, 1, "the sample registers one webhook route");
  return routes[0];
}

async function callExpress(handler: ExpressHandler, body: unknown, signature: string | undefined): Promise<FakeResponse> {
  const res: FakeResponse = {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    send(sent) {
      this.body = sent;
      return this;
    },
  };
  await handler({ body, get: (name) => (name.toLowerCase() === "x-payvify-signature" ? signature : undefined) }, res);
  return res;
}

test("the /docs Node.js sample refuses to start without the secret and answers 401, never throws, on odd signatures", async () => {
  for (const missing of [undefined, "", "not-a-webhook-secret"]) {
    await withSecret(missing, async () => {
      await assert.rejects(loadDocsNodeSample(), /PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_/);
    });
  }

  const secret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
  const paid: unknown[] = [];
  const globals = globalThis as Record<string, unknown>;
  globals.markOrderPaid = async (event: unknown) => void paid.push(event);
  try {
    const handler = await withSecret(secret, loadDocsNodeSample);
    const body = webhookBody({});
    // Signed with an empty key, the forgery that a missing secret used to accept.
    assert.equal((await callExpress(handler, Buffer.from(body), signBody("", body))).statusCode, 401);
    assert.equal((await callExpress(handler, Buffer.from(body), NON_ASCII_SIGNATURE)).statusCode, 401);
    assert.equal((await callExpress(handler, Buffer.from(body), "sha256=abc")).statusCode, 401);
    assert.equal((await callExpress(handler, Buffer.from(body), undefined)).statusCode, 401);
    // express.raw leaves {} when the Content-Type is not JSON.
    assert.equal((await callExpress(handler, {}, signBody(secret, body))).statusCode, 401);
    assert.equal(paid.length, 0);

    const testBody = webhookBody({ test: true });
    const testRes = await callExpress(handler, Buffer.from(testBody), signBody(secret, testBody));
    assert.equal(testRes.statusCode, 200);
    assert.equal(testRes.body, "test received");
    assert.equal(paid.length, 0);

    const ok = await callExpress(handler, Buffer.from(body), signBody(secret, body));
    assert.equal(ok.statusCode, 200);
    assert.equal(paid.length, 1);

    // A failure in the merchant's code answers 500 (Payvify retries) instead of an unhandled rejection.
    globals.markOrderPaid = async () => {
      throw new Error("database down");
    };
    const consoleError = console.error;
    console.error = () => undefined;
    try {
      assert.equal((await callExpress(handler, Buffer.from(body), signBody(secret, body))).statusCode, 500);
    } finally {
      console.error = consoleError;
    }
  } finally {
    delete globals.markOrderPaid;
    delete globals.__payvifyFakeExpress;
  }
});

test("the homepage sample answers 500 without the secret and 401, never throws, on odd signatures", async () => {
  const mod = await importSample(HOME_WEBHOOK_SAMPLE);
  const POST = mod.POST as (request: Request) => Promise<Response>;
  const request = (body: string, signature?: string) =>
    new Request("https://shop.example/payvify/webhook", {
      method: "POST",
      headers: signature === undefined ? {} : { "x-payvify-signature": signature },
      body,
    });
  const body = webhookBody({});

  for (const missing of [undefined, "", "not-a-webhook-secret"]) {
    const res = await withSecret(missing, () => POST(request(body, signBody("", body))));
    assert.equal(res.status, 500, `secret ${JSON.stringify(missing)}`);
  }

  const secret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
  await withSecret(secret, async () => {
    assert.equal((await POST(request(body, signBody("", body)))).status, 401);
    assert.equal((await POST(request(body, NON_ASCII_SIGNATURE))).status, 401);
    assert.equal((await POST(request(body, "sha256=abc"))).status, 401);
    assert.equal((await POST(request(body))).status, 401);
    const ok = await POST(request(body, signBody(secret, body)));
    assert.equal(ok.status, 200);
    assert.equal(await ok.text(), "ok");
  });
});

test("the documented retry schedule and limits match the dispatcher", () => {
  assert.equal(apiRef.WEBHOOK_TOTAL_ATTEMPTS, WEBHOOK_MAX_ATTEMPTS);
  apiRef.WEBHOOK_RETRY_WAITS_MINUTES.forEach((minutes, i) => {
    assert.equal(webhookRetryBackoffMs(i + 1), minutes * 60_000, `wait after attempt ${i + 1}`);
  });
  assert.equal(apiRef.WEBHOOK_RETRY_WAITS_MINUTES.length, WEBHOOK_MAX_ATTEMPTS - 1);
  const limits = apiRef.RATE_LIMITS.map((r) => `${r.endpoint} ${r.limit}`).join("\n");
  assert.match(limits, /POST \/api\/v1\/invoices 120 per minute/);
  assert.match(limits, /GET \/api\/v1\/invoices\/\{invoice_id\} 180 per minute/);
});

test("the examples use the real formats and add up", () => {
  const ids = [
    apiRef.RESPONSE_FIXED_EXAMPLE.invoice_id,
    apiRef.RESPONSE_CUSTOMER_CHOICE_EXAMPLE.invoice_id,
    apiRef.STATUS_PAID_EXAMPLE.invoice_id,
    apiRef.WEBHOOK_BODY_EXAMPLE.invoice_id,
  ];
  for (const id of ids) assert.match(id, apiRef.EXAMPLE_INVOICE_ID_FORMAT);
  assert.ok(apiRef.RESPONSE_FIXED_EXAMPLE.payment_url.endsWith(`/pay/${apiRef.RESPONSE_FIXED_EXAMPLE.invoice_id}`));
  assert.match(apiRef.WEBHOOK_BODY_EXAMPLE.tx_hash, /^0x[0-9a-f]{64}$/);
  assert.match(apiRef.WEBHOOK_BODY_EXAMPLE.merchant_wallet, /^0x[0-9a-f]{40}$/);
  assert.match(apiRef.WEBHOOK_BODY_EXAMPLE.payer_wallet, /^0x[0-9a-f]{40}$/);
  assert.match(apiRef.WEBHOOK_BODY_EXAMPLE.merchant_id, /^mrc_[0-9a-f]{20}$/);
  const p = apiRef.RESPONSE_FIXED_EXAMPLE.payment_instructions;
  const split = computeAtomicSplitUnits(BigInt(p.pay_amount_units), p.fee_percent);
  assert.equal(split.merchantUnits.toString(), p.merchant_amount_units);
  assert.equal(split.feeUnits.toString(), p.fee_amount_units);
  assert.equal(p.token_address, ALL_SUPPORTED_NETWORKS.base.assets.USDC?.address);
  assert.equal(p.token_decimals, ALL_SUPPORTED_NETWORKS.base.assets.USDC?.decimals);
  for (const offered of apiRef.RESPONSE_CUSTOMER_CHOICE_EXAMPLE.customer_choice.offered) {
    assert.ok(MAINNET_RAILS.some((r) => r.network === offered.network && r.currency === offered.currency));
  }
});

test("the reference page text fits search results and makes no false claims", () => {
  // Measured as rendered: the description quotes the coin and network counts as settings tokens.
  const docsDescription = applySettingsText(apiRef.DOCS_META_DESCRIPTION);
  assert.ok(docsDescription.length >= 110 && docsDescription.length <= 155, `${docsDescription.length} characters`);
  assert.ok(buildSearchTitle(apiRef.DOCS_META_TITLE).length <= 60);
  assert.equal(apiRef.DOCS_UPDATED_AT, "2026-11-30");
  const text = strings([
    apiRef.CREATE_INVOICE_FIELDS,
    apiRef.WEBHOOK_BODY_FIELDS,
    apiRef.WEBHOOK_HEADERS,
    apiRef.INVOICE_STATUSES,
    apiRef.API_ERRORS,
    apiRef.RATE_LIMITS,
    apiRef.DOCS_FAQS,
  ]);
  for (const t of text) {
    assert.ok(!EMOJI.test(t), `emoji: ${t.slice(0, 40)}`);
    assert.doesNotMatch(t, /\baudited\b|Sepolia|sandbox account/i, t.slice(0, 80));
  }
  assert.ok(apiRef.DOCS_FAQS.some((f) => /no testnet/.test(f.answer)));
  for (const sample of [apiRef.NODE_WEBHOOK_SAMPLE, apiRef.PHP_WEBHOOK_SAMPLE, apiRef.PYTHON_WEBHOOK_SAMPLE]) {
    assert.match(sample, /sha256=/);
    assert.match(sample, /15 \* 60/);
    assert.match(sample, /test/);
    assert.doesNotMatch(sample, /pvf_live_[0-9a-f]{8}|whsec_[0-9a-f]{8}/, "a real-looking secret in a sample");
  }
});

// --- The fee balance limit follows the super admin setting ({{fee_limit}}) --

/** The text of a server-rendered page, one line per element (unlike pageText, elements never run together). */
function pageLines(html: string): string {
  return html
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, "\n")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

/** Fails when a sentence of `text` states the fee balance limit as $5 (example prices such as a $5 tip are fine). */
function assertNoFixedFeeLimit(text: string, where: string): number {
  let examples = 0;
  for (const sentence of text.split(/\n+|(?<=[.!?])\s+/)) {
    if (!LITERAL_FIVE_DOLLARS.test(sentence)) continue;
    examples++;
    assert.doesNotMatch(sentence, FEE_LIMIT_CONTEXT, `${where}: "${sentence.slice(0, 120)}" states the fee balance limit as $5; write {{fee_limit}}`);
  }
  return examples;
}

/** The FAQ answers of a page's FAQPage structured data. */
function faqAnswersOf(html: string): string[] {
  const match = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, "no JSON-LD");
  const graph = JSON.parse(match![1])["@graph"] as Array<{ "@type": string; mainEntity?: Array<{ acceptedAnswer: { text: string } }> }>;
  return (graph.find((n) => n["@type"] === "FAQPage")?.mainEntity ?? []).map((q) => q.acceptedAnswer.text);
}

test("the commercial pages and the API reference write the fee balance limit as {{fee_limit}}, never as $5", () => {
  const data = {
    networks: NETWORKS_COMMERCIAL_LIST,
    accept: ACCEPT_TOKEN_LIST,
    solutions: SOLUTIONS_INDUSTRY_LIST,
    compare: COMPARE_PAGES_LIST,
    api: [
      apiRef.CREATE_INVOICE_FIELDS,
      apiRef.WEBHOOK_BODY_FIELDS,
      apiRef.WEBHOOK_HEADERS,
      apiRef.INVOICE_STATUSES,
      apiRef.API_ERRORS,
      apiRef.RATE_LIMITS,
      apiRef.DOCS_FAQS,
      apiRef.DOCS_META_TITLE,
      apiRef.DOCS_META_DESCRIPTION,
    ],
  };
  let tokens = 0;
  let examples = 0;
  for (const text of strings(data)) {
    tokens += text.split(SETTINGS_TOKENS.feeLimit).length - 1;
    examples += assertNoFixedFeeLimit(text, "data");
    assert.doesNotMatch(text, /\b5 dollars\b|\bfive dollars\b/i);
    for (const m of text.matchAll(/\{\{([^}]*)\}\}/g)) assert.ok(hasSettingsTokens(m[0]), `unknown token ${m[0]}`);
  }
  // ETH, POL, BNB and TRX coin pages, the TRON and Litecoin network pages, and FEE_BALANCE_DUE on /docs.
  assert.ok(tokens >= 7, `${tokens} {{fee_limit}} tokens`);
  // The example prices ($5 API credits, a $5 tip, a $5.00 order) are prices, not the limit, and stay.
  assert.ok(examples >= 5, `${examples} example prices of $5`);
  // The meta titles and descriptions may quote settings ({{fee_percent}}): generateMetadata renders
  // them with the current values, and no token is left after rendering. (llms.txt never prints an
  // /accept meta description: every coin page has its own line there, see tests/seo.test.ts.)
  for (const page of [...NETWORKS_COMMERCIAL_LIST, ...ACCEPT_TOKEN_LIST, ...SOLUTIONS_INDUSTRY_LIST, ...COMPARE_PAGES_LIST]) {
    const rendered = applySettingsText(`${page.metaTitle}\n${page.metaDescription}`, SETTINGS_150);
    assert.deepEqual(findSettingsTokens(rendered), [], `${page.slug}: a token left in the search title or description`);
  }
});

test("coin and network pages show the limit set in the super admin: text, diagram and structured data", async () => {
  for (const coin of ACCEPT_TOKEN_LIST) {
    const html = renderToStaticMarkup(
      await withFeeLimit(150, () => AcceptTokenPage({ params: Promise.resolve({ token: coin.slug }) }))
    );
    assert.ok(!html.includes("{{"), `/accept/${coin.slug}: a raw token reached the page`);
    assertNoFixedFeeLimit(pageLines(html),`/accept/${coin.slug}`);
    const meta = await withFeeLimit(150, () => acceptMetadata({ params: Promise.resolve({ token: coin.slug }) }));
    assert.ok(!JSON.stringify(meta).includes("{{"), `/accept/${coin.slug}: metadata`);
  }
  const btc = renderToStaticMarkup(await withFeeLimit(150, () => AcceptTokenPage({ params: Promise.resolve({ token: "btc" }) })));
  assert.match(pageText(btc), /At \$150, Bitcoin payments pause until you pay the balance in USDC or USDT\./);
  assert.ok(btc.includes("At $150 these methods pause"), "the diagram names the limit");
  assert.ok(btc.includes("which pauses these methods when it reaches 150 dollars."), "the diagram's label names the limit");
  const eth = renderToStaticMarkup(await withFeeLimit(150, () => AcceptTokenPage({ params: Promise.resolve({ token: "eth" }) })));
  assert.match(pageText(eth), /When the balance reaches \$150, ETH payments and the other coins whose fee goes on the balance pause/);
  assert.ok(faqAnswersOf(eth).some((a) => a.includes("When the balance reaches $150, ETH payments")), "/accept/eth FAQ structured data");
  const trx = renderToStaticMarkup(await withFeeLimit(150, () => AcceptTokenPage({ params: Promise.resolve({ token: "trx" }) })));
  assert.ok(faqAnswersOf(trx).some((a) => a.endsWith("TRON payments pause if the balance reaches $150.")), "/accept/trx FAQ structured data");

  for (const network of NETWORKS_COMMERCIAL_LIST) {
    const html = renderToStaticMarkup(
      await withFeeLimit(150, () => NetworkProcessorPage({ params: Promise.resolve({ chain: network.slug }) }))
    );
    assert.ok(!html.includes("{{"), `/networks/${network.slug}: a raw token reached the page`);
    assertNoFixedFeeLimit(pageLines(html),`/networks/${network.slug}`);
    const meta = await withFeeLimit(150, () => networkMetadata({ params: Promise.resolve({ chain: network.slug }) }));
    assert.ok(!JSON.stringify(meta).includes("{{"), `/networks/${network.slug}: metadata`);
  }
  const tron = renderToStaticMarkup(await withFeeLimit(150, () => NetworkProcessorPage({ params: Promise.resolve({ chain: "tron" }) })));
  assert.match(pageText(tron), /When the balance reaches \$150, TRON Mainnet payments pause until you pay it in USDC or USDT from your dashboard/);
  assert.ok(faqAnswersOf(tron).some((a) => a.includes("When the balance reaches $150, TRON payments pause")), "/networks/tron FAQ structured data");
  const ltc = renderToStaticMarkup(await withFeeLimit(150, () => NetworkProcessorPage({ params: Promise.resolve({ chain: "litecoin" }) })));
  assert.ok(faqAnswersOf(ltc).some((a) => a.includes("Litecoin payments pause if the balance reaches $150 and resume")));

  // A change in the super admin shows on the next request.
  const later = renderToStaticMarkup(await withFeeLimit(1000, () => NetworkProcessorPage({ params: Promise.resolve({ chain: "bitcoin" }) })));
  assert.match(pageText(later), /When the balance reaches \$1,000, Bitcoin Mainnet payments pause/);
  assert.ok(later.includes("At $1,000 these methods pause"));
});

test("solution and comparison pages pass their text through the settings and keep their example prices", async () => {
  for (const s of SOLUTIONS_INDUSTRY_LIST) {
    const html = renderToStaticMarkup(
      await withFeeLimit(150, () => IndustrySolutionPage({ params: Promise.resolve({ industry: s.slug }) }))
    );
    assert.ok(!html.includes("{{"), `/solutions/${s.slug}: a raw token reached the page`);
    assertNoFixedFeeLimit(pageLines(html),`/solutions/${s.slug}`);
    const meta = await withFeeLimit(150, () => solutionMetadata({ params: Promise.resolve({ industry: s.slug }) }));
    assert.ok(!JSON.stringify(meta).includes("{{"));
  }
  for (const c of COMPARE_PAGES_LIST) {
    const html = renderToStaticMarkup(await withFeeLimit(150, () => ComparePage({ params: Promise.resolve({ slug: c.slug }) })));
    assert.ok(!html.includes("{{"), `/compare/${c.slug}: a raw token reached the page`);
    assertNoFixedFeeLimit(pageLines(html),`/compare/${c.slug}`);
    const meta = await withFeeLimit(150, () => compareMetadata({ params: Promise.resolve({ slug: c.slug }) }));
    assert.ok(!JSON.stringify(meta).includes("{{"));
  }
  const creators = renderToStaticMarkup(
    await withFeeLimit(150, () => IndustrySolutionPage({ params: Promise.resolve({ industry: "creators" }) }))
  );
  assert.ok(pageText(creators).includes("Are $5 micro-tips viable with Payvify?"), "an example price is not the limit");
});

test("the home page FAQ and money-flow diagrams show the limit set in the super admin", () => {
  const faqs = buildHomeFaqs(0.5, SETTINGS_150);
  const fee = faqs.find((f) => f.question === "How does Payvify collect its fee on Bitcoin, Litecoin, Dogecoin and TRON?");
  assert.ok(fee);
  assert.match(fee.answer, /the 0\.5% is added to your fee balance, which your dashboard shows at all times\. When it reaches \$150, payments on these networks/);
  for (const f of faqs) {
    assert.ok(!f.question.includes("{{") && !f.answer.includes("{{"), `home FAQ "${f.question}": a raw token`);
    assertNoFixedFeeLimit(f.answer, `home FAQ "${f.question}"`);
  }
  const other = buildHomeFaqs(1, { feeLimitUsd: 25, feePercent: 1 }).find((f) => f.question === fee.question);
  assert.match(other!.answer, /the 1% is added to your fee balance[^.]*\. When it reaches \$25,/);

  const html = renderToStaticMarkup(createElement(MoneyFlowSchematic, { feePercent: 0.5, feeLimitUsd: 150 }));
  const text = pageText(html);
  assert.match(text, /When the balance reaches \$150, these payment methods pause until you pay it from your dashboard/);
  assert.ok(html.includes("At $150 these methods pause"), "the diagram names the limit");
  assert.ok(html.includes("which pauses these methods when it reaches 150 dollars."), "the diagram's label names the limit");
  assert.doesNotMatch(html, /\$5\.00|5 dollars|reaches \$5\b/);

  const lane = renderToStaticMarkup(createElement(SettlementLaneFigure, { kind: "direct", coin: "LTC", feePercent: 0.5, feeLimitUsd: 12.5 }));
  assert.ok(lane.includes("At $12.50 these methods pause") && lane.includes("when it reaches 12.50 dollars."));
});

test("pages that quote the super admin settings render on each request, so no build reads the database", () => {
  // getSettingsTextValues() reads the live database (and may run its bootstrap):
  // force-dynamic keeps that out of `next build`, and the page current.
  for (const [page, value] of Object.entries({
    "/docs": docsDynamic,
    "/accept/[token]": acceptDynamic,
    "/networks/[chain]": networkDynamic,
    "/solutions/[industry]": solutionDynamic,
    "/compare/[slug]": compareDynamic,
  })) {
    assert.equal(value, "force-dynamic", `${page} must be force-dynamic`);
  }
  // Unknown slugs are still answered with 404.
  for (const value of [acceptDynamicParams, networkDynamicParams, solutionDynamicParams, compareDynamicParams]) assert.equal(value, false);
  for (const file of ["page.tsx", join("about", "page.tsx")]) {
    assert.match(readFileSync(join(ROOT, "src", "app", file), "utf8"), /export const dynamic = "force-dynamic";/, file);
  }
});

test("the home and about pages read the limit from the super admin settings", () => {
  // Both pages also read the database (fee, latest posts), so their wiring is checked in the source.
  const home = readFileSync(join(ROOT, "src", "app", "page.tsx"), "utf8");
  assert.match(home, /getSettingsTextValues\(\)/);
  assert.match(home, /buildHomeFaqs\(activeFee, settingsText\)/);
  assert.match(home, /<MoneyFlowSchematic feePercent=\{activeFee\} feeLimitUsd=\{settingsText\.feeLimitUsd\} \/>/);
  // Stored posts may carry tokens once the content corrections run.
  // Every text field of the latest posts (title, description, category, author) is replaced.
  assert.match(home, /applySettingsTextDeep\(\{ \.\.\.post \}, settingsText\)/);
  const about = readFileSync(join(ROOT, "src", "app", "about", "page.tsx"), "utf8");
  assert.match(about, /getSettingsTextValues\(\)/);
  assert.match(about, /When that balance reaches \{\{fee_limit\}\}, those payment methods pause/);
  assert.match(about, /applySettingsText\(DIRECT_SETTLEMENT_TEXT, settingsText\)/);
  for (const [name, source] of [["home", home], ["about", about]] as const) {
    assertNoFixedFeeLimit(source, `src/app/${name === "home" ? "" : "about/"}page.tsx`);
  }
});
