import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildPageMetadata,
  buildSchemaGraph,
  buildSearchTitle,
  clampDescription,
  stripBrandSuffix,
} from "../src/lib/schema";
import { buildOgImagePath, normalizeOgText, ogKickerForPath, verifyOgText } from "../src/lib/og";
import { ProtectedEmail, withProtectedEmails } from "../src/components/ProtectedEmail";
import { CONTENT_SEO_METADATA_CHANGES } from "../src/lib/content-seo-metadata";
import { BYLINE_REPLACEMENTS, TEAM_BYLINES, isTeamByline } from "../src/lib/content-bylines";
import { generateMetadata as wooDocsMetadata } from "../src/app/docs/woocommerce/page";
import { getIntegration, pluginReleaseFor } from "../src/lib/integrations";
import { MAINNET_RAILS } from "../src/lib/rail-controls";
import { ACCEPT_TOKEN_LIST } from "../src/lib/commercial/accept-data";
import {
  ACCEPT_PAGE_LLMS_TEXT,
  acceptPageUrls,
  buildAcceptLlmsLines,
  formatFeePercent,
  joinWithAnd,
  networkCoinList,
  wooCommerceSolutionSummary,
} from "../src/app/llms.txt/llms-content";
import { DICTIONARIES } from "../src/i18n";
import { applySettingsText } from "../src/lib/settings-text";

test("search titles fit in 60 characters and keep the main clause", () => {
  assert.equal(buildSearchTitle("Accept USDC Payments (0.5% Fee) | Non-Custodial Merchant Gateway — No KYC"), "Accept USDC Payments (0.5% Fee) | Payvify");
  assert.equal(buildSearchTitle("Privacy Policy — GDPR Data Minimization & Cryptographic Ledger Scope"), "Privacy Policy | Payvify");
  assert.equal(buildSearchTitle("Payvify vs Traditional Payment Gateways | Fees, Custody, API & UX Matrix"), "Payvify vs Traditional Payment Gateways");
  assert.equal(buildSearchTitle("Short title"), "Short title | Payvify");
  for (const raw of [
    "Inside PayvifyRouter.sol: Atomic 99.5% / 0.5% Smart Contract Architecture Explained In Depth",
    "A".repeat(90),
    "Word ".repeat(30),
  ]) {
    const t = buildSearchTitle(raw);
    assert.ok(t.length <= 60, `${t.length}: ${t}`);
    assert.ok(t.length > 0);
  }
});

test("the brand is never doubled", () => {
  assert.equal(stripBrandSuffix("HMAC Webhook Verification Guide | Payvify"), "HMAC Webhook Verification Guide");
  assert.equal(stripBrandSuffix("Crypto Payment Guide | Payvify Guide"), "Crypto Payment Guide");
  assert.equal(stripBrandSuffix("Guide — Payvify.io"), "Guide");
  const t = buildSearchTitle("How to Accept Crypto | Payvify");
  assert.equal(t.match(/Payvify/g)?.length, 1);
});

test("descriptions fit in 155 characters, preferring whole sentences", () => {
  const short = "A short description.";
  assert.equal(clampDescription(short), short);
  const two =
    "Accept stablecoins straight into your own wallet on six networks with no custody at any point in the payment flow at all. A second sentence that pushes it over the limit by quite a lot.";
  assert.equal(clampDescription(two), "Accept stablecoins straight into your own wallet on six networks with no custody at any point in the payment flow at all.");
  const one = "word ".repeat(60).trim();
  const c = clampDescription(one);
  assert.ok(c.length <= 156 && c.endsWith("…"), c);
});

test("page metadata: short title, one canonical, no language alternates, a signed preview image", () => {
  const m = buildPageMetadata({
    title: "Base Crypto Payment Gateway (USDC & USDT) | 0.5% Non-Custodial Processor",
    description: "Accept native USDC and USDT on Base.",
    path: "/networks/base",
  });
  assert.deepEqual(m.title, { absolute: "Base Crypto Payment Gateway (USDC & USDT) | Payvify" });
  assert.deepEqual(m.alternates, { canonical: "/networks/base" });
  const og = m.openGraph as { images: Array<{ url: string; width: number; height: number }> };
  assert.equal(og.images.length, 1);
  assert.equal(og.images[0].width, 1200);
  const url = new URL(og.images[0].url, "https://payvify.io");
  assert.equal(url.pathname, "/og");
  assert.ok(verifyOgText(url.searchParams.get("t")!, url.searchParams.get("k")!, url.searchParams.get("s")!));
  assert.equal(m.robots, undefined);
  const hidden = buildPageMetadata({ title: "Sign in", description: "Sign in.", path: "/login", noindex: true });
  assert.deepEqual(hidden.robots, { index: false, follow: true });
});

