/**
 * Lets application code run unchanged inside ONE database transaction that is
 * always rolled back. Installed as globalThis.__payvifyPgPool, which db.ts
 * getPool() returns.
 *
 * - pool.query(): every statement runs inside its own savepoint, so a failing
 *   statement (an expected unique violation the code retries, say) is undone
 *   alone instead of aborting the whole transaction, as autocommit would.
 * - pool.connect(): a client whose exact "BEGIN" / "COMMIT" / "ROLLBACK" (what
 *   withRawTransaction sends) become SAVEPOINT / RELEASE / ROLLBACK TO. Only
 *   one such client is out at a time.
 * - Anything else that could end the transaction, change the session's safety
 *   settings or alter the schema is refused before it reaches the server
 *   (sql-guard.ts).
 * - CREATE TABLE IF NOT EXISTS on a table that exists (it has a temporary
 *   copy) is answered here as the no-op it is: the transaction is read-only,
 *   where PostgreSQL refuses any CREATE, even one that would do nothing.
 * - Statements are sent one at a time, in order.
 *
 * After close() every call throws, so work that outlives the run can never
 * reach the database on a new connection.
 */
import type { Client, QueryResult } from "pg";
import { classifySql, sqlStatements } from "./sql-guard";

export class RefusedStatementError extends Error {
  readonly sql: string;
  constructor(reason: string, sql: string) {
    super(`Refused by the verify harness: ${reason}`);
    this.name = "RefusedStatementError";
    this.sql = sql.slice(0, 200);
  }
}

type QueryInput = string | { text: string; values?: unknown[] };

function normalise(input: QueryInput, params?: unknown[]): { text: string; values: unknown[] | undefined } {
  if (typeof input === "string") return { text: input, values: params };
  return { text: input.text, values: params ?? input.values };
}

function emptyResult(command: string): QueryResult {
  return { command, rowCount: null, oid: 0, fields: [], rows: [] } as unknown as QueryResult;
}

function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(`verify harness: ${what} did not finish within ${Math.round(ms / 1000)} s`)), ms);
    }),
  ]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

class Lease {
  /** Savepoint of the open application transaction, or null between BEGIN/COMMIT pairs. */
  savepoint: string | null = null;
  /** True after a statement failed inside the open application transaction. */
  aborted = false;
  released = false;
  private resolveDone!: () => void;
  readonly done: Promise<void> = new Promise((resolve) => {
    this.resolveDone = resolve;
  });

  constructor(private readonly pool: SavepointPool) {}

  query = async (input: QueryInput, params?: unknown[]): Promise<QueryResult> => {
    if (this.released) throw new Error("verify harness: query on a released client");
    const { text, values } = normalise(input, params);
    if (this.pool.answersLocally(text)) return emptyResult("CREATE TABLE");
    const verdict = this.pool.check(text);
    if (verdict.kind === "begin") {
      if (this.savepoint) throw this.pool.refuse("BEGIN inside an open transaction", text);
      const name = this.pool.nextName("pv_tx");
      await this.pool.turn(() => this.pool.raw(`SAVEPOINT ${name}`));
      this.savepoint = name;
      this.aborted = false;
      return emptyResult("BEGIN");
    }
    if (verdict.kind === "commit" || verdict.kind === "rollback") {
      const name = this.savepoint;
      if (!name) return emptyResult(verdict.kind === "commit" ? "COMMIT" : "ROLLBACK");
      const rollback = verdict.kind === "rollback" || this.aborted;
      await this.pool.turn(async () => {
        if (rollback) await this.pool.raw(`ROLLBACK TO SAVEPOINT ${name}`);
        await this.pool.raw(`RELEASE SAVEPOINT ${name}`);
      });
      this.savepoint = null;
      this.aborted = false;
      if (verdict.kind === "commit" && rollback) {
        // As PostgreSQL does: COMMIT of a failed transaction rolls it back.
        return emptyResult("ROLLBACK");
      }
      return emptyResult(verdict.kind === "commit" ? "COMMIT" : "ROLLBACK");
    }
    if (!this.savepoint) return this.pool.query(text, values);
    return this.pool.turn(async () => {
      try {
        return await this.pool.raw(text, values);
      } catch (err) {
        this.aborted = true;
        throw err;
      }
    });
  };

  release = (): void => {
    if (this.released) return;
    this.released = true;
    const name = this.savepoint;
    const finish = () => {
      this.pool.leaseEnded(this);
      this.resolveDone();
    };
    if (name) {
      // Released without COMMIT or ROLLBACK: undo it, as returning a client to the pool would.
      this.savepoint = null;
      void this.pool
        .turn(async () => {
          await this.pool.raw(`ROLLBACK TO SAVEPOINT ${name}`).catch(() => undefined);
          await this.pool.raw(`RELEASE SAVEPOINT ${name}`).catch(() => undefined);
        })
        .finally(finish);
    } else {
      finish();
    }
  };
}

export interface PoolStats {
  statements: number;
  transactions: number;
  refused: number;
  /** CREATE TABLE IF NOT EXISTS on an existing table, answered without the server. */
  answeredLocally: number;
}

