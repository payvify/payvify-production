import { randomBytes } from "node:crypto";
import { execute, query, queryOne } from "./db";
import {
  FeeBalanceDueError,
  describeFeeBalance,
  feeBalanceDueMessage,
  isFeeUncollectableRail,
  isSameWallet,
  owedFeePercentIfUncollected,
  resolveFeeBalanceLimit,
  type AccountFeeBalanceState,
  type FeeBalanceLimit,
  type FeeBalanceLimitSource,
  type FeeLedgerKind,
} from "./fee-ledger";
import { getRuntimeConfig } from "./runtime-config";

/** Database access for the fee ledger. The rules themselves are in fee-ledger.ts. */

/** PostgreSQL's undefined_column: the column's schema migration has not run yet. */
function isMissingColumn(err: unknown): boolean {
  return Boolean(
    err && typeof err === "object" && (err as { code?: unknown }).code === "42703"
  );
}

let warnedMissingLimitColumn = false;

/** Said once per process, not on every invoice. */
function warnMissingLimitColumn(): void {
  if (warnedMissingLimitColumn) return;
  warnedMissingLimitColumn = true;
  console.warn(
    "[Payvify fees] users.fee_balance_limit_usd does not exist yet: every account uses the platform-wide fee balance limit."
  );
}

/**
 * The limit the operator set for this account (users.fee_balance_limit_usd),
 * as stored, or null when none is set. Read on every call, never cached, so a
 * change applies to the next invoice.
 */
async function readFeeBalanceLimitOverride(userId: string): Promise<string | null> {
  try {
    const row = await queryOne<{ limit_usd: string | null }>(
      "SELECT fee_balance_limit_usd::text AS limit_usd FROM users WHERE id = $1",
      [userId]
    );
    return row?.limit_usd ?? null;
  } catch (err) {
    // Until schema_fee_limit_override_v1 has run no account can have its own
    // limit, so the platform-wide one is the right answer, not a failed invoice.
    if (!isMissingColumn(err)) throw err;
    warnMissingLimitColumn();
    return null;
  }
}

/**
 * The fee-balance limit that applies to an account: the one the operator set
 * for it, otherwise the platform-wide limit (runtime config, cached at most
 * 15 seconds).
 */
export async function getFeeBalanceLimitForUser(userId: string): Promise<FeeBalanceLimit> {
  const [runtime, override] = await Promise.all([
    getRuntimeConfig(),
    readFeeBalanceLimitOverride(userId),
  ]);
  return resolveFeeBalanceLimit(override, runtime.feeBalanceLimitUsd);
}

/** The account's balance (all its stores together) against its own limit. */
export async function getFeeBalanceForUser(
  userId: string
): Promise<AccountFeeBalanceState> {
  const [row, limit] = await Promise.all([
    queryOne<{ balance: string | null }>(
      "SELECT COALESCE(SUM(amount_usd), 0)::text AS balance FROM fee_ledger WHERE user_id = $1",
      [userId]
    ),
    getFeeBalanceLimitForUser(userId),
  ]);
  return {
    ...describeFeeBalance(Number(row?.balance ?? 0), limit.limitUsd),
    limitSource: limit.source,
  };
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
 * account already owes its limit (its own, or the platform-wide one). Rails
 * that do take the fee are never refused. The message names that limit.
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
        limitUsd: state.limitUsd,
      })
    );
  }
}

export interface AccountFeeBalance {
  user_id: string;
  username: string;
  store_names: string;
  /** The raw ledger sum (6 decimals); negative when the account is in credit. */
  balance_usd: number;
  accrued_usd: number;
  paid_usd: number;
  last_entry_at: string | null;
  /** The limit that applies to this account: its own, or the platform-wide one. */
  limit_usd: number;
  limit_source: FeeBalanceLimitSource;
  /** True when the gate refuses this account's fee-less rails (describeFeeBalance). */
  blocked: boolean;
}

interface AccountFeeBalanceRow {
  user_id: string;
  username: string | null;
  store_names: string | null;
  balance_usd: string;
  accrued_usd: string;
  paid_usd: string;
  last_entry_at: string | null;
  limit_override: string | null;
}

/**
 * The operator's list. `withOwnLimits` false leaves users.fee_balance_limit_usd
 * out (NULL for every account), for a database where the column does not
 * exist yet.
 */
function accountFeeBalancesSql(withOwnLimits: boolean): string {
  return `SELECT l.user_id,
              u.username,
              (SELECT STRING_AGG(m.name, ', ' ORDER BY m.created_at)
                 FROM merchants m WHERE m.user_id = l.user_id) AS store_names,
              SUM(l.amount_usd)::text AS balance_usd,
              COALESCE(SUM(l.amount_usd) FILTER (WHERE l.amount_usd > 0), 0)::text AS accrued_usd,
              COALESCE(-SUM(l.amount_usd) FILTER (WHERE l.amount_usd < 0), 0)::text AS paid_usd,
              MAX(l.created_at) AS last_entry_at,
              ${withOwnLimits ? "u.fee_balance_limit_usd::text" : "NULL::text"} AS limit_override
       FROM fee_ledger l
       LEFT JOIN users u ON u.id = l.user_id
       GROUP BY l.user_id, u.username${withOwnLimits ? ", u.fee_balance_limit_usd" : ""}
       ORDER BY SUM(l.amount_usd) DESC
       LIMIT 500`;
}

/**
 * The rows of the operator's list. Before schema_fee_limit_override_v1 has run
 * no account can have its own limit, so the list is read without the column
 * and every account is held to the platform-wide limit, as the gate does
 * (readFeeBalanceLimitOverride), instead of failing.
 */
async function readAccountFeeBalanceRows(): Promise<AccountFeeBalanceRow[]> {
  try {
    return await query<AccountFeeBalanceRow>(accountFeeBalancesSql(true));
  } catch (err) {
    if (!isMissingColumn(err)) throw err;
    warnMissingLimitColumn();
    return query<AccountFeeBalanceRow>(accountFeeBalancesSql(false));
  }
}

/** Every account that has ever owed a fee, largest balance first. For the operator. */
export async function listAccountFeeBalances(): Promise<AccountFeeBalance[]> {
  const [rows, runtime] = await Promise.all([readAccountFeeBalanceRows(), getRuntimeConfig()]);
  return rows.map((row) => {
    const balanceUsd = Number(row.balance_usd);
    // The same rule as the gate: the account's own limit, else the platform's.
    const limit = resolveFeeBalanceLimit(row.limit_override, runtime.feeBalanceLimitUsd);
    return {
      user_id: row.user_id,
      username: row.username || "(deleted account)",
      store_names: row.store_names || "",
      balance_usd: balanceUsd,
      accrued_usd: Number(row.accrued_usd),
      paid_usd: Number(row.paid_usd),
      last_entry_at: row.last_entry_at,
      limit_usd: limit.limitUsd,
      limit_source: limit.source,
      blocked: describeFeeBalance(balanceUsd, limit.limitUsd).blocked,
    };
  });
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
