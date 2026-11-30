/**
 * The one database transaction an end-to-end script runs in, set up the same
 * way for every script:
 *
 * - BEGIN with statement_timeout, lock_timeout,
 *   idle_in_transaction_session_timeout, an application_name unique to the
 *   run and, where the server has it (PostgreSQL 17+), transaction_timeout.
 * - The lock watchdog (scripts/verify/db/watchdog.ts) watches the transaction
 *   from a second connection, from before the first lock is taken: when
 *   another session waits for a lock the transaction holds, or the
 *   transaction has been open 7 minutes (maxTransactionMs), it ends the
 *   transaction on the server at once and the script stops with exit code 1.
 * - The tables the script writes get TEMPORARY copies (CREATE TEMP TABLE x
 *   (LIKE public.x INCLUDING ALL)), which shadow the live tables for every
 *   unqualified name, so no live row is locked or written. Live rows a script
 *   needs (settings, templates) are copied in or read as public.<table>.
 * - Schema changes a script needs (db.ts migrations) are passed as tempDdl and
 *   replayed on the temporary copies only, each statement checked first.
 * - Then the transaction becomes read-only for live tables (SET LOCAL
 *   transaction_read_only = on), proved by a probe write to a live table that
 *   must be refused (SQLSTATE 25006). Temporary tables still take writes. A
 *   code change that writes a table the script did not shadow now fails at
 *   once instead of writing or locking the live row.
 * - The application's pool is the verifier's SavepointPool: every statement
 *   runs in its own savepoint, BEGIN/COMMIT/ROLLBACK become savepoints, and any
 *   other transaction control (COMMIT AND CHAIN, END, SET TRANSACTION, ...) and
 *   any schema change is refused, so nothing the code does can commit the test
 *   transaction.
 * - Every network's RPC pool is pinned to public endpoints with no database
 *   id, so the endpoint health columns (rpc_endpoints) are never updated.
 * - Ctrl+C or SIGTERM ends the transaction on the server and exits at once.
 * - rollback() waits for work the code started after a response, stops the
 *   watchdog, rolls back and replaces the pool with one that refuses every
 *   query; read-backs afterwards run in a read-only transaction with short
 *   limits until client.end().
 */
import { readFileSync } from "node:fs";
import { Client, type QueryResult } from "pg";
import { CLOSED_POOL, SavepointPool } from "../verify/db/pg-wrapper";
import { parsePublicFallbackUrls, pinRpcPool } from "../verify/db/network-guard";
import { runApplicationName, sslConfig } from "../verify/db/harness";
import { applyTemporaryMigration, enterReadOnly, placementOf, setServerTransactionTimeout } from "../verify/db/transaction-safety";
import { startLockWatchdog, type LockWatchdog } from "../verify/db/watchdog";

export const E2E_LIMITS = {
  statementTimeout: "60s",
  lockTimeout: "3s",
  idleInTransactionTimeout: "120s",
  /** The watchdog ends the transaction after this long. */
  maxTransactionMs: 7 * 60_000,
  /** The server's own limit (PostgreSQL 17+), a little later than the watchdog's. */
  serverTransactionGraceMs: 30_000,
  watchdogIntervalMs: 1000,
  applicationName: "payvify-e2e",
} as const;

/** The tables a script that registers accounts, stores and invoices writes. */
export const ACCOUNT_TABLES: readonly string[] = [
  "users",
  "merchants",
  "invoices",
  "fee_ledger",
  "webhook_logs",
  "security_logs",
  "admin_audit_logs",
  "rate_limits",
  "affiliate_clicks",
  "affiliate_commissions",
  "aml_screening_events",
  "otp_challenges",
];

export interface TestTransactionOptions {
  /** Tables given a temporary copy that shadows the live one. */
  shadow?: readonly string[];
  /** Of the shadowed tables, those whose live rows are copied in first. */
  copyRows?: readonly string[];
  /**
   * Schema changes (migrations of db.ts) replayed on the temporary copies
   * before the transaction becomes read-only. Only CREATE TABLE (run as
   * CREATE TEMP TABLE), ALTER TABLE, CREATE INDEX, INSERT, UPDATE and DELETE
   * on temporary copies run; anything else stops the script.
   */
  tempDdl?: readonly string[];
  /** RPC endpoints per network instead of the public fallbacks (base: the local chain copy). */
  rpc?: Record<string, string[]>;
  statementTimeout?: string;
  /** A shorter transaction limit (never longer than E2E_LIMITS.maxTransactionMs). */
  maxTransactionMs?: number;
  /** What to do after the watchdog ended the transaction. Default: print why and exit with code 1. */
  onWatchdogTrip?: (reason: string) => void;
}

