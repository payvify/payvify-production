import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ACCEPT_TOKENS_DATA, ACCEPT_TOKEN_LIST } from "../src/lib/commercial/accept-data";
import { NETWORKS_COMMERCIAL_DATA, NETWORKS_COMMERCIAL_LIST } from "../src/lib/commercial/networks-data";
import { COMPARE_PAGES_DATA, COMPARE_PAGES_LIST } from "../src/lib/commercial/compare-data";
import { SOLUTIONS_INDUSTRY_DATA, SOLUTIONS_INDUSTRY_LIST, savingsAtFee } from "../src/lib/commercial/solutions-data";
import {
  ALL_RAILS_ON,
  coinOfLabel,
  coinPausedText,
  finalityForLiveCount,
  listWithAnd,
  liveRailsFrom,
  networkCoins,
  networkPausedText,
} from "../src/lib/commercial/live-rails";
import { COVERAGE_ROWS, CoverageMatrixView, coverageHeading } from "../src/components/home/CoverageMatrix";
import { PausedBadge, PausedNotice } from "../src/components/commercial/PausedNotice";
import { FeeCalculator } from "../src/components/FeeCalculator";
import { ProcessorComparisonMatrix } from "../src/components/ProcessorComparisonMatrix";
import { SettingsTextProvider } from "../src/components/SettingsTextProvider";
import { getDictionary } from "../src/i18n";
import type { PlatformSettingsRow } from "../src/lib/db";
import { MAINNET_RAILS } from "../src/lib/rail-controls";
import { buildResolvedConfig } from "../src/lib/runtime-config";
import { buildSettingsTextValues } from "../src/lib/settings-text-server";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  applySettingsTextDeep,
  findSettingsTokens,
  hasSettingsTokens,
  resolveSettingsTextValues,
  type ResolvedSettingsTextValues,
} from "../src/lib/settings-text";

// G2 (commercial pages, fee calculator, comparison and coverage tables).
// Pure: nothing here reads the database, renders an async page or calls
// getSettingsTextValues(); the values are built from settings rows.
delete process.env.DATABASE_URL;

const ROOT = join(__dirname, "..");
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

/**
 * Settings a super admin could save: fee 0.75%, maximum invoice $250,000,
 * different confirmations, TRON switched off, USDT on Polygon and EURC on
 * Base switched off.
 */
const CHANGED_SETTINGS: Record<string, string> = {
  platform_fee_bps: "75",
  max_invoice_usd: "250000",
  confirmations_polygon: "5",
  confirmations_bsc: "4",
  confirmations_litecoin: "3",
  confirmations_dogecoin: "10",
  confirmations_bitcoin: "2",
  chain_enabled_tron: "false",
  disabled_rails_json: JSON.stringify(["polygon:USDT", "base:EURC"]),
};
const CHANGED_CONFIG = buildResolvedConfig(PLATFORM_ROW, CHANGED_SETTINGS);
const CHANGED: ResolvedSettingsTextValues = buildSettingsTextValues(CHANGED_CONFIG, null);
const CHANGED_RAILS = liveRailsFrom(CHANGED_CONFIG);
const ALL_ON_CONFIG = buildResolvedConfig(PLATFORM_ROW, {});

/** Every string inside a value, however deeply nested. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => strings(v, out));
  return out;
}

const DATA = {
  accept: ACCEPT_TOKEN_LIST,
  networks: NETWORKS_COMMERCIAL_LIST,
  compare: COMPARE_PAGES_LIST,
  solutions: SOLUTIONS_INDUSTRY_LIST,
};

/** The visible text of server-rendered markup. */
function textOf(html: string): string {
  return html
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");
}

