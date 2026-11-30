import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownRenderer } from "../src/components/MarkdownRenderer";
import { CONTENT_CORRECTIONS_MARKER_KEY, correctContentRow, correctContentText } from "../src/lib/content-corrections";
import { CONTENT_SEO_METADATA_CHANGES } from "../src/lib/content-seo-metadata";
import {
  SETTINGS_TOKEN_AD_SLOTS,
  SETTINGS_TOKEN_COLUMNS,
  SETTINGS_TOKEN_KEY_COLUMN,
  SETTINGS_TOKEN_TABLES,
  firstDifference,
  moduleContentRows,
  planSettingsTokenRow,
  readsTheSame,
  selectSettingsTokenRows,
  summarizeSettingsTokenPlans,
  type SettingsTokenRowPlan,
  type SettingsTokenTable,
} from "../src/lib/content-settings-tokens";
import { VERTICAL_ARTICLES, VERTICAL_GUIDES } from "../src/lib/content-verticals";
import { DEFAULT_AD_SLOTS } from "../src/lib/seed-ad-slots";
import { BLOG_ENRICHMENT_BY_SLUG } from "../src/lib/seed-enrichment";
import {
  WRITTEN_SETTINGS_TEXT_VALUES as W,
  applySettingsText,
  applySettingsTextDeep,
  findSettingsTokens,
  parseSettingsToken,
  type SettingsTextValues,
} from "../src/lib/settings-text";
import { planFromDatabase } from "../scripts/content-settings-dry-run";

// Pure: nothing here opens a database. The bootstrap step and the dry run are
// exercised through the planner and a fake client.

/** Settings other than the WRITTEN ones, so every converted figure moves. */
const OTHER: SettingsTextValues = {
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
  railCount: 20,
  confirmations: { litecoin: 4, dogecoin: 10 },
};

const read = (...path: string[]) => readFileSync(join(__dirname, "..", ...path), "utf8");

/** Every string in a value, depth first. */
function allStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) value.forEach((v) => allStrings(v, out));
  else if (value && typeof value === "object") Object.values(value).forEach((v) => allStrings(v, out));
  return out;
}

const tokensIn = (text: string) => text.match(/\{\{[^{}]*\}\}/g) ?? [];

const article = (slug: string) => {
  const a = VERTICAL_ARTICLES.find((x) => x.slug === slug);
  assert.ok(a, slug);
  return a;
};

// --- The content written with tokens -------------------------------------------

test("every token in the calendar, the enrichment, the search texts and the ad slots is a valid settings token", () => {
  const texts = [
    ...allStrings([VERTICAL_ARTICLES, VERTICAL_GUIDES, BLOG_ENRICHMENT_BY_SLUG]),
    ...CONTENT_SEO_METADATA_CHANGES.flatMap((c) => [c.title?.to ?? "", c.description?.to ?? ""]),
    ...DEFAULT_AD_SLOTS.map((s) => s.html_code),
  ];
  let count = 0;
  for (const text of texts) {
    for (const token of tokensIn(text)) {
      count++;
      assert.ok(parseSettingsToken(token), `not a valid token: ${token}`);
    }
  }
  assert.ok(count > 80, `only ${count} tokens`);
  // A `from` text is matched against stored text and stays literal.
  for (const c of CONTENT_SEO_METADATA_CHANGES) {
    assert.deepEqual(tokensIn(`${c.title?.from ?? ""} ${c.description?.from ?? ""}`), [], c.slug);
  }
});

