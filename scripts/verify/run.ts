/**
 * npm run verify - checks that what Payvify offers works, and writes the
 * results to verify-report.md.
 *
 *   npm run verify                         static suite only (the default)
 *   npm run verify -- --external           read-only public chain and price APIs
 *   PAYVIFY_VERIFY_ALLOW_PROD=1 npm run verify -- --db
 *                                          the database suite: one transaction on
 *                                          temporary copies, rolled back
 *   npm run verify -- --http --base https://payvify.io
 *                                          requests to the live site
 *   npm run verify -- --all                every suite
 *
 * Options:
 *   --report <path>     where to write the Markdown report (default verify-report.md)
 *   --json <path>       also write every check as JSON
 *   --base <url>        site for the HTTP suite (default https://payvify.io)
 *   --contracts         also run the Hardhat contract tests in the static suite
 *   --max-pages <n>     crawl at most n sitemap URLs in the HTTP suite
 *
 * Each suite runs in its own child process with a hard time limit; the process
 * tree is killed when the limit is reached and the checks that finished are
 * still reported. Ctrl+C or SIGTERM stops the running suite (it gets the
 * signal and 4 seconds to end its database transaction on the server, then
 * its process tree is killed), starts no further suite, writes the report of
 * what finished and exits with 130 (SIGINT) or 143 (SIGTERM); a second signal
 * kills the tree and exits at once.
 *
 * Exit codes: 0 PASS; 1 FAIL (a check failed or a suite did not end
 * cleanly); 2 bad command line; 3 INCOMPLETE (nothing failed, but a requested
 * suite recorded no passing check, e.g. the database suite was not allowed to
 * start); 130/143 interrupted. docs/VERIFY.md describes every check.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import type { CheckRecord, ResultsLine, SuiteName, SuiteOptions, SuiteRun } from "./lib/types";
import { DEFAULT_SUITE_OPTIONS, SUITE_ORDER } from "./lib/types";
import { EXIT_CODES, buildMarkdownReport, countResults, exitCodeFor, exitCodeForSignal, formatDuration, overallResult } from "./lib/report";
import { killTree, runNode } from "./lib/spawn";
import { redactSecrets } from "./lib/sanitize";

const ROOT = resolve(fileURLToPath(new URL("../..", import.meta.url)));

/** Hard time limit of each suite's child process. */
export const SUITE_TIMEOUT_MS: Record<SuiteName, number> = {
  static: 35 * 60_000,
  db: 9 * 60_000,
  external: 6 * 60_000,
  http: 25 * 60_000,
};

export interface RunnerArgs {
  suites: SuiteName[];
  reportPath: string;
  jsonPath: string | null;
  options: SuiteOptions;
  help: boolean;
}

/** Parses the command line. Throws on an unknown or incomplete option. Pure. */
export function parseArgs(argv: readonly string[]): RunnerArgs {
  const wanted = new Set<SuiteName>();
  let reportPath = "verify-report.md";
  let jsonPath: string | null = null;
  const options: SuiteOptions = { ...DEFAULT_SUITE_OPTIONS };
  let help = false;
  const value = (i: number, flag: string): string => {
    const v = argv[i + 1];
    if (!v || v.startsWith("--")) throw new Error(`${flag} needs a value`);
    return v;
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "--static":
      case "--db":
      case "--external":
      case "--http":
        wanted.add(arg.slice(2) as SuiteName);
        break;
      case "--all":
        for (const s of SUITE_ORDER) wanted.add(s);
        options.contracts = true;
        break;
      case "--contracts":
        options.contracts = true;
        break;
      case "--report":
        reportPath = value(i, arg);
        i++;
        break;
      case "--json":
        jsonPath = value(i, arg);
        i++;
        break;
      case "--base": {
        const raw = value(i, arg);
        i++;
        let url: URL;
        try {
          url = new URL(raw);
        } catch {
          throw new Error(`--base must be a URL, got "${raw}"`);
        }
        if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error("--base must be http or https");
        options.base = `${url.protocol}//${url.host}`;
        break;
      }
      case "--max-pages": {
        const n = Number(value(i, arg));
        i++;
        if (!Number.isInteger(n) || n < 0) throw new Error("--max-pages must be a whole number");
        options.maxPages = n;
        break;
      }
      case "--help":
      case "-h":
        help = true;
        break;
      default:
        throw new Error(`Unknown option "${arg}". Run with --help for the list.`);
    }
  }
  const suites = wanted.size ? SUITE_ORDER.filter((s) => wanted.has(s)) : (["static"] as SuiteName[]);
  return { suites, reportPath, jsonPath, options, help };
}

