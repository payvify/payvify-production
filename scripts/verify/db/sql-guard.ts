/**
 * Classifies SQL the application sends while it runs inside the verifier's
 * single rolled-back transaction. Exactly "BEGIN", "COMMIT" and "ROLLBACK"
 * (what db.ts withRawTransaction sends) are recognised so the wrapper can turn
 * them into savepoints; every other statement that could end the transaction,
 * change the session's safety settings or alter the schema is refused before
 * it reaches the server.
 *
 * Pure.
 */

export type SqlKind = "begin" | "commit" | "rollback" | "statement";

export interface SqlVerdict {
  kind: SqlKind;
  /** Why the statement is refused, or null when it may run. */
  forbidden: string | null;
}

/**
 * The SQL with comments, string literals (including E'' and dollar-quoted
 * bodies) and quoted identifiers replaced by spaces, so keywords inside them
 * are never mistaken for statements. The result has exactly the length of the
 * input, so a position in it is the same position in the SQL.
 *
 * `keepQuotedIdentifiers` leaves "quoted identifiers" as they are (the
 * migration replay refuses them instead of reading past them).
 */
export function stripSqlLiterals(sql: string, options: { keepQuotedIdentifiers?: boolean } = {}): string {
  let out = "";
  let i = 0;
  const n = sql.length;
  while (i < n) {
    const c = sql[i];
    const next = sql[i + 1];
    if (c === "-" && next === "-") {
      const end = sql.indexOf("\n", i);
      const stop = end === -1 ? n : end;
      out += " ".repeat(stop - i);
      i = stop;
      continue;
    }
    if (c === "/" && next === "*") {
      // Block comments nest in PostgreSQL.
      let depth = 0;
      let j = i;
      while (j < n) {
        if (sql[j] === "/" && sql[j + 1] === "*") {
          depth++;
          j += 2;
          continue;
        }
        if (sql[j] === "*" && sql[j + 1] === "/") {
          depth--;
          j += 2;
          if (depth === 0) break;
          continue;
        }
        j++;
      }
      out += " ".repeat(Math.min(j, n) - i);
      i = Math.min(j, n);
      continue;
    }
    if (c === "'") {
      let j = i + 1;
      const backslashEscapes = i > 0 && /[eE]/.test(sql[i - 1]) && !/[A-Za-z0-9_]/.test(sql[i - 2] || "");
      while (j < n) {
        if (backslashEscapes && sql[j] === "\\") {
          j += 2;
          continue;
        }
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      out += `'${" ".repeat(Math.max(0, Math.min(j, n) - i - 1))}`;
      i = Math.min(j + 1, n);
      if (j < n) out += "'";
      continue;
    }
    if (c === '"') {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') {
            j += 2;
            continue;
          }
          break;
        }
        j++;
      }
      out += options.keepQuotedIdentifiers ? sql.slice(i, Math.min(j + 1, n)) : " ".repeat(Math.min(j + 1, n) - i);
      i = Math.min(j + 1, n);
      continue;
    }
    if (c === "$") {
      const tag = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(sql.slice(i));
      // $1, $2 are parameters, not dollar quotes.
      if (tag && !/^\$\d/.test(sql.slice(i))) {
        const close = sql.indexOf(tag[0], i + tag[0].length);
        const stop = close === -1 ? n : close + tag[0].length;
        out += " ".repeat(stop - i);
        i = stop;
        continue;
      }
    }
    out += c;
    i++;
  }
  return out;
}

/**
 * Leading words that end or change the transaction, the session's safety
 * settings, or the schema. Schema changes are the one group a caller may allow
 * (the end-to-end scripts apply migrations to their temporary copies).
 */
