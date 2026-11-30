import { setSystemSetting } from "@/lib/db";

/**
 * Each run leaves its time and outcome in system_settings, where the admin
 * system check reads them:
 *   cron_sweep_last_run_at / cron_sweep_last_result
 *   cron_maintenance_last_run_at / cron_maintenance_last_result
 * The time is ISO; the result is JSON of at most 2000 characters.
 */

export type CronRunKind = "sweep" | "maintenance";

export const CRON_RESULT_MAX_CHARS = 2000;

export function cronRunSettingKeys(kind: CronRunKind): { lastRunAt: string; lastResult: string } {
  return {
    lastRunAt: `cron_${kind}_last_run_at`,
    lastResult: `cron_${kind}_last_result`,
  };
}

function stringify(value: unknown): string | null {
  try {
    return JSON.stringify(value, (_key, v) => (typeof v === "bigint" ? v.toString() : v)) ?? null;
  } catch {
    return null;
  }
}

function shortenStrings(value: unknown, maxLen: number, depth = 0): unknown {
  if (typeof value === "string") {
    return value.length > maxLen ? `${value.slice(0, maxLen)}...` : value;
  }
  if (depth > 6 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    const items = value.slice(0, 10).map((v) => shortenStrings(v, maxLen, depth + 1));
    return value.length > 10 ? [...items, `(${value.length - 10} more)`] : items;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    out[k] = shortenStrings(v, maxLen, depth + 1);
  }
  return out;
}

/** Fields that stay when a result has to be cut down to fit. */
const KEPT_FIELDS = new Set(["ok", "startedAt", "durationMs", "error", "skipped", "truncated"]);

/**
 * The run result as JSON of at most `maxChars` characters, always valid JSON.
 * A result that is too long first has its long strings and lists shortened,
 * then loses its largest fields (never `ok`, the times or the error), and is
 * marked `"truncated": true`.
 */
export function serializeCronResult(
  result: Record<string, unknown>,
  maxChars = CRON_RESULT_MAX_CHARS
): string {
  const okValue = result.ok === true;
  const minimal = JSON.stringify({ ok: okValue, truncated: true });
  const full = stringify(result);
  if (full !== null && full.length <= maxChars) return full;

  const shortened: Record<string, unknown> = {
    ...(shortenStrings(result, 160) as Record<string, unknown>),
    truncated: true,
  };
  let json = stringify(shortened);
  if (json !== null && json.length <= maxChars) return json;

  // Largest first, but the list of errors only once nothing else is left.
  const droppable = Object.keys(shortened)
    .filter((key) => !KEPT_FIELDS.has(key))
    .sort((a, b) => {
      if ((a === "errors") !== (b === "errors")) return a === "errors" ? 1 : -1;
      return (stringify(shortened[b])?.length ?? 0) - (stringify(shortened[a])?.length ?? 0);
    });
  for (const key of droppable) {
    delete shortened[key];
    json = stringify(shortened);
    if (json !== null && json.length <= maxChars) return json;
  }
  return minimal.length <= maxChars ? minimal : "{}";
}

/**
 * Writes the C4 keys for a run. A failure to write is logged, never thrown:
 * the run's own work is already done.
 */
export async function recordCronRun(
  kind: CronRunKind,
  startedAtIso: string,
  result: Record<string, unknown>
): Promise<void> {
  const keys = cronRunSettingKeys(kind);
  try {
    await setSystemSetting(keys.lastRunAt, startedAtIso);
    await setSystemSetting(keys.lastResult, serializeCronResult(result));
  } catch (err) {
    console.error(
      `[Payvify Cron] Could not record the ${kind} run:`,
      err instanceof Error ? err.message : err
    );
  }
}

/** Reads the time of the last run of a kind, or null. */
export function parseCronRunTime(value: string | null | undefined): number | null {
  const ms = Date.parse((value || "").trim());
  return Number.isFinite(ms) ? ms : null;
}