/** Reads a suite's results file: finished checks, notes, and checks still running. */
export function parseResultsFile(text: string, suite: SuiteName): { checks: CheckRecord[]; notes: string[]; running: Array<{ id: string; area: string; proves: string; at: number }> } {
  const checks: CheckRecord[] = [];
  const notes: string[] = [];
  const started = new Map<string, { id: string; area: string; proves: string; at: number }>();
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    let parsed: ResultsLine;
    try {
      parsed = JSON.parse(line) as ResultsLine;
    } catch {
      continue;
    }
    if (parsed.event === "start") started.set(parsed.id, parsed);
    else if (parsed.event === "note") notes.push(parsed.text);
    else if (parsed.event === "result") {
      const { event: _event, ...record } = parsed;
      checks.push({ ...record, suite });
      started.delete(record.id);
    }
  }
  return { checks, notes, running: [...started.values()] };
}

const HELP = `npm run verify [-- options]

Suites (several may be given; --static is the default):
  --static      type checks, unit tests, plugin builds and checks, route-guard
                audit, coverage matrix (no database, no network)
  --db          database suite on temporary copies in one rolled-back
                transaction; needs PAYVIFY_VERIFY_ALLOW_PROD=1
  --external    read-only public chain, RPC and price APIs
  --http        requests to the live site (--base, default https://payvify.io)
  --all         every suite, plus --contracts

Options:
  --report <path>   Markdown report (default verify-report.md)
  --json <path>     also write the checks as JSON
  --base <url>      site for --http
  --contracts       run the Hardhat contract tests in the static suite
  --max-pages <n>   crawl at most n sitemap URLs (--http)

Exit codes: 0 PASS, 1 FAIL, 2 bad command line, 3 INCOMPLETE (a requested
suite recorded no passing check), 130/143 stopped by Ctrl+C/SIGTERM (the
running suite is stopped and no further suite starts).

See docs/VERIFY.md.`;

function gitInfo(): { commit: string; dirty: boolean | null } {
  try {
    const head = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8", windowsHide: true, timeout: 10_000 });
    const status = spawnSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8", windowsHide: true, timeout: 20_000 });
    return {
      commit: head.status === 0 ? head.stdout.trim() : "",
      dirty: status.status === 0 ? status.stdout.trim().length > 0 : null,
    };
  } catch {
    return { commit: "", dirty: null };
  }
}

/**
 * What SIGINT and SIGTERM do to a run. The first signal stops the running
 * suite's process tree and marks the run interrupted, so no further suite
 * starts (the report of what finished is still written). A second signal
 * exits at once.
 */
export class RunInterruption {
  signal: NodeJS.Signals | null = null;

  constructor(
    private readonly hooks: {
      /**
       * Stops the running suite's process tree, if any. Gracefully: the suite
       * gets the signal and a few seconds to end its database transaction on
       * the server, then the tree is killed. Not gracefully: killed at once.
       */
      stopActive: (graceful: boolean) => void;
      /** Ends the runner now. */
      forceExit: (code: number) => void;
      log: (line: string) => void;
    }
  ) {}

  get interrupted(): boolean {
    return this.signal !== null;
  }

  handle(signal: NodeJS.Signals): void {
    if (this.signal) {
      this.hooks.log(`${signal} again: stopping now, without a report.`);
      this.hooks.stopActive(false);
      this.hooks.forceExit(exitCodeForSignal(signal));
      return;
    }
    this.signal = signal;
    this.hooks.log(`${signal}: stopping the running suite; no further suite will start. The report of what finished is written next (press Ctrl+C again to stop at once).`);
    this.hooks.stopActive(true);
  }
}

/** Time a suite gets after the signal to end its database transaction itself, before its tree is killed. */
export const SUITE_STOP_GRACE_MS = 4000;

