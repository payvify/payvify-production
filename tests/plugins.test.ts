import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { MAINNET_RAILS } from "../src/lib/rail-controls";
import { PLUGIN_RELEASES } from "../src/lib/integrations/plugin-manifest";
import { WOOCOMMERCE_PLUGIN_PHP } from "../src/lib/woocommerce-plugin";
import {
  listPlugins,
  missingRailsInPhp,
  parseCheckPluginsRails,
  phpModuleInSync,
  readPluginPhp,
  validatePluginMeta,
  type PluginEntry,
} from "../scripts/verify/lib/plugins";

// The downloadable plugins (plugins/<slug>/): their metadata, the network and
// coin pairs they offer, and the built zips and manifest the site serves.

const ROOT = resolve(fileURLToPath(new URL("..", import.meta.url)));
const plugins = listPlugins(ROOT);
const railKeys = MAINNET_RAILS.map((r) => r.key);

test("scripts/check-plugins.mjs holds plugins to exactly MAINNET_RAILS, in the same order", () => {
  const listed = parseCheckPluginsRails(readFileSync(join(ROOT, "scripts/check-plugins.mjs"), "utf8"));
  assert.equal(listed.length, 22);
  assert.deepEqual(listed, railKeys);
});

test("every plugins/*/plugin.json is valid", { skip: plugins.length ? false : "no plugins under plugins/" }, () => {
  const problems = plugins.flatMap((p) => validatePluginMeta(p).map((m) => `${p.slug}: ${m}`));
  assert.deepEqual(problems, []);
  const fileNames = plugins.map((p) => String(p.meta?.fileName));
  assert.equal(new Set(fileNames).size, fileNames.length, `two plugins share a file name: ${fileNames.join(", ")}`);
});

test("every plugin's PHP names all 22 network/coin pairs", { skip: plugins.length ? false : "no plugins under plugins/" }, () => {
  for (const p of plugins) {
    if (p.meta?.railsCheck === false) continue;
    assert.deepEqual(missingRailsInPhp(readPluginPhp(p), railKeys), [], `${p.slug} does not offer every pair`);
  }
});

