/**
 * The review fixes of the "everything dynamic" change: the new tokens and
 * flags (an offset on the invoice window, the window in seconds, the minimum
 * and the white-label threshold as amounts, the white-label total and months,
 * cents, "a" or "an", the noun alone, the wait a network's confirmations take,
 * the lists of coins and networks switched on), the rounding of large
 * amounts, the paused-pair sentence, the home description, the planner's
 * guards, and the converted content at the written and at other values.
 *
 * Pure: no database (DATABASE_URL is removed), no async page rendered.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  SETTINGS_TEXT_BLOCK_SECONDS,
  SETTINGS_TEXT_NETWORKS,
  SETTINGS_TEXT_NETWORK_NAMES,
  SETTINGS_TEXT_RAILS,
  SETTINGS_TOKEN_NAMES,
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  findSettingsTokens,
  indefiniteArticle,
  parseSettingsToken,
  type SettingsTextValues,
} from "../src/lib/settings-text";
import { buildSettingsTextValues } from "../src/lib/settings-text-server";
import { buildResolvedConfig } from "../src/lib/runtime-config";
import { MAINNET_RAILS } from "../src/lib/rail-controls";
import { ALL_SUPPORTED_NETWORKS } from "../src/lib/chain-constants";
import type { PlatformSettingsRow } from "../src/lib/db";
import { NETWORK_DISPLAY_NAMES } from "../src/components/integrations/coins";
import { pausedPairsSentence, pausedRailKeysFromValues, withPausedPairsNote } from "../src/lib/paused-pairs-text";
import { homeMetaDescription } from "../src/components/home/home-meta";
import {
  AD_SLOT_TEXT_FIXES,
  SETTINGS_TOKEN_MAX_LINE,
  droppedSettingsToken,
  planSettingsTokenRow,
} from "../src/lib/content-settings-tokens";
import { DEFAULT_AD_SLOTS } from "../src/lib/seed-ad-slots";
import { SEED_GUIDES_TRACK_3 } from "../src/lib/seed-guides-track3";
import { SEED_BLOG_LOT_1 } from "../src/lib/seed-blog-lot1";
import { NETWORKS_COMMERCIAL_DATA } from "../src/lib/commercial/networks-data";
import { ACCEPT_TOKENS_DATA } from "../src/lib/commercial/accept-data";
import { buildAffiliateFaqs } from "../src/app/affiliates/affiliate-faqs";
import { IntegrationGuide } from "../src/components/integrations/IntegrationGuide";
import { getIntegration, integrationHref, pluginReleaseFor } from "../src/lib/integrations";
import { rawSettingsTokens } from "../scripts/verify/lib/site-audit";

// Nothing here may reach a database.
delete process.env.DATABASE_URL;

const W = WRITTEN_SETTINGS_TEXT_VALUES;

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

/** Fee 0.75%, window 45 minutes, minimum $1, white-label 0.3% from $15,000, Dogecoin at 10 and off, Litecoin at 4. */
const OTHER = buildSettingsTextValues(
  buildResolvedConfig(PLATFORM_ROW, {
    platform_fee_bps: "75",
    fee_balance_limit_usd: "8",
    invoice_expiry_minutes: "45",
    min_invoice_usd: "1",
    max_invoice_usd: "250000",
    whitelabel_surcharge_bps: "30",
    whitelabel_free_threshold_usd: "15000",
    confirmations_dogecoin: "10",
    confirmations_litecoin: "4",
    chain_enabled_dogecoin: "false",
  }),
  { defaultSharePct: 18, minPayoutUsd: 80 }
);

const t = (text: string, values: SettingsTextValues = W) => applySettingsText(text, values);

// ---------------------------------------------------------------------------
// The engine

