import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  INTEGRATION_ENTRIES,
  buildIntegrationsLlmsSection,
  getIntegration,
  integrationHref,
  integrationsInGroup,
  pluginReleaseFor,
} from "../src/lib/integrations";
import type { IntegrationPageEntry } from "../src/lib/integrations/types";
import { pausedRailKeys } from "../src/lib/integrations/rail-status";
import { PLUGIN_RELEASES } from "../src/lib/integrations/plugin-manifest";
import * as apiRef from "../src/lib/commercial/api-reference";
import { IntegrationGuide } from "../src/components/integrations/IntegrationGuide";
import { CoinNetworkGrid } from "../src/components/integrations/CoinNetworkGrid";
import { FLOW_FEE_CAPTION, PaymentFlowFigure } from "../src/components/integrations/PaymentFlowFigure";
import { PAUSED_BADGE_LABEL, PAUSED_LEGEND, feeLegend } from "../src/components/integrations/coins";
import { HUB_FAQS, buildHubFaqs, coinsAnswer } from "../src/components/integrations/hub-content";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  applySettingsTextDeep,
  findSettingsTokens,
  parseSettingsToken,
  type ResolvedSettingsTextValues,
} from "../src/lib/settings-text";
import { buildSettingsTextValues } from "../src/lib/settings-text-server";
import { buildResolvedConfig } from "../src/lib/runtime-config";
import { ALL_SUPPORTED_NETWORKS } from "../src/lib/chain-constants";
import { MAINNET_RAILS } from "../src/lib/rail-controls";
import type { PlatformSettingsRow } from "../src/lib/db";
import { collectStringPieces } from "../scripts/settings-text-ast";

/*
 * G1: the integration guides, the hub and the API reference follow the super
 * admin settings. Pure: nothing here reads the database, renders an async
 * page or calls getSettingsTextValues(). The values are built from a runtime
 * configuration the way the server builds them; the pages' wiring is checked
 * on their source.
 */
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

/** Fee 0.75%, limit $150, 45 minutes, $1 to $250,000, Dogecoin at 10 confirmations and switched off. */
const NON_DEFAULT_SETTINGS: Record<string, string> = {
  platform_fee_bps: "75",
  fee_balance_limit_usd: "150",
  invoice_expiry_minutes: "45",
  min_invoice_usd: "1",
  max_invoice_usd: "250000",
  confirmations_dogecoin: "10",
  chain_enabled_dogecoin: "false",
};
const NON_DEFAULT_CONFIG = buildResolvedConfig(PLATFORM_ROW, NON_DEFAULT_SETTINGS);
const NON_DEFAULT: ResolvedSettingsTextValues = buildSettingsTextValues(NON_DEFAULT_CONFIG, null);
const NON_DEFAULT_PAUSED = pausedRailKeys(NON_DEFAULT_CONFIG);

/** Every string inside a value, with its path. */
function strings(value: unknown, path = "entry"): Array<{ path: string; text: string }> {
  if (typeof value === "string") return [{ path, text: value }];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (value && typeof value === "object") return Object.entries(value).flatMap(([k, v]) => strings(v, `${path}.${k}`));
  return [];
}

