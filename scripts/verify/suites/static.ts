/**
 * Static suite: everything that can be proved without a database or the
 * network. Run by scripts/verify/run.ts in its own process (npm run verify).
 *
 *   type checks (tsconfig.json and tsconfig.verify.json), the unit tests, the
 *   verifier's own tests, optionally the contract tests, the plugin build
 *   (--check) and plugin checks, php -l in Docker when Docker answers, the
 *   route-guard audit and the coverage matrix.
 */
import { existsSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { CheckRecorder, SkipCheck, lines, readSuiteOptions } from "../lib/recorder";
import { runCommand, runNode, tailLines, type CommandResult } from "../lib/spawn";
import { summariseTap, summariseTscOutput } from "../lib/output-parsers";
import {
  auditAllRoutes,
  auditCronAuthSource,
  describeFinding,
  listRouteFiles,
  stalePublicRoutes,
  type HandlerFinding,
  type RouteClass,
} from "../lib/route-guards";
import {
  listPlugins,
  missingRailsInPhp,
  parseCheckPluginsRails,
  phpModuleInSync,
  readPluginPhp,
  validatePluginMeta,
} from "../lib/plugins";
import {
  acceptPageCoverage,
  diffKeys,
  expectedMainnetRails,
  networkPageCoverage,
  railsWithoutAssets,
  type NetworkConfigLike,
} from "../lib/coverage";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const require = createRequire(import.meta.url);
const options = readSuiteOptions();
const rec = new CheckRecorder("static");

const MIN = 60_000;

function binPath(pkg: string, bin: string): string {
  const pkgJsonPath = require.resolve(`${pkg}/package.json`, { paths: [ROOT] });
  const pkgJson = JSON.parse(readFileSync(pkgJsonPath, "utf8")) as { bin?: string | Record<string, string> };
  const rel = typeof pkgJson.bin === "string" ? pkgJson.bin : pkgJson.bin?.[bin];
  if (!rel) throw new Error(`${pkg} has no "${bin}" binary`);
  return join(pkgJsonPath, "..", rel);
}

/** The tail of a command's output for the report, or why it did not run. */
function commandDetails(result: CommandResult, tail = 40): string {
  if (result.startError) return `Could not start: ${result.startError}`;
  const combined = `${result.stdout}\n${result.stderr}`;
  return lines(
    result.timedOut ? `Stopped after ${Math.round(result.durationMs / 1000)} s (time limit).` : `Exit code ${result.exitCode}.`,
    tailLines(combined, tail)
  );
}

const OWNED_BY_VERIFIER = /^(scripts\/verify\/|scripts\/e2e\/|tests\/(webhook-signature|route-guards|plugins)\.test\.ts$)/;

async function typecheck(project: string, id: string, proves: string) {
  await rec.run({ id, area: "Type checks", proves }, async () => {
    const tsc = binPath("typescript", "tsc");
    const result = await runNode([tsc, "--noEmit", "-p", project, "--pretty", "false"], { cwd: ROOT, timeoutMs: 12 * MIN });
    if (result.startError || result.timedOut) return { result: "FAIL", details: commandDetails(result) };
    const { count, byFile } = summariseTscOutput(`${result.stdout}\n${result.stderr}`);
    if (result.exitCode === 0 && count === 0) return `No errors (${Math.round(result.durationMs / 1000)} s).`;
    const fileLines: string[] = [];
    for (const [file, errors] of [...byFile.entries()].sort()) {
      const owner = project.includes("verify") && OWNED_BY_VERIFIER.test(file) ? " [verification scripts]" : "";
      fileLines.push(`${file}${owner}: ${errors.length} error(s)`);
      for (const e of errors.slice(0, 5)) fileLines.push(`    ${e}`);
      if (errors.length > 5) fileLines.push(`    ... ${errors.length - 5} more`);
    }
    return {
      result: "FAIL",
      details: lines(`${count || "Some"} error(s) in ${byFile.size || "?"} file(s).`, fileLines.length ? fileLines : tailLines(result.stdout, 30)),
    };
  });
}

async function nodeTests(id: string, pattern: string, proves: string) {
  await rec.run({ id, area: "Unit tests", proves }, async () => {
    const result = await runNode(["--import", "tsx", "--test", "--test-reporter=tap", pattern], {
      cwd: ROOT,
      env: { ...process.env, PAYVIFY_SKIP_DOCKER: "1" },
      timeoutMs: 12 * MIN,
      maxOutputBytes: 16 * 1024 * 1024,
    });
    if (result.startError || result.timedOut) return { result: "FAIL", details: commandDetails(result) };
    const tap = summariseTap(result.stdout);
    const summary = `${tap.pass} passed, ${tap.fail} failed, ${tap.skipped} skipped of ${tap.tests} (${Math.round(result.durationMs / 1000)} s).`;
    if (result.exitCode === 0 && tap.fail === 0 && tap.tests > 0) return summary;
    return {
      result: "FAIL",
      details: lines(summary, tap.failures.length ? tap.failures.slice(0, 40) : tailLines(`${result.stdout}\n${result.stderr}`, 40)),
    };
  });
}

async function dockerReachable(): Promise<{ ok: boolean; reason: string; bin: string }> {
  const bin = process.env.DOCKER_BIN || (process.platform === "win32" ? "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe" : "docker");
  if (process.platform === "win32" && !process.env.DOCKER_BIN && !existsSync(bin)) {
    return { ok: false, reason: `Docker is not installed at ${bin} (set DOCKER_BIN).`, bin };
  }
  const result = await runCommand(bin, ["version", "--format", "{{.Server.Version}}"], { cwd: ROOT, timeoutMs: 20_000 });
  if (result.startError) return { ok: false, reason: `Docker could not be started: ${result.startError}`, bin };
  if (result.timedOut) return { ok: false, reason: "Docker did not answer within 20 s.", bin };
  if (result.exitCode !== 0 || !result.stdout.trim()) {
    return { ok: false, reason: `Docker is not reachable (is Docker Desktop running?): ${tailLines(result.stderr, 2)}`, bin };
  }
  return { ok: true, reason: `Docker server ${result.stdout.trim()}`, bin };
}

async function pluginChecks() {
  const pluginEntries = listPlugins(ROOT);
  await rec.run(
    {
      id: "static.plugins.build-check",
      area: "Plugins",
      proves: "The plugin zips in public/downloads, the manifest and the WooCommerce PHP module are exactly what scripts/build-plugins.mjs builds from plugins/ (byte for byte).",
    },
    async () => {
      if (!pluginEntries.length) throw new SkipCheck("No plugins under plugins/.");
      const result = await runNode([join(ROOT, "scripts", "build-plugins.mjs"), "--check"], { cwd: ROOT, timeoutMs: 3 * MIN });
      if (result.exitCode === 0) return tailLines(result.stdout, 3);
      return { result: "FAIL", details: lines(commandDetails(result, 30), "Fix: run npm run build:plugins and commit the result.") };
    }
  );
  await rec.run(
    {
      id: "static.plugins.static-checks",
      area: "Plugins",
      proves: "Every plugin's PHP starts with <?php, has its direct-access guard, names all 22 network/coin pairs, and has no emoji or testnet wording (scripts/check-plugins.mjs without Docker).",
    },
    async () => {
      if (!pluginEntries.length) throw new SkipCheck("No plugins under plugins/.");
      const result = await runNode([join(ROOT, "scripts", "check-plugins.mjs")], {
        cwd: ROOT,
        env: { ...process.env, PAYVIFY_SKIP_DOCKER: "1" },
        timeoutMs: 3 * MIN,
      });
      if (result.exitCode === 0) return tailLines(result.stdout, 1);
      return { result: "FAIL", details: commandDetails(result, 40) };
    }
  );
  await rec.run(
    {
      id: "static.plugins.php-lint",
      area: "Plugins",
      proves: "Every plugin PHP file parses under PHP 8.3 and under the plugin's minimum PHP version (php -l in Docker).",
      timeoutMs: 25 * MIN,
    },
    async () => {
      if (!pluginEntries.length) throw new SkipCheck("No plugins under plugins/.");
      const docker = await dockerReachable();
      if (!docker.ok) throw new SkipCheck(docker.reason);
      const result = await runNode([join(ROOT, "scripts", "check-plugins.mjs")], {
        cwd: ROOT,
        env: { ...process.env, DOCKER_BIN: docker.bin, PAYVIFY_SKIP_DOCKER: "" },
        timeoutMs: 24 * MIN,
      });
      const lintLines = result.stdout.split(/\r?\n/).filter((l) => /php -l|LINT_FAIL|PHP (Parse|Fatal)/.test(l));
      if (result.exitCode === 0) return lines(docker.reason, lintLines);
      return { result: "FAIL", details: lines(docker.reason, commandDetails(result, 40)) };
    }
  );
}

function groupFindings(findings: HandlerFinding[], classes: RouteClass[]): HandlerFinding[] {
  return findings.filter((f) => classes.includes(f.routeClass));
}

async function routeGuardChecks() {
  let findings: HandlerFinding[] = [];
  let routeCount = 0;
  let stale: string[] = [];
  try {
    const files = listRouteFiles(ROOT);
    routeCount = files.length;
    findings = auditAllRoutes(files);
    stale = stalePublicRoutes(files);
  } catch (err) {
    await rec.run({ id: "static.route-guards.scan", area: "Route guards", proves: "The API route files can be read." }, () => {
      throw err;
    });
    return;
  }
  rec.note(`Route-guard audit: ${routeCount} route files, ${findings.length} handlers.`);
  const groups: Array<{ id: string; classes: RouteClass[]; proves: string }> = [
    {
      id: "static.route-guards.admin",
      classes: ["admin"],
      proves: "Every handler under /api/admin (except unlock) calls verifySuperAdminRequest() or getUnlockedSuperAdmin() before reading the body or the database, and returns early when access is denied.",
    },
    {
      id: "static.route-guards.admin-unlock",
      classes: ["admin-unlock"],
      proves: "/api/admin/unlock checks the signed-in super admin itself, is rate limited and compares the master PIN in constant time.",
    },
    {
      id: "static.route-guards.merchant",
      classes: ["merchant", "user"],
      proves: "Every handler under /api/merchant and /api/user calls getAuthenticatedUser() or getMerchantContext() before reading the body or the database, and refuses when nobody is signed in.",
    },
    {
      id: "static.route-guards.cron",
      classes: ["cron"],
      proves: "Every cron handler starts with the shared isAuthorizedCronRequest() check and answers unauthorizedCronResponse() otherwise.",
    },
    {
      id: "static.route-guards.v1",
      classes: ["v1-create", "v1-invoice"],
      proves: "POST /api/v1/invoices requires a pvf_live_ X-Payvify-Key looked up by hash (401 otherwise) and a rate limit; the public invoice endpoints are rate limited before any database read.",
    },
    {
      id: "static.route-guards.public",
      classes: ["public", "unclassified"],
      proves: "Every other API route is on the reviewed list of public routes, and each of its handlers that changes something is rate limited.",
    },
  ];
  for (const group of groups) {
    await rec.run({ id: group.id, area: "Route guards", proves: group.proves }, () => {
      const subset = groupFindings(findings, group.classes);
      if (!subset.length) throw new SkipCheck("No routes of this kind exist.");
      const bad = subset.filter((f) => !f.ok);
      const detail = lines(
        `${subset.length - bad.length} of ${subset.length} handlers pass.`,
        bad.map(describeFinding),
        group.id === "static.route-guards.public" && stale.length ? `PUBLIC_ROUTES lists routes that no longer exist: ${stale.join(", ")}` : ""
      );
      return { result: bad.length ? "FAIL" : "PASS", details: detail };
    });
  }
  await rec.run(
    {
      id: "static.route-guards.cron-auth",
      area: "Route guards",
      proves: "The shared cron check accepts only Authorization: Bearer <CRON_SECRET>, compares it in constant time and refuses every request in production when the secret is not set.",
    },
    () => {
      const file = join(ROOT, "src", "app", "api", "cron", "_lib", "auth.ts");
      if (!existsSync(file)) return { result: "FAIL", details: "src/app/api/cron/_lib/auth.ts not found." };
      const problems = auditCronAuthSource(readFileSync(file, "utf8"));
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : "src/app/api/cron/_lib/auth.ts";
    }
  );
}

async function coverageChecks() {
  // Each import is checked on its own, so one broken module names itself.
  const load = async <T>(what: string, path: string): Promise<T> => {
    try {
      return (await import(path)) as T;
    } catch (err) {
      throw new Error(`${what} could not be imported: ${err instanceof Error ? err.message : String(err)}`);
    }
  };
  type ChainConstants = { ALL_SUPPORTED_NETWORKS: Record<string, NetworkConfigLike> };
  type RailControls = { MAINNET_RAILS: ReadonlyArray<{ network: string; currency: string; key: string }> };

  let networks: Record<string, NetworkConfigLike> | null = null;
  let mainnet: ReadonlyArray<{ network: string; currency: string; key: string }> = [];
  await rec.run(
    {
      id: "static.coverage.rails",
      area: "Coverage matrix",
      proves: "MAINNET_RAILS (rail-controls.ts) is exactly every network/coin pair in chain-constants.ts minus the Base Sepolia testnet, in the same order, with no duplicates.",
    },
    async () => {
      networks = (await load<ChainConstants>("chain-constants.ts", "../../../src/lib/chain-constants")).ALL_SUPPORTED_NETWORKS;
      mainnet = (await load<RailControls>("rail-controls.ts", "../../../src/lib/rail-controls")).MAINNET_RAILS;
      const expected = expectedMainnetRails(networks).map((r) => r.key);
      const actual = mainnet.map((r) => r.key);
      const diff = diffKeys(expected, actual);
      const sameOrder = expected.join(",") === actual.join(",");
      const ok = !diff.missing.length && !diff.extra.length && !diff.duplicates.length && sameOrder;
      return {
        result: ok ? "PASS" : "FAIL",
        details: lines(
          `${actual.length} pairs: ${actual.join(", ")}`,
          diff.missing.length ? `Missing from MAINNET_RAILS: ${diff.missing.join(", ")}` : "",
          diff.extra.length ? `In MAINNET_RAILS but not in chain-constants: ${diff.extra.join(", ")}` : "",
          diff.duplicates.length ? `Listed twice: ${diff.duplicates.join(", ")}` : "",
          !sameOrder && !diff.missing.length && !diff.extra.length ? "Same pairs, different order." : ""
        ),
      };
    }
  );
  if (!networks || !mainnet.length) {
    rec.skipAll(
      [
        { id: "static.coverage.assets", area: "Coverage matrix", proves: "Every rail has an asset address and decimals." },
        { id: "static.coverage.customer-rails", area: "Coverage matrix", proves: "candidateRails({}) offers every rail." },
      ],
      "chain-constants.ts or rail-controls.ts could not be loaded."
    );
    return;
  }
  const nets: Record<string, NetworkConfigLike> = networks;
  const rails = mainnet.map((r) => ({ network: r.network, currency: r.currency, key: r.key }));

  await rec.run(
    { id: "static.coverage.assets", area: "Coverage matrix", proves: "Every rail has a token address (or native marker) and a positive whole number of decimals in chain-constants.ts." },
    () => {
      const missing = railsWithoutAssets(rails, nets);
      return missing.length ? { result: "FAIL", details: `No usable asset entry: ${missing.join(", ")}` } : `${rails.length} rails have an asset entry.`;
    }
  );

  await rec.run(
    { id: "static.coverage.customer-rails", area: "Coverage matrix", proves: "Universal checkout (candidateRails with no filter) offers exactly the mainnet rails, in display order, and never the testnet." },
    async () => {
      const { candidateRails } = await load<{ candidateRails: (f: object) => Array<{ network: string; currency: string }> }>(
        "invoice-rail.ts",
        "../../../src/lib/invoice-rail"
      );
      const offered = candidateRails({}).map((r) => `${r.network}:${r.currency}`);
      const ok = offered.join(",") === rails.map((r) => r.key).join(",") && !offered.some((k) => k.startsWith("base_sepolia:"));
      return { result: ok ? "PASS" : "FAIL", details: ok ? `${offered.length} pairs offered.` : `Offered: ${offered.join(", ")}` };
    }
  );

  await rec.run(
    {
      id: "static.coverage.request-schema",
      area: "Coverage matrix",
      proves: "The API's CreateInvoiceSchema accepts an invoice on every rail and refuses a coin on a network that does not carry it.",
    },
    async () => {
      const { CreateInvoiceSchema } = await load<{ CreateInvoiceSchema: { safeParse: (v: unknown) => { success: boolean; error?: { issues: Array<{ path: unknown[]; message: string }> } } } }>(
        "invoices.ts",
        "../../../src/lib/invoices"
      );
      const refused: string[] = [];
      for (const r of rails) {
        const parsed = CreateInvoiceSchema.safeParse({ amount: 25, order_id: "VERIFY-1", network: r.network, currency: r.currency });
        if (!parsed.success) refused.push(`${r.key}: ${parsed.error?.issues.map((i) => i.message).join("; ")}`);
      }
      const bad = CreateInvoiceSchema.safeParse({ amount: 25, order_id: "VERIFY-1", network: "polygon", currency: "EURC" });
      const badRefusedOnCurrency = !bad.success && Boolean(bad.error?.issues.some((i) => i.path.join(".") === "currency"));
      const ok = !refused.length && badRefusedOnCurrency;
      return {
        result: ok ? "PASS" : "FAIL",
        details: lines(
          refused.length ? `Refused: ${refused.join(" | ")}` : `All ${rails.length} rails accepted.`,
          badRefusedOnCurrency ? "EURC on Polygon is refused on the currency field." : "EURC on Polygon was NOT refused on the currency field."
        ),
      };
    }
  );

  type AcceptData = { ACCEPT_TOKENS_DATA: Record<string, { slug: string; symbol: string; supportedNetworks: Array<{ network: string; chainSlug?: string }> }> };
  type NetworksData = { NETWORKS_COMMERCIAL_DATA: Record<string, { slug: string; internalChainKey: string; name: string; specs: { supportedTokens: string[] } }> };
  let accept: AcceptData["ACCEPT_TOKENS_DATA"] | null = null;
  let networkPages: NetworksData["NETWORKS_COMMERCIAL_DATA"] | null = null;
  await rec.run(
    {
      id: "static.coverage.network-pages",
      area: "Coverage matrix",
      proves: "Every network a customer can pay on has a /networks page (networks-data.ts), and each page's token list names every coin accepted on that network.",
    },
    async () => {
      networkPages = (await load<NetworksData>("networks-data.ts", "../../../src/lib/commercial/networks-data")).NETWORKS_COMMERCIAL_DATA;
      const report = networkPageCoverage(rails, networkPages);
      const ok = !report.networksWithoutPage.length && !report.tokenProblems.length;
      return {
        result: ok ? "PASS" : "FAIL",
        details: lines(
          report.networksWithoutPage.length ? `No /networks page: ${report.networksWithoutPage.join(", ")}` : "",
          report.tokenProblems.map((p) => `/networks/${p.slug}: supportedTokens does not name ${p.missing.join(", ")} (accepted on ${p.network})`),
          ok ? `${new Set(rails.map((r) => r.network)).size} networks, each with a page that names its coins.` : ""
        ),
      };
    }
  );
  await rec.run(
    {
      id: "static.coverage.accept-pages",
      area: "Coverage matrix",
      proves: "Every coin a customer can pay with has an /accept page (accept-data.ts), and each page lists exactly the networks that coin is accepted on.",
    },
    async () => {
      accept = (await load<AcceptData>("accept-data.ts", "../../../src/lib/commercial/accept-data")).ACCEPT_TOKENS_DATA;
      if (!networkPages) networkPages = (await load<NetworksData>("networks-data.ts", "../../../src/lib/commercial/networks-data")).NETWORKS_COMMERCIAL_DATA;
      const report = acceptPageCoverage(rails, accept, networkPages, nets);
      const ok = !report.coinsWithoutPage.length && !report.pageProblems.length && !report.pagesWithoutRail.length;
      return {
        result: ok ? "PASS" : "FAIL",
        details: lines(
          report.coinsWithoutPage.length ? `Accepted at checkout but no /accept page: ${report.coinsWithoutPage.join(", ")}` : "",
          report.pageProblems.map((p) =>
            `/accept/${p.slug}: ${[
              p.missing.length ? `does not list ${p.missing.join(", ")}` : "",
              p.extra.length ? `lists ${p.extra.join(", ")}, where the coin is not accepted` : "",
              p.unknownRows.length ? `rows that name no known network: ${p.unknownRows.join(", ")}` : "",
            ]
              .filter(Boolean)
              .join("; ")}`
          ),
          report.pagesWithoutRail.length ? `Pages for coins no rail accepts: ${report.pagesWithoutRail.join(", ")}` : "",
          ok ? `${Object.keys(accept).length} pages cover every accepted coin.` : ""
        ),
      };
    }
  );

  // ----- plugins against the rails
  const checkPluginsSource = readFileSync(join(ROOT, "scripts", "check-plugins.mjs"), "utf8");
  await rec.run(
    { id: "static.coverage.check-plugins-rails", area: "Coverage matrix", proves: "The pair list scripts/check-plugins.mjs holds plugins to equals MAINNET_RAILS, in the same order." },
    () => {
      const listed = parseCheckPluginsRails(checkPluginsSource);
      const diff = diffKeys(rails.map((r) => r.key), listed);
      const ok = listed.join(",") === rails.map((r) => r.key).join(",");
      return {
        result: ok ? "PASS" : "FAIL",
        details: ok
          ? `${listed.length} pairs.`
          : lines(
              diff.missing.length ? `Missing: ${diff.missing.join(", ")}` : "",
              diff.extra.length ? `Extra: ${diff.extra.join(", ")}` : "",
              !diff.missing.length && !diff.extra.length ? "Same pairs, different order." : ""
            ),
      };
    }
  );

  const plugins = listPlugins(ROOT);
  await rec.run(
    { id: "static.coverage.plugin-meta", area: "Coverage matrix", proves: "Every plugins/*/plugin.json has the fields the build and the checks need, in the right formats." },
    () => {
      if (!plugins.length) throw new SkipCheck("No plugins under plugins/.");
      const problems = plugins.flatMap((p) => validatePluginMeta(p).map((msg) => `${p.slug}: ${msg}`));
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : `${plugins.length} plugin.json files: ${plugins.map((p) => `${p.slug} ${String(p.meta?.version)}`).join(", ")}`;
    }
  );
  await rec.run(
    { id: "static.coverage.plugin-rails", area: "Coverage matrix", proves: "Every plugin's PHP names all 22 mainnet network/coin pairs, so a merchant can offer each one." },
    () => {
      if (!plugins.length) throw new SkipCheck("No plugins under plugins/.");
      const out: string[] = [];
      let bad = 0;
      for (const p of plugins) {
        if (p.meta?.railsCheck === false) {
          out.push(`${p.slug}: railsCheck is off in plugin.json`);
          continue;
        }
        const missing = missingRailsInPhp(readPluginPhp(p), rails.map((r) => r.key));
        if (missing.length) {
          bad++;
          out.push(`${p.slug}: missing ${missing.join(", ")}`);
        } else out.push(`${p.slug}: all ${rails.length}`);
      }
      return { result: bad ? "FAIL" : "PASS", details: out.join("\n") };
    }
  );
  await rec.run(
    {
      id: "static.coverage.woocommerce-module",
      area: "Coverage matrix",
      proves: "src/lib/woocommerce-plugin.ts exports exactly the WooCommerce plugin's main PHP file, which /api/docs/woocommerce-plugin serves.",
    },
    async () => {
      const woo = plugins.find((p) => p.slug === "woocommerce");
      if (!woo) throw new SkipCheck("plugins/woocommerce does not exist.");
      const spec = woo.meta?.phpModule as { module?: string; constName?: string } | undefined;
      if (!spec?.module || !spec.constName) return { result: "FAIL", details: "plugins/woocommerce/plugin.json has no phpModule." };
      const mod = (await load<Record<string, unknown>>(spec.module, `../../../${spec.module.replace(/\.ts$/, "")}`)) as Record<string, unknown>;
      const check = phpModuleInSync(ROOT, woo, typeof mod[spec.constName] === "string" ? (mod[spec.constName] as string) : undefined);
      return { result: check.ok ? "PASS" : "FAIL", details: check.detail };
    }
  );
  await rec.run(
    {
      id: "static.coverage.plugin-manifest",
      area: "Coverage matrix",
      proves: "PLUGIN_RELEASES (plugin-manifest.ts) has one entry per plugin with its version and file name, and each zip in public/downloads has the size and SHA-256 the manifest states.",
    },
    async () => {
      if (!plugins.length) throw new SkipCheck("No plugins under plugins/.");
      const { PLUGIN_RELEASES } = await load<{ PLUGIN_RELEASES: Array<{ slug: string; version: string; fileName: string; downloadPath: string; sizeBytes: number; sha256: string }> }>(
        "plugin-manifest.ts",
        "../../../src/lib/integrations/plugin-manifest"
      );
      const problems: string[] = [];
      const ok: string[] = [];
      for (const p of plugins) {
        const release = PLUGIN_RELEASES.find((r) => r.slug === p.slug);
        if (!release) {
          problems.push(`${p.slug}: no PLUGIN_RELEASES entry (run npm run build:plugins)`);
          continue;
        }
        if (release.version !== p.meta?.version) problems.push(`${p.slug}: manifest version ${release.version}, plugin.json ${String(p.meta?.version)}`);
        if (release.fileName !== p.meta?.fileName) problems.push(`${p.slug}: manifest file ${release.fileName}, plugin.json ${String(p.meta?.fileName)}`);
        const zipPath = join(ROOT, "public", release.downloadPath.replace(/^\//, ""));
        if (!existsSync(zipPath)) {
          problems.push(`${p.slug}: ${release.downloadPath} is not in public/`);
          continue;
        }
        const bytes = readFileSync(zipPath);
        const sha = createHash("sha256").update(bytes).digest("hex");
        if (bytes.length !== release.sizeBytes) problems.push(`${p.slug}: zip is ${bytes.length} bytes, manifest says ${release.sizeBytes}`);
        if (sha !== release.sha256) problems.push(`${p.slug}: zip SHA-256 ${sha.slice(0, 12)}..., manifest ${release.sha256.slice(0, 12)}...`);
        if (bytes.length === release.sizeBytes && sha === release.sha256) ok.push(`${p.slug} ${release.version} ${release.sizeBytes} bytes`);
      }
      for (const r of PLUGIN_RELEASES) {
        if (!plugins.some((p) => p.slug === r.slug)) problems.push(`manifest lists ${r.slug}, which has no folder under plugins/`);
      }
      return problems.length ? { result: "FAIL", details: lines(problems, ok) } : ok.join("\n");
    }
  );
  await rec.run(
    {
      id: "static.coverage.integration-downloads",
      area: "Coverage matrix",
      proves: "Every integration page that offers a plugin download (pluginSlug) points at a release in PLUGIN_RELEASES.",
    },
    async () => {
      const { INTEGRATION_ENTRIES } = await load<{ INTEGRATION_ENTRIES: Array<{ slug: string; pluginSlug?: string }> }>(
        "integrations/index.ts",
        "../../../src/lib/integrations/index"
      );
      const { PLUGIN_RELEASES } = await load<{ PLUGIN_RELEASES: Array<{ slug: string }> }>("plugin-manifest.ts", "../../../src/lib/integrations/plugin-manifest");
      const withDownload = INTEGRATION_ENTRIES.filter((e) => e.pluginSlug);
      if (!withDownload.length) throw new SkipCheck("No integration page offers a plugin download yet.");
      const missing = withDownload.filter((e) => !PLUGIN_RELEASES.some((r) => r.slug === e.pluginSlug));
      return missing.length
        ? { result: "FAIL", details: `No release for: ${missing.map((e) => `/integrations/${e.slug} (pluginSlug ${e.pluginSlug})`).join(", ")}. Run npm run build:plugins.` }
        : `${withDownload.length} pages offer a download, each with a release.`;
    }
  );
}

async function main() {
  rec.note(`Project: ${ROOT.split(/[\\/]/).slice(-1)[0]}; no database or network is used by this suite.`);
  await typecheck("tsconfig.json", "static.typecheck", "The application type-checks: tsc --noEmit on tsconfig.json (src).");
  await typecheck(
    "tsconfig.verify.json",
    "static.typecheck-scripts",
    "The tests and scripts type-check too: tsc on tsconfig.verify.json (tests/ and scripts/)."
  );
  await nodeTests("static.unit-tests", "tests/**/*.test.ts", "Every unit test in tests/ passes (node --test, pure, no database).");
  await nodeTests(
    "static.verifier-self-tests",
    "scripts/verify/tests/*.test.ts",
    "The verifier's own logic (database safety guard, report, redaction, page audit) passes its tests."
  );
  if (options.contracts) {
    await rec.run(
      { id: "static.contracts", area: "Contracts", proves: "The PayvifyRouter contract tests pass on Hardhat's in-memory network (hardhat test).", timeoutMs: 15 * MIN },
      async () => {
        const hardhat = binPath("hardhat", "hardhat");
        const result = await runNode([hardhat, "test"], { cwd: ROOT, env: { ...process.env, FORK_URL: "" }, timeoutMs: 14 * MIN });
        if (result.exitCode === 0) return tailLines(result.stdout, 4);
        return { result: "FAIL", details: commandDetails(result, 40) };
      }
    );
  } else {
    rec.record(
      { id: "static.contracts", area: "Contracts", proves: "The PayvifyRouter contract tests pass on Hardhat's in-memory network (hardhat test)." },
      "SKIP",
      "Not requested: add --contracts (or --all)."
    );
  }
  await pluginChecks();
  await routeGuardChecks();
  await coverageChecks();
  rec.finish();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.stack || err.message : String(err));
  rec.record({ id: "static.crash", area: "Runner", proves: "The static suite ran to the end." }, "FAIL", err instanceof Error ? err.message : String(err));
  rec.finish();
});