test("at the WRITTEN values the converted text reads exactly as it was written", () => {
  const banner = DEFAULT_AD_SLOTS.find((s) => s.slot_key === "header_banner")!;
  assert.ok(applySettingsText(banner.html_code).includes("<strong style=\"color:#ffffff;\">Accept 11 Coins on 9 Networks at a 0.50% Flat Fee</strong>"));
  const wl = article("white-label-crypto-checkout-brand-owned-payment-page");
  const shown = applySettingsTextDeep(wl, W);
  assert.equal(
    shown.faqs[1].answer,
    "It adds 0.5% per payment on top of the standard 0.5% until your store has settled $20,000, and then it is free. On a $200 order in that period you pay $1 in standard fee and $1 in surcharge. The surcharge is recorded on your fee balance, and the $20,000 counts everything your store has settled."
  );
  assert.ok(shown.content.includes("| Fee | 0.5% per payment | 1% until $20,000 settled, then 0.5% | No gateway fee; build and running costs |"));
  assert.ok(shown.content.includes("At 0.5%, every $1,000 of white-label payments adds $5."));
  const checks: Array<[string, string]> = [
    ["dating-membership-platforms-crypto-payments", "while a 0.5% fee comes to about $0.15."],
    ["event-ticketing-crypto-payments", "On a $250 conference pass that is $7.55, against $1.25 for a 0.5% fee."],
    ["event-ticketing-crypto-payments", "Speed matters with a 30-minute window"],
    ["online-courses-coaching-crypto-payments", "At Payvify's 0.5%, it costs $25."],
    ["travel-agencies-tour-operators-stablecoin-payments", "Payvify's 0.5% on the same amount is $60."],
    ["ai-saas-api-credits-stablecoin-payments", "At Payvify's 0.5%, the same pack costs $0.05,"],
    ["litecoin-dogecoin-payments-for-merchants", "5. After 2 confirmations on Litecoin or 6 on Dogecoin, and once the checks pass,"],
    ["accept-usdt-trc20-tron-merchant-guide", "| 0.5% per payment, no monthly or setup fee |"],
    ["accept-usdt-trc20-tron-merchant-guide", "invoices expire after 30 minutes by default."],
  ];
  for (const [slug, text] of checks) {
    assert.ok(applySettingsText(article(slug).content).includes(text), `${slug}: ${text}`);
  }
  // The worked white-label example follows the settings too ({{wl_total_of}}, {{wl_months}}),
  // and reads as written at the built-in values.
  assert.ok(applySettingsText(wl.content).includes("- Total while the surcharge applies: $50 a month, or 1% of sales."));
  assert.ok(applySettingsText(wl.content).includes("- Standard fee: 0.5% of $5,000 is $25 a month"));
  assert.ok(applySettingsText(wl.content).includes("- It passes $20,000 settled at the end of month four."));
  assert.ok(applySettingsText(wl.content).includes("The surcharge comes to about $100 in total, which is 0.5% of $20,000."));
  // Search texts: the stored wording at the built-in values.
  const seo = CONTENT_SEO_METADATA_CHANGES.find((c) => c.slug === "payvify-router-atomic-split-smart-contract-architecture")!;
  assert.equal(applySettingsText(seo.title!.to), "Inside PayvifyRouter.sol: Atomic 0.5% Split Architecture");
});