export interface TestTransaction {
  client: Client;
  pool: SavepointPool;
  shadowed: string[];
  /** Tables tempDdl created (temporary). */
  created: string[];
  /** SQLSTATE the probe write to a live table got (25006: refused, read-only). */
  liveWriteProbeCode: string;
  watchdog: LockWatchdog;
  /** A statement on the test transaction, in turn with the application's own. */
  q(sql: string, params?: unknown[]): Promise<QueryResult>;
  /** Waits for work started after a response (alerts, webhooks), up to timeoutMs. */
  drain(timeoutMs?: number): Promise<void>;
  /**
   * Drains, stops the watchdog, rolls back and closes the pool. The client
   * stays connected for read-backs, in a read-only transaction with short
   * limits; call client.end().
   */
  rollback(): Promise<void>;
}

const NAME = /^[a-z_][a-z0-9_]*$/;
const STATEMENT_TIMEOUT = /^[1-9][0-9]{0,5}(ms|s|min)?$/;

/** A row as the scripts handle it: column values of any type. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type TestRow = Record<string, any>;

function deferredTracker(): Set<Promise<void>> {
  const g = globalThis as { __payvifyDeferredTasks?: Set<Promise<void>> };
  return (g.__payvifyDeferredTasks ||= new Set());
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** The default reaction to a watchdog stop: say why and exit (the database already ended the transaction). */
function exitOnTrip(reason: string): void {
  console.log(`STOPPED by the lock watchdog: ${reason}`);
  process.exitCode = 1;
  process.stdout.write("", () => process.exit(1));
}

/** The open transaction a signal must end: set while one is open. */
let openState: { client: Client; watchdog: LockWatchdog | null } | null = null;
let signalsInstalled = false;

/**
 * Ctrl+C and SIGTERM end the open transaction on the server (through the
 * watchdog's connection, which works even while a statement is running),
 * close the connection and exit: 130 for SIGINT, 143 for SIGTERM. A second
 * signal exits at once.
 */
function installSignalHandlers(): void {
  if (signalsInstalled) return;
  signalsInstalled = true;
  let ending = false;
  const stop = async (signal: NodeJS.Signals, code: number) => {
    if (ending) process.exit(code);
    ending = true;
    setTimeout(() => process.exit(code), 4000).unref();
    const state = openState;
    if (state) {
      const ended = state.watchdog ? await state.watchdog.terminateNow(signal).catch(() => false) : false;
      await state.client.end().catch(() => undefined);
      console.log(`${signal}: the test transaction was ${ended ? "ended on the server" : "closed with its connection"}; nothing was committed.`);
    }
    process.exit(code);
  };
  process.on("SIGINT", () => void stop("SIGINT", 130));
  process.on("SIGTERM", () => void stop("SIGTERM", 143));
}