test("the copies in settings-text.ts match the code: every pair, network names, block times", () => {
  assert.deepEqual([...SETTINGS_TEXT_RAILS], MAINNET_RAILS.map((r) => r.key));
  for (const net of SETTINGS_TEXT_NETWORKS) {
    assert.equal(SETTINGS_TEXT_BLOCK_SECONDS[net], ALL_SUPPORTED_NETWORKS[net].avgBlockTimeSec, net);
    assert.equal(SETTINGS_TEXT_NETWORK_NAMES[net], NETWORK_DISPLAY_NAMES[net], net);
  }
  // The values carry the pairs switched on, with the rule the counts use.
  assert.deepEqual(OTHER.enabledRails, MAINNET_RAILS.map((r) => r.key).filter((k) => k !== "dogecoin:DOGE"));
  assert.equal(OTHER.enabledRails.length, OTHER.railCount);
});

test("the invoice window with an offset, in minutes and in seconds", () => {
  assert.equal(t("{{invoice_expiry:+2}}"), "32 minutes");
  assert.equal(t("{{invoice_expiry:-1.5,num}}"), "28.5");
  assert.equal(t("{{invoice_expiry:-1,num}}:50"), "29:50");
  assert.equal(t("{{invoice_expiry,sec}} / {{invoice_expiry:+2,sec}}"), "1,800 / 1,920");
  assert.equal(t("{{invoice_expiry:+2}} / {{invoice_expiry:-1.5,num}}", OTHER), "47 minutes / 43.5");
  assert.equal(t("{{invoice_expiry:+0}}"), "30 minutes");
  // Whole hours stay hours; an offset that leaves them is in minutes.
  assert.equal(t("{{invoice_expiry}} / {{invoice_expiry:+2}}", { ...W, invoiceExpiryMinutes: 60 }), "1 hour / 62 minutes");
  // Not tokens: an offset without a sign, on another token, or with a flag that does not fit.
  for (const raw of ["{{invoice_expiry:2}}", "{{fee_percent:+2}}", "{{invoice_expiry,sec,adj}}", "{{invoice_expiry:+x}}", "{{blocks:+base}}"]) {
    assert.equal(t(raw), raw);
    assert.equal(parseSettingsToken(raw), null, raw);
  }
});

test("the minimum, the maximum and the white-label threshold as amounts", () => {
  assert.equal(t("${{fee_units:min}} / ${{net_units:min}}"), "$0.0025 / $0.4975");
  assert.equal(t("${{fee_units:min}} / ${{net_units:min}}", OTHER), "$0.0075 / $0.9925");
  assert.equal(t("{{wl_fee_of:threshold}}"), "$100");
  assert.equal(t("{{wl_fee_of:threshold}}", OTHER), "$45");
  assert.equal(t("{{fee_of:max,short}}"), "$5k");
  assert.equal(t("{{fee_of:minimum}}"), "{{fee_of:minimum}}");
});

test("the white-label total and the months a monthly volume takes to reach the threshold", () => {
  assert.equal(t("{{wl_total_of:5000}} / {{wl_months:5000,word}}"), "$50 / four");
  assert.equal(t("{{wl_total_of:5000}} / {{wl_months:5000,word}}", OTHER), "$52.50 / three");
  // Rounded up: $22,000 at $5,000 a month is passed in month five.
  assert.equal(t("{{wl_months:5000}}", { ...W, whitelabelFreeThresholdUsd: 22000 }), "5");
  assert.equal(t("{{wl_months:5000}}", { ...W, whitelabelFreeThresholdUsd: 0 }), "0");
});

test("an amount in cents", () => {
  const cases: Array<[number, string, string]> = [
    [0.5, "{{fee_of:1,cents}}", "half a cent"],
    [0.5, "{{fee_of:5,cents}}", "2.5 cents"],
    [0.75, "{{fee_of:1,cents}}", "0.75 cents"],
    [1, "{{fee_of:1,cents}}", "1 cent"],
    [0, "{{fee_of:1,cents}}", "nothing"],
    [0.5, "{{fee_of:500,cents}}", "$2.50"],
  ];
  for (const [feePercent, token, shown] of cases) assert.equal(t(token, { ...W, feePercent }), shown, `${token} at ${feePercent}%`);
  assert.equal(t("{{wl_fee_of:1,cents}}", OTHER), "0.3 cents");
  assert.equal(t("{{fee_of:1,cents,dp2}}"), "{{fee_of:1,cents,dp2}}");
});

