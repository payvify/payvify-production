/**
 * Read-only probe of the database harness: opens it, shadows every table,
 * checks every name resolves to the temporary copy, proves a write to a live
 * table is refused, reads the runtime configuration through the wrapped pool,
 * checks the wrapper refuses COMMIT and isolates a failing statement, then
 * rolls back and confirms nothing was left behind. Runs no payment code and
 * makes no network request. The lock watchdog guards it as it guards the
 * database suite, with a 2-minute limit.
 *
 *   PAYVIFY_VERIFY_ALLOW_PROD=1 npx tsx scripts/verify/probe-db.ts
 *
 * Prints counts and table names only, never a setting value.
 */
import { config } from "dotenv";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { HarnessRefusal, openVerifyHarness, rollbackOnExit, type VerifyHarness } from "./db/harness";
import { describeError } from "./lib/sanitize";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));
config({ path: join(ROOT, ".env.local"), quiet: true });

// Any outbound request would be a bug in this probe.
globalThis.fetch = (async () => {
  throw new Error("the probe makes no network request");
}) as typeof fetch;

let failed = 0;
const check = (ok: boolean, label: string) => {
  console.log(`${ok ? "  ok  " : "  FAIL"} ${label}`);
  if (!ok) failed++;
};

async function main() {
  const started = Date.now();
  let harnessRef: VerifyHarness | null = null;
  rollbackOnExit(() => harnessRef);
  const harness = await openVerifyHarness({
    projectRoot: ROOT,
    log: (l) => console.log(`  .. ${l}`),
    statementTimeout: "20s",
    // A probe has no reason to stay open long.
    maxTransactionMs: 2 * 60_000,
  });
  harnessRef = harness;
  try {
    check(harness.shadowed.length > 0, `${harness.shadowed.length} tables shadowed by temporary copies`);
    check(harness.liveWriteProbeCode === "25006", `a write to a live table is refused (SQLSTATE ${harness.liveWriteProbeCode})`);
    check(harness.watchdog.stats.polls >= 1 && !harness.watchdog.tripped, "the lock watchdog watches the transaction from a second connection");
    const resolved = await harness.exec<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM unnest($1::text[]) AS t(name) WHERE (SELECT c.relnamespace = pg_my_temp_schema() FROM pg_class c WHERE c.oid = to_regclass(t.name)) IS TRUE",
      [harness.shadowed]
    );
    check(Number(resolved[0]?.n) === harness.shadowed.length, "every name resolves to this session's temporary schema");
    const ro = await harness.exec<{ transaction_read_only: string }>("SHOW transaction_read_only");
    check(ro[0]?.transaction_read_only === "on", "the transaction is read-only for live tables");

    const runtimeConfig = await import("../../src/lib/runtime-config");
    const cfg = await runtimeConfig.getRuntimeConfig({ bypassCache: true });
    check(Array.isArray(cfg.enabledChainKeys), `the application reads its configuration through the wrapped pool (${cfg.enabledChainKeys.length} networks on)`);

    let refused = false;
    try {
      await harness.pool.query("COMMIT");
    } catch (err) {
      refused = /Refused by the verify harness/.test(String((err as Error).message));
    }
    check(refused, "a COMMIT sent by application code is refused before it reaches the server");
    let failedAlone = false;
    try {
      await harness.pool.query("SELECT * FROM pv_table_that_does_not_exist");
    } catch {
      failedAlone = true;
    }
    const after = await harness.exec<{ one: number }>("SELECT 1 AS one");
    check(failedAlone && after[0]?.one === 1, "a failing statement is undone alone; the transaction stays usable");
    const invoicesTemp = await harness.exec<{ n: number }>("SELECT COUNT(*)::int AS n FROM invoices");
    check(Number(invoicesTemp[0]?.n) === 0, "the invoices copy starts empty (the live table is not read through it)");
  } finally {
    const report = await harness.close({});
    harnessRef = null;
    check(report.rolledBack, `the transaction was rolled back${report.rollbackError ? ` (${report.rollbackError})` : ""}`);
    check(report.locks.length === 0, `no lock beyond AccessShareLock on a live table${report.locks.length ? `: ${JSON.stringify(report.locks)}` : ""}`);
    check(report.tempTablesLeft === 0, "no temporary table is left");
  }
  console.log(`${failed ? `${failed} CHECK(S) FAILED` : "DATABASE HARNESS PROBE PASSED"} in ${Date.now() - started} ms`);
}

main()
  .catch((err) => {
    failed++;
    // A precondition (opt-in not set, a schema change in progress) is "not run"; anything else is a failure.
    if (err instanceof HarnessRefusal) console.log(`${err.kind === "precondition" ? "NOT RUN" : "FAIL"}: ${err.message}`);
    else console.log(`ERR ${describeError(err)}`);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed ? 1 : 0)));
