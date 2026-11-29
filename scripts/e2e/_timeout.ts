/**
 * Fails a step that stalls instead of letting the whole check hang. The local
 * chain copy fetches state from a public endpoint on demand, and when that
 * endpoint throttles, a call can wait indefinitely.
 */
export async function withTimeout<T>(work: Promise<T>, what: string, ms = 90_000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const stalled = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            `${what} did not finish in ${Math.round(ms / 1000)}s. The local chain copy is probably being throttled by its upstream endpoint: restart "npm run e2e:fork" (another FORK_URL helps) and run again.`
          )
        ),
      ms
    );
  });
  try {
    return await Promise.race([work, stalled]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
