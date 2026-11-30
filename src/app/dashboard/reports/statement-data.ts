import { query } from "@/lib/db";
import {
  monthBounds,
  monthsBounds,
  type MonthGroupRow,
  type StatementGroupRow,
  type StatementPaymentRow,
} from "@/components/dashboard/reports/statement-model";
import { monthlyGroupsSql, statementGroupsSql, statementPaymentsSql } from "./statement-sql";

/**
 * Runs the monthly statement queries (statement-sql.ts) for
 * /dashboard/reports and GET /api/merchant/reports. Server only.
 *
 * `storeIds` must already be limited to stores the merchant owns
 * (getMerchantContext / resolveStoreScope).
 */

/** The most rows one CSV carries. */
export const STATEMENT_CSV_MAX_ROWS = 50_000;

/** One row per day, network and coin of the month. */
export async function loadStatementGroups(
  storeIds: readonly string[],
  month: string
): Promise<StatementGroupRow[]> {
  if (storeIds.length === 0) return [];
  const { start, end } = monthBounds(month);
  return query<StatementGroupRow>(statementGroupsSql(storeIds.length), [start, end, ...storeIds]);
}

/** One row per month that had payments, over the given months. */
export async function loadMonthlyGroups(
  storeIds: readonly string[],
  months: readonly string[]
): Promise<MonthGroupRow[]> {
  if (storeIds.length === 0 || months.length === 0) return [];
  const { start, end } = monthsBounds(months);
  return query<MonthGroupRow>(monthlyGroupsSql(storeIds.length), [start, end, ...storeIds]);
}

/** Every payment of the month, oldest first (one row more than the cap, to detect it). */
export async function loadStatementPayments(
  storeIds: readonly string[],
  month: string
): Promise<StatementPaymentRow[]> {
  if (storeIds.length === 0) return [];
  const { start, end } = monthBounds(month);
  return query<StatementPaymentRow>(statementPaymentsSql(storeIds.length), [
    start,
    end,
    STATEMENT_CSV_MAX_ROWS + 1,
    ...storeIds,
  ]);
}
