/**
 * Steps shared by every test transaction on the live database: the database
 * suite's harness (harness.ts) and the end-to-end scripts' transaction
 * (scripts/e2e/_tx.ts).
 *
 *  - applyTemporaryMigration: replays a schema change on the temporary copies
 *    only. The SQL is split into statements and vetted first
 *    (planTemporaryMigration): only CREATE TABLE (run as CREATE TEMP TABLE),
 *    ALTER TABLE, CREATE INDEX ... ON, INSERT, UPDATE and DELETE run, and
 *    before each one the table it names is checked to be this session's
 *    temporary copy. Anything else is refused and nothing runs.
 *  - enterReadOnly: SET LOCAL transaction_read_only = on, then proves that a
 *    write to a live table is refused (SQLSTATE 25006).
 *  - setServerTransactionTimeout: where the server has transaction_timeout
 *    (PostgreSQL 17 and later), the server itself ends the transaction after
 *    the limit, whatever happens to this process.
 */
import { planTemporaryMigration } from "./sql-guard";

/** The part of a pg client these steps use. */
export interface SafetyClient {
  query(text: string, values?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
}

/** A step was refused because it could reach a live object; nothing of it ran. */
export class UnsafeStatementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeStatementError";
  }
}

export type Placement = "temp" | "live" | "missing";

/** Where each unqualified name resolves: this session's temporary schema, a live schema, or nowhere. */
export async function placementOf(client: SafetyClient, names: readonly string[]): Promise<Map<string, Placement>> {
  const res = await client.query(
    `SELECT t.name,
            CASE WHEN to_regclass(t.name) IS NULL THEN 'missing'
                 WHEN (SELECT c.relnamespace = pg_my_temp_schema() FROM pg_class c WHERE c.oid = to_regclass(t.name)) THEN 'temp'
                 ELSE 'live' END AS place
       FROM unnest($1::text[]) AS t(name)`,
    [[...names]]
  );
  const out = new Map<string, Placement>();
  for (const row of res.rows) out.set(String(row.name), (String(row.place) as Placement) || "missing");
  return out;
}

export interface TemporaryMigrationResult {
  /** Tables the migration created (as temporary tables). */
  created: string[];
  /** Statements run. */
  ran: number;
  /** ALTER TABLE IF EXISTS statements skipped because no such table exists. */
  skipped: string[];
}

/**
 * Replays `sql` on the temporary copies, inside a savepoint: on any error
 * nothing of it is left. Throws UnsafeStatementError when a statement is
 * refused or names a table that is not a temporary copy (nothing is sent for
 * it), or the database's own error when a statement does not apply.
 */
export async function applyTemporaryMigration(client: SafetyClient, sql: string, label: string): Promise<TemporaryMigrationResult> {
  const plan = planTemporaryMigration(sql);
  if (plan.refused.length) throw new UnsafeStatementError(`${label} was not run: ${plan.refused.join("; ")}`);
  const result: TemporaryMigrationResult = { created: [], ran: 0, skipped: [] };
  await client.query("SAVEPOINT pv_migration");
  try {
    for (const step of plan.steps) {
      if (step.kind !== "create_table") {
        const place = (await placementOf(client, [step.target])).get(step.target) ?? "missing";
        if (place === "live") throw new UnsafeStatementError(`${label} changes ${step.target}, which has no temporary copy`);
        if (place === "missing") {
          if (step.ifExists) {
            result.skipped.push(step.target);
            continue;
          }
          throw new UnsafeStatementError(`${label} changes ${step.target}, which does not exist`);
        }
      }
      await client.query(step.sql);
      result.ran++;
      if (step.kind === "create_table") {
        const place = (await placementOf(client, [step.target])).get(step.target);
        if (place !== "temp") throw new UnsafeStatementError(`${label}: ${step.target} did not become a temporary table`);
        if (!result.created.includes(step.target)) result.created.push(step.target);
      }
    }
    await client.query("RELEASE SAVEPOINT pv_migration");
    return result;
  } catch (err) {
    await client.query("ROLLBACK TO SAVEPOINT pv_migration").catch(() => undefined);
    await client.query("RELEASE SAVEPOINT pv_migration").catch(() => undefined);
    throw err;
  }
}

/** The SQLSTATE PostgreSQL gives a write in a read-only transaction. */
export const READ_ONLY_SQLSTATE = "25006";

/**
 * Makes the rest of the transaction read-only for live tables (temporary
 * tables still take writes) and proves it with a write to a live table that
 * must be refused. Returns the SQLSTATE of that refusal; throws
 * UnsafeStatementError when the transaction did not become read-only.
 */
export async function enterReadOnly(client: SafetyClient): Promise<string> {
  await client.query("SET LOCAL transaction_read_only = on");
  const shown = (await client.query("SHOW transaction_read_only")).rows[0]?.transaction_read_only;
  if (shown !== "on") throw new UnsafeStatementError("the transaction did not become read-only");
  let code = "";
  await client.query("SAVEPOINT pv_probe");
  try {
    await client.query("INSERT INTO public.rate_limits (key, count, reset_at) SELECT 'pv_probe', 0, 0 WHERE false");
    code = "none";
  } catch (err) {
    code = String((err as { code?: unknown }).code ?? "error");
  }
  await client.query("ROLLBACK TO SAVEPOINT pv_probe");
  await client.query("RELEASE SAVEPOINT pv_probe");
  if (code !== READ_ONLY_SQLSTATE) throw new UnsafeStatementError(`a test write to a live table was not refused as read-only (got ${code})`);
  return code;
}

/**
 * SET LOCAL transaction_timeout where the server has it (PostgreSQL 17+): the
 * server then ends the session once the transaction has been open that long,
 * even if this process hangs. Returns the value set, or null when the server
 * does not have the setting.
 */
export async function setServerTransactionTimeout(client: SafetyClient, ms: number): Promise<string | null> {
  const has = await client.query("SELECT 1 AS one FROM pg_catalog.pg_settings WHERE name = 'transaction_timeout'");
  if (!has.rows.length) return null;
  const value = `${Math.max(1000, Math.round(ms))}ms`;
  await client.query(`SET LOCAL transaction_timeout = '${value}'`);
  return value;
}
