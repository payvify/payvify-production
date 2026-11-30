/**
 * The Markdown report of a verification run (verify-report.md).
 *
 * Pure: builds text from the suite runs, no I/O.
 */
import type { CheckRecord, RunResult, SuiteName, SuiteRun } from "./types";
import { SUITE_ORDER } from "./types";

/** Exit codes of `npm run verify`. An interrupted run exits 130 (SIGINT) or 143 (SIGTERM). */
export const EXIT_CODES = { PASS: 0, FAIL: 1, USAGE: 2, INCOMPLETE: 3 } as const;

/** 128 + the signal number, as shells report a process a signal stopped. */
export function exitCodeForSignal(signal: string): number {
  return signal === "SIGTERM" ? 143 : 130;
}

export interface ReportMeta {
  startedAt: string;
  durationMs: number;
  /** Suites asked for on the command line, in run order. */
  suites: SuiteName[];
  /** Suites the run left out on purpose, with the reason. */
  notRequested: Array<{ suite: SuiteName; reason: string }>;
  command: string;
  nodeVersion: string;
  platform: string;
  /** Short commit hash, or "" when unknown. */
  commit: string;
  /** True when the working tree had changes not in that commit. */
  dirty: boolean | null;
  base?: string;
  /** Set when SIGINT or SIGTERM stopped the run: the signal and the requested suites that never started. */
  interrupted?: { signal: string; notRun: SuiteName[] };
}

const SUITE_TITLES: Record<SuiteName, string> = {
  static: "Static (no database, no network)",
  db: "Database (one rolled-back transaction on temporary copies)",
  external: "External (read-only public chain and price APIs)",
  http: "HTTP (requests to the live site)",
};

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(1)} s`;
  const m = Math.floor(s / 60);
  return `${m} min ${Math.round(s - m * 60)} s`;
}

/** Text that is safe inside one Markdown table cell. */
export function tableCell(text: string, max = 160): string {
  const flat = String(text ?? "").replace(/\s+/g, " ").trim();
  const cut = flat.length > max ? `${flat.slice(0, max - 3)}...` : flat;
  return cut.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/</g, "&lt;") || " ";
}

/** A fenced block that cannot be closed early by the text inside it. */
export function codeBlock(text: string): string {
  const longestRun = Math.max(2, ...[...String(text).matchAll(/`+/g)].map((m) => m[0].length));
  const fence = "`".repeat(longestRun + 1);
  return `${fence}text\n${String(text).replace(/\s+$/, "")}\n${fence}`;
}

export interface Counts {
  pass: number;
  fail: number;
  skip: number;
}

export function countResults(checks: readonly CheckRecord[]): Counts {
  const counts: Counts = { pass: 0, fail: 0, skip: 0 };
  for (const c of checks) {
    if (c.result === "PASS") counts.pass++;
    else if (c.result === "FAIL") counts.fail++;
    else counts.skip++;
  }
  return counts;
}

function suiteFailed(run: SuiteRun): boolean {
  // A time limit, a failed check, or a suite that ended without exit code 0
  // (a crash, or killed) all fail the run.
  return run.timedOut || run.exitCode !== 0 || run.checks.some((c) => c.result === "FAIL");
}

/** Requested suites that recorded no PASS at all: everything skipped, or nothing recorded. */
export function suitesWithoutPass(runs: readonly SuiteRun[]): SuiteRun[] {
  return runs.filter((r) => !r.checks.some((c) => c.result === "PASS"));
}

/**
 * INTERRUPTED when a signal stopped the run; FAIL when any check failed or a
 * suite did not end cleanly; INCOMPLETE when nothing failed but a requested
 * suite recorded no PASS (it proved nothing: all its checks were skipped);
 * otherwise PASS.
 */
export function overallResult(runs: readonly SuiteRun[], interruptedBy?: string | null): RunResult {
  if (interruptedBy) return "INTERRUPTED";
  if (runs.some(suiteFailed)) return "FAIL";
  if (!runs.length || suitesWithoutPass(runs).length) return "INCOMPLETE";
  return "PASS";
}

/** The exit code the runner ends with: 0 PASS, 1 FAIL, 3 INCOMPLETE, 130/143 interrupted. */
export function exitCodeFor(runs: readonly SuiteRun[], interruptedBy?: string | null): number {
  const result = overallResult(runs, interruptedBy);
  if (result === "INTERRUPTED") return exitCodeForSignal(String(interruptedBy));
  return EXIT_CODES[result];
}

function suiteStatus(run: SuiteRun): string {
  const counts = countResults(run.checks);
  if (run.interrupted) return "INTERRUPTED";
  if (run.timedOut) return "FAIL (time limit)";
  if (counts.fail > 0) return "FAIL";
  if (run.exitCode !== 0) return "FAIL (crashed)";
  if (counts.pass === 0) return counts.skip > 0 ? "INCOMPLETE (all skipped)" : "INCOMPLETE (no checks)";
  return "PASS";
}

/** One sentence after the counts that says why the result is not PASS. */
function resultReason(result: RunResult, ordered: readonly SuiteRun[], meta: ReportMeta): string {
  if (result === "INTERRUPTED" && meta.interrupted) {
    const during = ordered.filter((r) => r.interrupted).map((r) => r.suite);
    const parts = [`Stopped by ${meta.interrupted.signal}${during.length ? ` during the ${during.join(", ")} suite` : ""}`];
    if (meta.interrupted.notRun.length) parts.push(`not run: ${meta.interrupted.notRun.join(", ")}`);
    return ` ${parts.join("; ")}.`;
  }
  if (result === "INCOMPLETE") {
    const empty = suitesWithoutPass(ordered);
    if (!empty.length) return " No suite ran.";
    return ` ${empty
      .map((r) => {
        const reason = r.checks.find((c) => c.result === "SKIP")?.details.split("\n")[0];
        return `The ${r.suite} suite recorded no passing check${reason ? ` (${tableCell(reason, 200)})` : ""}`;
      })
      .join(". ")}.`;
  }
  return "";
}

