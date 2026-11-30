/**
 * The lock watchdog of a test transaction: the database suite's harness
 * (harness.ts) and the end-to-end scripts' transaction (scripts/e2e/_tx.ts).
 *
 * A test transaction holds read locks on live tables until it ends. Reads do
 * not block reads or writes, but a schema change does wait for them (a cold
 * start of a new deployment runs ALTER TABLE), and every later query on that
 * table then queues behind the waiting schema change. So, on a second
 * connection, once a second:
 *
 *  - is any other session waiting for a lock the guarded transaction holds
 *    (pg_blocking_pids)? A relation lock, an advisory lock, anything;
 *  - has the guarded transaction been open longer than its limit?
 *  - is the guarded transaction still open (its backend still carries the
 *    run's own application_name)?
 *
 * On any of these, or when it cannot check three times in a row, the watchdog
 * ends the guarded transaction on the server at once with
 * pg_terminate_backend, and reports why (the caller records a FAIL and the
 * process exits). The termination names the backend by pid AND by the run's
 * application_name, which the transaction set with SET LOCAL: once that
 * transaction has ended the backend no longer carries it, so the watchdog can
 * never end another session, even through a connection pooler that hands the
 * backend to someone else.
 *
 * Each check runs in its own read-only transaction with a 5 s statement
 * timeout, so the watchdog itself can neither write nor wait on a lock for long.
 */
import { Client } from "pg";

/** The part of a pg client the watchdog uses (a fake in the tests). */
export interface WatchdogClient {
  query(text: string): Promise<unknown>;
  end(): Promise<void>;
}

export interface LockWatchdogOptions {
  connectionString: string;
  ssl?: false | { rejectUnauthorized: boolean; ca?: string };
  /** pg_backend_pid() of the guarded transaction. */
  targetPid: number;
  /** The application_name the guarded transaction set with SET LOCAL (unique per run). */
  targetApplicationName: string;
  /** The transaction is ended once it has been open this long. */
  maxTransactionMs: number;
  /** When the guarded transaction began (Date.now() clock). Default: now. */
  startedAt?: number;
  /** Time between checks. Default 1000 ms. */
  intervalMs?: number;
  /** Called once, after the watchdog ended the transaction, with the reason. */
  onTrip: (reason: string) => void;
  log?: (line: string) => void;
  /** Tests: a client instead of a database connection. */
  connect?: () => Promise<WatchdogClient>;
  /** Tests: the clock. */
  now?: () => number;
}

export interface LockWatchdog {
  /** Why the watchdog ended the transaction, or null. */
  readonly tripped: string | null;
  readonly stats: { polls: number; failures: number; openForMs: number };
  /** Ends the guarded transaction on the server now (Ctrl+C, a crash) without calling onTrip. */
  terminateNow(reason: string): Promise<boolean>;
  /** Stops checking and closes the connection. Once it returns, the watchdog never acts again. */
  stop(): Promise<void>;
}

export const WATCHDOG_DEFAULTS = {
  intervalMs: 1000,
  /** Failed checks in a row after which the watchdog ends the transaction (fail closed). */
  maxConsecutiveFailures: 3,
  /** Client-side cap on one check and on the termination. */
  queryTimeoutMs: 8000,
} as const;

const PID = /^[1-9][0-9]{0,9}$/;
const APP_NAME = /^[a-z0-9][a-z0-9-]{0,62}$/;

function assertTarget(pid: number, appName: string): void {
  if (!PID.test(String(pid))) throw new Error(`lock watchdog: invalid backend pid ${String(pid)}`);
  if (!APP_NAME.test(appName)) throw new Error(`lock watchdog: invalid application_name ${JSON.stringify(appName)}`);
}

/**
 * One check, in its own read-only transaction with short limits: whether the
 * guarded backend is still in its transaction, and which other sessions wait
 * for a lock it holds. The pid and name are validated before they are placed
 * in the text.
 */