/** The visible sentences of server-rendered HTML (scripts left out). */
function sentencesOf(html: string): string[] {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, "\n")
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, "\n")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** The sentences of an entry text as the guide shows them (code ticks and list dashes dropped). */
function sentencesOfText(text: string): string[] {
  return text
    .replace(/`/g, "")
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/^- /, "").trim())
    .filter(Boolean);
}

function renderGuide(entry: IntegrationPageEntry, values: ResolvedSettingsTextValues, pausedRails: readonly string[] = []) {
  return renderToStaticMarkup(
    createElement(IntegrationGuide, {
      entry,
      release: pluginReleaseFor(entry),
      path: integrationHref(entry),
      settingsText: values,
      pausedRails,
    })
  );
}

// ---------------------------------------------------------------------------
// The values the tests use
// ---------------------------------------------------------------------------

test("the non-default values are the ones the server would build", () => {
  assert.equal(NON_DEFAULT.feePercent, 0.75);
  assert.equal(NON_DEFAULT.invoiceExpiryMinutes, 45);
  assert.equal(NON_DEFAULT.minInvoiceUsd, 1);
  assert.equal(NON_DEFAULT.maxInvoiceUsd, 250000);
  assert.equal(NON_DEFAULT.confirmations.dogecoin, 10);
  assert.deepEqual(
    { networks: NON_DEFAULT.networkCount, coins: NON_DEFAULT.coinCount, pairs: NON_DEFAULT.railCount },
    { networks: 8, coins: 10, pairs: 21 }
  );
  assert.deepEqual(NON_DEFAULT_PAUSED, ["dogecoin:DOGE"]);
  // Everything on: nothing paused, and the counts are the written ones.
  assert.deepEqual(pausedRailKeys(buildResolvedConfig(PLATFORM_ROW, {})), []);
  // A pair switched off on its own, and a whole network.
  const offPair = buildResolvedConfig(PLATFORM_ROW, { disabled_rails_json: JSON.stringify(["base:EURC"]) });
  assert.deepEqual(pausedRailKeys(offPair), ["base:EURC"]);
  const offTron = buildResolvedConfig(PLATFORM_ROW, { chain_enabled_tron: "false" });
  assert.deepEqual(pausedRailKeys(offTron), ["tron:USDT", "tron:TRX"]);
});

// ---------------------------------------------------------------------------
// The integration entries
// ---------------------------------------------------------------------------

test("entries: every token is valid, and the fields shown without values hold none", () => {
  const byName = new Map<string, number>();
  for (const e of INTEGRATION_ENTRIES) {
    for (const { path, text } of strings(e, e.slug)) {
      for (const token of findSettingsTokens(text)) {
        const parsed = parseSettingsToken(token);
        assert.ok(parsed, `${path}: ${token} is not a valid settings token`);
        byName.set(parsed.name, (byName.get(parsed.name) ?? 0) + 1);
      }
      assert.deepEqual(findSettingsTokens(applySettingsText(text, NON_DEFAULT)), [], `${path}: a token is left after rendering`);
    }
    // The dashboard, the footer and the page metadata read these as written.
    for (const { path, text } of strings({ name: e.name, metaTitle: e.metaTitle, difficulty: e.difficulty }, e.slug)) {
      assert.ok(!text.includes("{{"), `${path}: shown without the settings`);
    }
  }
  // The limit (step 1), then this round: the fee, the invoice window and the pair count.
  // A text that lists every pair a plugin supports keeps "22" (the plugin's
  // own list) and gets the paused pairs after it (paused-pairs-text.ts); the
  // pair count is a token only where no list follows it.
  const counts = Object.fromEntries(byName);
  assert.ok((counts.fee_limit ?? 0) >= 14, JSON.stringify(counts));
  assert.ok((counts.fee_percent ?? 0) >= 13, JSON.stringify(counts));
  assert.ok((counts.invoice_expiry ?? 0) >= 16, JSON.stringify(counts));
  assert.ok((counts.rail_count ?? 0) >= 3, JSON.stringify(counts));
});

test("entries: at the written values the converted text reads exactly as before", () => {
  const at = (slug: string) => applySettingsTextDeep(getIntegration(slug)!, W);
  const all = (slug: string) => strings(at(slug)).map((s) => s.text).join("\n");
  assert.match(all("woocommerce"), /Payvify charges a platform fee on each payment, 0\.5% by default, and there is no monthly fee\./);
  assert.match(all("woocommerce"), /\(22 network and coin pairs in all\)/);
  assert.match(all("woocommerce"), /^22 network and coin pairs: USDC, USDT, EURC and ETH on Base;/m);
  assert.match(all("woocommerce"), /after it expires \(30 minutes by default\) a new one is created\./);
  assert.equal(
    at("magento").heroSubtitle,
    "Install one module with a few bin/magento commands, paste two keys under Stores > Configuration, and your customers can pay with USDC, USDT, Bitcoin, Ethereum, Solana and more, across 22 network and coin pairs. Every payment goes straight to your own wallet."
  );
  assert.match(all("whmcs"), /Payvify charges a platform fee per payment \(0\.5% by default\)\./);
  assert.match(all("whmcs"), /That is 22 network and coin pairs, limited to the ones you add a payout address for\./);
  for (const slug of ["shopify", "wix", "squarespace", "webflow", "wordpress", "html-website", "payment-links"]) {
    assert.match(all(slug), /0\.5% per payment and no monthly fee\./, slug);
    assert.match(all(slug), /stays open for the invoice window, 30 minutes by default\./, slug);
    assert.match(all(slug), /the invoice window \(30 minutes by default\) ended/, slug);
  }
});

test("guides: every page shows the values set in the super admin, never a raw token", () => {
  let checked = 0;
  for (const entry of INTEGRATION_ENTRIES) {
    for (const [values, paused] of [
      [W, []],
      [NON_DEFAULT, NON_DEFAULT_PAUSED],
    ] as const) {
      const html = renderGuide(entry, values, paused);
      assert.deepEqual(findSettingsTokens(html), [], `${entry.slug}: a raw token reached the page`);
    }
    // The release notes in the download box describe the shipped package and stay as written.
    const html = renderGuide(entry, NON_DEFAULT, NON_DEFAULT_PAUSED).replace(
      /<details class="pv-details"><summary>What changed in[\s\S]*?<\/details>/,
      ""
    );
    const page = new Set(sentencesOf(html));
    const text = sentencesOf(html).join(" ");
    // Each sentence that quotes a setting is on the page with the new value.
    for (const { path, text: raw } of strings(entry, entry.slug)) {
      if (!findSettingsTokens(raw).length || path.includes(".codeSamples")) continue;
      for (const sentence of sentencesOfText(applySettingsText(raw, NON_DEFAULT))) {
        if (!/0\.75%|99\.25%|45 minutes|\$150|21 network and coin pairs/.test(sentence)) continue;
        checked++;
        assert.ok(page.has(sentence) || text.includes(sentence), `${path}: "${sentence}" is not on the page`);
      }
    }
    // The built-in values are gone from the text that quotes the settings.
    assert.doesNotMatch(text, /0\.5%|99\.5%|\(30 minutes by default\)|window, 30 minutes/, `${entry.slug}: a written value is left`);
    // A list of every pair the plugin supports is followed by the pairs paused now.
    if (/\b22 network and coin pairs\b/.test(text)) {
      assert.ok(text.includes("Paused by Payvify right now: DOGE on Dogecoin."), `${entry.slug}: the paused pair is not named`);
    }
    // The closing call to action, the flow caption and the coin legend.
    assert.ok(text.includes("A Payvify account is free. You pay 0.75% per payment and nothing per month"), `${entry.slug}: closing text`);
    assert.ok(text.includes("the 0.75% is split off inside the same transaction, so you receive 99.25%."), `${entry.slug}: coin legend`);
    if (entry.method !== "payment-link") {
      assert.ok(text.includes("The 0.75% fee is split off inside the payment for USDC and USDT"), `${entry.slug}: flow caption`);
    }
  }
  assert.ok(checked >= 40, `${checked} sentences checked`);
});

test("guides: the FAQ structured data carries the same values as the page", () => {
  const magento = getIntegration("magento")!;
  const html = renderGuide(magento, NON_DEFAULT, NON_DEFAULT_PAUSED);
  const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(json);
  const graph = JSON.parse(json[1])["@graph"] as Array<{ "@type": string; mainEntity?: Array<{ acceptedAnswer: { text: string } }> }>;
  const answers = (graph.find((n) => n["@type"] === "FAQPage")?.mainEntity ?? []).map((q) => q.acceptedAnswer.text);
  assert.ok(answers.some((a) => a.startsWith("The module is free. Payvify charges a fee per payment, 0.75% by default.")));
  // The module's own list of pairs, then the pairs Payvify has paused.
  assert.ok(answers.some((a) => a.startsWith("Up to 22 network and coin pairs:") && a.endsWith("Paused by Payvify right now: DOGE on Dogecoin.")));
  assert.deepEqual(findSettingsTokens(json[1]), []);
  // With nothing paused the answer is as written.
  const allOn = renderGuide(magento, W, []);
  assert.ok(!allOn.includes("Paused by Payvify right now"));
});

test("the coin grid marks switched-off pairs as Paused and explains it", () => {
  const plain = renderToStaticMarkup(createElement(CoinNetworkGrid, { settingsText: W }));
  assert.ok(!plain.includes(`>${PAUSED_BADGE_LABEL}<`), "nothing is paused");
  assert.ok(!plain.includes(PAUSED_LEGEND));
  assert.ok(plain.includes(applySettingsText(feeLegend(), W)), "the legend at the written values");
  assert.ok(plain.includes("the 0.5% is split off inside the same transaction, so you receive 99.5%."));

  const paused = renderToStaticMarkup(
    createElement(CoinNetworkGrid, { settingsText: NON_DEFAULT, pausedRails: NON_DEFAULT_PAUSED })
  );
  assert.equal(paused.split(`>${PAUSED_BADGE_LABEL}<`).length - 1, 1, "one paused pair, one badge");
  assert.ok(paused.includes(PAUSED_LEGEND));
  assert.ok(paused.includes("the 0.75% is added to your fee balance; when it reaches $150, those coins pause"));
  assert.deepEqual(findSettingsTokens(paused), []);
  // The paused pair stays in the grid: the grid lists what Payvify supports.
  assert.ok(paused.includes(">DOGE<"));
});

test("the payment flow caption quotes the fee it is given", () => {
  const html = renderToStaticMarkup(
    createElement(PaymentFlowFigure, { name: "WooCommerce", method: "plugin", category: "ecommerce", settingsText: NON_DEFAULT })
  );
  assert.ok(html.includes(applySettingsText(FLOW_FEE_CAPTION, NON_DEFAULT)));
  assert.ok(html.includes("The 0.75% fee is split off inside the payment"));
  assert.deepEqual(findSettingsTokens(html), []);
  assert.equal(
    applySettingsText(FLOW_FEE_CAPTION, W).slice(0, 52),
    "The 0.5% fee is split off inside the payment for USD",
    "the written text is unchanged"
  );
});

// ---------------------------------------------------------------------------
// The hub
// ---------------------------------------------------------------------------

test("hub: the coins answer counts and lists only the pairs switched on", () => {
  assert.equal(
    coinsAnswer(),
    "22 combinations: USDC, USDT, EURC, ETH, POL, BNB, SOL, BTC, LTC, DOGE and TRX on Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON. Customers see the ones your store has payout addresses for."
  );
  const withoutDoge = coinsAnswer(NON_DEFAULT_PAUSED);
  assert.ok(withoutDoge.startsWith("21 combinations: USDC, USDT, EURC, ETH, POL, BNB, SOL, BTC, LTC and TRX on Base,"), withoutDoge);
  assert.doesNotMatch(withoutDoge, /DOGE|Dogecoin/);
  const withoutBaseEurc = coinsAnswer(["base:EURC"]);
  assert.ok(withoutBaseEurc.startsWith("21 combinations: USDC, USDT, ETH, POL, BNB, EURC, SOL,"), withoutBaseEurc);
  assert.match(withoutBaseEurc, / on Base, Polygon, Arbitrum One, BNB Smart Chain, Solana,/, "Base keeps its other coins");
  assert.match(coinsAnswer(MAINNET_RAILS.map((r) => r.key)), /^None at the moment/);
  // The count agrees with {{rail_count}}.
  assert.ok(withoutDoge.startsWith(`${NON_DEFAULT.railCount} combinations`));
});

test("hub: the FAQ quotes the fee and the coins switched on", () => {
  assert.deepEqual(buildHubFaqs(), HUB_FAQS);
  const faqs = applySettingsTextDeep(buildHubFaqs(NON_DEFAULT_PAUSED), NON_DEFAULT);
  const cost = faqs.find((f) => f.question === "What does it cost?")!;
  assert.ok(cost.answer.includes("Payvify charges 0.75% per payment and no monthly fee."));
  const coins = faqs.find((f) => f.question === "Which coins can my customers use?")!;
  assert.ok(coins.answer.startsWith("21 combinations:"));
  for (const f of faqs) assert.deepEqual(findSettingsTokens(f.answer), [], f.question);
  const written = applySettingsTextDeep(HUB_FAQS, W).find((f) => f.question === "What does it cost?")!;
  assert.ok(written.answer.startsWith("The plugins and the account are free. Payvify charges 0.5% per payment and no monthly fee."));
});

test("hub: the cards and the item list show entry text with the values", () => {
  const entries = applySettingsTextDeep(INTEGRATION_ENTRIES, NON_DEFAULT);
  const ecommerce = integrationsInGroup("ecommerce", entries);
  const magento = ecommerce.find((e) => e.slug === "magento")!;
  assert.ok(magento.heroSubtitle.includes("across 21 network and coin pairs."));
  // Without entries the groups still come from the registry, as written.
  assert.equal(integrationsInGroup("ecommerce").find((e) => e.slug === "magento"), getIntegration("magento"));
  for (const e of entries) {
    assert.deepEqual(findSettingsTokens(e.heroTitle + e.heroSubtitle + e.metaDescription), [], e.slug);
  }
});

test("hub page: renders on each request and replaces the tokens before rendering", () => {
  const page = readFileSync(join(ROOT, "src", "app", "integrations", "page.tsx"), "utf8");
  assert.match(page, /export const dynamic = "force-dynamic";/);
  assert.match(page, /await Promise\.all\(\[getSettingsTextValues\(\), getPausedRailKeys\(\)\]\)/);
  assert.match(page, /<IntegrationsHubView settingsText=\{settingsText\} pausedRails=\{pausedRails\} \/>/);
  // The view (rendered by the tests with values they choose) does the rest.
  const source = readFileSync(join(ROOT, "src", "components", "integrations", "IntegrationsHubView.tsx"), "utf8");
  assert.match(source, /const entries = applySettingsTextDeep\(INTEGRATION_ENTRIES, settingsText\);/);
  assert.match(source, /faqs: buildHubFaqs\(pausedRails\)/);
  assert.match(source, /integrationsInGroup\(group\.id, entries\)/);
  // No raw data reaches the markup: the FAQ, the item list and the cards use the replaced copies.
  assert.doesNotMatch(source, /HUB_FAQS|\{HUB_INTRO\}|HUB_WAYS\.map|HUB_DECISIONS\.map|INTEGRATION_ENTRIES\.map/);
});

// ---------------------------------------------------------------------------
// The guide routes
// ---------------------------------------------------------------------------

test("guide routes: they pass the values and the paused pairs to the guide", () => {
  for (const file of [join("integrations", "[platform]", "page.tsx"), join("docs", "woocommerce", "page.tsx")]) {
    const source = readFileSync(join(ROOT, "src", "app", file), "utf8");
    assert.match(source, /export const dynamic = "force-dynamic";/, file);
    assert.match(source, /await Promise\.all\(\[getSettingsTextValues\(\), getPausedRailKeys\(\)\]\)/, file);
    assert.match(source, /settingsText=\{settingsText\}/, file);
    assert.match(source, /pausedRails=\{pausedRails\}/, file);
  }
  // The WooCommerce search description describes the plugin as shipped: its own list of
  // pairs (MAINNET_RAILS), like the release notes, read without the settings.
  const woo = readFileSync(join(ROOT, "src", "app", "docs", "woocommerce", "page.tsx"), "utf8");
  assert.match(woo, /export function generateMetadata\(\): Metadata/);
  assert.match(woo, /\(\$\{MAINNET_RAILS\.length\} network and coin pairs\)/);
  assert.equal(W.railCount, MAINNET_RAILS.length, "every pair on: the page body and the description agree");
});

// ---------------------------------------------------------------------------
// llms.txt and llms-full.txt
// ---------------------------------------------------------------------------

test("llms sections: tokens in entry text are valid and the routes' replacement leaves none", () => {
  for (const detailed of [false, true]) {
    const section = buildIntegrationsLlmsSection("https://payvify.io", { detailed, releases: [] });
    for (const token of findSettingsTokens(section)) assert.ok(parseSettingsToken(token), token);
    const shown = applySettingsText(section, NON_DEFAULT);
    assert.deepEqual(findSettingsTokens(shown), []);
    if (detailed) assert.ok(shown.includes("after it expires (45 minutes by default) a new one is created."));
  }
  // Both routes (G3) pass their text, this section included, through the live values.
  for (const route of [join("llms.txt", "route.ts"), join("llms-full.txt", "route.ts")]) {
    const source = readFileSync(join(ROOT, "src", "app", route), "utf8");
    assert.match(source, /buildIntegrationsLlmsSection\(/, route);
    assert.match(source, /getSettingsTextValues\(\)/, route);
    assert.match(source, /applySettingsText\(/, route);
  }
});

test("the plugin release notes hold no tokens: the download card shows them as written", () => {
  for (const release of PLUGIN_RELEASES) {
    for (const line of release.changelog) assert.ok(!line.includes("{{"), `${release.slug}: ${line}`);
  }
});

// ---------------------------------------------------------------------------
// The API reference (/docs)
// ---------------------------------------------------------------------------

test("/docs data: the amounts, the window and the counts follow the settings", () => {
  const at = (values: ResolvedSettingsTextValues) =>
    applySettingsTextDeep(
      {
        fields: apiRef.CREATE_INVOICE_FIELDS,
        statuses: apiRef.INVOICE_STATUSES,
        description: apiRef.DOCS_META_DESCRIPTION,
        faqs: apiRef.DOCS_FAQS,
        errors: apiRef.API_ERRORS,
      },
      values
    );
  const written = at(W);
  const amount = (data: ReturnType<typeof at>) => data.fields.find((f) => f.name === "amount")!.description;
  const expired = (data: ReturnType<typeof at>) => data.statuses.find((s) => s.status === "expired")!.meaning;
  assert.ok(amount(written).includes("at least the platform minimum, $0.50 by default, and at most the maximum, $1,000,000 by default;"));
  assert.ok(expired(written).startsWith("The payment window ended without a payment, 30 minutes after creation by default."));
  assert.equal(
    written.description,
    "Payvify API reference: create invoices in USD or EUR, accept 11 coins on 9 networks, read the status and verify signed webhooks in Node, PHP or Python."
  );
  const later = at(NON_DEFAULT);
  assert.ok(amount(later).includes("at least the platform minimum, $1 by default, and at most the maximum, $250,000 by default;"));
  assert.ok(expired(later).startsWith("The payment window ended without a payment, 45 minutes after creation by default."));
  assert.ok(later.description.includes("accept 10 coins on 8 networks"));
  for (const d of [written.description, later.description]) assert.ok(d.length >= 110 && d.length <= 155, `${d.length} characters`);
  assert.deepEqual(findSettingsTokens(JSON.stringify(later)), []);
  // The example payloads keep their literal formats.
  assert.equal(apiRef.WEBHOOK_BODY_EXAMPLE.fee_percent, 0.5);
  assert.equal(apiRef.RESPONSE_FIXED_EXAMPLE.payment_instructions.fee_amount, "0.25");
});

test("/docs network table: the live confirmations and the pairs switched off", () => {
  const rows = apiRef.apiRailRows();
  assert.equal(rows.length, 22);
  assert.ok(rows.every((r) => !r.paused));
  for (const r of rows) assert.equal(r.confirmations, ALL_SUPPORTED_NETWORKS[r.network].confirmationsRequired, r.network);
  assert.ok(apiRef.railConfirmationsAreDefaults(rows));
  // The written confirmations are the code defaults, so the table reads as before.
  assert.ok(apiRef.railConfirmationsAreDefaults(apiRef.apiRailRows({ confirmations: W.confirmations })));

  const live = apiRef.apiRailRows({ confirmations: NON_DEFAULT.confirmations, pausedRails: NON_DEFAULT_PAUSED });
  assert.deepEqual(live.map((r) => `${r.network}:${r.currency}`), MAINNET_RAILS.map((r) => r.key), "every pair stays listed");
  const doge = live.find((r) => r.network === "dogecoin")!;
  assert.equal(doge.confirmations, 10);
  assert.equal(doge.paused, true);
  assert.equal(live.filter((r) => r.paused).length, 1);
  assert.equal(apiRef.railConfirmationsAreDefaults(live), false);
});

test("/docs: the fee on a $1 test payment, in words", () => {
  assert.equal(apiRef.feeOnOneDollarText(0.5), "half a cent");
  assert.equal(apiRef.feeOnOneDollarText(W.feePercent), "half a cent");
  assert.equal(apiRef.feeOnOneDollarText(0.75), "under a cent");
  assert.equal(apiRef.feeOnOneDollarText(0.25), "under a cent");
  assert.equal(apiRef.feeOnOneDollarText(1), "one cent");
  assert.equal(apiRef.feeOnOneDollarText(1.5), "1.5 cents");
  assert.equal(apiRef.feeOnOneDollarText(0), "nothing");
  assert.equal(apiRef.feeOnOneDollarText(Number.NaN), "nothing");
});

/** The text pieces of /docs that hold settings tokens, rendered with `values`. */
function docsPiecesWith(values: ResolvedSettingsTextValues): string[] {
  const file = join("src", "app", "docs", "page.tsx");
  const source = readFileSync(join(ROOT, file), "utf8");
  return collectStringPieces(file, source)
    .filter((p) => findSettingsTokens(p.text).length > 0)
    .map((p) => applySettingsText(p.text, values));
}

test("/docs page: tokens only in expressions it replaces, and the written text unchanged", () => {
  const file = join("src", "app", "docs", "page.tsx");
  const source = readFileSync(join(ROOT, file), "utf8");
  const pieces = collectStringPieces(file, source);
  for (const p of pieces) {
    if (p.kind === "jsx-text" || p.kind === "jsx-attr") {
      assert.deepEqual(findSettingsTokens(p.text), [], `L${p.line}: a token in JSX text would reach the page raw`);
    }
  }
  // The page replaces the tokens of its own text with t(), on the values it reads.
  assert.match(source, /const t = \(text: string\) => applySettingsText\(text, settingsText\);/);
  assert.match(source, /await Promise\.all\(\[getSettingsTextValues\(\), getPausedRailKeys\(\)\]\)/);
  assert.match(source, /apiRailRows\(\{ confirmations: settingsText\.confirmations, pausedRails \}\)/);
  for (const m of source.matchAll(/\{\{[a-z_]+[^}]*\}\}/g)) {
    const before = source.slice(Math.max(0, m.index! - 400), m.index!);
    const inComment = before.lastIndexOf("/*") > before.lastIndexOf("*/") || /\n\s*\*[^\n]*$/.test(before);
    if (inComment) continue;
    assert.match(before, /\bt\(\s*["`][^"`]*$/, `"${m[0]}" is not inside t(...)`);
  }

  const written = docsPiecesWith(W).join("\n");
  for (const sentence of [
    "Customers pay in 11 coins on 9 networks straight into your own wallets: Payvify never holds the money.",
    "An invoice can be paid during the platform's invoice window, 30 minutes by default, counted from its creation,",
    "a contract that sends your share to your address and the platform fee (0.5% by default) to Payvify in the same transaction;",
    "The network fee is under a cent and the 0.5% fee ",
  ]) {
    assert.ok(written.includes(sentence), `missing at the written values: ${sentence}`);
  }
  const later = docsPiecesWith(NON_DEFAULT).join("\n");
  for (const sentence of [
    "Customers pay in 10 coins on 8 networks straight into your own wallets",
    "the platform's invoice window, 45 minutes by default,",
    "the platform fee (0.75% by default) to Payvify",
    "The network fee is under a cent and the 0.75% fee ",
  ]) {
    assert.ok(later.includes(sentence), `missing at the new values: ${sentence}`);
  }
  // The testing step builds its words from the same fee, so it reads as before at 0.5%.
  assert.match(source, /the \{\{fee_percent\}\} fee \$\{feeOnOneDollarText\(settingsText\.feePercent\)\}, and the payment page/);
});

test("/docs page: the conditional sentences keep the written text when nothing changed", () => {
  const source = readFileSync(join(ROOT, "src", "app", "docs", "page.tsx"), "utf8");
  // Default confirmations: the caption and the note read exactly as before.
  assert.match(
    source,
    /\{defaultConfirmations\s+\? "Every network and coin pair, with its API values, token standard, how the fee is collected and the default number of confirmations\."/
  );
  assert.match(source, /\{defaultConfirmations\s+\? "Confirmation counts are the defaults; the platform can require more\."/);
  // The Paused note shows only while a pair is switched off.
  assert.match(source, /\{anyPaused\s+\? " Pairs marked Paused are switched off by Payvify for now:/);
});
