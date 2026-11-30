import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  INTEGRATION_ENTRIES,
  INTEGRATION_GROUPS,
  INTEGRATIONS_HUB_PATH,
  WOOCOMMERCE_DOCS_PATH,
  buildIntegrationsLlmsSection,
  formatDuration,
  formatFileSize,
  getIntegration,
  integrationGroupOf,
  integrationHref,
  integrationSitemapEntries,
  isPackageMethod,
  isoDuration,
  pluginIntegrationEntries,
  pluginReleaseFor,
  routedIntegrationEntries,
  updatesOrdersAutomatically,
} from "../src/lib/integrations";
import type { IntegrationPageEntry, PluginRelease } from "../src/lib/integrations/types";
import { PLUGIN_RELEASES } from "../src/lib/integrations/plugin-manifest";
import { buildSchemaGraph, buildSearchTitle, stripBrandSuffix } from "../src/lib/schema";
import { ACCEPT_TOKEN_LIST } from "../src/lib/commercial/accept-data";
import { NETWORKS_COMMERCIAL_LIST } from "../src/lib/commercial/networks-data";
import { SOLUTIONS_INDUSTRY_LIST } from "../src/lib/commercial/solutions-data";
import { COMPARE_PAGES_LIST } from "../src/lib/commercial/compare-data";
import { MAINNET_RAILS } from "../src/lib/rail-controls";
import { railFeeCollection } from "../src/lib/commercial/api-reference";
import { DASHBOARD_SECTIONS } from "../src/components/dashboard/DashboardNav";
import { parseInline, parseRichText, toPlainText } from "../src/components/integrations/rich-text";
import {
  FEE_BADGE_LABEL,
  coinsByNetwork,
  feeCollectionFor,
  feeLegend,
  splitWhenListedCoins,
  type FeeCollection,
} from "../src/components/integrations/coins";
import { integrationGuideSchema } from "../src/components/integrations/guide-schema";
import {
  HUB_DECISIONS,
  HUB_FAQS,
  HUB_META,
  HUB_WAYS,
  compareRows,
  formatTimeRange,
} from "../src/components/integrations/hub-content";
import { IntegrationGuide } from "../src/components/integrations/IntegrationGuide";
import { CoinNetworkGrid } from "../src/components/integrations/CoinNetworkGrid";
import { FLOW_FEE_CAPTION, flowNodesFor } from "../src/components/integrations/PaymentFlowFigure";
import { generateMetadata as hubMetadata } from "../src/app/integrations/page";
import { IntegrationsHubView } from "../src/components/integrations/IntegrationsHubView";
import WooCommerceDocsPage, { dynamic as wooDynamic, generateMetadata as wooMetadata } from "../src/app/docs/woocommerce/page";
import IntegrationPlatformPage, {
  dynamic as platformDynamic,
  dynamicParams as platformDynamicParams,
  generateMetadata as platformMetadata,
  generateStaticParams,
} from "../src/app/integrations/[platform]/page";
import { SETTINGS_TOKENS, hasSettingsTokens, type SettingsTextValues } from "../src/lib/settings-text";
import type { PlatformSettingsRow } from "../src/lib/db";

const ROOT = join(__dirname, "..");

// Nothing here may reach a database: the pages read the super admin settings
// from the runtime settings cache, which withFeeLimit fills.
delete process.env.DATABASE_URL;

/** The values the pages get when the super admin has set a $150 limit (production on 2026-11-30). */
const SETTINGS_150: SettingsTextValues = { feeLimitUsd: 150, feePercent: 0.5 };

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
 * Runs `run` as if the super admin had saved `feeLimitUsd` as the fee balance
 * limit: the runtime settings cache holds it, so getSettingsTextValues() in
 * the pages returns it without a database.
 */
async function withFeeLimit<T>(feeLimitUsd: number, run: () => Promise<T> | T): Promise<T> {
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const saved = globalThis.__payvifyRuntimeConfigCache;
  globalThis.__payvifyRuntimeConfigCache = {
    expiresAt: Date.now() + 60_000,
    data: buildResolvedConfig(PLATFORM_ROW, { fee_balance_limit_usd: feeLimitUsd.toFixed(2) }),
  };
  try {
    return await run();
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
  }
}

/** "$5" or "$5.00" as an amount, not "$50", "$5,000" or "$5.50". */
const LITERAL_FIVE_DOLLARS = /\$5(?:\.00)?(?!\d|,\d|\.\d)/;

// The BANNED list of tests/content-verticals.test.ts, read from its source so
// both files always ban the same words (importing a test file would run it).
const BANNED: RegExp[] = (() => {
  const source = readFileSync(join(ROOT, "tests", "content-verticals.test.ts"), "utf8");
  const match = /const BANNED = (\[[^\n]+\]);/.exec(source);
  if (!match) throw new Error("BANNED list not found in tests/content-verticals.test.ts");
  return new Function(`return ${match[1]};`)() as RegExp[];
})();
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{FE0F}]/u;
const REAL_LOOKING_KEY = /pvf_live_[0-9a-f]{12,}|whsec_[0-9a-f]{12,}|pvf_user_[0-9a-f]{12,}/i;
const PLUGIN_METHODS = new Set(["plugin", "module", "extension", "gateway-module"]);

/** Every string inside a value, with its path, for wording checks. */
function strings(value: unknown, path = "entry"): Array<{ path: string; text: string }> {
  if (typeof value === "string") return [{ path, text: value }];
  if (Array.isArray(value)) return value.flatMap((v, i) => strings(v, `${path}[${i}]`));
  if (value && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => strings(v, `${path}.${k}`));
  }
  return [];
}

function prose(entry: IntegrationPageEntry): Array<{ path: string; text: string }> {
  const { codeSamples: _code, ...rest } = entry;
  return strings(rest, entry.slug);
}

// ---------------------------------------------------------------------------
// Known routes: every internal link must point at one of these.
// ---------------------------------------------------------------------------

function staticAppRoutes(): string[] {
  const appDir = join(ROOT, "src", "app");
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) {
        if (name === "api") continue;
        walk(full);
      } else if (name === "page.tsx") {
        const segments = relative(appDir, dir).split(sep).filter(Boolean);
        if (segments.some((s) => s.startsWith("["))) continue;
        const visible = segments.filter((s) => !(s.startsWith("(") && s.endsWith(")")));
        out.push(`/${visible.join("/")}`);
      }
    }
  };
  walk(appDir);
  return out;
}

// Guides and posts that are live in production (the same list as STATIC_PATHS
// in tests/content-verticals.test.ts). Scheduled content is left out on purpose.
const LIVE_GUIDES = [
  "rest-api-invoice-lifecycle-idempotent-checkout",
  "hmac-sha256-webhook-verification-security-guide",
  "saas-recurring-crypto-billing-renewal-invoices",
  "chargeback-free-digital-goods-refund-policy",
  "crypto-bookkeeping-csv-ledgers-tax-readiness",
  "public-payment-profile-and-open-amount-links",
  "receive-first-crypto-payment-no-code",
  "understanding-stablecoins-usdc-usdt-eurc",
  "what-is-non-custodial-wallet-setup-guide",
  "treasury-wallet-security-anti-phishing-handbook",
  "woocommerce-non-custodial-crypto-checkout-setup",
];
const LIVE_POSTS = [
  "why-payment-processors-freeze-merchant-accounts",
  "true-cost-of-card-processing-hidden-fees-2026",
  "b2b-stablecoin-settlement-vs-swift-wire-transfers",
  "how-non-custodial-crypto-payment-gateways-work",
];

