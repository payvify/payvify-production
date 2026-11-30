import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { TOUR_PAGES } from "../src/lib/tour-content";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  applySettingsTextDeep,
  findSettingsTokens,
  parseSettingsToken,
  resolveSettingsTextValues,
} from "../src/lib/settings-text";
import { SettingsTextProvider } from "../src/components/SettingsTextProvider";
import { AtomicSplitDiagram } from "../src/components/AtomicSplitDiagram";
import { CheckoutClient, type CheckoutInvoiceData } from "../src/components/CheckoutClient";
import { AdminSettingsClient } from "../src/components/AdminSettingsClient";
import { resolveChainToggles } from "../src/lib/chain-toggles";
import { getDictionary } from "../src/i18n";
import { PLUGIN_RELEASES } from "../src/lib/integrations/plugin-manifest";

// The product surfaces, admin notes, plugins and docs of the "everything
// dynamic" change (group G56). Pure: nothing here reads the database or the
// server module of the settings; values are injected the way the root layout's
// SettingsTextProvider injects them.

const WRITTEN = WRITTEN_SETTINGS_TEXT_VALUES;

/** Values unlike the built-in ones in every field these surfaces quote. */
const OTHER = resolveSettingsTextValues({
  feeLimitUsd: 150,
  feePercent: 0.75,
  whitelabelSurchargePercent: 0.3,
  whitelabelFreeThresholdUsd: 15000,
  invoiceExpiryMinutes: 45,
  minInvoiceUsd: 1,
  maxInvoiceUsd: 250000,
  affiliateSharePercent: 25,
  affiliateMinPayoutUsd: 50,
});

const read = (...parts: string[]) => readFileSync(join(...parts), "utf8");

/** Every string inside plain data. */
function strings(data: unknown, out: string[] = []): string[] {
  if (typeof data === "string") out.push(data);
  else if (Array.isArray(data)) for (const item of data) strings(item, out);
  else if (data && typeof data === "object") for (const value of Object.values(data)) strings(value, out);
  return out;
}

/** Visible text of rendered markup. */
const text = (html: string) =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");

// ------------------------------------------------------------------ guided tour

function tourSection(pageKey: string, target: string) {
  const page = TOUR_PAGES.dashboard.find((p) => p.key === pageKey);
  const section = page?.sections.find((s) => s.target === target);
  assert.ok(section, `${pageKey} ${target}`);
  return section;
}

test("the tour quotes the fee and the white-label values as tokens that read as before at the built-in values", () => {
  const fee = tourSection("overview", '[data-tour="fee-balance"]');
  const whitelabel = tourSection("overview", '[data-tour="whitelabel"]');
  assert.equal(
    applySettingsText(fee.body, WRITTEN),
    "Payments that cannot carry the 0.5% fee on-chain (Bitcoin, Litecoin, Dogecoin, TRON, native coins) add it here. Pay the balance from this card before it reaches your limit, which the card shows, or those payment methods pause until you do."
  );
  assert.equal(
    applySettingsText(whitelabel.body, WRITTEN),
    "Put your own brand name, logo, colour and support email on your payment pages. It adds 0.5% per paid invoice until $20,000 of payments are settled, and is free after that."
  );
  assert.match(applySettingsText(fee.body, OTHER), /cannot carry the 0\.75% fee on-chain/);
  assert.match(applySettingsText(whitelabel.body, OTHER), /It adds 0\.3% per paid invoice until \$15,000 of payments are settled/);

  for (const values of [WRITTEN, OTHER]) {
    for (const s of strings(applySettingsTextDeep(TOUR_PAGES, values))) {
      assert.deepEqual(findSettingsTokens(s), [], s);
      assert.ok(!s.includes("{{"), s);
    }
  }
  // The tour itself writes no value from the settings as a number.
  for (const s of strings(TOUR_PAGES)) {
    assert.doesNotMatch(s, /\b0\.50?%|\$20,000|\b30 minutes\b|\$0\.50\b/, s);
  }
});

