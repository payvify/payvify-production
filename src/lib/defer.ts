import { after } from "next/server";

/**
 * Runs `task` after the response has been sent, so a notification never slows a
 * request down and is not cut off when the function returns. Outside a request
 * (scripts, tests) it simply runs now. Errors are swallowed: a notification that
 * fails must never fail the action that triggered it.
 */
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
  try {
    after(run);
  } catch {
    void run();
  }
}