test("the settings used here are the ones a super admin can save", () => {
  assert.equal(CHANGED.feePercent, 0.75);
  assert.equal(CHANGED.maxInvoiceUsd, 250000);
  assert.deepEqual(
    { polygon: CHANGED.confirmations.polygon, bsc: CHANGED.confirmations.bsc, litecoin: CHANGED.confirmations.litecoin, dogecoin: CHANGED.confirmations.dogecoin, bitcoin: CHANGED.confirmations.bitcoin },
    { polygon: 5, bsc: 4, litecoin: 3, dogecoin: 10, bitcoin: 2 }
  );
  // TRON off (USDT and TRX there), USDT on Polygon and EURC on Base off: 18 pairs on 8 networks, TRX gone.
  assert.deepEqual([CHANGED.networkCount, CHANGED.coinCount, CHANGED.railCount], [8, 10, 18]);
  const allOn = buildSettingsTextValues(ALL_ON_CONFIG, null);
  assert.deepEqual([allOn.networkCount, allOn.coinCount, allOn.railCount], [9, 11, 22]);
});

// ---------------------------------------------------------------------------
// The commercial data

test("every token in the commercial data is a valid one, and none is left after rendering", () => {
  let tokens = 0;
  for (const [name, list] of Object.entries(DATA)) {
    for (const text of strings(list)) {
      for (const m of text.matchAll(/\{\{[^{}]*\}\}/g)) {
        assert.ok(hasSettingsTokens(m[0]), `${name}: not a valid token ${m[0]} in "${text.slice(0, 80)}"`);
        tokens++;
      }
    }
    for (const values of [W, CHANGED]) {
      for (const text of strings(applySettingsTextDeep(list, values))) {
        assert.deepEqual(findSettingsTokens(text), [], `${name}: a token left in "${text.slice(0, 80)}"`);
      }
    }
  }
  assert.ok(tokens >= 120, `${tokens} tokens in the commercial data`);
});

test("rendered at the values it was written with, the commercial data is the text as written", () => {
  const accept = applySettingsTextDeep(ACCEPT_TOKENS_DATA, W);
  assert.equal(accept.usdc.heroTitle, "Accept USDC Payments With 0.5% Flat Fee — Non-Custodial & No KYC");
  assert.equal(accept.usdc.metaTitle, "Accept USDC Payments (0.5% Fee) | Non-Custodial Merchant Gateway — No KYC");
  assert.match(accept.usdc.whyMerchantsChoose[0].description, /a \$250 SaaS invoice settles as \$248\.75 net USD value/);
  assert.equal(accept.sol.whyMerchantsChoose[1].title, "Atomic Multi-Instruction 99.5% / 0.5% Split");
  assert.equal(accept.btc.settlementSpeed, "Instant Mempool (0/1) · ~10m Block");
  assert.match(accept.pol.heroSubtitle, /marks the invoice paid after three confirmations\.$/);
  assert.equal(accept.pol.settlementSpeed, "Seconds · 3 confirmations");
  assert.match(accept.pol.faqs[2].answer, /checks the amount, your address and three confirmations on-chain\.$/);
  assert.equal(accept.bnb.settlementSpeed, "Seconds · 3 confirmations");
  assert.equal(accept.ltc.settlementSpeed, "~2.5 minute blocks · 2 confirmations");
  assert.equal(accept.ltc.metaDescription, "Accept Litecoin straight into your own wallet: priced at the live rate, matched by exact amount and counted after two blocks. 0.5% fee, no chargebacks.");
  assert.equal(accept.ltc.whyMerchantsChoose[2].description, "Exact amount to your address, two confirmations, sender screened against sanctions lists.");
  assert.equal(accept.doge.metaDescription, "Accept Dogecoin directly into your own wallet, priced at the live rate and counted after six one-minute blocks. Flat 0.5% fee, no custody, no chargebacks.");
  assert.equal(accept.doge.settlementSpeed, "~1 minute blocks · 6 confirmations");

  const networks = applySettingsTextDeep(NETWORKS_COMMERCIAL_DATA, W);
  assert.equal(networks.base.metaTitle, "Base Crypto Payment Gateway (USDC & USDT) | 0.5% Non-Custodial Processor");
  assert.equal(networks.bitcoin.specs.finalityLabel, "1 block (configurable)");
  assert.match(networks.bitcoin.rpcReliabilityNote, /instant mempool \(0\/1\) detection/);
  assert.match(networks.polygon.idealUseCases[2].description, /^Fast 3-block finality unlocks/);
  assert.equal(networks.arbitrum.faqs[2].question, "Can Payvify increase its routing fee above 0.5% unexpectedly?");
  assert.match(networks.arbitrum.faqs[1].answer, /the platform maximum, \$1,000,000 by default,/);
  assert.match(networks["bnb-chain"].faqs[3].answer, /offers all 22 network and coin pairs Payvify accepts/);
  assert.match(networks.solana.faqs[1].question, /execute a 99\.5% \/ 0\.5% split on Solana/);
  assert.match(networks.dogecoin.heroSubtitle, /counts it after six one-minute blocks\.$/);

  const compare = applySettingsTextDeep(COMPARE_PAGES_DATA, W);
  const cards = compare["crypto-vs-cards-and-wires"];
  assert.equal(cards.rows[0].optionAValue, "0.50% flat protocol routing");
  assert.equal(cards.rows[4].optionAValue, "0% reserve — 99.5% settles immediately");
  assert.equal(cards.rows[7].optionAValue, "99.5% net retained ($4.975 on $5.00 order)");
  assert.equal(cards.rows[8].optionAValue, "$125 flat fee, 2-second settlement, no wire cap");
  assert.match(cards.metaDescription, /^Data-backed comparison of 0\.5% Layer-2 USDC\/USDT settlement/);
  assert.equal(compare["payvify-vs-traditional-gateways"].rows[2].optionAValue, "0.50% active fee · Hardcoded 5.00% Solidity ceiling");
  assert.equal(compare["payvify-vs-traditional-gateways"].rows[7].optionAValue, "Free plugin with no dependencies, for USD and EUR stores, all 22 coin pairs");

  const solutions = applySettingsTextDeep(SOLUTIONS_INDUSTRY_DATA, W);
  assert.equal(solutions.woocommerce.badge, "Free WordPress Plugin · USD and EUR Stores · All 22 Coin Pairs");
  assert.match(solutions["digital-products"].faqs[1].answer, /\(only 0\.5%, or \$0\.05 on a \$10 item\)\.$/);
  assert.match(solutions.creators.faqs[0].answer, /on a \$5\.00 USDC tip, you receive \$4\.975 directly in your wallet\.$/);
  assert.equal(solutions.freelancers.workflowSteps[2].stepTitle, "3. Receive Instant 99.5% Settlement & Export Tax CSV");
  assert.equal(solutions.saas.metaTitle, "Crypto Payment API for SaaS & AI Platforms | 0.5% USDC Billing & Webhooks");
});

