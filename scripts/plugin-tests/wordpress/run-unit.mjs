#!/usr/bin/env node
// Runs the PHP unit harness of the WordPress plugins (WooCommerce and Easy
// Digital Downloads) in Docker, with PHP 8.3 and with the minimum PHP 7.4.
// No WordPress, database or network is needed: the harness stubs the platform.
//
//   node scripts/plugin-tests/wordpress/run-unit.mjs            (both plugins)
//   node scripts/plugin-tests/wordpress/run-unit.mjs wc         (WooCommerce only)
//   node scripts/plugin-tests/wordpress/run-unit.mjs edd        (EDD only)
//   PHP_IMAGES=php:8.3-cli node scripts/plugin-tests/wordpress/run-unit.mjs
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).replace(/[\\/]$/, "");
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
const IMAGES = (process.env.PHP_IMAGES || "php:8.3-cli,php:7.4-cli").split(",").map((s) => s.trim()).filter(Boolean);
const only = process.argv.slice(2);
const SUITES = [
  { id: "wc", file: "scripts/plugin-tests/wordpress/unit/wc-unit.php" },
  { id: "edd", file: "scripts/plugin-tests/wordpress/unit/edd-unit.php" },
].filter((s) => only.length === 0 || only.includes(s.id));

let failed = 0;
for (const image of IMAGES) {
  for (const suite of SUITES) {
    const res = spawnSync(DOCKER, ["run", "--rm", "-v", `${ROOT}:/repo:ro`, image, "php", `/repo/${suite.file}`], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      env: { ...process.env, MSYS_NO_PATHCONV: "1" },
    });
    if (res.error) {
      console.error(`docker could not run (${res.error.message}). Start Docker Desktop.`);
      process.exit(2);
    }
    process.stdout.write(`[${image}] ${res.stdout}`);
    if (res.stderr) process.stderr.write(res.stderr);
    if (res.status !== 0) failed++;
  }
}
console.log(failed ? `run-unit: ${failed} suite run(s) failed` : "run-unit: all suites passed");
process.exit(failed ? 1 : 0);
