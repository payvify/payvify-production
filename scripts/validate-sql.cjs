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
  const problems = [];
  try {
    // A prepared statement outlives a rollback and, behind a connection pooler,
    // the session too. Names are unique per run and each one is dropped at once.
    const run = "v" + Date.now().toString(36) + Math.floor(Math.random() * 1e6).toString(36);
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
        total++;
        const line = source.slice(0, item.index).split("\n").length;
        n++;
        try {
          const name = run + "_" + n;
          // One round trip: both commands run in a single implicit transaction, so
          // a statement that fails to prepare leaves nothing behind.
          await c.query("PREPARE " + name + " AS " + sql + "; DEALLOCATE " + name);
          ok++;
        } catch (e) {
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
    c.release();
    await pool.end();
  }
  console.log("files scanned: " + files.length + " | statements checked: " + total + " | valid: " + ok + " | type could not be inferred (inconclusive): " + inconclusive + " | built at run time, not checked: " + skipped);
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
