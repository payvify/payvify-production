import { test, describe } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  PAYMENT_LINK_NOTE_MAX,
  PUBLIC_PAY_FAILURE_MESSAGE,
  buildPaymentLink,
  canonicalPaymentLinkString,
  formatPaymentLinkAmountParam,
  normalizePaymentLinkAmount,
  normalizePaymentLinkCoin,
  normalizePaymentLinkNote,
  normalizePaymentLinkValues,
  publicPayErrorResponse,
  readPaymentLinkQuery,
  signPaymentLink,
  verifyPaymentLink,
} from "../src/lib/payment-links";
import { MAINNET_RAILS } from "../src/lib/rail-controls";
import {
  CheckoutPausedError,
  coinPausedMessage,
  noRailFitsAmount,
  railLimitViolation,
} from "../src/lib/invoices";
import { FeeBalanceDueError, feeBalanceDueMessage } from "../src/lib/fee-ledger";
import { CoinAmountTooSmallError, PriceFeedUnavailableError } from "../src/lib/price-feed";
import {
  INVOICE_LINK_SUBMIT_LABEL,
  PAYMENT_LINK_CHANGED_MESSAGE,
  RAIL_LABELS,
  buildPayButtonHtml,
  escapeHtml,
  formatLinkAmount,
  formatMinutes,
  formatUtcDateTime,
  payButtonLabel,
  paymentPageOrigin,
  railLabel,
} from "../src/components/dashboard/links/link-format";
import { PaymentLinkBuilder } from "../src/components/dashboard/links/PaymentLinkBuilder";
import {
  buildMonthlySummary,
  buildStatement,
  centsToDecimal,
  formatCents,
  formatShare,
  listRecentMonths,
  monthBounds,
  monthLabel,
  monthsBounds,
  parseStatementMonth,
  shiftMonth,
  statementPaymentsCsv,
  toCents,
  type StatementGroupRow,
} from "../src/components/dashboard/reports/statement-model";
import {
  formatBytes,
  groupIntegrations,
  isPublishedIntegration,
} from "../src/components/dashboard/integrations/integration-groups";
import type { IntegrationPageEntry } from "../src/lib/integrations/types";

const env = process.env as Record<string, string | undefined>;
// A fixed master key so the expected HMAC can be computed independently.
const TEST_MASTER_KEY = "11".repeat(32);
env.MASTER_ENCRYPTION_KEY = TEST_MASTER_KEY;

/** The spec, written out a second time: HKDF-SHA256 subkey, HMAC-SHA256, base64url. */
function referenceSignature(canonical: string, masterHex = TEST_MASTER_KEY): string {
  const key = Buffer.from(
    crypto.hkdfSync(
      "sha256",
      Buffer.from(masterHex, "hex"),
      Buffer.from("payvify-subkey-salt-v1"),
      Buffer.from("payvify-payment-link-v1"),
      32
    )
  );
  return crypto.createHmac("sha256", key).update(canonical, "utf8").digest("base64url");
}