test("the guided tour shows its texts with the values from the provider, never raw tokens", () => {
  const source = read("src", "components", "GuidedTour.tsx");
  assert.match(source, /import \{ useSettingsText \} from "\.\/SettingsTextProvider";/);
  assert.match(source, /const pages = useMemo\(\(\) => tDeep\(TOUR_PAGES\[area\]\), \[area, tDeep\]\);/);
  assert.equal((source.match(/TOUR_PAGES\[/g) || []).length, 1, "the raw texts are read in one place only");
});

// ------------------------------------------------------------------ checkout

const INVOICE: CheckoutInvoiceData = {
  invoice_id: "inv_0123456789abcdef0123",
  order_id: "ORDER-42",
  description: null,
  allow_open_amount: false,
  merchant_name: "Test Store",
  status: "pending",
  base_amount: 25,
  pay_amount: "25.00",
  pay_amount_units: "25000000",
  fee_percent: 0.5,
  fee_amount: "0.125",
  merchant_amount: "24.875",
  merchant_amount_units: "24875000",
  fee_amount_units: "125000",
  merchant_pay_amount: "24.875",
  fee_pay_amount: "0.125",
  currency: "USDC",
  network: "base",
  payment_family: "evm",
  network_name: "Base Mainnet",
  chain_id: 8453,
  chain_id_hex: "0x2105",
  chain_label: "Chain ID 8453",
  rpc_url: "https://mainnet.base.org",
  rpc_urls: ["https://mainnet.base.org"],
  explorer_url: "https://basescan.org",
  is_testnet: false,
  confirmations_required: 2,
  token_address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  token_decimals: 6,
  settlement_mode: "router_split",
  merchant_wallet: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7",
  router_address: "0x2B2fe42B69e0F9721884C86b7733A86Fad325988",
  invoice_bytes32: "0x" + "11".repeat(32),
  tx_hash: null,
  tx_explorer_url: null,
  payer_wallet: null,
  confirmations: 0,
  success_url: null,
  paid_at: null,
  expires_at: new Date(Date.now() + 30 * 60_000).toISOString(),
  created_at: new Date().toISOString(),
};

function renderCheckout(values?: typeof OTHER): string {
  // The page hands the client a dictionary already rendered with the values.
  const dict = applySettingsTextDeep(getDictionary("en"), values ?? WRITTEN);
  const checkout = createElement(CheckoutClient, { initialInvoice: INVOICE, dict });
  return renderToStaticMarkup(values ? createElement(SettingsTextProvider, { values, children: checkout }) : checkout);
}

test("the checkout's first paint counts down the invoice window set in the admin", () => {
  const label = getDictionary("en").checkout.expiresIn;
  const written = text(renderCheckout());
  assert.ok(written.includes(`${label} 30:00`), "the built-in window, as before");
  const otherHtml = renderCheckout(OTHER);
  const other = text(otherHtml);
  assert.ok(other.includes(`${label} 45:00`), other.slice(0, 400));
  assert.ok(!other.includes(`${label} 30:00`));
  assert.deepEqual(findSettingsTokens(otherHtml), []);
});

test("the open-amount check and its message use the smallest invoice set in the admin", () => {
  const source = read("src", "components", "CheckoutClient.tsx");
  assert.doesNotMatch(source, /\$0\.50/);
  assert.doesNotMatch(source, /parsedVal < 0\.5\b/);
  assert.doesNotMatch(source, /useState<number>\(1800\)/);
  assert.match(source, /parsedVal < settingsText\.values\.minInvoiceUsd/);
  const message = /settingsText\.t\("([^"]+)"\)/.exec(source)?.[1] ?? "";
  assert.equal(message, "Enter a valid amount of at least {{min_invoice}} USD.");
  assert.equal(applySettingsText(message, WRITTEN), "Enter a valid amount of at least $0.50 USD.");
  assert.equal(applySettingsText(message, OTHER), "Enter a valid amount of at least $1 USD.");
});

// ------------------------------------------------------------------ split diagram

test("the split diagram follows the platform fee, and a fee passed in wins", () => {
  const plain = renderToStaticMarkup(createElement(AtomicSplitDiagram));
  assert.ok(
    plain.includes(
      'aria-label="Payvify Non-Custodial Atomic Split Settlement Flow from Buyer Wallet through PayvifyRouter Smart Contract to Merchant Wallet (99.5%) and Protocol Fee (0.5%)"'
    ),
    "the built-in values give the original label"
  );
  const live = renderToStaticMarkup(
    createElement(SettingsTextProvider, { values: OTHER, children: createElement(AtomicSplitDiagram) })
  );
  assert.ok(live.includes("Merchant Wallet (99.25%) and Protocol Fee (0.75%)"));
  assert.match(text(live), /99\.25%/);
  assert.doesNotMatch(text(live), /99\.5%|(^|[^.\d])0\.5%/);
  const given = renderToStaticMarkup(
    createElement(SettingsTextProvider, { values: OTHER, children: createElement(AtomicSplitDiagram, { feePercent: 1 }) })
  );
  assert.ok(given.includes("Merchant Wallet (99%) and Protocol Fee (1%)"));
  assert.deepEqual(findSettingsTokens(live), []);
});

