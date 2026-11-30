import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  asTemporaryMigration,
  classifySql,
  parseMarkedMigrations,
  planTemporaryMigration,
  splitSqlStatements,
  stripSqlLiterals,
  tablesCreatedBy,
  tablesTouchedBy,
  temporaryCreateTable,
} from "../db/sql-guard";
import { RefusedStatementError, SavepointPool } from "../db/pg-wrapper";
import { HarnessRefusal, findSchemaQualifiedSql, harnessOpenResult, openVerifyHarness, runApplicationName } from "../db/harness";
import { UnsafeStatementError, applyTemporaryMigration, enterReadOnly, setServerTransactionTimeout } from "../db/transaction-safety";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

test("exactly BEGIN, COMMIT and ROLLBACK are recognised for the savepoint rewrite", () => {
  assert.equal(classifySql("BEGIN").kind, "begin");
  assert.equal(classifySql("  begin ; ").kind, "begin");
  assert.equal(classifySql("COMMIT").kind, "commit");
  assert.equal(classifySql("ROLLBACK").kind, "rollback");
  assert.equal(classifySql("SELECT 1").kind, "statement");
});

test("every other way to end the transaction, loosen its safety or change the schema is refused", () => {
  const refused = [
    "COMMIT AND CHAIN",
    "END",
    "ABORT",
    "START TRANSACTION",
    "BEGIN ISOLATION LEVEL SERIALIZABLE",
    "ROLLBACK PREPARED 'x'",
    "COMMIT PREPARED 'x'",
    "PREPARE TRANSACTION 'x'",
    "SET TRANSACTION READ WRITE",
    "SET SESSION CHARACTERISTICS AS TRANSACTION READ WRITE",
    "SET LOCAL transaction_read_only = off",
    "set default_transaction_read_only to off",
    "SET search_path TO public",
    "SET ROLE postgres",
    "SET SESSION AUTHORIZATION postgres",
    "RESET ALL",
    "DISCARD TEMP",
    "LOCK TABLE invoices IN SHARE MODE",
    "VACUUM invoices",
    "ANALYZE invoices",
    "EXPLAIN ANALYZE DELETE FROM invoices",
    "CREATE TABLE x (id int)",
    "ALTER TABLE invoices ADD COLUMN x int",
    "DROP TABLE invoices",
    "TRUNCATE invoices",
    "COPY invoices FROM STDIN",
    "DO $$ BEGIN PERFORM 1; END $$",
    "CALL some_procedure()",
    "NOTIFY payments",
    "UPDATE invoices SET status = 'paid'; COMMIT",
    "SELECT 1; END",
  ];
  for (const sql of refused) assert.ok(classifySql(sql).forbidden, `not refused: ${sql}`);
});

test("ordinary statements, savepoints and keywords inside literals or comments are allowed", () => {
  const allowed = [
    "SELECT * FROM invoices WHERE id = $1",
    "SELECT 'COMMIT; DROP TABLE x' AS note",
    "SELECT $$COMMIT$$",
    "SELECT $body$ END $body$",
    "SELECT E'it\\'s ; COMMIT'",
    'SELECT "commit" FROM t',
    "-- COMMIT\nSELECT 1",
    "/* nested /* COMMIT */ still a comment */ SELECT 1",
    "SAVEPOINT pv_a",
    "RELEASE SAVEPOINT pv_a",
    "ROLLBACK TO SAVEPOINT pv_a",
    "ROLLBACK TO pv_a",
    "INSERT INTO rate_limits (key, count, reset_at) VALUES ($1, 1, $2) ON CONFLICT (key) DO UPDATE SET count = rate_limits.count + 1",
    "WITH upd AS (UPDATE invoices SET status = 'paid' WHERE id = $1 RETURNING id) SELECT COUNT(*) FROM upd",
    "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
    "SET LOCAL statement_timeout = '5s'",
    "SHOW transaction_read_only",
    "DELETE FROM rate_limits WHERE reset_at < $1",
  ];
  for (const sql of allowed) assert.equal(classifySql(sql).forbidden, null, `refused: ${sql}`);
  assert.equal(stripSqlLiterals("SELECT 'a;b' -- c;d\n").includes(";"), false);
});

