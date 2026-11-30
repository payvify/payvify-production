import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BOOTSTRAP_MARKER_KEYS,
  CHECK_TIMEOUT_MAX_MS,
  CHECK_TIMEOUT_MIN_MS,
  CRON_SETTING_KEYS,
  EVM_MAINNETS,
  EXPECTED_TABLES,
  LOCAL_SCHEMA_MARKER_KEYS,
  MAINNET_NETWORKS,
  OPTIONAL_TABLES,
  PUBLIC_RPC_FALLBACKS,
  SWEEP_LEASE_SETTING_KEY,
  SYSTEM_CHECK_CATEGORIES,
  buildSystemCheckReport,
  buildSystemCheckTasks,
  classifyDbLatency,
  classifyEvmGasBalance,
  classifyFailedAdminLogins,
  classifyMaintenanceAge,
  classifyPriceAge,
  classifySweepAge,
  classifyWebhookSuccess,
  countStatuses,
  deploymentEnvironment,
  describeAlertSwitches,
  describeRowCounts,
  downgradeWhenNetworkOff,
  evaluateAdminChat,
  evaluateAdminTwoFactor,
  evaluateConfirmations,
  evaluateConfirmingInvoices,
  evaluateCronRun,
  evaluateDbLatency,
  evaluateDeployerGas,
  evaluateDisplayRates,
  evaluateEmailKey,
  evaluateEurUsd,
  evaluateFailedAdminLogins,
  evaluateFeeAgainstRouters,
  evaluateFeeBalanceLimitSetting,
  evaluateFeeBalances,
  evaluateFeePaymentOptions,
  evaluateFeeWallet,
  evaluateInvoiceLimits,
  evaluateInvoiceWindow,
  evaluateMaintenance,
  evaluateMarkers,
  evaluateNetworkStatus,
  evaluateOpenInvoices,
  evaluatePaidInvoices,
  evaluatePluginReleases,
  evaluatePrice,
  evaluatePromo,
  evaluatePublishedContent,
  evaluateRequiredEnv,
  evaluateRouter,
  evaluateRouterTokens,
  evaluateScheduledContent,
  evaluateSolanaGas,
  evaluateSuperAdmins,
  evaluateTables,
  evaluateTelegramBot,
  evaluateTestnetFlag,
  evaluateWebhookQueue,
  evaluateWebhookSuccess,
  expectedSchemaMarkerKeys,
  formatAgo,
  formatBps,
  formatCoinAmount,
  formatDurationMs,
  formatPrice,
  formatSpan,
  formatUsd,
  formatUtc,
  isEvmMainnet,
  lagWarnBlocks,
  listText,
  overallFromCounts,
  plural,
  runSystemCheckTasks,
  sanitizeErrorText,
  scrubSecrets,
  secretSource,
  selectProbeTargets,
  shortAddress,
  summarizeCronResult,
  summarizeEndpointProbes,
  worstStatus,
  type ConfigSnapshot,
  type EndpointProbeResult,
  type RouterSnapshot,
  type SystemCheckContext,
  type SystemCheckResult,
  type SystemCheckTask,
} from "../src/lib/system-check";
import { buildResolvedConfig } from "../src/lib/runtime-config";
import { SEED_PLACEHOLDER_EVM_TREASURY } from "../src/lib/chain-constants";
import { CUSTOMER_RAIL_NETWORKS } from "../src/lib/invoice-rail";
import { DEPLOYER_EVM_MAINNETS_META } from "../src/lib/deployer-gas";
import { encryptAesGcm } from "../src/lib/security";
import { cronRunSettingKeys } from "../src/app/api/cron/_lib/run-record";
import { SWEEP_LEASE_KEY } from "../src/app/api/cron/_lib/lease";
import type { PlatformSettingsRow } from "../src/lib/db";
import { AdminSystemCheckClient, SystemCheckReportView } from "../src/components/AdminSystemCheckClient";

const ROOT = typeof __dirname === "string" ? path.resolve(__dirname, "..") : process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

const MIN = 60_000;
const HOUR = 60 * MIN;

function platformRow(overrides: Partial<PlatformSettingsRow> = {}): PlatformSettingsRow {
  return {
    id: 1,
    fee_percent: 0.5,
    promo_zero_fee: 0,
    treasury_base: "0x1111111111111111111111111111111111111111",
    treasury_polygon: SEED_PLACEHOLDER_EVM_TREASURY,
    treasury_arbitrum: "0x2222222222222222222222222222222222222222",
    treasury_bsc: "0x3333333333333333333333333333333333333333",
    treasury_base_sepolia: "",
    router_base: "",
    router_polygon: "",
    router_arbitrum: "",
    router_bsc: "",
    router_base_sepolia: "",
    updated_at: "",
    ...overrides,
  };
}

const TREASURY_ENV = [
  "TREASURY_WALLET_BASE",
  "TREASURY_WALLET_POLYGON",
  "TREASURY_WALLET_ARBITRUM",
  "TREASURY_WALLET_BSC",
  "TREASURY_WALLET_SOLANA",
  "TREASURY_WALLET_BITCOIN",
  "TREASURY_WALLET_LITECOIN",
  "TREASURY_WALLET_DOGECOIN",
  "TREASURY_WALLET_TRON",
];
for (const key of TREASURY_ENV) delete process.env[key];

function snapshotOf(settings: Record<string, string> = {}, platform = platformRow()): ConfigSnapshot {
  return { platform, settings, runtime: buildResolvedConfig(platform, settings) };
}

