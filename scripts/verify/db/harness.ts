/**
 * The database safety harness of the verifier (and of the read-only probe).
 *
 * Everything happens in ONE transaction on ONE connection, and it always ends
 * in ROLLBACK:
 *
 *  1. Refuses to start unless PAYVIFY_VERIFY_ALLOW_PROD=1, NODE_ENV is not
 *     "production" and no application SQL names a table as public.<table>.
 *  2. BEGIN, then SET LOCAL statement_timeout, lock_timeout,
 *     idle_in_transaction_session_timeout, an application_name unique to the
 *     run and, where the server has it (PostgreSQL 17+), transaction_timeout.
 *  3. The lock watchdog (watchdog.ts) starts on a second connection before
 *     the first lock is taken: once a second it checks that no other session
 *     waits for a lock this transaction holds and that the transaction is
 *     within its time limit; otherwise it ends the transaction on the server
 *     at once and the run records a FAIL.
 *  4. It does not go on while a table of the live schema is locked
 *     exclusively or waited for exclusively (a schema change in progress).
 *  5. Every table of the public schema gets a TEMPORARY copy
 *     (CREATE TEMP TABLE x (LIKE public.x INCLUDING ALL)). A temporary table
 *     is private to this session and shadows the live one for every
 *     unqualified name, which is how the application names its tables.
 *     Pending marked migrations of db.ts are replayed on the copies only,
 *     statement by statement, each checked first (transaction-safety.ts):
 *     DDL on anything but a temporary copy is refused.
 *  6. Only the rows of system_settings and platform_settings are copied in.
 *  7. Each name is checked to resolve to this session's temporary schema.
 *  8. SET LOCAL transaction_read_only = on. From here any write, and any
 *     SELECT ... FOR UPDATE, on a live table fails at once; a probe proves it.
 *  9. The application then runs through SavepointPool (pg-wrapper.ts).
 * 10. close(): the watchdog stops, the locks this session holds on live
 *     tables are listed (only AccessShareLock is acceptable), ROLLBACK, the
 *     pool is replaced by one that throws, and a separate read-only
 *     transaction confirms that none of the run's rows exist in the live tables.
 *
 * If the process dies, the server rolls the transaction back when the
 * connection drops; idle_in_transaction_session_timeout ends it if the
 * connection hangs, and transaction_timeout (PostgreSQL 17+) in any case.
 */
import { randomBytes } from "node:crypto";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";
import { CLOSED_POOL, SavepointPool } from "./pg-wrapper";
import { parseMarkedMigrations } from "./sql-guard";
import { UnsafeStatementError, applyTemporaryMigration, enterReadOnly, setServerTransactionTimeout } from "./transaction-safety";
import { startLockWatchdog, type LockWatchdog } from "./watchdog";

type PgClient = Client;

/**
 * Why the harness did not run, or stopped.
 *
 * - "precondition": the run was not meant to happen now (the opt-in variable
 *   is not set, NODE_ENV is production, no DATABASE_URL, a schema change is
 *   in progress). The suite records SKIP.
 * - "defect": something the run relies on is broken (a pending migration
 *   that does not apply or would touch a live table, names that do not
 *   resolve to the copies, a transaction that does not become read-only,
 *   unreadable migrations, schema-qualified SQL, a watchdog that cannot
 *   start or that had to end the run). The suite records FAIL.
 */
export type RefusalKind = "precondition" | "defect";

export class HarnessRefusal extends Error {
  readonly kind: RefusalKind;
  constructor(reason: string, kind: RefusalKind = "defect") {
    super(reason);
    this.name = "HarnessRefusal";
    this.kind = kind;
  }
}

/** How a failure to open the harness is recorded: SKIP for a precondition, FAIL for anything else. */
export function harnessOpenResult(err: unknown): "SKIP" | "FAIL" {
  return err instanceof HarnessRefusal && err.kind === "precondition" ? "SKIP" : "FAIL";
}

export const HARNESS_SETTINGS = {
  statementTimeout: "30s",
  lockTimeout: "2s",
  idleInTransactionTimeout: "120s",
  /** Prefix of the run's application_name (a random suffix makes it unique). */
  applicationName: "payvify-verify",
  /** The watchdog ends the transaction after this long; the runner stops the suite at 9 minutes. */
  maxTransactionMs: 8 * 60_000,
  /** The server's own limit (PostgreSQL 17+), a little later than the watchdog's. */
  serverTransactionGraceMs: 30_000,
  watchdogIntervalMs: 1000,
} as const;

const TABLE_NAME = /^[a-z_][a-z0-9_]*$/;