export interface SavepointPoolOptions {
  /**
   * Let CREATE/ALTER/DROP through to the server. Neither the database suite
   * nor the end-to-end scripts set it: their transactions are read-only for
   * live tables, and schema changes belong in the migration replay.
   */
  allowSchemaChanges?: boolean;
  /** Tables that exist (as temporary copies): CREATE TABLE IF NOT EXISTS on them is answered locally. */
  existingTables?: Iterable<string>;
}

export class SavepointPool {
  private queue: Promise<unknown> = Promise.resolve();
  private active: Lease | null = null;
  private seq = 0;
  private closed = false;
  private readonly existing: Set<string>;
  readonly stats: PoolStats = { statements: 0, transactions: 0, refused: 0, answeredLocally: 0 };
  readonly refusals: string[] = [];

  constructor(
    private readonly client: Client,
    private readonly options: SavepointPoolOptions = {}
  ) {
    this.existing = new Set([...(options.existingTables ?? [])].map((t) => t.toLowerCase()));
  }

  /**
   * True for exactly one CREATE TABLE IF NOT EXISTS naming an existing table:
   * the statement does nothing on the server, so it is answered here.
   */
  answersLocally(text: string): boolean {
    if (this.closed) throw new Error("verify harness: the transaction is closed; no more database access in this run");
    if (!this.existing.size) return false;
    const statements = sqlStatements(text);
    if (statements.length !== 1) return false;
    const m = /^CREATE TABLE IF NOT EXISTS ([A-Z_][A-Z0-9_$]*)(?![A-Z0-9_$]*\s*\.)/.exec(statements[0]);
    if (!m || !this.existing.has(m[1].toLowerCase())) return false;
    this.stats.answeredLocally++;
    return true;
  }

  /** Runs work when every earlier statement has finished. */
  turn<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Sends a statement as it is (harness use and the lease's own statements). */
  raw(text: string, values?: unknown[]): Promise<QueryResult> {
    this.stats.statements++;
    return values === undefined ? this.client.query(text) : this.client.query(text, values);
  }

  nextName(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${this.seq}`;
  }

  check(text: string) {
    if (this.closed) throw new Error("verify harness: the transaction is closed; no more database access in this run");
    const verdict = classifySql(text, { allowSchemaChanges: this.options.allowSchemaChanges });
    if (verdict.forbidden) throw this.refuse(verdict.forbidden, text);
    return verdict;
  }

  refuse(reason: string, sql: string): RefusedStatementError {
    this.stats.refused++;
    const err = new RefusedStatementError(reason, sql);
    if (this.refusals.length < 50) this.refusals.push(err.message);
    return err;
  }

  /** pool.query(): one statement in its own savepoint. */
  query = async (input: QueryInput, params?: unknown[]): Promise<QueryResult> => {
    const { text, values } = normalise(input, params);
    if (this.answersLocally(text)) return emptyResult("CREATE TABLE");
    const verdict = this.check(text);
    if (verdict.kind !== "statement") {
      throw this.refuse(`${verdict.kind.toUpperCase()} sent through pool.query (only a client from connect() may)`, text);
    }
    for (let attempt = 0; ; attempt++) {
      const outcome = await this.turn(async () => {
        // A failed application transaction must be rolled back before anything else runs.
        if (this.active?.aborted) return { wait: true as const };
        await this.raw("SAVEPOINT pv_stmt");
        try {
          const res = await this.raw(text, values);
          await this.raw("RELEASE SAVEPOINT pv_stmt");
          return { wait: false as const, res };
        } catch (err) {
          await this.raw("ROLLBACK TO SAVEPOINT pv_stmt").catch(() => undefined);
          await this.raw("RELEASE SAVEPOINT pv_stmt").catch(() => undefined);
          throw err;
        }
      });
      if (!outcome.wait) return outcome.res;
      if (attempt > 3) throw new Error("verify harness: a failed transaction was never rolled back");
      await withTimeout(this.active ? this.active.done : Promise.resolve(), 60_000, "a failed transaction");
    }
  };

  /** pool.connect(): one transaction client at a time. */
  connect = async () => {
    this.check("SELECT 1");
    while (this.active) {
      await withTimeout(this.active.done, 60_000, "an earlier transaction (nested transactions are not supported)");
    }
    const lease = new Lease(this);
    this.active = lease;
    this.stats.transactions++;
    return { query: lease.query, release: lease.release };
  };

  leaseEnded(lease: Lease): void {
    if (this.active === lease) this.active = null;
  }

  on = (): this => this;
  removeListener = (): this => this;
  end = async (): Promise<void> => undefined;

  /** Waits for every queued statement, then refuses all further access. */
  async close(): Promise<void> {
    await this.queue.catch(() => undefined);
    this.closed = true;
  }

  get isClosed(): boolean {
    return this.closed;
  }
}

/** The pool db.ts gets after the run: every call throws. */
export const CLOSED_POOL = {
  query: async () => {
    throw new Error("verify harness: the transaction is closed; no more database access in this run");
  },
  connect: async () => {
    throw new Error("verify harness: the transaction is closed; no more database access in this run");
  },
  on: () => CLOSED_POOL,
  end: async () => undefined,
};