test("the marked migrations of db.ts are read with their SQL, and applied to temporary tables only", () => {
  const migrations = parseMarkedMigrations(readFileSync(join(ROOT, "src/lib/db.ts"), "utf8"));
  assert.ok(migrations.length >= 10, `${migrations.length} migrations`);
  assert.equal(new Set(migrations.map((m) => m.key)).size, migrations.length);
  assert.ok(migrations.every((m) => m.sql.trim().length > 10));
  assert.equal(migrations[0].key, "schema_paid_tx_unique_v1");
  const pageViews = migrations.find((m) => m.key === "schema_page_views_v1");
  assert.ok(pageViews);
  assert.deepEqual(tablesCreatedBy(pageViews.sql), ["page_views"]);
  assert.match(asTemporaryMigration(pageViews.sql), /CREATE TEMP TABLE IF NOT EXISTS page_views/);
  assert.doesNotMatch(asTemporaryMigration(pageViews.sql), /CREATE TABLE IF NOT EXISTS/);
  assert.deepEqual(
    tablesTouchedBy("ALTER TABLE invoices ADD COLUMN x int; CREATE UNIQUE INDEX IF NOT EXISTS i ON fee_ledger (a); ALTER TABLE IF EXISTS ONLY merchants ADD COLUMN y int").sort(),
    ["fee_ledger", "invoices", "merchants"]
  );
});

test("no application SQL names a table as public.<table> (temporary copies could not shadow it)", () => {
  assert.deepEqual(findSchemaQualifiedSql(ROOT), []);
});

// --------------------------------------------------------- the savepoint pool

class FakeClient {
  readonly sent: string[] = [];
  failOn: RegExp | null = null;
  async query(text: string, _values?: unknown[]) {
    this.sent.push(text);
    if (this.failOn && this.failOn.test(text)) {
      const err = new Error("boom") as Error & { code: string };
      err.code = "23505";
      throw err;
    }
    return { rows: [{ ok: 1 }], rowCount: 1, command: "SELECT", fields: [], oid: 0 };
  }
}

const poolOf = (client: FakeClient) => new SavepointPool(client as unknown as ConstructorParameters<typeof SavepointPool>[0]);

test("pool.query runs each statement in its own savepoint, and undoes a failing one alone", async () => {
  const client = new FakeClient();
  const pool = poolOf(client);
  await pool.query("SELECT 1");
  assert.deepEqual(client.sent, ["SAVEPOINT pv_stmt", "SELECT 1", "RELEASE SAVEPOINT pv_stmt"]);
  client.sent.length = 0;
  client.failOn = /^INSERT/;
  await assert.rejects(pool.query("INSERT INTO t VALUES (1)"), /boom/);
  assert.deepEqual(client.sent, ["SAVEPOINT pv_stmt", "INSERT INTO t VALUES (1)", "ROLLBACK TO SAVEPOINT pv_stmt", "RELEASE SAVEPOINT pv_stmt"]);
});

test("a client from connect() turns BEGIN/COMMIT/ROLLBACK into savepoints", async () => {
  const client = new FakeClient();
  const pool = poolOf(client);
  const c = await pool.connect();
  await c.query("BEGIN");
  await c.query("SELECT pg_advisory_xact_lock(1)");
  await c.query("COMMIT");
  c.release();
  assert.deepEqual(client.sent, ["SAVEPOINT pv_tx_1", "SELECT pg_advisory_xact_lock(1)", "RELEASE SAVEPOINT pv_tx_1"]);
  client.sent.length = 0;
  const d = await pool.connect();
  await d.query("BEGIN");
  await d.query("UPDATE t SET a = 1");
  await d.query("ROLLBACK");
  d.release();
  assert.deepEqual(client.sent, ["SAVEPOINT pv_tx_2", "UPDATE t SET a = 1", "ROLLBACK TO SAVEPOINT pv_tx_2", "RELEASE SAVEPOINT pv_tx_2"]);
});

