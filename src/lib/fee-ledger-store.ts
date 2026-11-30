import { randomBytes } from "node:crypto";
import { execute, query, queryOne } from "./db";
import {
  FeeBalanceDueError,
  describeFeeBalance,
  feeBalanceDueMessage,
  isFeeUncollectableRail,
  isSameWallet,
  owedFeePercentIfUncollected,
  type FeeBalanceState,
  type FeeLedgerKind,
} from "./fee-ledger";

/** Database access for the fee ledger. The rules themselves are in fee-ledger.ts. */

export async function getFeeBalanceForUser(
  userId: string
): Promise<FeeBalanceState> {
  const row = await queryOne<{ balance: string | null }>(
    "SELECT COALESCE(SUM(amount_usd), 0)::text AS balance FROM fee_ledger WHERE user_id = $1",
    [userId]
  );
  return describeFeeBalance(Number(row?.balance ?? 0));
}

export interface FeeLedgerEntry {
  id: string;
  /** Rows of kind `surcharge` are written with each white-label payment. */
  kind: FeeLedgerKind;
  amount_usd: number;
  invoice_id: string | null;
  network: string | null;
  note: string | null;
  created_at: string;
}

export async function listFeeLedgerForUser(
  userId: string,
  limit = 25
): Promise<FeeLedgerEntry[]> {
  const rows = await query<{
    id: string;
    kind: FeeLedgerEntry["kind"];
    amount_usd: string;
    invoice_id: string | null;
    network: string | null;
    note: string | null;
    created_at: string;
  }>(
    `SELECT id, kind, amount_usd::text AS amount_usd, invoice_id, network, note, created_at
     FROM fee_ledger WHERE user_id = $1
     ORDER BY created_at DESC LIMIT $2`,
    [userId, Math.max(1, Math.min(100, limit))]
  );
  return rows.map((row) => ({ ...row, amount_usd: Number(row.amount_usd) }));
}

/**
 * Refuses a new invoice on a rail that cannot take the fee on-chain when the
 * account already owes the limit. Rails that do take the fee are never refused.
 */
export async function assertFeeBalanceAllowsRail(params: {
  userId: string;
  network: string;
  family: "evm" | "solana" | "bitcoin" | "tron";
  resolvedMode: "router_split" | "direct_p2p";
  platformFeePercent: number;
  merchantWallet: string;
  treasuryWallet: string;
}): Promise<void> {
  if (
    !isFeeUncollectableRail({
      network: params.network,
      family: params.family,
      resolvedMode: params.resolvedMode,
    })
  ) {
    return;
  }
  // Nothing accrues for a store paid straight into the treasury, or while the
  // platform charges no fee, so there is nothing to hold back.
  const wouldOwe = owedFeePercentIfUncollected({
    kind: "payment",
    platformFeePercent: params.platformFeePercent,
    merchantIsTreasury: isSameWallet(
      params.network,
      params.merchantWallet,
      params.treasuryWallet
    ),
  });
  if (wouldOwe <= 0) return;

  const state = await getFeeBalanceForUser(params.userId);
  if (state.blocked) {
    throw new FeeBalanceDueError(
      feeBalanceDueMessage({
        network: params.network,
        balanceUsd: state.balanceUsd,
      })
    );
  }
}

export interface AccountFeeBalance {
  user_id: string;
  username: string;
  store_names: string;
  balance_usd: number;
  accrued_usd: number;
  paid_usd: number;
  last_entry_at: string | null;
}

/** Every account that has ever owed a fee, largest balance first. For the operator. */
export async function listAccountFeeBalances(): Promise<AccountFeeBalance[]> {
  const rows = await query<{
    user_id: string;
    username: string | null;
    store_names: string | null;
    balance_usd: string;
    accrued_usd: string;
    paid_usd: string;
    last_entry_at: string | null;
  }>(
    `SELECT l.user_id,
            u.username,
            (SELECT STRING_AGG(m.name, ', ' ORDER BY m.created_at)
               FROM merchants m WHERE m.user_id = l.user_id) AS store_names,
            SUM(l.amount_usd)::text AS balance_usd,
            COALESCE(SUM(l.amount_usd) FILTER (WHERE l.amount_usd > 0), 0)::text AS accrued_usd,
            COALESCE(-SUM(l.amount_usd) FILTER (WHERE l.amount_usd < 0), 0)::text AS paid_usd,
            MAX(l.created_at) AS last_entry_at
     FROM fee_ledger l
     LEFT JOIN users u ON u.id = l.user_id
     GROUP BY l.user_id, u.username
     ORDER BY SUM(l.amount_usd) DESC
     LIMIT 500`
  );
  return rows.map((row) => ({
    user_id: row.user_id,
    username: row.username || "(deleted account)",
    store_names: row.store_names || "",
    balance_usd: Number(row.balance_usd),
    accrued_usd: Number(row.accrued_usd),
    paid_usd: Number(row.paid_usd),
    last_entry_at: row.last_entry_at,
  }));
}

/**
 * Records a manual correction by the operator: a negative amount forgives part
 * of a balance, a positive one adds to it.
 */
export async function recordFeeAdjustment(params: {
  userId: string;
  amountUsd: number;
  note: string;
}): Promise<void> {
  const merchant = await queryOne<{ id: string }>(
    "SELECT id FROM merchants WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1",
    [params.userId]
  );
  await execute(
    `INSERT INTO fee_ledger
       (id, user_id, merchant_id, kind, amount_usd, invoice_id, network, note, created_at)
     VALUES ($1, $2, $3, 'adjustment', $4, NULL, NULL, $5, $6)`,
    [
      `fl_${randomBytes(12).toString("hex")}`,
      params.userId,
      merchant?.id ?? "",
      params.amountUsd,
      params.note.slice(0, 240),
      new Date().toISOString(),
    ]
  );
}
