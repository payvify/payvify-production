import { AsyncLocalStorage } from "node:async_hooks";
import { after } from "next/server";

/**
 * Work that must not hold up the response that triggered it: notifications,
 * and the merchant webhook a settlement sends. Three cases:
 *
 * - Inside a request, `deferTask` hands the work to `after()`: it runs once the
 *   response has been sent, and the platform keeps the function alive for it
 *   (up to the route's maxDuration).
 * - Inside `collectDeferredTasks` (the cron runs), the work starts at once and
 *   the run waits for it before it returns, so nothing is cut off when a long
 *   run ends.
 * - Outside a request (scripts, tests) it simply runs now. Scripts can wait for
 *   it with `drainDeferredTasks`.
 *
 * Errors are swallowed: a notification that fails must never fail the action
 * that triggered it.
 */

interface DeferredCollector {
  pending: Set<Promise<void>>;
}

const collectorStorage = new AsyncLocalStorage<DeferredCollector>();

/** Work started outside any request, so scripts can wait for it. */
const inlinePending = new Set<Promise<void>>();

function track(set: Set<Promise<void>>, pending: Promise<void>): void {
  set.add(pending);
  void pending.finally(() => set.delete(pending));
}

export function deferTask(name: string, task: () => Promise<unknown>): void {
  const run = async () => {
    try {
      await task();
    } catch (err) {
      console.error(
        `[Payvify] Deferred task "${name}" failed:`,
        err instanceof Error ? err.message : err
      );
    }
  };

  const collector = collectorStorage.getStore();
  if (collector) {
    track(collector.pending, run());
    return;
  }

  try {
    after(run);
  } catch {
    const pending = run();
    track(inlinePending, pending);
    // Set only by test scripts, so they can wait for this work before they finish.
    const tracker = (globalThis as { __payvifyDeferredTasks?: Set<Promise<void>> })
      .__payvifyDeferredTasks;
    if (tracker) {
      track(tracker, pending);
    }
  }
}

/** Waits until `pending` is empty (work may add more work) or the time is up. */
async function waitForSet(
  pending: Set<Promise<void>>,
  deadlineMs: number
): Promise<boolean> {
  while (pending.size > 0) {
    const remaining = deadlineMs - Date.now();
    if (remaining <= 0) return false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        Promise.allSettled([...pending]),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, remaining);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
  return true;
}

export interface DeferredDrainReport {
  /** True when every deferred task finished within the time allowed. */
  drained: boolean;
  /** Tasks still running when the time was up; they were handed to `after()`. */
  stillRunning: number;
}

/**
 * Runs `work` and every task it defers (directly or from a deferred task) in
 * the foreground, then waits up to `drainTimeoutMs` for those tasks. Tasks
 * still running then are left to finish after the response, through
 * `after()`, so they are not cut off. Used by the cron runs, which must have
 * sent the webhooks they triggered before they report.
 */
export async function collectDeferredTasks<T>(
  work: () => Promise<T>,
  options?: { drainTimeoutMs?: number }
): Promise<{ result: T; drain: DeferredDrainReport }> {
  const collector: DeferredCollector = { pending: new Set() };
  const drainTimeoutMs = Math.max(0, options?.drainTimeoutMs ?? 15_000);
  let result: T;
  try {
    result = await collectorStorage.run(collector, work);
  } catch (err) {
    // The deferred work of a failed run is still waited for (briefly).
    await waitForSet(collector.pending, Date.now() + Math.min(drainTimeoutMs, 5_000));
    handOverLeftovers(collector.pending);
    throw err;
  }
  const drained = await waitForSet(collector.pending, Date.now() + drainTimeoutMs);
  const stillRunning = collector.pending.size;
  handOverLeftovers(collector.pending);
  return { result, drain: { drained, stillRunning } };
}

function handOverLeftovers(pending: Set<Promise<void>>): void {
  if (pending.size === 0) return;
  const leftovers = [...pending];
  try {
    after(async () => {
      await Promise.allSettled(leftovers);
    });
  } catch {
    // Outside a request the tasks keep running on their own.
  }
}

/**
 * Waits for work deferred outside a request (scripts and tests), up to
 * `timeoutMs`. Returns true when nothing is left running.
 */
export async function drainDeferredTasks(timeoutMs = 30_000): Promise<boolean> {
  return await waitForSet(inlinePending, Date.now() + Math.max(0, timeoutMs));
}
