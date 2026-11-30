import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { isAuthorizedCronRequest } from "../src/app/api/cron/_lib/auth";
import {
  CRON_RESULT_MAX_CHARS,
  cronRunSettingKeys,
  parseCronRunTime,
  serializeCronResult,
} from "../src/app/api/cron/_lib/run-record";
import {
  MAINTENANCE_SWEEP_TIMINGS,
  SWEEP_MAX_INVOICES,
  SWEEP_ROUTE_TIMINGS,
  WEBHOOK_RETRIES_PER_RUN,
  sweepTimingsFit,
} from "../src/app/api/cron/_lib/payment-sweep";
import { SWEEP_LEASE_TTL_MS } from "../src/app/api/cron/_lib/lease";

const ROOT = typeof __dirname === "string" ? path.resolve(__dirname, "..") : process.cwd();
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

interface VercelConfig {
  functions?: Record<string, { maxDuration?: number }>;
  crons?: Array<{ path: string; schedule: string }>;
  schedules?: Record<
    string,
    { schedule: string; path?: string; function?: string; topic?: string; requestMethod?: string; jitter?: number }
  >;
}

const vercel = JSON.parse(read("vercel.json")) as VercelConfig;

/** The route file that serves an app path such as /api/cron/sweep. */
function routeFileFor(urlPath: string): string {
  return path.join("src", "app", ...urlPath.split("/").filter(Boolean), "route.ts");
}

/** Minutes of the hour a five-field cron expression runs at (minute field only). */
function minutesOf(minuteField: string): number[] {
  const out = new Set<number>();
  for (const part of minuteField.split(",")) {
    const [range, stepText] = part.split("/");
    const step = stepText ? Number(stepText) : 1;
    const [from, to] =
      range === "*" ? [0, 59] : range.includes("-") ? range.split("-").map(Number) : [Number(range), stepText ? 59 : Number(range)];
    for (let m = from; m <= to; m += step) out.add(m);
  }
  return [...out].sort((a, b) => a - b);
}

test("vercel.json runs the payment sweep every 15 minutes with GET on an existing route", () => {
  const entry = vercel.schedules?.["payment-sweep"];
  assert.ok(entry, "schedules.payment-sweep is declared");
  assert.equal(entry.schedule, "*/15 * * * *");
  assert.equal(entry.path, "/api/cron/sweep");
  assert.equal(entry.requestMethod, "GET", "path schedules default to POST; the route serves GET");
  // Exactly one target.
  assert.equal([entry.path, entry.function, entry.topic].filter(Boolean).length, 1);
  // Hobby: the jitter is always 15 minutes; a smaller value would be refused.
  assert.ok(entry.jitter === undefined || entry.jitter === 15);

  for (const [name, schedule] of Object.entries(vercel.schedules ?? {})) {
    assert.match(name, /^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/, "a valid schedule name");
    const fields = schedule.schedule.trim().split(/\s+/);
    assert.equal(fields.length, 5, "five-field cron");
    for (const field of fields) assert.match(field, /^[0-9*,\/-]+$/);
    const minutes = minutesOf(fields[0]);
    const gaps = minutes.map((m, i) => (i === 0 ? m + 60 - minutes[minutes.length - 1] : m - minutes[i - 1]));
    assert.ok(Math.min(...gaps) >= 15, "never more often than every 15 minutes (Hobby)");
  }
  assert.deepEqual(minutesOf("*/15"), [0, 15, 30, 45]);

  const file = routeFileFor(entry.path);
  assert.ok(existsSync(path.join(ROOT, file)), `${file} exists`);
  const source = read(file);
  assert.match(source, /export async function GET\(/);
  assert.match(source, /export const maxDuration = 60;/);
  assert.equal(vercel.functions?.["src/app/api/cron/sweep/route.ts"]?.maxDuration, 60);
});

test("the daily maintenance cron is kept and its route exists", () => {
  const daily = (vercel.crons ?? []).find((c) => c.path === "/api/cron/maintenance");
  assert.ok(daily, "crons keeps /api/cron/maintenance");
  assert.equal(daily.schedule, "0 3 * * *");
  const file = routeFileFor(daily.path);
  assert.ok(existsSync(path.join(ROOT, file)));
  assert.match(read(file), /export async function GET\(/);
  assert.equal(vercel.functions?.["src/app/api/cron/maintenance/route.ts"]?.maxDuration, 60);
  // The sweep path is not also a legacy cron (it would run twice).
  assert.equal((vercel.crons ?? []).some((c) => c.path === "/api/cron/sweep"), false);
});

test("both cron routes use the shared bearer check and nothing of their own", () => {
  for (const file of ["src/app/api/cron/sweep/route.ts", "src/app/api/cron/maintenance/route.ts"]) {
    const source = read(file);
    assert.match(source, /import \{[^}]*isAuthorizedCronRequest[^}]*\} from "\.\.\/_lib\/auth";/, file);
    assert.match(source, /if \(!isAuthorizedCronRequest\(request\)\)/, file);
    assert.doesNotMatch(source, /function isAuthorizedCronRequest/, file);
    assert.doesNotMatch(source, /CRON_SECRET/, file);
    assert.doesNotMatch(source, /x-vercel-cron/i, file);
  }
  // The 15-minute sweep sends no operator alert (it would repeat all day).
  const sweep = read("src/app/api/cron/sweep/route.ts") + read("src/app/api/cron/_lib/payment-sweep.ts");
  assert.doesNotMatch(sweep, /sendAdminTelegramAlert|inspectDeployerGasBalances/);
  assert.match(read("src/app/api/cron/maintenance/route.ts"), /inspectDeployerGasBalances/);
});