test("build-plugins --check passes: the zips, the manifest and the WooCommerce module are up to date", { skip: plugins.length ? false : "no plugins under plugins/" }, () => {
  const res = spawnSync(process.execPath, [join(ROOT, "scripts/build-plugins.mjs"), "--check"], { cwd: ROOT, encoding: "utf8", timeout: 120_000 });
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}\nRun npm run build:plugins and commit the result.`);
});

test("the static plugin checks pass without Docker (PAYVIFY_SKIP_DOCKER=1)", { skip: plugins.length ? false : "no plugins under plugins/" }, () => {
  const res = spawnSync(process.execPath, [join(ROOT, "scripts/check-plugins.mjs")], {
    cwd: ROOT,
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, PAYVIFY_SKIP_DOCKER: "1" },
  });
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /check-plugins: all checks passed/);
});

test("the manifest lists every plugin with its version, size and SHA-256 of the zip in public/downloads", { skip: plugins.length ? false : "no plugins under plugins/" }, () => {
  for (const p of plugins) {
    const release = PLUGIN_RELEASES.find((r) => r.slug === p.slug);
    assert.ok(release, `${p.slug} is not in PLUGIN_RELEASES: run npm run build:plugins`);
    assert.equal(release.version, p.meta?.version);
    assert.equal(release.fileName, p.meta?.fileName);
    assert.equal(release.downloadPath, `/downloads/${release.fileName}`);
    const zip = join(ROOT, "public", "downloads", release.fileName);
    assert.ok(existsSync(zip), `${zip} is missing`);
    const bytes = readFileSync(zip);
    assert.equal(bytes.length, release.sizeBytes);
    assert.equal(createHash("sha256").update(bytes).digest("hex"), release.sha256);
  }
  for (const r of PLUGIN_RELEASES) assert.ok(plugins.some((p) => p.slug === r.slug), `the manifest lists ${r.slug}, which has no folder`);
});

test("src/lib/woocommerce-plugin.ts exports the WooCommerce plugin's main PHP file unchanged", { skip: plugins.some((p) => p.slug === "woocommerce") ? false : "plugins/woocommerce does not exist" }, () => {
  const woo = plugins.find((p) => p.slug === "woocommerce")!;
  const result = phpModuleInSync(ROOT, woo, WOOCOMMERCE_PLUGIN_PHP);
  assert.equal(result.ok, true, result.detail);
  assert.ok(WOOCOMMERCE_PLUGIN_PHP.startsWith("<?php"));
});

// ------------------------------------------------------- the checks themselves

test("the metadata check names each broken field", () => {
  const dir = mkdtempSync(join(tmpdir(), "payvify-plugin-test-"));
  try {
    const slugDir = join(dir, "plugins", "broken");
    mkdirSync(join(slugDir, "package"), { recursive: true });
    writeFileSync(join(slugDir, "package", "x.php"), "<?php\n");
    const entry: PluginEntry = {
      slug: "broken",
      dir: slugDir,
      loadError: null,
      meta: {
        slug: "other",
        platform: "",
        name: "Payvify",
        version: "1.0",
        fileName: "Payvify.ZIP",
        releasedAt: "2026-13-45",
        requires: [],
        testedUpTo: ["WordPress 7"],
        changelog: ["Works on testnet"],
        minPhp: "7",
        phpGuard: "defined(",
      },
    };
    const problems = validatePluginMeta(entry).join("\n");
    for (const expected of [/slug is "other"/, /platform must be/, /version must be x\.y\.z/, /fileName must be/, /releasedAt must be/, /requires must be/, /minPhp must look like/, /phpGuard is not a valid/, /testnet/]) {
      assert.match(problems, expected);
    }
    assert.deepEqual(validatePluginMeta({ slug: "x", dir, meta: null, loadError: "plugin.json is missing" }), ["plugin.json is missing"]);
    const fine: PluginEntry = {
      slug: "broken",
      dir: slugDir,
      loadError: null,
      meta: {
        slug: "broken",
        platform: "Shop",
        name: "Payvify for Shop",
        version: "1.2.3",
        fileName: "payvify-shop.zip",
        releasedAt: "2026-11-30",
        requires: ["PHP 8.0+"],
        testedUpTo: ["Shop 2"],
        changelog: ["First release."],
        minPhp: "8.0",
        phpGuard: "defined\\('X'\\)",
      },
    };
    assert.deepEqual(validatePluginMeta(fine), []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ------------------------------------------------- the mock API the plugin tests use

/** Starts scripts/plugin-mock-api/server.mjs on a free port and returns its URL and a stop function. */
async function startMock(key: string, secret: string): Promise<{ base: string; stop: () => void }> {
  const { spawn } = await import("node:child_process");
  const child = spawn(process.execPath, [join(ROOT, "scripts/plugin-mock-api/server.mjs"), "--port", "0", "--key", key, "--secret", secret], { stdio: ["ignore", "pipe", "pipe"] });
  const port = await new Promise<number>((resolvePort, reject) => {
    let out = "";
    const timer = setTimeout(() => reject(new Error(`the mock did not start: ${out}`)), 10_000);
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
      const m = out.match(/mock api on :(\d+)/);
      if (m) {
        clearTimeout(timer);
        resolvePort(Number(m[1]));
      }
    });
    child.on("exit", (code) => reject(new Error(`the mock exited (${code}): ${out}`)));
  });
  return { base: `http://127.0.0.1:${port}`, stop: () => child.kill() };
}