test("at other settings the stored text follows them and no token is left", () => {
  const rendered = applySettingsTextDeep({ VERTICAL_ARTICLES, VERTICAL_GUIDES }, OTHER);
  assert.deepEqual(findSettingsTokens(JSON.stringify(rendered)), []);
  const text = (slug: string) => JSON.stringify(rendered.VERTICAL_ARTICLES.find((a) => a.slug === slug));
  assert.match(text("accept-usdt-trc20-tron-merchant-guide"), /a \$200 order adds \$1\.50\. When the balance reaches \$150, which takes \$20,000 of such payments/);
  assert.match(text("accept-usdt-trc20-tron-merchant-guide"), /invoices expire after 45 minutes by default/);
  assert.match(text("white-label-crypto-checkout-brand-owned-payment-page"), /It adds 0\.3% per payment on top of the standard 0\.75% until your store has settled \$15,000/);
  assert.match(text("white-label-crypto-checkout-brand-owned-payment-page"), /you pay \$1\.50 in standard fee and \$0\.60 in surcharge/);
  assert.match(text("white-label-crypto-checkout-brand-owned-payment-page"), /\| Fee \| 0\.75% per payment \| 1\.05% until \$15,000 settled, then 0\.75% \|/);
  // The Litecoin and Dogecoin article states its confirmation counts next to the
  // times they take ("Dogecoin's six blocks ... five to six minutes"), as the
  // defaults ("These are defaults, and the platform can raise them"): no token
  // can keep that comparison true, so every count stays as written, step 5 too.
  assert.match(text("litecoin-dogecoin-payments-for-merchants"), /After 2 confirmations on Litecoin or 6 on Dogecoin/);
  assert.match(text("litecoin-dogecoin-payments-for-merchants"), /These are defaults, and the platform can raise them\./);
  // The fee on a small order in cents, and the white-label example.
  assert.match(text("litecoin-dogecoin-payments-for-merchants"), /the fee is 0\.75% per payment, so a \$5 order costs 3\.75 cents/);
  assert.match(text("litecoin-dogecoin-payments-for-merchants"), /the 0\.75% fee is 0\.75 cents\./);
  assert.match(text("white-label-crypto-checkout-brand-owned-payment-page"), /- Total while the surcharge applies: \$52\.50 a month, or 1\.05% of sales\./);
  assert.match(text("white-label-crypto-checkout-brand-owned-payment-page"), /- It passes \$15,000 settled at the end of month three\. From then on it pays only the standard \$37\.50 a month\./);
  assert.match(text("white-label-crypto-checkout-brand-owned-payment-page"), /The surcharge comes to about \$45 in total, which is 0\.3% of \$15,000\. On a single \$200 order in that period, the store pays \$1\.50 in standard fee and \$0\.60 in surcharge\./);
  assert.match(text("white-label-crypto-checkout-brand-owned-payment-page"), /the 0\.75% fee is 0\.75 cents \(plus 0\.3 cents of surcharge while it applies\)/);
  assert.match(text("dating-membership-platforms-crypto-payments"), /while a 0\.75% fee comes to about \$0\.22\./);
  assert.match(text("event-ticketing-crypto-payments"), /against \$1\.88 for a 0\.75% fee/);
  assert.match(text("event-ticketing-crypto-payments"), /Speed matters with a 45-minute window/);
  const banner = DEFAULT_AD_SLOTS.find((s) => s.slot_key === "header_banner")!;
  assert.ok(applySettingsText(banner.html_code, OTHER).includes("Accept 10 Coins on 8 Networks at a 0.75% Flat Fee"));
  const seo = CONTENT_SEO_METADATA_CHANGES.find((c) => c.slug === "creator-economy-monetization-without-platform-cuts")!;
  assert.equal(applySettingsText(seo.title!.to, OTHER), "Creator Monetization: Keep 99.25% Without Platform Cuts");
});

test("stored Markdown from the calendar renders with the current values on the page", () => {
  const html = renderToStaticMarkup(
    createElement(MarkdownRenderer, { content: article("white-label-crypto-checkout-brand-owned-payment-page").content, settings: OTHER })
  );
  assert.deepEqual(findSettingsTokens(html), []);
  assert.ok(html.includes("White-label adds another 0.3% per payment until your store has settled $15,000"), "prose");
  assert.ok(html.includes("<td data-label=\"Standard checkout\">0.75% per payment</td>"), "table cells");
});

// --- Correction rules on text written with tokens --------------------------------

test("correction rules match text written with tokens as it reads at the WRITTEN values", () => {
  const cases: Array<[string, string]> = [
    [
      "1. Choose a preset quick-amount pill or type a custom USD value (minimum {{min_invoice}}).",
      "1. Pick a suggested amount or type your own under **Amount**, and choose USD or EUR under **Currency**.",
    ],
    [
      "It shows **Direct Non-Custodial Settlement ({{fee_percent}} Fee)** badge, network selector, and optional client reference note.",
      "It shows a **Paid straight to their own wallet** badge, amount and currency fields, a coin selector, and an optional client reference note.",
    ],
    // Tokens outside a match stay, and "$$" in a replacement is one dollar sign.
    ["Pay {{fee_percent}} now; tested on Base Sepolia and live on Base", "Pay {{fee_percent}} now; tested with a $1 payment and live on Base"],
    // A rule whose replacement holds the token gives the same text back.
    ["When the balance reaches {{fee_limit}}, TRON pauses.", "When the balance reaches {{fee_limit}}, TRON pauses."],
  ];
  for (const [before, after] of cases) {
    const once = correctContentText(before);
    assert.equal(once, after);
    assert.equal(correctContentText(once), once, `not idempotent: ${after}`);
  }
  // The literal wording is corrected exactly as before.
  assert.equal(
    correctContentText("1. Choose a preset quick-amount pill or type a custom USD value (minimum $0.50)."),
    "1. Pick a suggested amount or type your own under **Amount**, and choose USD or EUR under **Currency**."
  );
  // An unknown name is not a token: the text around it is matched as it is.
  assert.equal(correctContentText("tested on Base Sepolia and live on {{not_a_setting}}"), "tested with a $1 payment and live on {{not_a_setting}}");
  // Inside JSON columns the result still parses.
  const steps = JSON.stringify([{ title: "Test", body_markdown: "Type a value (minimum {{min_invoice}}). Choose a preset quick-amount pill or type a custom USD value (minimum {{min_invoice}})." }]);
  const [change] = correctContentRow({ id: "g1", steps_json: steps });
  assert.ok(change && JSON.parse(change.corrected)[0].body_markdown.startsWith("Type a value (minimum {{min_invoice}}). Pick a suggested amount"));
});