/**
 * Stops a suite's process tree: with `graceful`, the suite's process group
 * gets the signal first (on Windows the console's Ctrl+C has reached it
 * already) and the tree is killed SUITE_STOP_GRACE_MS later if it is still
 * there; otherwise it is killed at once.
 */
function stopSuiteTree(pid: number, signal: NodeJS.Signals, graceful: boolean, stillRunning: () => boolean): void {
  if (!graceful) {
    killTree(pid);
    return;
  }
  if (process.platform !== "win32") {
    try {
      process.kill(-pid, signal);
    } catch {
      // already gone
    }
  }
  setTimeout(() => {
    if (stillRunning()) killTree(pid);
  }, SUITE_STOP_GRACE_MS).unref();
}

/**
 * Runs the suites one after another and stops starting new ones once the run
 * is interrupted. A suite that was running when the signal came is marked
 * interrupted; the suites that never started are returned as notRun.
 */
export async function runSuitesInOrder(
  suites: readonly SuiteName[],
  runOne: (suite: SuiteName) => Promise<SuiteRun>,
  interruption: Pick<RunInterruption, "interrupted">
): Promise<{ runs: SuiteRun[]; notRun: SuiteName[] }> {
  const runs: SuiteRun[] = [];
  for (const [i, suite] of suites.entries()) {
    if (interruption.interrupted) return { runs, notRun: suites.slice(i) };
    const run = await runOne(suite);
    if (interruption.interrupted) run.interrupted = true;
    runs.push(run);
  }
  return { runs, notRun: [] };
}

let activeChildPid: number | null = null;

async function runSuite(suite: SuiteName, options: SuiteOptions, workDir: string, interruption: RunInterruption): Promise<SuiteRun> {
  const resultsPath = join(workDir, `${suite}.jsonl`);
  writeFileSync(resultsPath, "", "utf8");
  const timeoutMs = SUITE_TIMEOUT_MS[suite];
  console.log(`\n== ${suite} suite (time limit ${formatDuration(timeoutMs)})`);
  const script = join(ROOT, "scripts", "verify", "suites", `${suite}.ts`);
  const result = await runNode(["--import", "tsx", script], {
    cwd: ROOT,
    env: {
      ...process.env,
      PAYVIFY_VERIFY_RESULTS: resultsPath,
      PAYVIFY_VERIFY_OPTIONS: JSON.stringify(options),
    },
    timeoutMs,
    echo: true,
    echoPrefix: "",
    onSpawn: (pid) => {
      activeChildPid = pid;
    },
  });
  activeChildPid = null;
  let text = "";
  try {
    text = readFileSync(resultsPath, "utf8");
  } catch {
    text = "";
  }
  const parsed = parseResultsFile(text, suite);
  const checks = [...parsed.checks];
  for (const running of parsed.running) {
    checks.push({
      suite,
      id: running.id,
      area: running.area,
      proves: running.proves,
      result: "FAIL",
      durationMs: Date.now() - running.at,
      details: interruption.signal
        ? `The run was interrupted (${interruption.signal}) while this check was running; the suite's process was stopped, so the check did not finish.`
        : result.timedOut
          ? `The suite reached its ${formatDuration(timeoutMs)} time limit while this check was running; its process was stopped.`
          : "The suite process ended while this check was running.",
    });
  }
  if (result.startError) {
    checks.push({
      suite,
      id: `${suite}.start`,
      area: "Runner",
      proves: "The suite's process could start.",
      result: "FAIL",
      durationMs: result.durationMs,
      details: redactSecrets(result.startError),
    });
  } else if (!result.timedOut && result.exitCode !== 0 && !checks.some((c) => c.result === "FAIL")) {
    checks.push({
      suite,
      id: `${suite}.process`,
      area: "Runner",
      proves: "The suite's process ended cleanly.",
      result: "FAIL",
      durationMs: result.durationMs,
      details: interruption.signal
        ? `The run was interrupted (${interruption.signal}); the suite's process was stopped before it finished.`
        : redactSecrets(
            `Exit code ${result.exitCode ?? "none"}${result.signal ? ` (signal ${result.signal})` : ""}.\n${result.stderr.split(/\r?\n/).slice(-25).join("\n")}`
          ),
    });
  }
  return {
    suite,
    durationMs: result.durationMs,
    exitCode: result.exitCode,
    timedOut: result.timedOut,
    timeoutMs,
    checks,
    notes: parsed.notes,
  };
}