const FORBIDDEN_START: ReadonlyArray<[RegExp, string, "transaction" | "session" | "schema"]> = [
  [/^(BEGIN|START)\b/, "starts a transaction", "transaction"],
  [/^(COMMIT|END)\b/, "commits the transaction", "transaction"],
  [/^ABORT\b/, "aborts the transaction", "transaction"],
  [/^ROLLBACK\b(?!\s+(WORK\s+|TRANSACTION\s+)?TO\b)/, "rolls back the whole transaction", "transaction"],
  [/^PREPARE\s+TRANSACTION\b/, "prepares a two-phase commit", "transaction"],
  [/^SET\s+(SESSION\s+|LOCAL\s+)?(TRANSACTION|CHARACTERISTICS|SESSION\s+CHARACTERISTICS)\b/, "changes the transaction mode", "transaction"],
  [
    /^SET\s+(SESSION\s+|LOCAL\s+)?(TRANSACTION_READ_ONLY|DEFAULT_TRANSACTION_READ_ONLY|SEARCH_PATH|ROLE|SESSION\s+AUTHORIZATION|TRANSACTION_ISOLATION|DEFAULT_TRANSACTION_ISOLATION|TEMP_TABLESPACES)\b/,
    "changes a setting the verifier's safety relies on",
    "session",
  ],
  [/^RESET\b/, "resets session settings", "session"],
  [/^DISCARD\b/, "discards the temporary tables", "session"],
  [/^LOCK\b/, "locks a table", "session"],
  [/^(VACUUM|ANALYZE|ANALYSE|CLUSTER|REINDEX|CHECKPOINT|REFRESH)\b/, "maintains tables", "session"],
  [/^EXPLAIN\b[^;]*\bANALY[SZ]E\b/, "executes the explained statement", "session"],
  [/^(LISTEN|UNLISTEN|NOTIFY)\b/, "uses notifications", "session"],
  [/^COPY\b/, "copies data in or out", "session"],
  [/^(DO|CALL)\b/, "runs procedural code", "session"],
  [/^(CREATE|ALTER|DROP|TRUNCATE|GRANT|REVOKE|COMMENT|SECURITY\s+LABEL|IMPORT|LOAD|REASSIGN)\b/, "changes the schema or permissions", "schema"],
];

/** The statements of a SQL text, upper-cased with single spaces, literals removed. */
export function sqlStatements(sql: string): string[] {
  return stripSqlLiterals(sql)
    .split(";")
    .map((s) => s.replace(/\s+/g, " ").trim().toUpperCase())
    .filter((s) => s.length > 0);
}

export function classifySql(sql: string, options: { allowSchemaChanges?: boolean } = {}): SqlVerdict {
  const statements = sqlStatements(sql);
  if (statements.length === 1) {
    const only = statements[0];
    if (only === "BEGIN") return { kind: "begin", forbidden: null };
    if (only === "COMMIT") return { kind: "commit", forbidden: null };
    if (only === "ROLLBACK") return { kind: "rollback", forbidden: null };
  }
  for (const statement of statements) {
    for (const [pattern, reason, group] of FORBIDDEN_START) {
      if (group === "schema" && options.allowSchemaChanges) continue;
      if (pattern.test(statement)) {
        return { kind: "statement", forbidden: `"${statement.slice(0, 60)}" ${reason}` };
      }
    }
  }
  return { kind: "statement", forbidden: null };
}

/** Tables a schema change alters or indexes (for applying pending migrations to temporary copies). */
export function tablesTouchedBy(sql: string): string[] {
  const tables = new Set<string>();
  const stripped = stripSqlLiterals(sql);
  for (const m of stripped.matchAll(/ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:ONLY\s+)?([A-Za-z_][A-Za-z0-9_]*)/gi)) tables.add(m[1].toLowerCase());
  for (const m of stripped.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?[A-Za-z0-9_]*\s*ON\s+(?:ONLY\s+)?([A-Za-z_][A-Za-z0-9_]*)/gi)) {
    tables.add(m[1].toLowerCase());
  }
  return [...tables];
}

/** Tables a schema change creates. */
export function tablesCreatedBy(sql: string): string[] {
  const stripped = stripSqlLiterals(sql);
  return [...stripped.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)/gi)].map((m) => m[1].toLowerCase());
}

/** The migration with every CREATE TABLE made a temporary table. */
export function asTemporaryMigration(sql: string): string {
  return sql.replace(/CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)/gi, (_m, ifNot: string | undefined, name: string) => `CREATE TEMP TABLE ${ifNot ? "IF NOT EXISTS " : ""}${name}`);
}

/**
 * The statements of a SQL text as written (comments and literals kept),
 * split at the semicolons that end a statement; empty statements dropped.
 */
export function splitSqlStatements(sql: string): string[] {
  const stripped = stripSqlLiterals(sql);
  const out: string[] = [];
  let start = 0;
  for (let i = 0; i <= stripped.length; i++) {
    if (i < stripped.length && stripped[i] !== ";") continue;
    if (stripped.slice(start, i).trim()) out.push(sql.slice(start, i).trim());
    start = i + 1;
  }
  return out;
}