test("a or an, read as people say the value", () => {
  const cases: Array<[string, "a" | "an"]> = [
    ["8%", "an"], ["11-minute", "an"], ["18%", "an"], ["$8", "an"], ["$80,000", "an"], ["$11k", "an"], ["800", "an"],
    ["0.8%", "a"], ["1,100", "a"], ["180", "a"], ["30-minute", "a"], ["$5", "a"], ["$1M", "a"],
    ["eight-block", "an"], ["eleven", "an"], ["one-minute", "a"], ["hour", "an"], ["six blocks", "a"],
  ];
  for (const [text, article] of cases) assert.equal(indefiniteArticle(text), article, text);
  assert.equal(t("Speed matters with {{invoice_expiry,adj,a}} window"), "Speed matters with a 30-minute window");
  assert.equal(t("{{invoice_expiry,adj,a}}", { ...W, invoiceExpiryMinutes: 80 }), "an 80-minute");
  assert.equal(t("{{invoice_expiry,adj,a,cap}}", { ...W, invoiceExpiryMinutes: 11 }), "An 11-minute");
  assert.equal(t("{{invoice_expiry,adj,title,a}}"), "a 30-Minute");
  assert.equal(t("has {{fee_limit,a}} limit", OTHER), "has an $8 limit");
  assert.equal(t("paying {{affiliate_share,a}} recurring share", OTHER), "paying an 18% recurring share");
  assert.equal(t("with {{affiliate_min_payout,a}} minimum", OTHER), "with an $80 minimum");
});

test("the noun alone agrees with the count", () => {
  assert.equal(t("{{confirmations:dogecoin,word}} one-minute {{blocks:dogecoin,unit}}"), "six one-minute blocks");
  assert.equal(t("{{confirmations:dogecoin,word}} one-minute {{blocks:dogecoin,unit}}", { ...W, confirmations: { dogecoin: 1 } }), "one one-minute block");
  assert.equal(t("{{confirmations:base}} block {{confirmations:base,unit}}"), "2 block confirmations");
  assert.equal(t("{{confirmations:bitcoin}} block {{confirmations:bitcoin,unit}}"), "1 block confirmation");
  assert.equal(t("{{blocks:base,unit,word}}"), "{{blocks:base,unit,word}}");
});

test("the wait a network's confirmations take", () => {
  assert.equal(t("{{wait:litecoin}} / {{wait:litecoin,word}} / {{wait:dogecoin}} / {{wait:bitcoin}} / {{wait:base}}"), "5 minutes / five minutes / 6 minutes / 10 minutes / 4 seconds");
  assert.equal(t("{{wait:litecoin,word}} / {{wait:dogecoin}}", OTHER), "ten minutes / 10 minutes");
  assert.equal(t("{{wait:litecoin}}", { ...W, confirmations: { litecoin: 1 } }), "3 minutes");
  assert.equal(t("{{wait:bitcoin}}", { ...W, confirmations: { bitcoin: 6 } }), "1 hour");
});

test("the coins and networks switched on, listed", () => {
  assert.equal(t("{{coin_list}}"), "USDC, USDT, EURC, ETH, POL, BNB, SOL, BTC, LTC, DOGE and TRX");
  assert.equal(t("{{network_list}}"), "Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON");
  assert.equal(t("{{coin_list}} on {{network_list}}", OTHER), "USDC, USDT, EURC, ETH, POL, BNB, SOL, BTC, LTC and TRX on Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin and TRON");
  // A coin still on elsewhere stays listed when one of its pairs is off.
  assert.ok(t("{{coin_list}}", { ...W, enabledRails: SETTINGS_TEXT_RAILS.filter((k) => k !== "base:EURC") }).includes("EURC"));
});