test("the marker is held at content_corrections_v2 for one deploy and the corrections run on the calendar without changing it", () => {
  assert.equal(CONTENT_CORRECTIONS_MARKER_KEY, "content_corrections_v2");
  for (const text of allStrings([VERTICAL_ARTICLES, VERTICAL_GUIDES])) {
    assert.equal(correctContentText(text), text, text.slice(0, 80));
  }
});

// --- The bootstrap step: plan per row --------------------------------------------

/** A stored row the way production holds it: the module values written out at the WRITTEN values. */
function literalRow(table: SettingsTokenTable, key: string, values: Record<string, string>): Record<string, unknown> {
  const row: Record<string, unknown> = { [SETTINGS_TOKEN_KEY_COLUMN[table]]: key };
  for (const [column, value] of Object.entries(values)) row[column] = applySettingsText(value);
  return row;
}

function applyPlan(row: Record<string, unknown>, plan: SettingsTokenRowPlan): Record<string, unknown> {
  const out = { ...row };
  for (const change of plan.changes) out[change.column] = change.updated;
  return out;
}

test("every seed and calendar row and the header banner has a module row, stored the way the bootstrap stores it", () => {
  const rows = moduleContentRows();
  const byTable = { blog_posts: 0, guides: 0, ad_slots: 0 } as Record<SettingsTokenTable, number>;
  for (const row of rows.values()) {
    byTable[row.table]++;
    for (const column of Object.keys(row.values)) assert.ok(SETTINGS_TOKEN_COLUMNS[row.table].includes(column), `${row.key}: ${column}`);
    for (const [column, value] of Object.entries(row.values)) {
      if (column.endsWith("_json")) assert.doesNotThrow(() => JSON.parse(value), `${row.key} ${column}`);
    }
  }
  assert.ok(byTable.blog_posts >= 48 && byTable.guides >= 21, JSON.stringify(byTable));
  assert.equal(byTable.ad_slots, 3);
  assert.deepEqual([...SETTINGS_TOKEN_AD_SLOTS], ["header_banner", "blog_sidebar", "footer_banner"]);
  for (const a of VERTICAL_ARTICLES) assert.ok(rows.has(`blog_posts:${a.id}`), a.id);
  for (const g of VERTICAL_GUIDES) assert.ok(rows.has(`guides:${g.id}`), g.id);
  // The search title change is part of the stored form.
  const router = [...rows.values()].find((r) => r.slug === "payvify-router-atomic-split-smart-contract-architecture");
  assert.equal(router?.values.meta_title, "Inside PayvifyRouter.sol: Atomic {{fee_percent}} Split Architecture");
});

test("(a) a stored row that still reads like its module takes the module's tokens, and a second run changes nothing", () => {
  let changed = 0;
  for (const m of moduleContentRows().values()) {
    const row = literalRow(m.table, m.key, m.values);
    const plan = planSettingsTokenRow(m.table, row);
    assert.equal(plan.fromModule, true);
    for (const change of plan.changes) {
      assert.equal(change.source, "module", `${m.key} ${change.column}`);
      assert.ok(readsTheSame(change.original, change.updated), `${m.key} ${change.column}`);
      if (change.column.endsWith("_json")) JSON.parse(change.updated);
      changed++;
    }
    assert.deepEqual(planSettingsTokenRow(m.table, applyPlan(row, plan)).changes, [], `${m.key}: not idempotent`);
    // A row that already holds the module's text needs nothing.
    assert.deepEqual(planSettingsTokenRow(m.table, { [SETTINGS_TOKEN_KEY_COLUMN[m.table]]: m.key, ...m.values }).changes, []);
  }
  assert.ok(changed >= 60, `only ${changed} columns`);
});

