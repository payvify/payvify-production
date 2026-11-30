import { test } from "node:test";
import assert from "node:assert/strict";
import { VERTICAL_ARTICLES, VERTICAL_GUIDES } from "../src/lib/content-verticals";
import { NETWORKS_COMMERCIAL_LIST } from "../src/lib/commercial/networks-data";
import { ACCEPT_TOKEN_LIST } from "../src/lib/commercial/accept-data";
import { INTEGRATION_ENTRIES, INTEGRATIONS_HUB_PATH, integrationHref } from "../src/lib/integrations";
import { applySettingsText } from "../src/lib/settings-text";

// Pages an article may link to. Guides and posts are the ones that exist in
// production (checked when the list was written) plus the calendar itself.
const STATIC_PATHS = new Set([
  "/", "/docs", "/docs/woocommerce", "/guides", "/blog", "/security", "/no-kyc-compliance", "/status", "/affiliates",
  "/register", "/glossary", "/contact", "/about",
  INTEGRATIONS_HUB_PATH, ...INTEGRATION_ENTRIES.map((e) => integrationHref(e)),
  "/solutions/freelancers", "/solutions/saas", "/solutions/woocommerce", "/solutions/digital-products", "/solutions/agencies", "/solutions/creators",
  "/compare/non-custodial-vs-custodial", "/compare/crypto-vs-cards-and-wires", "/compare/payvify-vs-traditional-gateways",
  ...NETWORKS_COMMERCIAL_LIST.map((n) => `/networks/${n.slug}`),
  ...ACCEPT_TOKEN_LIST.map((t) => `/accept/${t.slug}`),
  "/guides/rest-api-invoice-lifecycle-idempotent-checkout", "/guides/hmac-sha256-webhook-verification-security-guide",
  "/guides/saas-recurring-crypto-billing-renewal-invoices", "/guides/chargeback-free-digital-goods-refund-policy",
  "/guides/crypto-bookkeeping-csv-ledgers-tax-readiness", "/guides/public-payment-profile-and-open-amount-links",
  "/guides/receive-first-crypto-payment-no-code", "/guides/understanding-stablecoins-usdc-usdt-eurc",
  "/guides/what-is-non-custodial-wallet-setup-guide", "/guides/treasury-wallet-security-anti-phishing-handbook",
  "/guides/woocommerce-non-custodial-crypto-checkout-setup",
  "/blog/why-payment-processors-freeze-merchant-accounts", "/blog/true-cost-of-card-processing-hidden-fees-2026",
  "/blog/b2b-stablecoin-settlement-vs-swift-wire-transfers", "/blog/how-non-custodial-crypto-payment-gateways-work",
  ...VERTICAL_ARTICLES.map((a) => `/blog/${a.slug}`),
  ...VERTICAL_GUIDES.map((g) => `/guides/${g.slug}`),
]);

const BANNED = [/Base Sepolia/i, /test tokens/i, /retried up to five/i, /zero[- ]risk/i, /guarantee/i, /untraceable/i, /\banonymous(ly)?\b/i, /\bbypass/i, /evade/i, /revolutionary/i, /game-chang/i, /cutting-edge/i, /\bsovereign/i, /seamless/i];
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

