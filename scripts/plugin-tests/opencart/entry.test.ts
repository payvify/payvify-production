// Static checks of the OpenCart page entry and package metadata (pure, no DB, no network).
//   node --import tsx --test scripts/plugin-tests/opencart/entry.test.ts
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import entry from "../../../src/lib/integrations/platforms/opencart";
import { MAINNET_RAILS } from "../../../src/lib/rail-controls";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const PKG = join(ROOT, "plugins", "opencart");
const read = (path: string) => readFileSync(join(PKG, path), "utf8");
const pageText = JSON.stringify(entry);

test("search snippet lengths", () => {
  assert.ok(entry.metaTitle.length <= 50, `metaTitle is ${entry.metaTitle.length} characters`);
  assert.ok(entry.metaDescription.length >= 110 && entry.metaDescription.length <= 155, `metaDescription is ${entry.metaDescription.length} characters`);
});

test("entry shape required by the plugin pages", () => {
  assert.equal(entry.slug, "opencart");
  assert.equal(entry.pluginSlug, "opencart");
  assert.equal(entry.method, "extension");
  assert.equal(entry.difficulty, "Beginner");
  assert.equal(entry.updatedAt, "2026-11-30");
  assert.ok(entry.steps.length >= 7 && entry.steps.length <= 10, `${entry.steps.length} steps`);
  for (const step of entry.steps) {
    assert.ok(step.title && step.body && step.check.startsWith("You should"), step.title);
    assert.ok(!/<[a-z]/i.test(step.body), `no HTML in "${step.title}"`);
  }
  assert.ok(entry.troubleshooting.length >= 6);
  assert.ok(entry.faqs.length >= 6);
  assert.ok(entry.bestFor.length >= 3 && entry.bestFor.length <= 4);
  assert.ok((entry.limitations ?? []).length > 0);
});

test("related links are internal pages that exist", () => {
  const allowed = new Set(["/integrations", "/docs", "/docs/woocommerce", "/guides/hmac-sha256-webhook-verification-security-guide", "/guides/receive-first-crypto-payment-no-code", "/accept/usdc", "/accept/btc", "/networks/base", "/networks/solana", "/security"]);
  for (const link of entry.related) assert.ok(allowed.has(link.href), link.href);
});

test("facts the page must never contradict", () => {
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(pageText), "no emoji");
  assert.ok(!/testnet|sepolia|test tokens/i.test(pageText.replace(/There is no test network on payvify\.io/g, "")), "no testnet wording");
  assert.ok(pageText.includes("There is no test network on payvify.io"), "says there is no test network");
  assert.ok(!/\baudited\b/i.test(pageText), "never calls the router audited");
  assert.ok(pageText.includes("$1") && /USDC on Base or Solana/.test(pageText), "the honest test is a real $1 USDC payment on Base or Solana");
  assert.ok(pageText.includes("up to 5 delivery attempts in total"), "webhook attempts");
  // The limit is the {{fee_limit}} token: the page shows the value set in the super admin.
  assert.ok(/fee balance/.test(entry.coinsNote) && /\{\{fee_limit\}\} owed/.test(entry.coinsNote), "fee balance rule");
  assert.ok(!/\$5 owed/.test(pageText), "never a fixed $5 limit");
  assert.ok(/never holds customer funds/.test(pageText), "non-custodial");
  assert.ok(pageText.includes("payvify.ocmod.zip"), "names the file to upload");
});

test("plugin.json, install.json and the PHP agree on version and file name", () => {
  const plugin = JSON.parse(read("plugin.json"));
  const install = JSON.parse(read("package/install.json"));
  const gateway = read("package/system/library/gateway.php");
  assert.equal(plugin.version, "1.0.0");
  assert.equal(install.version, plugin.version);
  assert.ok(gateway.includes(`public const VERSION = '${plugin.version}';`));
  assert.equal(plugin.fileName, "payvify.ocmod.zip", "OpenCart names the extension folder after the uploaded file");
  assert.equal(install.code, "payvify");
  assert.equal(plugin.releasedAt, "2026-11-30");
  assert.equal(plugin.minPhp, "8.0");
  for (const key of ["name", "version", "author", "link"]) assert.ok(install[key], `install.json ${key}`);
  assert.equal(install.link, "https://payvify.io/integrations/opencart");
});

test("the PHP coin list is exactly the 22 mainnet pairs", () => {
  const gateway = read("package/system/library/gateway.php");
  const block = gateway.slice(gateway.indexOf("public const RAILS = ["), gateway.indexOf("];", gateway.indexOf("public const RAILS = [")));
  const keys = [...block.matchAll(/'([a-z]+:[A-Z]+)'\s*=>/g)].map((m) => m[1]);
  assert.deepEqual(keys, MAINNET_RAILS.map((r) => r.key));
});

test("the manifest entry, once built, points at payvify.ocmod.zip", async () => {
  const { getPluginRelease } = await import("../../../src/lib/integrations/plugin-manifest");
  const release = getPluginRelease("opencart");
  if (!release) return; // not built yet: scripts/build-plugins.mjs writes it
  assert.equal(release.fileName, "payvify.ocmod.zip");
  assert.equal(release.downloadPath, "/downloads/payvify.ocmod.zip");
  assert.equal(release.version, "1.0.0");
  assert.ok(release.files.includes("install.json") && release.files.includes("catalog/controller/payment/payvify.php"));
  assert.ok(existsSync(join(ROOT, "public", "downloads", "payvify.ocmod.zip")));
});
