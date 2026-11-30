// Validates every static SQL statement in the source against the real schema.
// Each one is PREPAREd (parsed and resolved against tables and columns, never
// executed) and dropped again in the same round trip.
require("dotenv").config({ path: ".env.local", quiet: true });
const fs = require("fs");
const path = require("path");
const { Pool } = require("pg");

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(name) && !/seed-/.test(name)) out.push(full);
  }
  return out;
}

let exitCode = 0;
const VERB = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH)\b/i;
const BT = String.fromCharCode(96);

function extract(source) {
  const found = [];
  let skippedInterpolated = 0;
  // Template literals
  const tpl = new RegExp(BT + "([^" + BT + "]*)" + BT, "g");
  let m;
  while ((m = tpl.exec(source))) {
    const body = m[1];
    if (!VERB.test(body)) continue;
    if (body.includes("${")) {
      skippedInterpolated++;
      continue;
    }
    found.push({ sql: body, index: m.index });
  }
  // Double-quoted single-line strings
  const dq = /"((?:SELECT|INSERT|UPDATE|DELETE|WITH)\s[^"\n]*)"/g;
  while ((m = dq.exec(source))) {
    found.push({ sql: m[1], index: m.index });
  }
  return { found, skippedInterpolated };
}

/**
 * The schema changes that db.ts applies at start-up (MARKED_SCHEMA_MIGRATIONS),
 * with their marker keys, read from the source so the check sees the schema
 * the code will run with, not only the one deployed now.
 */
function markedMigrations() {
  const db = fs.readFileSync("src/lib/db.ts", "utf8");
  const start = db.indexOf("const MARKED_SCHEMA_MIGRATIONS");
  const end = db.indexOf("];", start);
  if (start < 0 || end < 0) return [];
  const block = db.slice(start, end);
  const out = [];
  for (const m of block.matchAll(/key:\s*"([^"]+)",\s*sql:\s*("([^"]*)"|([A-Z_][A-Z0-9_]*))/g)) {
    if (m[3] !== undefined) { out.push({ key: m[1], sql: m[3] }); continue; }
    const def = new RegExp("const " + m[4] + " = " + String.fromCharCode(96) + "([\\s\\S]*?)" + String.fromCharCode(96) + ";").exec(db);
    if (def) out.push({ key: m[1], sql: def[1] });
  }
  return out;
}

/**
 * SQL written for another database, such as the example queries in merchant
 * integration guides: "?" placeholders and no "$1" parameter. (No query of
 * this application uses a "?" operator, so outside string literals a "?" is a
 * placeholder.)
 */
function isForeignPlaceholderSql(sql) {
  // WordPress plugin samples (MySQL): table names come from $wpdb, e.g. {$wpdb->prefix}.
  if (sql.includes("$wpdb->")) return true;
  const withoutStrings = sql.replace(/'(?:[^']|'')*'/g, "''");
  return withoutStrings.includes("?") && !/\$\d/.test(withoutStrings);
}

/** Tables a schema change alters or indexes. */
function tablesTouchedBy(sql) {
  const tables = new Set();
  for (const m of sql.matchAll(/ALTER TABLE\s+(?:IF EXISTS\s+)?([a-z_][a-z0-9_]*)/gi)) tables.add(m[1].toLowerCase());
  for (const m of sql.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF NOT EXISTS\s+)?[a-z0-9_]+\s+ON\s+([a-z_][a-z0-9_]*)/gi)) tables.add(m[1].toLowerCase());
  return tables;
}