test("COMMIT after a failed statement rolls back, as PostgreSQL does", async () => {
  const client = new FakeClient();
  const pool = poolOf(client);
  const c = await pool.connect();
  await c.query("BEGIN");
  client.failOn = /^INSERT/;
  await assert.rejects(c.query("INSERT INTO t VALUES (1)"));
  client.failOn = null;
  const res = await c.query("COMMIT");
  c.release();
  assert.equal((res as { command: string }).command, "ROLLBACK");
  assert.deepEqual(client.sent.slice(-2), ["ROLLBACK TO SAVEPOINT pv_tx_1", "RELEASE SAVEPOINT pv_tx_1"]);
});

test("transaction control through pool.query is refused and never reaches the server", async () => {
  const client = new FakeClient();
  const pool = poolOf(client);
  for (const sql of ["COMMIT", "BEGIN", "ROLLBACK", "END", "DROP TABLE invoices", "SET LOCAL transaction_read_only = off"]) {
    await assert.rejects(pool.query(sql), RefusedStatementError);
  }
  const c = await pool.connect();
  await assert.rejects(c.query("COMMIT AND CHAIN"), RefusedStatementError);
  await c.query("BEGIN");
  await assert.rejects(c.query("BEGIN"), RefusedStatementError);
  await c.query("ROLLBACK");
  c.release();
  assert.ok(!client.sent.some((s) => /^(COMMIT|END|DROP|BEGIN)/.test(s)), client.sent.join(" | "));
  assert.ok(pool.stats.refused >= 7);
});