test("(b) an edited row or a row from no module gets its literal figures tokenized, and JSON stays valid", () => {
  const tron = moduleContentRows().get("blog_posts:blog_cal_01_tron_usdt_trc20")!;
  const edited = literalRow("blog_posts", tron.key, tron.values);
  edited.content = `${edited.content}\n\nUpdate: Payvify charges 0.5% per payment.`;
  const plan = planSettingsTokenRow("blog_posts", edited);
  const content = plan.changes.find((c) => c.column === "content")!;
  assert.equal(content.source, "tokenized");
  assert.ok(content.updated.endsWith("Update: Payvify charges {{fee_percent}} per payment."));
  assert.ok(readsTheSame(content.original, content.updated));
  // The other columns still come from the module.
  assert.ok(plan.changes.filter((c) => c.column !== "content").every((c) => c.source === "module"));

  const admin = planSettingsTokenRow("guides", {
    id: "guide_admin_1",
    title: "Accept USDC With a 0.5% Fee",
    intro_markdown: "Payvify charges a 0.5% flat fee per payment. Invoices expire after 30 minutes by default.",
    faq_json: JSON.stringify([{ question: "What is the fee?", answer: "Payvify charges 0.5% per payment." }]),
    related_links_json: JSON.stringify([{ label: "The 0.5% fee", href: "/compare/0.5%-fee" }]),
    prerequisites_json: '[ "Pay a 0.5% fee per payment" ]',
    steps_json: "[not json",
  });
  assert.equal(admin.fromModule, false);
  const get = (column: string) => admin.changes.find((c) => c.column === column);
  assert.equal(get("title")?.updated, "Accept USDC With a {{fee_percent}} Fee");
  assert.equal(get("intro_markdown")?.updated, "Payvify charges a {{fee_percent}} flat fee per payment. Invoices expire after {{invoice_expiry}} by default.");
  assert.deepEqual(JSON.parse(get("faq_json")!.updated), [{ question: "What is the fee?", answer: "Payvify charges {{fee_percent}} per payment." }]);
  assert.equal(JSON.parse(get("related_links_json")!.updated)[0].href, "/compare/0.5%-fee", "links are never tokenized");
  // JSON in another layout, or JSON that does not parse, is left as it is with a note.
  assert.equal(get("prerequisites_json"), undefined);
  assert.equal(get("steps_json"), undefined);
  assert.deepEqual(admin.notes.map((n) => n.column).sort(), ["prerequisites_json", "steps_json"]);
  for (const c of admin.changes) assert.ok(readsTheSame(c.original, c.updated), c.column);
  // Idempotent.
  const again = planSettingsTokenRow("guides", applyPlan({ id: "guide_admin_1", title: get("title")!.updated, intro_markdown: get("intro_markdown")!.updated }, admin));
  assert.deepEqual(again.changes, []);
});

test("the header banner: production's text takes the module's tokens, an edited banner is tokenized", () => {
  const banner = DEFAULT_AD_SLOTS.find((s) => s.slot_key === "header_banner")!;
  const production = applySettingsText(banner.html_code);
  const plan = planSettingsTokenRow("ad_slots", { slot_key: "header_banner", html_code: production });
  assert.deepEqual(plan.changes.map((c) => [c.column, c.source, c.updated]), [["html_code", "module", banner.html_code]]);
  const custom = "<div><strong>Accept 11 Coins on 9 Networks at a 0.50% Flat Fee</strong> this week only</div>";
  const edited = planSettingsTokenRow("ad_slots", { slot_key: "header_banner", html_code: custom });
  assert.equal(edited.changes[0]?.source, "tokenized");
  assert.equal(
    applySettingsText(edited.changes[0].updated, OTHER),
    "<div><strong>Accept 10 Coins on 8 Networks at a 0.75% Flat Fee</strong> this week only</div>"
  );
  // The blog sidebar follows its seeded text only: an ad the admin wrote is never tokenized.
  const sidebar = DEFAULT_AD_SLOTS.find((s) => s.slot_key === "blog_sidebar")!;
  assert.ok(sidebar.html_code.includes(">{{fee_percent}} Processing</span>"));
  const seeded = planSettingsTokenRow("ad_slots", { slot_key: "blog_sidebar", html_code: applySettingsText(sidebar.html_code) });
  assert.deepEqual(seeded.changes.map((c) => [c.source, c.updated]), [["module", sidebar.html_code]]);
  assert.ok(applySettingsText(sidebar.html_code, OTHER).includes(">0.75% Processing</span>"));
  const sponsor = planSettingsTokenRow("ad_slots", { slot_key: "blog_sidebar", html_code: "<div>Payvify charges a 0.5% fee per payment</div>" });
  assert.deepEqual(sponsor.changes, []);
  // The round 3 UPDATE in db.ts writes the same headline as the seed.
  const db = read("src", "lib", "db.ts");
  const update = /'Accept USDC & USDT Globally at 0\.50% Flat Fee',\s*'([^']+)'\)/.exec(db);
  assert.ok(update, "the banner UPDATE");
  assert.equal(update[1], "Accept {{coin_count}} Coins on {{network_count}} Networks at a {{fee_percent,dp2}} Flat Fee");
  assert.ok(banner.html_code.includes(update[1]));
  assert.equal(applySettingsText(update[1]), "Accept 11 Coins on 9 Networks at a 0.50% Flat Fee");
});