function queryOf(url: string): Record<string, string> {
  const parsed = new URL(url);
  const out: Record<string, string> = {};
  parsed.searchParams.forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

describe("payment link signatures", () => {
  test("the canonical string follows the contract exactly", () => {
    assert.equal(
      canonicalPaymentLinkString({
        username: "@Alice",
        amount: 49,
        currency: "USD",
        note: "Logo design",
        coin: "solana:USDC",
      }),
      "v1|alice|49.00|USD|Logo design|solana:USDC"
    );
    assert.equal(
      canonicalPaymentLinkString({ username: "bob", amount: "12.5", currency: "eur" }),
      "v1|bob|12.50|EUR||"
    );
    assert.throws(() => canonicalPaymentLinkString({ username: "bob", amount: null }));
  });

  test("the signature is HMAC-SHA256 over the canonical string with the derived key", () => {
    const params = { username: "Alice", amount: 49, currency: "USD", note: "Logo design", coin: "solana:USDC" };
    const sig = signPaymentLink(params);
    assert.match(sig, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(sig, referenceSignature("v1|alice|49.00|USD|Logo design|solana:USDC"));
  });

  test("a locked link verifies with the values it carries", () => {
    const url = buildPaymentLink({
      baseUrl: "https://payvify.io/",
      username: "Alice",
      amount: 49,
      currency: "USD",
      note: "Logo design",
      coin: "solana:USDC",
      locked: true,
    });
    assert.ok(url.startsWith("https://payvify.io/@Alice?"));
    const q = queryOf(url);
    assert.equal(q.amount, "49");
    assert.equal(q.cur, "USD");
    assert.equal(q.note, "Logo design");
    assert.equal(q.coin, "solana:USDC");
    assert.match(q.sig, /^[A-Za-z0-9_-]{43}$/);
    // Readable URL: %20 for spaces, a plain colon in the coin.
    assert.ok(url.includes("note=Logo%20design"));
    assert.ok(url.includes("coin=solana:USDC"));

    const read = readPaymentLinkQuery(q);
    assert.equal(read.sig, q.sig);
    assert.equal(
      verifyPaymentLink({ username: "alice", ...read.values, sig: read.sig }),
      true
    );
    // Formatting differences of the same values still verify.
    assert.equal(
      verifyPaymentLink({ username: "ALICE", amount: "49.00", currency: "usd", note: "  Logo   design ", coin: "SOLANA:usdc", sig: q.sig }),
      true
    );
  });

  test("changing any signed value breaks the signature", () => {
    const base = { username: "alice", amount: 49, currency: "USD", note: "Logo design", coin: "solana:USDC" };
    const sig = signPaymentLink(base);
    assert.equal(verifyPaymentLink({ ...base, sig }), true);
    assert.equal(verifyPaymentLink({ ...base, amount: 4.9, sig }), false);
    assert.equal(verifyPaymentLink({ ...base, amount: 49.01, sig }), false);
    assert.equal(verifyPaymentLink({ ...base, currency: "EUR", sig }), false);
    assert.equal(verifyPaymentLink({ ...base, note: "Logo design!", sig }), false);
    assert.equal(verifyPaymentLink({ ...base, note: "", sig }), false);
    assert.equal(verifyPaymentLink({ ...base, coin: "base:USDC", sig }), false);
    assert.equal(verifyPaymentLink({ ...base, coin: "", sig }), false);
    assert.equal(verifyPaymentLink({ ...base, username: "mallory", sig }), false);
    assert.equal(verifyPaymentLink({ ...base, amount: null, sig }), false);
  });

  test("malformed signatures are refused without throwing", () => {
    const base = { username: "alice", amount: 10 };
    const sig = signPaymentLink(base);
    assert.equal(verifyPaymentLink({ ...base, sig: "" }), false);
    assert.equal(verifyPaymentLink({ ...base, sig: sig.slice(0, 42) }), false);
    assert.equal(verifyPaymentLink({ ...base, sig: `${sig}A` }), false);
    assert.equal(verifyPaymentLink({ ...base, sig: `${sig.slice(0, 42)}+` }), false);
    assert.equal(verifyPaymentLink({ ...base, sig: 12345 }), false);
    assert.equal(verifyPaymentLink({ ...base, sig: null }), false);
    // Another valid-looking signature (one character changed).
    const flipped = sig.slice(0, -1) + (sig.endsWith("A") ? "B" : "A");
    assert.equal(verifyPaymentLink({ ...base, sig: flipped }), false);
    assert.equal(verifyPaymentLink({ username: "", amount: 10, sig }), false);
  });

  test("a different master key gives a different signature", () => {
    const params = { username: "alice", amount: 10, currency: "USD" };
    const first = signPaymentLink(params);
    env.MASTER_ENCRYPTION_KEY = "22".repeat(32);
    try {
      const second = signPaymentLink(params);
      assert.notEqual(first, second);
      assert.equal(verifyPaymentLink({ ...params, sig: first }), false);
      assert.equal(second, referenceSignature("v1|alice|10.00|USD||", "22".repeat(32)));
    } finally {
      env.MASTER_ENCRYPTION_KEY = TEST_MASTER_KEY;
    }
    assert.equal(verifyPaymentLink({ ...params, sig: first }), true);
  });

  test("an editable link carries no signature; a locked one needs an amount", () => {
    const url = buildPaymentLink({
      baseUrl: "https://payvify.io",
      username: "alice",
      amount: 25.5,
      currency: "EUR",
      note: "Tip",
      locked: false,
    });
    const q = queryOf(url);
    assert.equal(q.sig, undefined);
    assert.equal(q.amount, "25.50");
    assert.equal(q.cur, "EUR");
    assert.equal(
      buildPaymentLink({ baseUrl: "https://payvify.io", username: "alice", locked: false }),
      "https://payvify.io/@alice"
    );
    assert.equal(
      buildPaymentLink({ baseUrl: "https://payvify.io", username: "alice", currency: "EUR", locked: false }),
      "https://payvify.io/@alice?cur=EUR"
    );
    assert.throws(() =>
      buildPaymentLink({ baseUrl: "https://payvify.io", username: "alice", locked: true })
    );
    assert.throws(() =>
      buildPaymentLink({ baseUrl: "https://payvify.io", username: "", amount: 5, locked: true })
    );
  });

  test("unicode usernames are encoded in the path and lower-cased in the signature", () => {
    const url = buildPaymentLink({
      baseUrl: "https://payvify.io",
      username: "Jürgen",
      amount: 5,
      locked: true,
    });
    assert.ok(url.startsWith("https://payvify.io/@J%C3%BCrgen?"));
    const q = queryOf(url);
    assert.equal(
      verifyPaymentLink({ username: "jürgen", amount: q.amount, currency: q.cur, sig: q.sig }),
      true
    );
  });

  test("the message for a changed link is the one in the contract", () => {
    assert.equal(
      PAYMENT_LINK_CHANGED_MESSAGE,
      "This payment link was changed. Ask the seller for a new link."
    );
  });
});

describe("locked links are described truthfully to the merchant", () => {
  const builderHtml = () =>
    renderToStaticMarkup(
      createElement(PaymentLinkBuilder, {
        username: "alice",
        storeName: "Shop",
        rails: [{ key: "base:USDC", network: "base", label: "USDC on Base", available: true, reason: null }],
      })
    );

  test("the builder never says the payment page refuses a change, and says what to check", () => {
    // The builder opens with the amount locked, so its hint is the locked one.
    const html = builderHtml();
    assert.doesNotMatch(html, /refuses any change/i);
    assert.match(html, /cannot stop anyone from opening your page without it and paying a different amount/);
    assert.match(html, /check the amount of each payment in Payments/);
    assert.match(html, /&quot;amount_locked&quot;: true/);
  });

  test("the links page makes no such claim either", () => {
    const page = readFileSync(new URL("../src/app/dashboard/links/page.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(page, /refuses any change/i);
    assert.doesNotMatch(page, /Locked by a signature/);
    assert.match(page, /check the amount of each payment in/);
  });

  test("an invoice records whether it came through a locked link", () => {
    const meta = (extra: Record<string, unknown>) =>
      JSON.stringify({ source: "public_freelancer_profile", freelancer_username: "alice", payer_note: "Logo", ...extra });
    assert.equal(paymentPageOrigin(meta({ amount_locked: true })), "locked_link");
    assert.equal(paymentPageOrigin(meta({ amount_locked: false })), "payment_page");
    // Older public-page invoices have no amount_locked: locked links did not exist yet.
    assert.equal(paymentPageOrigin(meta({})), "payment_page");
    // Only a real boolean counts.
    assert.equal(paymentPageOrigin(meta({ amount_locked: "true" })), "payment_page");
    assert.equal(paymentPageOrigin(meta({ amount_locked: 1 })), "payment_page");
    // Anything else is not a public-page payment.
    assert.equal(paymentPageOrigin(JSON.stringify({ source: "woocommerce", amount_locked: true })), null);
    assert.equal(paymentPageOrigin(JSON.stringify([1, 2])), null);
    assert.equal(paymentPageOrigin("{broken"), null);
    assert.equal(paymentPageOrigin(""), null);
    assert.equal(paymentPageOrigin(null), null);
    assert.equal(paymentPageOrigin(undefined), null);
  });

  test("the invoice link generator is never labelled a payment link", () => {
    assert.equal(INVOICE_LINK_SUBMIT_LABEL, "Create invoice link");
    const generator = readFileSync(
      new URL("../src/components/dashboard/links/InvoiceLinkGenerator.tsx", import.meta.url),
      "utf8"
    );
    assert.doesNotMatch(generator, /submitLabel \|\| dict\.dashboard\.createPaymentLinkBtn/);
    const workspace = readFileSync(new URL("../src/components/FreelancerWorkspace.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(workspace, /\{dict\.dashboard\.quickGeneratorTitle\}|\{dict\.dashboard\.quickGeneratorSubtitle\}/);
    assert.doesNotMatch(workspace, />\s*Payment Link\s*</);
    assert.match(workspace, /submitLabel=\{INVOICE_LINK_SUBMIT_LABEL\}/);
    assert.match(workspace, /href=\{`\/dashboard\/payments\/\$\{encodeURIComponent\(inv\.id\)\}`\}/);
    // The net figure is after every fee, and says so.
    assert.doesNotMatch(workspace, /Direct to self-custody wallet/);
    assert.match(workspace, /Net after every Payvify fee/);
  });
});

describe("public pay API errors", () => {
  const internal = (err: unknown) => {
    const res = publicPayErrorResponse(err, { username: "alice", coinChosen: true });
    assert.equal(res.status, 500);
    assert.equal(res.internal, true);
    assert.deepEqual(res.body, { error: PUBLIC_PAY_FAILURE_MESSAGE });
    return res;
  };

  test("database and network failures never reach the payer", () => {
    const pg = (code: string, message: string) =>
      Object.assign(new Error(message), { code, severity: "ERROR" });
    internal(pg("23505", 'duplicate key value violates unique constraint "idx_invoices_open_amount_unique"'));
    internal(pg("28P01", 'password authentication failed for user "postgres.abcdefghij"'));
    internal(pg("57014", "canceling statement due to statement timeout"));
    internal(
      Object.assign(new Error("getaddrinfo ENOTFOUND db.example.internal"), {
        code: "ENOTFOUND",
        syscall: "getaddrinfo",
        errno: -3008,
      })
    );
    // pg-pool and driver errors that carry no code at all.
    internal(new Error("timeout exceeded when trying to connect"));
    internal(new Error("Connection terminated unexpectedly"));
    internal(new Error("Failed to read back created invoice."));
    internal("a thrown string");
    internal(undefined);
    // A code alone is not enough: only Payvify's own error objects are trusted.
    internal({ code: "COIN_PAUSED", message: "USDC on Base is paused" });
  });

  test("platform pauses keep their text and code, as a 503", () => {
    const paused = publicPayErrorResponse(
      new CheckoutPausedError(coinPausedMessage("USDC", "Base"), "COIN_PAUSED"),
      { username: "alice", coinChosen: true }
    );
    assert.deepEqual(paused, {
      status: 503,
      body: { error: "USDC on Base is paused by the platform. Choose another coin.", code: "COIN_PAUSED" },
      internal: false,
    });
    const price = publicPayErrorResponse(
      new CheckoutPausedError(new PriceFeedUnavailableError("BTC").message, "PRICE_UNAVAILABLE")
    );
    assert.equal(price.status, 503);
    assert.equal(price.body.code, "PRICE_UNAVAILABLE");
    assert.match(price.body.error, /Live BTC\/USD price is temporarily unavailable/);
    // An empty maintenance message still tells the payer something.
    const maintenance = publicPayErrorResponse(new CheckoutPausedError("", "CHECKOUT_PAUSED"));
    assert.equal(maintenance.status, 503);
    assert.equal(maintenance.body.code, "CHECKOUT_PAUSED");
    assert.ok(maintenance.body.error.length > 10);
  });

  test("amount refusals keep their text and machine-readable code", () => {
    const below = railLimitViolation({ amountUsd: 1, minUsd: 5, maxUsd: 100, currency: "BTC", networkName: "Bitcoin" });
    assert.ok(below);
    assert.deepEqual(publicPayErrorResponse(below), {
      status: 400,
      body: { error: "This amount is below the $5.00 minimum for BTC on Bitcoin.", code: "AMOUNT_BELOW_RAIL_MINIMUM" },
      internal: false,
    });
    const none = noRailFitsAmount([
      railLimitViolation({ amountUsd: 1e6, minUsd: 1, maxUsd: 10, currency: "USDC", networkName: "Base" })!,
      railLimitViolation({ amountUsd: 1e6, minUsd: 1, maxUsd: 10, currency: "USDT", networkName: "Base" })!,
    ]);
    assert.equal(publicPayErrorResponse(none).body.code, "AMOUNT_ABOVE_RAIL_MAXIMUM");
    const tooSmall = publicPayErrorResponse(new CoinAmountTooSmallError("DOGE", 0.2));
    assert.equal(tooSmall.status, 400);
    assert.equal(tooSmall.body.code, "AMOUNT_BELOW_COIN_MINIMUM");
    assert.match(tooSmall.body.error, /too small to pay in DOGE/);
  });

  test("the seller's fee balance and setup are never shown to the payer", () => {
    const due = new FeeBalanceDueError(feeBalanceDueMessage({ network: "bitcoin", balanceUsd: 7.12 }));
    const chosen = publicPayErrorResponse(due, { username: "alice", coinChosen: true });
    assert.deepEqual(chosen, {
      status: 400,
      body: { error: "@alice cannot take payments in this coin right now. Choose another coin.", code: "FEE_BALANCE_DUE" },
      internal: false,
    });
    assert.doesNotMatch(JSON.stringify(chosen), /7\.12|fee balance/i);
    const anyCoin = publicPayErrorResponse(due, { username: "alice", coinChosen: false });
    assert.equal(anyCoin.body.error, "@alice cannot receive payments here right now. Ask them for another way to pay.");

    for (const message of [
      "Merchant store does not have a valid Bitcoin Payout Address (bc1q / bc1p / 1 / 3) configured yet. Add your Bitcoin address in Store Settings.",
      "This store has no payout address on a network that is open right now. Add one in Store Settings.",
      "No network or coin can be offered for this invoice right now.",
      "Testnet invoices are disabled in current configuration.",
    ]) {
      const res = publicPayErrorResponse(new Error(message), { username: "alice", coinChosen: false });
      assert.equal(res.status, 400, message);
      assert.equal(res.internal, false);
      assert.doesNotMatch(res.body.error, /Store Settings|Testnet|payout address/i);
      assert.match(res.body.error, /^@alice cannot /);
    }
    // Without a known account the message names nobody.
    assert.match(publicPayErrorResponse(due).body.error, /^This seller cannot /);
  });

  test("refusals written for payers pass through unchanged", () => {
    for (const message of [
      "Minimum invoice amount is $0.50.",
      "Maximum single invoice amount is $1,000,000.",
      "Too many open invoices ask for this amount on this payout address right now. Try again in a few minutes, or change the amount or the coin.",
    ]) {
      assert.deepEqual(publicPayErrorResponse(new Error(message)), {
        status: 400,
        body: { error: message },
        internal: false,
      });
    }
    // Prefixes are not enough: the whole message must have the known shape.
    internal(new Error("Minimum invoice amount is $0.50. Also: connection to 10.0.0.5 refused"));
  });

  test("every message the mapper recognises is still written by invoices.ts", () => {
    // If invoice creation rewords one of these, the public route would answer 500: update both together.
    const source = readFileSync(new URL("../src/lib/invoices.ts", import.meta.url), "utf8");
    for (const fragment of [
      "Minimum invoice amount is $",
      "Maximum single invoice amount is $",
      "Too many open invoices ask for this amount on this payout address right now.",
      "Merchant store does not have a valid ",
      "This store has no payout address on a network that is open right now.",
      "No network or coin can be offered for this invoice right now.",
      "Testnet invoices are disabled",
    ]) {
      assert.ok(source.includes(fragment), `invoices.ts no longer contains "${fragment}"`);
    }
  });
});

describe("payment link values", () => {
  test("amounts are positive, at most 10,000,000, rounded to cents", () => {
    assert.equal(normalizePaymentLinkAmount(49), 49);
    assert.equal(normalizePaymentLinkAmount("49"), 49);
    assert.equal(normalizePaymentLinkAmount("49.5"), 49.5);
    assert.equal(normalizePaymentLinkAmount(" 49.50 "), 49.5);
    assert.equal(normalizePaymentLinkAmount(0.1 + 0.2), 0.3);
    assert.equal(normalizePaymentLinkAmount(10_000_000), 10_000_000);
    for (const bad of [0, -1, 0.004, 10_000_000.01, NaN, Infinity, "abc", "1e3", "49.999", "-5", "", "49,50", null, undefined, {}]) {
      assert.equal(normalizePaymentLinkAmount(bad), null, String(bad));
    }
    assert.equal(formatPaymentLinkAmountParam(49), "49");
    assert.equal(formatPaymentLinkAmountParam(49.5), "49.50");
    assert.equal(formatPaymentLinkAmountParam(0.05), "0.05");
  });

  test("coins must be one of the 22 mainnet rails", () => {
    assert.equal(normalizePaymentLinkCoin("solana:USDC"), "solana:USDC");
    assert.equal(normalizePaymentLinkCoin(" Tron:usdt "), "tron:USDT");
    for (const bad of ["", "any", "ANY", "base_sepolia:USDC", "bitcoin:USDC", "solana", "solana:USDC:x", "x:y", 5, null]) {
      assert.equal(normalizePaymentLinkCoin(bad), "", String(bad));
    }
    assert.equal(MAINNET_RAILS.length, 22);
    for (const rail of MAINNET_RAILS) assert.equal(normalizePaymentLinkCoin(rail.key), rail.key);
  });

  test("notes become one clean line of at most 180 characters, idempotently", () => {
    assert.equal(normalizePaymentLinkNote("  Logo\n\tdesign  "), "Logo design");
    assert.equal(normalizePaymentLinkNote("<b>Invoice</b> 204"), "bInvoice/b 204");
    assert.equal(normalizePaymentLinkNote("pay\u{202E}me\u{200B} now"), "payme now");
    assert.equal(normalizePaymentLinkNote(42), "");
    const long = "a ".repeat(200);
    const cut = normalizePaymentLinkNote(long);
    assert.ok(Array.from(cut).length <= PAYMENT_LINK_NOTE_MAX);
    assert.equal(cut, cut.trim());
    // Cutting never leaves half of a character made of two UTF-16 units.
    // MATHEMATICAL BOLD CAPITAL A: one character, two UTF-16 units.
    const astral = "\u{1D400}".repeat(200);
    const cutAstral = normalizePaymentLinkNote(astral);
    assert.equal(Array.from(cutAstral).length, PAYMENT_LINK_NOTE_MAX);
    // encodeURIComponent throws on half a surrogate pair.
    assert.equal(encodeURIComponent(cutAstral).length > 0, true);
    for (const sample of [long, astral, "  x  y ", "e\u{301}t\u{E9}", "\u0000a\u0007b\u007f"]) {
      const once = normalizePaymentLinkNote(sample);
      assert.equal(normalizePaymentLinkNote(once), once, JSON.stringify(sample));
    }
    // NFC: the decomposed and composed forms sign the same way.
    assert.equal(normalizePaymentLinkNote("Cafe\u{301}"), normalizePaymentLinkNote("Caf\u{E9}"));
  });

  test("a long note survives the round trip through the URL", () => {
    const note = `Invoice 204 | ${"x".repeat(170)} & more`;
    const url = buildPaymentLink({ baseUrl: "https://payvify.io", username: "alice", amount: 1, note, locked: true });
    const q = queryOf(url);
    const read = readPaymentLinkQuery(q);
    assert.equal(verifyPaymentLink({ username: "alice", ...read.values, sig: read.sig }), true);
    assert.equal(read.values.note, normalizePaymentLinkNote(note));
  });

  test("query values are read defensively", () => {
    const read = readPaymentLinkQuery({
      amount: ["12", "99"],
      cur: "EUR",
      note: "x".repeat(2000),
      coin: "bitcoin:BTC",
      sig: undefined,
    });
    assert.equal(read.values.amount, 12);
    assert.equal(read.values.currency, "EUR");
    assert.equal(read.values.note, "");
    assert.equal(read.values.coin, "bitcoin:BTC");
    assert.equal(read.sig, "");
    assert.equal(read.hasParams, true);
    assert.equal(readPaymentLinkQuery({}).hasParams, false);
    assert.equal(readPaymentLinkQuery(null).values.currency, "USD");
    assert.deepEqual(normalizePaymentLinkValues({}), { amount: null, currency: "USD", note: "", coin: "" });
  });
});

describe("link formatting", () => {
  test("every mainnet rail has a label", () => {
    for (const rail of MAINNET_RAILS) {
      assert.ok(RAIL_LABELS[rail.key], `missing label for ${rail.key}`);
      assert.equal(railLabel(rail.key), RAIL_LABELS[rail.key]);
    }
    assert.equal(railLabel(""), "Any coin");
  });

  test("the pay button is self-contained, escaped and accessible", () => {
    const url = 'https://payvify.io/@alice?amount=49&cur=USD&note=a%22b&sig=abc';
    const html = buildPayButtonHtml({ url, label: 'Pay <script>alert("x")</script>' });
    assert.ok(html.startsWith("<a href=\"https://payvify.io/@alice?amount=49&amp;cur=USD"));
    assert.ok(html.includes('target="_blank"'));
    assert.ok(html.includes('rel="noopener"'));
    assert.ok(html.includes('aria-label="Pay &lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; (opens in a new tab)"'));
    assert.ok(html.includes("style=\""));
    assert.ok(!html.includes("<script"));
    assert.ok(html.includes("&lt;script&gt;"));
    assert.ok(!/class=|<style|<link|javascript:/i.test(html));
    assert.equal((html.match(/<a /g) || []).length, 1);
    assert.ok(html.endsWith("</a>"));
    assert.equal(escapeHtml(`<&>"'`), "&lt;&amp;&gt;&quot;&#39;");
    assert.equal(buildPayButtonHtml({ url: "https://x.test", label: "  " }).includes(">Pay with crypto</a>"), true);
  });

  test("labels and dates read well", () => {
    assert.equal(payButtonLabel({ amount: 49, currency: "USD" }), "Pay $49.00 with crypto");
    assert.equal(payButtonLabel({ amount: 1234.5, currency: "EUR" }), "Pay €1,234.50 with crypto");
    assert.equal(payButtonLabel({ amount: null }), "Pay with crypto");
    assert.equal(formatLinkAmount(-3, "USD"), "-$3.00");
    assert.equal(formatUtcDateTime("2026-11-30T14:05:09.000Z"), "30 Nov 2026, 14:05 UTC");
    assert.equal(formatUtcDateTime("not a date"), "not a date");
    assert.equal(formatUtcDateTime(null), "");
    assert.equal(formatMinutes(30), "30 minutes");
    assert.equal(formatMinutes(1), "1 minute");
    assert.equal(formatMinutes(60), "1 hour");
    assert.equal(formatMinutes(90), "1 hour 30 minutes");
    assert.equal(formatMinutes(1440), "24 hours");
  });
});

describe("monthly statements", () => {
  const now = new Date("2026-11-30T12:00:00Z");

  test("months: the last 24, parsed strictly, with UTC bounds", () => {
    const months = listRecentMonths(now, 24);
    assert.equal(months.length, 24);
    assert.equal(months[0], "2026-11");
    assert.equal(months[23], "2024-12");
    assert.equal(parseStatementMonth("2026-11", now), "2026-11");
    assert.equal(parseStatementMonth("2024-12", now), "2024-12");
    for (const bad of ["2024-11", "2026-12", "2026-1", "2026-13", "26-11", "", null, 202611]) {
      assert.equal(parseStatementMonth(bad, now), null, String(bad));
    }
    assert.equal(shiftMonth("2026-01", -1), "2025-12");
    assert.equal(shiftMonth("2026-12", 1), "2027-01");
    assert.deepEqual(monthBounds("2026-12"), { start: "2026-12-01", end: "2027-01-01" });
    assert.deepEqual(monthsBounds(["2026-11", "2025-12", "2026-03"]), { start: "2025-12-01", end: "2026-12-01" });
    assert.equal(monthLabel("2026-02"), "February 2026");
    // A paid_at in the last millisecond of the month is inside, the next month's first is not.
    const { start, end } = monthBounds("2026-11");
    assert.ok("2026-11-30T23:59:59.999Z" >= start && "2026-11-30T23:59:59.999Z" < end);
    assert.ok(!("2026-12-01T00:00:00.000Z" < end));
    assert.ok("2026-11-01T00:00:00.000Z" >= start);
  });

  const rows: StatementGroupRow[] = [
    { day: "2026-11-02", network: "base", currency: "USDC", n: 2, gross: "100.00", on_chain: "0.50", accrual: "0", surcharge: "0.50" },
    { day: "2026-11-02", network: "bitcoin", currency: "BTC", n: 1, gross: "250.10", on_chain: "0", accrual: "1.25", surcharge: "0" },
    { day: "2026-11-15", network: "base", currency: "USDC", n: 1, gross: "0.29", on_chain: "0.00", accrual: "0.00", surcharge: "0.00" },
    { day: "2026-11-15", network: "tron", currency: "USDT", n: 3, gross: 60, on_chain: null, accrual: "0.30", surcharge: "0.30" },
  ];

  test("a statement adds up: totals, coins and days agree to the cent", () => {
    const s = buildStatement("2026-11", rows);
    assert.equal(s.label, "November 2026");
    assert.equal(s.totals.count, 7);
    assert.equal(s.totals.grossCents, 41039);
    assert.equal(s.totals.onChainFeeCents, 50);
    assert.equal(s.totals.accrualCents, 155);
    assert.equal(s.totals.surchargeCents, 80);
    assert.equal(s.totals.feesCents, 285);
    assert.equal(s.totals.receivedCents, 41039 - 50);
    assert.equal(s.totals.netCents, 41039 - 285);
    const sum = (list: Array<{ grossCents: number; feesCents: number; netCents: number; count: number }>) =>
      list.reduce(
        (acc, l) => ({ g: acc.g + l.grossCents, f: acc.f + l.feesCents, n: acc.n + l.netCents, c: acc.c + l.count }),
        { g: 0, f: 0, n: 0, c: 0 }
      );
    for (const list of [s.byRail, s.byDay]) {
      const t = sum(list);
      assert.deepEqual(t, { g: s.totals.grossCents, f: s.totals.feesCents, n: s.totals.netCents, c: s.totals.count });
    }
    // Largest gross first, shares add up to one.
    assert.equal(s.byRail[0].network, "bitcoin");
    assert.equal(s.byRail.find((r) => r.network === "base")?.count, 3);
    assert.ok(Math.abs(s.byRail.reduce((a, r) => a + r.share, 0) - 1) < 1e-9);
    assert.deepEqual(s.byDay.map((d) => d.day), ["2026-11-02", "2026-11-15"]);
  });

  test("an empty month is all zeros", () => {
    const s = buildStatement("2026-10", []);
    assert.equal(s.totals.count, 0);
    assert.equal(s.totals.netCents, 0);
    assert.deepEqual(s.byRail, []);
    assert.deepEqual(s.byDay, []);
  });

  test("the 12-month summary keeps every month, newest first", () => {
    const months = listRecentMonths(now, 12);
    const summary = buildMonthlySummary(months, [
      { month: "2026-11", n: 4, gross: "10.00", on_chain: "0.05", accrual: "0", surcharge: "0" },
      { month: "2026-03", n: 1, gross: "5", on_chain: "0", accrual: "0.03", surcharge: "0.02" },
    ]);
    assert.equal(summary.length, 12);
    assert.equal(summary[0].month, "2026-11");
    assert.equal(summary[0].netCents, 995);
    assert.equal(summary.find((l) => l.month === "2026-03")?.feesCents, 5);
    assert.equal(summary.find((l) => l.month === "2026-05")?.count, 0);
  });

  test("money formatting", () => {
    assert.equal(formatCents(123456), "$1,234.56");
    assert.equal(formatCents(-300), "-$3.00");
    assert.equal(formatCents(5), "$0.05");
    assert.equal(centsToDecimal(-5), "-0.05");
    assert.equal(centsToDecimal(100000), "1000.00");
    assert.equal(toCents("0.29"), 29);
    assert.equal(toCents("garbage"), 0);
    assert.equal(toCents(null), 0);
    assert.equal(formatShare(0.125), "12.5%");
    assert.equal(formatShare(0.0004), "<0.1%");
    assert.equal(formatShare(0), "0%");
  });

  test("the CSV is formula-safe and every row adds up", () => {
    const csv = statementPaymentsCsv(
      [
        {
          id: "inv_1",
          paid_at: "2026-11-02T10:00:00.000Z",
          order_id: "=HYPERLINK(\"http://evil\")",
          description: "Logo, \"final\"",
          store_name: "Shop",
          network: "base",
          currency: "USDC",
          pay_amount: "100.00",
          payer_wallet: "0xabc",
          tx_hash: "0xdef",
          gross: "100.00",
          on_chain: "0.50",
          accrual: "0",
          surcharge: "0.50",
        },
        {
          id: "inv_2",
          paid_at: "2026-11-03T10:00:00.000Z",
          order_id: "@SUM(A1)",
          description: null,
          store_name: "Shop",
          network: null,
          currency: null,
          pay_amount: "0",
          payer_wallet: null,
          tx_hash: null,
          gross: "10",
          on_chain: null,
          accrual: "0.05",
          surcharge: null,
        },
      ],
      { networkName: (n) => (n === "base" ? "Base Mainnet" : n), explorerUrl: (n, tx) => `https://scan/${n}/${tx}` }
    );
    assert.ok(csv.startsWith("\u{FEFF}paid_at_utc,invoice_id,"));
    const lines = csv.slice(1).trim().split("\r\n");
    assert.equal(lines.length, 3);
    assert.ok(lines[1].includes(`"'=HYPERLINK(""http://evil"")"`));
    assert.ok(lines[1].includes(`"Logo, ""final"""`));
    assert.ok(lines[1].includes("Base Mainnet"));
    assert.ok(lines[1].includes("https://scan/base/0xdef"));
    assert.ok(lines[1].includes(",100.00,0.50,99.50,0.00,0.50,1.00,99.00,"));
    assert.ok(lines[2].includes("'@SUM(A1)"));
    assert.ok(lines[2].includes(",10.00,0.00,10.00,0.05,0.00,0.05,9.95,"));
  });
});

describe("dashboard integrations", () => {
  const entry = (slug: string, category: IntegrationPageEntry["category"], steps = 1): IntegrationPageEntry => ({
    slug,
    name: slug,
    category,
    method: "plugin",
    metaTitle: slug,
    metaDescription: slug,
    heroTitle: slug,
    heroSubtitle: slug,
    summary: steps ? "A real guide." : "Draft",
    bestFor: [],
    requirements: [],
    timeMinutes: 15,
    difficulty: "Beginner",
    steps: Array.from({ length: steps }, (_, i) => ({ title: `Step ${i}`, body: "b", check: "c" })),
    coinsNote: "",
    troubleshooting: [],
    faqs: [],
    related: [],
    updatedAt: "2026-11-30",
  });

  test("drafts are hidden and guides are grouped like the public hub", () => {
    const groups = groupIntegrations([
      entry("woocommerce", "ecommerce"),
      entry("draft", "ecommerce", 0),
      entry("whmcs", "billing"),
      entry("wix", "website-builder"),
      entry("payment-links", "no-code"),
      entry("nodejs", "developer"),
    ]);
    assert.deepEqual(
      groups.map((g) => [g.group.title, g.entries.map((e) => e.slug)]),
      [
        ["E-commerce plugins", ["woocommerce"]],
        ["Billing", ["whmcs"]],
        ["Website builders and no-code", ["wix", "payment-links"]],
        ["Developers", ["nodejs"]],
      ]
    );
    assert.equal(isPublishedIntegration(entry("x", "ecommerce", 0)), false);
    assert.deepEqual(groupIntegrations([]), []);
  });

  test("file sizes", () => {
    assert.equal(formatBytes(512), "512 bytes");
    assert.equal(formatBytes(35_328), "35 KB");
    assert.equal(formatBytes(5_000), "4.9 KB");
    assert.equal(formatBytes(1_258_291), "1.2 MB");
  });
});
