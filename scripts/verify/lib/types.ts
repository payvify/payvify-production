/**
 * Shapes shared by the verification runner (scripts/verify/run.ts), the suites
 * it starts in child processes and the report builder.
 *
 * Pure: no I/O.
 */

export type CheckResult = "PASS" | "FAIL" | "SKIP";

/**
 * The result of a whole run:
 * - PASS: every requested suite ended cleanly, recorded at least one PASS
 *   and no FAIL;
 * - FAIL: a check failed, or a suite crashed or reached its time limit;
 * - INCOMPLETE: nothing failed, but a requested suite recorded no PASS at all
 *   (every check skipped, or none recorded), so it proved nothing;
 * - INTERRUPTED: the run was stopped by SIGINT or SIGTERM.
 */
export type RunResult = "PASS" | "FAIL" | "INCOMPLETE" | "INTERRUPTED";

/** One finished check, as a suite records it and the report prints it. */
export interface CheckRecord {
  /** The suite that ran it: "static", "db", "external" or "http". */
  suite: SuiteName;
  /** Stable dotted id, e.g. "static.typecheck" or "db.rail.base.USDC". */
  id: string;
  /** Short grouping label, e.g. "Type checks", "Route guards". */
  area: string;
  /** One sentence: what a PASS of this check proves. */
  proves: string;
  result: CheckResult;
  durationMs: number;
  /** Plain text, may span lines. Secrets are removed before it is written. */
  details: string;
}

export type SuiteName = "static" | "db" | "external" | "http";

export const SUITE_ORDER: readonly SuiteName[] = ["static", "db", "external", "http"];

/** A line a suite appends to its results file (JSON per line). */
export type ResultsLine =
  | { event: "start"; id: string; area: string; proves: string; at: number }
  | ({ event: "result" } & CheckRecord)
  | { event: "note"; text: string };

/** What the runner knows about one suite after its child process ended. */
export interface SuiteRun {
  suite: SuiteName;
  /** Wall time of the child process. */
  durationMs: number;
  exitCode: number | null;
  timedOut: boolean;
  /** Time limit the runner gave the suite. */
  timeoutMs: number;
  checks: CheckRecord[];
  /** Notes the suite wrote (context for the report, never secrets). */
  notes: string[];
  /** The run was interrupted (SIGINT/SIGTERM) while this suite ran, and its process was stopped. */
  interrupted?: boolean;
}

/** Options the runner hands to every suite through PAYVIFY_VERIFY_OPTIONS (JSON). */
export interface SuiteOptions {
  /** Base URL of the site for the HTTP suite, without a trailing slash. */
  base: string;
  /** Run the Hardhat contract tests in the static suite. */
  contracts: boolean;
  /** Limit the HTTP crawl to this many sitemap URLs (0: all). */
  maxPages: number;
}

export const DEFAULT_SUITE_OPTIONS: SuiteOptions = {
  base: "https://payvify.io",
  contracts: false,
  maxPages: 0,
};