test("large amounts render exactly, and halves still round up", () => {
  assert.equal(t("{{net_units:3000000}}"), "2,985,000");
  assert.equal(t("{{fee_units:1000000000}} / {{net_units:1000000000}}"), "5,000,000 / 995,000,000");
  assert.equal(t("{{fee_of:1000000000,dp2}}"), "$5,000,000.00");
  assert.equal(t("{{fee_percent}}", { ...W, feePercent: 0.125 }), "0.13%");
  assert.equal(t("{{fee_of:100}}", { ...W, feePercent: 2.675 }), "$2.68");
  assert.equal(t("{{fee_of:100}}", { ...W, feePercent: 1.005 }), "$1.01");
  assert.equal(t("{{fee_of:100}}", { ...W, feePercent: 14.995 }), "$15");
});

// ---------------------------------------------------------------------------
// Paused pairs, the home description, the verify check

test("the paused-pair sentence names what customers cannot choose now", () => {
  assert.equal(pausedPairsSentence([]), "");
  assert.equal(pausedPairsSentence(["dogecoin:DOGE"]), "Paused by Payvify right now: DOGE on Dogecoin.");
  assert.equal(
    pausedPairsSentence(["polygon:USDT", "dogecoin:DOGE", "polygon:USDC", "nope:XYZ"]),
    "Paused by Payvify right now: USDC and USDT on Polygon; DOGE on Dogecoin."
  );
  assert.deepEqual(pausedRailKeysFromValues(OTHER), ["dogecoin:DOGE"]);
  assert.deepEqual(pausedRailKeysFromValues(W), []);
  const list = "22 network and coin pairs: USDC, ... and TRX on TRON.";
  assert.equal(withPausedPairsNote(list, ["dogecoin:DOGE"]), `${list} Paused by Payvify right now: DOGE on Dogecoin.`);
  assert.equal(withPausedPairsNote(list, []), list);
  assert.equal(withPausedPairsNote("Customers pay with USDC.", ["dogecoin:DOGE"]), "Customers pay with USDC.");
});

test("a plugin guide keeps its list of 22 pairs and names the paused ones, on the page and in the FAQ data", () => {
  const woo = getIntegration("woocommerce")!;
  const render = (values: SettingsTextValues, paused: readonly string[]) =>
    renderToStaticMarkup(createElement(IntegrationGuide, { entry: woo, release: pluginReleaseFor(woo), path: integrationHref(woo), settingsText: values, pausedRails: paused }));
  const html = render(OTHER, ["dogecoin:DOGE"]);
  assert.ok(html.includes("22 network and coin pairs in all"));
  const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1];
  assert.ok(json.includes("Bitcoin; Litecoin; Dogecoin; USDT and TRX on TRON. Customers see only the coins you added a payout address for. Paused by Payvify right now: DOGE on Dogecoin."));
  assert.ok(!render(W, []).includes("Paused by Payvify right now"));
  assert.deepEqual(findSettingsTokens(html), []);
});

test("the home description names only the coins and networks switched on", () => {
  assert.equal(
    t(homeMetaDescription(W)),
    "Accept USDC, USDT, BTC, SOL, ETH, TRX, LTC and DOGE straight into your own wallet on 9 networks, from Base and Solana to TRON. No custody, no chargebacks."
  );
  assert.equal(
    t(homeMetaDescription(OTHER), OTHER),
    "Accept USDC, USDT, BTC, SOL, ETH, TRX and LTC straight into your own wallet on 8 networks, from Base and Solana to TRON. No custody, no chargebacks."
  );
  const noTron = { ...W, enabledRails: SETTINGS_TEXT_RAILS.filter((k) => !k.startsWith("tron:")) };
  assert.ok(!homeMetaDescription(noTron).includes("TRON") && !homeMetaDescription(noTron).includes("TRX"));
});