test("only one transaction client is out at a time; the next waits for the release", async () => {
  const client = new FakeClient();
  const pool = poolOf(client);
  const first = await pool.connect();
  let secondGranted = false;
  const second = pool.connect().then((c) => {
    secondGranted = true;
    return c;
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(secondGranted, false);
  first.release();
  const c2 = await second;
  assert.equal(secondGranted, true);
  c2.release();
});

test("a plain statement waits while an open transaction has failed, then runs after its rollback", async () => {
  const client = new FakeClient();
  const pool = poolOf(client);
  const c = await pool.connect();
  await c.query("BEGIN");
  client.failOn = /^INSERT/;
  await assert.rejects(c.query("INSERT INTO t VALUES (1)"));
  client.failOn = null;
  const plain = pool.query("SELECT 2");
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(!client.sent.includes("SELECT 2"), "ran inside the failed transaction");
  await c.query("ROLLBACK");
  c.release();
  await plain;
  const order = client.sent.join(" | ");
  assert.ok(order.indexOf("ROLLBACK TO SAVEPOINT pv_tx_1") < order.indexOf("SELECT 2"), order);
});

test("after close() every call throws", async () => {
  const client = new FakeClient();
  const pool = poolOf(client);
  await pool.close();
  await assert.rejects(pool.query("SELECT 1"), /closed/);
  await assert.rejects(pool.connect(), /closed/);
});

test("CREATE TABLE IF NOT EXISTS on a table that exists is answered locally; any other DDL is still refused", async () => {
  const client = new FakeClient();
  const pool = new SavepointPool(client as unknown as ConstructorParameters<typeof SavepointPool>[0], { existingTables: ["content_corrections_backup"] });
  const res = await pool.query("CREATE TABLE IF NOT EXISTS content_corrections_backup (\n  table_name TEXT NOT NULL\n)");
  assert.equal((res as { command: string }).command, "CREATE TABLE");
  const c = await pool.connect();
  await c.query("create table if not exists Content_Corrections_Backup (a int)");
  c.release();
  assert.equal(pool.stats.answeredLocally, 2);
  for (const sql of [
    "CREATE TABLE IF NOT EXISTS other_table (a int)",
    "CREATE TABLE content_corrections_backup (a int)",
    "CREATE TABLE IF NOT EXISTS public.content_corrections_backup (a int)",
    "CREATE TABLE IF NOT EXISTS content_corrections_backup (a int); DROP TABLE invoices",
    "ALTER TABLE content_corrections_backup ADD COLUMN x int",
  ]) {
    await assert.rejects(pool.query(sql), RefusedStatementError, sql);
  }
  assert.deepEqual(client.sent, [], "nothing reached the server");
});

// ------------------------------------------------- refusals: SKIP or FAIL (F34)

test("the harness refuses as a precondition (SKIP) only when the run was not meant to happen now; a defect is a FAIL", async () => {
  const env = process.env as Record<string, string | undefined>;
  const saved = { allow: env.PAYVIFY_VERIFY_ALLOW_PROD, nodeEnv: env.NODE_ENV, url: env.DATABASE_URL };
  const root = mkdtempSync(join(tmpdir(), "pv-harness-"));
  const kindOf = async (projectRoot: string) => {
    try {
      await openVerifyHarness({ projectRoot, log: () => undefined });
    } catch (err) {
      assert.ok(err instanceof HarnessRefusal, String(err));
      return { kind: err.kind, result: harnessOpenResult(err), message: err.message };
    }
    throw new Error("the harness opened");
  };
  try {
    delete env.PAYVIFY_VERIFY_ALLOW_PROD;
    assert.deepEqual((({ kind, result }) => ({ kind, result }))(await kindOf(ROOT)), { kind: "precondition", result: "SKIP" });
    env.PAYVIFY_VERIFY_ALLOW_PROD = "1";
    env.NODE_ENV = "production";
    assert.equal((await kindOf(ROOT)).kind, "precondition");
    env.NODE_ENV = "test";
    delete env.DATABASE_URL;
    assert.equal((await kindOf(ROOT)).kind, "precondition");
    // A project whose SQL names public.<table>: refused before any connection is made, as a defect.
    env.DATABASE_URL = "postgresql://verify:verify@127.0.0.1:1/none";
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "a.ts"), 'export const q = "SELECT * FROM public.invoices";\n');
    const defect = await kindOf(root);
    assert.equal(defect.kind, "defect");
    assert.equal(defect.result, "FAIL");
    assert.match(defect.message, /public\.<table>/);
  } finally {
    for (const [key, value] of [["PAYVIFY_VERIFY_ALLOW_PROD", saved.allow], ["NODE_ENV", saved.nodeEnv], ["DATABASE_URL", saved.url]] as const) {
      if (value === undefined) delete env[key];
      else env[key] = value;
    }
    rmSync(root, { recursive: true, force: true });
  }
  assert.equal(harnessOpenResult(new HarnessRefusal("pending migration x does not apply")), "FAIL");
  assert.equal(harnessOpenResult(new HarnessRefusal("a schema change is in progress", "precondition")), "SKIP");
  assert.equal(harnessOpenResult(new Error("connect ECONNREFUSED")), "FAIL");
  assert.match(runApplicationName("payvify-verify"), /^payvify-verify-[0-9a-f]{8}$/);
  assert.notEqual(runApplicationName("payvify-verify"), runApplicationName("payvify-verify"));
});

// --------------------------------------------- the migration replay (F36)

test("SQL is split into its statements; literals keep their length so positions match", () => {
  const sql = "-- a; comment\nCREATE TABLE a (x TEXT DEFAULT 'b;c');\n/* d; */ ALTER TABLE a ADD COLUMN \"e;f\" int; SELECT $$g;h$$;\n;  ";
  for (const s of [sql, "E'it\\'s ; x'", "'unterminated ; text", "$tag$ body ; $tag$", '"quoted ; name"']) {
    assert.equal(stripSqlLiterals(s).length, s.length, s);
    assert.equal(stripSqlLiterals(s, { keepQuotedIdentifiers: true }).length, s.length, s);
  }
  assert.deepEqual(splitSqlStatements(sql), [
    "-- a; comment\nCREATE TABLE a (x TEXT DEFAULT 'b;c')",
    '/* d; */ ALTER TABLE a ADD COLUMN "e;f" int',
    "SELECT $$g;h$$",
  ]);
});

