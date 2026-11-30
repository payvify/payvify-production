import { test } from "node:test";
import assert from "node:assert/strict";
import { buildMarkdownReport, codeBlock, exitCodeFor, overallResult, tableCell, type ReportMeta } from "../lib/report";
import { RunInterruption, parseArgs, parseResultsFile, runSuitesInOrder } from "../run";
import { summariseTap, summariseTscOutput } from "../lib/output-parsers";
import { collectSecretValues, redactSecrets } from "../lib/sanitize";
import type { CheckRecord, SuiteRun } from "../lib/types";

const check = (over: Partial<CheckRecord>): CheckRecord => ({
  suite: "static",
  id: "static.example",
  area: "Example",
  proves: "Something holds.",
  result: "PASS",
  durationMs: 12,
  details: "",
  ...over,
});

const run = (over: Partial<SuiteRun>): SuiteRun => ({
  suite: "static",
  durationMs: 1000,
  exitCode: 0,
  timedOut: false,
  timeoutMs: 60_000,
  checks: [check({})],
  notes: [],
  ...over,
});

const meta: ReportMeta = {
  startedAt: "2026-11-30T12:00:00.000Z",
  durationMs: 65_000,
  suites: ["static"],
  notRequested: [{ suite: "db", reason: "opt-in" }],
  command: "npm run verify",
  nodeVersion: "v26",
  platform: "win32 x64",
  commit: "abc1234",
  dirty: true,
};

test("the result is FAIL on a failed check, a time limit or a crash, and the exit code follows", () => {
  assert.equal(overallResult([run({})]), "PASS");
  assert.equal(exitCodeFor([run({})]), 0);
  assert.equal(overallResult([run({ checks: [check({ result: "FAIL" })], exitCode: 1 })]), "FAIL");
  assert.equal(overallResult([run({ timedOut: true, exitCode: null })]), "FAIL");
  assert.equal(overallResult([run({ exitCode: 3 })]), "FAIL");
  assert.equal(exitCodeFor([run({}), run({ suite: "db", exitCode: 1, checks: [check({ suite: "db", result: "FAIL" })] })]), 1);
  // Some checks skipped next to passing ones: still a PASS (Docker missing for php -l, say).
  assert.equal(overallResult([run({ checks: [check({}), check({ id: "static.php", result: "SKIP" })] })]), "PASS");
});

