#!/usr/bin/env node
// Runs the PHP unit harness of the Payvify WHMCS module in Docker, with PHP 8.3
// and with the minimum PHP 7.4. No WHMCS licence, database or network is
// needed: the harness stubs WHMCS and runs a fake Payvify API in the container.
//
//   node scripts/plugin-tests/whmcs/run-unit.mjs              (every test)
//   node scripts/plugin-tests/whmcs/run-unit.mjs webhook      (tests whose name contains "webhook")
//   PHP_IMAGES=php:8.3-cli node scripts/plugin-tests/whmcs/run-unit.mjs
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url)).replace(/[\\/]$/, "");
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
const IMAGES = (process.env.PHP_IMAGES || "php:8.3-cli,php:7.4-cli").split(",").map((s) => s.trim()).filter(Boolean);
const filter = process.argv[2] || "";

let failed = 0;
for (const image of IMAGES) {
  const args = [
    "run", "--rm",
    "-v", `${ROOT}/plugins/whmcs/package:/pkg:ro`,
    "-v", `${ROOT}/scripts/plugin-tests/whmcs/unit:/harness:ro`,
    image, "php", "/harness/run.php",
  ];
  if (filter) args.push(filter);
  const res = spawnSync(DOCKER, args, {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    env: { ...process.env, MSYS_NO_PATHCONV: "1" },
  });
  if (res.error) {
    console.error(`docker could not run (${res.error.message}). Start Docker Desktop.`);
    process.exit(2);
  }
  process.stdout.write(`[${image}]\n${res.stdout}`);
  if (res.stderr) process.stderr.write(res.stderr);
  if (res.status !== 0) failed++;
}
console.log(failed ? `run-unit: ${failed} PHP version(s) failed` : "run-unit: all tests passed on every PHP version");
process.exit(failed ? 1 : 0);