test("the verify suite's raw-token check knows every token name", () => {
  for (const name of SETTINGS_TOKEN_NAMES) {
    const token = name === "blocks" || name === "confirmations" || name === "wait" ? `{{${name}:base}}` : `{{${name}}}`;
    assert.deepEqual(rawSettingsTokens(`<p>${token}</p>`), [token], name);
  }
  assert.deepEqual(rawSettingsTokens("<pre>{{ order.total }} {{order_id}}</pre>"), []);
});

// ---------------------------------------------------------------------------
// The bootstrap planner

test("the planner never drops a token the stored text has, and leaves very long lines alone", () => {
  assert.equal(droppedSettingsToken("Pauses at {{fee_limit}}.", "Pauses at $5."), "fee_limit");
  assert.equal(droppedSettingsToken("Pauses at {{fee_limit}}.", "Pauses at {{fee_limit,a}}."), null);
  assert.equal(droppedSettingsToken("Pauses at $5.", "Pauses at $5."), null);
  // (b) on a line longer than the limit: a note, no change.
  const long = `Payvify charges a 0.5% flat fee. ${"nine networks and 22 pairs, 11 coins ".repeat(Math.ceil(SETTINGS_TOKEN_MAX_LINE / 30))}`;
  const plan = planSettingsTokenRow("guides", { id: "guide_not_in_modules", intro_markdown: long });
  assert.equal(plan.changes.length, 0);
  assert.ok(plan.notes.some((n) => n.column === "intro_markdown" && /over 10000 characters/.test(n.reason)), JSON.stringify(plan.notes));
  // The same text on short lines is tokenized.
  const short = planSettingsTokenRow("guides", { id: "guide_not_in_modules", intro_markdown: "Payvify charges a 0.5% flat fee." });
  assert.equal(short.changes[0]?.updated, "Payvify charges a {{fee_percent}} flat fee.");
});

test("the seeded footer banner loses its test-network claim; a banner the admin rewrote is kept", () => {
  const slot = DEFAULT_AD_SLOTS.find((s) => s.slot_key === "footer_banner")!;
  assert.ok(!/sepolia|sandbox|testnet/i.test(slot.html_code));
  const [stale, fixed] = AD_SLOT_TEXT_FIXES.footer_banner[0];
  const stored = slot.html_code.replace(fixed, stale);
  assert.notEqual(stored, slot.html_code);
  const plan = planSettingsTokenRow("ad_slots", { slot_key: "footer_banner", html_code: stored });
  assert.deepEqual(plan.changes.map((c) => [c.column, c.source, c.updated === slot.html_code]), [["html_code", "module", true]]);
  const edited = planSettingsTokenRow("ad_slots", { slot_key: "footer_banner", html_code: "<div>Our own sponsor text, Base Sepolia sandbox.</div>" });
  assert.equal(edited.changes.length, 0);
});

// ---------------------------------------------------------------------------
// The converted content

function guideText(slug: string): string {
  const g = SEED_GUIDES_TRACK_3.find((x) => x.slug === slug);
  assert.ok(g, slug);
  return JSON.stringify(g);
}

test("the headless guide: the window and every figure worked out from it follow the setting", () => {
  const raw = guideText("headless-ecommerce-custom-cart-crypto-checkout");
  const at = (v: SettingsTextValues) => t(raw, v);
  for (const s of ["(e.g., 32 minutes) slightly beyond Payvify's 30-minute invoice", "With Payvify's 30-Minute Window", "Exact Payment Within 30m", "Abandoned Checkout (>32m)", "Arrives at Min 42", "(32m), never racing an invoice at minute 29."]) {
    assert.ok(at(W).includes(s), s);
  }
  for (const s of ["(e.g., 47 minutes) slightly beyond Payvify's 45-minute invoice", "With Payvify's 45-Minute Window", "Exact Payment Within 45m", "Abandoned Checkout (>47m)", "Arrives at Min 57", "(47m), never racing an invoice at minute 44."]) {
    assert.ok(at(OTHER).includes(s), s);
  }
  assert.ok(!/\b30[- ]?(?:minutes?|m\b)|\b32m|1,800/.test(at(OTHER)), "a written window is left");
  const rest = t(guideText("rest-api-invoice-lifecycle-idempotent-checkout"), OTHER);
  assert.ok(rest.includes("Duplicate Click (<43.5m old)") && rest.includes("Quote Window Elapsed (45 min)"));
});