// ------------------------------------------------------------------ admin copy

const stubRouter = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
  hmrRefresh() {},
};

function renderAdmin(element: ReactElement): string {
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: stubRouter as never }, element));
}

test("the operations tab says which of its values the public text quotes", () => {
  const placeholder = "0x000000000000000000000000000000000000dEaD";
  const html = renderAdmin(
    createElement(AdminSettingsClient, {
      initialSettings: {
        id: 1,
        fee_percent: 0.5,
        promo_zero_fee: 0,
        treasury_base: placeholder,
        treasury_polygon: placeholder,
        treasury_arbitrum: placeholder,
        treasury_bsc: placeholder,
        treasury_base_sepolia: placeholder,
        router_base: "",
        router_polygon: "",
        router_arbitrum: "",
        router_bsc: "",
        router_base_sepolia: "",
        updated_at: "",
      },
      initialPolicy: {
        maintenanceCheckoutPaused: false,
        maintenanceMessage: "Paused for maintenance.",
        chainEnabled: resolveChainToggles({}).chainEnabled,
        platformFeeBps: 50,
        promoZeroFee: false,
        invoiceExpiryMinutes: 30,
        minInvoiceUsd: 0.5,
        maxInvoiceUsd: 1_000_000,
        confirmations: {
          base: 2,
          polygon: 3,
          arbitrum: 2,
          bsc: 3,
          solana: 1,
          bitcoin: 1,
          litecoin: 2,
          dogecoin: 6,
          tron: 1,
          base_sepolia: 1,
        },
        whitelabelSurchargeBps: 50,
        whitelabelFreeThresholdUsd: 20000,
        feeBalanceLimitUsd: 150,
      },
    })
  );
  const out = text(html);
  assert.match(
    out,
    /The public pages, the docs, the guides and the blog quote this rate, also while the 0% promotion is on, so keep the routers at the same rate; the welcome email states the fee in force\. A new rate shows there within 15 seconds, with no deploy\./
  );
  assert.match(out, /quote the invoice window and these limits and show a new value on their own within 15 seconds\./);
  assert.match(out, /The public pages, the docs and the guides quote both values and show a new value on their own within 15 seconds\./);
  assert.match(
    out,
    /The counts of networks, coins and network and coin pairs on the public pages, the docs and the guides include only what is switched on\./
  );
  assert.match(out, /with no deploy\. The welcome email new merchants receive states it too\./);
  assert.deepEqual(findSettingsTokens(html), []);
  const source = read("src", "components", "AdminSettingsClient.tsx");
  assert.match(
    source,
    /"Saved the fee and invoice policy\. New invoices use it at once, and the public pages, docs and guides show the new values within 15 seconds\."/
  );
});

test("the networks and affiliates tabs say the public text follows them", () => {
  assert.match(
    read("src", "components", "AdminNetworksClient.tsx").replace(/\s+/g, " "),
    /The counts of networks, coins and network and coin pairs on the public pages, the docs and the guides include only what is on\./
  );
  assert.match(
    read("src", "components", "AdminAffiliatesClient.tsx").replace(/\s+/g, " "),
    /The public affiliate page, its earnings calculator and the guides quote the default share and the minimum payout, and show a new value on their own within 15 seconds\./
  );
});