export type MigrationStepKind = "create_table" | "alter_table" | "create_index" | "insert" | "update" | "delete";

/** One statement of a migration, as the replay runs it on the temporary copies. */
export interface MigrationStep {
  kind: MigrationStepKind;
  /** The table the statement creates or changes: unqualified, lower case. */
  target: string;
  /** What is sent: the statement as written, with CREATE TABLE made CREATE TEMP TABLE. */
  sql: string;
  /** ALTER TABLE IF EXISTS: skipped when no table of that name exists at all. */
  ifExists: boolean;
}

export interface MigrationPlan {
  steps: MigrationStep[];
  /** Statements the replay will not run, with the reason. When any is refused, none runs. */
  refused: string[];
}

/** A table name; never the keywords that may stand in front of one. */
const IDENT = "(?!(?:IF|ONLY|ON)\\b)([A-Z_][A-Z0-9_$]*)";
/** A name followed by a dot is schema-qualified, which the replay refuses. */
const NOT_QUALIFIED = "(?![A-Z0-9_$]*\\s*\\.)";

/** Leading forms the replay runs, each on one table that must be a temporary copy. */
const MIGRATION_FORMS: ReadonlyArray<{ kind: MigrationStepKind; re: RegExp; target: number; ifExists?: number }> = [
  { kind: "create_table", re: new RegExp(`^CREATE (?:(?:TEMP|TEMPORARY) )?TABLE (?:IF NOT EXISTS )?${NOT_QUALIFIED}${IDENT}`), target: 1 },
  { kind: "alter_table", re: new RegExp(`^ALTER TABLE (IF EXISTS )?(?:ONLY )?${NOT_QUALIFIED}${IDENT}`), target: 2, ifExists: 1 },
  {
    kind: "create_index",
    re: new RegExp(`^CREATE (?:UNIQUE )?INDEX (?:IF NOT EXISTS )?(?:${NOT_QUALIFIED}[A-Z_][A-Z0-9_$]* )?ON (?:ONLY )?${NOT_QUALIFIED}${IDENT}`),
    target: 1,
  },
  { kind: "insert", re: new RegExp(`^INSERT INTO ${NOT_QUALIFIED}${IDENT}`), target: 1 },
  { kind: "update", re: new RegExp(`^UPDATE (?:ONLY )?${NOT_QUALIFIED}${IDENT}`), target: 1 },
  { kind: "delete", re: new RegExp(`^DELETE FROM (?:ONLY )?${NOT_QUALIFIED}${IDENT}`), target: 1 },
];

