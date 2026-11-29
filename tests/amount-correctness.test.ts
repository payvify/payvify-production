import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PriceFeedUnavailableError,
  resolveSpotPrice,
} from "../src/lib/price-feed";
import { WOOCOMMERCE_PLUGIN_PHP } from "../src/lib/woocommerce-plugin";

const NOW = 1_800_000_000_000;

test("price: a live price is used and stamped with the fetch time", () => {
  assert.deepEqual(
    resolveSpotPrice({ cached: undefined, live: 97_250.5, now: NOW }),
    { usdPrice: 97_250.5, fetchedAt: NOW }
  );
});

test("price: when every feed fails, a recently fetched price is reused", () => {
  const cached = { usdPrice: 97_000, fetchedAt: NOW - 5 * 60_000 };
  assert.deepEqual(resolveSpotPrice({ cached, live: null, now: NOW }), cached);
});

test("price: when every feed fails and the last price is old, there is no price", () => {
  const cached = { usdPrice: 97_000, fetchedAt: NOW - 11 * 60_000 };
  assert.equal(resolveSpotPrice({ cached, live: null, now: NOW }), null);
  assert.equal(resolveSpotPrice({ cached: undefined, live: null, now: NOW }), null);
});

test("price: a zero, negative or non-numeric live value is not a price", () => {
  for (const live of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(resolveSpotPrice({ cached: undefined, live, now: NOW }), null);
  }
});

test("price: the unavailable error names the asset and suggests an alternative", () => {
  const err = new PriceFeedUnavailableError("BTC");
  assert.equal(err.currency, "BTC");
  assert.match(err.message, /BTC\/USD/);
  assert.match(err.message, /stablecoin/);
});

/**
 * Removes string literals, comments and the inline HTML block so bracket
 * counting only sees PHP structure. PHP is not installed in CI, so this is a
 * coarse guard against an unbalanced edit, not a syntax check.
 */
function phpStructure(source: string): string {
  let out = "";
  let i = 0;
  let inPhp = false;
  while (i < source.length) {
    if (!inPhp) {
      const open = source.indexOf("<?php", i);
      if (open === -1) break;
      i = open + 5;
      inPhp = true;
      continue;
    }
    const two = source.slice(i, i + 2);
    const ch = source[i];
    if (two === "?>") {
      inPhp = false;
      i += 2;
    } else if (two === "//") {
      const eol = source.indexOf("\n", i);
      i = eol === -1 ? source.length : eol;
    } else if (two === "/*") {
      const end = source.indexOf("*/", i + 2);
      i = end === -1 ? source.length : end + 2;
    } else if (ch === "'" || ch === '"') {
      i++;
      while (i < source.length && source[i] !== ch) {
        i += source[i] === "\\" ? 2 : 1;
      }
      i++;
    } else {
      out += ch;
      i++;
    }
  }
  return out;
}

test("woocommerce plugin: brackets are balanced", () => {
  const structure = phpStructure(WOOCOMMERCE_PLUGIN_PHP);
  for (const [open, close] of [
    ["{", "}"],
    ["(", ")"],
    ["[", "]"],
  ]) {
    assert.equal(
      structure.split(open).length,
      structure.split(close).length,
      `unbalanced ${open}${close}`
    );
  }
});

test("woocommerce plugin: the gateway is offered only for USD stores", () => {
  assert.match(WOOCOMMERCE_PLUGIN_PHP, /public function is_available\(\)/);
  assert.match(
    WOOCOMMERCE_PLUGIN_PHP,
    /return 'USD' === get_woocommerce_currency\(\);/
  );
  // The currency guard must come before the invoice amount is built.
  const guard = WOOCOMMERCE_PLUGIN_PHP.indexOf("'USD' !== $order->get_currency()");
  const amount = WOOCOMMERCE_PLUGIN_PHP.indexOf("'amount'       => round(");
  assert.ok(guard > 0 && amount > guard);
});

test("woocommerce plugin: the webhook checks freshness, amount and order state before completing", () => {
  const php = WOOCOMMERCE_PLUGIN_PHP;
  const signature = php.indexOf("hash_equals( $expected_sig, $signature )");
  const timestamp = php.indexOf("Stale or missing timestamp");
  const amount = php.indexOf("abs( $invoice_usd - $order_total ) > 0.01");
  const state = php.indexOf("has_status( array( 'pending', 'on-hold', 'failed' ) )");
  const complete = php.indexOf("$order->payment_complete( $tx_hash )");
  assert.ok(signature > 0, "signature check present");
  assert.ok(timestamp > signature, "timestamp checked after the signature");
  assert.ok(amount > timestamp, "amount checked");
  assert.ok(state > amount, "order state checked");
  assert.ok(complete > state, "order completed only after every check");
});

test("woocommerce plugin: PHP namespace separators survive the TypeScript template", () => {
  assert.ok(
    WOOCOMMERCE_PLUGIN_PHP.includes(
      "\\Automattic\\WooCommerce\\Utilities\\FeaturesUtil::declare_compatibility"
    )
  );
  assert.equal(WOOCOMMERCE_PLUGIN_PHP.includes("undefined"), false);
});
