import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_SETTINGS_TEXT_VALUES,
  SETTINGS_TEXT_NETWORKS,
  SETTINGS_TOKEN_NAMES,
  SETTINGS_TOKENS,
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  applySettingsTextDeep,
  buildSettingsToken,
  feeLimitSalesUsd,
  findSettingsTokens,
  formatPercentForText,
  formatUsdForText,
  hasSettingsTokens,
  parseSettingsToken,
  renderSettingsToken,
  resolveSettingsTextValues,
  type SettingsTextValues,
} from "../src/lib/settings-text";
import { tokenizeSettingsLiterals } from "../src/lib/settings-text-tokenize";
import {
  buildSettingsTextValues,
  getSettingsTextValues,
  invalidateSettingsTextCache,
  settingsTextCounts,
} from "../src/lib/settings-text-server";
import { SettingsText, SettingsTextProvider, useSettingsText } from "../src/components/SettingsTextProvider";
import { buildResolvedConfig } from "../src/lib/runtime-config";
import { MAINNET_RAILS } from "../src/lib/rail-controls";
import { ALL_SUPPORTED_NETWORKS } from "../src/lib/chain-constants";
import type { PlatformSettingsRow } from "../src/lib/db";
import { SEED_ARTICLES_PART_1 } from "../src/lib/seed-articles-part1";
import { SEED_ARTICLES_PART_2 } from "../src/lib/seed-articles-part2";
import { SEED_BLOG_LOT_1 } from "../src/lib/seed-blog-lot1";
import { SEED_BLOG_LOT_2 } from "../src/lib/seed-blog-lot2";
import { SEED_BLOG_LOT_3 } from "../src/lib/seed-blog-lot3";
import { SEED_GUIDES_TRACK_1 } from "../src/lib/seed-guides-track1";
import { SEED_GUIDES_TRACK_2 } from "../src/lib/seed-guides-track2";
import { SEED_GUIDES_TRACK_3 } from "../src/lib/seed-guides-track3";
import { SEED_GUIDES_TRACK_4 } from "../src/lib/seed-guides-track4";
import { BLOG_ENRICHMENT_BY_SLUG } from "../src/lib/seed-enrichment";
import { VERTICAL_ARTICLES, VERTICAL_GUIDES } from "../src/lib/content-verticals";
import { DEFAULT_AD_SLOTS } from "../src/lib/seed-ad-slots";
import { codemodSource } from "../scripts/settings-text-codemod";
import { invariantReport } from "../scripts/settings-text-invariant";

// Nothing here may reach a database.
delete process.env.DATABASE_URL;

const W = WRITTEN_SETTINGS_TEXT_VALUES;
// The owner's setting on 2026-11-30: a $150 platform limit at the 0.5% fee.
const LIVE: SettingsTextValues = { feeLimitUsd: 150, feePercent: 0.5 };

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

/** The non-default set: fee 0.75%, limit $150, 45 minutes, $1 to $250,000, white-label 0.3% from $15,000, affiliate 25% / $50, Dogecoin 10 blocks and off. */
const NON_DEFAULT_SETTINGS: Record<string, string> = {
  platform_fee_bps: "75",
  fee_balance_limit_usd: "150",
  invoice_expiry_minutes: "45",
  min_invoice_usd: "1",
  max_invoice_usd: "250000",
  whitelabel_surcharge_bps: "30",
  whitelabel_free_threshold_usd: "15000",
  confirmations_dogecoin: "10",
  chain_enabled_dogecoin: "false",
};
const NON_DEFAULT = buildSettingsTextValues(buildResolvedConfig(PLATFORM_ROW, NON_DEFAULT_SETTINGS), {
  defaultSharePct: 25,
  minPayoutUsd: 50,
});

// ---------------------------------------------------------------------------
// The values

test("the WRITTEN values are the ones the current text was written with", () => {
  assert.deepEqual(SETTINGS_TOKENS, {
    feeLimit: "{{fee_limit}}",
    feeLimitSales: "{{fee_limit_sales}}",
    feePercent: "{{fee_percent}}",
  });
  assert.equal(DEFAULT_SETTINGS_TEXT_VALUES, WRITTEN_SETTINGS_TEXT_VALUES);
  assert.deepEqual(W, {
    feeLimitUsd: 5,
    feePercent: 0.5,
    whitelabelSurchargePercent: 0.5,
    whitelabelFreeThresholdUsd: 20000,
    invoiceExpiryMinutes: 30,
    minInvoiceUsd: 0.5,
    maxInvoiceUsd: 1000000,
    affiliateSharePercent: 20,
    affiliateMinPayoutUsd: 10,
    networkCount: 9,
    coinCount: 11,
    railCount: 22,
    confirmations: { base: 2, polygon: 3, arbitrum: 2, bsc: 3, solana: 1, bitcoin: 1, litecoin: 2, dogecoin: 6, tron: 1 },
    // Every pair on, in the order of rail-controls.ts.
    enabledRails: MAINNET_RAILS.map((r) => r.key),
  });
  assert.ok(Object.isFrozen(W) && Object.isFrozen(W.confirmations));
});

test("the WRITTEN confirmations are the defaults in chain-constants.ts", () => {
  for (const net of SETTINGS_TEXT_NETWORKS) {
    assert.equal(W.confirmations[net], ALL_SUPPORTED_NETWORKS[net].confirmationsRequired, net);
  }
});

