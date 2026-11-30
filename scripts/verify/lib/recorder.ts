/**
 * Records the checks of one suite. Each check is announced before it runs and
 * recorded when it ends, as one JSON line in the file the runner passes in
 * PAYVIFY_VERIFY_RESULTS, so a suite stopped by its time limit still leaves
 * every finished check behind, and the check it was running is known.
 *
 * Every detail is passed through redactSecrets before it is printed or
 * written.
 */
import { appendFileSync } from "node:fs";
import type { CheckRecord, CheckResult, ResultsLine, SuiteName, SuiteOptions } from "./types";
import { DEFAULT_SUITE_OPTIONS } from "./types";
import { describeError, redactSecrets, type RedactOptions } from "./sanitize";

/** Thrown inside a check to record it as SKIP with this reason. */
export class SkipCheck extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = "SkipCheck";
  }
}

/** What a check function may return; nothing at all means PASS with no details. */
export type CheckOutcome =
  | void
  | string
  | { result?: CheckResult; details?: string | string[] };

export interface CheckSpec {
  id: string;
  area: string;
  proves: string;
  /** Soft limit for this check alone; the suite's hard limit is the runner's. */
  timeoutMs?: number;
}

/** Joins detail lines, dropping empty ones. */
export function lines(...parts: Array<string | string[] | null | undefined | false>): string {
  return parts
    .flatMap((p) => (Array.isArray(p) ? p : [p]))
    .filter((p): p is string => typeof p === "string" && p.length > 0)
    .join("\n");
}

export function readSuiteOptions(): SuiteOptions {
  try {
    const raw = process.env.PAYVIFY_VERIFY_OPTIONS;
    if (!raw) return { ...DEFAULT_SUITE_OPTIONS };
    return { ...DEFAULT_SUITE_OPTIONS, ...(JSON.parse(raw) as Partial<SuiteOptions>) };
  } catch {
    return { ...DEFAULT_SUITE_OPTIONS };
  }
}

function formatSeconds(ms: number): string {
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export class CheckRecorder {
  readonly suite: SuiteName;
  readonly records: CheckRecord[] = [];
  private readonly resultsPath: string | undefined;
  private readonly redact: RedactOptions;
  private extraSecrets: string[] = [];

  constructor(suite: SuiteName, options: { resultsPath?: string; keepUrlHosts?: string[] } = {}) {
    this.suite = suite;
    this.resultsPath = options.resultsPath ?? process.env.PAYVIFY_VERIFY_RESULTS;
    this.redact = { keepUrlHosts: options.keepUrlHosts ?? [] };
  }

  /** Values generated during the run (test API keys, webhook secrets) that must never be printed. */
  addSecret(value: string): void {
    if (value) this.extraSecrets.push(value);
  }

  clean(text: string): string {
    return redactSecrets(text, { ...this.redact, extraSecrets: this.extraSecrets });
  }

  private write(line: ResultsLine): void {
    if (!this.resultsPath) return;
    try {
      appendFileSync(this.resultsPath, `${JSON.stringify(line)}\n`, "utf8");
    } catch {
      // The runner reports a suite whose file it cannot read.
    }
  }

  note(text: string): void {
    const clean = this.clean(text);
    console.log(`  note ${clean}`);
    this.write({ event: "note", text: clean });
  }

  /** Records a finished check without running anything (for results computed elsewhere). */
  record(spec: CheckSpec, result: CheckResult, details: string, durationMs = 0): CheckRecord {
    const record: CheckRecord = {
      suite: this.suite,
      id: spec.id,
      area: spec.area,
      proves: spec.proves,
      result,
      durationMs: Math.max(0, Math.round(durationMs)),
      details: this.clean(details || ""),
    };
    this.records.push(record);
    this.write({ event: "result", ...record });
    const head = `${result === "PASS" ? "PASS" : result === "FAIL" ? "FAIL" : "SKIP"} ${spec.id} (${formatSeconds(record.durationMs)})`;
    console.log(result === "PASS" ? `  ${head}` : `  ${head}\n${record.details.split("\n").slice(0, 12).map((l) => `       ${l}`).join("\n")}`);
    return record;
  }

  /** Runs one check: a thrown error is a FAIL, a thrown SkipCheck a SKIP. */
  async run(spec: CheckSpec, fn: () => Promise<CheckOutcome> | CheckOutcome): Promise<CheckRecord> {
    this.write({ event: "start", id: spec.id, area: spec.area, proves: spec.proves, at: Date.now() });
    const started = Date.now();
    let timer: NodeJS.Timeout | undefined;
    try {
      const work = Promise.resolve().then(fn);
      const outcome = spec.timeoutMs
        ? await Promise.race([
            work,
            new Promise<never>((_, reject) => {
              timer = setTimeout(
                () => reject(new Error(`did not finish within ${formatSeconds(spec.timeoutMs!)}`)),
                spec.timeoutMs
              );
            }),
          ])
        : await work;
      const elapsed = Date.now() - started;
      if (outcome === undefined || outcome === null) return this.record(spec, "PASS", "", elapsed);
      if (typeof outcome === "string") return this.record(spec, "PASS", outcome, elapsed);
      const details = Array.isArray(outcome.details) ? outcome.details.join("\n") : outcome.details ?? "";
      return this.record(spec, outcome.result ?? "PASS", details, elapsed);
    } catch (err) {
      const elapsed = Date.now() - started;
      if (err instanceof SkipCheck) return this.record(spec, "SKIP", err.message, elapsed);
      const stack =
        err instanceof Error && err.stack && process.env.PAYVIFY_VERIFY_STACKS === "1"
          ? `\n${err.stack.split("\n").slice(1, 6).join("\n")}`
          : "";
      return this.record(spec, "FAIL", describeError(err, { ...this.redact, extraSecrets: this.extraSecrets }) + stack, elapsed);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** Records SKIP for checks that cannot run, with one shared reason. */
  skipAll(specs: CheckSpec[], reason: string): void {
    for (const spec of specs) this.record(spec, "SKIP", reason, 0);
  }

  summary(): { pass: number; fail: number; skip: number } {
    let pass = 0;
    let fail = 0;
    let skip = 0;
    for (const r of this.records) {
      if (r.result === "PASS") pass++;
      else if (r.result === "FAIL") fail++;
      else skip++;
    }
    return { pass, fail, skip };
  }

  /** Prints the summary line and exits once stdout is flushed: 1 when anything failed. */
  finish(): void {
    const { pass, fail, skip } = this.summary();
    console.log(`${this.suite}: ${pass} passed, ${fail} failed, ${skip} skipped`);
    process.stdout.write("", () => process.exit(fail > 0 ? 1 : 0));
  }
}

/** Asserts a condition inside a check; the message becomes the FAIL details. */
export function expect(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