/** Parts of an allowed statement that would still reach beyond its temporary table. */
const MIGRATION_REFUSED_PARTS: ReadonlyArray<[RegExp, string]> = [
  [/\bPUBLIC\s*\./, "names an object as public.<name>, which a temporary copy cannot shadow"],
  [/\b(NEXTVAL|SETVAL)\s*\(/, "advances a sequence, which a rollback does not undo"],
  [/\bFOR (NO KEY )?UPDATE\b|\bFOR (KEY )?SHARE\b/, "locks rows"],
  [/\bCONCURRENTLY\b/, "builds an index concurrently, which cannot run inside the transaction"],
  [/\bRENAME TO\b/, "renames the table, after which its name would reach the live table"],
  [/\bSET SCHEMA\b/, "moves an object to another schema"],
  [/\bINHERIT [A-Z_]|\bINHERITS\b/, "links a table to another table"],
  [/\b(ATTACH|DETACH) PARTITION\b|\bPARTITION OF\b/, "attaches a partition"],
  [/\bOWNER TO\b|\bSET TABLESPACE\b|\bSET (UN)?LOGGED\b|\bCLUSTER ON\b|\bREPLICA IDENTITY\b/, "changes storage or ownership"],
  [/\b(ENABLE|DISABLE) (ALWAYS |REPLICA )?(TRIGGER|RULE)\b/, "switches triggers or rules"],
];

/** A second data-modifying clause inside a statement (a CTE or a nested write). */
const NESTED_WRITE = /\bINSERT INTO\b|\bDELETE FROM\b|\bMERGE INTO\b|\bTRUNCATE\b|(?<!\bDO )(?<!\bFOR )(?<!\bKEY )\bUPDATE (?!SET\b)[A-Z_]/;

/**
 * How a pending migration of db.ts is replayed on the temporary copies, one
 * statement at a time. Only CREATE TABLE (run as CREATE TEMP TABLE), ALTER
 * TABLE, CREATE [UNIQUE] INDEX ... ON, INSERT, UPDATE and DELETE are allowed,
 * each naming one unqualified table; the caller checks before each statement
 * that the table is a temporary copy. Everything else is refused: DROP,
 * ALTER INDEX, REINDEX, CLUSTER, triggers, policies, rules, functions,
 * procedural blocks, quoted identifiers, schema-qualified names, sequences,
 * row locks, and any statement that is not recognised.
 *
 * Pure.
 */
export function planTemporaryMigration(sql: string): MigrationPlan {
  const steps: MigrationStep[] = [];
  const refused: string[] = [];
  for (const statement of splitSqlStatements(sql)) {
    const visible = stripSqlLiterals(statement, { keepQuotedIdentifiers: true });
    const normal = visible.replace(/\s+/g, " ").trim().toUpperCase();
    const label = `"${normal.slice(0, 70)}${normal.length > 70 ? "..." : ""}"`;
    if (normal.includes('"')) {
      refused.push(`${label} uses a quoted identifier, which the replay cannot check`);
      continue;
    }
    const form = MIGRATION_FORMS.map((f) => ({ f, m: f.re.exec(normal) })).find((x) => x.m);
    if (!form || !form.m) {
      refused.push(`${label} is not a change the replay runs (CREATE TABLE, ALTER TABLE, CREATE INDEX, INSERT, UPDATE or DELETE on one table)`);
      continue;
    }
    const part = MIGRATION_REFUSED_PARTS.find(([re]) => re.test(normal));
    if (part) {
      refused.push(`${label} ${part[1]}`);
      continue;
    }
    const { f, m } = form;
    if (["insert", "update", "delete"].includes(f.kind) && NESTED_WRITE.test(normal.slice(m[0].length))) {
      refused.push(`${label} writes a second table inside the statement`);
      continue;
    }
    const text = f.kind === "create_table" ? temporaryCreateTable(statement) : statement;
    if (text === null) {
      refused.push(`${label} could not be turned into CREATE TEMP TABLE`);
      continue;
    }
    steps.push({ kind: f.kind, target: m[f.target].toLowerCase(), sql: text, ifExists: f.ifExists !== undefined && Boolean(m[f.ifExists]) });
  }
  return { steps, refused };
}

/**
 * A CREATE TABLE statement made CREATE TEMP TABLE, with the keywords found
 * outside comments and literals (a comment between CREATE and TABLE cannot
 * leave a permanent CREATE TABLE behind). Null when it does not start so.
 */
export function temporaryCreateTable(statement: string): string | null {
  const visible = stripSqlLiterals(statement);
  const m = /^(\s*)CREATE\s+(?:(TEMP|TEMPORARY)\s+)?TABLE\b/i.exec(visible);
  if (!m) return null;
  if (m[2]) return statement;
  return `${statement.slice(0, m[1].length)}CREATE TEMP TABLE${statement.slice(m[0].length)}`;
}

/**
 * The marked schema migrations of db.ts (MARKED_SCHEMA_MIGRATIONS), read from
 * its source: [{key, sql}], in order. Constants referenced by name are
 * resolved to their template literals.
 */
export function parseMarkedMigrations(dbSource: string): Array<{ key: string; sql: string }> {
  const start = dbSource.indexOf("const MARKED_SCHEMA_MIGRATIONS");
  if (start < 0) return [];
  const end = dbSource.indexOf("];", start);
  if (end < 0) return [];
  const block = dbSource.slice(start, end);
  const out: Array<{ key: string; sql: string }> = [];
  for (const m of block.matchAll(/key:\s*"([^"]+)",\s*sql:\s*(?:"([^"]*)"|([A-Z_][A-Z0-9_]*))/g)) {
    if (m[2] !== undefined) {
      out.push({ key: m[1], sql: m[2] });
      continue;
    }
    const def = new RegExp(`const ${m[3]} = \`([\\s\\S]*?)\`;`).exec(dbSource);
    if (def) out.push({ key: m[1], sql: def[1] });
  }
  return out;
}