async function main() {
  const files = walk("src", []);
  const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: false },
    max: 1,
  });
  const c = await pool.connect();
  let total = 0;
  let ok = 0;
  let inconclusive = 0;
  let skipped = 0;
  let foreign = 0;
  const problems = [];
  try {
    // A prepared statement outlives a rollback and, behind a connection pooler,
    // the session too. Names are unique per run and each one is dropped at once.
    const run = "v" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
    // Only changes not yet applied to this database are needed for the check.
    const migrations = markedMigrations();
    const done = new Set(
      (await c.query("SELECT key FROM system_settings WHERE key = ANY($1)", [migrations.map((m) => m.key)])).rows.map((r) => r.key)
    );
    const pending = migrations.filter((m) => !done.has(m.key));

    // Everything happens in one transaction that is rolled back. The pending
    // changes are applied to temporary copies of the tables they touch: a
    // temporary table is private to this session and shadows the real one, so
    // the check never holds a lock on a table production is using.
    await c.query("BEGIN");
    await c.query("SET LOCAL lock_timeout = '3s'");
    const shadowed = [];
    for (const m of pending) {
      for (const table of tablesTouchedBy(m.sql)) {
        if (shadowed.includes(table)) continue;
        const exists = await c.query("SELECT to_regclass($1) IS NOT NULL AS e", ["public." + table]);
        if (!exists.rows[0].e) continue;
        await c.query("CREATE TEMP TABLE " + table + " (LIKE public." + table + " INCLUDING ALL)");
        shadowed.push(table);
      }
    }
    // A table that a pending change creates does not exist yet. It is made a
    // temporary table as well, so nothing is added to the live schema even
    // inside the rolled-back transaction. (A temporary table cannot reference a
    // live one, so such a change must carry no foreign key; none does.)
    const created = [];
    for (const m of pending) {
      const sql = m.sql.replace(/CREATE TABLE IF NOT EXISTS\s+([a-z_][a-z0-9_]*)/gi, (_, name) => {
        if (!shadowed.includes(name.toLowerCase())) created.push(name.toLowerCase() + " (new)");
        return "CREATE TEMP TABLE IF NOT EXISTS " + name;
      });
      await c.query(sql);
    }
    console.log(
      "pending schema changes applied to temporary copies (rolled back afterwards): " +
        (pending.length ? pending.map((m) => m.key).join(", ") + " on " + [...shadowed, ...created].join(", ") : "none")
    );
    let n = 0;
    for (const file of files) {
      const source = fs.readFileSync(file, "utf8");
      const { found, skippedInterpolated } = extract(source);
      skipped += skippedInterpolated;
      for (const item of found) {
        // Not SQL for this database: prose that happens to start with a verb,
        // or a statement with several commands.
        const sql = item.sql.trim().replace(/;\s*$/, "");
        if (!/\b(FROM|INTO|SET|VALUES)\b/i.test(sql) || sql.includes(";")) continue;
        // An example for another database (an integration guide), not a query of this application.
        if (isForeignPlaceholderSql(sql)) {
          foreign++;
          continue;
        }
        total++;
        const line = source.slice(0, item.index).split("\n").length;
        n++;
        // The savepoint is set on its own: a statement that does not even parse
        // fails the whole string it is sent in, and must not take the savepoint
        // with it, or every later check would only see an aborted transaction.
        await c.query("SAVEPOINT s");
        try {
          const name = run + "_" + n;
          await c.query("PREPARE " + name + " AS " + sql + "; DEALLOCATE " + name);
          await c.query("RELEASE SAVEPOINT s");
          ok++;
        } catch (e) {
          await c.query("ROLLBACK TO SAVEPOINT s").catch(() => {});
          await c.query("RELEASE SAVEPOINT s").catch(() => {});
          await c.query("DEALLOCATE ALL").catch(() => {});
          const code = e.code || "";
          // Parameter whose type cannot be inferred without a value: says nothing about the schema.
          if (code === "42P18" || code === "42P08") {
            inconclusive++;
          } else {
            problems.push({ file: file.split(path.sep).join("/"), line, code, message: e.message, sql: sql.replace(/\s+/g, " ").slice(0, 110) });
          }
        }
      }
    }
  } finally {
    await c.query("ROLLBACK").catch(() => {});
    c.release();
    await pool.end();
  }
  console.log("files scanned: " + files.length + " | statements checked: " + total + " | valid: " + ok + " | type could not be inferred (inconclusive): " + inconclusive + " | built at run time, not checked: " + skipped + " | examples for other databases, not checked: " + foreign);
  console.log("problems: " + problems.length);
  if (problems.length > 0) exitCode = 1;
  for (const p of problems) {
    console.log("  " + p.file + ":" + p.line + " [" + p.code + "] " + p.message);
    console.log("      " + p.sql);
  }
}
main()
  .catch((e) => {
    exitCode = 1;
    console.log("ERR", e.message);
  })
  // Exit once the output has been written; problems give a failing exit code.
  .finally(() => process.stdout.write("", () => process.exit(exitCode)));