/** The settings tokens a note in an editor lists, from its JSX string expressions. */
function noteTokens(source: string, id: string): string[] {
  const start = source.indexOf(`id="${id}"`);
  assert.ok(start > 0, id);
  const note = source.slice(start, source.indexOf("</p>", start));
  return Array.from(note.matchAll(/\{"([^"]*)"\}/g)).flatMap((m) => m[1].match(/\{\{[^{}]+\}\}/g) ?? []);
}

test("the blog and ad slot editors list the main settings tokens, each one valid", () => {
  const main = ["fee_percent", "fee_limit", "invoice_expiry", "min_invoice", "wl_surcharge", "affiliate_share", "network_count", "coin_count", "rail_count"];
  for (const [file, id] of [
    ["AdminBlogClient.tsx", "blog-body-settings-hint"],
    ["AdminAdsClient.tsx", "ad-slot-settings-hint"],
  ] as const) {
    const source = read("src", "components", file);
    assert.match(source, new RegExp(`aria-describedby="${id}"`), `${file}: the field points at its note`);
    const tokens = noteTokens(source, id);
    for (const name of main) assert.ok(tokens.some((t) => t.startsWith(`{{${name}`)), `${file}: ${name}`);
    for (const token of tokens) assert.ok(parseSettingsToken(token), `${file}: ${token} is a valid token`);
  }
  const blog = read("src", "components", "AdminBlogClient.tsx");
  for (const name of ["net_percent", "fee_limit_sales", "max_invoice", "wl_free_threshold", "affiliate_min_payout"]) {
    assert.ok(noteTokens(blog, "blog-body-settings-hint").some((t) => t.startsWith(`{{${name}`)), name);
  }
});

test("a new article's default key takeaway quotes the fee as a token, and the search preview shows the values", () => {
  const source = read("src", "components", "AdminBlogClient.tsx");
  const takeaway = /"(Non-custodial routing delivers [^"]+)"/.exec(source)?.[1] ?? "";
  assert.equal(takeaway, "Non-custodial routing delivers {{net_percent}} of gross stablecoin payments directly to the merchant payout wallet.");
  assert.equal(
    applySettingsText(takeaway, WRITTEN),
    "Non-custodial routing delivers 99.5% of gross stablecoin payments directly to the merchant payout wallet."
  );
  assert.match(applySettingsText(takeaway, OTHER), /delivers 99\.25% of gross/);
  assert.match(source, /settingsText\(form\.meta_title \|\| form\.title \|\| "Untitled Research Guide"\)/);
  assert.match(source, /const metaTitleLen = settingsText\(form\.meta_title\)\.length;/);
});

// ------------------------------------------------------------------ plugins and docs

const PLUGIN_TEXT_FILES = [
  "plugins/woocommerce/package/payvify-woocommerce/readme.txt",
  "plugins/easy-digital-downloads/package/payvify-edd/readme.txt",
  "plugins/woocommerce/plugin.json",
  "plugins/easy-digital-downloads/plugin.json",
  "plugins/prestashop/plugin.json",
  "plugins/opencart/plugin.json",
  "plugins/magento/plugin.json",
  "plugins/whmcs/plugin.json",
];

test("what merchants read about the plugins names no fixed fee or pair count", () => {
  for (const file of PLUGIN_TEXT_FILES) {
    const source = read(file);
    assert.doesNotMatch(source, /\b0\.50? ?%/, `${file}: a fixed fee`);
    assert.doesNotMatch(source, /\b22 (network|pair)|\ball 22\b|\bof (the )?22\b/i, `${file}: a fixed count of pairs`);
    assert.ok(!source.includes("{{"), `${file}: a plugin cannot render settings tokens`);
  }
  for (const release of PLUGIN_RELEASES) {
    for (const line of release.changelog) assert.doesNotMatch(line, /\b22\b|\b0\.5%/, `${release.slug}: ${line}`);
  }
  for (const file of PLUGIN_TEXT_FILES.slice(0, 2)) {
    const readme = read(file);
    assert.match(readme, /Fees: Payvify charges the platform fee shown in your Payvify dashboard on each payment\./);
    assert.match(readme, /among the coins you have a payout address for that are not paused/);
    // The list of what the plugin supports stays complete.
    for (const part of ["on Base", "on Polygon", "on Arbitrum One", "on BNB Smart Chain", "SOL on Solana", "Bitcoin; Litecoin; Dogecoin", "USDT and TRX on TRON"]) {
      assert.ok(readme.includes(part), `${file}: ${part}`);
    }
  }
});

test("the README and the QA plan describe the values as settings with their defaults", () => {
  const readme = read("README.md");
  assert.match(readme, /## Settings in public text/);
  for (const name of ["fee_percent", "net_percent", "fee_limit", "fee_limit_sales", "wl_surcharge", "wl_free_threshold", "invoice_expiry", "min_invoice", "max_invoice", "affiliate_share", "affiliate_min_payout", "network_count", "coin_count", "rail_count"]) {
    assert.ok(readme.includes(`\`{{${name}}}\``), name);
  }
  assert.match(readme, /\| The invoice window \| 30 minutes \|/);
  const plan = read("docs", "QA-TEST-PLAN.md");
  assert.match(plan, /#### TC-ADM-50 — Textele publice urmează toate setările \(P1\)/);
  assert.match(plan, /Valorile citate în acest document sunt cele implicite/);
});