test("mock API: 201 for a new invoice, 200 with the same invoice only when the store repeats the whole request for an open order", async () => {
  const key = "pvf_live_" + "ab".repeat(24);
  const { base, stop } = await startMock(key, "whsec_" + "cd".repeat(24));
  try {
    const create = async (body: Record<string, unknown>, apiKey = key) => {
      const res = await fetch(`${base}/api/v1/invoices`, { method: "POST", headers: { "Content-Type": "application/json", "X-Payvify-Key": apiKey }, body: JSON.stringify(body) });
      return { status: res.status, json: (await res.json()) as Record<string, unknown> };
    };
    const control = async (path: string, body: Record<string, unknown>) =>
      (await fetch(`${base}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
    const request = {
      amount: 25,
      amount_currency: "USD",
      order_id: "123",
      description: "Order #123 at Shop A",
      callback_url: "https://shop-a.example/?wc-api=wc_payvify_gateway",
      success_url: "https://shop-a.example/checkout/order-received/123/",
      metadata: { platform: "woocommerce", order_ref: "123", store_url: "https://shop-a.example/" },
    };

    const first = await create(request);
    assert.equal(first.status, 201);
    const id = first.json.invoice_id as string;
    assert.match(id, /^inv_[a-f0-9]{20}$/);
    assert.equal(first.json.order_id, "123");

    // Same request again, metadata keys in another order: the same invoice, answered 200, same shape.
    const again = await create({ ...request, metadata: { store_url: "https://shop-a.example/", order_ref: "123", platform: "woocommerce" } });
    assert.equal(again.status, 200);
    assert.equal(again.json.invoice_id, id);
    assert.deepEqual(Object.keys(again.json).sort(), Object.keys(first.json).sort());

    // Another shop on the same key (other callback_url, other store_url) or another order: a new invoice.
    const shopB = await create({ ...request, callback_url: "https://shop-b.example/?wc-api=wc_payvify_gateway", metadata: { ...request.metadata, store_url: "https://shop-b.example/" } });
    assert.equal(shopB.status, 201);
    assert.notEqual(shopB.json.invoice_id, id);
    const replacing = await create({ ...request, metadata: { ...request.metadata, replaces_invoice: id } });
    assert.equal(replacing.status, 201, "a metadata difference asks for a new invoice");
    assert.equal((await create({ ...request, amount: 26 })).status, 201, "another amount");
    assert.equal((await create({ ...request, order_id: "124" })).status, 201, "another order");

    // Another store (key): never the first store's invoice. A wrong key is refused.
    assert.equal((await create(request, "pvf_live_" + "ef".repeat(24))).status, 401);

    // Not open any more: expired, confirming or paid invoices are never handed out again.
    await control("/__mock/expires-in", { invoice_id: id, seconds: -5 });
    const afterExpiry = await create(request);
    assert.equal(afterExpiry.status, 201);
    const fresh = afterExpiry.json.invoice_id as string;
    assert.notEqual(fresh, id);
    assert.equal((await create(request)).json.invoice_id, fresh, "the newest open invoice is the one replayed");
    await control("/__mock/confirming", { invoice_id: fresh });
    assert.equal((await create(request)).status, 201, "a confirming invoice is not replayed");

    const log = (await (await fetch(`${base}/__mock/creates`)).json()) as Array<{ status: number; invoice_id: string }>;
    assert.deepEqual(log.map((c) => c.status), [201, 200, 201, 201, 201, 201, 201, 200, 201]);
    const listing = await (await fetch(`${base}/__mock/invoices`)).text();
    assert.equal(listing.includes(key), false, "the API key is never listed");
  } finally {
    stop();
  }
});

test("a plugin missing a pair is reported, and only quoted pairs count", () => {
  const php = `<?php $rails = array('base:USDC', "solana:SOL"); // tron:TRX in a comment without quotes`;
  assert.deepEqual(missingRailsInPhp(php, ["base:USDC", "solana:SOL", "tron:TRX"]), ["tron:TRX"]);
  assert.deepEqual(parseCheckPluginsRails('const RAILS = [\n  "base:USDC", "tron:TRX",\n];'), ["base:USDC", "tron:TRX"]);
  assert.deepEqual(parseCheckPluginsRails("no list here"), []);
});