test("the rows are read with fixed SELECTs of the planned columns only", () => {
  for (const table of SETTINGS_TOKEN_TABLES) {
    const { sql, params } = selectSettingsTokenRows(table);
    assert.match(sql, /^SELECT [a-z_, ]+ FROM (blog_posts|guides|ad_slots)\b/);
    for (const column of [SETTINGS_TOKEN_KEY_COLUMN[table], ...SETTINGS_TOKEN_COLUMNS[table]]) assert.ok(sql.includes(column), column);
    assert.ok(!/sources_json|canonical_url|slug,/.test(sql), sql);
    if (table === "ad_slots") assert.deepEqual(params, [["header_banner", "blog_sidebar", "footer_banner"]]);
  }
});

test("db.ts writes the tokens row by row with a lock timeout, backs up first and records the marker last", () => {
  const db = read("src", "lib", "db.ts");
  const step = db.slice(db.indexOf("export async function applyContentSettingsTokens"), db.indexOf("async function runBootstrap"));
  assert.ok(step.length > 500, "the step exists");
  // Once per marker: a later bootstrap leaves text the admin writes afterwards alone.
  assert.match(step, /WHERE key = \$1",\s*\[CONTENT_CORRECTIONS_MARKER_KEY\]\s*\);\s*if \(Number\(done\?\.n\) > 0\) return \{ ok: true, changed: 0, failed: 0 \};/);
  assert.match(step, /withRawTransaction\(async \(client\) => \{[^}]*?await client\.query\("SET LOCAL lock_timeout = '2s'; SET LOCAL statement_timeout = '20s'"\);/);
  const backup = step.indexOf("INSERT INTO content_corrections_backup");
  const update = step.indexOf("UPDATE ${table} SET ${sets} WHERE ${keyColumn}");
  assert.ok(backup > 0 && update > backup, "backup before the update");
  assert.match(step, /AND \$\{guards\}/, "the update names the values it read");
  assert.match(step, /`\$\{change\.column\}@\$\{CONTENT_CORRECTIONS_MARKER_KEY\}`/, "a second backup key when the column has one");
  assert.match(step, /if \(res\.rowCount !== 1\) throw new ContentRowChangedError/);
  assert.match(step, /return \{ ok: failed === 0, changed, failed \};/);
  // Marker: written once the corrections and this step both succeeded, after the other content steps.
  const boot = db.slice(db.indexOf("async function runBootstrap"));
  assert.ok(boot.indexOf("applyContentVerticals()") < boot.indexOf("applyContentSettingsTokens()"));
  assert.match(boot, /if \(contentCorrected && \(await applyContentSettingsTokens\(\)\)\.ok\) \{\s*await rawExecute\([\s\S]{0,160}\[CONTENT_CORRECTIONS_MARKER_KEY, new Date\(\)\.toISOString\(\)\]/);
  // The probe still waits for the four content markers.
  assert.match(boot, /Number\(probe\.txu\) >= MARKED_SCHEMA_MIGRATIONS\.length \+ 4/);
  // The search title step compares at the WRITTEN values and updates the exact value it read.
  const seo = db.slice(db.indexOf("export async function applyContentSeoMetadata"), db.indexOf("export async function applyContentBylines"));
  assert.match(seo, /!readsTheSame\(row\.value, edit\.from\)/);
  assert.match(seo, /WHERE id = \$2 AND \$\{column\} = \$3/);
});

test("a stored search title written with tokens still matches the text a change replaces", () => {
  const change = CONTENT_SEO_METADATA_CHANGES.find((c) => c.slug === "payvify-router-atomic-split-smart-contract-architecture")!;
  const tokenized = "Inside PayvifyRouter.sol: Atomic {{net_percent}} / {{fee_percent}} Smart Contract Architecture";
  assert.equal(readsTheSame(tokenized, change.title!.from), true);
  assert.equal(readsTheSame(change.title!.to, change.title!.from), false);
  assert.equal(readsTheSame("Edited by the admin", change.title!.from), false);
});

// --- The dry-run script ----------------------------------------------------------

test("the dry run reads in one read-only transaction, runs only SELECTs and always rolls back", async () => {
  const banner = DEFAULT_AD_SLOTS.find((s) => s.slot_key === "header_banner")!;
  const tron = moduleContentRows().get("blog_posts:blog_cal_01_tron_usdt_trc20")!;
  const statements: string[] = [];
  const client = {
    async query(sql: string) {
      statements.push(sql.trim());
      if (/FROM system_settings/.test(sql)) return { rows: [{ n: 0 }] };
      if (/FROM ad_slots/.test(sql)) return { rows: [{ slot_key: "header_banner", html_code: applySettingsText(banner.html_code) }] };
      if (/FROM blog_posts/.test(sql)) {
        return {
          rows: [
            literalRow("blog_posts", tron.key, tron.values),
            { id: "admin_post", title: "Payvify charges 0.5% per payment", content: "Payvify charges a 0.5% flat fee." },
          ],
        };
      }
      return { rows: [] };
    },
  };
  const { plans, markerRecorded } = await planFromDatabase(client);
  assert.equal(markerRecorded, false);
  assert.equal(statements[0], "BEGIN READ ONLY");
  assert.equal(statements[1], "SET LOCAL statement_timeout = '20s'");
  assert.equal(statements[2], "SET LOCAL lock_timeout = '2s'");
  assert.equal(statements[statements.length - 1], "ROLLBACK");
  for (const sql of statements.slice(3, -1)) assert.match(sql, /^SELECT /, sql);
  const summary = summarizeSettingsTokenPlans(plans, { samples: 2 });
  assert.ok(summary.json.counts.module > 0 && summary.json.counts.tokenized === 2, JSON.stringify(summary.json.counts));
  assert.match(summary.text, /\(a\) module value +\d+ column\(s\) in 2 row\(s\)/);
  assert.match(summary.text, /\(b\) stored value tokenized +2 column\(s\) in 1 row\(s\)/);
  assert.match(summary.text, /old: Payvify charges a 0\.5% flat fee\.\n {4}new: Payvify charges a \{\{fee_percent\}\} flat fee\./);
  // An error still ends with ROLLBACK.
  const failing: string[] = [];
  await assert.rejects(
    planFromDatabase({
      async query(sql: string) {
        failing.push(sql.trim());
        if (sql.startsWith("SELECT")) throw new Error("boom");
        return { rows: [] };
      },
    }),
    /boom/
  );
  assert.equal(failing[failing.length - 1], "ROLLBACK");
  // The script never loads an .env file.
  assert.ok(!/dotenv|\.env\.local/.test(read("scripts", "content-settings-dry-run.ts").replace(/never loads an \.env file|never load[s]? an \.env file/g, "")));
});

test("the report shows the text around the first difference", () => {
  const d = firstDifference(`${"a".repeat(100)} 0.5% fee ${"b".repeat(100)}`, `${"a".repeat(100)} {{fee_percent}} fee ${"b".repeat(100)}`, 20);
  assert.ok(d.before.includes("0.5% fee") && d.after.includes("{{fee_percent}} fee"), JSON.stringify(d));
  assert.ok(d.before.startsWith("...") && d.after.endsWith("..."));
});

// --- Render paths ------------------------------------------------------------------

test("the blog index states the stablecoin fee from the settings in its JSON-LD", () => {
  const page = read("src", "app", "blog", "page.tsx");
  assert.match(page, /description: applySettingsText\(\s*"Peer-reviewed editorial research covering global payment economics, card interchange vs\. \{\{fee_percent\}\} Layer-2 stablecoins/);
  assert.match(page, /\{\{fee_percent\}\} Layer-2 stablecoins, B2B treasury architecture, and smart contract security\.",\s*settingsText\s*\)/);
  assert.ok(!/interchange vs\. 0\.5%/.test(page));
});
