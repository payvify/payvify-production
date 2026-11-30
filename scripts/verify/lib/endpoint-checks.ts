/**
 * Judging the server's public fallback RPC endpoints (external suite,
 * external.server-rpc.<network>): every listed endpoint must answer with the
 * chain tip, and the answers must agree within about two minutes of blocks.
 * An endpoint that does not answer means the server would have one fallback
 * fewer on that network, so it fails the check and is named.
 *
 * Pure.
 */

export interface TipReading {
  url: string;
  /** The chain tip it reported, or null when it did not answer with one. */
  tip: bigint | null;
  ms: number;
  error: string;
  /** True when the reading is from the second attempt (the first did not answer). */
  retried?: boolean;
}

/** Seconds per block, roughly, per network. */
const BLOCK_SECONDS: Record<string, number> = { solana: 0.4, bitcoin: 600, litecoin: 150, dogecoin: 60, tron: 3 };

/** How many blocks the endpoints' tips may differ by: about two minutes of blocks, at least 3. */
export function allowedTipSpread(network: string): number {
  return Math.max(3, Math.ceil(120 / (BLOCK_SECONDS[network] ?? 2)));
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export interface FallbackVerdict {
  ok: boolean;
  /** Endpoints that did not answer with a tip, even on a second attempt. */
  silent: TipReading[];
  /** Highest minus lowest tip among those that answered. */
  spread: number;
  allowed: number;
  /** One line per endpoint, then the summary first. */
  details: string[];
}

export function judgeFallbackTips(network: string, readings: readonly TipReading[]): FallbackVerdict {
  const answering = readings.filter((r) => r.tip !== null);
  const silent = readings.filter((r) => r.tip === null);
  const heights = answering.map((r) => r.tip as bigint);
  const spread =
    heights.length > 1 ? Number(heights.reduce((a, b) => (a > b ? a : b)) - heights.reduce((a, b) => (a < b ? a : b))) : 0;
  const allowed = allowedTipSpread(network);
  const ok = readings.length > 0 && silent.length === 0 && spread <= allowed;
  const summary = [
    `${answering.length} of ${readings.length} answered`,
    heights.length > 1 ? `spread ${spread} blocks (allowed ${allowed})` : "",
    silent.length ? `not answering: ${silent.map((s) => hostOf(s.url)).join(", ")}` : "",
    !readings.length ? "rpc-manager.ts lists no fallback endpoint" : "",
  ]
    .filter(Boolean)
    .join("; ");
  const rows = readings.map(
    (r) =>
      `${r.tip !== null ? "ok " : "-- "} ${hostOf(r.url)} ${r.tip !== null ? `tip ${r.tip} in ${r.ms} ms${r.retried ? " (second attempt)" : ""}` : `${r.error}${r.retried ? " (also on a second attempt)" : ""}`}`
  );
  return { ok, silent, spread, allowed, details: [`${summary}.`, ...rows] };
}