function routerSnapshot(overrides: Partial<RouterSnapshot> = {}): RouterSnapshot {
  return {
    network: "base",
    address: "0x4444444444444444444444444444444444444444",
    state: "ok",
    feeBps: 50,
    treasuryWallet: "0x1111111111111111111111111111111111111111",
    owner: "0x5555555555555555555555555555555555555555",
    version: "2",
    tokens: [
      { symbol: "USDC", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", whitelisted: true },
      { symbol: "USDT", address: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", whitelisted: true },
      { symbol: "EURC", address: "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42", whitelisted: true },
    ],
    endpoint: "Alchemy",
    error: null,
    ...overrides,
  };
}

function probe(overrides: Partial<EndpointProbeResult> = {}): EndpointProbeResult {
  return { label: "Alchemy", kind: "saved", ok: true, latencyMs: 120, height: 1_000_000, ...overrides };
}

// ---------------------------------------------------------------------------
// Status arithmetic and thresholds
// ---------------------------------------------------------------------------

test("statuses aggregate as fail > warn > ok > info, and info never makes the overall state worse", () => {
  assert.equal(worstStatus([]), "info");
  assert.equal(worstStatus(["info", "ok"]), "ok");
  assert.equal(worstStatus(["info", "info"]), "info");
  assert.equal(worstStatus(["ok", "warn", "info"]), "warn");
  assert.equal(worstStatus(["warn", "fail", "ok"]), "fail");
  const counts = countStatuses([{ status: "ok" }, { status: "ok" }, { status: "info" }, { status: "warn" }]);
  assert.deepEqual(counts, { ok: 2, warn: 1, fail: 0, info: 1 });
  assert.equal(overallFromCounts(counts), "warn");
  assert.equal(overallFromCounts({ ok: 0, warn: 0, fail: 0, info: 9 }), "ok");
  assert.equal(overallFromCounts({ ok: 5, warn: 3, fail: 1, info: 0 }), "fail");
});

test("background job thresholds: sweep warns after 40 min and fails after 2 h; maintenance warns after 26 h", () => {
  assert.equal(classifySweepAge(null), "warn");
  assert.equal(classifySweepAge(Number.NaN), "warn");
  assert.equal(classifySweepAge(0), "ok");
  assert.equal(classifySweepAge(39 * MIN), "ok");
  assert.equal(classifySweepAge(40 * MIN), "ok");
  assert.equal(classifySweepAge(40 * MIN + 1), "warn");
  assert.equal(classifySweepAge(2 * HOUR), "warn");
  assert.equal(classifySweepAge(2 * HOUR + 1), "fail");
  assert.equal(classifyMaintenanceAge(null), "warn");
  assert.equal(classifyMaintenanceAge(25 * HOUR), "ok");
  assert.equal(classifyMaintenanceAge(26 * HOUR), "ok");
  assert.equal(classifyMaintenanceAge(26 * HOUR + 1), "warn");
  assert.equal(classifyMaintenanceAge(10 * 24 * HOUR), "warn");
});

test("latency, price age, webhook success and failed sign-in thresholds", () => {
  assert.equal(classifyDbLatency(12), "ok");
  assert.equal(classifyDbLatency(200), "ok");
  assert.equal(classifyDbLatency(201), "warn");
  assert.equal(classifyDbLatency(1000), "warn");
  assert.equal(classifyDbLatency(1001), "fail");
  assert.equal(classifyDbLatency(Number.NaN), "fail");

  assert.equal(classifyPriceAge(0), "ok");
  assert.equal(classifyPriceAge(90_000), "ok");
  assert.equal(classifyPriceAge(90_001), "warn");
  assert.equal(classifyPriceAge(10 * MIN), "warn");
  assert.equal(classifyPriceAge(10 * MIN + 1), "fail");

  assert.deepEqual(classifyWebhookSuccess(0, 0), { status: "info", rate: null });
  assert.equal(classifyWebhookSuccess(100, 95).status, "ok");
  assert.equal(classifyWebhookSuccess(100, 94).status, "warn");
  assert.equal(classifyWebhookSuccess(10, 12).rate, 1, "rate is capped at 100%");

  assert.equal(classifyFailedAdminLogins(0), "ok");
  assert.equal(classifyFailedAdminLogins(1), "info");
  assert.equal(classifyFailedAdminLogins(4), "info");
  assert.equal(classifyFailedAdminLogins(5), "warn");
});

test("an endpoint may trail by about a minute of blocks, at least 3", () => {
  assert.equal(lagWarnBlocks("bitcoin"), 3);
  assert.equal(lagWarnBlocks("litecoin"), 3);
  assert.equal(lagWarnBlocks("dogecoin"), 3);
  assert.equal(lagWarnBlocks("base"), 30);
  assert.equal(lagWarnBlocks("bsc"), 20);
  assert.equal(lagWarnBlocks("tron"), 20);
  assert.equal(lagWarnBlocks("solana"), 150);
});

test("deployer gas uses the deployer-gas thresholds", () => {
  const base = DEPLOYER_EVM_MAINNETS_META.find((m) => m.key === "base")!;
  assert.equal(classifyEvmGasBalance(10n ** 18n, base.normalMinStr, base.lowMinStr), "Normal");
  assert.equal(classifyEvmGasBalance(800_000_000_000_000n, base.normalMinStr, base.lowMinStr), "Normal");
  assert.equal(classifyEvmGasBalance(799_999_999_999_999n, base.normalMinStr, base.lowMinStr), "Low");
  assert.equal(classifyEvmGasBalance(100_000_000_000_000n, base.normalMinStr, base.lowMinStr), "Low");
  assert.equal(classifyEvmGasBalance(99_999_999_999_999n, base.normalMinStr, base.lowMinStr), "Empty");
  assert.equal(classifyEvmGasBalance(0n, base.normalMinStr, base.lowMinStr), "Empty");
});

test("the deployment environment follows VERCEL_ENV, then NODE_ENV", () => {
  assert.equal(deploymentEnvironment({ VERCEL_ENV: "production", NODE_ENV: "production" }), "production");
  assert.equal(deploymentEnvironment({ VERCEL_ENV: "preview", NODE_ENV: "production" }), "preview");
  assert.equal(deploymentEnvironment({ NODE_ENV: "production" }), "production");
  assert.equal(deploymentEnvironment({ NODE_ENV: "development" }), "development");
  assert.equal(deploymentEnvironment({}), "development");
});

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

test("durations, ages, amounts and addresses are formatted for people", () => {
  assert.equal(formatDurationMs(0), "0 ms");
  assert.equal(formatDurationMs(849.6), "850 ms");
  assert.equal(formatDurationMs(7_400), "7.4 s");
  assert.equal(formatDurationMs(-5), "0 ms");
  assert.equal(formatDurationMs(3 * MIN), "3 min");
  assert.equal(formatSpan(59_999), "59 s");
  assert.equal(formatSpan(2 * HOUR + 5 * MIN), "2 h 5 min");
  assert.equal(formatSpan(3 * HOUR), "3 h");
  assert.equal(formatSpan(72 * HOUR), "3 days");
  assert.equal(formatAgo(1_000), "just now");
  assert.equal(formatAgo(12_000), "12 s ago");
  assert.equal(formatAgo(5 * MIN), "5 min ago");
  assert.equal(formatUtc("2026-11-30T14:05:12.345Z"), "2026-11-30 14:05:12 UTC");
  assert.equal(formatUtc("nonsense"), "an unknown time");
  assert.equal(formatUsd(1234.5), "$1,234.50");
  assert.equal(formatUsd(-2), "-$2.00");
  assert.equal(formatPrice(97123.456), "$97,123.46");
  assert.equal(formatPrice(0.123456), "$0.1235");
  assert.equal(formatBps(50), "50 bps (0.50%)");
  assert.equal(shortAddress("0x71C7656EC7ab88b098defB751B7401B5f6d8976F"), "0x71C7...976F");
  assert.equal(shortAddress("short"), "short");
  assert.equal(listText([]), "");
  assert.equal(listText(["a"]), "a");
  assert.equal(listText(["a", "b"]), "a and b");
  assert.equal(listText(["a", "b", "c"]), "a, b and c");
  assert.equal(plural(1, "check", "checks"), "1 check");
  assert.equal(plural(1200, "check", "checks"), "1,200 checks");
  assert.equal(formatCoinAmount("303337.17610312", 6), "303,337.176103");
  assert.equal(formatCoinAmount("0.000100", 6), "0.0001");
  assert.equal(formatCoinAmount("5", 6), "5");
});

// ---------------------------------------------------------------------------
// Secrets
// ---------------------------------------------------------------------------

test("scrubSecrets removes URLs' paths, tokens and keys, and is idempotent", () => {
  const raw = [
    "connect failed postgres://postgres.abcdefgh:VeryS3cret@aws-0-eu-central-1.pooler.supabase.com:6543/postgres",
    "rpc https://base-mainnet.g.alchemy.com/v2/AbCdEf0123456789XyZ timed out",
    "bot 123456789:AAEhBP0av28h5mGq3T0kWQmn3FVZKs7eXyz rejected",
    "keys re_9fK2mN4pQ7rS1tU3vW5xY8zA and whsec_abcdefghijklmnopqrstuv and pvf_live_0123456789abcdefABCDEF",
    "cipher 3f1e2d3c4b5a69788796a5b4c3d2e1f00f1e2d3c4b5a69788796a5b4c3d2e1f0",
    'password authentication failed for user "postgres.projectref"',
  ].join(" | ");
  const once = scrubSecrets(raw);
  for (const secret of [
    "VeryS3cret",
    "postgres.abcdefgh",
    "AbCdEf0123456789XyZ",
    "AAEhBP0av28h5mGq3T0kWQmn3FVZKs7eXyz",
    "re_9fK2mN4pQ7rS1tU3vW5xY8zA",
    "whsec_abcdefghijklmnopqrstuv",
    "pvf_live_0123456789abcdefABCDEF",
    "3f1e2d3c4b5a69788796a5b4c3d2e1f0",
    "postgres.projectref",
  ]) {
    assert.ok(!once.includes(secret), `"${secret}" must not survive: ${once}`);
  }
  assert.match(once, /base-mainnet\.g\.alchemy\.com \(path hidden\)/);
  assert.equal(scrubSecrets(once), once, "a second pass changes nothing");
  // Addresses and ordinary words are kept.
  const plain = "Fee wallet 0x71C7656EC7ab88b098defB751B7401B5f6d8976F, task_status mark_done, 07:24:04 UTC.";
  assert.equal(scrubSecrets(plain), plain);
});

test("sanitizeErrorText prefers viem's short message, adds the HTTP status and hides given secrets", () => {
  const viemLike = Object.assign(new Error("HTTP request failed.\n\nURL: https://rpc.example.com/key/SECRETKEY123456\nRequest body: {...}"), {
    shortMessage: "HTTP request failed.",
    status: 429,
  });
  assert.equal(sanitizeErrorText(viemLike), "HTTP request failed. (HTTP 429)");
  assert.equal(
    sanitizeErrorText(new Error("failed at https://rpc.example.com/v2/k3y-abcdef with token-zzzzzz"), ["token-zzzzzz"]),
    "failed at rpc.example.com (path hidden) with [hidden]"
  );
  assert.equal(sanitizeErrorText("plain text"), "plain text");
  assert.equal(sanitizeErrorText({ weird: true }), "Unknown error");
  assert.ok(sanitizeErrorText(new Error("x".repeat(5000))).length <= 200);
});

// ---------------------------------------------------------------------------
// The runner: own time limit, own failure
// ---------------------------------------------------------------------------

function task(overrides: Partial<SystemCheckTask> & Pick<SystemCheckTask, "run">): SystemCheckTask {
  return { id: "t", category: "platform", label: "Task", timeoutMs: 1_000, ...overrides };
}

test("a check that throws or hangs becomes one row; the others finish normally and keep their order", async () => {
  const started = Date.now();
  const results = await runSystemCheckTasks([
    task({ id: "a", label: "Fine", run: async () => ({ status: "ok", detail: "All good." }) }),
    task({
      id: "b",
      label: "Throws",
      failureFix: "Look at the logs.",
      run: async () => {
        throw new Error("boom at https://rpc.example.com/v3/0123456789abcdef0123456789");
      },
    }),
    task({ id: "c", label: "Hangs", timeoutMs: 30, run: () => new Promise(() => undefined) }),
    task({ id: "d", label: "Advisory hang", timeoutMs: 30, failureStatus: "warn", run: () => new Promise(() => undefined) }),
    task({
      id: "e",
      label: "Several rows",
      category: "gas",
      run: async () => [
        { id: "e.1", label: "Row one", status: "ok", detail: "One." },
        { id: "e.2", label: "Row two", status: "warn", detail: "Two.", fix: "Do two." },
      ],
    }),
    task({ id: "f", label: "Nothing", run: async () => [] }),
    task({ id: "g", label: "Bad status", run: async () => ({ status: "weird" as never, detail: "?" }) }),
    task({
      id: "h",
      label: "Synchronous throw",
      run: () => {
        throw new Error("sync");
      },
    }),
  ]);
  assert.ok(Date.now() - started < 900, "a hung check does not hold up the run");
  assert.deepEqual(
    results.map((r) => r.id),
    ["a", "b", "c", "d", "e.1", "e.2", "f", "g", "h"]
  );
  const byId = Object.fromEntries(results.map((r) => [r.id, r]));
  assert.equal(byId.a.status, "ok");
  assert.equal(byId.b.status, "fail");
  assert.match(byId.b.detail, /^Could not be checked: boom at rpc\.example\.com \(path hidden\)$/);
  assert.equal(byId.b.fix, "Look at the logs.");
  assert.equal(byId.c.status, "fail");
  assert.match(byId.c.detail, /Did not finish within 30 ms/);
  assert.equal(byId.d.status, "warn");
  assert.equal(byId["e.2"].category, "gas");
  assert.equal(byId["e.2"].fix, "Do two.");
  assert.equal(byId.f.status, "info");
  assert.equal(byId.f.detail, "Nothing to check.");
  assert.equal(byId.g.status, "fail", "an unknown status is never shown as healthy");
  assert.equal(byId.h.status, "fail");
  for (const r of results) {
    assert.ok(Number.isInteger(r.durationMs) && r.durationMs >= 0);
    assert.equal("fix" in r && r.fix === "", false, "no empty fix line");
  }
});

test("the overall deadline turns unfinished checks into rows", async () => {
  const results = await runSystemCheckTasks(
    [
      task({ id: "slow", label: "Slow", timeoutMs: 5_000, run: () => new Promise(() => undefined) }),
      task({ id: "fast", label: "Fast", run: async () => ({ status: "ok", detail: "Done." }) }),
    ],
    { hardDeadlineMs: 40 }
  );
  assert.equal(results.length, 2);
  assert.equal(results[0].id, "slow");
  assert.equal(results[0].status, "fail");
  assert.match(results[0].detail, /overall limit of 40 ms/);
  assert.equal(results[1].status, "ok");
});

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

function sampleResults(): SystemCheckResult[] {
  return [
    { id: "jobs.sweep", category: "jobs", label: "Payment sweep", status: "fail", detail: "Last run 3 h ago.", fix: "Check the schedule.", durationMs: 4 },
    { id: "database.reachable", category: "database", label: "Database reachable", status: "ok", detail: "Connected.", durationMs: 12 },
    { id: "database.rows", category: "database", label: "Row counts", status: "info", detail: "12 accounts.", durationMs: 30 },
    { id: "base.rpc", category: "network-base", label: "RPC endpoints", status: "warn", detail: "1 of 2 endpoints answered.", fix: "Test it.", durationMs: 800 },
    { id: "content.published", category: "content", label: "Published articles and guides", status: "info", detail: "96 articles.", durationMs: 9 },
  ];
}

test("the report groups checks in the fixed category order, counts them and renders plain text", () => {
  const report = buildSystemCheckReport({
    results: sampleResults(),
    startedAtMs: Date.parse("2026-11-30T14:05:00.000Z"),
    finishedAtMs: Date.parse("2026-11-30T14:05:07.400Z"),
    environment: "production",
  });
  assert.equal(report.version, 1);
  assert.equal(report.durationMs, 7_400);
  assert.equal(report.total, 5);
  assert.deepEqual(report.counts, { ok: 1, warn: 1, fail: 1, info: 2 });
  assert.equal(report.overall, "fail");
  assert.deepEqual(
    report.categories.map((c) => c.id),
    ["database", "network-base", "jobs", "content"]
  );
  const database = report.categories[0];
  assert.equal(database.label, "Database");
  assert.equal(database.status, "ok", "ok and info make ok");
  assert.equal(report.categories[3].status, "info", "info alone stays info");
  assert.equal(report.categories[1].label, "Base");

  const lines = report.text.split("\n");
  assert.equal(lines[0], "Payvify system check");
  assert.equal(lines[1], "Started 2026-11-30 14:05:00 UTC, took 7.4 s, production deployment.");
  assert.equal(lines[2], "Overall: some checks failed (1 failure, 1 warning, 1 ok, 2 for information).");
  assert.ok(lines.includes("Database: ok"));
  assert.ok(lines.includes("  [OK  ] Database reachable: Connected."));
  assert.ok(lines.includes("Background jobs: failing"));
  assert.ok(lines.includes("  [FAIL] Payment sweep: Last run 3 h ago."));
  assert.ok(lines.includes("         Fix: Check the schedule."));
  assert.ok(lines.includes("  [WARN] RPC endpoints: 1 of 2 endpoints answered."));
  assert.ok(lines.includes("Content: information only"));
  assert.doesNotMatch(report.text, /undefined|NaN|\[object/);
});

// ---------------------------------------------------------------------------
// Platform
// ---------------------------------------------------------------------------

test("environment variables are reported by presence only, with the right severity", () => {
  const secretValue = "s3cr3t-value-that-must-not-appear";
  const full = {
    NODE_ENV: "production",
    CRON_SECRET: secretValue,
    MASTER_ENCRYPTION_KEY: secretValue,
    JWT_SECRET: secretValue,
    ADMIN_MASTER_PIN: secretValue,
    NEXT_PUBLIC_APP_URL: "https://payvify.io",
  };
  const ok = evaluateRequiredEnv(full);
  assert.equal(ok.status, "ok");
  assert.ok(!ok.detail.includes(secretValue));
  assert.match(ok.detail, /CRON_SECRET, MASTER_ENCRYPTION_KEY, JWT_SECRET, ADMIN_MASTER_PIN, NEXT_PUBLIC_APP_URL/);

  const noCron = evaluateRequiredEnv({ ...full, CRON_SECRET: "  " });
  assert.equal(noCron.status, "fail");
  assert.match(noCron.detail, /CRON_SECRET is missing, so the payment sweep and the daily maintenance refuse every scheduled run/);
  assert.ok(noCron.fix);

  const noUrl = evaluateRequiredEnv({ ...full, NEXT_PUBLIC_APP_URL: "" });
  assert.equal(noUrl.status, "warn");
  assert.equal(evaluateRequiredEnv({ ...full, NEXT_PUBLIC_APP_URL: "http://payvify.io" }).status, "warn");

  const dev = evaluateRequiredEnv({ NODE_ENV: "development" });
  assert.equal(dev.status, "info");
  for (const outcome of [ok, noCron, noUrl, dev]) assert.ok(!JSON.stringify(outcome).includes(secretValue));
});

test("NEXT_PUBLIC_ENABLE_TESTNET must not be true in production", () => {
  const fail = evaluateTestnetFlag({ VERCEL_ENV: "production", NEXT_PUBLIC_ENABLE_TESTNET: "TRUE" }, false);
  assert.equal(fail.status, "fail");
  assert.ok(fail.fix);
  assert.equal(evaluateTestnetFlag({ VERCEL_ENV: "preview", NEXT_PUBLIC_ENABLE_TESTNET: "true" }, false).status, "info");
  const off = evaluateTestnetFlag({ VERCEL_ENV: "production" }, true);
  assert.equal(off.status, "ok");
  assert.match(off.detail, /still in the saved network list/);
  assert.match(off.detail, /real \$1 payment in USDC on Base or Solana/);
  assert.equal(evaluateTestnetFlag({ VERCEL_ENV: "production", NEXT_PUBLIC_ENABLE_TESTNET: "1" }, false).status, "ok");
});

test("maintenance pause, promotion, limits and window", () => {
  const runtime = snapshotOf().runtime;
  assert.equal(evaluateMaintenance(runtime).status, "ok");
  const paused = evaluateMaintenance({ maintenanceCheckoutPaused: true, maintenanceMessage: "Back at 15:00." });
  assert.equal(paused.status, "warn");
  assert.match(paused.detail, /"Back at 15:00\."/);
  assert.equal(evaluatePromo(runtime).status, "ok");
  const promo = evaluatePromo(snapshotOf({}, platformRow({ promo_zero_fee: 1 })).runtime);
  assert.equal(promo.status, "warn");
  assert.match(promo.detail, /50 bps/);
  const limits = evaluateInvoiceLimits(snapshotOf({ rail_limits_json: JSON.stringify({ "bitcoin:BTC": { minUsd: 10 } }) }).runtime);
  assert.equal(limits.status, "info");
  assert.match(limits.detail, /from \$0\.50 to \$1,000,000\.00/);
  assert.match(limits.detail, /1 coin has tighter limits/);
  assert.match(evaluateInvoiceWindow(runtime).detail, /30 minutes/);
});

// ---------------------------------------------------------------------------
// Routers
// ---------------------------------------------------------------------------

test("the admin fee is compared with every enabled router's on-chain fee", () => {
  const base = { network: "base" as const, enabled: true };
  assert.equal(
    evaluateFeeAgainstRouters({
      configuredFeeBps: 50,
      promoZeroFee: false,
      routers: [
        { ...base, snapshot: routerSnapshot() },
        { network: "polygon", enabled: true, snapshot: routerSnapshot({ network: "polygon", feeBps: 50 }) },
      ],
    }).status,
    "ok"
  );
  const mismatch = evaluateFeeAgainstRouters({
    configuredFeeBps: 50,
    promoZeroFee: false,
    routers: [
      { ...base, snapshot: routerSnapshot() },
      { network: "arbitrum", enabled: true, snapshot: routerSnapshot({ network: "arbitrum", feeBps: 30 }) },
      { network: "bsc", enabled: false, snapshot: null },
    ],
  });
  assert.equal(mismatch.status, "warn");
  assert.match(mismatch.detail, /Arbitrum 30 bps/);
  assert.match(mismatch.detail, /Not compared because the network is off: BNB Chain/);
  assert.match(mismatch.fix ?? "", /setFeeBps/);
  const unreadable = evaluateFeeAgainstRouters({
    configuredFeeBps: 50,
    promoZeroFee: false,
    routers: [{ ...base, snapshot: null }],
  });
  assert.equal(unreadable.status, "warn");
  assert.equal(
    evaluateFeeAgainstRouters({
      configuredFeeBps: 50,
      promoZeroFee: false,
      routers: [{ ...base, snapshot: routerSnapshot({ state: "not_set" }) }],
    }).status,
    "info"
  );
  assert.match(
    evaluateFeeAgainstRouters({ configuredFeeBps: 50, promoZeroFee: true, routers: [{ ...base, snapshot: routerSnapshot() }] }).detail,
    /zero-fee promotion is on/
  );
});

test("router contract states and their consequences", () => {
  const wallet = "0x1111111111111111111111111111111111111111";
  assert.equal(evaluateRouter(routerSnapshot(), wallet).status, "ok");
  assert.match(evaluateRouter(routerSnapshot(), wallet).detail, /PayvifyRouter version 2 at 0x4444\.\.\.4444, fee 50 bps \(0\.50%\)/);
  assert.equal(evaluateRouter(routerSnapshot({ state: "not_set", address: "" }), wallet).status, "warn");
  assert.equal(evaluateRouter(routerSnapshot({ state: "invalid", address: "0x12" }), wallet).status, "fail");
  assert.equal(evaluateRouter(routerSnapshot({ state: "no_code" }), wallet).status, "fail");
  assert.equal(evaluateRouter(routerSnapshot({ state: "not_router" }), wallet).status, "fail");
  const unreadable = evaluateRouter(routerSnapshot({ state: "unreadable", error: "Alchemy timed out" }), wallet);
  assert.equal(unreadable.status, "warn");
  assert.match(unreadable.detail, /Alchemy timed out/);

  const otherTreasury = evaluateRouter(routerSnapshot({ treasuryWallet: "0x9999999999999999999999999999999999999999" }), wallet);
  assert.equal(otherTreasury.status, "warn");
  assert.match(otherTreasury.detail, /end up in different wallets/);
  assert.match(otherTreasury.fix ?? "", /setTreasuryWallet/);
  // With the placeholder fee wallet the fee wallet check reports it; no second warning here.
  assert.equal(
    evaluateRouter(routerSnapshot({ treasuryWallet: "0x9999999999999999999999999999999999999999" }), SEED_PLACEHOLDER_EVM_TREASURY).status,
    "ok"
  );
  const v1 = evaluateRouter(routerSnapshot({ version: "1" }), wallet);
  assert.equal(v1.status, "warn");
  assert.match(v1.detail, /version 1/);
  for (const outcome of [v1, otherTreasury, unreadable]) assert.doesNotMatch(outcome.detail, /audited/i);
});

test("the router's token list: a refused USDC or USDT fails while the router is used", () => {
  assert.equal(evaluateRouterTokens(routerSnapshot(), true).status, "ok");
  const refusedUsdt = routerSnapshot({
    tokens: [
      { symbol: "USDC", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", whitelisted: true },
      { symbol: "USDT", address: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2", whitelisted: false },
    ],
  });
  const inUse = evaluateRouterTokens(refusedUsdt, true);
  assert.equal(inUse.status, "fail");
  assert.match(inUse.detail, /USDT not accepted/);
  assert.match(inUse.detail, /payments revert/);
  assert.match(inUse.fix ?? "", /setTokenWhitelist\(token, true\).*USDT \(0xfde4\.\.\.9bb2\)/);
  assert.equal(evaluateRouterTokens(refusedUsdt, false).status, "warn");
  const eurc = evaluateRouterTokens(
    routerSnapshot({
      tokens: [
        { symbol: "USDC", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", whitelisted: true },
        { symbol: "EURC", address: "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42", whitelisted: false },
      ],
    }),
    true
  );
  assert.equal(eurc.status, "warn");
  assert.match(eurc.detail, /EURC invoices are paid straight to the merchant/);
  assert.equal(
    evaluateRouterTokens(
      routerSnapshot({ tokens: [{ symbol: "USDC", address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913", whitelisted: null }] }),
      true
    ).status,
    "warn"
  );
  assert.equal(evaluateRouterTokens(routerSnapshot({ state: "no_code" }), true).status, "info");
  assert.equal(evaluateRouterTokens(routerSnapshot({ state: "not_set" }), true).status, "info");
});

// ---------------------------------------------------------------------------
// Networks
// ---------------------------------------------------------------------------

test("network status: on, off, coins switched off, every coin off, own limits", () => {
  const runtime = snapshotOf({
    enabled_chains_json: JSON.stringify(["base", "bitcoin"]),
    disabled_rails_json: JSON.stringify(["base:EURC"]),
    rail_limits_json: JSON.stringify({ "bitcoin:BTC": { minUsd: 10, maxUsd: 50000 } }),
    chain_enabled_tron: "true",
  }).runtime;
  const base = evaluateNetworkStatus("base", runtime);
  assert.equal(base.status, "ok");
  assert.match(base.detail, /Coins taken: USDC, USDT, ETH\. Switched off: EURC\./);
  assert.match(evaluateNetworkStatus("bitcoin", runtime).detail, /Own limits: BTC \$10\.00 to \$50,000\.00/);
  assert.equal(evaluateNetworkStatus("polygon", runtime).status, "info");
  const allOff = snapshotOf({ disabled_rails_json: JSON.stringify(["tron:USDT", "tron:TRX"]) }).runtime;
  assert.equal(evaluateNetworkStatus("tron", allOff).status, "warn");
});

test("fee wallets: placeholder fails on EVM, Solana warns, the others are optional", () => {
  const snap = snapshotOf();
  assert.equal(evaluateFeeWallet("base", snap).status, "ok");
  assert.match(evaluateFeeWallet("base", snap).detail, /saved in Wallets & Contracts/);
  const polygon = evaluateFeeWallet("polygon", snap);
  assert.equal(polygon.status, "fail");
  assert.match(polygon.detail, /seed placeholder/);
  assert.equal(evaluateFeeWallet("solana", snap).status, "warn");
  assert.equal(evaluateFeeWallet("bitcoin", snap).status, "info");
  assert.equal(evaluateFeeWallet("litecoin", snap).status, "info");
  assert.equal(evaluateFeeWallet("dogecoin", snap).status, "info");
  assert.equal(evaluateFeeWallet("tron", snap).status, "info");

  const atomic = snapshotOf({ btc_fee_mode: "atomic_multi_output" });
  assert.equal(evaluateFeeWallet("bitcoin", atomic).status, "warn");

  const solana = snapshotOf({ treasury_solana_address: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" });
  assert.equal(evaluateFeeWallet("solana", solana).status, "ok");
  const badSolana = evaluateFeeWallet("solana", snapshotOf({ treasury_solana_address: "not-an-address" }));
  assert.equal(badSolana.status, "warn");
  assert.match(badSolana.detail, /is not a valid Solana address, so it is ignored/);

  process.env.TREASURY_WALLET_POLYGON = "0x6666666666666666666666666666666666666666";
  try {
    const fromEnv = evaluateFeeWallet("polygon", snapshotOf());
    assert.equal(fromEnv.status, "ok");
    assert.match(fromEnv.detail, /from the TREASURY_WALLET_POLYGON environment variable/);
    assert.ok(!fromEnv.detail.includes("0x6666666666666666666666666666666666666666"), "the address is shortened");
  } finally {
    delete process.env.TREASURY_WALLET_POLYGON;
  }
});

test("problems of a network that is off become information", () => {
  const fail = { status: "fail" as const, detail: "Broken.", fix: "Fix it." };
  assert.deepEqual(downgradeWhenNetworkOff(fail, true, "Base"), fail);
  const off = downgradeWhenNetworkOff(fail, false, "Base");
  assert.equal(off.status, "info");
  assert.match(off.detail, /^Base is off, so this does not affect payments now\. Broken\.$/);
  assert.equal(off.fix, "Fix it.");
  const ok = { status: "ok" as const, detail: "Fine." };
  assert.deepEqual(downgradeWhenNetworkOff(ok, false, "Base"), ok);
});

test("confirmations below a network's recommendation warn", () => {
  const runtime = snapshotOf({ confirmations_polygon: "1" }).runtime;
  const polygon = evaluateConfirmations("polygon", runtime);
  assert.equal(polygon.status, "warn");
  assert.match(polygon.detail, /fewer than the recommended 3/);
  assert.equal(evaluateConfirmations("base", runtime).status, "ok");
  assert.match(evaluateConfirmations("bitcoin", runtime).detail, /about 10 min/);
  assert.match(evaluateConfirmations("tron", runtime).detail, /solidified/);
});

// ---------------------------------------------------------------------------
// RPC endpoints
// ---------------------------------------------------------------------------

test("probe targets: saved endpoints first, then settings and environment, then the public default; never a URL in a label", () => {
  const targets = selectProbeTargets("base", [
    { id: null, label: "Env Fallback (BASE_RPC_URL)", url: "https://base.example.com/v2/KEY123456789", inCooldown: false },
    { id: "rpc_1", label: "Alchemy https://base-mainnet.g.alchemy.com/v2/abcdefgh12345678", url: "https://base-mainnet.g.alchemy.com/v2/abcdefgh12345678", inCooldown: false },
    { id: "rpc_2", label: "QuickNode", url: "https://quick.example.com/token/", inCooldown: true },
    { id: null, label: "Public Network Fallback", url: "https://base-rpc.publicnode.com", inCooldown: false },
    { id: null, label: "Public Network Fallback", url: "https://mainnet.base.org", inCooldown: false },
    { id: "rpc_3", label: "Duplicate", url: "https://base-mainnet.g.alchemy.com/v2/abcdefgh12345678/", inCooldown: false },
  ]);
  assert.deepEqual(
    targets.map((t) => [t.kind, t.label]),
    [
      ["saved", "Alchemy base-mainnet.g.alchemy.com (path hidden)"],
      ["saved", "QuickNode"],
      ["env", "Environment BASE_RPC_URL"],
      ["public", "Public default mainnet.base.org"],
    ]
  );
  assert.equal(targets[1].inCooldown, true);
  for (const t of targets) assert.doesNotMatch(t.label, /https?:\/\/|abcdefgh12345678|KEY123456789/);

  const solana = selectProbeTargets("solana", [
    { id: null, label: "Admin Setting (solana_rpc_primary)", url: "https://sol.example.com/abc", inCooldown: false },
  ]);
  assert.deepEqual(solana.map((t) => t.label), ["Setting solana_rpc_primary", "Public default api.mainnet-beta.solana.com"]);

  const many = selectProbeTargets(
    "polygon",
    Array.from({ length: 9 }, (_, i) => ({ id: `r${i}`, label: `E${i}`, url: `https://p${i}.example.com`, inCooldown: false }))
  );
  assert.equal(many.length, 6);
  assert.equal(many[5].kind, "public", "the public default always has a place");
  assert.deepEqual(selectProbeTargets("tron", []).map((t) => t.label), ["Public default tron-rpc.publicnode.com"]);
});

test("endpoint probes: answers, failures, the wrong chain, lag and public-only setups", () => {
  const ok = summarizeEndpointProbes("base", [
    probe(),
    probe({ label: "Public default mainnet.base.org", kind: "public", latencyMs: 210, height: 999_998 }),
  ]);
  assert.equal(ok.status, "ok");
  assert.match(ok.detail, /^2 of 2 endpoints answered\. Alchemy: 120 ms, block 1,000,000\. Public default mainnet\.base\.org: 210 ms, block 999,998, 2 blocks behind/);
  assert.match(ok.detail, /Largest gap between endpoints: 2 blocks\./);

  const publicOnly = summarizeEndpointProbes("base", [probe({ label: "Public default mainnet.base.org", kind: "public" })]);
  assert.equal(publicOnly.status, "warn");
  assert.match(publicOnly.detail, /Only the public default is used/);
  assert.equal(
    summarizeEndpointProbes("bitcoin", [probe({ label: "Public default mempool.space", kind: "public", height: 978_000 })]).status,
    "ok",
    "UTXO chains are served by public APIs by design"
  );

  const none = summarizeEndpointProbes("tron", [probe({ ok: false, height: null, latencyMs: null, error: "timed out" })]);
  assert.equal(none.status, "fail");
  assert.match(none.detail, /cannot be verified now/);

  const wrong = summarizeEndpointProbes("base", [
    probe({ label: "Polygon URL", wrongChain: "chain ID 137 instead of 8453" }),
    probe({ label: "Dead", ok: false, height: null, latencyMs: null, error: "HTTP 503" }),
    probe({ label: "Public default mainnet.base.org", kind: "public" }),
  ]);
  assert.equal(wrong.status, "fail");
  assert.match(wrong.detail, /^1 of 3 endpoints gave a usable answer\./);
  assert.match(wrong.detail, /Polygon URL: answers for chain ID 137 instead of 8453\./);
  assert.match(wrong.fix ?? "", /answers for another chain/);
  assert.match(wrong.fix ?? "", /did not answer/, "the dead endpoint still gets its fix");

  const lagging = summarizeEndpointProbes("bitcoin", [
    probe({ label: "A", height: 978_000 }),
    probe({ label: "B", height: 977_990 }),
  ]);
  assert.equal(lagging.status, "warn");
  assert.match(lagging.detail, /B is more than 3 blocks behind/);

  const slow = summarizeEndpointProbes("bitcoin", [probe({ latencyMs: 3_500 })]);
  assert.equal(slow.status, "warn");
  assert.match(slow.detail, /Even the fastest endpoint took 3\.5 s/);

  const solana = summarizeEndpointProbes("solana", [probe({ height: 475_000_000 }), probe({ label: "B", height: 474_999_990 })]);
  assert.match(solana.detail, /slot 475,000,000/);
  assert.match(solana.detail, /10 slots behind/);

  const unusable = summarizeEndpointProbes("base", [probe()], { unusableSaved: ["Old Infura"], disabledSaved: 2 });
  assert.equal(unusable.status, "warn");
  assert.match(unusable.detail, /2 saved endpoints are switched off/);
  assert.match(unusable.detail, /\(Old Infura\)/);

  const noList = summarizeEndpointProbes("base", [probe({ label: "Public default mainnet.base.org", kind: "public" })], {
    candidatesError: "database timeout",
  });
  assert.equal(noList.status, "warn");
  assert.match(noList.detail, /could not be loaded \(database timeout\)/);

  assert.equal(summarizeEndpointProbes("base", []).status, "fail");
});

// ---------------------------------------------------------------------------
// Prices and gas
// ---------------------------------------------------------------------------

test("prices: fresh, stale, missing, and coins no enabled network offers", () => {
  const fresh = evaluatePrice({ coin: "BTC", price: 97123.45, ageMs: 3_000, error: null, usedOn: ["Bitcoin"] });
  assert.equal(fresh.status, "ok");
  assert.equal(fresh.detail, "$97,123.45, fetched just now. Used for BTC on Bitcoin.");
  const stale = evaluatePrice({ coin: "ETH", price: 3400, ageMs: 4 * MIN, error: null, usedOn: ["Base", "Arbitrum"] });
  assert.equal(stale.status, "warn");
  assert.match(stale.detail, /from 4 min ago/);
  assert.match(stale.detail, /Used for ETH on Base and Arbitrum/);
  const missing = evaluatePrice({ coin: "DOGE", price: null, ageMs: null, error: "Live DOGE/USD price is temporarily unavailable.", usedOn: ["Dogecoin"] });
  assert.equal(missing.status, "fail");
  assert.match(missing.detail, /new invoices in DOGE are refused/);
  const unused = evaluatePrice({ coin: "DOGE", price: null, ageMs: null, error: null, usedOn: [] });
  assert.equal(unused.status, "info");
  assert.match(evaluatePrice({ coin: "DOGE", price: 0.12, ageMs: 0, error: null, usedOn: [] }).detail, /Not offered on any enabled network now/);

  assert.equal(evaluateEurUsd({ rate: 1.0832, ageMs: 5_000, error: null }).status, "ok");
  assert.match(evaluateEurUsd({ rate: 1.0832, ageMs: 5_000, error: null }).detail, /1 EUR = 1\.0832 USD/);
  assert.equal(evaluateEurUsd({ rate: null, ageMs: null, error: null }).status, "fail");
  assert.equal(evaluateDisplayRates(null, Date.now()).status, "warn");
  assert.equal(evaluateDisplayRates({ currencies: 12, fetchedAtMs: Date.now() - 2 * MIN }, Date.now()).status, "ok");
});

test("gas wallets: normal, low, empty and unreadable", () => {
  const base = { network: "base" as const, error: null, normalMin: "0.0008", lowMin: "0.0001", symbol: "ETH" };
  assert.equal(evaluateDeployerGas({ ...base, balanceWei: 2n * 10n ** 15n }).status, "ok");
  const low = evaluateDeployerGas({ ...base, balanceWei: 5n * 10n ** 14n });
  assert.equal(low.status, "warn");
  assert.match(low.detail, /^0\.0005 ETH: low/);
  assert.match(evaluateDeployerGas({ ...base, balanceWei: 0n }).detail, /^0 ETH: empty/);
  assert.equal(evaluateDeployerGas({ ...base, balanceWei: null, error: "Alchemy timed out" }).status, "warn");
  assert.equal(evaluateSolanaGas({ lamports: 25_000_000n, error: null }).status, "ok");
  assert.equal(evaluateSolanaGas({ lamports: 5_000_000n, error: null }).status, "warn");
  assert.equal(evaluateSolanaGas({ lamports: null, error: "timed out" }).status, "warn");
});

// ---------------------------------------------------------------------------
// Background jobs
// ---------------------------------------------------------------------------

test("cron results are summarised from the C4 JSON, defensively", () => {
  const full = summarizeCronResult(
    JSON.stringify({
      ok: true,
      expiredInvoices: 2,
      paymentSweep: { checked: 14, settled: 1 },
      webhookRetries: { attempted: 3, succeeded: 2 },
      durationMs: 12_345,
    })
  );
  assert.equal(full.ok, true);
  assert.equal(full.summary, "2 invoices expired; 14 checked, 1 settled; 3 webhook retries, 2 delivered");
  assert.equal(full.durationMs, 12_345);
  const failed = summarizeCronResult(
    JSON.stringify({ ok: false, errors: ["expire: connection reset by https://db.example.com/x?key=abc", "b", "c", "d"], truncated: true })
  );
  assert.equal(failed.ok, false);
  assert.equal(failed.errors.length, 3);
  assert.equal(failed.errors[0], "expire: connection reset by db.example.com (path hidden)");
  assert.equal(failed.truncated, true);
  assert.equal(summarizeCronResult(JSON.stringify({ ok: false, error: "boom" })).errors[0], "boom");
  assert.equal(summarizeCronResult("{not json").ok, null);
  assert.equal(summarizeCronResult("[1,2]").summary, "the recorded result could not be read");
  assert.equal(summarizeCronResult(undefined).summary, "");
  assert.equal(summarizeCronResult(JSON.stringify({ ok: true, skipped: "Another payment sweep is running." })).skipped, "Another payment sweep is running.");
});

test("background jobs: age, recorded errors, the lease and CRON_SECRET", () => {
  const now = Date.parse("2026-11-30T14:00:00.000Z");
  const base = { nowMs: now, cronSecretSet: true, strictEnv: true };
  const fresh = evaluateCronRun({
    ...base,
    kind: "sweep",
    lastRunAt: new Date(now - 7 * MIN).toISOString(),
    lastResult: JSON.stringify({ ok: true, expiredInvoices: 0, durationMs: 9_000 }),
  });
  assert.equal(fresh.status, "ok");
  assert.match(fresh.detail, /^Last run 7 min ago \(2026-11-30 13:53:00 UTC\), took 9\.0 s\./);
  assert.equal(fresh.fix, undefined);

  const late = evaluateCronRun({ ...base, kind: "sweep", lastRunAt: new Date(now - 50 * MIN).toISOString(), lastResult: "" });
  assert.equal(late.status, "warn");
  const dead = evaluateCronRun({ ...base, kind: "sweep", lastRunAt: new Date(now - 3 * HOUR).toISOString(), lastResult: "" });
  assert.equal(dead.status, "fail");
  assert.match(dead.detail, /Until it runs/);
  assert.match(dead.fix ?? "", /payment-sweep schedule/);

  const never = evaluateCronRun({ ...base, kind: "sweep", lastRunAt: undefined, lastResult: undefined, cronSecretSet: false });
  assert.equal(never.status, "warn");
  assert.match(never.detail, /No run has been recorded yet/);
  assert.match(never.fix ?? "", /CRON_SECRET is not set/);

  const erroring = evaluateCronRun({
    ...base,
    kind: "sweep",
    lastRunAt: new Date(now - 5 * MIN).toISOString(),
    lastResult: JSON.stringify({ ok: false, errors: ["payment sweep: timeout"] }),
  });
  assert.equal(erroring.status, "warn");
  assert.match(erroring.detail, /with errors\. Errors: payment sweep: timeout\./);
  assert.match(erroring.fix ?? "", /\/api\/cron\/sweep/);

  const running = evaluateCronRun({
    ...base,
    kind: "sweep",
    lastRunAt: new Date(now - 5 * MIN).toISOString(),
    lastResult: "",
    leaseValue: `${new Date(now + 60_000).toISOString()}|abcdef123456`,
  });
  assert.match(running.detail, /A sweep is running right now\./);
  assert.doesNotMatch(running.detail, /abcdef123456/);

  const maintenance = evaluateCronRun({
    ...base,
    kind: "maintenance",
    lastRunAt: new Date(now - 27 * HOUR).toISOString(),
    lastResult: JSON.stringify({ ok: true, lowGasWallets: ["Base Mainnet (8453): 0.00005 ETH (Empty)"] }),
  });
  assert.equal(maintenance.status, "warn");
  assert.match(maintenance.detail, /Low gas reported: Base Mainnet \(8453\): 0\.00005 ETH \(Empty\)\./);
  assert.match(maintenance.detail, /03:00 UTC/);
  assert.equal(
    evaluateCronRun({ ...base, kind: "maintenance", lastRunAt: new Date(now - 20 * HOUR).toISOString(), lastResult: "" }).status,
    "ok"
  );
});

// ---------------------------------------------------------------------------
// Webhooks, invoices, fees
// ---------------------------------------------------------------------------

test("webhook queue and success rates", () => {
  const empty = { waiting: 0, dueNow: 0, overdue: 0, gaveUp: 0, neverSentWaiting: 0, neverSentLate: 0, oldestWaitingAgeMs: null };
  assert.equal(evaluateWebhookQueue(empty).status, "ok");
  const waiting = evaluateWebhookQueue({ ...empty, waiting: 3, dueNow: 1, oldestWaitingAgeMs: 25 * MIN });
  assert.equal(waiting.status, "info");
  assert.match(waiting.detail, /3 deliveries are waiting for the next automatic attempt \(1 due now\); each event gets up to 5 attempts in total\./);
  const stuck = evaluateWebhookQueue({ ...empty, waiting: 2, overdue: 2 });
  assert.equal(stuck.status, "warn");
  assert.match(stuck.detail, /2 retries were due more than 45 minutes ago/);
  assert.equal(evaluateWebhookQueue({ ...empty, neverSentLate: 1, neverSentWaiting: 1 }).status, "warn");
  const gaveUp = evaluateWebhookQueue({ ...empty, gaveUp: 4 });
  assert.equal(gaveUp.status, "info");
  assert.match(gaveUp.detail, /4 events gave up after 5 attempts/);

  assert.equal(evaluateWebhookSuccess({ windowLabel: "last 24 hours", total: 0, succeeded: 0, failures: [] }).status, "info");
  const perfect = evaluateWebhookSuccess({ windowLabel: "last 24 hours", total: 40, succeeded: 40, failures: [] });
  assert.equal(perfect.status, "ok");
  assert.match(perfect.detail, /^100% of 40 deliveries/);
  const poor = evaluateWebhookSuccess({
    windowLabel: "last 7 days",
    total: 150,
    succeeded: 135,
    failures: [
      { http_status: 500, n: 10 },
      { http_status: 0, n: 5 },
    ],
  });
  assert.equal(poor.status, "warn");
  assert.match(poor.detail, /^90\.0% of 150 deliveries in the last 7 days succeeded \(135\)\. Failures: HTTP 500 \(10\), no answer \(5\)\.$/);
  assert.ok(poor.fix);
});

test("invoices: open, stuck in confirming for more than 2 hours, paid in 24 hours", () => {
  assert.equal(evaluateOpenInvoices({ open: 0, pending: 0, confirming: 0, oldestOpenAgeMs: null, overduePending: 0 }).detail, "No invoice is open.");
  const open = evaluateOpenInvoices({ open: 31, pending: 29, confirming: 2, oldestOpenAgeMs: 25 * MIN, overduePending: 3 });
  assert.equal(open.status, "info");
  assert.match(open.detail, /^31 open: 29 pending, 2 confirming\. The oldest was created 25 min ago\. 3 pending invoices are past/);
  const stuck = evaluateConfirmingInvoices({ confirming: 4, stuck: 2, oldestConfirmingAgeMs: 5 * HOUR });
  assert.equal(stuck.status, "warn");
  assert.match(stuck.detail, /2 invoices have been confirming for more than 2 hours \(the oldest for 5 h\)/);
  assert.equal(evaluateConfirmingInvoices({ confirming: 4, stuck: 0, oldestConfirmingAgeMs: 10 * MIN }).status, "ok");
  assert.match(evaluatePaidInvoices({ paid: 12, usd: 1234.56 }).detail, /^12 invoices paid in the last 24 hours, \$1,234\.56 in total/);
  assert.equal(evaluatePaidInvoices({ paid: 0, usd: 0 }).status, "info");
});

test("fee balances at the limit, and the ways to pay one", () => {
  const none = evaluateFeeBalances({ atLimit: 0, owing: 0, outstandingUsd: 0 });
  assert.equal(none.status, "ok");
  assert.equal(none.detail, "No account has reached its fee balance limit. No account owes a fee. The limit is $5.00 for every account.");
  const limited = evaluateFeeBalances({ atLimit: 2, owing: 5, outstandingUsd: 17.5 });
  assert.equal(limited.status, "warn");
  assert.match(limited.detail, /^2 accounts have reached their fee balance limit, so their Bitcoin, .* are paused until they pay\./);
  assert.match(limited.detail, /5 accounts owe \$17\.50 in total\./);
  assert.ok(limited.fix);
  // Each account against its own limit; the platform default is named, and custom limits are counted.
  const one = evaluateFeeBalances({ atLimit: 1, owing: 3, outstandingUsd: 40, defaultLimitUsd: 20, customLimits: 2 });
  assert.match(one.detail, /^1 account has reached its fee balance limit, so its .* until it pays\./);
  assert.match(one.detail, /The limit is \$20\.00 by default; 2 accounts have a limit of their own\.$/);
  assert.match(
    evaluateFeeBalances({ atLimit: 0, owing: 1, outstandingUsd: 3, customLimits: 1 }).detail,
    /The limit is \$5\.00 by default; 1 account has a limit of its own\.$/
  );
  const noOption = evaluateFeePaymentOptions([]);
  assert.equal(noOption.status, "fail");
  assert.ok(noOption.fix);
  assert.match(noOption.detail, /reaches their fee balance limit/);
  const some = evaluateFeePaymentOptions([
    { network: "base", currencies: ["USDC", "USDT"] },
    { network: "tron", currencies: ["USDT"] },
  ]);
  assert.equal(some.status, "ok");
  assert.equal(some.detail, "Fee balances can be paid on Base (USDC, USDT) and TRON (USDT).");
});

test("the fee balance limit setting: the default in force, custom limits, and a saved value that is not used", () => {
  const builtIn = evaluateFeeBalanceLimitSetting({
    saved: "",
    effectiveUsd: 5,
    custom: { count: 0, lowestUsd: null, highestUsd: null },
  });
  assert.equal(builtIn.status, "info");
  assert.equal(
    builtIn.detail,
    "Platform default $5.00 (the built-in default): rails whose fee goes on the balance pause for an account when it owes this much. No account has a limit of its own. Public pages, docs and guides show this value."
  );
  const set = evaluateFeeBalanceLimitSetting({
    saved: "25.00",
    effectiveUsd: 25,
    custom: { count: 3, lowestUsd: 10, highestUsd: 500 },
  });
  assert.equal(set.status, "info");
  assert.match(set.detail, /^Platform default \$25\.00 \(set in Kill-Switches & Fees\)/);
  assert.match(set.detail, /3 accounts have a limit of their own \(from \$10\.00 to \$500\.00\), set on the merchant profile\./);
  // The public text quotes the value in force (the {{fee_limit}} token), never a fixed $5.
  assert.match(set.detail, /\. Public pages, docs and guides show this value\.$/);
  assert.doesNotMatch(set.detail, /describe|\$5\.00/);
  const owner = evaluateFeeBalanceLimitSetting({
    saved: "150.00",
    effectiveUsd: 150,
    custom: { count: 0, lowestUsd: null, highestUsd: null },
  });
  assert.equal(
    owner.detail,
    "Platform default $150.00 (set in Kill-Switches & Fees): rails whose fee goes on the balance pause for an account when it owes this much. No account has a limit of its own. Public pages, docs and guides show this value."
  );
  const single = evaluateFeeBalanceLimitSetting({
    saved: "5",
    effectiveUsd: 5,
    custom: { count: 1, lowestUsd: 40, highestUsd: 40 },
  });
  assert.match(single.detail, /1 account has a limit of its own \(\$40\.00\), set on the merchant profile\. Public pages, docs and guides show this value\.$/);
  // A saved value the runtime cannot use: the fallback applies silently, so it is flagged.
  for (const saved of ["abc", "0.5", "12.345"]) {
    const broken = evaluateFeeBalanceLimitSetting({
      saved,
      effectiveUsd: saved === "0.5" ? 1 : saved === "12.345" ? 12.35 : 5,
      custom: { count: 0, lowestUsd: null, highestUsd: null },
    });
    assert.equal(broken.status, "warn", saved);
    assert.match(broken.detail, /is not a limit from \$1 to \$100,000 in dollars and cents/, saved);
    assert.ok(broken.fix, saved);
  }
  const long = evaluateFeeBalanceLimitSetting({
    saved: "9".repeat(80),
    effectiveUsd: 100000,
    custom: { count: 0, lowestUsd: null, highestUsd: null },
  });
  assert.ok(long.detail.length < 300, "the saved value is cut short in the report");
});

// ---------------------------------------------------------------------------
// Notifications, security, content, plugins
// ---------------------------------------------------------------------------

test("notifications: key presence and source, the admin chat, alert switches", () => {
  const saved = { vault_resend_api_key_enc: encryptAesGcm("re_test_0123456789abcdefghij") };
  const vault = secretSource(saved, "vault_resend_api_key_enc", ["RESEND_API_KEY"], {});
  assert.deepEqual(vault, { source: "vault", undecryptable: false, envName: null });
  const broken = secretSource({ vault_resend_api_key_enc: "aa:bb:cc" }, "vault_resend_api_key_enc", ["RESEND_API_KEY"], {
    RESEND_API_KEY: "re_from_env_value",
  });
  assert.deepEqual(broken, { source: "env", undecryptable: true, envName: "RESEND_API_KEY" });

  const email = evaluateEmailKey({ configured: true, source: vault, fromAddress: "Payvify Support <noreply@payvify.io>" });
  assert.equal(email.status, "ok");
  assert.match(email.detail, /saved in API Vault\)\. Emails are sent from Payvify Support <noreply@payvify\.io>\./);
  assert.ok(!email.detail.includes("re_test_0123456789abcdefghij"));
  assert.equal(evaluateEmailKey({ configured: true, source: broken, fromAddress: "x" }).status, "warn");
  assert.equal(evaluateEmailKey({ configured: false, source: { source: "none", undecryptable: false, envName: null }, fromAddress: "x" }).status, "warn");
  assert.equal(evaluateTelegramBot({ configured: false, source: { source: "none", undecryptable: false, envName: null } }).status, "warn");
  assert.equal(evaluateTelegramBot({ configured: true, source: vault }).status, "ok");

  const noChat = evaluateAdminChat({ chatId: "", fromEnv: false, botConfigured: true });
  assert.equal(noChat.status, "warn");
  assert.equal(noChat.fix, "Link your Telegram chat in API Vault");
  assert.equal(evaluateAdminChat({ chatId: "12345", fromEnv: false, botConfigured: false }).status, "warn");
  assert.equal(evaluateAdminChat({ chatId: "12345", fromEnv: true, botConfigured: true }).status, "ok");

  const alerts = describeAlertSwitches(snapshotOf().runtime.alerts, false);
  assert.equal(alerts.status, "info");
  assert.match(alerts.detail, /Off: every confirmed payment\./);
  assert.match(alerts.detail, /not delivered until a bot token and an admin chat are set/);
});

test("security: your two-factor sign-in, super admin accounts, failed admin sign-ins", () => {
  assert.equal(evaluateAdminTwoFactor(null).status, "warn");
  const off = evaluateAdminTwoFactor({ two_fa_enabled: 0, active_mode: null, totp_enabled: null, unused_codes: 0, total_codes: 0 });
  assert.equal(off.status, "warn");
  assert.match(off.fix ?? "", /Security & 2FA/);
  const totpNoCodes = evaluateAdminTwoFactor({ two_fa_enabled: 0, active_mode: "totp", totp_enabled: 1, unused_codes: 0, total_codes: 10 });
  assert.equal(totpNoCodes.status, "warn");
  const both = evaluateAdminTwoFactor({ two_fa_enabled: 1, active_mode: "both", totp_enabled: 1, unused_codes: "8", total_codes: "10" });
  assert.equal(both.status, "ok");
  assert.equal(both.detail, "On: an authenticator app and Telegram codes. 8 of 10 recovery codes unused.");
  assert.equal(
    evaluateAdminTwoFactor({ two_fa_enabled: 1, active_mode: "none", totp_enabled: 0, unused_codes: 0, total_codes: 0 }).detail,
    "On: Telegram codes."
  );

  assert.equal(evaluateSuperAdmins({ total: 1, withTwoFa: 1 }).detail, "1 active super admin account, with two-factor sign-in.");
  assert.equal(evaluateSuperAdmins({ total: 3, withTwoFa: 2 }).status, "warn");
  assert.equal(evaluateSuperAdmins({ total: 0, withTwoFa: 0 }).status, "warn");

  assert.equal(evaluateFailedAdminLogins({ password: 0, twoFa: 0, pin: 0, unlockTwoFa: 0 }).detail, "None in the last 24 hours.");
  const few = evaluateFailedAdminLogins({ password: 2, twoFa: 1, pin: 0, unlockTwoFa: 0 });
  assert.equal(few.status, "info");
  assert.equal(
    few.detail,
    "3 in the last 24 hours on super admin accounts: 2 wrong passwords or personal keys and 1 wrong two-factor code at sign-in."
  );
  assert.equal(evaluateFailedAdminLogins({ password: 3, twoFa: 0, pin: 2, unlockTwoFa: 1 }).status, "warn");
});

test("content and plugins", () => {
  const now = Date.parse("2026-11-30T12:00:00.000Z");
  const scheduled = evaluateScheduledContent(
    { postsWaiting: 5, postsNext: "2026-12-02T09:00:00.000Z", guidesWaiting: 0, guidesNext: null, undated: 0 },
    now
  );
  assert.equal(scheduled.status, "info");
  assert.equal(
    scheduled.detail,
    "5 articles waiting, next 2026-12-02 (in 45 h); no guide waiting. Each goes live by itself at its date."
  );
  const undated = evaluateScheduledContent({ postsWaiting: 0, postsNext: null, guidesWaiting: 0, guidesNext: null, undated: 2 }, now);
  assert.equal(undated.status, "warn");
  assert.match(undated.detail, /2 scheduled items have no date, so they never go live/);
  assert.match(
    evaluatePublishedContent({ postsLive: 96, guidesLive: 48, postsDraft: 1, guidesDraft: 0 }).detail,
    /^96 articles and 48 guides are live\. Drafts: 1 articles, 0 guides\.$/
  );
  assert.equal(evaluatePluginReleases([]).status, "info");
  const releases = evaluatePluginReleases([
    {
      slug: "woocommerce",
      platform: "WooCommerce",
      name: "Payvify for WooCommerce",
      version: "2.0.0",
      fileName: "payvify-woocommerce.zip",
      downloadPath: "/downloads/payvify-woocommerce.zip",
      sizeBytes: 24_576,
      sha256: "0".repeat(64),
      releasedAt: "2026-11-30",
      requires: [],
      testedUpTo: [],
      changelog: [],
      files: [],
    },
  ]);
  assert.equal(releases.status, "ok");
  assert.equal(releases.detail, "1 release: WooCommerce 2.0.0 (2026-11-30, 24 KB).");
});

test("database evaluations: latency, markers, tables, row counts", () => {
  const latency = evaluateDbLatency([40, 8, 9]);
  assert.equal(latency.status, "ok");
  assert.match(latency.detail, /^Median round trip 9 ms over 3 queries \(fastest 8 ms, slowest 40 ms\)\.$/);
  assert.equal(evaluateDbLatency([300, 400, 500]).status, "warn");
  assert.equal(evaluateDbLatency([]).status, "fail");

  const schemaKeys = ["schema_a_v1", "schema_b_v1"];
  const bootstrapKeys = ["content_seed_v1"];
  assert.equal(evaluateMarkers({ schemaKeys, bootstrapKeys, present: [...schemaKeys, ...bootstrapKeys] }).status, "ok");
  const missingSchema = evaluateMarkers({ schemaKeys, bootstrapKeys, present: ["schema_a_v1", "content_seed_v1"] });
  assert.equal(missingSchema.status, "fail");
  assert.match(missingSchema.detail, /^1 schema change is not recorded: schema_b_v1\./);
  assert.equal(evaluateMarkers({ schemaKeys, bootstrapKeys, present: schemaKeys }).status, "warn");

  assert.equal(evaluateTables({ required: ["users", "invoices"], optional: ["x"], present: ["users", "invoices", "x"] }).status, "ok");
  const missingTable = evaluateTables({ required: ["users", "invoices"], optional: [], present: ["users"] });
  assert.equal(missingTable.status, "fail");
  assert.match(missingTable.detail, /1 table is missing: invoices/);
  assert.match(evaluateTables({ required: ["users"], optional: ["content_corrections_backup"], present: ["users"] }).detail, /created on first use/);

  const rows = describeRowCounts({ users: 12, merchants: 1, invoices: 1204 }, { page_views: 52000 });
  assert.equal(rows.status, "info");
  assert.equal(rows.detail, "12 accounts, 1 store, 1,204 invoices; about 52,000 page views (estimates).");
});

// ---------------------------------------------------------------------------
// The task list
// ---------------------------------------------------------------------------

test("every check has a unique id, a time limit of 3 to 8 seconds, and every category is covered", () => {
  const ctx: SystemCheckContext = {
    env: {},
    adminUserId: "usr_test",
    snapshot: () => Promise.reject(new Error("not used")),
    endpointRows: () => Promise.reject(new Error("not used")),
    candidates: () => Promise.reject(new Error("not used")),
    router: () => Promise.reject(new Error("not used")),
  };
  const tasks = buildSystemCheckTasks(ctx);
  const ids = tasks.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length, "ids are unique");
  for (const t of tasks) {
    assert.ok(t.timeoutMs >= CHECK_TIMEOUT_MIN_MS && t.timeoutMs <= CHECK_TIMEOUT_MAX_MS, `${t.id}: ${t.timeoutMs} ms`);
    assert.ok(t.label.trim().length > 0);
  }
  const categories = new Set(tasks.map((t) => t.category));
  for (const c of SYSTEM_CHECK_CATEGORIES) assert.ok(categories.has(c.id), `category ${c.id} has checks`);
  assert.equal(SYSTEM_CHECK_CATEGORIES.filter((c) => c.id.startsWith("network-")).length, 9);
  for (const network of MAINNET_NETWORKS) {
    for (const suffix of ["status", "fee_wallet", "rpc", "confirmations"]) {
      assert.ok(ids.includes(`${network}.${suffix}`), `${network}.${suffix}`);
    }
    assert.equal(ids.includes(`${network}.router`), isEvmMainnet(network));
    assert.equal(ids.includes(`${network}.router_tokens`), isEvmMainnet(network));
  }
  for (const id of [
    "database.reachable",
    "database.latency",
    "database.markers",
    "database.tables",
    "database.rows",
    "platform.fee_rate",
    "platform.promo",
    "platform.invoice_limits",
    "platform.invoice_window",
    "platform.maintenance",
    "platform.env",
    "platform.testnet",
    "prices.eur_usd",
    "gas.deployer",
    "gas.solana",
    "jobs.sweep",
    "jobs.maintenance",
    "webhooks.retries",
    "webhooks.success_24h",
    "webhooks.success_7d",
    "invoices.open",
    "invoices.confirming",
    "invoices.paid_24h",
    "fees.at_limit",
    "fees.limit_setting",
    "notifications.email",
    "notifications.telegram_bot",
    "notifications.admin_chat",
    "notifications.alerts",
    "security.admin_2fa",
    "security.super_admins",
    "security.failed_logins",
    "content.scheduled",
    "content.published",
    "plugins.releases",
  ]) {
    assert.ok(ids.includes(id), id);
  }
  for (const coin of ["SOL", "BTC", "ETH", "POL", "BNB", "LTC", "DOGE", "TRX"]) assert.ok(ids.includes(`prices.${coin}`));
});

// ---------------------------------------------------------------------------
// Lists kept in step with the code they mirror
// ---------------------------------------------------------------------------

test("the schema markers match db.ts MARKED_SCHEMA_MIGRATIONS", () => {
  const source = read("src/lib/db.ts");
  const start = source.indexOf("const MARKED_SCHEMA_MIGRATIONS");
  assert.ok(start > 0, "MARKED_SCHEMA_MIGRATIONS exists in db.ts");
  const block = source.slice(start, source.indexOf("];", start));
  const keys = [...block.matchAll(/key:\s*"([a-z0-9_]+)"/g)].map((m) => m[1]);
  assert.ok(keys.length >= 10);
  assert.deepEqual([...LOCAL_SCHEMA_MARKER_KEYS].sort(), [...keys].sort(), "update LOCAL_SCHEMA_MARKER_KEYS");
  assert.deepEqual([...expectedSchemaMarkerKeys()].sort(), [...keys].sort());
  // The fast-path probe of runBootstrap waits for these two seeded keys as well.
  for (const key of ["affiliate_enabled", "sprint9_schema_v1"]) {
    assert.match(source, new RegExp(`key = '${key}'`));
    assert.ok(BOOTSTRAP_MARKER_KEYS.includes(key));
  }
});

test("the expected tables are exactly the tables db.ts creates", () => {
  const created = new Set(
    [...read("src/lib/db.ts").matchAll(/CREATE TABLE IF NOT EXISTS (\w+)/g)].map((m) => m[1])
  );
  assert.deepEqual([...created].sort(), [...EXPECTED_TABLES, ...OPTIONAL_TABLES].sort());
});

test("the public RPC fallbacks match rpc-manager.ts PUBLIC_FALLBACK_URLS", () => {
  const source = read("src/lib/rpc-manager.ts");
  const start = source.indexOf("const PUBLIC_FALLBACK_URLS");
  assert.ok(start > 0);
  const block = source.slice(start, source.indexOf("};", start));
  for (const network of MAINNET_NETWORKS) {
    const entry = new RegExp(`\\n\\s*${network}:\\s*\\[([^\\]]*)\\]`).exec(block);
    assert.ok(entry, `${network} in PUBLIC_FALLBACK_URLS`);
    const urls = [...entry[1].matchAll(/"(https:\/\/[^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual([...PUBLIC_RPC_FALLBACKS[network]], urls, network);
  }
});

test("contract C4 keys, the sweep lease and the network lists agree with their sources", () => {
  assert.deepEqual(CRON_SETTING_KEYS.sweep, cronRunSettingKeys("sweep"));
  assert.deepEqual(CRON_SETTING_KEYS.maintenance, cronRunSettingKeys("maintenance"));
  assert.equal(SWEEP_LEASE_SETTING_KEY, SWEEP_LEASE_KEY);
  assert.deepEqual([...MAINNET_NETWORKS], [...CUSTOMER_RAIL_NETWORKS]);
  assert.deepEqual([...EVM_MAINNETS], DEPLOYER_EVM_MAINNETS_META.map((m) => m.key));
});

// ---------------------------------------------------------------------------
// The route and the files
// ---------------------------------------------------------------------------

test("GET /api/admin/system-check is super admin only, rate limited to 6 a minute and audited", () => {
  const source = read("src/app/api/admin/system-check/route.ts");
  assert.match(source, /export async function GET\(/);
  assert.match(source, /await verifySuperAdminRequest\(\)/);
  assert.match(source, /if \(!guard\.authorized\) return guard\.response;/);
  assert.match(source, /const RUNS_PER_MINUTE = 6;/);
  assert.match(source, /checkRateLimit\(`admin_system_check:\$\{guard\.auth\.user\.id\}`, RUNS_PER_MINUTE, 60_000\)/);
  assert.match(source, /status: 429/);
  assert.match(source, /export const maxDuration = 60;/);
  assert.match(source, /action: "RUN_SYSTEM_CHECK"/);
  assert.match(source, /no-store/);
  // The guard runs before anything else is done.
  assert.ok(source.indexOf("verifySuperAdminRequest()") < source.indexOf("checkRateLimit("));
  assert.ok(source.indexOf("checkRateLimit(") < source.indexOf("runSystemCheck("));
});

test("the system check reads only: no write statement, no recording RPC helper", () => {
  const source = read("src/lib/system-check.ts");
  const code = source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  assert.doesNotMatch(
    code,
    /\b(INSERT\s+INTO\s|UPDATE\s+\w+\s+SET\s|DELETE\s+FROM\s|TRUNCATE\s+(TABLE\s+)?\w|ALTER\s+TABLE\s|CREATE\s+(UNIQUE\s+)?(TABLE|INDEX)\s|DROP\s+(TABLE|INDEX|COLUMN)\s|SELECT[^`"]*\bFOR\s+UPDATE\b)/i
  );
  assert.doesNotMatch(code, /\b(withRpcFailover|withEndpointUrlFailover|testSingleRpcEndpoint|testAllRpcEndpoints|setSystemSetting|logSecurityEvent|logAdminAudit|execute|rawExecute)\s*\(/);
  assert.doesNotMatch(code, /\b(getRuntimeConfig|ensureDatabaseReady|getPlatformSettings)\s*\(/, "configuration is built from read-only reads");
  assert.match(code, /BEGIN READ ONLY/);
  assert.match(code, /ROLLBACK/);
});

test("no emoji in the system check files", () => {
  const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}\u{FE0F}]/u;
  for (const file of [
    "src/lib/system-check.ts",
    "src/app/api/admin/system-check/route.ts",
    "src/components/AdminSystemCheckClient.tsx",
  ]) {
    assert.doesNotMatch(read(file), emoji, file);
  }
});

// ---------------------------------------------------------------------------
// The tab
// ---------------------------------------------------------------------------

test("the tab shows the summary, grouped results with status pills and fix lines, and its actions", () => {
  const report = buildSystemCheckReport({
    results: sampleResults(),
    startedAtMs: Date.parse("2026-11-30T14:05:00.000Z"),
    finishedAtMs: Date.parse("2026-11-30T14:05:07.400Z"),
    environment: "production",
  });
  const html = renderToStaticMarkup(
    createElement(SystemCheckReportView, {
      report,
      running: false,
      error: null,
      nowMs: Date.parse("2026-11-30T14:07:07.400Z"),
    })
  );
  for (const tour of [
    'data-tour="admin-system-check"',
    'data-tour="admin-system-check-run"',
    'data-tour="admin-system-check-copy"',
    'data-tour="admin-system-check-summary"',
    'data-tour="admin-system-check-results"',
  ]) {
    assert.ok(html.includes(tour), tour);
  }
  assert.match(html, /System check/);
  assert.match(html, /Run again/);
  assert.match(html, /Copy report/);
  assert.match(html, /Some checks failed/);
  assert.match(html, /\(2 min ago\)/);
  assert.match(html, /took 7\.4 s/);
  for (const label of ["Database", "Base", "Background jobs", "Content", "Payment sweep", "RPC endpoints"]) {
    assert.ok(html.includes(label), label);
  }
  for (const pill of [">Failed<", ">Warning<", ">OK<", ">Info<"]) assert.ok(html.includes(pill), pill);
  assert.match(html, /Fix: <\/span>Check the schedule\./);
  assert.match(html, /aria-expanded="true"/, "groups with problems start open");
  assert.match(html, /aria-expanded="false"/, "healthy groups start closed");
  assert.match(html, /Needs attention \(2\)/);
  assert.match(html, /All checks \(5\)/);
  assert.doesNotMatch(html, /undefined|NaN/);
});

test("before the first result the tab shows the run in progress, and errors are announced", () => {
  const first = renderToStaticMarkup(createElement(AdminSystemCheckClient));
  assert.match(first, /Running the checks/);
  assert.match(first, /<button[^>]*data-tour="admin-system-check-run"[^>]*disabled=""/);
  assert.match(first, /<button[^>]*data-tour="admin-system-check-copy"[^>]*disabled=""/);
  assert.match(first, /role="status"/);

  const failed = renderToStaticMarkup(
    createElement(SystemCheckReportView, {
      report: null,
      running: false,
      error: "The system check can run 6 times a minute. Wait 40 seconds and run it again.",
      nowMs: null,
    })
  );
  assert.match(failed, /role="alert"[^>]*>The system check can run 6 times a minute/);
});
