import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS_TEXT_VALUES,
  SETTINGS_TOKENS,
  applySettingsText,
  applySettingsTextDeep,
  feeLimitSalesUsd,
  formatPercentForText,
  formatUsdForText,
  hasSettingsTokens,
  type SettingsTextValues,
} from "../src/lib/settings-text";

// The owner's setting on 2026-11-30: a $150 platform limit at the 0.5% fee.
const LIVE: SettingsTextValues = { feeLimitUsd: 150, feePercent: 0.5 };

test("the tokens and the built-in defaults", () => {
  assert.deepEqual(SETTINGS_TOKENS, {
    feeLimit: "{{fee_limit}}",
    feeLimitSales: "{{fee_limit_sales}}",
    feePercent: "{{fee_percent}}",
  });
  assert.deepEqual(DEFAULT_SETTINGS_TEXT_VALUES, { feeLimitUsd: 5, feePercent: 0.5 });
});

test("dollar amounts: whole dollars without cents, cents only when there are some, thousands grouped", () => {
  assert.equal(formatUsdForText(150), "$150");
  assert.equal(formatUsdForText(5), "$5");
  assert.equal(formatUsdForText(12.5), "$12.50");
  assert.equal(formatUsdForText(1250), "$1,250");
  assert.equal(formatUsdForText(30000), "$30,000");
  assert.equal(formatUsdForText(100000), "$100,000");
  assert.equal(formatUsdForText(1234.567), "$1,234.57");
  // Floating point noise is rounded to the cent, never shown.
  assert.equal(formatUsdForText(0.1 + 0.2), "$0.30");
  assert.equal(formatUsdForText(4.999), "$5");
  // A value that is not a number never prints NaN or Infinity.
  assert.equal(formatUsdForText(Number.NaN), "$0");
  assert.equal(formatUsdForText(Number.POSITIVE_INFINITY), "$0");
});

test("percentages: up to two decimals, no trailing zeros", () => {
  assert.equal(formatPercentForText(0.5), "0.5%");
  assert.equal(formatPercentForText(1), "1%");
  assert.equal(formatPercentForText(0.25), "0.25%");
  assert.equal(formatPercentForText(0.333), "0.33%");
  assert.equal(formatPercentForText(0), "0%");
  assert.equal(formatPercentForText(Number.NaN), "0%");
});

test("sales that reach the limit are rounded up to a readable figure", () => {
  // Exact at the defaults and at the owner's setting.
  assert.equal(feeLimitSalesUsd(DEFAULT_SETTINGS_TEXT_VALUES), 1000);
  assert.equal(feeLimitSalesUsd(LIVE), 30000);
  // Under $1,000: to the dollar.
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 1, feePercent: 0.5 }), 200);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 3.33, feePercent: 0.5 }), 666);
  // $1,000 to $10,000: to the hundred.
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 7, feePercent: 0.5 }), 1400);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 12.34, feePercent: 0.5 }), 2500);
  // $10,000 and more: to the thousand.
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 50, feePercent: 0.3 }), 17000);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 100000, feePercent: 0.5 }), 20000000);
  // Another fee rate changes the figure.
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 150, feePercent: 1 }), 15000);
  // Up, never to the nearest step: $1,400 of sales adds only $7.00, short of
  // $7.20, and $30,000 adds $150.00, short of $150.40.
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 7.2, feePercent: 0.5 }), 1500);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 150.4, feePercent: 0.5 }), 31000);
  // $11,100 of sales is $12,000 rounded up to the thousand.
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 33.3, feePercent: 0.3 }), 12000);
  // Floating point noise never adds a step: 1.11 / 0.25% is 444.00000000000006
  // and 1.05 / 0.35% is 300.00000000000006; 45 / 0.45% is 9999.999...
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 1.11, feePercent: 0.25 }), 444);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 1.05, feePercent: 0.35 }), 300);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 45, feePercent: 0.45 }), 10000);
  // "Is enough to reach" holds at every limit in cents: the fee on the figure
  // reaches the limit, and the figure is at most one step above the exact sales.
  for (const percent of [0.1, 0.3, 0.5, 1, 2.5]) {
    for (let cents = 100; cents <= 1_000_000; cents += 137) {
      const limit = cents / 100;
      const sales = feeLimitSalesUsd({ feeLimitUsd: limit, feePercent: percent });
      assert.ok(sales !== null);
      const exact = limit / (percent / 100);
      assert.ok(sales * (percent / 100) >= limit - 1e-6, `${limit} at ${percent}%: ${sales}`);
      const step = exact >= 10_000 ? 1_000 : exact >= 1_000 ? 100 : 1;
      assert.ok(sales - exact < step + 1e-6, `${limit} at ${percent}%: ${sales} is more than a step above ${exact}`);
    }
  }
});