test("the WooCommerce and micropayment articles: hold time, window and minimum agree", () => {
  const woo = JSON.stringify(SEED_BLOG_LOT_1.find((a) => a.slug === "woocommerce-checkout-conversion-rate-crypto-payments"));
  assert.ok(t(woo).includes("to \\`35 minutes\\` so limited-inventory SKUs stay reserved throughout Payvify's 30-minute checkout window") || t(woo).includes("to `35 minutes` so limited-inventory SKUs stay reserved throughout Payvify's 30-minute checkout window"));
  assert.ok(t(woo, OTHER).includes("50 minutes") && t(woo, OTHER).includes("Payvify's 45-minute checkout window"));
  const micro = JSON.stringify(SEED_BLOG_LOT_1.find((a) => a.slug === "micropayments-economics-why-cards-fail-under-10-dollars"));
  assert.ok(t(micro).includes("down to $0.50 USD (where the 0.50% platform fee equals $0.0025 and the merchant receives $0.4975 USDC"));
  assert.ok(t(micro, OTHER).includes("down to $1 USD (where the 0.75% platform fee equals $0.0075 and the merchant receives $0.9925 USDC"));
  assert.ok(t(micro, OTHER).includes("right down to $1 USD"));
});

test("network and coin pages: confirmations with their time, the noun with its count, the checkout's own words", () => {
  const ltc = NETWORKS_COMMERCIAL_DATA.litecoin;
  assert.equal(t(ltc.metaDescription), "Accept Litecoin directly into your own LTC wallet. Each payment is matched by its exact amount and counted after two blocks, about five minutes. 0.5% fee.");
  assert.match(t(ltc.metaDescription, OTHER), /counted after four blocks, about ten minutes\. 0\.75% fee\./);
  assert.ok(ltc.idealUseCases.some((u) => t(u.description, OTHER).startsWith("Payvify counts a payment after four blocks, about ten minutes,")));
  assert.match(t(NETWORKS_COMMERCIAL_DATA.base.faqs[1].answer, { ...W, confirmations: { base: 1 } }), /^Payvify requires 1 block confirmation on Base Mainnet \(~2 seconds total wall-clock time\)/);
  assert.match(t(NETWORKS_COMMERCIAL_DATA.dogecoin.heroSubtitle, { ...W, confirmations: { dogecoin: 1 } }), /counts it after one one-minute block\.$/);
  const mempool = ACCEPT_TOKENS_DATA.btc.faqs.find((f) => /first block confirmation/.test(f.question))!.answer;
  assert.match(t(mempool), /'Detected in the Bitcoin mempool — waiting for 1 block confirmation'/);
  assert.match(t(mempool, { ...W, confirmations: { bitcoin: 2 } }), /waiting for 2 block confirmations'/);
});

test("affiliate FAQs name every network on and describe the VIP tier against the default share", () => {
  const faqs = buildAffiliateFaqs(OTHER);
  assert.match(faqs[0].answer, /across Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin and TRON\.$/);
  assert.match(faqs[1].answer, /^Commissions from all 8 supported blockchains/);
  assert.match(faqs[3].answer, /overrides above the default 18% via \/contact\./);
  assert.deepEqual(findSettingsTokens(JSON.stringify(faqs)), []);
});