test("the bearer check accepts only the exact secret, and nothing without one in production", () => {
  const request = (authorization?: string) =>
    new Request("https://payvify.io/api/cron/sweep", {
      headers: authorization === undefined ? {} : { authorization },
    });
  const prod = { CRON_SECRET: "s3cr3t-value-of-32-characters-long", NODE_ENV: "production" };
  assert.equal(isAuthorizedCronRequest(request(`Bearer ${prod.CRON_SECRET}`), prod), true);
  assert.equal(isAuthorizedCronRequest(request(`  Bearer ${prod.CRON_SECRET}  `), prod), true);
  assert.equal(isAuthorizedCronRequest(request(`Bearer ${prod.CRON_SECRET}x`), prod), false);
  assert.equal(isAuthorizedCronRequest(request(`bearer ${prod.CRON_SECRET}`), prod), false);
  assert.equal(isAuthorizedCronRequest(request(prod.CRON_SECRET), prod), false);
  assert.equal(isAuthorizedCronRequest(request(), prod), false);
  // The scheduler's own headers prove nothing.
  const forged = new Request("https://payvify.io/api/cron/sweep", {
    headers: { "x-vercel-cron": "1", "user-agent": "vercel-cron/1.0" },
  });
  assert.equal(isAuthorizedCronRequest(forged, prod), false);
  // No secret: closed in production, open for local development.
  assert.equal(isAuthorizedCronRequest(request(), { NODE_ENV: "production" }), false);
  assert.equal(isAuthorizedCronRequest(request("Bearer "), { NODE_ENV: "production", CRON_SECRET: "  " }), false);
  assert.equal(isAuthorizedCronRequest(request(), { NODE_ENV: "development" }), true);
});

test("each run's steps fit in the 60-second function, and the lease outlives a run", () => {
  assert.equal(sweepTimingsFit(SWEEP_ROUTE_TIMINGS), true);
  assert.equal(sweepTimingsFit(MAINTENANCE_SWEEP_TIMINGS), true);
  // The maintenance leaves time for its own steps after the sweep.
  assert.ok(MAINTENANCE_SWEEP_TIMINGS.retryDrainUntilMs <= 46_000);
  assert.equal(sweepTimingsFit({ ...SWEEP_ROUTE_TIMINGS, retryStopMs: 50_000, retryDrainUntilMs: 54_000 }), false);
  assert.equal(sweepTimingsFit({ ...SWEEP_ROUTE_TIMINGS, sweepDrainUntilMs: 10_000 }), false);
  assert.ok(SWEEP_LEASE_TTL_MS > 60_000);
  assert.equal(SWEEP_MAX_INVOICES, 40);
  assert.equal(WEBHOOK_RETRIES_PER_RUN, 25);
});

test("run records use the contract's keys and stay valid JSON of at most 2000 characters", () => {
  assert.deepEqual(cronRunSettingKeys("sweep"), {
    lastRunAt: "cron_sweep_last_run_at",
    lastResult: "cron_sweep_last_result",
  });
  assert.deepEqual(cronRunSettingKeys("maintenance"), {
    lastRunAt: "cron_maintenance_last_run_at",
    lastResult: "cron_maintenance_last_result",
  });
  assert.equal(CRON_RESULT_MAX_CHARS, 2000);

  const small = { ok: true, startedAt: "2026-11-30T12:00:00.000Z", expiredInvoices: 3 };
  assert.equal(serializeCronResult(small), JSON.stringify(small));

  const huge = {
    ok: false,
    startedAt: "2026-11-30T12:00:00.000Z",
    durationMs: 51_000,
    errors: ["payment sweep: connection reset"],
    paymentSweep: { checked: 40, settled: 1, note: "x".repeat(5000) },
    list: Array.from({ length: 400 }, (_, i) => ({ id: `inv_${i}`, detail: "y".repeat(50) })),
    big: 10n ** 30n,
  };
  const out = serializeCronResult(huge);
  assert.ok(out.length <= 2000, `length ${out.length}`);
  const parsed = JSON.parse(out) as Record<string, unknown>;
  assert.equal(parsed.ok, false);
  assert.equal(parsed.truncated, true);
  assert.equal(parsed.startedAt, huge.startedAt);
  assert.deepEqual(parsed.errors, huge.errors);

  const circular: Record<string, unknown> = { ok: true };
  circular.self = circular;
  const fallback = JSON.parse(serializeCronResult(circular)) as Record<string, unknown>;
  assert.equal(fallback.ok, true);

  assert.ok(serializeCronResult({ ok: true, a: "z".repeat(100) }, 10).length <= 10);
  assert.equal(parseCronRunTime("2026-11-30T12:00:00.000Z"), Date.parse("2026-11-30T12:00:00.000Z"));
  assert.equal(parseCronRunTime(""), null);
  assert.equal(parseCronRunTime("not a date"), null);
});
