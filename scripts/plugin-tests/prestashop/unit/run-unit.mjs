#!/usr/bin/env node
// Runs the PrestaShop module unit harness (unit/run.php) in Docker with the
// newest and the oldest PHP the module supports.
//
//   node scripts/plugin-tests/prestashop/unit/run-unit.mjs
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, "../../../..");
const MODULE = join(ROOT, "plugins", "prestashop", "package", "payvify");
const TESTS = resolve(HERE, "..");
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
const IMAGES = ["php:8.3-cli", "php:7.2-cli"];

let failed = 0;
for (const image of IMAGES) {
  const r = spawnSync(
    DOCKER,
    ["run", "--rm", "-v", `${MODULE}:/module:ro`, "-v", `${TESTS}:/tests:ro`, image, "php", "/tests/unit/run.php"],
    { encoding: "utf8", env: { ...process.env, MSYS_NO_PATHCONV: "1" } }
  );
  if (r.error) {
    console.error(`docker could not run (${r.error.message})`);
    process.exit(1);
  }
  process.stdout.write(r.stdout);
  process.stderr.write(r.stderr);
  if (r.status !== 0) failed++;
}
process.exit(failed ? 1 : 0);