test("every marked migration of db.ts is replayable: each statement is a change on one unqualified table", () => {
  const migrations = parseMarkedMigrations(readFileSync(join(ROOT, "src/lib/db.ts"), "utf8"));
  for (const m of migrations) {
    const plan = planTemporaryMigration(m.sql);
    assert.deepEqual(plan.refused, [], `${m.key}: ${plan.refused.join("; ")}`);
    assert.ok(plan.steps.length >= 1, m.key);
    for (const step of plan.steps) {
      assert.match(step.target, /^[a-z_][a-z0-9_$]*$/, `${m.key}: ${step.target}`);
      if (step.kind === "create_table") assert.match(stripSqlLiterals(step.sql).trim(), /^CREATE TEMP(ORARY)? TABLE\b/i, `${m.key}: ${step.sql.slice(0, 60)}`);
    }
  }
  const round3 = migrations.find((m) => m.key === "schema_round3_v1");
  if (round3) {
    const steps = planTemporaryMigration(round3.sql).steps;
    assert.ok(steps.some((s) => s.kind === "update" && s.target === "ad_slots"), "the banner UPDATE is checked like any other statement");
    assert.ok(steps.some((s) => s.kind === "create_index" && s.target === "invoices"));
  }
});

test("the replay refuses DDL that could reach a live object, and anything it does not recognise", () => {
  const refused = [
    "DROP INDEX IF EXISTS idx_old",
    "DROP TABLE invoices",
    "ALTER INDEX idx_x RENAME TO idx_y",
    "REINDEX INDEX idx_x",
    "CLUSTER invoices USING idx_x",
    "CREATE TRIGGER t AFTER INSERT ON invoices FOR EACH ROW EXECUTE FUNCTION f()",
    "CREATE POLICY p ON invoices USING (true)",
    "CREATE RULE r AS ON INSERT TO invoices DO INSTEAD NOTHING",
    "CREATE OR REPLACE FUNCTION f() RETURNS int AS $$ SELECT 1 $$ LANGUAGE sql",
    "CREATE VIEW v AS SELECT 1",
    "CREATE SEQUENCE s",
    "CREATE UNLOGGED TABLE u (a int)",
    "DO $$ BEGIN EXECUTE 'DROP TABLE invoices'; END $$",
    "ALTER TABLE invoices RENAME TO invoices_old",
    "ALTER TABLE invoices SET SCHEMA archive",
    "ALTER TABLE invoices INHERIT parent_table",
    "ALTER TABLE invoices ATTACH PARTITION invoices_2026 FOR VALUES IN ('x')",
    "ALTER TABLE invoices ENABLE TRIGGER ALL",
    "ALTER TABLE invoices OWNER TO someone",
    "CREATE TABLE public.audit (a int)",
    "ALTER TABLE public.invoices ADD COLUMN x int",
    "CREATE INDEX idx_a ON public.invoices (a)",
    "CREATE INDEX CONCURRENTLY idx_a ON invoices (a)",
    "CREATE TABLE IF NOT EXISTS other.audit (a int)",
    'ALTER TABLE "invoices" ADD COLUMN x int',
    "WITH gone AS (DELETE FROM invoices RETURNING id) INSERT INTO audit SELECT id FROM gone",
    "INSERT INTO audit SELECT id FROM invoices FOR UPDATE",
    "UPDATE audit SET n = (SELECT nextval('live_seq'))",
    "INSERT INTO audit WITH d AS (DELETE FROM invoices RETURNING id) SELECT id FROM d",
    "TRUNCATE rate_limits",
    "COMMENT ON TABLE invoices IS 'x'",
    "GRANT SELECT ON invoices TO anon",
    "VACUUM invoices",
    "LOCK TABLE invoices",
    "SELECT pg_advisory_lock(1)",
    "SET search_path TO public",
  ];
  for (const sql of refused) {
    const plan = planTemporaryMigration(sql);
    assert.ok(plan.refused.length >= 1, `not refused: ${sql}`);
  }
  // A refused statement anywhere means nothing of the migration runs.
  const mixed = planTemporaryMigration("ALTER TABLE invoices ADD COLUMN a int; DROP INDEX idx_old");
  assert.equal(mixed.refused.length, 1);
});