test("with no fee to compute from, the sales figure is the one at the built-in rate, never a phrase", () => {
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 150, feePercent: 0 }), null);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 150, feePercent: -1 }), null);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 150, feePercent: Number.NaN }), null);
  // The sentences holding the token state the standard 0.5% beside it, so the
  // figure is computed at 0.5% and the sentence stays whole.
  for (const feePercent of [0, -1, Number.NaN]) {
    assert.equal(applySettingsText("{{fee_limit_sales}}", { feeLimitUsd: 150, feePercent }), "$30,000");
  }
  assert.equal(
    applySettingsText(
      "Selling {{fee_limit_sales}} of tickets for Bitcoin is enough to reach {{fee_limit}}.",
      { feeLimitUsd: 150, feePercent: 0 }
    ),
    "Selling $30,000 of tickets for Bitcoin is enough to reach $150."
  );
  assert.equal(
    applySettingsText(
      "When the balance reaches {{fee_limit}}, which takes {{fee_limit_sales}} of such payments, TRON payments pause.",
      { feeLimitUsd: 5, feePercent: 0 }
    ),
    "When the balance reaches $5, which takes $1,000 of such payments, TRON payments pause."
  );
  // The other tokens still print their values.
  assert.equal(
    applySettingsText("{{fee_limit}} at {{fee_percent}}", { feeLimitUsd: 150, feePercent: 0 }),
    "$150 at 0%"
  );
  // Degenerate input prints an amount, never "$-0", NaN or a phrase.
  for (const feeLimitUsd of [0, -5, Number.NaN]) {
    const shown = applySettingsText("{{fee_limit_sales}}", { feeLimitUsd, feePercent: 0.5 });
    assert.equal(shown, "$0", String(feeLimitUsd));
  }
});

test("every token in a text takes the current value", () => {
  const text =
    "When the balance reaches {{fee_limit}}, which takes {{fee_limit_sales}} of such payments at {{fee_percent}}, those methods pause. {{fee_limit}} is the limit.";
  assert.equal(
    applySettingsText(text, LIVE),
    "When the balance reaches $150, which takes $30,000 of such payments at 0.5%, those methods pause. $150 is the limit."
  );
  // Without values: the built-in defaults, never a raw token.
  assert.equal(
    applySettingsText(text),
    "When the balance reaches $5, which takes $1,000 of such payments at 0.5%, those methods pause. $5 is the limit."
  );
  assert.equal(applySettingsText("{{fee_limit}}", { feeLimitUsd: 12.5, feePercent: 0.5 }), "$12.50");
});

test("unknown or misspelt tokens and other braces are left alone", () => {
  const untouched = [
    "{{fee_limits}}",
    "{{ fee_limit }}",
    "{{FEE_LIMIT}}",
    "{{fee}}",
    "{{other_setting}}",
    "{fee_limit}",
    "Hello {{ name }}, your order {{order_id}} is paid.",
    "```js\nconst tpl = `{{#each items}}{{this}}{{/each}}`;\n```",
  ];
  for (const text of untouched) assert.equal(applySettingsText(text, LIVE), text);
  // Text without braces is returned as it is.
  const plain = "A $5 order costs 2.5 cents.";
  assert.equal(applySettingsText(plain, LIVE), plain);
  assert.equal(applySettingsText("", LIVE), "");
  // A known token next to an unknown one: only the known one changes.
  assert.equal(applySettingsText("{{fee_limit}} / {{fee_limitx}}", LIVE), "$150 / {{fee_limitx}}");
});