export function buildMarkdownReport(meta: ReportMeta, runs: readonly SuiteRun[]): string {
  const ordered = [...runs].sort((a, b) => SUITE_ORDER.indexOf(a.suite) - SUITE_ORDER.indexOf(b.suite));
  const all = ordered.flatMap((r) => r.checks);
  const totals = countResults(all);
  const result = overallResult(ordered, meta.interrupted?.signal);
  const out: string[] = [];

  out.push("# Payvify verification report", "");
  out.push(
    `**Result: ${result}** - ${totals.pass} passed, ${totals.fail} failed, ${totals.skip} skipped, in ${formatDuration(meta.durationMs)}.${resultReason(result, ordered, meta)}`,
    ""
  );
  out.push("| | |", "|---|---|");
  out.push(`| Started | ${tableCell(meta.startedAt)} |`);
  out.push(`| Command | ${tableCell(meta.command, 300)} |`);
  out.push(`| Suites | ${tableCell(meta.suites.join(", ") || "none")} |`);
  if (meta.base) out.push(`| Site | ${tableCell(meta.base)} |`);
  out.push(
    `| Code | ${tableCell(meta.commit ? `${meta.commit}${meta.dirty ? " plus uncommitted changes" : ""}` : "unknown")} |`
  );
  out.push(`| Node | ${tableCell(`${meta.nodeVersion} on ${meta.platform}`)} |`);
  out.push("");

  out.push("## Suites", "");
  out.push("| Suite | Result | Passed | Failed | Skipped | Time |", "|---|---|---|---|---|---|");
  for (const run of ordered) {
    const c = countResults(run.checks);
    out.push(
      `| ${tableCell(SUITE_TITLES[run.suite])} | ${suiteStatus(run)} | ${c.pass} | ${c.fail} | ${c.skip} | ${formatDuration(run.durationMs)} |`
    );
  }
  for (const suite of meta.interrupted?.notRun ?? []) {
    out.push(`| ${tableCell(SUITE_TITLES[suite])} | not run (interrupted) | - | - | - | - |`);
  }
  for (const left of meta.notRequested) {
    out.push(`| ${tableCell(SUITE_TITLES[left.suite])} | not run | - | - | - | - |`);
  }
  out.push("");
  if (meta.notRequested.length) {
    for (const left of meta.notRequested) out.push(`- ${SUITE_TITLES[left.suite]}: ${left.reason}`);
    out.push("");
  }

  const failures = all.filter((c) => c.result === "FAIL");
  if (failures.length) {
    out.push("## Failed checks", "");
    for (const c of failures) {
      out.push(`### FAIL \`${c.id}\``, "");
      out.push(`- Area: ${c.area}`);
      out.push(`- What it proves: ${c.proves}`);
      out.push(`- Time: ${formatDuration(c.durationMs)}`, "");
      if (c.details) out.push(codeBlock(c.details), "");
    }
  }

  const crashed = ordered.filter((r) => r.interrupted || r.timedOut || (r.exitCode !== 0 && !r.checks.some((c) => c.result === "FAIL")));
  if (crashed.length) {
    out.push("## Suites that did not end cleanly", "");
    for (const r of crashed) {
      out.push(
        `- ${r.suite}: ${
          r.interrupted
            ? `stopped by ${meta.interrupted?.signal ?? "a signal"}`
            : r.timedOut
              ? `stopped after its ${formatDuration(r.timeoutMs)} limit`
              : `exited with code ${r.exitCode === null ? "none (killed)" : r.exitCode}`
        }. Checks finished before that are listed below.`
      );
    }
    out.push("");
  }

  const skips = all.filter((c) => c.result === "SKIP");
  if (skips.length) {
    out.push("## Skipped checks", "");
    out.push("| Check | Reason |", "|---|---|");
    for (const c of skips) out.push(`| \`${tableCell(c.id, 80)}\` | ${tableCell(c.details || "no reason given", 300)} |`);
    out.push("");
  }

  out.push("## All checks", "");
  for (const run of ordered) {
    out.push(`### ${SUITE_TITLES[run.suite]}`, "");
    if (run.notes.length) {
      for (const note of run.notes) out.push(`- ${note.replace(/\s+/g, " ")}`);
      out.push("");
    }
    if (!run.checks.length) {
      out.push("No checks were recorded.", "");
      continue;
    }
    out.push("| Result | Check | Area | What it proves | Time | Details |", "|---|---|---|---|---|---|");
    for (const c of run.checks) {
      const firstLine = (c.details || "").split("\n").find((l) => l.trim()) || "";
      const detail = c.result === "FAIL" ? "see Failed checks" : firstLine;
      out.push(
        `| ${c.result} | \`${tableCell(c.id, 80)}\` | ${tableCell(c.area, 40)} | ${tableCell(c.proves, 200)} | ${formatDuration(c.durationMs)} | ${tableCell(detail, 200)} |`
      );
    }
    out.push("");
  }

  out.push("---", "");
  out.push(
    "Generated by `npm run verify` (scripts/verify/run.ts). How to run each suite and what each check proves: docs/VERIFY.md."
  );
  out.push("");
  return out.join("\n");
}