const KNOWN_ROUTES = new Set<string>([
  ...staticAppRoutes(),
  ...ACCEPT_TOKEN_LIST.map((t) => `/accept/${t.slug}`),
  ...NETWORKS_COMMERCIAL_LIST.map((n) => `/networks/${n.slug}`),
  ...SOLUTIONS_INDUSTRY_LIST.map((s) => `/solutions/${s.slug}`),
  ...COMPARE_PAGES_LIST.map((c) => `/compare/${c.slug}`),
  ...INTEGRATION_ENTRIES.map((e) => integrationHref(e)),
  ...LIVE_GUIDES.map((g) => `/guides/${g}`),
  ...LIVE_POSTS.map((p) => `/blog/${p}`),
]);

function assertKnownRoute(href: string, where: string) {
  assert.ok(href.startsWith("/"), `${where}: ${href} is not an internal path`);
  const path = href.split("#")[0].split("?")[0].replace(/\/$/, "") || "/";
  assert.ok(KNOWN_ROUTES.has(path), `${where}: links to an unknown page ${href}`);
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

test("the registry: unique slugs and pages, every entry in a group, WooCommerce at /docs/woocommerce", () => {
  const slugs = new Set<string>();
  const hrefs = new Set<string>();
  for (const e of INTEGRATION_ENTRIES) {
    assert.match(e.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/, `${e.slug}: slug format`);
    assert.ok(!slugs.has(e.slug), `duplicate slug ${e.slug}`);
    slugs.add(e.slug);
    const href = integrationHref(e);
    assert.ok(!hrefs.has(href), `duplicate page ${href}`);
    hrefs.add(href);
    assert.ok(integrationGroupOf(e), `${e.slug}: category ${e.category} is in no hub group`);
    assert.equal(getIntegration(e.slug), e);
  }
  assert.equal(INTEGRATION_ENTRIES.length, 20);
  for (const slug of [
    "shopify", "wix", "squarespace", "webflow", "wordpress", "html-website", "payment-links",
    "nodejs", "nextjs", "php", "laravel", "python", "ruby-on-rails", "go",
    "woocommerce", "easy-digital-downloads", "prestashop", "opencart", "magento", "whmcs",
  ]) {
    assert.ok(getIntegration(slug), `missing entry ${slug}`);
  }
  assert.equal(integrationHref(getIntegration("woocommerce")!), WOOCOMMERCE_DOCS_PATH);
  assert.ok(!routedIntegrationEntries().some((e) => e.slug === "woocommerce"));
  assert.equal(integrationHref({ slug: "go" }), "/integrations/go");
  // The footer and the llms files list these as the plugin pages.
  assert.deepEqual(
    pluginIntegrationEntries().map((e) => e.slug),
    ["woocommerce", "easy-digital-downloads", "prestashop", "opencart", "magento", "whmcs"]
  );
  const groupIds = INTEGRATION_GROUPS.map((g) => g.id);
  assert.deepEqual(groupIds, ["ecommerce", "billing", "builders", "developers"]);
  const categories = INTEGRATION_GROUPS.flatMap((g) => g.categories);
  assert.equal(new Set(categories).size, categories.length, "a category is in two groups");
});

test("plugin entries point at their plugin folder, and published packages exist on disk", () => {
  for (const e of INTEGRATION_ENTRIES) {
    if (PLUGIN_METHODS.has(e.method)) {
      assert.equal(e.pluginSlug, e.slug, `${e.slug}: a ${e.method} entry needs pluginSlug "${e.slug}"`);
    }
    if (!e.pluginSlug) continue;
    assert.ok(
      existsSync(join(ROOT, "plugins", e.pluginSlug, "plugin.json")),
      `${e.slug}: plugins/${e.pluginSlug}/plugin.json is missing`
    );
    const release = pluginReleaseFor(e);
    if (release) {
      assert.match(release.downloadPath, /^\/downloads\/[a-z0-9.-]+\.zip$/);
      assert.ok(existsSync(join(ROOT, "public", ...release.downloadPath.split("/").filter(Boolean))), `${e.slug}: ${release.downloadPath} is not in public/`);
      assert.match(release.sha256, /^[0-9a-f]{64}$/);
      assert.match(release.version, /^\d+\.\d+\.\d+$/);
    }
  }
  for (const release of PLUGIN_RELEASES) {
    assert.ok(
      INTEGRATION_ENTRIES.some((e) => e.pluginSlug === release.slug),
      `plugin ${release.slug} is built but no page offers it`
    );
  }
});

// ---------------------------------------------------------------------------
// Content of every entry (one test per entry, so a failure names its page)
// ---------------------------------------------------------------------------

for (const entry of INTEGRATION_ENTRIES) {
  test(`entry ${entry.slug}: search title and description fit`, () => {
    assert.equal(stripBrandSuffix(entry.metaTitle), entry.metaTitle, `${entry.slug}: metaTitle must not carry the brand`);
    assert.ok(entry.metaTitle.length <= 50, `${entry.slug}: metaTitle is ${entry.metaTitle.length} characters`);
    assert.ok(buildSearchTitle(entry.metaTitle).endsWith("| Payvify"), `${entry.slug}: " | Payvify" does not fit`);
    const d = entry.metaDescription.length;
    assert.ok(d >= 110 && d <= 155, `${entry.slug}: metaDescription is ${d} characters`);
    assert.ok(entry.heroTitle.length > 10 && entry.heroSubtitle.length > 40, `${entry.slug}: hero text missing`);
    assert.ok(entry.summary.length > 80, `${entry.slug}: summary missing`);
    assert.match(entry.updatedAt, /^\d{4}-\d{2}-\d{2}$/);
  });

  test(`entry ${entry.slug}: steps, checks, troubleshooting, FAQ and limitations`, () => {
    const minSteps = entry.category === "developer" ? 5 : 6;
    assert.ok(entry.steps.length >= minSteps, `${entry.slug}: ${entry.steps.length} steps, needs ${minSteps}`);
    entry.steps.forEach((s, i) => {
      assert.ok(s.title.trim().length > 3, `${entry.slug}: step ${i + 1} has no title`);
      assert.ok(s.body.trim().length > 40, `${entry.slug}: step ${i + 1} has no body`);
      assert.ok(s.check.trim().length > 20, `${entry.slug}: step ${i + 1} has no check`);
    });
    assert.equal(new Set(entry.steps.map((s) => s.title)).size, entry.steps.length, `${entry.slug}: duplicate step titles`);
    assert.ok(entry.troubleshooting.length >= 5, `${entry.slug}: ${entry.troubleshooting.length} troubleshooting rows`);
    for (const row of entry.troubleshooting) {
      assert.ok(row.symptom && row.cause && row.fix, `${entry.slug}: incomplete troubleshooting row`);
    }
    assert.ok(entry.faqs.length >= 6, `${entry.slug}: ${entry.faqs.length} FAQs`);
    assert.equal(new Set(entry.faqs.map((f) => f.question)).size, entry.faqs.length, `${entry.slug}: duplicate FAQ`);
    assert.ok((entry.limitations ?? []).length >= 1, `${entry.slug}: limitations must be stated`);
    assert.ok(entry.requirements.length >= 2 && entry.bestFor.length >= 2, `${entry.slug}: requirements or bestFor`);
    assert.ok(entry.timeMinutes > 0, `${entry.slug}: timeMinutes`);
    assert.ok(entry.coinsNote.length > 40, `${entry.slug}: coinsNote`);
  });

  test(`entry ${entry.slug}: wording (no emoji, banned words, real-looking keys or testnet claims)`, () => {
    for (const { path, text } of strings(entry, entry.slug)) {
      assert.ok(!EMOJI.test(text), `${path}: emoji`);
      assert.ok(!REAL_LOOKING_KEY.test(text), `${path}: looks like a real key or secret`);
      assert.ok(!/base_sepolia|simulate_testnet_payment/i.test(text), `${path}: testnet API`);
    }
    for (const { path, text } of prose(entry)) {
      for (const rx of BANNED) assert.ok(!rx.test(text), `${path}: banned wording ${rx}`);
      // payvify.io has no testnet: the word may only appear to say so.
      for (const sentence of text.split(/(?<=[.!?])\s+/)) {
        if (/testnet|test network/i.test(sentence)) {
          assert.ok(/\bno\b/i.test(sentence), `${path}: "${sentence}" talks about a testnet`);
        }
      }
      assert.ok(!/\baudited\b/i.test(text), `${path}: the router contract is not audited`);
      assert.ok(!/<\/?[a-z][a-z0-9]*(\s[^>]*)?>/i.test(text.replace(/`[^`]*`/g, "")), `${path}: raw HTML outside code`);
    }
  });

  test(`entry ${entry.slug}: related links resolve`, () => {
    assert.ok(entry.related.length >= 3, `${entry.slug}: ${entry.related.length} related links`);
    for (const link of entry.related) {
      assert.ok(link.label.trim().length > 1, `${entry.slug}: empty related label`);
      assertKnownRoute(link.href, `${entry.slug} related`);
      assert.notEqual(link.href, integrationHref(entry), `${entry.slug}: links to itself`);
    }
    if (entry.canonicalPath) assertKnownRoute(entry.canonicalPath, `${entry.slug} canonicalPath`);
  });
}

test("developer pages: every sample set creates, verifies and polls exactly as the API works", () => {
  const required: Record<string, string[]> = {
    nodejs: ["timingSafeEqual", "express.raw", "createHmac"],
    nextjs: ["await request.text()", "timingSafeEqual", "server-only"],
    php: ["hash_equals", "curl_init", "php://input"],
    laravel: ["hash_equals", "getContent()", "validateCsrfTokens", "$except", "Http::"],
    python: ["compare_digest", "csrf_exempt", "get_data()", "await request.body()"],
    "ruby-on-rails": ["skip_forgery_protection", "raw_post", "OpenSSL::HMAC.hexdigest", "secure_compare"],
    go: ["hmac.Equal", "io.ReadAll", "crypto/hmac", "net/http"],
  };
  const developers = INTEGRATION_ENTRIES.filter((e) => e.category === "developer");
  assert.deepEqual(developers.map((e) => e.slug).sort(), Object.keys(required).sort());
  for (const e of developers) {
    assert.equal(e.method, "api");
    assert.equal(e.difficulty, "Developer");
    const code = (e.codeSamples ?? []).map((s) => s.code).join("\n");
    assert.ok(code.length > 1500, `${e.slug}: code samples are missing`);
    for (const needle of [
      "/api/v1/invoices",
      "X-Payvify-Key",
      "sha256=",
      "15",
      "timestamp",
      "invoice_id",
      "requested_amount",
      "amount_currency",
      "base_amount",
      "paid",
      "awaiting_payment",
      ...required[e.slug],
    ]) {
      assert.ok(code.includes(needle), `${e.slug}: code does not contain ${needle}`);
    }
    // Keys come from the environment, never from the code.
    assert.ok(/process\.env|getenv|os\.environ|ENV\.fetch|os\.Getenv|config\(/.test(code), `${e.slug}: no environment variable`);
    assert.ok(/PAYVIFY_API_KEY|services\.payvify\.key/.test(code), `${e.slug}: the API key variable`);
    // A redirect or a 2xx other than 201 (an open invoice returned again) must not break the samples.
    assert.ok(/\b200\b|StatusOK|response\.ok|successful\(\)/.test(code), `${e.slug}: only accepts 201`);
  }
});

// ---------------------------------------------------------------------------
// Webhook verification in the code samples
// ---------------------------------------------------------------------------

/** A check that the secret starts with whsec_, in any language the samples use. */
const SECRET_PREFIX_GUARD =
  /\.startsWith\("whsec_"\)|\.startswith\("whsec_"\)|\.start_with\?\("whsec_"\)|strncmp\(\$\w+, 'whsec_', 6\)|str_starts_with\(\$\w+, 'whsec_'\)|strings\.HasPrefix\(\w+, "whsec_"\)/;
/** Where a sample computes the HMAC. */
const HMAC_CALL = /createHmac\(|hash_hmac\(|hmac\.new\(|OpenSSL::HMAC|hmac\.New\(/;

test("every code sample that verifies a webhook refuses to verify without a whsec_ secret", () => {
  const verifying = new Set<string>();
  for (const e of INTEGRATION_ENTRIES) {
    for (const s of e.codeSamples ?? []) {
      const hmac = HMAC_CALL.exec(s.code);
      if (!hmac) continue;
      verifying.add(e.slug);
      const guard = SECRET_PREFIX_GUARD.exec(s.code);
      assert.ok(guard, `${e.slug} (${s.label}): never checks that the secret starts with whsec_`);
      assert.ok(guard.index < hmac.index, `${e.slug} (${s.label}): the secret is checked only after the HMAC is computed`);
      // JavaScript: timingSafeEqual must get the very buffers whose lengths were compared.
      assert.doesNotMatch(s.code, /timingSafeEqual\(Buffer\.from\(/, `${e.slug} (${s.label}): compares string lengths, then buffers`);
    }
  }
  assert.deepEqual([...verifying].sort(), ["go", "laravel", "nextjs", "nodejs", "php", "python", "ruby-on-rails"]);
  const next = (getIntegration("nextjs")!.codeSamples ?? []).map((s) => s.code).join("\n");
  assert.match(next, /const x = Buffer\.from\(a\);\s+const y = Buffer\.from\(b\);\s+return x\.length === y\.length && crypto\.timingSafeEqual\(x, y\);/);
  const python = (getIntegration("python")!.codeSamples ?? []).map((s) => s.code).join("\n");
  assert.match(python, /compare_digest\(expected\.encode\(\), \(header or ""\)\.encode\(\)\)/);
});

/** Evaluates a JavaScript sample as a fresh ES module, with PAYVIFY_WEBHOOK_SECRET set to `secret`. */
async function importSampleWithSecret(code: string, secret: string | undefined): Promise<Record<string, unknown>> {
  const before = process.env.PAYVIFY_WEBHOOK_SECRET;
  if (secret === undefined) delete process.env.PAYVIFY_WEBHOOK_SECRET;
  else process.env.PAYVIFY_WEBHOOK_SECRET = secret;
  try {
    const source = `// ${crypto.randomUUID()}\n${code}`;
    return await import(`data:text/javascript;base64,${Buffer.from(source).toString("base64")}`);
  } finally {
    if (before === undefined) delete process.env.PAYVIFY_WEBHOOK_SECRET;
    else process.env.PAYVIFY_WEBHOOK_SECRET = before;
  }
}

test("the Node.js guide's helper verifies only with the real secret and never throws on an odd header", async () => {
  const helper = (getIntegration("nodejs")!.codeSamples ?? []).find((s) => s.label.startsWith("payvify.mjs"));
  assert.ok(helper, "the payvify.mjs sample is missing");
  type Verify = (rawBody: Buffer, header: unknown) => boolean;
  const body = Buffer.from(JSON.stringify({ status: "paid", timestamp: new Date().toISOString() }));
  const sign = (key: string) => "sha256=" + crypto.createHmac("sha256", key).update(body).digest("hex");
  const sameLengthNonAscii = "sha256=é" + "a".repeat(63);
  const consoleError = console.error;
  console.error = () => undefined; // the helper logs the missing secret
  try {
    for (const missing of [undefined, "", "not-a-webhook-secret"]) {
      const verify = (await importSampleWithSecret(helper.code, missing)).isValidSignature as Verify;
      assert.equal(verify(body, sign("")), false, `secret ${JSON.stringify(missing)}: accepts an empty-key signature`);
      if (missing) assert.equal(verify(body, sign(missing)), false, `secret ${JSON.stringify(missing)} is used`);
    }
    const secret = `whsec_${crypto.randomBytes(24).toString("hex")}`;
    const verify = (await importSampleWithSecret(helper.code, secret)).isValidSignature as Verify;
    assert.equal(verify(body, sign(secret)), true);
    assert.equal(verify(body, sign("")), false);
    assert.equal(verify(body, sameLengthNonAscii), false);
    assert.equal(verify(body, "sha256=abc"), false);
    assert.equal(verify(body, undefined), false);
  } finally {
    console.error = consoleError;
  }
});

test("the Next.js guide schedules its fallback in a way Vercel Hobby deploys", () => {
  const next = getIntegration("nextjs")!;
  const code = (next.codeSamples ?? []).map((s) => s.code).join("\n");
  // A Vercel schedule (Hobby: at most every 15 minutes) calling the GET route.
  assert.match(
    code,
    /"schedules": \{ "payvify-poll": \{ "schedule": "\*\/15 \* \* \* \*", "path": "\/api\/payvify\/poll", "requestMethod": "GET" \} \}/
  );
  assert.match(code, /export async function GET\(request: Request\)/);
  // Legacy crons more frequent than daily fail to deploy on Hobby.
  assert.doesNotMatch(code, /"crons"\s*:\s*\[/);
  const prose = strings(next).map((s) => s.text).join(" ");
  assert.match(prose, /at most every 15 minutes/);
  assert.doesNotMatch(prose, /runs cron jobs only once a day|add the `crons` entry/);
});

// ---------------------------------------------------------------------------
// What the guides say about the dashboard, fees and notifications
// ---------------------------------------------------------------------------

test("guides only send readers to dashboard places that exist", () => {
  const sections = DASHBOARD_SECTIONS.map((s) => s.label).filter((label) => label !== "Home");
  const all = [
    ...INTEGRATION_ENTRIES.flatMap((e) => strings(e, e.slug)),
    ...strings({ HUB_WAYS, HUB_DECISIONS, HUB_FAQS }, "hub"),
  ];
  let paths = 0;
  for (const { path, text } of all) {
    for (const m of text.matchAll(/Dashboard > /g)) {
      paths++;
      const rest = text.slice(m.index! + m[0].length);
      assert.ok(
        sections.some((label) => new RegExp(`^${label}\\b`).test(rest)),
        `${path}: "Dashboard > ${rest.slice(0, 24)}..." is not a dashboard section (${sections.join(", ")})`
      );
    }
    // Payment methods is a panel on the home page; payment links are not kept in a list.
    assert.doesNotMatch(text, /Payment methods page|link appears in the list|next to the link|Click Add address|click Add address/, `${path}: a place or state the dashboard does not have`);
  }
  assert.ok(paths > 20, `${paths} dashboard paths checked`);

  for (const e of INTEGRATION_ENTRIES) {
    const steps = e.steps.map((s) => `${s.body} ${s.check}`).join(" ");
    if (/Payment methods/.test(steps)) {
      assert.match(steps, /dashboard home page/, `${e.slug}: says Payment methods without saying it is on the dashboard home page`);
    }
    // Send test webhook posts to the store's saved Webhook URL, which the API guides never set otherwise.
    if (e.category === "developer") {
      const step = e.steps.find((s) => /Send test webhook/.test(s.check));
      assert.ok(step, `${e.slug}: no step checks the webhook with Send test webhook`);
      assert.match(step.body, /Webhook URL and click Save URL/, `${e.slug}: Send test webhook needs a saved Webhook URL`);
    }
  }
});

test("no guide promises emails Payvify does not send", () => {
  for (const e of INTEGRATION_ENTRIES) {
    for (const { path, text } of strings(e, e.slug)) {
      assert.doesNotMatch(text, /notices go there|payment and security notices|email address you read|Payvify (emails you|will email|sends you an email)/i, `${path}: promises an email`);
    }
  }
  const whmcs = strings(getIntegration("whmcs")!).map((s) => s.text).join(" ");
  assert.match(whmcs, /does not email you about payments/);
  assert.match(whmcs, /connect Telegram in Dashboard > Security/);
});

/** Sentences, list items and labels of a server-rendered page. */
function sentencesOf(html: string): string[] {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, "\n")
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

test("no page says EURC on Base is always split: only when the router lists EURC", async () => {
  const sentences: Array<{ where: string; sentence: string }> = [];
  const add = (where: string, text: string) => {
    for (const sentence of text.split(/\n+|(?<=[.!?])\s+/)) sentences.push({ where, sentence });
  };
  for (const e of INTEGRATION_ENTRIES) {
    for (const { path, text } of strings(e, e.slug)) add(path, text);
    const html = renderToStaticMarkup(
      createElement(IntegrationGuide, { entry: e, release: pluginReleaseFor(e), path: integrationHref(e), settingsText: SETTINGS_150 })
    );
    for (const sentence of sentencesOf(html)) sentences.push({ where: `${e.slug} page`, sentence });
    assert.ok(html.includes(FEE_BADGE_LABEL["split-when-listed"]), `${e.slug}: EURC on Base has no conditional fee badge`);
  }
  // The hub page reads the settings on each request; its view is rendered here with the values given.
  const hubHtml = renderToStaticMarkup(createElement(IntegrationsHubView, { settingsText: SETTINGS_150, pausedRails: [] }));
  for (const sentence of sentencesOf(hubHtml)) sentences.push({ where: "hub page", sentence });
  for (const f of HUB_FAQS) add("hub FAQ", f.answer);
  add("flow caption", FLOW_FEE_CAPTION);
  add("coin legend", feeLegend());

  let claims = 0;
  for (const { where, sentence } of sentences) {
    const claimsSplit = /EURC/.test(sentence) && /\bBase\b|\bEVM\b/.test(sentence) && /split|inside the payment|in the payment|PayvifyRouter/i.test(sentence);
    if (!claimsSplit) continue;
    claims++;
    assert.match(sentence, /only when|unless|otherwise|until/, `${where}: "${sentence}" says EURC on Base is split with no condition`);
  }
  assert.ok(claims >= 10, `${claims} statements about EURC fees found`);
});

test("Shopify is described honestly", () => {
  const shopify = getIntegration("shopify")!;
  assert.equal(shopify.method, "payment-link");
  const all = strings(shopify).map((s) => s.text).join(" ");
  assert.match(all, /not updated automatically|never update Shopify orders/);
  assert.match(all, /Manual payment methods/);
  assert.match(all, /Create custom payment method/);
  assert.ok(!updatesOrdersAutomatically(shopify.method));
});

test("builder pages name the exact place to paste the button", () => {
  const places: Record<string, RegExp> = {
    wix: /Embed Code > Embed HTML/,
    squarespace: /Code Block|choose Code/,
    webflow: /Code Embed/,
    wordpress: /Custom HTML/,
    "html-website": /paste the code where the button should appear/,
  };
  for (const [slug, rx] of Object.entries(places)) {
    const text = getIntegration(slug)!.steps.map((s) => s.body).join(" ");
    assert.match(text, rx, `${slug}: the editor path`);
    assert.match(text, /Copy button code/, `${slug}: the dashboard label`);
  }
  // The dashboard labels of the payment link builder, word for word.
  const links = strings(getIntegration("payment-links")).map((s) => s.text).join(" ");
  for (const label of ["Payment links", "Create payment link", "Let the customer change the amount", "What is it for?", "All coins on my store", "One coin", "Copy link", "Download QR code"]) {
    assert.ok(links.includes(label), `payment-links: missing the label "${label}"`);
  }
});

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

test("rich text: paragraphs, bullets and code, never HTML", () => {
  const blocks = parseRichText("First line\nsame paragraph with `code`.\n\n- one\n- two `x`\nAfter the list");
  assert.equal(blocks.length, 3);
  assert.deepEqual(blocks[0], {
    kind: "paragraph",
    parts: [
      { kind: "text", text: "First line same paragraph with " },
      { kind: "code", text: "code" },
      { kind: "text", text: "." },
    ],
  });
  assert.equal(blocks[1].kind, "list");
  assert.equal(blocks[1].kind === "list" && blocks[1].items.length, 2);
  assert.deepEqual(blocks[2], { kind: "paragraph", parts: [{ kind: "text", text: "After the list" }] });
  assert.deepEqual(parseInline("an `unclosed tick"), [{ kind: "text", text: "an `unclosed tick" }]);
  assert.equal(toPlainText("Use `pvf_live_` keys.\n\n- a\n- b"), "Use pvf_live_ keys. a; b");
  assert.deepEqual(parseRichText(""), []);
});

test("sizes, durations and time ranges read naturally", () => {
  assert.equal(formatFileSize(512), "512 bytes");
  assert.equal(formatFileSize(2048), "2.0 KB");
  assert.equal(formatFileSize(48_200), "47 KB");
  assert.equal(formatFileSize(3 * 1024 * 1024), "3.0 MB");
  assert.equal(formatDuration(10), "about 10 minutes");
  assert.equal(formatDuration(120), "about 2 hours");
  assert.equal(formatDuration(90), "about 1.5 hours");
  assert.equal(isoDuration(15), "PT15M");
  assert.equal(isoDuration(120), "PT2H");
  assert.equal(isoDuration(90), "PT1H30M");
  assert.equal(formatTimeRange([15, 30, 20]), "15 to 30 minutes");
  assert.equal(formatTimeRange([120, 120]), "About 2 hours");
  assert.equal(formatTimeRange([30, 120]), "30 minutes to about 2 hours");
  assert.equal(formatTimeRange([]), "Varies");
});

test("coins: the 22 mainnet pairs on 9 networks, with token standard and fee collection", () => {
  const groups = coinsByNetwork();
  assert.equal(groups.length, 9);
  const keys = groups.flatMap((g) => g.coins.map((c) => c.key));
  assert.equal(keys.length, MAINNET_RAILS.length);
  assert.equal(keys.length, 22);
  assert.ok(!keys.some((k) => k.startsWith("base_sepolia")));
  for (const g of groups) assert.ok(g.href, `${g.network}: no network page`);
  const find = (key: string) => groups.flatMap((g) => g.coins).find((c) => c.key === key)!;
  assert.equal(find("tron:USDT").standard, "TRC-20");
  assert.equal(find("bsc:USDC").standard, "BEP-20");
  assert.equal(find("solana:USDC").standard, "SPL token");
  assert.equal(find("base:ETH").standard, "Native ETH");
  // Bitcoin, Litecoin, Dogecoin, TRON and native coins go on the fee balance.
  for (const key of ["bitcoin:BTC", "litecoin:LTC", "dogecoin:DOGE", "tron:USDT", "tron:TRX", "base:ETH", "polygon:POL", "bsc:BNB"]) {
    assert.equal(find(key).fee, "balance", key);
  }
  for (const key of ["base:USDC", "polygon:USDT", "solana:SOL", "solana:EURC"]) {
    assert.equal(find(key).fee, "split", key);
  }
  // EURC on Base goes through the router only when the contract lists the token
  // (invoices.ts asks isTokenWhitelistedOnRouter); otherwise it is a direct
  // transfer with the fee on the balance.
  assert.equal(find("base:EURC").fee, "split-when-listed");
  assert.deepEqual(splitWhenListedCoins(groups), ["EURC on Base"]);
  assert.equal(feeCollectionFor("arbitrum", "ETH"), "balance");
});

test("coins: the integration pages and /docs classify every pair's fee the same way", () => {
  const fromDocs: Record<string, FeeCollection> = {
    "Split in one transaction": "split",
    "Split by PayvifyRouter": "split",
    "Split by PayvifyRouter where listed, otherwise fee balance": "split-when-listed",
    "Fee balance": "balance",
  };
  for (const rail of MAINNET_RAILS) {
    const docs = railFeeCollection(rail.network, rail.currency);
    assert.ok(docs in fromDocs, `${rail.key}: unknown /docs wording "${docs}"`);
    assert.equal(feeCollectionFor(rail.network, rail.currency), fromDocs[docs], rail.key);
  }
  const legend = feeLegend();
  for (const label of Object.values(FEE_BADGE_LABEL)) assert.ok(legend.includes(`${label}:`), `the legend does not explain "${label}"`);
  assert.match(legend, /EURC on Base is split inside the payment only when the Payvify router contract lists that token; otherwise/);
});

test("the payment flow figure tells payment links apart from webhooks", () => {
  for (const method of ["plugin", "module", "extension", "gateway-module", "api"] as const) {
    const nodes = flowNodesFor(method, "ecommerce");
    assert.equal(nodes.length, 5);
    assert.equal(nodes[1].title, "Payvify payment page");
    assert.equal(nodes[2].title, "Your wallet");
    assert.equal(nodes[3].title, "Signed webhook");
  }
  const link = flowNodesFor("payment-link", "no-code");
  assert.ok(!link.some((n) => /webhook/i.test(n.title)));
  assert.equal(flowNodesFor("gateway-module", "billing")[4].title, "Invoice marked paid");
});

// ---------------------------------------------------------------------------
// Structured data, sitemap and llms.txt
// ---------------------------------------------------------------------------

const FAKE_RELEASE: PluginRelease = {
  slug: "woocommerce",
  platform: "WooCommerce",
  name: "Payvify for WooCommerce",
  version: "2.0.0",
  fileName: "payvify-woocommerce.zip",
  downloadPath: "/downloads/payvify-woocommerce.zip",
  sizeBytes: 48_200,
  sha256: "a".repeat(64),
  releasedAt: "2026-11-30",
  requires: ["WordPress 6.0+", "WooCommerce 7.0+", "PHP 7.4+"],
  testedUpTo: ["WooCommerce 9.x"],
  changelog: ["Checkout Blocks support"],
  files: ["payvify-woocommerce/payvify-woocommerce.php"],
};

function graphOf(options: ReturnType<typeof integrationGuideSchema>) {
  return buildSchemaGraph(options)["@graph"];
}

test("guide structured data: TechArticle, HowTo, breadcrumbs, FAQ and a free SoftwareApplication", () => {
  const node = getIntegration("nodejs")!;
  const graph = graphOf(integrationGuideSchema(node, undefined, "/integrations/nodejs"));
  const types = graph.map((n) => n["@type"]);
  for (const t of ["TechArticle", "HowTo", "BreadcrumbList", "FAQPage"]) assert.ok(types.includes(t), `missing ${t}`);
  assert.ok(!types.includes("SoftwareApplication"), "no package, no SoftwareApplication");
  const article = graph.find((n) => n["@type"] === "TechArticle")!;
  assert.equal(article.dateModified, node.updatedAt);
  assert.equal(article.proficiencyLevel, "Expert");
  const crumbs = graph.find((n) => n["@type"] === "BreadcrumbList")!.itemListElement as Array<{ item: string }>;
  assert.deepEqual(crumbs.map((c) => c.item.replace(/^https?:\/\/[^/]+/, "")), ["", "/integrations", "/integrations/nodejs"]);
  const howTo = graph.find((n) => n["@type"] === "HowTo")!;
  assert.equal((howTo.step as unknown[]).length, node.steps.length);
  assert.equal(howTo.totalTime, "PT2H");
  const faq = graph.find((n) => n["@type"] === "FAQPage")!.mainEntity as Array<{ acceptedAnswer: { text: string } }>;
  assert.ok(faq.every((q) => !q.acceptedAnswer.text.includes("`")), "FAQ text keeps backticks");

  const woo = { ...getIntegration("woocommerce")!, pluginSlug: "woocommerce" };
  const withRelease = graphOf(integrationGuideSchema(woo, FAKE_RELEASE, WOOCOMMERCE_DOCS_PATH));
  const app = withRelease.find((n) => n["@type"] === "SoftwareApplication")!;
  assert.ok(app, "SoftwareApplication missing");
  assert.equal(app.applicationCategory, "BusinessApplication");
  assert.equal(app.softwareVersion, "2.0.0");
  assert.equal(app.fileSize, "47 KB");
  assert.match(String(app.downloadUrl), /^https:\/\/[^/]+\/downloads\/payvify-woocommerce\.zip$/);
  assert.deepEqual(app.offers, { "@type": "Offer", price: "0", priceCurrency: "USD", url: String(app.url) });
  assert.match(String(app["@id"]), /\/docs\/woocommerce#software$/);
  assert.equal(app.isAccessibleForFree, true);
});

test("sitemap entries: the hub and every page once, dated by the entry", () => {
  const entries = integrationSitemapEntries();
  const paths = entries.map((e) => e.path);
  assert.equal(new Set(paths).size, paths.length);
  assert.equal(paths[0], INTEGRATIONS_HUB_PATH);
  for (const e of INTEGRATION_ENTRIES) {
    const row = entries.find((x) => x.path === integrationHref(e));
    assert.ok(row, `${e.slug} missing from the sitemap`);
    assert.equal(row!.lastModified, e.updatedAt);
  }
  assert.ok(paths.includes(WOOCOMMERCE_DOCS_PATH));
  assert.ok(!paths.includes("/integrations/woocommerce"));
});

test("llms sections list every page and every published plugin with version and download", () => {
  const base = "https://payvify.io";
  const short = buildIntegrationsLlmsSection(base, { releases: [] });
  const full = buildIntegrationsLlmsSection(base, { detailed: true, releases: [] });
  for (const e of INTEGRATION_ENTRIES) {
    assert.ok(short.includes(`${base}${integrationHref(e)}`), `llms.txt misses ${e.slug}`);
    assert.ok(full.includes(`${base}${integrationHref(e)}`), `llms-full.txt misses ${e.slug}`);
  }
  assert.ok(short.includes(`${base}/integrations)`));
  assert.ok(short.includes("/api/docs/woocommerce-plugin"));
  assert.ok(!/\b1\.1\.0\b/.test(short + full), "the old plugin version claim is back");
  const withRelease = buildIntegrationsLlmsSection(base, {
    releases: [FAKE_RELEASE],
    entries: INTEGRATION_ENTRIES.map((e) => (e.slug === "woocommerce" ? { ...e, pluginSlug: "woocommerce" } : e)),
  });
  assert.ok(withRelease.includes("Payvify for WooCommerce 2.0.0"));
  assert.ok(withRelease.includes(`${base}/downloads/payvify-woocommerce.zip`));
  assert.ok(withRelease.includes("a".repeat(64)));
  for (const text of [short, full, withRelease]) assert.ok(!EMOJI.test(text));
});

// ---------------------------------------------------------------------------
// Hub content and rendered pages
// ---------------------------------------------------------------------------

test("hub content: fits search results, links resolve, wording rules hold", () => {
  assert.ok(HUB_META.title.length <= 50 && buildSearchTitle(HUB_META.title).endsWith("| Payvify"));
  assert.ok(HUB_META.description.length >= 110 && HUB_META.description.length <= 155, `hub description ${HUB_META.description.length}`);
  assert.equal(HUB_WAYS.length, 3);
  for (const way of HUB_WAYS) assert.ok(INTEGRATION_GROUPS.some((g) => g.id === way.group));
  assert.ok(HUB_FAQS.length >= 6);
  assert.ok(HUB_DECISIONS.length >= 5);
  for (const d of HUB_DECISIONS) for (const link of d.links) assertKnownRoute(link.href, `hub decision "${d.situation}"`);
  for (const { path, text } of strings({ HUB_META, HUB_WAYS, HUB_DECISIONS, HUB_FAQS }, "hub")) {
    assert.ok(!EMOJI.test(text), `${path}: emoji`);
    for (const rx of BANNED) assert.ok(!rx.test(text), `${path}: banned wording ${rx}`);
  }
  // The coins answer comes from the platform's rails.
  assert.ok(HUB_FAQS.some((f) => f.answer.startsWith(`${MAINNET_RAILS.length} combinations`)));
  const rows = compareRows(INTEGRATION_ENTRIES);
  assert.deepEqual(rows.map((r) => r.way), ["Store plugin", "Payment link or button", "API"]);
  assert.deepEqual(rows.map((r) => r.automatic), [true, false, true]);
});

function headingLevels(html: string): number[] {
  return [...html.matchAll(/<h([1-6])[\s>]/g)].map((m) => Number(m[1]));
}

function assertHeadingOrder(html: string, label: string) {
  const levels = headingLevels(html);
  assert.equal(levels.filter((l) => l === 1).length, 1, `${label}: exactly one h1`);
  assert.equal(levels[0], 1, `${label}: the h1 comes first`);
  for (let i = 1; i < levels.length; i++) {
    assert.ok(levels[i] <= levels[i - 1] + 1, `${label}: heading jumps from h${levels[i - 1]} to h${levels[i]}`);
  }
}

function jsonLdTypes(html: string): string[] {
  const match = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, "no JSON-LD");
  const graph = JSON.parse(match![1])["@graph"] as Array<{ "@type": string }>;
  return graph.map((n) => n["@type"]);
}

test("every integration page renders: one h1, ordered headings, structured data, no emoji", () => {
  for (const entry of INTEGRATION_ENTRIES) {
    const release = pluginReleaseFor(entry);
    const html = renderToStaticMarkup(
      createElement(IntegrationGuide, { entry, release, path: integrationHref(entry), settingsText: SETTINGS_150 })
    );
    assertHeadingOrder(html, entry.slug);
    const types = jsonLdTypes(html);
    assert.ok(types.includes("TechArticle") && types.includes("BreadcrumbList"), `${entry.slug}: JSON-LD types`);
    assert.equal(types.includes("SoftwareApplication"), Boolean(release), `${entry.slug}: SoftwareApplication`);
    assert.ok(!EMOJI.test(html), `${entry.slug}: emoji in the page`);
    assert.ok(html.includes('href="/register"'), `${entry.slug}: no call to action`);
    assert.ok(html.includes("How the payment flows"));
    for (const coin of ["USDC", "TRC-20", "SPL token", "Native BTC"]) assert.ok(html.includes(coin), `${entry.slug}: coin grid`);
    if (isPackageMethod(entry.method) && !release) assert.ok(html.includes("not published yet"), `${entry.slug}: missing release state`);
    if (!isPackageMethod(entry.method)) assert.ok(!html.includes('id="download"'), `${entry.slug}: download box on a page without a package`);
  }
  // With a published package the download card shows everything a merchant checks.
  const woo = { ...getIntegration("woocommerce")!, pluginSlug: "woocommerce" };
  const html = renderToStaticMarkup(
    createElement(IntegrationGuide, { entry: woo, release: FAKE_RELEASE, path: WOOCOMMERCE_DOCS_PATH, settingsText: SETTINGS_150 })
  );
  for (const needle of ["2.0.0", "47 KB", "a".repeat(64), "Copy SHA-256", 'download="payvify-woocommerce.zip"', "WooCommerce 9.x", "Checkout Blocks support", "payvify-woocommerce/payvify-woocommerce.php"]) {
    assert.ok(html.includes(needle), `download card misses ${needle}`);
  }
});

test("the hub page renders the comparison, the groups and every card", async () => {
  const html = renderToStaticMarkup(createElement(IntegrationsHubView, { settingsText: SETTINGS_150, pausedRails: [] }));
  assertHeadingOrder(html, "hub");
  const types = jsonLdTypes(html);
  for (const t of ["CollectionPage", "ItemList", "BreadcrumbList", "FAQPage"]) assert.ok(types.includes(t), `hub: ${t}`);
  for (const e of INTEGRATION_ENTRIES) assert.ok(html.includes(`href="${integrationHref(e)}"`), `hub misses ${e.slug}`);
  for (const g of INTEGRATION_GROUPS) assert.ok(html.includes(`id="${g.id}"`), `hub misses group ${g.id}`);
  assert.ok(html.includes("Which one should I use?"));
  assert.ok(html.includes("Orders update automatically"));
  const meta = hubMetadata();
  assert.deepEqual(meta.alternates, { canonical: "/integrations" });
});

test("the /docs/woocommerce page keeps its address and offers the zip and the single PHP file", async () => {
  const html = renderToStaticMarkup(await withFeeLimit(150, () => WooCommerceDocsPage()));
  assertHeadingOrder(html, "docs/woocommerce");
  assert.ok(html.includes('href="/api/docs/woocommerce-plugin"'), "single PHP file link");
  assert.ok(html.includes('download="payvify-woocommerce.php"'));
  const release = pluginReleaseFor(getIntegration("woocommerce")!);
  if (release) assert.ok(html.includes(`href="${release.downloadPath}"`), "zip link");
  const meta = wooMetadata();
  assert.deepEqual(meta.alternates, { canonical: "/docs/woocommerce" });
  // The search title and description describe the zip plugin, not the old single PHP file.
  const title = (meta.title as { absolute: string }).absolute;
  assert.match(title, /^WooCommerce Crypto Payment Plugin( \d+\.\d+)? \| Payvify$/);
  assert.ok(title.length <= 60, `title is ${title.length} characters`);
  const description = String(meta.description ?? "");
  assert.ok(description.length <= 155, `description is ${description.length} characters`);
  assert.match(description, /zip/);
  assert.doesNotMatch(title + description, /Download PHP|single-file|payvify-woocommerce\.php/);
});

test("/integrations/[platform]: static params, canonical metadata, WooCommerce left to /docs", async () => {
  const params = generateStaticParams();
  assert.deepEqual(
    params.map((p) => p.platform).sort(),
    routedIntegrationEntries().map((e) => e.slug).sort()
  );
  assert.ok(!params.some((p) => p.platform === "woocommerce"));
  const meta = await withFeeLimit(150, () => platformMetadata({ params: Promise.resolve({ platform: "shopify" }) }));
  assert.deepEqual(meta.alternates, { canonical: "/integrations/shopify" });
  assert.equal((meta.title as { absolute: string }).absolute, "Accept Crypto Payments on Shopify | Payvify");
  const missing = await withFeeLimit(150, () => platformMetadata({ params: Promise.resolve({ platform: "woocommerce" }) }));
  assert.deepEqual(missing.robots, { index: false, follow: true });
});

// ---------------------------------------------------------------------------
// The fee balance limit follows the super admin setting ({{fee_limit}})
// ---------------------------------------------------------------------------

/** The FAQ answers of a page's FAQPage structured data. */
function faqAnswersOf(html: string): string[] {
  const match = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match, "no JSON-LD");
  const graph = JSON.parse(match![1])["@graph"] as Array<{ "@type": string; mainEntity?: Array<{ acceptedAnswer: { text: string } }> }>;
  const faq = graph.find((n) => n["@type"] === "FAQPage");
  return (faq?.mainEntity ?? []).map((q) => q.acceptedAnswer.text);
}

test("no integration entry states the fee balance limit as an amount: it is the {{fee_limit}} token", () => {
  let tokens = 0;
  for (const entry of INTEGRATION_ENTRIES) {
    for (const { path, text } of prose(entry)) {
      assert.doesNotMatch(text, LITERAL_FIVE_DOLLARS, `${path}: "${text.slice(0, 80)}" states $5; write {{fee_limit}}`);
      assert.doesNotMatch(text, /\b5 dollars\b|\bfive dollars\b/i, `${path}: states the limit in words`);
      tokens += text.split(SETTINGS_TOKENS.feeLimit).length - 1;
      // Only the tokens settings-text.ts knows: anything else would reach the page raw.
      for (const m of text.matchAll(/\{\{([^}]*)\}\}/g)) {
        assert.ok(hasSettingsTokens(m[0]), `${path}: unknown token ${m[0]}`);
      }
    }
  }
  // The coinsNote, FAQ and troubleshooting rows that quote the limit (see the platform files).
  assert.ok(tokens >= 14, `${tokens} {{fee_limit}} tokens in the entries`);
  const legend = feeLegend();
  assert.ok(legend.includes("when it reaches {{fee_limit}}, those coins pause"), "the coin legend quotes the limit as the token");
  assert.doesNotMatch(legend, LITERAL_FIVE_DOLLARS);
});

test("the dashboard, the footer and the metadata show some entry fields as written: those hold no tokens", () => {
  // The hub and the llms routes replace the tokens in the other fields (heroSubtitle,
  // metaDescription, summary, limitations...) with the current values; see tests/dynamic-G1.test.ts.
  for (const e of INTEGRATION_ENTRIES) {
    const shownAsWritten = { name: e.name, metaTitle: e.metaTitle, difficulty: e.difficulty };
    for (const { path, text } of strings(shownAsWritten, e.slug)) {
      assert.ok(!text.includes("{{"), `${path}: a token here would reach the dashboard, the footer or the metadata unreplaced`);
    }
    for (const { path, text } of strings(e, e.slug)) {
      for (const m of text.matchAll(/\{\{([^}]*)\}\}/g)) assert.ok(hasSettingsTokens(m[0]), `${path}: unknown token ${m[0]}`);
    }
  }
  // The hub metadata is built without the settings.
  for (const { path, text } of strings({ HUB_META }, "hub")) {
    assert.ok(!text.includes("{{"), `${path}: the hub metadata does not replace tokens`);
  }
  for (const { path, text } of strings({ HUB_WAYS, HUB_DECISIONS, HUB_FAQS }, "hub")) {
    for (const m of text.matchAll(/\{\{([^}]*)\}\}/g)) assert.ok(hasSettingsTokens(m[0]), `${path}: unknown token ${m[0]}`);
  }
  const llms = buildIntegrationsLlmsSection("https://payvify.io", { detailed: true, releases: [] });
  for (const m of llms.matchAll(/\{\{([^}]*)\}\}/g)) assert.ok(hasSettingsTokens(m[0]), `llms section: unknown token ${m[0]}`);
});

test("every integration page shows the limit set in the super admin, in the text and in the structured data", () => {
  const quoting = new Set<string>();
  for (const entry of INTEGRATION_ENTRIES) {
    const html = renderToStaticMarkup(
      createElement(IntegrationGuide, { entry, release: pluginReleaseFor(entry), path: integrationHref(entry), settingsText: SETTINGS_150 })
    );
    assert.ok(!html.includes("{{"), `${entry.slug}: a raw token reached the page`);
    assert.doesNotMatch(sentencesOf(html).join(" "), LITERAL_FIVE_DOLLARS, `${entry.slug}: the page still says $5`);
    // The coin legend is on every guide.
    assert.ok(html.includes("when it reaches $150, those coins pause"), `${entry.slug}: the coin legend misses the limit`);
    // Each sentence of the entry that quotes the limit is on the page with $150 in its place.
    const pageText = sentencesOf(html).join(" ");
    for (const { path, text } of prose(entry)) {
      for (let at = text.indexOf(SETTINGS_TOKENS.feeLimit); at >= 0; at = text.indexOf(SETTINGS_TOKENS.feeLimit, at + 1)) {
        quoting.add(entry.slug);
        const end = at + SETTINGS_TOKENS.feeLimit.length;
        const shown = `${text.slice(Math.max(0, at - 14), at)}$150${text.slice(end, end + 8)}`;
        assert.ok(pageText.includes(shown), `${path}: "${shown}" is not on the page`);
      }
    }
  }
  assert.deepEqual(
    [...quoting].sort(),
    ["easy-digital-downloads", "magento", "nodejs", "opencart", "payment-links", "prestashop", "squarespace", "webflow", "whmcs", "wix", "woocommerce"]
  );

  // The FAQ structured data gets the same value as the page.
  const magento = getIntegration("magento")!;
  const html = renderToStaticMarkup(
    createElement(IntegrationGuide, { entry: magento, release: pluginReleaseFor(magento), path: integrationHref(magento), settingsText: SETTINGS_150 })
  );
  const cost = faqAnswersOf(html).find((a) => a.startsWith("The module is free."));
  assert.ok(cost, "the cost FAQ is missing from the structured data");
  assert.match(cost, /those payments pause at \$150 owed until you pay it\./);

  // Another value, another text: nothing is fixed at $150 either.
  const small = renderToStaticMarkup(
    createElement(IntegrationGuide, {
      entry: magento,
      release: pluginReleaseFor(magento),
      path: integrationHref(magento),
      settingsText: { feeLimitUsd: 12.5, feePercent: 0.5 },
    })
  );
  assert.ok(small.includes("those payments pause at $12.50 owed") && !small.includes("$150"));
});

test("the coin grid quotes the limit it is given", () => {
  const html = renderToStaticMarkup(createElement(CoinNetworkGrid, { settingsText: { feeLimitUsd: 1250, feePercent: 0.5 } }));
  assert.ok(html.includes("when it reaches $1,250, those coins pause until you pay it in USDC or USDT from the dashboard."));
  assert.ok(html.includes("the coin pauses with the others at $1,250."));
  assert.ok(!html.includes("{{"));
});

test("the guide pages read the limit from the super admin settings on each request", async () => {
  for (const limit of [150, 275]) {
    const page = renderToStaticMarkup(
      await withFeeLimit(limit, () => IntegrationPlatformPage({ params: Promise.resolve({ platform: "magento" }) }))
    );
    assert.ok(page.includes(`those payments pause at $${limit} owed until you pay it`), `/integrations/magento at $${limit}`);
    assert.ok(!page.includes("{{"));
    const woo = renderToStaticMarkup(await withFeeLimit(limit, () => WooCommerceDocsPage()));
    assert.ok(woo.includes(`those coins pause at $${limit} owed until you pay it`), `/docs/woocommerce at $${limit}`);
    assert.ok(woo.includes(`when it reaches $${limit}, those coins pause`), `/docs/woocommerce coin legend at $${limit}`);
    assert.ok(!woo.includes("{{"));
  }
  const meta = await withFeeLimit(150, () => platformMetadata({ params: Promise.resolve({ platform: "nodejs" }) }));
  assert.ok(!JSON.stringify(meta).includes("{{"));
  // They read the live database, so they render on each request and a build never runs them.
  assert.equal(platformDynamic, "force-dynamic");
  assert.equal(wooDynamic, "force-dynamic");
  assert.equal(platformDynamicParams, false, "unknown platforms still answer 404");
});