test("the replay runs the ordinary forms, CREATE TABLE as a temporary table", () => {
  const plan = planTemporaryMigration(`
    CREATE TABLE IF NOT EXISTS page_views (id TEXT PRIMARY KEY, note TEXT DEFAULT 'CREATE TABLE x');
    CREATE /* odd */ TABLE audit_rows (a int);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_pv ON page_views (id);
    CREATE INDEX ON ONLY audit_rows (a);
    ALTER TABLE IF EXISTS ONLY merchants ADD COLUMN IF NOT EXISTS tron_payout_address TEXT NOT NULL DEFAULT '';
    ALTER TABLE invoices ALTER COLUMN network DROP NOT NULL, ADD CONSTRAINT c CHECK (a > 0) NO INHERIT;
    ALTER TABLE invoices RENAME COLUMN a TO b;
    INSERT INTO rate_limits (key, count, reset_at) VALUES ('k', 1, 2) ON CONFLICT (key) DO UPDATE SET count = 2;
    UPDATE ad_slots SET html_code = REPLACE(html_code, 'a', 'b') WHERE slot_key = 'header_banner';
    DELETE FROM rate_limits WHERE key = 'k';
  `);
  assert.deepEqual(plan.refused, []);
  assert.deepEqual(
    plan.steps.map((s) => `${s.kind}:${s.target}${s.ifExists ? "?" : ""}`),
    [
      "create_table:page_views",
      "create_table:audit_rows",
      "create_index:page_views",
      "create_index:audit_rows",
      "alter_table:merchants?",
      "alter_table:invoices",
      "alter_table:invoices",
      "insert:rate_limits",
      "update:ad_slots",
      "delete:rate_limits",
    ]
  );
  assert.match(plan.steps[0].sql, /^CREATE TEMP TABLE IF NOT EXISTS page_views/);
  assert.match(plan.steps[0].sql, /DEFAULT 'CREATE TABLE x'/, "a literal is left as it is");
  assert.equal(plan.steps[1].sql, "CREATE TEMP TABLE audit_rows (a int)");
  assert.equal(temporaryCreateTable("CREATE TEMPORARY TABLE t (a int)"), "CREATE TEMPORARY TABLE t (a int)");
  assert.equal(temporaryCreateTable("ALTER TABLE t ADD COLUMN a int"), null);
});

/** A database stand-in: answers the placement query from a map, records everything else. */
class FakeSafetyClient {
  readonly sent: string[] = [];
  constructor(
    readonly placement: Record<string, "temp" | "live" | "missing">,
    readonly failOn: RegExp | null = null,
    readonly probeCode = "25006"
  ) {}
  async query(text: string, values?: unknown[]) {
    if (text.includes("to_regclass(t.name)")) {
      const names = (values?.[0] as string[]) ?? [];
      return { rows: names.map((name) => ({ name, place: this.placement[name] ?? "missing" })) };
    }
    this.sent.push(text);
    if (this.failOn?.test(text)) throw Object.assign(new Error("does not apply"), { code: "42703" });
    if (text.startsWith("INSERT INTO public.rate_limits")) throw Object.assign(new Error("read-only"), { code: this.probeCode });
    if (text === "SHOW transaction_read_only") return { rows: [{ transaction_read_only: this.sent.includes("SET LOCAL transaction_read_only = on") ? "on" : "off" }] };
    if (text.includes("pg_settings")) return { rows: [] };
    const m = /^CREATE TEMP TABLE (?:IF NOT EXISTS )?([a-z_]+)/i.exec(text.trim());
    if (m) this.placement[m[1].toLowerCase()] = "temp";
    return { rows: [] };
  }
}

