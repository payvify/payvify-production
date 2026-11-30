#!/usr/bin/env node
// Tests of the Payvify Magento 2 module (plugins/magento), in Docker.
//
//   node scripts/plugin-tests/magento/run.mjs          unit tests on PHP 8.3 and PHP 8.1
//   node scripts/plugin-tests/magento/run.mjs --e2e    also the scenario against the mock API
//   node scripts/plugin-tests/magento/run.mjs --php 8.3   one PHP version only
//   node scripts/plugin-tests/magento/run.mjs --php 8.4-alpine   php:8.4-cli-alpine
//
// Unit tests: plain PHP with small stand-ins for the Magento classes the module
// uses (see README.md). The e2e scenario starts scripts/plugin-mock-api on port
// 4104 and a PHP webhook receiver in the container pv-mg-php (port 4114), creates
// invoices through the module, pays them in the mock, and checks the orders.
// Containers are removed at the end. Nothing here touches a real database or
// the real Payvify API.
import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const PLUGIN = join(ROOT, "plugins", "magento");
const MODULE = join(PLUGIN, "package", "app", "code", "Payvify", "Payment");
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
const args = process.argv.slice(2);
const onlyPhp = args.includes("--php") ? args[args.indexOf("--php") + 1] : null;
const versions = onlyPhp ? [onlyPhp] : ["8.3", "8.1"];
const MOCK_PORT = 4104;
const RECEIVER_PORT = 4114;
const CONTAINER = "pv-mg-php";

function docker(argv, options = {}) {
  return spawnSync(DOCKER, argv, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...options });
}

function mounts() {
  return ["-v", `${MODULE}:/module/app/code/Payvify/Payment:ro`, "-v", `${HERE}:/tests:ro`, "-v", `${join(PLUGIN, "plugin.json")}:/plugin/plugin.json:ro`];
}

let failed = false;

for (const version of versions) {
  // "8.4-alpine" -> php:8.4-cli-alpine, "8.3" -> php:8.3-cli
  const [number, variant] = version.split("-");
  const image = `php:${number}-cli${variant ? `-${variant}` : ""}`;
  console.log(`\n== Unit tests on ${image} ==`);
  const lint = docker(["run", "--rm", ...mounts(), image, "sh", "-c", "fail=0; for f in $(find /module -name '*.php'); do php -l \"$f\" > /dev/null || fail=1; done; exit $fail"]);
  if (lint.status !== 0) {
    process.stdout.write(lint.stdout + lint.stderr);
    console.log(`php -l failed on ${image}`);
    failed = true;
  } else {
    console.log(`  ok   php -l on ${image}`);
  }
  const res = docker(["run", "--rm", ...mounts(), "-e", "PAYVIFY_MODULE_DIR=/module/app/code/Payvify/Payment", image, "php", "/tests/unit/run.php"]);
  if (res.error) {
    console.error(`docker could not run: ${res.error.message}`);
    process.exit(2);
  }
  process.stdout.write(res.stdout);
  process.stderr.write(res.stderr);
  if (res.status !== 0) failed = true;
}

if (args.includes("--e2e")) {
  const ok = await e2e();
  if (!ok) failed = true;
}

console.log(failed ? "\nmagento plugin tests: FAILED" : "\nmagento plugin tests: all passed");
process.exit(failed ? 1 : 0);

async function e2e() {
  console.log(`\n== E2E against the mock API (port ${MOCK_PORT}, receiver ${RECEIVER_PORT}) ==`);
  // Made-up credentials for this run only.
  const key = "pvf_live_" + randomBytes(24).toString("hex");
  const secret = "whsec_" + randomBytes(24).toString("hex");
  const mock = spawn(process.execPath, [join(ROOT, "scripts", "plugin-mock-api", "server.mjs"), "--port", String(MOCK_PORT), "--key", key, "--secret", secret, "--public-url", `http://host.docker.internal:${MOCK_PORT}`], { stdio: ["ignore", "pipe", "pipe"] });
  let mockLog = "";
  mock.stdout.on("data", (d) => (mockLog += d));
  mock.stderr.on("data", (d) => (mockLog += d));
  try {
    await waitFor(`http://127.0.0.1:${MOCK_PORT}/__mock/health`);
    docker(["rm", "-f", CONTAINER]);
    const start = docker([
      "run", "-d", "--name", CONTAINER, ...mounts(),
      "-e", "PAYVIFY_MODULE_DIR=/module/app/code/Payvify/Payment",
      "-e", `PAYVIFY_E2E_KEY=${key}`, "-e", `PAYVIFY_E2E_SECRET=${secret}`,
      "-e", `PAYVIFY_E2E_MOCK=http://host.docker.internal:${MOCK_PORT}`,
      "-e", `PAYVIFY_E2E_RECEIVER=http://127.0.0.1:${RECEIVER_PORT}/`,
      "--add-host", "host.docker.internal:host-gateway",
      "-p", `127.0.0.1:${RECEIVER_PORT}:${RECEIVER_PORT}`,
      "php:8.3-cli", "php", "-S", `0.0.0.0:${RECEIVER_PORT}`, "/tests/e2e/router.php",
    ]);
    if (start.status !== 0) {
      console.error(start.stderr);
      return false;
    }
    await waitFor(`http://127.0.0.1:${RECEIVER_PORT}/health`);
    const res = docker(["exec", CONTAINER, "php", "/tests/e2e/scenario.php"]);
    process.stdout.write(res.stdout);
    process.stderr.write(res.stderr);
    if (res.status !== 0) {
      const logs = docker(["logs", CONTAINER]);
      console.log("--- receiver log ---\n" + logs.stdout + logs.stderr);
      console.log("--- mock log ---\n" + mockLog);
    }
    return res.status === 0;
  } finally {
    docker(["rm", "-f", CONTAINER]);
    mock.kill();
  }
}

async function waitFor(url, timeoutMs = 20000) {
  const started = Date.now();
  for (;;) {
    try {
      const r = await fetch(url);
      if (r.ok) return;
    } catch {
      // not up yet
    }
    if (Date.now() - started > timeoutMs) throw new Error(`timed out waiting for ${url}`);
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
}
