import { query, queryOne } from "@/lib/db";
import { FEE_BALANCE_LIMIT_USD } from "@/lib/fee-ledger";
import {
  DIRECTORY_KPI_SQL,
  buildMerchantDirectoryQueries,
  type MerchantDirectoryKpis,
  type MerchantDirectoryQuery,
  type MerchantDirectoryRow,
} from "@/lib/admin-merchant-detail";

/** One page of the merchant directory, its total and the platform totals. Read-only. */
export interface MerchantDirectoryData {
  rows: MerchantDirectoryRow[];
  total: number;
  pageSize: number;
  kpis: MerchantDirectoryKpis;
}

export async function loadMerchantDirectory(directoryQuery: MerchantDirectoryQuery): Promise<MerchantDirectoryData> {
  const built = buildMerchantDirectoryQueries(directoryQuery, { feeLimitUsd: FEE_BALANCE_LIMIT_USD });
  const [rows, countRow, kpiRow] = await Promise.all([
    query<MerchantDirectoryRow>(built.list.sql, built.list.params),
    queryOne<{ total: number }>(built.count.sql, built.count.params),
    queryOne<{
      accounts: number;
      active: number;
      banned: number;
      stores: number;
      volume_usd: number;
      at_fee_limit: number;
    }>(DIRECTORY_KPI_SQL, [FEE_BALANCE_LIMIT_USD]),
  ]);
  return {
    rows: rows.map((r) => ({
      ...r,
      is_verified: Number(r.is_verified),
      two_fa_enabled: Number(r.two_fa_enabled),
      store_count: Number(r.store_count),
      whitelabel_stores: Number(r.whitelabel_stores),
      settled_usd: Number(r.settled_usd),
      paid_count: Number(r.paid_count),
      fee_balance_usd: Number(r.fee_balance_usd),
    })),
    total: Number(countRow?.total ?? 0),
    pageSize: built.pageSize,
    kpis: {
      accounts: Number(kpiRow?.accounts ?? 0),
      active: Number(kpiRow?.active ?? 0),
      banned: Number(kpiRow?.banned ?? 0),
      stores: Number(kpiRow?.stores ?? 0),
      volumeUsd: Number(kpiRow?.volume_usd ?? 0),
      atFeeLimit: Number(kpiRow?.at_fee_limit ?? 0),
    },
  };
}
