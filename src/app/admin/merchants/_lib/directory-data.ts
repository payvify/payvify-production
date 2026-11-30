import { query, queryOne } from "@/lib/db";
import { describeFeeBalance, resolveFeeBalanceLimit } from "@/lib/fee-ledger";
import { getRuntimeConfig } from "@/lib/runtime-config";
import {
  DIRECTORY_KPI_SQL,
  buildMerchantDirectoryQueries,
  type MerchantDirectoryKpis,
  type MerchantDirectoryQuery,
  type MerchantDirectoryQueryRow,
  type MerchantDirectoryRow,
} from "@/lib/admin-merchant-detail";

/** One page of the merchant directory, its total and the platform totals. Read-only. */
export interface MerchantDirectoryData {
  rows: MerchantDirectoryRow[];
  total: number;
  pageSize: number;
  kpis: MerchantDirectoryKpis;
  /** The platform default fee balance limit (Kill-Switches & Fees). */
  defaultFeeLimitUsd: number;
}

export async function loadMerchantDirectory(directoryQuery: MerchantDirectoryQuery): Promise<MerchantDirectoryData> {
  // Each account is held to its own limit when it has one, else to this default.
  const defaultFeeLimitUsd = (await getRuntimeConfig()).feeBalanceLimitUsd;
  const built = buildMerchantDirectoryQueries(directoryQuery, { feeLimitUsd: defaultFeeLimitUsd });
  const [rows, countRow, kpiRow] = await Promise.all([
    query<MerchantDirectoryQueryRow>(built.list.sql, built.list.params),
    queryOne<{ total: number }>(built.count.sql, built.count.params),
    queryOne<{
      accounts: number;
      active: number;
      banned: number;
      stores: number;
      volume_usd: number;
      at_fee_limit: number;
      custom_fee_limits: number;
    }>(DIRECTORY_KPI_SQL, [defaultFeeLimitUsd]),
  ]);
  return {
    rows: rows.map(({ fee_limit_override, ...r }) => {
      const feeBalanceUsd = Number(r.fee_balance_usd);
      const limit = resolveFeeBalanceLimit(fee_limit_override, defaultFeeLimitUsd);
      return {
        ...r,
        is_verified: Number(r.is_verified),
        two_fa_enabled: Number(r.two_fa_enabled),
        store_count: Number(r.store_count),
        whitelabel_stores: Number(r.whitelabel_stores),
        settled_usd: Number(r.settled_usd),
        paid_count: Number(r.paid_count),
        fee_balance_usd: feeBalanceUsd,
        fee_limit_usd: limit.limitUsd,
        fee_limit_source: limit.source,
        // The invoice gate's own rounding and comparison.
        fee_at_limit: describeFeeBalance(feeBalanceUsd, limit.limitUsd).blocked,
      };
    }),
    total: Number(countRow?.total ?? 0),
    pageSize: built.pageSize,
    kpis: {
      accounts: Number(kpiRow?.accounts ?? 0),
      active: Number(kpiRow?.active ?? 0),
      banned: Number(kpiRow?.banned ?? 0),
      stores: Number(kpiRow?.stores ?? 0),
      volumeUsd: Number(kpiRow?.volume_usd ?? 0),
      atFeeLimit: Number(kpiRow?.at_fee_limit ?? 0),
      customFeeLimits: Number(kpiRow?.custom_fee_limits ?? 0),
    },
    defaultFeeLimitUsd,
  };
}
