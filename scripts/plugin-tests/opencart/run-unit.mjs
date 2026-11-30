#!/usr/bin/env node
// Runs the Payvify OpenCart unit harness (unit/run.php) in Docker with PHP 8.3
// and with the extension's minimum PHP (8.0).
//
//   node scripts/plugin-tests/opencart/run-unit.mjs [php:8.3-cli php:8.0-cli ...]
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const DOCKER = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
const images = process.argv.slice(2).length ? process.argv.slice(2) : ["php:8.3-cli", "php:8.0-cli"];

let failed = false;

for (const image of images) {
  console.log(`== ${image}`);
  const res = spawnSync(DOCKER, [
    "run", "--rm",
    "-v", `${join(ROOT, "plugins", "opencart", "package")}:/ext:ro`,
    "-v", `${join(ROOT, "scripts", "plugin-tests", "opencart", "unit")}:/harness:ro`,
    image, "php", "/harness/run.php",
  ], { stdio: "inherit" });
  if (res.error || res.status !== 0) failed = true;
}

process.exit(failed ? 1 : 0);