export function watchdogPollSql(pid: number, appName: string): string {
  assertTarget(pid, appName);
  return [
    "BEGIN READ ONLY",
    "SET LOCAL statement_timeout = '5s'",
    "SET LOCAL lock_timeout = '1s'",
    `SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_stat_activity WHERE pid = ${pid} AND application_name = '${appName}') AS alive,
       (SELECT COALESCE(json_agg(json_build_object('pid', w.pid, 'mode', w.mode, 'locktype', w.locktype, 'relation', c.relname)), '[]'::json)
          FROM (SELECT pid, mode, locktype, relation FROM pg_catalog.pg_locks WHERE NOT granted AND pid <> ${pid} OFFSET 0) w
          LEFT JOIN pg_catalog.pg_class c ON c.oid = w.relation
         WHERE ${pid} = ANY (pg_catalog.pg_blocking_pids(w.pid))) AS waiters`,
    "COMMIT",
  ].join(";\n");
}

/** Ends the guarded backend, only while it still carries the run's application_name. */
export function watchdogTerminateSql(pid: number, appName: string): string {
  assertTarget(pid, appName);
  return `SELECT pg_catalog.pg_terminate_backend(pid) AS terminated FROM pg_catalog.pg_stat_activity WHERE pid = ${pid} AND application_name = '${appName}'`;
}

export interface LockWaiter {
  pid: number;
  mode: string;
  locktype: string;
  relation: string | null;
}

function rowsOf(result: unknown): Array<Record<string, unknown>> {
  const list = Array.isArray(result) ? result : [result];
  return list.flatMap((r) => ((r as { rows?: Array<Record<string, unknown>> } | null)?.rows ?? []));
}

/** The check's answer, from the results of the statements sent together. */
export function readPollResult(result: unknown): { alive: boolean; waiters: LockWaiter[] } | null {
  const row = rowsOf(result).find((r) => "alive" in r);
  if (!row) return null;
  let raw: unknown = row.waiters;
  if (typeof raw === "string") {
    try {
      raw = JSON.parse(raw);
    } catch {
      raw = [];
    }
  }
  const waiters = (Array.isArray(raw) ? raw : []).map((w) => {
    const o = (w ?? {}) as Record<string, unknown>;
    return { pid: Number(o.pid), mode: String(o.mode ?? ""), locktype: String(o.locktype ?? ""), relation: o.relation == null ? null : String(o.relation) };
  });
  return { alive: row.alive === true || row.alive === "t", waiters };
}

export function describeWaiters(waiters: readonly LockWaiter[]): string {
  const first = waiters[0];
  const article = /^[aeiou]/i.test(first.mode) ? "an" : "a";
  const what = first.relation ? `${article} ${first.mode} on ${first.relation}` : `${article} ${first.mode} (${first.locktype} lock)`;
  const more = waiters.length > 1 ? ` (and ${waiters.length - 1} other session${waiters.length > 2 ? "s" : ""})` : "";
  return `database session ${first.pid} was waiting for ${what} that this run holds${more}`;
}

function formatMs(ms: number): string {
  return ms % 60_000 === 0 ? `${ms / 60_000} min` : `${Math.round(ms / 1000)} s`;
}