test("with every network and coin on, the counts are 9 networks, 11 coins and 22 pairs, as rail-controls.ts lists them", () => {
  const allOn = buildResolvedConfig(PLATFORM_ROW, {});
  const counts = settingsTextCounts(allOn);
  assert.deepEqual(counts, { networkCount: 9, coinCount: 11, railCount: 22 });
  assert.equal(counts.railCount, MAINNET_RAILS.length);
  assert.equal(counts.networkCount, new Set(MAINNET_RAILS.map((r) => r.network)).size);
  assert.equal(counts.coinCount, new Set(MAINNET_RAILS.map((r) => r.currency)).size);
  assert.deepEqual(counts, { networkCount: W.networkCount, coinCount: W.coinCount, railCount: W.railCount });
  // One coin off: the pair goes, the coin stays while another network has it.
  assert.deepEqual(settingsTextCounts({ ...allOn, disabledRails: ["base:EURC"] }), { networkCount: 9, coinCount: 11, railCount: 21 });
  assert.deepEqual(settingsTextCounts({ ...allOn, disabledRails: ["base:EURC", "solana:EURC"] }), {
    networkCount: 9,
    coinCount: 10,
    railCount: 20,
  });
  // A network whose every pair is off is not counted.
  assert.deepEqual(settingsTextCounts({ ...allOn, disabledRails: ["bitcoin:BTC"] }).networkCount, 8);
});

test("the server values at the defaults are the WRITTEN values", () => {
  assert.deepEqual(buildSettingsTextValues(buildResolvedConfig(PLATFORM_ROW, {}), null), W);
  assert.deepEqual(
    buildSettingsTextValues(buildResolvedConfig(PLATFORM_ROW, {}), { defaultSharePct: 20, minPayoutUsd: 10 }),
    W
  );
});

test("the server values follow every setting (the non-default set)", () => {
  assert.deepEqual(NON_DEFAULT, {
    feeLimitUsd: 150,
    feePercent: 0.75,
    whitelabelSurchargePercent: 0.3,
    whitelabelFreeThresholdUsd: 15000,
    invoiceExpiryMinutes: 45,
    minInvoiceUsd: 1,
    maxInvoiceUsd: 250000,
    affiliateSharePercent: 25,
    affiliateMinPayoutUsd: 50,
    networkCount: 8,
    coinCount: 10,
    railCount: 21,
    confirmations: { base: 2, polygon: 3, arbitrum: 2, bsc: 3, solana: 1, bitcoin: 1, litecoin: 2, dogecoin: 10, tron: 1 },
    enabledRails: MAINNET_RAILS.map((r) => r.key).filter((key) => key !== "dogecoin:DOGE"),
  });
  // A zero-fee promotion keeps the configured rate in the text.
  const promo = buildSettingsTextValues(buildResolvedConfig({ ...PLATFORM_ROW, promo_zero_fee: 1 }, { platform_fee_bps: "75" }), null);
  assert.equal(promo.feePercent, 0.75);
});

test("values left out take the WRITTEN values, so older two-field values keep working", () => {
  const v = resolveSettingsTextValues(LIVE);
  assert.equal(v.feeLimitUsd, 150);
  assert.equal(v.invoiceExpiryMinutes, 30);
  assert.equal(v.confirmations.dogecoin, 6);
  assert.equal(resolveSettingsTextValues(null), W);
  assert.equal(resolveSettingsTextValues({ ...LIVE, confirmations: { dogecoin: 12 } }).confirmations.dogecoin, 12);
  assert.equal(resolveSettingsTextValues({ ...LIVE, confirmations: { dogecoin: 12 } }).confirmations.bitcoin, 1);
  assert.equal(applySettingsText("{{invoice_expiry}} at {{fee_limit}}", LIVE), "30 minutes at $150");
});

// ---------------------------------------------------------------------------
// Formatting (kept from the first version)

test("dollar amounts: whole dollars without cents, cents only when there are some, thousands grouped", () => {
  assert.equal(formatUsdForText(150), "$150");
  assert.equal(formatUsdForText(5), "$5");
  assert.equal(formatUsdForText(12.5), "$12.50");
  assert.equal(formatUsdForText(1250), "$1,250");
  assert.equal(formatUsdForText(30000), "$30,000");
  assert.equal(formatUsdForText(100000), "$100,000");
  assert.equal(formatUsdForText(1234.567), "$1,234.57");
  assert.equal(formatUsdForText(0.1 + 0.2), "$0.30");
  assert.equal(formatUsdForText(4.999), "$5");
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
  assert.equal(feeLimitSalesUsd(W), 1000);
  assert.equal(feeLimitSalesUsd(LIVE), 30000);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 1, feePercent: 0.5 }), 200);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 3.33, feePercent: 0.5 }), 666);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 7, feePercent: 0.5 }), 1400);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 12.34, feePercent: 0.5 }), 2500);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 50, feePercent: 0.3 }), 17000);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 100000, feePercent: 0.5 }), 20000000);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 150, feePercent: 1 }), 15000);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 7.2, feePercent: 0.5 }), 1500);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 150.4, feePercent: 0.5 }), 31000);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 33.3, feePercent: 0.3 }), 12000);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 1.11, feePercent: 0.25 }), 444);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 1.05, feePercent: 0.35 }), 300);
  assert.equal(feeLimitSalesUsd({ feeLimitUsd: 45, feePercent: 0.45 }), 10000);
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
  for (const feePercent of [0, -1, Number.NaN]) {
    assert.equal(applySettingsText("{{fee_limit_sales}}", { feeLimitUsd: 150, feePercent }), "$30,000");
  }
  assert.equal(
    applySettingsText("Selling {{fee_limit_sales}} of tickets for Bitcoin is enough to reach {{fee_limit}}.", { feeLimitUsd: 150, feePercent: 0 }),
    "Selling $30,000 of tickets for Bitcoin is enough to reach $150."
  );
  assert.equal(applySettingsText("{{fee_limit}} at {{fee_percent}}", { feeLimitUsd: 150, feePercent: 0 }), "$150 at 0%");
  for (const feeLimitUsd of [0, -5, Number.NaN]) {
    assert.equal(applySettingsText("{{fee_limit_sales}}", { feeLimitUsd, feePercent: 0.5 }), "$0", String(feeLimitUsd));
  }
});