function internalLinks(markdown: string): string[] {
  return [...markdown.matchAll(/\]\((\/[^)\s#]*)(#[^)]*)?\)/g)].map((m) => m[1].replace(/\/$/, "") || "/");
}

function checkMarkdown(label: string, md: string) {
  // Code blocks may hold comments and markup; only the prose is checked.
  const prose = md.replace(/```[\s\S]*?```/g, "");
  for (const line of prose.split("\n")) {
    const t = line.trim();
    assert.ok(!/^#(?!#)/.test(t) && !/^####/.test(t), `${label}: only ## and ### headings are rendered (${t.slice(0, 40)})`);
    assert.ok(!/^!\[/.test(t), `${label}: images are not rendered`);
    assert.ok(!/<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i.test(t.replace(/`[^`]*`/g, "")), `${label}: raw HTML (${t.slice(0, 40)})`);
  }
  for (const href of internalLinks(prose)) assert.ok(STATIC_PATHS.has(href), `${label}: links to an unknown page ${href}`);
  assert.ok(!EMOJI.test(md), `${label}: emoji`);
  for (const rx of BANNED) assert.ok(!rx.test(md), `${label}: banned wording ${rx}`);
}

test("every scheduled article is complete and fits search results", () => {
  const slugs = new Set<string>();
  const ids = new Set<string>();
  for (const a of VERTICAL_ARTICLES) {
    assert.ok(!slugs.has(a.slug) && !ids.has(a.id), `duplicate ${a.slug}`);
    slugs.add(a.slug);
    ids.add(a.id);
    assert.match(a.slug, /^[a-z0-9]+(-[a-z0-9]+)+$/);
    // Settings tokens ({{fee_percent}}) count with the text they show at the built-in values.
    const metaTitle = applySettingsText(a.meta_title);
    const metaDescription = applySettingsText(a.meta_description);
    const title = applySettingsText(a.title);
    assert.ok(metaTitle.length <= 60, `${a.slug}: meta title is ${metaTitle.length} characters`);
    assert.ok(metaDescription.length >= 110 && metaDescription.length <= 160, `${a.slug}: meta description is ${metaDescription.length} characters`);
    assert.ok(title.length >= 30 && title.length <= 110, `${a.slug}: title length ${title.length}`);
    assert.equal(a.key_takeaways.length, 4, `${a.slug}: key takeaways`);
    assert.ok(a.faqs.length >= 5 && a.faqs.length <= 6, `${a.slug}: ${a.faqs.length} FAQs`);
    assert.ok(a.sources.length >= 2 && a.sources.every((s) => /^https:\/\//.test(s.url)), `${a.slug}: sources`);
    const n = words(a.content);
    assert.ok(n >= 1400, `${a.slug}: only ${n} words`);
    assert.ok(/^\|.*\|\s*$/m.test(a.content) && /^\|\s*:?-{3,}/m.test(a.content), `${a.slug}: needs a comparison table`);
    assert.ok(a.content.includes("```"), `${a.slug}: needs the integration code sample`);
    assert.ok(internalLinks(a.content).length >= 5, `${a.slug}: too few internal links`);
    checkMarkdown(a.slug, a.content);
    for (const f of a.faqs) checkMarkdown(`${a.slug} FAQ`, `${f.question} ${f.answer}`);
    assert.ok(Date.parse(a.scheduled_for) > Date.parse("2026-11-30T00:00:00Z"), `${a.slug}: scheduled in the past`);
  }
  const dates = VERTICAL_ARTICLES.map((a) => a.scheduled_for.slice(0, 10));
  assert.equal(new Set(dates).size, dates.length, "one article per day at most");
});

test("the scheduled guide has numbered steps with checks", () => {
  for (const g of VERTICAL_GUIDES) {
    const metaDescription = applySettingsText(g.meta_description);
    assert.ok(applySettingsText(g.meta_title).length <= 60, `${g.slug}: meta title`);
    assert.ok(metaDescription.length >= 110 && metaDescription.length <= 160, `${g.slug}: meta description ${metaDescription.length}`);
    assert.ok(g.steps.length >= 5, `${g.slug}: steps`);
    g.steps.forEach((s, i) => {
      assert.equal(s.step_number, i + 1, `${g.slug}: step numbers`);
      assert.ok(s.verification.length > 20, `${g.slug}: step ${i + 1} has no check`);
      checkMarkdown(`${g.slug} step ${i + 1}`, s.body_markdown);
    });
    checkMarkdown(`${g.slug} intro`, g.intro_markdown);
    checkMarkdown(`${g.slug} deep dive`, g.deep_dive_markdown);
    for (const l of g.related_links) assert.ok(STATIC_PATHS.has(l.href.replace(/\/$/, "")), `${g.slug}: related link ${l.href}`);
    assert.ok(g.faqs.length >= 5, `${g.slug}: FAQs`);
  }
});