test("the replay checks each statement's table before sending it, and stops at a live table", async () => {
  const ok = new FakeSafetyClient({ invoices: "temp", merchants: "temp" });
  const out = await applyTemporaryMigration(
    ok,
    "ALTER TABLE invoices ADD COLUMN a int; CREATE TABLE IF NOT EXISTS page_views (id text); CREATE INDEX IF NOT EXISTS idx_pv ON page_views (id); ALTER TABLE IF EXISTS gone_table ADD COLUMN b int",
    "test migration"
  );
  assert.deepEqual(out.created, ["page_views"]);
  assert.deepEqual(out.skipped, ["gone_table"]);
  assert.equal(out.ran, 3);
  assert.deepEqual(ok.sent, [
    "SAVEPOINT pv_migration",
    "ALTER TABLE invoices ADD COLUMN a int",
    "CREATE TEMP TABLE IF NOT EXISTS page_views (id text)",
    "CREATE INDEX IF NOT EXISTS idx_pv ON page_views (id)",
    "RELEASE SAVEPOINT pv_migration",
  ]);

  // A table without a temporary copy: refused before anything of that statement is sent.
  const live = new FakeSafetyClient({ invoices: "temp", ad_slots: "live" });
  await assert.rejects(applyTemporaryMigration(live, "ALTER TABLE invoices ADD COLUMN a int; UPDATE ad_slots SET x = 1", "m"), (err) => {
    assert.ok(err instanceof UnsafeStatementError);
    assert.match(err.message, /ad_slots, which has no temporary copy/);
    return true;
  });
  assert.ok(!live.sent.some((s) => s.startsWith("UPDATE")), live.sent.join(" | "));
  assert.deepEqual(live.sent.slice(-2), ["ROLLBACK TO SAVEPOINT pv_migration", "RELEASE SAVEPOINT pv_migration"]);

  // A refused statement: nothing at all is sent.
  const refused = new FakeSafetyClient({ invoices: "temp" });
  await assert.rejects(applyTemporaryMigration(refused, "ALTER TABLE invoices ADD COLUMN a int; DROP INDEX idx_old", "m"), UnsafeStatementError);
  assert.deepEqual(refused.sent, []);

  // A statement the database rejects: rolled back to the savepoint, the error passed on.
  const broken = new FakeSafetyClient({ invoices: "temp" }, /ADD COLUMN/);
  await assert.rejects(applyTemporaryMigration(broken, "ALTER TABLE invoices ADD COLUMN a int", "m"), /does not apply/);
  assert.deepEqual(broken.sent.slice(-2), ["ROLLBACK TO SAVEPOINT pv_migration", "RELEASE SAVEPOINT pv_migration"]);
});

test("read-only mode is entered and proved by a refused live write (25006); anything else stops the run", async () => {
  const ok = new FakeSafetyClient({});
  assert.equal(await enterReadOnly(ok), "25006");
  assert.ok(ok.sent.includes("ROLLBACK TO SAVEPOINT pv_probe"));
  await assert.rejects(enterReadOnly(new FakeSafetyClient({}, null, "42501")), /not refused as read-only \(got 42501\)/);
  // A server without transaction_timeout (before PostgreSQL 17): nothing is set.
  const old = new FakeSafetyClient({});
  assert.equal(await setServerTransactionTimeout(old, 60_000), null);
  assert.ok(!old.sent.some((s) => s.includes("transaction_timeout =")));
});
