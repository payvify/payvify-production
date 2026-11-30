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
 * Removes string literals, comments and inline HTML so bracket counting only
 * sees PHP structure (the inline JavaScript in the nowdoc is balanced on its
 * own). PHP is not installed in CI, so this is a coarse guard against an
 * unbalanced edit, not a syntax check: `node scripts/check-plugins.mjs
 * woocommerce` runs php -l in Docker.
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

/** The body of one PHP method, from its declaration to the next declaration. */
function methodBody(php: string, signature: string): string {
  const start = php.indexOf(signature);
  assert.ok(start >= 0, `${signature} not found`);
  const next = php.slice(start + signature.length).search(/\n\t\t(public|private|protected) (static )?function /);
  return next === -1 ? php.slice(start) : php.slice(start, start + signature.length + next);
}

test("woocommerce plugin: offered for USD and EUR stores only; the order currency is checked before the amount", () => {
  const php = WOOCOMMERCE_PLUGIN_PHP;
  assert.match(php, /return in_array\( strtoupper\( \(string\) \$currency \), array\( 'USD', 'EUR' \), true \);/);
  const available = methodBody(php, "public function is_available()");
  assert.ok(available.includes("Payvify_WC_Rules::is_supported_currency( get_woocommerce_currency() )"), "store currency checked");
  const pay = methodBody(php, "public function process_payment( $order_id )");
  const guard = pay.indexOf("Payvify_WC_Rules::is_supported_currency( $currency )");
  const amount = pay.indexOf("$amount = round( (float) $order->get_total(), 2 );");
  assert.ok(guard > 0 && amount > guard, "currency guard before the amount");
  const payload = methodBody(php, "public function invoice_payload( $order, $amount, $currency )");
  assert.ok(payload.includes("'amount_currency' => $currency"), "the order currency is sent as amount_currency");
});

test("woocommerce plugin: the webhook checks signature, JSON, freshness and invoice before any order change", () => {
  const hook = methodBody(WOOCOMMERCE_PLUGIN_PHP, "public function process_webhook( $raw_body, $signature, $now )");
  const order = [
    "Payvify_WC_Rules::signature_matches(",
    "json_decode(",
    "Payvify_WC_Rules::timestamp_is_fresh(",
    "wc_get_order( $order_id )",
    "$this->invoice_currency_for( $order, $invoice['invoice_id'] )",
    "$this->apply_invoice_state( $order, $invoice, 'webhook' )",
  ].map((needle) => hook.indexOf(needle));
  order.forEach((at, i) => assert.ok(at > 0 && (i === 0 || at > order[i - 1]), `step ${i} out of order`));
  assert.match(WOOCOMMERCE_PLUGIN_PHP, /return hash_equals\( \$expected, strtolower\( trim\( \$header \) \) \);/);
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("const TIMESTAMP_WINDOW_SECONDS = 900;"), "15-minute window");
});

test("woocommerce plugin: a paid invoice completes the order only after the amount and order-state checks", () => {
  const paid = methodBody(WOOCOMMERCE_PLUGIN_PHP, "private function apply_paid( $order, array $invoice, $source )");
  const steps = [
    "Payvify_WC_Plugin::acquire_lock(",
    "return array( 200, 'Payment already recorded' );",
    "Payvify_WC_Rules::amount_check(",
    "if ( $order->is_paid() ) {",
    "if ( ! $order->has_status( Payvify_WC_Rules::AWAITING_STATUSES ) ) {",
    "$order->payment_complete( $tx );",
    "Payvify_WC_Plugin::release_lock( $lock );",
  ].map((needle) => paid.indexOf(needle));
  steps.forEach((at, i) => assert.ok(at > 0 && (i === 0 || at > steps[i - 1]), `step ${i} out of order`));
  const check = methodBody(WOOCOMMERCE_PLUGIN_PHP, "public static function amount_check(");
  assert.ok(check.includes("abs( $paid_cents - $order_cents ) <= 1"), "0.01 tolerance in cents");
  assert.ok(check.indexOf("$invoice['requested_amount']") < check.indexOf("$invoice['base_amount']"), "requested_amount first, base_amount as the fallback");
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes("const AWAITING_STATUSES = array( 'pending', 'on-hold', 'failed' );"), "awaiting statuses");
});

test("woocommerce plugin: PHP namespace separators survive the generated TypeScript module", () => {
  for (const name of [
    "\\Automattic\\WooCommerce\\Utilities\\FeaturesUtil::declare_compatibility( 'custom_order_tables'",
    "\\Automattic\\WooCommerce\\Utilities\\FeaturesUtil::declare_compatibility( 'cart_checkout_blocks'",
    "extends \\Automattic\\WooCommerce\\Blocks\\Payments\\Integrations\\AbstractPaymentMethodType",
    "class_exists( '\\Automattic\\WooCommerce\\Utilities\\FeaturesUtil' )",
  ]) {
    assert.ok(WOOCOMMERCE_PLUGIN_PHP.includes(name), name);
  }
  assert.equal(WOOCOMMERCE_PLUGIN_PHP.includes("undefined"), false);
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.startsWith("<?php\n"), "starts with <?php and LF line endings");
  assert.equal(WOOCOMMERCE_PLUGIN_PHP.includes("\r"), false, "no CR characters");
});