test("the commercial data follows the settings the super admin saves", () => {
  const accept = applySettingsTextDeep(ACCEPT_TOKENS_DATA, CHANGED);
  assert.equal(accept.usdc.heroTitle, "Accept USDC Payments With 0.75% Flat Fee — Non-Custodial & No KYC");
  // $250 less 0.75% is $248.125, shown to the cent.
  assert.match(accept.usdc.whyMerchantsChoose[0].description, /settles as \$248\.13 net USD value/);
  assert.equal(accept.sol.whyMerchantsChoose[1].title, "Atomic Multi-Instruction 99.25% / 0.75% Split");
  assert.equal(accept.btc.settlementSpeed, "Instant Mempool (0/2) · ~10m Block");
  assert.match(accept.pol.heroSubtitle, /after five confirmations\.$/);
  assert.equal(accept.pol.settlementSpeed, "Seconds · 5 confirmations");
  assert.match(accept.bnb.heroSubtitle, /after four confirmations\. The BNB goes straight to your address\.$/);
  assert.match(accept.ltc.metaDescription, /counted after three blocks\. 0\.75% fee, no chargebacks\.$/);
  assert.equal(accept.ltc.settlementSpeed, "~2.5 minute blocks · 3 confirmations");
  assert.match(accept.doge.metaDescription, /counted after ten one-minute blocks\. Flat 0\.75% fee/);
  assert.equal(accept.doge.settlementSpeed, "~1 minute blocks · 10 confirmations");
  assert.match(accept.trx.faqs[1].answer, /^The whole payment goes to your address and the 0\.75% is added/);

  const networks = applySettingsTextDeep(NETWORKS_COMMERCIAL_DATA, CHANGED);
  assert.equal(networks.bitcoin.specs.finalityLabel, "2 blocks (configurable)");
  assert.match(networks.polygon.idealUseCases[2].description, /^Fast 5-block finality/);
  assert.match(networks.arbitrum.faqs[1].answer, /the platform maximum, \$250,000 by default,/);
  assert.match(networks["bnb-chain"].faqs[3].answer, /offers all 18 network and coin pairs Payvify accepts/);

  const cards = applySettingsTextDeep(COMPARE_PAGES_DATA, CHANGED)["crypto-vs-cards-and-wires"];
  assert.equal(cards.rows[0].optionAValue, "0.75% flat protocol routing");
  assert.equal(cards.rows[7].optionAValue, "99.25% net retained ($4.9625 on $5.00 order)");
  assert.equal(cards.rows[8].optionAValue, "$187.50 flat fee, 2-second settlement, no wire cap");

  const solutions = applySettingsTextDeep(SOLUTIONS_INDUSTRY_DATA, CHANGED);
  assert.equal(solutions.woocommerce.badge, "Free WordPress Plugin · USD and EUR Stores · All 18 Coin Pairs");
  assert.match(solutions["digital-products"].faqs[1].answer, /\(only 0\.75%, or \$0\.08 on a \$10 item\)\.$/);
  assert.match(solutions.creators.faqs[0].answer, /you receive \$4\.9625 directly in your wallet\.$/);
});