test("a requested suite that recorded no passing check is INCOMPLETE, never PASS, and exits 3", () => {
  const dbSkipped = run({
    suite: "db",
    checks: [check({ suite: "db", id: "db.harness", result: "SKIP", details: "Not started: set PAYVIFY_VERIFY_ALLOW_PROD=1 to run the database suite." })],
  });
  assert.equal(overallResult([run({}), dbSkipped]), "INCOMPLETE");
  assert.equal(exitCodeFor([run({}), dbSkipped]), 3);
  assert.equal(overallResult([run({ checks: [] })]), "INCOMPLETE", "a suite that recorded nothing proved nothing");
  assert.equal(overallResult([]), "INCOMPLETE");
  // A failure elsewhere still makes the run FAIL.
  assert.equal(overallResult([run({ checks: [check({ result: "FAIL" })], exitCode: 1 }), dbSkipped]), "FAIL");
  const report = buildMarkdownReport({ ...meta, suites: ["static", "db"], notRequested: [] }, [run({}), dbSkipped]);
  assert.match(report, /\*\*Result: INCOMPLETE\*\* - 1 passed, 0 failed, 1 skipped, in 1 min 5 s\. The db suite recorded no passing check \(Not started: set PAYVIFY_VERIFY_ALLOW_PROD=1/);
  assert.match(report, /\| Database \(one rolled-back transaction on temporary copies\) \| INCOMPLETE \(all skipped\) \| 0 \| 0 \| 1 \|/);
});

test("an interrupted run is INTERRUPTED, exits 130 or 143, and the report names the suites that never ran", () => {
  const stopped = run({ suite: "db", exitCode: null, interrupted: true, checks: [check({ suite: "db", id: "db.harness" })] });
  assert.equal(overallResult([run({}), stopped], "SIGINT"), "INTERRUPTED");
  assert.equal(exitCodeFor([run({}), stopped], "SIGINT"), 130);
  assert.equal(exitCodeFor([run({}), stopped], "SIGTERM"), 143);
  const report = buildMarkdownReport({ ...meta, suites: ["static", "db", "external", "http"], notRequested: [], interrupted: { signal: "SIGINT", notRun: ["external", "http"] } }, [
    run({}),
    stopped,
  ]);
  assert.match(report, /\*\*Result: INTERRUPTED\*\* .* Stopped by SIGINT during the db suite; not run: external, http\./);
  assert.match(report, /\| INTERRUPTED \|/);
  assert.match(report, /External \(read-only public chain and price APIs\) \| not run \(interrupted\)/);
  assert.match(report, /- db: stopped by SIGINT\./);
});

test("Ctrl+C stops the running suite and starts no further suite; a second signal exits at once", async () => {
  const killed: string[] = [];
  const exits: number[] = [];
  const interruption = new RunInterruption({
    stopActive: (graceful) => killed.push(graceful ? "graceful" : "now"),
    forceExit: (code) => exits.push(code),
    log: () => undefined,
  });
  const started: string[] = [];
  const { runs, notRun } = await runSuitesInOrder(
    ["static", "db", "external", "http"],
    async (suite) => {
      started.push(suite);
      // The operator presses Ctrl+C while the database suite runs.
      if (suite === "db") interruption.handle("SIGINT");
      return run({ suite, exitCode: suite === "db" ? null : 0 });
    },
    interruption
  );
  assert.deepEqual(started, ["static", "db"], "no suite starts after the signal");
  assert.deepEqual(runs.map((r) => [r.suite, Boolean(r.interrupted)]), [["static", false], ["db", true]]);
  assert.deepEqual(notRun, ["external", "http"]);
  assert.deepEqual(killed, ["graceful"], "the suite gets the signal and a moment to end its transaction");
  assert.deepEqual(exits, []);
  interruption.handle("SIGTERM");
  assert.deepEqual(killed, ["graceful", "now"], "the second signal kills the tree at once");
  assert.deepEqual(exits, [143], "and ends the runner");
  assert.equal(interruption.signal, "SIGINT");

  const calm = new RunInterruption({ stopActive: () => undefined, forceExit: () => undefined, log: () => undefined });
  const all = await runSuitesInOrder(["static", "external"], async (suite) => run({ suite }), calm);
  assert.deepEqual(all.runs.map((r) => r.suite), ["static", "external"]);
  assert.deepEqual(all.notRun, []);
});

test("the report leads with the result, lists failures with details, and escapes table cells", () => {
  const report = buildMarkdownReport(meta, [
    run({
      checks: [
        check({ id: "static.ok" }),
        check({ id: "static.bad", result: "FAIL", details: "line one | with a pipe\n```\nline three" }),
        check({ id: "static.skipped", result: "SKIP", details: "Docker is not reachable." }),
      ],
      exitCode: 1,
    }),
  ]);
  assert.match(report, /^# Payvify verification report/);
  assert.match(report, /\*\*Result: FAIL\*\* - 1 passed, 1 failed, 1 skipped, in 1 min 5 s\./);
  assert.match(report, /### FAIL `static\.bad`/);
  assert.match(report, /````text\nline one \| with a pipe\n```\nline three\n````/);
  assert.match(report, /\| `static\.skipped` \| Docker is not reachable\. \|/);
  assert.match(report, /abc1234 plus uncommitted changes/);
  assert.match(report, /not run/);
  assert.equal(tableCell("a|b\nc"), "a\\|b c");
  assert.equal(codeBlock("x"), "```text\nx\n```");
});

test("command line: static by default, suites by flag, options validated", () => {
  assert.deepEqual(parseArgs([]).suites, ["static"]);
  assert.deepEqual(parseArgs(["--http", "--db"]).suites, ["db", "http"]);
  const all = parseArgs(["--all"]);
  assert.deepEqual(all.suites, ["static", "db", "external", "http"]);
  assert.equal(all.options.contracts, true);
  const custom = parseArgs(["--external", "--report", "out/r.md", "--json", "r.json", "--base", "https://preview.example.com/some/path", "--max-pages", "25"]);
  assert.equal(custom.reportPath, "out/r.md");
  assert.equal(custom.jsonPath, "r.json");
  assert.equal(custom.options.base, "https://preview.example.com");
  assert.equal(custom.options.maxPages, 25);
  assert.throws(() => parseArgs(["--base", "ftp://x"]), /http or https/);
  assert.throws(() => parseArgs(["--report"]), /needs a value/);
  assert.throws(() => parseArgs(["--max-pages", "-1"]), /whole number/);
  assert.throws(() => parseArgs(["--everything"]), /Unknown option/);
});

test("a suite's results file gives finished checks, notes, and the check that was running", () => {
  const lines = [
    JSON.stringify({ event: "start", id: "db.a", area: "A", proves: "a", at: 1 }),
    JSON.stringify({ event: "result", suite: "db", id: "db.a", area: "A", proves: "a", result: "PASS", durationMs: 5, details: "" }),
    JSON.stringify({ event: "note", text: "hello" }),
    "not json",
    JSON.stringify({ event: "start", id: "db.b", area: "B", proves: "b", at: 2 }),
  ].join("\n");
  const parsed = parseResultsFile(lines, "db");
  assert.deepEqual(parsed.checks.map((c) => c.id), ["db.a"]);
  assert.deepEqual(parsed.notes, ["hello"]);
  assert.deepEqual(parsed.running.map((r) => r.id), ["db.b"]);
});

test("tsc and node --test output are summarised", () => {
  const tsc = summariseTscOutput("src/a.ts(3,5): error TS2322: Type 'x' is not assignable.\nsrc\\b.ts(1,1): error TS1005: ';' expected.\nFound 2 errors.");
  assert.equal(tsc.count, 2);
  assert.deepEqual([...tsc.byFile.keys()], ["src/a.ts", "src/b.ts"]);
  const tap = summariseTap(
    [
      "TAP version 13",
      "# Subtest: works",
      "ok 1 - works",
      "# Subtest: breaks",
      "not ok 2 - breaks",
      "  ---",
      "  error: 'expected 1 to equal 2'",
      "  ...",
      "1..2",
      "# tests 2",
      "# pass 1",
      "# fail 1",
      "# skipped 0",
    ].join("\n")
  );
  assert.equal(tap.tests, 2);
  assert.equal(tap.fail, 1);
  assert.deepEqual(tap.failures, ["breaks -- expected 1 to equal 2"]);
});

test("secrets are removed from report text", () => {
  const env = {
    DATABASE_URL: "postgresql://postgres.abc:SuperSecretPassw0rd@aws-0-eu.pooler.supabase.com:6543/postgres",
    BASE_RPC_URL: "https://base-mainnet.g.alchemy.com/v2/AbCdEfGhIjKlMnOpQrStUvWxYz012345",
    ADMIN_MASTER_PIN: "48213",
    NEXT_PUBLIC_APP_URL: "https://payvify.io",
  };
  const secrets = collectSecretValues(env);
  assert.ok(secrets.includes("SuperSecretPassw0rd"));
  assert.ok(!secrets.includes("https://payvify.io"));
  const text = [
    "connect failed to postgresql://postgres.abc:SuperSecretPassw0rd@aws-0-eu.pooler.supabase.com:6543/postgres",
    "HTTP request failed. URL: https://base-mainnet.g.alchemy.com/v2/AbCdEfGhIjKlMnOpQrStUvWxYz012345",
    "pin was 48213",
    "key pvf_live_0123456789abcdef0123456789abcdef0123456789abcdef and whsec_00112233445566778899aabbccddeeff0011223344556677",
    "cookie eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c3JfeCJ9.c2lnbmF0dXJlLXNpZ25hdHVyZQ",
    "stored a1b2c3d4e5f6a1b2c3d4e5f6:00112233445566778899aabbccddeeff:deadbeef",
    "page https://payvify.io/accept/usdc?utm_source=x and https://mainnet.base.org",
  ].join("\n");
  const out = redactSecrets(text, { env });
  for (const leaked of ["SuperSecretPassw0rd", "AbCdEfGhIjKlMnOpQrStUvWxYz012345", "48213", "0123456789abcdef0123456789abcdef0123456789abcdef", "00112233445566778899aabbccddeeff0011223344556677", "c2lnbmF0dXJlLXNpZ25hdHVyZQ", "deadbeef"]) {
    assert.ok(!out.includes(leaked), `leaked ${leaked}:\n${out}`);
  }
  assert.match(out, /https:\/\/payvify\.io\/accept\/usdc\?utm_source=x/);
  assert.match(out, /https:\/\/mainnet\.base\.org/);
  // A provider URL that is not in the environment still loses its path and query.
  const masked = redactSecrets("error at https://rpc.ankr.com/eth/0123456789abcdef0123456789abcdef?x=1 and https://node.example/key/abc", { env: {} });
  assert.equal(masked, "error at https://rpc.ankr.com/... and https://node.example/...");
  assert.equal(redactSecrets("see https://payvify.io/docs?apikey=abc123def", { env: {} }), "see https://payvify.io/docs?apikey=%5Bredacted%5D");
});