test("detecting tokens gives the same answer on every call", () => {
  assert.equal(hasSettingsTokens("pauses at {{fee_limit}}"), true);
  // The global pattern keeps state between calls; the answer must not alternate.
  for (let i = 0; i < 3; i++) assert.equal(hasSettingsTokens("pauses at {{fee_limit}}"), true);
  assert.equal(hasSettingsTokens("{{fee_limit_sales}}"), true);
  assert.equal(hasSettingsTokens("{{fee_percent}}"), true);
  assert.equal(hasSettingsTokens("pauses at $5"), false);
  assert.equal(hasSettingsTokens("{{ fee_limit }}"), false);
  assert.equal(hasSettingsTokens(""), false);
  assert.equal(hasSettingsTokens(null), false);
  assert.equal(hasSettingsTokens(undefined), false);
  // Replacing after a detection still replaces every token.
  const text = "{{fee_limit}} and {{fee_limit}}";
  assert.equal(hasSettingsTokens(text), true);
  assert.equal(applySettingsText(text, LIVE), "$150 and $150");
  assert.equal(applySettingsText(text, LIVE), "$150 and $150");
});

test("a whole data object is replaced in a copy, strings only", () => {
  const when = new Date("2026-11-30T00:00:00Z");
  class Holder {
    text = "{{fee_limit}}";
  }
  const holder = new Holder();
  const data = {
    title: "Pauses at {{fee_limit}}",
    count: 3,
    published: true,
    missing: null,
    nothing: undefined,
    tags: ["limit {{fee_limit}}", "sales {{fee_limit_sales}}"],
    faqs: [{ question: "When?", answer: "At {{fee_limit}}." }],
    nested: { deeper: { text: "{{fee_percent}} fee" } },
    when,
    holder,
  };
  const out = applySettingsTextDeep(data, LIVE);
  assert.equal(out.title, "Pauses at $150");
  assert.equal(out.count, 3);
  assert.equal(out.published, true);
  assert.equal(out.missing, null);
  assert.equal(out.nothing, undefined);
  assert.deepEqual(out.tags, ["limit $150", "sales $30,000"]);
  assert.deepEqual(out.faqs, [{ question: "When?", answer: "At $150." }]);
  assert.equal(out.nested.deeper.text, "0.5% fee");
  // Objects that are not plain data are passed through untouched.
  assert.equal(out.when, when);
  assert.equal(out.holder, holder);
  assert.equal(holder.text, "{{fee_limit}}");
  // The input is not modified.
  assert.equal(data.title, "Pauses at {{fee_limit}}");
  assert.equal(data.faqs[0].answer, "At {{fee_limit}}.");
  assert.notEqual(out, data);
  assert.notEqual(out.faqs, data.faqs);
  // Strings and arrays on their own.
  assert.equal(applySettingsTextDeep("{{fee_limit}}", LIVE), "$150");
  assert.deepEqual(applySettingsTextDeep(["{{fee_limit}}", 1], LIVE), ["$150", 1]);
  assert.equal(applySettingsTextDeep(42, LIVE), 42);
  // Defaults when no values are given.
  assert.deepEqual(applySettingsTextDeep({ a: "{{fee_limit}}" }), { a: "$5" });
});

test("a JSON column replaced as text still parses: no value holds a quote or backslash", () => {
  const column = JSON.stringify([
    { question: "What happens at the limit?", answer: "When the balance reaches {{fee_limit}}, which takes {{fee_limit_sales}} of such payments, they pause." },
  ]);
  for (const values of [LIVE, DEFAULT_SETTINGS_TEXT_VALUES, { feeLimitUsd: 1234.5, feePercent: 0 }, { feeLimitUsd: 99999.99, feePercent: 0.37 }]) {
    const replaced = applySettingsText(column, values);
    const parsed = JSON.parse(replaced) as Array<{ answer: string }>;
    assert.ok(!parsed[0].answer.includes("{{"), parsed[0].answer);
    assert.ok(!/["\\\n]/.test(applySettingsText("{{fee_limit}}{{fee_limit_sales}}{{fee_percent}}", values)));
  }
});
