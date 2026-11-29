/**
 * Scanning event logs in windows a provider will accept.
 *
 * RPC providers cap the block range of one `eth_getLogs` request, and the caps
 * on free plans are small (10 blocks on one provider in use here, 100 on
 * another). A single request for the whole life of an invoice is refused by
 * both, which left detection of a payment resting on whichever public endpoint
 * still accepted a wide range. Splitting the range into windows of at most 100
 * blocks keeps the scan inside what the configured providers serve.
 */

/** Inclusive size of one window. 100 blocks is the smallest cap that still makes a scan practical. */
export const LOG_SCAN_WINDOW_BLOCKS = 100n;

export interface BlockWindow {
  fromBlock: bigint;
  toBlock: bigint;
}

/** Splits an inclusive block range into consecutive windows, oldest first. */
export function splitBlockRange(
  fromBlock: bigint,
  toBlock: bigint,
  windowBlocks: bigint = LOG_SCAN_WINDOW_BLOCKS
): BlockWindow[] {
  if (windowBlocks <= 0n) throw new Error("Window size must be positive.");
  if (toBlock < fromBlock) return [];
  const windows: BlockWindow[] = [];
  for (let start = fromBlock; start <= toBlock; start += windowBlocks) {
    const end = start + windowBlocks - 1n;
    windows.push({ fromBlock: start, toBlock: end > toBlock ? toBlock : end });
  }
  return windows;
}

/**
 * Runs `fetchWindow` over every window, a few at a time, and returns the results
 * in block order. A failing window fails the whole scan: a partial scan would
 * silently miss a payment, and the caller can retry on another endpoint.
 */
export async function scanInWindows<T>(
  fromBlock: bigint,
  toBlock: bigint,
  fetchWindow: (window: BlockWindow) => Promise<T[]>,
  options?: { windowBlocks?: bigint; concurrency?: number }
): Promise<T[]> {
  const windows = splitBlockRange(
    fromBlock,
    toBlock,
    options?.windowBlocks ?? LOG_SCAN_WINDOW_BLOCKS
  );
  const concurrency = Math.max(1, options?.concurrency ?? 3);
  const results: T[][] = new Array(windows.length);
  for (let i = 0; i < windows.length; i += concurrency) {
    const batch = windows.slice(i, i + concurrency);
    const settled = await Promise.all(batch.map((window) => fetchWindow(window)));
    settled.forEach((logs, offset) => {
      results[i + offset] = logs;
    });
  }
  return results.flat();
}

/**
 * Whether an error is a provider declining a log query because of its plan or
 * range limits. That says nothing about the endpoint's health: it still serves
 * balances, receipts and blocks, so it should not be put on cooldown for it.
 */
export function isLogRangeRefusal(err: unknown): boolean {
  const parts: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 4 && current; depth++) {
    if (current instanceof Error) {
      parts.push(current.message);
      const extra = current as Error & { details?: unknown; shortMessage?: unknown; cause?: unknown };
      if (typeof extra.details === "string") parts.push(extra.details);
      if (typeof extra.shortMessage === "string") parts.push(extra.shortMessage);
      current = extra.cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  const text = parts.join(" ").toLowerCase();
  if (!/getlogs|logs|block range|range/.test(text)) return false;
  return (
    /free (tier|plan)/.test(text) ||
    /block range/.test(text) ||
    /ranges? over \d+ blocks/.test(text) ||
    /range (is )?too (large|wide|big)/.test(text) ||
    /exceeds? (the )?(max(imum)?|limit)/.test(text) ||
    /limited to \d+ blocks?/.test(text) ||
    /up to a? ?\d+ block/.test(text) ||
    /query returned more than/.test(text)
  );
}