// ---------------------------------------------------------------------------
// Tokens and flags

test("every token at the WRITTEN values", () => {
  const cases: Array<[string, string]> = [
    ["{{fee_percent}}", "0.5%"],
    ["{{net_percent}}", "99.5%"],
    ["{{fee_bps}}", "50"],
    ["{{net_bps}}", "9950"],
    ["{{fee_limit}}", "$5"],
    ["{{fee_limit_sales}}", "$1,000"],
    ["{{wl_surcharge}}", "0.5%"],
    ["{{wl_free_threshold}}", "$20,000"],
    ["{{wl_total_percent}}", "1%"],
    ["{{invoice_expiry}}", "30 minutes"],
    ["{{min_invoice}}", "$0.50"],
    ["{{max_invoice}}", "$1,000,000"],
    ["{{affiliate_share}}", "20%"],
    ["{{affiliate_min_payout}}", "$10"],
    ["{{network_count}}", "9"],
    ["{{coin_count}}", "11"],
    ["{{rail_count}}", "22"],
    ["{{confirmations:dogecoin}}", "6"],
    ["{{blocks:dogecoin}}", "6 blocks"],
    ["{{blocks:bitcoin}}", "1 block"],
    ["{{fee_of:1000}}", "$5"],
    ["{{fee_of:100}}", "$0.50"],
    ["{{net_of:1000}}", "$995"],
    ["{{fee_units:100}}", "0.5"],
    ["{{net_units:100}}", "99.5"],
    ["{{net_units:10000}}", "9,950"],
    ["{{wl_fee_of:20000}}", "$100"],
    ["{{affiliate_of:1000}}", "$1"],
    ["{{wait:litecoin}}", "5 minutes"],
    ["{{wl_total_of:5000}}", "$50"],
    ["{{wl_months:5000}}", "4"],
    ["{{coin_list}}", "USDC, USDT, EURC, ETH, POL, BNB, SOL, BTC, LTC, DOGE and TRX"],
    ["{{network_list}}", "Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON"],
  ];
  for (const [token, shown] of cases) assert.equal(applySettingsText(token), shown, token);
  // Every name is covered above or by a flag test.
  const named = new Set(cases.map(([t]) => /\{\{([a-z_]+)/.exec(t)![1]));
  for (const name of SETTINGS_TOKEN_NAMES) assert.ok(named.has(name), `no test for ${name}`);
});

test("every flag", () => {
  const cases: Array<[string, string]> = [
    ["{{fee_percent,dp2}}", "0.50%"],
    ["{{fee_of:1000,dp2}}", "$5.00"],
    ["{{net_units:1000,dp2}}", "995.00"],
    ["{{fee_percent,dc}}", "0,5%"],
    ["{{fee_percent,dc,sp}}", "0,5 %"],
    ["{{affiliate_share,sp}}", "20 %"],
    ["{{affiliate_min_payout,sp}}", "10 $"],
    ["{{max_invoice,dc}}", "$1.000.000"],
    ["{{min_invoice,dc}}", "$0,50"],
    ["{{fee_percent,num}}", "0.5"],
    ["{{invoice_expiry,num}}", "30"],
    ["{{blocks:dogecoin,num}}", "6"],
    ["{{max_invoice,num}}", "1,000,000"],
    ["{{wl_free_threshold,short}}", "$20k"],
    ["{{max_invoice,short}}", "$1M"],
    ["{{min_invoice,short}}", "$0.50"],
    ["{{invoice_expiry,adj}}", "30-minute"],
    ["{{blocks:dogecoin,adj}}", "6-block"],
    ["{{confirmations:dogecoin,noun}}", "6 confirmations"],
    ["{{confirmations:bitcoin,noun}}", "1 confirmation"],
    ["{{confirmations:dogecoin,noun,adj}}", "6-confirmation"],
    ["{{network_count,word}}", "nine"],
    ["{{coin_count,word,cap}}", "Eleven"],
    ["{{rail_count,word}}", "22"],
    ["{{blocks:litecoin,word}}", "two blocks"],
    ["{{blocks:dogecoin,word,cap}}", "Six blocks"],
    ["{{invoice_expiry,word}}", "30 minutes"],
    ["{{invoice_expiry,adj,title}}", "30-Minute"],
    ["{{invoice_expiry,title}}", "30 Minutes"],
    ["{{blocks:dogecoin,word,title}}", "Six Blocks"],
  ];
  for (const [token, shown] of cases) assert.equal(applySettingsText(token), shown, token);
});

test("pluralisation and whole hours follow the value", () => {
  const at = (minutes: number, token = "{{invoice_expiry}}") => applySettingsText(token, { ...LIVE, invoiceExpiryMinutes: minutes });
  assert.equal(at(45), "45 minutes");
  assert.equal(at(60), "1 hour");
  assert.equal(at(120), "2 hours");
  assert.equal(at(90), "90 minutes");
  assert.equal(at(1), "1 minute");
  assert.equal(at(60, "{{invoice_expiry,adj}}"), "1-hour");
  assert.equal(at(60, "{{invoice_expiry,num}}"), "60");
  assert.equal(at(60, "{{invoice_expiry,word,cap}}"), "One hour");
  assert.equal(at(120, "{{invoice_expiry,adj,title}}"), "2-Hour");
  const blocks = (n: number, token: string) => applySettingsText(token, { ...LIVE, confirmations: { dogecoin: n } });
  assert.equal(blocks(1, "{{blocks:dogecoin}}"), "1 block");
  assert.equal(blocks(10, "{{blocks:dogecoin}}"), "10 blocks");
  assert.equal(blocks(1, "{{confirmations:dogecoin,noun}}"), "1 confirmation");
  assert.equal(blocks(25, "{{blocks:dogecoin,word}}"), "25 blocks");
  assert.equal(applySettingsText("{{network_count,word,cap}}", { ...LIVE, networkCount: 8 }), "Eight");
  assert.equal(applySettingsText("{{network_count,word}}", { ...LIVE, networkCount: 21 }), "21");
});

test("the non-default set shows in every token", () => {
  const text = [
    "{{fee_percent}} {{fee_percent,dp2}} {{net_percent}} {{fee_bps}} {{net_bps}}",
    "{{fee_limit}} {{fee_limit_sales}}",
    "{{wl_surcharge}} from {{wl_free_threshold}} ({{wl_free_threshold,short}}), {{wl_total_percent}} in all",
    "{{invoice_expiry}} / {{invoice_expiry,adj}}",
    "{{min_invoice}} to {{max_invoice}} ({{max_invoice,short}})",
    "{{affiliate_share}} from {{affiliate_min_payout}}",
    "{{network_count}} networks, {{coin_count}} coins, {{rail_count}} pairs",
    "Dogecoin: {{blocks:dogecoin}}, {{confirmations:dogecoin,noun}}",
    "{{fee_of:1000}} {{net_of:1000}} {{fee_units:100}} {{net_units:100}} {{wl_fee_of:1000}} {{affiliate_of:1000}}",
  ].join("\n");
  assert.equal(
    applySettingsText(text, NON_DEFAULT),
    [
      "0.75% 0.75% 99.25% 75 9925",
      "$150 $20,000",
      "0.3% from $15,000 ($15k), 1.05% in all",
      "45 minutes / 45-minute",
      "$1 to $250,000 ($250k)",
      "25% from $50",
      "8 networks, 10 coins, 21 pairs",
      "Dogecoin: 10 blocks, 10 confirmations",
      "$7.50 $992.50 0.75 99.25 $3 $1.88",
    ].join("\n")
  );
  const hour = buildSettingsTextValues(buildResolvedConfig(PLATFORM_ROW, { ...NON_DEFAULT_SETTINGS, invoice_expiry_minutes: "60" }), null);
  assert.equal(applySettingsText("Invoices expire after {{invoice_expiry}} (a {{invoice_expiry,adj}} window).", hour), "Invoices expire after 1 hour (a 1-hour window).");
});

test("unknown names and malformed tokens stay as they are, and leak tests find ours", () => {
  const untouched = [
    "{{fee_limits}}",
    "{{ fee_limit }}",
    "{{FEE_LIMIT}}",
    "{{fee}}",
    "{{other_setting}}",
    "{fee_limit}",
    "Hello {{ name }}, your order {{order_id}} is paid.",
    "```js\nconst tpl = `{{#each items}}{{this}}{{/each}}`;\n```",
    "{{fee_percent,xx}}",
    "{{fee_percent:1}}",
    "{{fee_of}}",
    "{{fee_of:1,000}}",
    "{{fee_of:$1000}}",
    "{{blocks:base_sepolia}}",
    "{{blocks:ethereum}}",
    "{{confirmations:dogecoin,adj}}",
    "{{max_invoice,dp2,short}}",
    "{{invoice_expiry,num,adj}}",
    "{{network_count,dp2}}",
    "{{fee_percent|dp2}}",
    "{{fee_percent, dp2}}",
  ];
  for (const text of untouched) assert.equal(applySettingsText(text, LIVE), text, text);
  assert.equal(applySettingsText("A $5 order costs 2.5 cents.", LIVE), "A $5 order costs 2.5 cents.");
  assert.equal(applySettingsText("", LIVE), "");
  assert.equal(applySettingsText("{{fee_limit}} / {{fee_limitx}}", LIVE), "$150 / {{fee_limitx}}");
  assert.deepEqual(findSettingsTokens("a {{fee_percent,xx}} b {{fee_of}} c {{ fee_limit }} d {{order_id}} e {{fee_limit}}"), [
    "{{fee_percent,xx}}",
    "{{fee_of}}",
    "{{fee_limit}}",
  ]);
  assert.deepEqual(findSettingsTokens(applySettingsText("{{fee_percent}} and {{blocks:dogecoin,adj}}")), []);
  assert.deepEqual(findSettingsTokens(null), []);
  assert.equal(parseSettingsToken("{{fee_of:1000,dp2}}")?.arg, "1000");
  assert.equal(parseSettingsToken("{{fee_of:1000,dp2,dp2x}}"), null);
  assert.equal(renderSettingsToken("{{nope}}"), null);
  assert.equal(buildSettingsToken("blocks", "dogecoin", ["cap", "word", "adj"]), "{{blocks:dogecoin,adj,word,cap}}");
});

test("detecting tokens gives the same answer on every call", () => {
  assert.equal(hasSettingsTokens("pauses at {{fee_limit}}"), true);
  for (let i = 0; i < 3; i++) assert.equal(hasSettingsTokens("pauses at {{fee_limit}}"), true);
  assert.equal(hasSettingsTokens("{{fee_limit_sales}}"), true);
  assert.equal(hasSettingsTokens("{{blocks:dogecoin,word}}"), true);
  assert.equal(hasSettingsTokens("{{fee_percent,xx}}"), false);
  assert.equal(hasSettingsTokens("pauses at $5"), false);
  assert.equal(hasSettingsTokens("{{ fee_limit }}"), false);
  assert.equal(hasSettingsTokens(""), false);
  assert.equal(hasSettingsTokens(null), false);
  assert.equal(hasSettingsTokens(undefined), false);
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
    faqs: [{ question: "When?", answer: "At {{fee_limit}}, after {{invoice_expiry}}." }],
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
  assert.deepEqual(out.faqs, [{ question: "When?", answer: "At $150, after 30 minutes." }]);
  assert.equal(out.nested.deeper.text, "0.5% fee");
  assert.equal(out.when, when);
  assert.equal(out.holder, holder);
  assert.equal(holder.text, "{{fee_limit}}");
  assert.equal(data.title, "Pauses at {{fee_limit}}");
  assert.notEqual(out, data);
  assert.equal(applySettingsTextDeep("{{fee_limit}}", LIVE), "$150");
  assert.deepEqual(applySettingsTextDeep(["{{fee_limit}}", 1], LIVE), ["$150", 1]);
  assert.equal(applySettingsTextDeep(42, LIVE), 42);
  assert.deepEqual(applySettingsTextDeep({ a: "{{fee_limit}}" }), { a: "$5" });
});

test("a JSON column replaced as text still parses: no value holds a quote, backslash or newline", () => {
  const all = SETTINGS_TOKEN_NAMES.map((n) =>
    n === "blocks" || n === "confirmations" || n === "wait"
      ? `{{${n}:dogecoin}}`
      : /_of$|_units$|_months$/.test(n)
        ? `{{${n}:1000}}`
        : `{{${n}}}`
  ).join(" ");
  const column = JSON.stringify([{ question: "What happens at the limit?", answer: all }]);
  for (const values of [LIVE, W, NON_DEFAULT, { feeLimitUsd: 1234.5, feePercent: 0 }, { feeLimitUsd: 99999.99, feePercent: 0.37 }]) {
    const parsed = JSON.parse(applySettingsText(column, values)) as Array<{ answer: string }>;
    assert.ok(!parsed[0].answer.includes("{{"), parsed[0].answer);
    assert.ok(!/["\\\n]/.test(applySettingsText(all, values)));
  }
});

// ---------------------------------------------------------------------------
// Tokenizing literal text

const tk = (text: string, hint?: string) => tokenizeSettingsLiterals(text, { hint }).text;

test("literal statements of the WRITTEN values become tokens in their setting context", () => {
  const cases: Array<[string, string]> = [
    ["Payvify charges a 0.5% flat fee on every payment.", "Payvify charges a {{fee_percent}} flat fee on every payment."],
    ["Accept 11 Coins on 9 Networks at a 0.50% Flat Fee", "Accept {{coin_count}} Coins on {{network_count}} Networks at a {{fee_percent,dp2}} Flat Fee"],
    [
      "The router sends 99.5% to you and 0.5% to Payvify in the same transaction.",
      "The router sends {{net_percent}} to you and {{fee_percent}} to Payvify in the same transaction.",
    ],
    ["Invoices expire after a set window, 30 minutes by default.", "Invoices expire after a set window, {{invoice_expiry}} by default."],
    ["### 4. Generous 30-Minute Stablecoin Invoice Windows", "### 4. Generous {{invoice_expiry,adj,title}} Stablecoin Invoice Windows"],
    [
      "White-label adds another 0.5% per payment until your store has settled $20,000, and from then on it is free.",
      "White-label adds another {{wl_surcharge}} per payment until your store has settled {{wl_free_threshold}}, and from then on it is free.",
    ],
    [
      "Fixed-amount invoices support any value from $0.50 USD up to $1,000,000.00 USD per single transaction.",
      "Fixed-amount invoices support any value from {{min_invoice}} USD up to {{max_invoice,dp2}} USD per single transaction.",
    ],
    [
      "Earn a recurring 20% share of Payvify's protocol routing fee, paid directly to your wallet starting at $10.00.",
      "Earn a recurring {{affiliate_share}} share of Payvify's protocol routing fee, paid directly to your wallet starting at {{affiliate_min_payout,dp2}}.",
    ],
    ["Payvify accepts payments on all nine of its networks.", "Payvify accepts payments on all {{network_count,word}} of its networks."],
    ["Nine networks, one checkout", "{{network_count,word,cap}} networks, one checkout"],
    ["Choose one of the 22 network and coin pairs.", "Choose one of the {{rail_count}} network and coin pairs."],
    ["Payvify counts a Dogecoin payment after 6 blocks.", "Payvify counts a Dogecoin payment after {{blocks:dogecoin}}."],
    ["Litecoin (2 confirmations) is verified through Esplora.", "Litecoin ({{confirmations:litecoin,noun}}) is verified through Esplora."],
    ["- **`0.50%` (`50 bps`)** goes to the protocol treasury.", "- **`{{fee_percent,dp2}}` (`{{fee_bps}} bps`)** goes to the protocol treasury."],
  ];
  for (const [input, expected] of cases) assert.equal(tk(input), expected, input);
  // A short label is read with its property name.
  assert.equal(tk("0.5%", "payvify fee"), "{{fee_percent}}");
  assert.equal(tk("Affiliates (20%)", "dashboard tab"), "Affiliates ({{affiliate_share}})");
});

test("arithmetic in the same sentence: true cases", () => {
  const cases: Array<[string, string]> = [
    [
      "On a $1,000 order you pay a $5 fee and keep $995.",
      "On a $1,000 order you pay a {{fee_of:1000}} fee and keep {{net_of:1000}}.",
    ],
    [
      "On a $1,000.00 order the fee is $5.00 and you receive $995.00.",
      "On a $1,000.00 order the fee is {{fee_of:1000,dp2}} and you receive {{net_of:1000,dp2}}.",
    ],
    ["A $200 order adds $1 to your fee balance.", "A $200 order adds {{fee_of:200}} to your fee balance."],
    [
      "A 100 USDC payment sends 99.5 USDC to you and 0.5 USDC to Payvify.",
      "A 100 USDC payment sends {{net_units:100}} USDC to you and {{fee_units:100}} USDC to Payvify.",
    ],
    [
      "On a $200 order you pay $1 in standard fee and $1 in white-label surcharge.",
      "On a $200 order you pay {{fee_of:200}} in standard fee and {{wl_fee_of:200}} in white-label surcharge.",
    ],
    ["Payvify charges only 0.5%, or $0.05 on a $10 item.", "Payvify charges only {{fee_percent}}, or {{fee_of:10}} on a $10 item."],
  ];
  for (const [input, expected] of cases) assert.equal(tk(input), expected, input);
});

test("arithmetic in the same sentence: false cases stay as they are", () => {
  const unchanged = [
    // A range, not a fee.
    "Let workspaces pre-fund $50 to $10,000 in account credits.",
    // The fee-balance limit, converted by hand only.
    "When the balance reaches $5, these methods pause.",
    // No token writes three decimals: the rate stays too.
    "99.5% net retained ($4.975 on $5.00 order)",
    // An amount in cents: the rate next to it stays.
    "With Payvify the fee is 0.5% per payment, so a $5 order costs 2.5 cents.",
    "The network fee is under a cent and the 0.5% fee is half a cent.",
    // A figure that looks derived from the fee, with no base in the sentence.
    "Payvify at 0.5% costs $250/month ($3,000/year).",
    // A minus sign: the net amount next to it stays.
    "| **$250 call** | **$248.75 USDC (-0.5%)** |",
    // Savings computed against another provider.
    "Moving card invoices onto Payvify 0.50% Layer-2 USDC puts $6,067 to $7,690 of extra profit back.",
    // The derived share of the fee (20% of 0.5%).
    "Affiliates earn 20% of that protocol fee by default (equal to 0.10% of volume).",
  ];
  for (const input of unchanged) assert.equal(tk(input), input, input);
  // A worked example over several lines stays whole when one figure stays.
  const example = [
    "- Standard fee: 0.5% of $5,000 is $25 a month, taken inside each payment by the router.",
    "- White-label surcharge: 0.5% of $5,000 is another $25 a month.",
    "- Total while the surcharge applies: $50 a month, or 1% of sales.",
  ].join("\n");
  assert.equal(tk(example), example);
});

test("each exclusion: other companies and other kinds of rates are never converted", () => {
  const unchanged = [
    "NOWPayments charges 0.5% per transaction.",
    "Coinbase Commerce charges 1% and BitPay 1% plus 0.5% conversion.",
    "Set slippage to 0.5% on Uniswap.",
    "A 0.5% FX spread is typical for this corridor.",
    "Interchange adds 0.5% on premium cards.",
    "Keep chargebacks under 0.5% of transactions.",
    "Our checkout conversion rate rose 0.5% last month.",
    "USDC earns 0.5% APY on some platforms.",
    "A 0.5% transaction tax applies in some countries.",
    "Our API has 99.5% uptime.",
    "Banks charge 0.5% for wires.",
    "Save 20% with annual plans.",
    "Setup takes 30 minutes.",
    "Webhooks are retried for 30 minutes.",
    "You only need ~$0.50 of ETH for gas.",
    "An institutional market maker deposits $1,000,000 USD via wire to Circle.",
    "It pays $20,000/month in AWS bills.",
    "Node.js 22 LTS",
    "All 22 coins at a glance",
    "Payvify counts a Bitcoin payment after 6 blocks.",
    "Adding a parallel 0.50% option recovers declines with zero cross-border FX surcharges.",
  ];
  for (const input of unchanged) assert.equal(tk(input), input, input);
  // Payvify's own rate in a comparison is converted; the other company's is not.
  assert.equal(
    tk("Stripe charges 2.9% + $0.30 while Payvify charges 0.5%."),
    "Stripe charges 2.9% + $0.30 while Payvify charges {{fee_percent}}."
  );
  // A table cell under another company's column is theirs.
  assert.equal(
    tk("| Processor | Fee |\n|---|---|\n| NOWPayments | 0.5% |\n| Payvify | 0.5% |"),
    "| Processor | Fee |\n|---|---|\n| NOWPayments | 0.5% |\n| Payvify | {{fee_percent}} |"
  );
});

test("ambiguous literals are listed for review with a reason, never converted", () => {
  const r = tokenizeSettingsLiterals("NOWPayments charges 0.5% per transaction.");
  assert.equal(r.text, "NOWPayments charges 0.5% per transaction.");
  assert.equal(r.review.length, 1);
  assert.match(r.review[0].reason, /another company/);
  const blocks = tokenizeSettingsLiterals("After 2 confirmations on Litecoin or 6 on Dogecoin, the invoice is paid.");
  assert.equal(blocks.converted.length, 0);
  assert.match(blocks.review[0].reason, /names 2 networks/);
  const derived = tokenizeSettingsLiterals("Payvify counts a Dogecoin payment after 6 blocks, about six minutes.");
  assert.equal(derived.converted.length, 0);
  assert.match(derived.review[0].reason, /time derived from the block count/);
  const extra = tokenizeSettingsLiterals("White-label is optional. It adds 0.5% per payment on top of the standard 0.5% fee.");
  assert.match(extra.review.map((x) => x.reason).join("\n"), /surcharge or the fee/);
  const limit = tokenizeSettingsLiterals("When the balance reaches $5, these methods pause.");
  assert.match(limit.review[0].reason, /fee-balance limit/);
});

test("never inside code, URLs, existing tokens or Liquid", () => {
  const unchanged = [
    "```js\nconst fee = '0.5%';\n```",
    "Run `fee = amount * 0.5%` in the console.",
    "See https://example.com/0.5%-fee for details.",
    "Read [the guide](/guides/30-minute-invoice-window).",
    "{{ fee_percent }} is a Liquid variable here: 0.5% {{ order.total }}",
    "<span data-fee=\"0.5%\"></span>",
  ];
  for (const input of unchanged) {
    const out = tk(input);
    assert.ok(!out.includes("{{fee_percent}}") && !out.includes("{{invoice_expiry"), `${input} -> ${out}`);
  }
  assert.equal(
    tk("```js\nconst fee = '0.5%';\n```\nPayvify charges a 0.5% flat fee."),
    "```js\nconst fee = '0.5%';\n```\nPayvify charges a {{fee_percent}} flat fee."
  );
  assert.equal(tk("A {{fee_percent}} fee on a $1,000 order is {{fee_of:1000}}, so you keep $995."), "A {{fee_percent}} fee on a $1,000 order is {{fee_of:1000}}, so you keep {{net_of:1000}}.");
});

test("idempotent: a converted text comes back unchanged", () => {
  const samples = [
    "Payvify charges a 0.5% flat fee. Invoices expire after 30 minutes. Accept 11 coins on 9 networks.",
    "On a $1,000 order you pay a $5 fee and keep $995.",
    "White-label adds another 0.5% per payment until your store has settled $20,000.",
  ];
  for (const s of samples) {
    const once = tk(s);
    assert.notEqual(once, s);
    assert.equal(tk(once), once);
    assert.equal(applySettingsText(once), s);
  }
});

// ---------------------------------------------------------------------------
// The invariant over the seed and calendar content

function allStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) allStrings(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) allStrings(v, out);
  return out;
}

test("over the whole seed and content-verticals corpus: tokenized text renders back to the original at the WRITTEN values", () => {
  const corpus = allStrings([
    SEED_ARTICLES_PART_1,
    SEED_ARTICLES_PART_2,
    SEED_BLOG_LOT_1,
    SEED_BLOG_LOT_2,
    SEED_BLOG_LOT_3,
    SEED_GUIDES_TRACK_1,
    SEED_GUIDES_TRACK_2,
    SEED_GUIDES_TRACK_3,
    SEED_GUIDES_TRACK_4,
    BLOG_ENRICHMENT_BY_SLUG,
    VERTICAL_ARTICLES,
    VERTICAL_GUIDES,
    // The seeded ad slots (the header banner among them).
    DEFAULT_AD_SLOTS,
  ]);
  assert.ok(corpus.length > 3000, `${corpus.length} strings`);
  // The modules already hold tokens: the tokenizer is checked on the text as
  // it was written (read at the WRITTEN values), as it meets stored rows the
  // admin edited.
  let converted = 0;
  let alreadyTokens = 0;
  for (const original of corpus) {
    alreadyTokens += findSettingsTokens(original).length;
    const literal = applySettingsText(original, W);
    const r = tokenizeSettingsLiterals(literal);
    converted += r.converted.length;
    assert.equal(applySettingsText(r.text, W), literal, literal.slice(0, 120));
    assert.equal(tokenizeSettingsLiterals(r.text).text, r.text, `not idempotent: ${literal.slice(0, 120)}`);
    assert.deepEqual(findSettingsTokens(applySettingsText(r.text, W)), []);
    // Tokenizing the module text itself keeps every token and reads the same.
    const again = tokenizeSettingsLiterals(original).text;
    assert.equal(applySettingsText(again, W), literal, `tokens kept: ${literal.slice(0, 120)}`);
    assert.ok(findSettingsTokens(again).length >= findSettingsTokens(original).length, `a token lost: ${literal.slice(0, 120)}`);
  }
  assert.ok(converted > 150, `only ${converted} conversions of the literal text`);
  assert.ok(alreadyTokens > 400, `only ${alreadyTokens} tokens in the modules`);
});

// ---------------------------------------------------------------------------
// Codemod and invariant check

test("the codemod writes tokens only into editable strings of site files", () => {
  const source = [
    'import { thing } from "./0.5%-module";',
    "export const DATA = {",
    '  name: "Payvify",',
    '  fee: "Payvify charges a 0.5% flat fee.",',
    '  className: "w-0.5%",',
    "  code: \"const label = 'Payvify charges a 0.5% fee';\",",
    '  pattern: "Payvify charges a 0.5% flat fee.",',
    "};",
    "export const WINDOW = `Invoices expire after a set window, 30 minutes by default. ${DATA.name}`;",
    "export function Card() {",
    '  return <p title="Payvify 0.5% fee">Payvify charges a 0.5% flat fee.</p>;',
    "}",
  ].join("\n");
  const r = codemodSource("src/lib/example.tsx", source);
  assert.equal(r.error, undefined);
  assert.ok(r.next);
  const next = r.next!;
  assert.match(next, /fee: "Payvify charges a \{\{fee_percent\}\} flat fee\.",/);
  assert.match(next, /`Invoices expire after a set window, \{\{invoice_expiry\}\} by default\. \$\{DATA\.name\}`/);
  assert.match(next, /import \{ thing \} from "\.\/0\.5%-module";/);
  assert.match(next, /className: "w-0\.5%"/);
  assert.match(next, /code: "const label = 'Payvify charges a 0\.5% fee';"/);
  assert.match(next, /pattern: "Payvify charges a 0\.5% flat fee\."/);
  assert.match(next, /<p title="Payvify 0\.5% fee">Payvify charges a 0\.5% flat fee\.<\/p>/);
  const kinds = r.findings.map((f) => `${f.kind}:${f.line}`);
  assert.ok(kinds.includes("convert:4") && kinds.includes("convert:9"), kinds.join(" "));
  assert.ok(r.findings.some((f) => f.kind === "report" && /JSX text/.test(f.reason ?? "")));
  assert.ok(r.findings.some((f) => f.kind === "report" && /JSX attribute/.test(f.reason ?? "")));
  assert.ok(r.findings.some((f) => f.kind === "report" && /code sample/.test(f.reason ?? "")));
  assert.ok(r.findings.some((f) => f.kind === "report" && /match pattern/.test(f.reason ?? "")));
  // The rewritten file renders back to the original.
  assert.deepEqual(invariantReport("src/lib/example.tsx", source, next), { differences: [], leftovers: [] });
  // Escapes and the WRITTEN rendering: an escaped dollar in a template stays as written.
  const escaped = "export const A = `Every \\$1,000 of payments costs a \\$5 fee and you keep \\$995.`;";
  const e = codemodSource("src/lib/escaped.ts", escaped);
  assert.equal(e.next, "export const A = `Every \\$1,000 of payments costs a {{fee_of:1000}} fee and you keep {{net_of:1000}}.`;");
  // Docs, plugins and generated files are reported, never written.
  assert.equal(codemodSource("docs/NOTES.md", "Payvify charges a 0.5% flat fee.").next, null);
  assert.equal(codemodSource("plugins/x/readme.txt", "Payvify charges a 0.5% flat fee.").findings[0].kind, "report");
  const generated = "// Generated by scripts/build-plugins.mjs. Do not edit by hand.\nexport const A = \"Payvify charges a 0.5% flat fee.\";";
  assert.equal(codemodSource("src/lib/generated.ts", generated).next, null);
  // API routes answer with JSON that never passes through the tokens.
  assert.equal(codemodSource("src/app/api/x/route.ts", 'export const M = "Payvify charges a 0.5% flat fee.";').next, null);
});

test("the invariant check reports every change, a removed token and a token left raw", () => {
  const before = 'export const A = "Payvify charges a 0.5% flat fee.";\nexport const B = "At {{fee_limit}} they pause.";';
  const good = 'export const A = "Payvify charges a {{fee_percent}} flat fee.";\nexport const B = "At {{fee_limit}} they pause.";';
  assert.deepEqual(invariantReport("src/lib/a.ts", before, good), { differences: [], leftovers: [] });
  const wrongFlag = good.replace("{{fee_percent}}", "{{fee_percent,dp2}}");
  const r1 = invariantReport("src/lib/a.ts", before, wrongFlag);
  assert.equal(r1.differences.length, 1);
  assert.match(r1.differences[0], /changed {2}L1 -> L1[\s\S]*0\.50% flat fee/);
  const removed = good.replace("{{fee_limit}}", "$5");
  assert.match(invariantReport("src/lib/a.ts", before, removed).differences.join("\n"), /token removed: \{\{fee_limit\}\}/);
  const malformed = good.replace("{{fee_percent}}", "{{fee_percent,xx}}");
  const r3 = invariantReport("src/lib/a.ts", before, malformed);
  assert.deepEqual(r3.leftovers, ["L1 {{fee_percent,xx}}"]);
  // JSX text rewritten as an expression is the same text.
  const jsx = "export const C = () => <p>Accept 11 coins on 9 networks</p>;";
  const jsxNew = 'export const C = () => <p>{t("Accept {{coin_count}} coins on {{network_count}} networks")}</p>;';
  assert.deepEqual(invariantReport("src/components/C.tsx", jsx, jsxNew), { differences: [], leftovers: [] });
});

// ---------------------------------------------------------------------------
// Client provider and server cache

test("the client provider gives the values, and the WRITTEN values without it", () => {
  function Probe() {
    const { values, t, tDeep } = useSettingsText();
    return createElement("p", null, `${values.feePercent}|${t("{{invoice_expiry}}")}|${tDeep({ a: "{{network_count}}" }).a}`);
  }
  assert.equal(renderToStaticMarkup(createElement(Probe)), "<p>0.5|30 minutes|9</p>");
  assert.equal(
    renderToStaticMarkup(createElement(SettingsTextProvider, { values: NON_DEFAULT }, createElement(Probe))),
    "<p>0.75|45 minutes|8</p>"
  );
  assert.equal(
    renderToStaticMarkup(
      createElement(SettingsTextProvider, { values: NON_DEFAULT }, createElement(SettingsText, { text: "Pay within {{invoice_expiry}}." }))
    ),
    "Pay within 45 minutes."
  );
  // Older two-field values still render every token.
  assert.equal(renderToStaticMarkup(createElement(SettingsTextProvider, { values: LIVE }, createElement(SettingsText, { text: "{{fee_limit}} / {{rail_count}}" }))), "$150 / 22");
});

test("the server values are read once and follow a saved setting at once", async () => {
  const saved = globalThis.__payvifyRuntimeConfigCache;
  try {
    invalidateSettingsTextCache();
    globalThis.__payvifyRuntimeConfigCache = { expiresAt: Date.now() + 60_000, data: buildResolvedConfig(PLATFORM_ROW, NON_DEFAULT_SETTINGS) };
    const first = await getSettingsTextValues();
    assert.equal(first.feePercent, 0.75);
    assert.equal(first.railCount, 21);
    // No database here: the affiliate settings fall back to the WRITTEN values.
    assert.equal(first.affiliateSharePercent, 20);
    assert.equal(await getSettingsTextValues(), first, "cached");
    // Callers that arrive while a read is in progress share that read.
    const one = getSettingsTextValues();
    const two = getSettingsTextValues();
    assert.equal(one, two, "one read in flight");
    assert.equal(await one, first);
    // Saving a setting replaces the runtime configuration: the values follow.
    globalThis.__payvifyRuntimeConfigCache = { expiresAt: Date.now() + 60_000, data: buildResolvedConfig(PLATFORM_ROW, { platform_fee_bps: "100" }) };
    const next = await getSettingsTextValues();
    assert.equal(next.feePercent, 1);
    assert.equal(next.railCount, 22);
    // No settings at all: the WRITTEN values, never an error.
    globalThis.__payvifyRuntimeConfigCache = undefined;
    invalidateSettingsTextCache();
    assert.deepEqual(await getSettingsTextValues(), W);
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
    invalidateSettingsTextCache();
  }
});