export interface HarnessOptions {
  projectRoot: string;
  log: (line: string) => void;
  /** Tables whose live rows are copied into their temporary copy. */
  copyRows?: string[];
  /** Stricter limits for a short probe (never looser than the defaults). */
  statementTimeout?: "10s" | "20s" | "30s";
  /** A shorter transaction limit (never longer than HARNESS_SETTINGS.maxTransactionMs). */
  maxTransactionMs?: number;
  /**
   * Called when the watchdog had to end the transaction, with the reason. The
   * transaction is already over; the caller records it and stops. Default:
   * print the reason and exit with code 1.
   */
  onWatchdogTrip?: (reason: string) => void;
}

export interface CloseReport {
  /** Locks other than AccessShareLock this session held on live tables before the rollback. */
  locks: Array<{ relname: string; mode: string }>;
  /** Run rows found in the live tables after the rollback (must all be 0). */
  leftovers: Record<string, number>;
  /** Temporary tables still present after the rollback (must be 0). */
  tempTablesLeft: number;
  rolledBack: boolean;
  /** Why ROLLBACK failed, when it did (a lost connection: the server then ends the transaction itself). */
  rollbackError?: string;
}

export interface VerifyHarness {
  client: PgClient;
  pool: SavepointPool;
  backendPid: number;
  /** The run's application_name (SET LOCAL), which the watchdog checks for. */
  applicationName: string;
  shadowed: string[];
  appliedMigrations: string[];
  /** Error code PostgreSQL gave the probe write to a live table (25006 = read-only transaction). */
  liveWriteProbeCode: string;
  /** transaction_timeout set on the server, or null when the server has no such setting (before PostgreSQL 17). */
  serverTransactionTimeout: string | null;
  maxTransactionMs: number;
  watchdog: LockWatchdog;
  /** Rows through the pool, in their own savepoint (errors do not abort the transaction). */
  exec<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<T[]>;
  close(runIds: { users?: string[]; merchants?: string[]; invoices?: string[] }): Promise<CloseReport>;
}

/** TLS as db.ts uses it: verified with DATABASE_CA_CERT when set, none for a database on this machine. */
export function sslConfig(connectionString: string): false | { rejectUnauthorized: boolean; ca?: string } {
  const raw = (process.env.DATABASE_CA_CERT || "").trim();
  const ca = raw.includes("\\n") ? raw.replace(/\\n/g, "\n") : raw;
  if (ca.includes("-----BEGIN CERTIFICATE-----")) return { rejectUnauthorized: true, ca };
  try {
    const host = new URL(connectionString).hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") return false;
  } catch {
    // fall through
  }
  return { rejectUnauthorized: false };
}

/** An application_name unique to one run, e.g. "payvify-verify-3fa9c1d2". */
export function runApplicationName(prefix: string): string {
  return `${prefix}-${randomBytes(4).toString("hex")}`;
}

function walkSource(dir: string, out: string[]): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walkSource(full, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(full);
  }
  return out;
}

/**
 * Files whose SQL names a table as public.<table>: such a statement would
 * bypass the temporary copies, so the harness refuses to run while one exists.
 */
export function findSchemaQualifiedSql(projectRoot: string): string[] {
  const hits: string[] = [];
  for (const file of walkSource(join(projectRoot, "src"), [])) {
    const text = readFileSync(file, "utf8");
    if (/\b(?:FROM|JOIN|INTO|UPDATE|TABLE)\s+public\.[a-z_]/i.test(text)) hits.push(file.slice(projectRoot.length + 1).split("\\").join("/"));
  }
  return hits;
}