test("statements left literal on purpose still say what they said", () => {
  // The Litecoin answer and the Dogecoin timing follow the confirmations set in the admin
  // ({{blocks:...}} and {{wait:...}}) and still name the default.
  assert.equal(
    applySettingsText(ACCEPT_TOKENS_DATA.ltc.faqs[1].answer),
    "Payvify waits for two blocks, about five minutes; two is the default and the operator can change it."
  );
  assert.equal(
    applySettingsText(ACCEPT_TOKENS_DATA.doge.whyMerchantsChoose[1].description),
    "About a cent per payment and roughly six minutes to count."
  );
  assert.equal(
    applySettingsText(ACCEPT_TOKENS_DATA.doge.whyMerchantsChoose[1].description, {
      feeLimitUsd: 5,
      feePercent: 0.5,
      confirmations: { dogecoin: 10 },
    }),
    "About a cent per payment and roughly ten minutes to count."
  );
  // The Base answer follows the confirmations and the time they take ({{wait:base}}).
  assert.match(
    applySettingsText(NETWORKS_COMMERCIAL_DATA.base.faqs[1].answer),
    /^Payvify requires 2 block confirmations on Base Mainnet \(~4 seconds total/
  );
  // The $50,000/month answer states both costs at the fee set; the saving (card cost minus
  // the fee), which no token states, is no longer written out.
  const cards = COMPARE_PAGES_DATA["crypto-vs-cards-and-wires"].faqs[1].answer;
  assert.match(applySettingsText(cards), /whereas Payvify at 0\.5% costs \$250\/month \(\$3,000\/year\), before counting prevented chargebacks\./);
  assert.match(
    applySettingsText(cards, { feeLimitUsd: 5, feePercent: 0.75 }),
    /whereas Payvify at 0\.75% costs \$375\/month \(\$4,500\/year\), before counting/
  );
});

test("the savings scenarios are worked out at the fee set in the super admin", () => {
  for (const s of SOLUTIONS_INDUSTRY_LIST) {
    const sc = s.savingsScenario;
    assert.deepEqual(
      savingsAtFee(sc, 0.5),
      { payvifyMonthlyCostUsd: sc.payvifyMonthlyCostUsd, annualSavedUsd: sc.annualSavedUsd },
      `${s.slug}: the written figures are the ones at 0.5%`
    );
  }
  assert.deepEqual(savingsAtFee(SOLUTIONS_INDUSTRY_DATA.freelancers.savingsScenario, 0.75), {
    payvifyMonthlyCostUsd: 60,
    annualSavedUsd: (336 - 60) * 12,
  });
  // Never a negative saving, and a zero or broken fee costs nothing.
  assert.equal(savingsAtFee(SOLUTIONS_INDUSTRY_DATA.freelancers.savingsScenario, 10).annualSavedUsd, 0);
  assert.equal(savingsAtFee(SOLUTIONS_INDUSTRY_DATA.freelancers.savingsScenario, Number.NaN).payvifyMonthlyCostUsd, 0);
});

// ---------------------------------------------------------------------------
// Networks and coins switched off

test("liveRailsFrom follows the network and coin switches", () => {
  for (const rail of MAINNET_RAILS) assert.ok(ALL_RAILS_ON.pairOn(rail.network, rail.currency), rail.key);
  assert.deepEqual(ALL_RAILS_ON.pausedKeys, []);
  assert.deepEqual(liveRailsFrom(ALL_ON_CONFIG).pausedKeys, []);

  const r = CHANGED_RAILS;
  assert.equal(r.networkOn("tron"), false);
  assert.equal(r.networkOn("polygon"), true);
  assert.equal(r.pairOn("polygon", "USDT"), false);
  assert.equal(r.pairOn("polygon", "USDC"), true);
  assert.equal(r.pairOn("base", "EURC"), false);
  assert.equal(r.coinOn("TRX"), false);
  assert.equal(r.coinOn("USDT"), true);
  assert.equal(r.coinOn("EURC"), true, "EURC is still on on Solana");
  assert.deepEqual(r.pausedKeys, MAINNET_RAILS.map((x) => x.key).filter((k) => ["base:EURC", "polygon:USDT", "tron:USDT", "tron:TRX"].includes(k)));
  // The counts in the text and the pairs shown paused agree.
  assert.equal(MAINNET_RAILS.length - r.pausedKeys.length, CHANGED.railCount);
  // A pair that does not exist is never on.
  assert.equal(ALL_RAILS_ON.pairOn("bitcoin", "USDC"), false);
});

test("pause notices say what is paused and what can still be used", () => {
  assert.equal(networkPausedText("Base Mainnet", "base", ALL_RAILS_ON), null);
  assert.equal(
    networkPausedText("TRON Mainnet", "tron", CHANGED_RAILS),
    "Payments on TRON Mainnet are paused by the platform right now: customers cannot choose this network for new payments until it is switched back on. Invoices already created are still verified."
  );
  assert.equal(
    networkPausedText("Polygon Mainnet", "polygon", CHANGED_RAILS),
    "USDT on Polygon Mainnet is paused by the platform right now; customers can still pay with USDC and POL on this network."
  );
  const twoOff = liveRailsFrom({ ...ALL_ON_CONFIG, disabledRails: ["base:USDT", "base:ETH"] });
  assert.equal(
    networkPausedText("Base Mainnet", "base", twoOff),
    "USDT and ETH on Base Mainnet are paused by the platform right now; customers can still pay with USDC and EURC on this network."
  );

  const usdtRows = [
    { name: "BNB Smart Chain", key: "bsc" },
    { name: "Polygon Mainnet", key: "polygon" },
    { name: "TRON Mainnet", key: "tron" },
  ];
  assert.equal(coinPausedText("USDT", usdtRows, ALL_RAILS_ON), null);
  assert.equal(
    coinPausedText("USDT", usdtRows, CHANGED_RAILS),
    "USDT is paused by the platform on Polygon Mainnet and TRON Mainnet right now; customers can still pay in USDT on BNB Smart Chain."
  );
  assert.equal(
    coinPausedText("TRX", [{ name: "TRON Mainnet", key: "tron" }], CHANGED_RAILS),
    "TRX payments are paused by the platform right now: customers cannot choose TRX for new payments until it is switched back on. Invoices already created are still verified."
  );
  // A row without a network page counts as on.
  assert.equal(coinPausedText("TRX", [{ name: "Somewhere", key: null }], CHANGED_RAILS), null);

  const html = renderToStaticMarkup(createElement(PausedNotice, { text: "TRX payments are paused.", tourId: "coin-paused-notice" }));
  assert.ok(html.includes('data-tour="coin-paused-notice"'));
  assert.equal(textOf(html).trim(), "Paused. TRX payments are paused.");
  assert.equal(textOf(renderToStaticMarkup(createElement(PausedBadge))).trim(), "Paused");
});

test("helpers: coins of a network, token labels, lists", () => {
  assert.deepEqual(networkCoins("base"), ["USDC", "USDT", "EURC", "ETH"]);
  assert.deepEqual(networkCoins("tron"), ["USDT", "TRX"]);
  assert.equal(coinOfLabel("Native Circle USDC", networkCoins("base")), "USDC");
  assert.equal(coinOfLabel("Polygon USDT0", networkCoins("polygon")), "USDT");
  assert.equal(coinOfLabel("ETH (native)", networkCoins("arbitrum")), "ETH");
  assert.equal(coinOfLabel("SPL USDC (6 dec)", networkCoins("solana")), "USDC");
  assert.equal(coinOfLabel("Native SOL (9 dec)", networkCoins("solana")), "SOL");
  assert.equal(coinOfLabel("Taproot (bc1p)", networkCoins("bitcoin")), "BTC", "one coin on the network");
  assert.equal(coinOfLabel("Something else", networkCoins("base")), null);
  // Every token label on a network page names a coin of that network (or the network has one coin).
  for (const page of NETWORKS_COMMERCIAL_LIST) {
    for (const label of page.specs.supportedTokens) {
      assert.ok(coinOfLabel(label, networkCoins(page.internalChainKey)), `${page.slug}: "${label}" names no coin`);
    }
  }
  assert.equal(listWithAnd([]), "");
  assert.equal(listWithAnd(["USDC"]), "USDC");
  assert.equal(listWithAnd(["USDC", "USDT"]), "USDC and USDT");
  assert.equal(listWithAnd(["USDC", "USDT", "ETH"]), "USDC, USDT and ETH");
});

test("a finality time is shown only next to the default confirmation count", () => {
  const v = resolveSettingsTextValues({ feeLimitUsd: 5, feePercent: 0.5, confirmations: { litecoin: 4, base: 1 } });
  assert.equal(finalityForLiveCount("2 blocks (~5 minutes)", "litecoin", W), "2 blocks (~5 minutes)");
  assert.equal(finalityForLiveCount("2 blocks (~5 minutes)", "litecoin", v), "4 blocks");
  assert.equal(finalityForLiveCount("2 blocks, about 4 seconds", "base", v), "1 block");
  assert.equal(finalityForLiveCount("3 blocks (a few seconds)", "bsc", v), "3 blocks (a few seconds)", "bsc keeps its default");
  assert.equal(finalityForLiveCount("Confirmed, about a second", "solana", v), "Confirmed, about a second");
  // A count that is not the network's default is not one we wrote: left as it is.
  assert.equal(finalityForLiveCount("5 blocks", "litecoin", v), "5 blocks");
  // Every finality text on the coin pages that starts with a count states the network's default.
  for (const coin of ACCEPT_TOKEN_LIST) {
    for (const row of coin.supportedNetworks) {
      const m = /^(\d+) blocks?\b/.exec(row.finality);
      if (!m) continue;
      const key = NETWORKS_COMMERCIAL_DATA[row.chainSlug as keyof typeof NETWORKS_COMMERCIAL_DATA].internalChainKey;
      assert.equal(Number(m[1]), W.confirmations[key], `${coin.slug} on ${key}: ${row.finality}`);
    }
  }
});

// ---------------------------------------------------------------------------
// The coverage table on the home page

test("the coverage table lists exactly the coins each network accepts", () => {
  assert.equal(COVERAGE_ROWS.length, new Set(MAINNET_RAILS.map((r) => r.network)).size);
  for (const row of COVERAGE_ROWS) {
    assert.deepEqual([...row.assets].sort(), networkCoins(row.key).sort(), row.key);
    assert.ok(row.assets.every((a) => ALL_RAILS_ON.pairOn(row.key, a)));
  }
});

test("the coverage table at the written settings is the table as written", () => {
  const html = renderToStaticMarkup(createElement(CoverageMatrixView, {}));
  const text = textOf(html);
  assert.equal(coverageHeading(W), "Nine networks, eleven ways to pay");
  assert.ok(html.includes(">Nine networks, eleven ways to pay</h2>"));
  for (const final of ["2 blocks, about 4 seconds", "3 blocks, a few seconds", "1 block, about 10 minutes", "6 blocks, about 6 minutes", "Final block, about a minute"]) {
    assert.ok(text.includes(final), final);
  }
  assert.ok(text.includes("Confirmation counts are the defaults; the platform can require more on any network. Network fees are paid by your customer"));
  assert.ok(text.includes("Token contracts Payvify accepts (13)"));
  assert.ok(!/paused/i.test(text), "nothing is paused");
  assert.deepEqual(findSettingsTokens(html), []);
});

test("the coverage table shows the counts, confirmations and switches the super admin saved", () => {
  const html = renderToStaticMarkup(createElement(CoverageMatrixView, { values: CHANGED, rails: CHANGED_RAILS }));
  const text = textOf(html);
  assert.ok(html.includes(">Eight networks, ten ways to pay</h2>"));
  // TRON is off: its row says so.
  assert.match(text, /TRON Paused/);
  // USDT on Polygon and EURC on Base are off.
  assert.match(text, /Polygon USDC USDT \(paused\) POL/);
  assert.match(text, /Base USDC USDT EURC \(paused\) ETH/);
  // Changed counts drop the time that went with the default; unchanged ones keep it.
  assert.match(text, /Polygon[^|]*? 5 blocks /);
  assert.ok(text.includes("10 blocks"), "Dogecoin");
  assert.ok(text.includes("2 blocks, about 4 seconds"), "Base keeps its default");
  assert.ok(!text.includes("6 blocks, about 6 minutes"));
  assert.ok(text.includes("Confirmation counts are the ones the platform requires now; it can change them on any network. Network fees are paid"));
  // Contracts of pairs that are off are not listed as accepted: 13 less Polygon USDT, Base EURC and TRON USDT.
  assert.ok(text.includes("Token contracts Payvify accepts (10)"));
  assert.ok(!html.includes("TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t"));
  assert.deepEqual(findSettingsTokens(html), []);

  // One network with one coin: singular words.
  const one = resolveSettingsTextValues({ feeLimitUsd: 5, feePercent: 0.5, networkCount: 1, coinCount: 1 });
  assert.equal(coverageHeading(one), "One network, one way to pay");
  // Nothing on at all: no empty contract list.
  const none = liveRailsFrom({ ...ALL_ON_CONFIG, disabledRails: MAINNET_RAILS.map((r) => r.key) });
  const empty = textOf(renderToStaticMarkup(createElement(CoverageMatrixView, { rails: none })));
  assert.ok(!empty.includes("Token contracts Payvify accepts"));
});

// ---------------------------------------------------------------------------
// Fee calculator and comparison matrix

/** The English dictionary as the home page passes it: settings tokens rendered. */
function dictAt(values: ResolvedSettingsTextValues) {
  return applySettingsTextDeep(getDictionary("en"), values);
}

test("the fee calculator uses the fee the page passes, and the super admin's fee without one", () => {
  const at = (props: { platformFeePercent?: number }, provider?: Parameters<typeof SettingsTextProvider>[0]["values"]) => {
    const calculator = createElement(FeeCalculator, { dict: dictAt(W), ...props });
    return textOf(renderToStaticMarkup(provider ? createElement(SettingsTextProvider, { values: provider, children: calculator }) : calculator));
  };
  // The written fee shows as before.
  const written = at({ platformFeePercent: 0.5 });
  assert.ok(written.includes("Payvify (0.5%)"));
  assert.ok(written.includes("99.50% routed directly to your wallet in-block"));
  assert.ok(written.includes("$250/mo"), "0.5% of the $50,000 default volume");
  // A fee with two decimals keeps them (0.75 used to show as 0.8).
  const changed = at({ platformFeePercent: 0.75 });
  assert.ok(changed.includes("Payvify (0.75%)"));
  assert.ok(changed.includes("99.25% routed directly to your wallet in-block"));
  assert.ok(changed.includes("$375/mo"));
  // A zero-fee promotion passed by the page.
  assert.ok(at({ platformFeePercent: 0 }).includes("Payvify (0%)"));
  // Without the prop: the fee from SettingsTextProvider, else the written one.
  assert.ok(at({}, { feeLimitUsd: 5, feePercent: 0.3 }).includes("Payvify (0.3%)"));
  assert.ok(at({}).includes("Payvify (0.5%)"));
});

test("the comparison matrix shows the fee the page passes, and the super admin's fee without one", () => {
  const at = (props: { activeFeePercent?: number }, provider?: Parameters<typeof SettingsTextProvider>[0]["values"]) => {
    const matrix = createElement(ProcessorComparisonMatrix, { dict: dictAt(W), ...props });
    return textOf(renderToStaticMarkup(provider ? createElement(SettingsTextProvider, { values: provider, children: matrix }) : matrix));
  };
  assert.ok(at({ activeFeePercent: 0.5 }).includes("0.50% per settled invoice ($0/mo)"));
  assert.ok(at({ activeFeePercent: 0.75 }).includes("0.75% per settled invoice ($0/mo)"));
  assert.ok(at({}, { feeLimitUsd: 5, feePercent: 0.3 }).includes("0.30% per settled invoice ($0/mo)"));
  assert.ok(at({}).includes("0.50% per settled invoice ($0/mo)"));
});

// ---------------------------------------------------------------------------
// Wiring (the pages read the database, so their wiring is checked in the source)

function source(...parts: string[]): string {
  return readFileSync(join(ROOT, "src", ...parts), "utf8");
}

test("the commercial pages render every value from the super admin settings", () => {
  const accept = source("app", "accept", "[token]", "page.tsx");
  const networks = source("app", "networks", "[chain]", "page.tsx");
  const compare = source("app", "compare", "[slug]", "page.tsx");
  const solutions = source("app", "solutions", "[industry]", "page.tsx");
  for (const [name, src] of Object.entries({ accept, networks, compare, solutions })) {
    assert.match(src, /getSettingsTextValues\(\)/, name);
    assert.match(src, /applySettingsTextDeep\(rawEntry, settingsText\)/, name);
    assert.match(src, /settingsText=\{settingsText\}/, `${name}: JSON-LD gets the values`);
    assert.doesNotMatch(src, /feePercent=\{0\.5\}|0\.5%|0\.50%|\* 0\.005/, `${name}: a fixed fee is left`);
  }
  for (const [name, src] of Object.entries({ accept, networks })) {
    assert.match(src, /getLiveRails\(\)/, name);
    assert.match(src, /<PausedNotice text=\{pausedText\}/, name);
    assert.match(src, /finalityForLiveCount\(/, name);
    assert.match(src, /feePercent=\{settingsText\.feePercent\}/, name);
  }
  assert.match(accept, /coinPausedText\(/);
  assert.match(networks, /networkPausedText\(entry\.name, key, rails\)/);
  assert.match(accept, /applySettingsText\("\{\{fee_percent,dp2\}\} \(\$0\/mo\)", settingsText\)/);
  assert.match(accept, /applySettingsText\(`Payvify \$\{entry\.symbol\} \(\{\{fee_percent\}\}\):`, settingsText\)/);
  assert.match(compare, /applySettingsText\("Try Non-Custodial \{\{fee_percent\}\} Settlement With a \$1 Payment", settingsText\)/);
  assert.match(solutions, /savingsAtFee\(sc, settingsText\.feePercent\)/);
  assert.match(solutions, /applySettingsText\("Payvify \(\{\{fee_percent\}\} Flat\):", settingsText\)/);

  const coverage = source("components", "home", "CoverageMatrix.tsx");
  assert.match(coverage, /values \?\? getSettingsTextValues\(\), rails \?\? getLiveRails\(\)/);
  for (const file of [source("components", "FeeCalculator.tsx"), source("components", "ProcessorComparisonMatrix.tsx")]) {
    assert.match(file, /useSettingsText\(\)/);
    assert.doesNotMatch(file, /= 0\.5,/, "no fixed default fee");
  }
});

test("a rendered page part never shows a raw token", () => {
  const html = renderToStaticMarkup(createElement(CoverageMatrixView, { values: CHANGED, rails: CHANGED_RAILS }));
  assert.deepEqual(findSettingsTokens(html), []);
  const page = applySettingsText(
    "Accept {{coin_count}} coins on {{network_count}} networks at {{fee_percent}}; {{confirmations:polygon,noun}} on Polygon.",
    CHANGED
  );
  assert.equal(page, "Accept 10 coins on 8 networks at 0.75%; 5 confirmations on Polygon.");
});