async function main(): Promise<number> {
  let args: RunnerArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(err instanceof Error ? err.message : String(err));
    console.error(HELP);
    return EXIT_CODES.USAGE;
  }
  if (args.help) {
    console.log(HELP);
    return 0;
  }

  const startedAtMs = Date.now();
  const workDir = mkdtempSync(join(tmpdir(), "payvify-verify-"));
  const removeWorkDir = () => {
    try {
      rmSync(workDir, { recursive: true, force: true });
    } catch {
      // temporary folder; the system cleans it eventually
    }
  };
  // A signal stops the running suite and the run: no further suite starts.
  const interruption: RunInterruption = new RunInterruption({
    stopActive: (graceful) => {
      const pid = activeChildPid;
      if (pid) stopSuiteTree(pid, interruption.signal ?? "SIGINT", graceful, () => activeChildPid === pid);
    },
    forceExit: (code) => {
      removeWorkDir();
      process.exit(code);
    },
    log: (line) => console.error(`\n${line}`),
  });
  process.on("SIGINT", () => interruption.handle("SIGINT"));
  process.on("SIGTERM", () => interruption.handle("SIGTERM"));

  let runs: SuiteRun[] = [];
  let notRun: SuiteName[] = [];
  try {
    ({ runs, notRun } = await runSuitesInOrder(args.suites, (suite) => runSuite(suite, args.options, workDir, interruption), interruption));
  } finally {
    removeWorkDir();
  }
  const interruptedBy = interruption.signal;

  const git = gitInfo();
  const notRequested = SUITE_ORDER.filter((s) => !args.suites.includes(s)).map((suite) => ({
    suite,
    reason:
      suite === "db"
        ? "opt-in: add --db and set PAYVIFY_VERIFY_ALLOW_PROD=1."
        : suite === "http"
          ? "opt-in: add --http (and --base)."
          : `add --${suite} to run it.`,
  }));
  const report = buildMarkdownReport(
    {
      startedAt: new Date(startedAtMs).toISOString(),
      durationMs: Date.now() - startedAtMs,
      suites: args.suites,
      notRequested,
      command: redactSecrets(`npm run verify -- ${process.argv.slice(2).join(" ")}`.trim()),
      nodeVersion: process.version,
      platform: `${process.platform} ${process.arch}`,
      commit: git.commit,
      dirty: git.dirty,
      base: args.suites.includes("http") ? args.options.base : undefined,
      interrupted: interruptedBy ? { signal: interruptedBy, notRun } : undefined,
    },
    runs
  );
  const reportPath = resolve(ROOT, args.reportPath);
  writeFileSync(reportPath, report, "utf8");
  const result = overallResult(runs, interruptedBy);
  if (args.jsonPath) {
    writeFileSync(
      resolve(ROOT, args.jsonPath),
      JSON.stringify({ result, interrupted: interruptedBy ? { signal: interruptedBy, notRun } : null, runs }, null, 2),
      "utf8"
    );
  }

  const totals = countResults(runs.flatMap((r) => r.checks));
  console.log(
    `\n${result}: ${totals.pass} passed, ${totals.fail} failed, ${totals.skip} skipped in ${formatDuration(Date.now() - startedAtMs)}${
      interruptedBy ? ` (stopped by ${interruptedBy}${notRun.length ? `; not run: ${notRun.join(", ")}` : ""})` : ""
    }`
  );
  console.log(`Report: ${reportPath}${existsSync(reportPath) ? "" : " (not written)"}`);
  return exitCodeFor(runs, interruptedBy);
}

const isEntry = (() => {
  try {
    return resolve(process.argv[1] || "") === resolve(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (isEntry) {
  main()
    .then((code) => process.stdout.write("", () => process.exit(code)))
    .catch((err) => {
      console.error(redactSecrets(err instanceof Error ? err.stack || err.message : String(err)));
      process.stdout.write("", () => process.exit(1));
    });
}