async function q<T = Record<string, unknown>>(client: PgClient, text: string, values?: unknown[]): Promise<T[]> {
  const res = values === undefined ? await client.query(text) : await client.query(text, values);
  return res.rows as T[];
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The default reaction to a watchdog trip: say why and stop the process (its connection closes). */
function exitOnTrip(reason: string): void {
  console.error(`verify harness stopped by the lock watchdog: ${reason}`);
  process.exitCode = 1;
  process.stdout.write("", () => process.exit(1));
}

export async function openVerifyHarness(options: HarnessOptions): Promise<VerifyHarness> {
  const log = options.log;
  if (process.env.PAYVIFY_VERIFY_ALLOW_PROD !== "1") {
    throw new HarnessRefusal("Not started: set PAYVIFY_VERIFY_ALLOW_PROD=1 to run the database suite against the database in .env.local.", "precondition");
  }
  if (process.env.NODE_ENV === "production") {
    throw new HarnessRefusal("Not started: NODE_ENV is production. The database suite runs only from a development checkout.", "precondition");
  }
  const connectionString = (process.env.DATABASE_URL || "").trim();
  if (!connectionString) throw new HarnessRefusal("Not started: DATABASE_URL is not set (.env.local).", "precondition");

  const qualified = findSchemaQualifiedSql(options.projectRoot);
  if (qualified.length) {
    throw new HarnessRefusal(
      `Not started: SQL in ${qualified.slice(0, 5).join(", ")} names tables as public.<table>, which temporary copies cannot shadow.`,
      "defect"
    );
  }
  const maxTransactionMs = Math.min(options.maxTransactionMs ?? HARNESS_SETTINGS.maxTransactionMs, HARNESS_SETTINGS.maxTransactionMs);
  if (!(maxTransactionMs > 0)) throw new HarnessRefusal("Not started: the transaction limit must be positive.", "defect");

  const ssl = sslConfig(connectionString);
  const client = new Client({ connectionString, ssl, connectionTimeoutMillis: 15_000, query_timeout: 65_000 });
  // A connection error later on must not crash the process before the rollback.
  client.on("error", (err) => log(`database connection error: ${err.message}`));
  await client.connect();

  const applicationName = runApplicationName(HARNESS_SETTINGS.applicationName);
  let inTransaction = false;
  let watchdog: LockWatchdog | null = null;
  const abort = async (reason: string, kind: RefusalKind = "defect"): Promise<never> => {
    if (watchdog) await watchdog.stop().catch(() => undefined);
    if (inTransaction) await client.query("ROLLBACK").catch(() => undefined);
    await client.end().catch(() => undefined);
    throw new HarnessRefusal(reason, kind);
  };

  try {
    // 2. The transaction and its limits, before anything else.
    await client.query("BEGIN");
    inTransaction = true;
    await client.query(`SET LOCAL statement_timeout = '${options.statementTimeout ?? HARNESS_SETTINGS.statementTimeout}'`);
    await client.query(`SET LOCAL lock_timeout = '${HARNESS_SETTINGS.lockTimeout}'`);
    await client.query(`SET LOCAL idle_in_transaction_session_timeout = '${HARNESS_SETTINGS.idleInTransactionTimeout}'`);
    await client.query(`SET LOCAL application_name = '${applicationName}'`);
    const serverTransactionTimeout = await setServerTransactionTimeout(client, maxTransactionMs + HARNESS_SETTINGS.serverTransactionGraceMs);
    const [{ pid }] = await q<{ pid: number }>(client, "SELECT pg_backend_pid() AS pid");
    const startedAt = Date.now();

    // 3. The lock watchdog, before the first lock on a live table is taken.
    try {
      watchdog = await startLockWatchdog({
        connectionString,
        ssl,
        targetPid: Number(pid),
        targetApplicationName: applicationName,
        maxTransactionMs,
        startedAt,
        intervalMs: HARNESS_SETTINGS.watchdogIntervalMs,
        onTrip: options.onWatchdogTrip ?? exitOnTrip,
        log,
      });
    } catch (err) {
      return await abort(`Not started: the lock watchdog could not start: ${message(err)}`);
    }

    // 4. A schema change in progress, or waiting, would queue behind our read locks.
    const exclusive = await q<{ relname: string; granted: boolean }>(
      client,
      `SELECT c.relname, l.granted
         FROM pg_locks l
         JOIN pg_class c ON c.oid = l.relation
         JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND l.mode = 'AccessExclusiveLock'`
    );
    if (exclusive.length) {
      return await abort(
        `Not started: a schema change holds or waits for an exclusive lock on ${[...new Set(exclusive.map((r) => r.relname))].join(", ")}. Try again when it is done.`,
        "precondition"
      );
    }

    // 5. Temporary copies of every live table.
    const tables = (await q<{ tablename: string }>(client, "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename")).map(
      (r) => r.tablename
    );
    const odd = tables.filter((t) => !TABLE_NAME.test(t));
    if (odd.length) return await abort(`Not started: unexpected table names in the public schema: ${odd.join(", ")}.`);
    const shadowed: string[] = [];
    for (const table of tables) {
      await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
      shadowed.push(table);
    }
    // A copied default that draws from a live sequence would advance it (sequences ignore rollbacks).
    const sequenceDefaults = await q<{ relname: string; attname: string }>(
      client,
      `SELECT c.relname, a.attname
         FROM pg_attrdef d
         JOIN pg_class c ON c.oid = d.adrelid
         JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
        WHERE c.relnamespace = pg_my_temp_schema()
          AND pg_get_expr(d.adbin, d.adrelid) ILIKE '%nextval(%'`
    );
    for (const d of sequenceDefaults) {
      if (!TABLE_NAME.test(d.relname) || !TABLE_NAME.test(d.attname)) return await abort(`Not started: unexpected column ${d.relname}.${d.attname}.`);
      await client.query(`ALTER TABLE pg_temp.${d.relname} ALTER COLUMN ${d.attname} DROP DEFAULT`);
    }
    if (sequenceDefaults.length) log(`dropped ${sequenceDefaults.length} sequence default(s) on the temporary copies`);

    // Pending schema changes of db.ts, replayed on the copies only, each statement checked first.
    const migrations = parseMarkedMigrations(readFileSync(join(options.projectRoot, "src", "lib", "db.ts"), "utf8"));
    if (!migrations.length) return await abort("Not started: MARKED_SCHEMA_MIGRATIONS could not be read from src/lib/db.ts.");
    const applied = new Set(
      (await q<{ key: string }>(client, "SELECT key FROM public.system_settings WHERE key = ANY($1::text[])", [migrations.map((m) => m.key)])).map((r) => r.key)
    );
    const appliedMigrations: string[] = [];
    for (const migration of migrations.filter((m) => !applied.has(m.key))) {
      try {
        const out = await applyTemporaryMigration(client, migration.sql, `pending migration ${migration.key}`);
        for (const table of out.created) if (!shadowed.includes(table)) shadowed.push(table);
      } catch (err) {
        if (err instanceof UnsafeStatementError) return await abort(`Not started: ${err.message}.`);
        return await abort(`Not started: pending migration ${migration.key} does not apply to the temporary copies: ${message(err)}`);
      }
      appliedMigrations.push(migration.key);
    }
    if (appliedMigrations.length) {
      log(
        `pending migrations replayed on the temporary copies only: ${appliedMigrations.join(", ")}. Do not deploy while this run is open: a cold start of the new code runs these schema changes on the live tables, and the lock watchdog would end this run at once.`
      );
    }

    // 6. Reference rows.
    for (const table of options.copyRows ?? ["system_settings", "platform_settings"]) {
      if (!TABLE_NAME.test(table) || !tables.includes(table)) continue;
      const cols = (
        await q<{ column_name: string }>(
          client,
          "SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position",
          [table]
        )
      )
        .map((r) => r.column_name)
        .filter((c) => TABLE_NAME.test(c));
      await client.query(`INSERT INTO pg_temp.${table} (${cols.join(", ")}) SELECT ${cols.join(", ")} FROM public.${table}`);
    }
    const platform = await q(client, "SELECT 1 FROM pg_temp.platform_settings WHERE id = 1");
    if (!platform.length) return await abort("Not started: platform_settings has no row 1 to copy; the application would try to seed it.");

    // 7. Every name the application uses must resolve to its copy.
    const resolution = await q<{ name: string; temp: boolean | null }>(
      client,
      `SELECT t.name, (SELECT c.relnamespace = pg_my_temp_schema() FROM pg_class c WHERE c.oid = to_regclass(t.name)) AS temp
         FROM unnest($1::text[]) AS t(name)`,
      [shadowed]
    );
    const unresolved = resolution.filter((r) => r.temp !== true).map((r) => r.name);
    if (unresolved.length) return await abort(`Not started: ${unresolved.join(", ")} do not resolve to the temporary copies.`);

    // 8. No live write is possible from here on.
    let probeCode: string;
    try {
      probeCode = await enterReadOnly(client);
    } catch (err) {
      if (err instanceof UnsafeStatementError) return await abort(`Not started: ${err.message}.`);
      throw err;
    }
    // ...while the temporary copies still take writes.
    await client.query("SAVEPOINT pv_probe");
    await client.query("INSERT INTO rate_limits (key, count, reset_at) VALUES ('pv_probe_temp', 0, 0)");
    await client.query("ROLLBACK TO SAVEPOINT pv_probe");
    await client.query("RELEASE SAVEPOINT pv_probe");

    // 9. The application's pool.
    const pool = new SavepointPool(client, { existingTables: shadowed });
    (globalThis as { __payvifyPgPool?: unknown }).__payvifyPgPool = pool;
    (globalThis as { __payvifyDbReady?: boolean }).__payvifyDbReady = true;
    log(
      `transaction open (backend ${pid}): ${shadowed.length} tables shadowed, read-only for live tables; lock watchdog every ${HARNESS_SETTINGS.watchdogIntervalMs / 1000} s, limit ${maxTransactionMs / 60_000} min${serverTransactionTimeout ? `, server transaction_timeout ${serverTransactionTimeout}` : ""}`
    );

    const guard = watchdog;
    const harness: VerifyHarness = {
      client,
      pool,
      backendPid: Number(pid),
      applicationName,
      shadowed,
      appliedMigrations,
      liveWriteProbeCode: probeCode,
      serverTransactionTimeout,
      maxTransactionMs,
      watchdog: guard,
      exec: async <T>(text: string, values?: unknown[]) => (await pool.query(text, values)).rows as T[],
      close: async (runIds) => {
        const report: CloseReport = { locks: [], leftovers: {}, tempTablesLeft: -1, rolledBack: false };
        await pool.close();
        // The watchdog stops first: once this backend leaves the transaction it must never act on it.
        await guard.stop();
        try {
          report.locks = await q<{ relname: string; mode: string }>(
            client,
            `SELECT DISTINCT c.relname, l.mode
               FROM pg_locks l
               JOIN pg_class c ON c.oid = l.relation
               JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE l.pid = pg_backend_pid() AND n.nspname = 'public' AND l.mode <> 'AccessShareLock'
              ORDER BY 1, 2`
          );
        } catch (err) {
          report.locks = [{ relname: "(lock query failed)", mode: message(err) }];
        }
        try {
          await client.query("ROLLBACK");
          report.rolledBack = true;
        } catch (err) {
          report.rollbackError = `${message(err)} (the server ends a transaction whose connection is gone; nothing in this run commits)`;
        }
        inTransaction = false;
        (globalThis as { __payvifyPgPool?: unknown }).__payvifyPgPool = CLOSED_POOL;
        try {
          await client.query("BEGIN READ ONLY");
          await client.query("SET LOCAL statement_timeout = '20s'");
          await client.query("SET LOCAL lock_timeout = '2s'");
          await client.query("SET LOCAL idle_in_transaction_session_timeout = '30s'");
          for (const [table, ids] of Object.entries({ users: runIds.users ?? [], merchants: runIds.merchants ?? [], invoices: runIds.invoices ?? [] })) {
            const [row] = await q<{ n: number }>(client, `SELECT COUNT(*)::int AS n FROM public.${table} WHERE id = ANY($1::text[])`, [ids]);
            report.leftovers[table] = Number(row?.n ?? 0);
          }
          const [temp] = await q<{ n: number }>(
            client,
            "SELECT COUNT(*)::int AS n FROM pg_class WHERE relnamespace = pg_my_temp_schema() AND relkind = 'r'"
          );
          report.tempTablesLeft = Number(temp?.n ?? 0);
          await client.query("ROLLBACK");
        } catch (err) {
          await client.query("ROLLBACK").catch(() => undefined);
          report.leftovers.error = -1;
          log(`after-rollback check failed: ${message(err)}`);
        }
        await client.end().catch(() => undefined);
        return report;
      },
    };
    return harness;
  } catch (err) {
    if (err instanceof HarnessRefusal) throw err;
    if (watchdog) await watchdog.stop().catch(() => undefined);
    if (inTransaction) await client.query("ROLLBACK").catch(() => undefined);
    await client.end().catch(() => undefined);
    // A watchdog that ended the transaction explains the error that followed.
    if (watchdog?.tripped) throw new HarnessRefusal(`Stopped while opening: ${watchdog.tripped}`, "defect");
    throw err;
  }
}

/**
 * Ends the run's transaction at once on Ctrl+C, SIGTERM or a crash, then
 * exits: the watchdog's connection ends it on the server (pg_terminate_backend,
 * which also works while a statement is running), the connection is closed,
 * and a second signal exits immediately. The process never goes on after a
 * signal.
 */
export function rollbackOnExit(harness: () => VerifyHarness | null): void {
  let ending = false;
  const emergency = async (why: string, code: number) => {
    if (ending) process.exit(code);
    ending = true;
    // Whatever happens below, the process ends within a few seconds.
    setTimeout(() => process.exit(code), 4000).unref();
    const h = harness();
    if (h) {
      const ended = await h.watchdog.terminateNow(why).catch(() => false);
      await h.client.end().catch(() => undefined);
      console.log(
        `verify harness: ${why}: ${ended ? "the transaction was ended on the server" : "the connection is closed, which ends the transaction on the server"}; nothing was committed.`
      );
    }
    process.exit(code);
  };
  process.on("SIGINT", () => void emergency("SIGINT", 130));
  process.on("SIGTERM", () => void emergency("SIGTERM", 143));
  process.once("uncaughtException", (err) => {
    console.error(err);
    void emergency("an uncaught exception", 1);
  });
}