test("preview images only render the titles this site signed", () => {
  const path = buildOgImagePath("Accept Bitcoin Payments", "/accept/btc");
  const u = new URL(path, "https://payvify.io");
  const t = u.searchParams.get("t")!;
  const k = u.searchParams.get("k")!;
  const s = u.searchParams.get("s")!;
  assert.equal(k, "Accept crypto payments");
  assert.ok(verifyOgText(t, k, s));
  assert.equal(verifyOgText("Send 1 BTC to this address", k, s), false);
  assert.equal(verifyOgText(t, "Official notice", s), false);
  assert.equal(verifyOgText(t, k, ""), false);
  assert.equal(normalizeOgText("x".repeat(500)).title.length, 120);
  assert.equal(ogKickerForPath("/guides/a-guide"), "Guide");
  assert.equal(ogKickerForPath("/"), "Non-custodial crypto payments");
  assert.equal(ogKickerForPath("/integrations"), "Integrations");
  assert.equal(ogKickerForPath("/integrations/prestashop"), "Integration");
  assert.equal(ogKickerForPath("/docs/woocommerce"), "Integration");
  assert.equal(ogKickerForPath("/docs"), "Developer docs");
});

test("site-wide structured data names all 9 networks and 11 coins", () => {
  const graph = buildSchemaGraph({ includeSoftwareApp: true })["@graph"];
  const org = graph.find((n) => n["@type"] === "Organization")!;
  const app = graph.find((n) => n["@type"] === "SoftwareApplication")!;
  const text = `${org.description} ${JSON.stringify(app.featureList)}`;
  for (const network of ["Base", "Polygon", "Arbitrum One", "BNB Smart Chain", "Solana", "Bitcoin", "Litecoin", "Dogecoin", "TRON"]) {
    assert.ok(String(org.description).includes(network), `Organization description misses ${network}`);
  }
  for (const coin of ["USDC", "USDT", "EURC", "ETH", "POL", "BNB", "SOL", "BTC", "LTC", "DOGE", "TRX"]) {
    assert.ok(new RegExp(`\\b${coin}\\b`).test(String(org.description)), `Organization description misses ${coin}`);
  }
  assert.ok(!/Single-File/i.test(text), "the plugin list is out of date");
  assert.ok(!/audited/i.test(text), "the router is not audited");
});

