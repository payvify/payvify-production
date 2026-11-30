#!/usr/bin/env node
// Static checks on every plugin under plugins/<slug>/package:
//   - `php -l` on every .php file, in Docker, with PHP 8.3 and with the
//     plugin's minimum PHP (plugin.json "minPhp", e.g. "7.4")
//   - every mainnet network/coin pair ("base:USDC" ... "tron:TRX") appears in
//     the plugin's PHP sources, so a merchant can offer each one
//   - no emoji, no testnet wording, no "<?php" missing, the platform guard
//     line present in every PHP file (plugin.json "phpGuard" regex)
//
//   node scripts/check-plugins.mjs [slug ...]      (Docker Desktop must be running)
//   PAYVIFY_SKIP_DOCKER=1 node scripts/check-plugins.mjs   (skip php -l)
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PLUGINS_DIR = join(ROOT, "plugins");
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
const only = process.argv.slice(2).filter((a) => !a.startsWith("-"));

// Kept in step with src/lib/rail-controls.ts MAINNET_RAILS (tests/plugins.test.ts checks it).
const RAILS = [
  "base:USDC", "base:USDT", "base:EURC", "base:ETH",
  "polygon:USDC", "polygon:USDT", "polygon:POL",
  "arbitrum:USDC", "arbitrum:USDT", "arbitrum:ETH",
  "bsc:USDC", "bsc:USDT", "bsc:BNB",
  "solana:USDC", "solana:USDT", "solana:EURC", "solana:SOL",
  "bitcoin:BTC", "litecoin:LTC", "dogecoin:DOGE",
  "tron:USDT", "tron:TRX",
];
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
const BANNED = [/base[_ -]?sepolia/i, /testnet/i, /test tokens/i];

function listFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) out.push(...listFiles(full));
    else out.push(full);
  }
  return out;
}

let failures = 0;
const problem = (slug, msg) => {
  failures++;
  console.log(`  FAIL ${slug}: ${msg}`);
};

function phpLint(slug, image, pkgDir, phpFiles) {
  const rel = phpFiles.map((f) => relative(pkgDir, f).split(sep).join("/"));
  const script = rel.map((f) => `php -l '/pkg/${f.replace(/'/g, "'\\''")}' >/dev/null || echo "LINT_FAIL ${f}"`).join("; ");
  const res = spawnSync(DOCKER, ["run", "--rm", "-v", `${pkgDir}:/pkg:ro`, image, "sh", "-c", script], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (res.error) {
    problem(slug, `docker could not run (${res.error.message}). Start Docker Desktop or set PAYVIFY_SKIP_DOCKER=1.`);
    return;
  }
  const out = `${res.stdout}\n${res.stderr}`;
  const bad = out.split("\n").filter((l) => l.startsWith("LINT_FAIL") || /PHP (Parse|Fatal) error/.test(l));
  if (res.status !== 0 && bad.length === 0) problem(slug, `${image} exited ${res.status}: ${out.slice(0, 400)}`);
  for (const line of bad) problem(slug, `${image}: ${line}`);
  if (!bad.length && res.status === 0) console.log(`  ok   ${slug}: php -l (${image}) on ${phpFiles.length} file(s)`);
}

for (const slug of readdirSync(PLUGINS_DIR).sort()) {
  if (slug.startsWith("_") || slug.startsWith(".")) continue;
  if (only.length && !only.includes(slug)) continue;
  const dir = join(PLUGINS_DIR, slug);
  const metaPath = join(dir, "plugin.json");
  if (!existsSync(metaPath)) continue;
  const meta = JSON.parse(readFileSync(metaPath, "utf8"));
  const pkgDir = join(dir, meta.packageRoot || "package");
  console.log(`${slug} ${meta.version}`);
  const files = listFiles(pkgDir);
  const phpFiles = files.filter((f) => f.endsWith(".php"));
  const textFiles = files.filter((f) => /\.(php|js|json|txt|md|tpl|twig|xml|html|css)$/.test(f));

  const allPhp = phpFiles.map((f) => readFileSync(f, "utf8")).join("\n");
  if (meta.railsCheck !== false) {
    const missing = RAILS.filter((r) => !allPhp.includes(`'${r}'`) && !allPhp.includes(`"${r}"`));
    if (missing.length) problem(slug, `network/coin pairs missing from the PHP sources: ${missing.join(", ")}`);
    else console.log(`  ok   ${slug}: all ${RAILS.length} network/coin pairs offered`);
  }
  const guard = meta.phpGuard ? new RegExp(meta.phpGuard) : null;
  for (const f of phpFiles) {
    const src = readFileSync(f, "utf8");
    const rel = relative(pkgDir, f).split(sep).join("/");
    if (!src.startsWith("<?php")) problem(slug, `${rel} does not start with <?php`);
    if (guard && !guard.test(src) && !(meta.phpGuardExempt || []).includes(rel)) problem(slug, `${rel} has no direct-access guard (${meta.phpGuard})`);
  }
  for (const f of textFiles) {
    const src = readFileSync(f, "utf8");
    const rel = relative(pkgDir, f).split(sep).join("/");
    if (EMOJI.test(src)) problem(slug, `${rel} contains an emoji`);
    for (const rx of BANNED) if (rx.test(src)) problem(slug, `${rel} mentions ${rx} (payvify.io has no testnet)`);
  }

  if (process.env.PAYVIFY_SKIP_DOCKER === "1") {
    console.log(`  skip ${slug}: php -l (PAYVIFY_SKIP_DOCKER=1)`);
    continue;
  }
  if (phpFiles.length) {
    phpLint(slug, "php:8.3-cli", pkgDir, phpFiles);
    const minPhp = String(meta.minPhp || "8.3");
    if (minPhp !== "8.3") phpLint(slug, `php:${minPhp}-cli`, pkgDir, phpFiles);
  }
}

console.log(failures ? `check-plugins: ${failures} problem(s)` : "check-plugins: all checks passed");
process.exit(failures ? 1 : 0);
