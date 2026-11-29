/**
 * A payment cannot precede its invoice. These helpers reject transactions that
 * were confirmed before the invoice existed, so a historical transfer to the
 * same merchant wallet cannot be presented as payment for a new invoice.
 *
 * Kept free of database and RPC imports so the rules can be unit-tested.
 */

/** Solana block times are validator estimates; allow two minutes of drift. */
export const SOLANA_BLOCK_TIME_SKEW_SECONDS = 120;

/**
 * Bitcoin block timestamps are set by miners and may legitimately trail real
 * time, so an explicitly submitted transaction gets a wider allowance than the
 * automatic address scan.
 */
export const BITCOIN_BLOCK_TIME_SKEW_SECONDS = 30 * 60;

function parseIsoToUnixSeconds(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

export type RecencyVerdict = "ok" | "predates_invoice" | "time_unavailable";

/**
 * Decides whether a confirmed transaction's block time is compatible with the
 * invoice creation time.
 *
 * - `ok`: the transaction is not older than the invoice (within `skewSeconds`),
 *   or the invoice creation time is unknown and nothing can be compared.
 * - `predates_invoice`: the transaction was confirmed before the invoice existed.
 * - `time_unavailable`: the invoice time is known but the node did not report a
 *   block time yet; the caller should treat the payment as still pending.
 */
export function checkTransactionRecency(params: {
  blockTimeUnixSeconds: number | null | undefined;
  invoiceCreatedAtIso: string | null | undefined;
  skewSeconds: number;
}): RecencyVerdict {
  const createdAt = parseIsoToUnixSeconds(params.invoiceCreatedAtIso);
  if (createdAt === null) return "ok";

  const blockTime = Number(params.blockTimeUnixSeconds);
  if (
    params.blockTimeUnixSeconds === null ||
    params.blockTimeUnixSeconds === undefined ||
    !Number.isFinite(blockTime) ||
    blockTime <= 0
  ) {
    return "time_unavailable";
  }

  return blockTime >= createdAt - params.skewSeconds
    ? "ok"
    : "predates_invoice";
}