function withTimeout<T>(work: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    work,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${what} did not answer within ${Math.round(ms / 1000)} s`)), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function connectClient(connectionString: string, ssl: LockWatchdogOptions["ssl"], log: (line: string) => void): Promise<WatchdogClient> {
  const client = new Client({ connectionString, ssl: ssl ?? undefined, connectionTimeoutMillis: 10_000 });
  client.on("error", (err) => log(`lock watchdog connection error: ${err.message}`));
  await client.connect();
  return client;
}

/**
 * Starts the watchdog and runs its first check before returning, so a
 * watchdog that cannot see the transaction it guards fails here, before the
 * run goes on (the caller then refuses to run).
 */
export async function startLockWatchdog(options: LockWatchdogOptions): Promise<LockWatchdog> {
  assertTarget(options.targetPid, options.targetApplicationName);
  if (!(options.maxTransactionMs > 0)) throw new Error("lock watchdog: maxTransactionMs must be positive");
  const log = options.log ?? (() => undefined);
  const now = options.now ?? Date.now;
  const intervalMs = options.intervalMs ?? WATCHDOG_DEFAULTS.intervalMs;
  const startedAt = options.startedAt ?? now();
  const pollSql = watchdogPollSql(options.targetPid, options.targetApplicationName);
  const terminateSql = watchdogTerminateSql(options.targetPid, options.targetApplicationName);
  const client = options.connect ? await options.connect() : await connectClient(options.connectionString, options.ssl, log);

  let tripped: string | null = null;
  let stopped = false;
  let failures = 0;
  let timer: NodeJS.Timeout | null = null;
  let inFlight: Promise<void> | null = null;
  const stats = { polls: 0, failures: 0, openForMs: 0 };

  const terminate = async (): Promise<boolean> => {
    try {
      const res = await withTimeout(client.query(terminateSql), WATCHDOG_DEFAULTS.queryTimeoutMs, "the termination");
      return rowsOf(res).some((r) => r.terminated === true || r.terminated === "t");
    } catch (err) {
      log(`lock watchdog: could not end the transaction: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  };

  const trip = async (reason: string): Promise<void> => {
    if (tripped || stopped) return;
    tripped = reason;
    if (timer) clearTimeout(timer);
    const ended = await terminate();
    const message = `${reason}. ${
      ended
        ? "The watchdog ended the transaction on the server (pg_terminate_backend); nothing was committed."
        : "The watchdog could not end it from its own connection; the process stops, which ends the transaction on the server."
    }`;
    log(`lock watchdog: ${message}`);
    try {
      options.onTrip(message);
    } catch {
      // the caller's handler must not keep the run going
    }
  };

  /** One check. Returns the answer, or throws. */
  const check = async () => {
    const res = await withTimeout(client.query(pollSql), WATCHDOG_DEFAULTS.queryTimeoutMs, "the lock check");
    const answer = readPollResult(res);
    if (!answer) throw new Error("the lock check returned no row");
    return answer;
  };

  const poll = async (): Promise<void> => {
    if (stopped || tripped) return;
    stats.openForMs = now() - startedAt;
    if (stats.openForMs >= options.maxTransactionMs) {
      await trip(`the transaction reached its ${formatMs(options.maxTransactionMs)} limit`);
      return;
    }
    try {
      const answer = await check();
      if (stopped) return;
      stats.polls++;
      failures = 0;
      if (!answer.alive) await trip("the run's database session is no longer inside its transaction");
      else if (answer.waiters.length) await trip(describeWaiters(answer.waiters));
    } catch (err) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (stopped) return;
      failures++;
      stats.failures++;
      const why = err instanceof Error ? err.message : String(err);
      log(`lock watchdog: a check failed (${failures} of ${WATCHDOG_DEFAULTS.maxConsecutiveFailures}): ${why}`);
      if (failures >= WATCHDOG_DEFAULTS.maxConsecutiveFailures) {
        await trip(`the lock watchdog could not check for waiting sessions ${failures} times in a row (${why})`);
      }
    }
  };

  const schedule = () => {
    if (stopped || tripped) return;
    timer = setTimeout(() => {
      inFlight = poll().finally(() => {
        inFlight = null;
        schedule();
      });
    }, intervalMs);
    // The watchdog never keeps a finished process alive by itself.
    timer.unref?.();
  };

  // The first check: the watchdog must see the transaction it guards.
  let first: { alive: boolean; waiters: LockWaiter[] };
  try {
    first = await check();
  } catch (err) {
    await client.end().catch(() => undefined);
    throw new Error(`lock watchdog: the first check failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!first.alive) {
    await client.end().catch(() => undefined);
    throw new Error("lock watchdog: the guarded transaction is not visible (pg_stat_activity shows no backend with this run's application_name)");
  }
  stats.polls++;
  if (first.waiters.length) await trip(describeWaiters(first.waiters));
  else schedule();

  return {
    get tripped() {
      return tripped;
    },
    stats,
    terminateNow: async (reason: string) => {
      if (stopped) return false;
      tripped = tripped ?? reason;
      if (timer) clearTimeout(timer);
      return terminate();
    },
    stop: async () => {
      if (stopped) return;
      stopped = true;
      if (timer) clearTimeout(timer);
      if (inFlight) await withTimeout(inFlight, WATCHDOG_DEFAULTS.queryTimeoutMs + 2000, "the last lock check").catch(() => undefined);
      await client.end().catch(() => undefined);
    },
  };
}