export async function openTestTransaction(options: TestTransactionOptions = {}): Promise<TestTransaction> {
  (globalThis as { __payvifyDbReady?: boolean }).__payvifyDbReady = true;
  const deferred = deferredTracker();
  pinRpcPool(parsePublicFallbackUrls(readFileSync("src/lib/rpc-manager.ts", "utf8")), options.rpc ?? {});

  const statementTimeout = options.statementTimeout ?? E2E_LIMITS.statementTimeout;
  if (!STATEMENT_TIMEOUT.test(statementTimeout)) throw new Error(`bad statement timeout ${statementTimeout}`);
  const maxTransactionMs = Math.min(options.maxTransactionMs ?? E2E_LIMITS.maxTransactionMs, E2E_LIMITS.maxTransactionMs);
  if (!(maxTransactionMs > 0)) throw new Error("maxTransactionMs must be positive");
  for (const table of [...(options.shadow ?? []), ...(options.copyRows ?? [])]) {
    if (!NAME.test(table)) throw new Error(`bad table name ${table}`);
  }

  const connectionString = (process.env.DATABASE_URL || "").trim();
  if (!connectionString) throw new Error("DATABASE_URL is not set (.env.local)");
  const ssl = sslConfig(connectionString);
  const client = new Client({ connectionString, ssl, connectionTimeoutMillis: 15_000 });
  client.on("error", (err) => console.log(`database connection error: ${err.message}`));
  await client.connect();
  installSignalHandlers();
  openState = { client, watchdog: null };

  const applicationName = runApplicationName(E2E_LIMITS.applicationName);
  let watchdog: LockWatchdog | null = null;
  const shadowed: string[] = [];
  const created: string[] = [];
  let liveWriteProbeCode = "";
  try {
    await client.query("BEGIN");
    await client.query(`SET LOCAL statement_timeout = '${statementTimeout}'`);
    await client.query(`SET LOCAL lock_timeout = '${E2E_LIMITS.lockTimeout}'`);
    await client.query(`SET LOCAL idle_in_transaction_session_timeout = '${E2E_LIMITS.idleInTransactionTimeout}'`);
    await client.query(`SET LOCAL application_name = '${applicationName}'`);
    await setServerTransactionTimeout(client, maxTransactionMs + E2E_LIMITS.serverTransactionGraceMs);
    const pid = Number((await client.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);

    // The watchdog, before the first lock on a live table is taken.
    watchdog = await startLockWatchdog({
      connectionString,
      ssl,
      targetPid: pid,
      targetApplicationName: applicationName,
      maxTransactionMs,
      intervalMs: E2E_LIMITS.watchdogIntervalMs,
      onTrip: options.onWatchdogTrip ?? exitOnTrip,
      log: (line) => console.log(`        ${line}`),
    });
    openState = { client, watchdog };

    for (const table of options.shadow ?? []) {
      if (shadowed.includes(table)) continue;
      const exists = await client.query("SELECT to_regclass($1) IS NOT NULL AS e", [`public.${table}`]);
      if (!exists.rows[0].e) continue;
      await client.query(`CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING ALL)`);
      shadowed.push(table);
    }
    // A copied default that draws from a live sequence would advance it (sequences ignore rollbacks).
    const sequenceDefaults = await client.query(
      `SELECT c.relname, a.attname
         FROM pg_attrdef d
         JOIN pg_class c ON c.oid = d.adrelid
         JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
        WHERE c.relnamespace = pg_my_temp_schema()
          AND pg_get_expr(d.adbin, d.adrelid) ILIKE '%nextval(%'`
    );
    for (const d of sequenceDefaults.rows as Array<{ relname: string; attname: string }>) {
      if (!NAME.test(d.relname) || !NAME.test(d.attname)) throw new Error(`unexpected column ${d.relname}.${d.attname}`);
      await client.query(`ALTER TABLE pg_temp.${d.relname} ALTER COLUMN ${d.attname} DROP DEFAULT`);
    }
    for (const table of options.copyRows ?? []) {
      if (!shadowed.includes(table)) continue;
      await client.query(`INSERT INTO pg_temp.${table} SELECT * FROM public.${table}`);
    }
    for (const [i, sql] of (options.tempDdl ?? []).entries()) {
      const out = await applyTemporaryMigration(client, sql, `schema change ${i + 1} of the script`);
      for (const table of out.created) if (!created.includes(table)) created.push(table);
    }
    const names = [...new Set([...shadowed, ...created])];
    if (names.length) {
      const placement = await placementOf(client, names);
      const live = names.filter((n) => placement.get(n) !== "temp");
      if (live.length) throw new Error(`these names do not resolve to their temporary copies: ${live.join(", ")}`);
    }
    // From here no write to a live table is possible.
    liveWriteProbeCode = await enterReadOnly(client);
  } catch (err) {
    if (watchdog) await watchdog.stop().catch(() => undefined);
    await client.query("ROLLBACK").catch(() => undefined);
    await client.end().catch(() => undefined);
    openState = null;
    if (watchdog?.tripped) throw new Error(`the lock watchdog stopped the transaction while it was being opened: ${watchdog.tripped}`);
    throw new Error(`the test transaction was not opened: ${message(err)}`);
  }
  const guard = watchdog;

  const pool = new SavepointPool(client, { existingTables: [...shadowed, ...created] });
  (globalThis as { __payvifyPgPool?: unknown }).__payvifyPgPool = pool;

  const drain = async (timeoutMs = 60_000) => {
    const deadline = Date.now() + timeoutMs;
    while (deferred.size > 0 && Date.now() < deadline) {
      await Promise.race([Promise.allSettled([...deferred]), new Promise((r) => setTimeout(r, 500))]);
    }
  };

  return {
    client,
    pool,
    shadowed,
    created,
    liveWriteProbeCode,
    watchdog: guard,
    q: (sql, params) => pool.turn(() => pool.raw(sql, params)),
    drain,
    rollback: async () => {
      await drain();
      await pool.close();
      // The watchdog stops first: once this backend leaves the transaction it must never act on it.
      await guard.stop();
      try {
        await client.query("ROLLBACK");
      } catch (err) {
        console.log(`ROLLBACK failed (${message(err)}); the server ends a transaction whose connection is gone, and nothing here commits.`);
      }
      (globalThis as { __payvifyPgPool?: unknown }).__payvifyPgPool = CLOSED_POOL;
      // Read-backs from here run read-only, with short limits, until client.end().
      try {
        await client.query("BEGIN READ ONLY");
        await client.query("SET LOCAL statement_timeout = '20s'");
        await client.query("SET LOCAL lock_timeout = '2s'");
        await client.query("SET LOCAL idle_in_transaction_session_timeout = '60s'");
      } catch {
        // the connection is gone; read-backs will say so
      }
      openState = { client, watchdog: null };
    },
  };
}

/**
 * A test user built on a real row's columns, with everything personal or
 * security-related replaced: no email, no 2FA, a password no one knows, a new
 * personal key, an active merchant with no Telegram or referral link.
 */
export function testUserFrom(template: TestRow, overrides: TestRow): TestRow {
  const random = () => Math.random().toString(16).slice(2).padEnd(16, "0");
  const scrubbed: Record<string, unknown> = {
    email_encrypted: null,
    password_hash: `e2e-no-login-${random()}`,
    personal_key_hash: `e2e-${random()}${random()}`,
    personal_key_encrypted: "e2e",
    role: "merchant",
    status: "active",
    is_verified: 0,
    two_fa_enabled: 0,
    telegram_chat_id: null,
    telegram_username: null,
    telegram_prefs: null,
    telegram_pending_chat_id: null,
    telegram_pending_username: null,
    telegram_pending_at: null,
    guided_tour_state: null,
    referral_code: null,
    referred_by_user_id: null,
    affiliate_rate_override: null,
    affiliate_payout_address: "",
    bio: null,
    // The test account follows the platform limit, never the template's own.
    fee_balance_limit_usd: null,
  };
  const out: Record<string, unknown> = { ...template };
  // Only columns the table has (older databases lack some of them).
  for (const [key, value] of Object.entries(scrubbed)) if (key in template) out[key] = value;
  return { ...out, ...overrides };
}

/**
 * A test store built on a real store row's columns: no callback URL (no
 * webhook can leave), no white-label (no surcharge rows), no API key anyone
 * holds, the router required, then the script's own values.
 */
export function testStoreFrom(template: TestRow, overrides: TestRow): TestRow {
  const scrubbed: Record<string, unknown> = {
    callback_url: null,
    website_url: null,
    api_key_encrypted: "e2e",
    default_settlement_mode: "auto",
    allow_direct_settlement: 0,
    is_whitelabel: 0,
    whitelabel_brand_name: null,
    whitelabel_logo_asset: null,
    whitelabel_accent_color: null,
    whitelabel_support_email: null,
    solana_payout_address: "",
    bitcoin_payout_address: "",
    litecoin_payout_address: "",
    dogecoin_payout_address: "",
    tron_payout_address: "",
  };
  const out: Record<string, unknown> = { ...template };
  for (const [key, value] of Object.entries(scrubbed)) if (key in template) out[key] = value;
  return { ...out, ...overrides };
}

/** An INSERT of exactly a row's columns. */
export function insertRow(table: string, row: Record<string, unknown>): { text: string; values: unknown[] } {
  if (!NAME.test(table)) throw new Error(`bad table name ${table}`);
  const cols = Object.keys(row).filter((c) => NAME.test(c));
  return {
    text: `INSERT INTO ${table} (${cols.join(", ")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
    values: cols.map((c) => row[c]),
  };
}