test("a downloadable plugin is a free SoftwareApplication with its version, size and download", () => {
  const graph = buildSchemaGraph({
    softwareDownload: {
      name: "Payvify for PrestaShop",
      description: "Crypto payments for PrestaShop.",
      path: "/integrations/prestashop",
      downloadPath: "/downloads/payvify-prestashop.zip",
      version: "1.0.0",
      fileSizeBytes: 2 * 1024 * 1024,
      datePublished: "2026-11-30",
      softwareRequirements: ["PrestaShop 1.7.8+", "PHP 7.2+"],
    },
  })["@graph"];
  const app = graph.find((n) => n["@type"] === "SoftwareApplication")!;
  assert.equal(app.applicationCategory, "BusinessApplication");
  assert.equal(app.softwareVersion, "1.0.0");
  assert.equal(app.fileSize, "2.0 MB");
  assert.match(String(app.downloadUrl), /\/downloads\/payvify-prestashop\.zip$/);
  assert.equal(app.softwareRequirements, "PrestaShop 1.7.8+, PHP 7.2+");
  assert.equal((app.offers as { price: string }).price, "0");
  assert.match(String(app["@id"]), /\/integrations\/prestashop#software$/);
});

test("email addresses are real mailto links kept away from Cloudflare's rewrite", () => {
  const html = renderToStaticMarkup(createElement(ProtectedEmail, { address: "support@payvify.io" }));
  assert.match(html, /<!--email_off--><a href="mailto:support@payvify.io" class="[^"]*">support@payvify.io<\/a><!--\/email_off-->/);
  // Anything that is not an address is rendered as plain, escaped text.
  const bad = renderToStaticMarkup(createElement(ProtectedEmail, { address: '"><script>alert(1)</script>' }));
  assert.ok(!bad.includes("<script>"));
  const mixed = renderToStaticMarkup(createElement("p", null, withProtectedEmails("Write to legal@payvify.io or security@payvify.io today.")));
  assert.equal(mixed.match(/email_off--><a href="mailto:/g)?.length, 2);
  assert.ok(mixed.includes("Write to ") && mixed.includes(" today."));
  assert.equal(withProtectedEmails("no address here"), "no address here");
});

test("stored title and description changes fit the limits and target distinct rows", () => {
  const seen = new Set<string>();
  for (const c of CONTENT_SEO_METADATA_CHANGES) {
    const key = `${c.table}:${c.slug}`;
    assert.ok(!seen.has(key), `duplicate ${key}`);
    seen.add(key);
    // A `to` text may state the fee as a settings token: its length is the
    // length it reads with, at the built-in values.
    if (c.title) {
      const title = applySettingsText(c.title.to);
      assert.ok(title.length <= 60, `${c.slug}: ${title.length}`);
      assert.notEqual(title, c.title.from);
    }
    if (c.description) {
      const description = applySettingsText(c.description.to);
      assert.ok(description.length <= 155 && description.length >= 100, `${c.slug}: ${description.length}`);
    }
    for (const text of [c.title?.to, c.description?.to]) if (text) assert.ok(!/[\n\\"]/.test(text));
  }
  assert.ok(CONTENT_SEO_METADATA_CHANGES.length >= 50);
});

test("bylines: every seeded person maps to a described Payvify team", () => {
  const teams = new Set(TEAM_BYLINES.map((t) => t.name));
  for (const r of BYLINE_REPLACEMENTS) {
    assert.ok(teams.has(r.to), `${r.from} -> ${r.to} has no team description`);
    assert.equal(isTeamByline(r.from), false);
    assert.equal(isTeamByline(r.to), true);
  }
  for (const t of TEAM_BYLINES) {
    assert.ok(!/auditor|principal|years|independent/i.test(`${t.role} ${t.bio}`), t.name);
  }
});

test("/docs/woocommerce describes the plugin as shipped: zip, USD or EUR stores, every coin pair, block checkout", () => {
  const meta = wooDocsMetadata();
  assert.deepEqual(meta.alternates, { canonical: "/docs/woocommerce" });
  const title = (meta.title as { absolute: string }).absolute;
  assert.ok(title.length <= 60, `${title.length}: ${title}`);
  assert.ok(title.endsWith(" | Payvify"), title);
  assert.ok(!/PHP|single-file|Download/i.test(title), title);
  const release = pluginReleaseFor(getIntegration("woocommerce")!);
  if (release) {
    const line = release.version.split(".").slice(0, 2).join(".");
    assert.equal(title, `WooCommerce Crypto Payment Plugin ${line} | Payvify`);
  }
  const description = String(meta.description);
  assert.ok(description.length >= 110 && description.length <= 155, `${description.length}: ${description}`);
  assert.ok(!description.endsWith("…"), "the description must not be cut");
  assert.match(description, /\bzip\b/);
  assert.match(description, /USD or EUR/);
  assert.ok(description.includes(`${MAINNET_RAILS.length} network and coin pairs`), description);
  assert.match(description, /block checkout/i);
  assert.ok(!/single-file|payvify-woocommerce\.php|USDC and USDT in WordPress/i.test(description), description);
});

test("llms.txt lists every /accept page with a true line, the ETH, POL and BNB pages included", () => {
  const text = buildAcceptLlmsLines("https://payvify.io/", 0.5);
  const lines = text.split("\n");
  assert.equal(lines.length, ACCEPT_TOKEN_LIST.length);
  for (const page of ACCEPT_TOKEN_LIST) {
    const url = `(https://payvify.io/accept/${page.slug})`;
    assert.equal(lines.filter((l) => l.includes(url)).length, 1, `${page.slug} listed once`);
    assert.ok(ACCEPT_PAGE_LLMS_TEXT[page.slug], `${page.slug} has its own line`);
  }
  for (const slug of ["eth", "pol", "bnb"]) {
    const line = lines.find((l) => l.includes(`/accept/${slug})`))!;
    assert.ok(line, `${slug} missing`);
    assert.match(line, /fee balance/, `${slug}: the fee on native coins goes on the fee balance`);
    assert.ok(!/split off|atomic/i.test(line), line);
  }
  const usdt = lines.find((l) => l.includes("/accept/usdt)"))!;
  assert.ok(!/atomic/i.test(usdt), "TRON USDT is not settled atomically");
  assert.match(usdt, /on TRON the merchant receives the full payment and the fee goes on the fee balance/);
  assert.ok(!text.includes("{fee}"), "every fee placeholder is filled");
  assert.ok(text.includes("0.50% platform fee"));
  assert.ok(!/Base Sepolia|testnet|audited/i.test(text));
  assert.equal(formatFeePercent(0.75), "0.75%");
  assert.equal(formatFeePercent(Number.NaN), "0.00%");

  const urls = acceptPageUrls("https://payvify.io");
  assert.equal(urls.length, ACCEPT_TOKEN_LIST.length);
  for (const slug of ["eth", "pol", "bnb"]) assert.ok(urls.includes(`https://payvify.io/accept/${slug}`));

  // A page added without its own line is still listed, with its meta description.
  const extra = buildAcceptLlmsLines("https://payvify.io", 0.5, [
    { slug: "xyz" as never, symbol: "XYZ", metaDescription: "A new coin page." },
  ]);
  assert.equal(extra, "- [Accept XYZ Payments](https://payvify.io/accept/xyz): A new coin page.");
});

test("llms.txt names USD or EUR stores and every pair for WooCommerce, and each network's coins", () => {
  // The count is the {{rail_count}} settings token: the pairs switched on in
  // the super admin, every pair at the built-in values.
  const woo = applySettingsText(wooCommerceSolutionSummary());
  assert.match(woo, /USD or EUR/);
  assert.ok(woo.includes(`${MAINNET_RAILS.length} network and coin pairs`), woo);
  assert.ok(!/USDC, USDT, SOL, and BTC/.test(woo));
  assert.equal(networkCoinList("base"), "USDC, USDT, EURC and ETH");
  assert.equal(networkCoinList("polygon"), "USDC, USDT and POL");
  assert.equal(networkCoinList("solana"), "USDC, USDT, EURC and SOL");
  assert.equal(networkCoinList("bitcoin"), "BTC");
  assert.equal(joinWithAnd([]), "");
  assert.equal(joinWithAnd(["A", "B"]), "A and B");
});

/** Every string in a dictionary, with its key path. */
function dictionaryStrings(value: unknown, path = ""): Array<[string, string]> {
  if (typeof value === "string") return [[path, value]];
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => dictionaryStrings(v, path ? `${path}.${k}` : k));
  }
  return [];
}

test("no dictionary states how many guides there are (the count changes as guides go live)", () => {
  const guideCount = /\b\d+\s*[-–]?\s*(?:guide|guía|leitf|руковод|playbook|academ|akadem|академ)/iu;
  for (const [locale, dict] of Object.entries(DICTIONARIES)) {
    for (const [key, text] of dictionaryStrings(dict)) {
      assert.ok(!guideCount.test(text), `${locale} ${key}: ${text}`);
    }
  }
  assert.ok(guideCount.test("Browse our 20-Guide Operational Academy"), "the check finds the old wording");
  assert.ok(guideCount.test("Открыть 20 руководств"));
});

test("every dictionary has exactly the keys of the English one", () => {
  const keys = (d: unknown) => dictionaryStrings(d).map(([k]) => k).sort();
  const english = keys(DICTIONARIES.en);
  for (const [locale, dict] of Object.entries(DICTIONARIES)) {
    assert.deepEqual(keys(dict), english, locale);
  }
  for (const removed of [
    "dashboard.wooPluginShortcut",
    "onboardingChecklist.step4Title",
    "onboardingChecklist.step4Desc",
    "onboardingChecklist.step4Cta",
    "publicProfile.widgetTitle",
    "publicProfile.amountLabel",
    "publicProfile.directSettlementBadge",
  ]) {
    assert.ok(!english.includes(removed), `${removed} is unused and was removed`);
  }
  for (const dict of Object.values(DICTIONARIES)) {
    assert.ok(!dict.homeBento.apiDesc.includes("payvify-woocommerce.php"), dict.localeName);
  }
});
