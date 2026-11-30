import { toCsvRow } from "@/lib/csv";

/**
 * Monthly statements: the pure part (months, totals, groupings, CSV). The
 * SQL is in src/app/dashboard/reports/statement-data.ts.
 *
 * Money is handled in whole cents. The database rounds every payment's
 * amounts to the cent before adding them up, so a statement always adds up:
 * gross - on-chain fees = received in wallets, received - fee-balance
 * accruals - white-label surcharges = net, and the day and coin tables sum
 * to the totals exactly.
 *
 * Pure: safe to import from client components and tests.
 */

/** Statements can be opened for the current month and the 23 before it. */
export const STATEMENT_MONTHS_BACK = 24;
/** The summary table covers the current month and the 11 before it. */
export const SUMMARY_MONTHS = 12;

const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

const MONTH_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** "YYYY-MM" of a date, in UTC. */
export function monthOf(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}`;
}

/** The month `offset` months after `month` (negative goes back). */
export function shiftMonth(month: string, offset: number): string {
  const m = MONTH_RE.exec(month);
  if (!m) throw new Error(`Invalid month: ${month}`);
  const index = Number(m[1]) * 12 + (Number(m[2]) - 1) + offset;
  return `${Math.floor(index / 12)}-${pad2((index % 12) + 1)}`;
}

/** The `count` most recent months ending with the current one, newest first. */
export function listRecentMonths(now: Date, count: number): string[] {
  const current = monthOf(now);
  return Array.from({ length: Math.max(0, count) }, (_, i) => shiftMonth(current, -i));
}

/** A "YYYY-MM" within the last STATEMENT_MONTHS_BACK months, else null. */
export function parseStatementMonth(raw: unknown, now: Date): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  if (!MONTH_RE.test(text)) return null;
  return listRecentMonths(now, STATEMENT_MONTHS_BACK).includes(text) ? text : null;
}

/** "November 2026". */
export function monthLabel(month: string): string {
  const m = MONTH_RE.exec(month);
  if (!m) return month;
  return `${MONTH_NAMES[Number(m[2]) - 1]} ${m[1]}`;
}

/**
 * The bounds paid_at is compared with (ISO text, so "YYYY-MM-DD" works as a
 * prefix bound): start of the month inclusive, start of the next exclusive.
 */
export function monthBounds(month: string): { start: string; end: string } {
  return { start: `${month}-01`, end: `${shiftMonth(month, 1)}-01` };
}

/** The first and last bound of a run of months, oldest first in the result. */
export function monthsBounds(months: readonly string[]): { start: string; end: string } {
  const sorted = [...months].sort();
  return { start: `${sorted[0]}-01`, end: `${shiftMonth(sorted[sorted.length - 1], 1)}-01` };
}

/** Whole cents from a database decimal (text or number); 0 for anything else. */
export function toCents(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 100);
}

export interface MoneyTotals {
  count: number;
  grossCents: number;
  onChainFeeCents: number;
  accrualCents: number;
  surchargeCents: number;
}

export interface DerivedTotals extends MoneyTotals {
  /** On-chain fees + fee-balance accruals + white-label surcharges. */
  feesCents: number;
  /** Gross - on-chain fees: what reached the store's wallets. */
  receivedCents: number;
  /** Gross - all fees. */
  netCents: number;
}

export function emptyTotals(): MoneyTotals {
  return { count: 0, grossCents: 0, onChainFeeCents: 0, accrualCents: 0, surchargeCents: 0 };
}

export function addTotals(a: MoneyTotals, b: MoneyTotals): MoneyTotals {
  return {
    count: a.count + b.count,
    grossCents: a.grossCents + b.grossCents,
    onChainFeeCents: a.onChainFeeCents + b.onChainFeeCents,
    accrualCents: a.accrualCents + b.accrualCents,
    surchargeCents: a.surchargeCents + b.surchargeCents,
  };
}

export function deriveTotals(t: MoneyTotals): DerivedTotals {
  const feesCents = t.onChainFeeCents + t.accrualCents + t.surchargeCents;
  return {
    ...t,
    feesCents,
    receivedCents: t.grossCents - t.onChainFeeCents,
    netCents: t.grossCents - feesCents,
  };
}

/** One aggregated row from the database: a day, a network and a coin. */
export interface StatementGroupRow {
  day: string;
  network: string | null;
  currency: string | null;
  n: number | string;
  gross: string | number | null;
  on_chain: string | number | null;
  accrual: string | number | null;
  surcharge: string | number | null;
}

function rowTotals(row: Pick<StatementGroupRow, "n" | "gross" | "on_chain" | "accrual" | "surcharge">): MoneyTotals {
  return {
    count: Math.max(0, Math.trunc(Number(row.n) || 0)),
    grossCents: toCents(row.gross),
    onChainFeeCents: toCents(row.on_chain),
    accrualCents: toCents(row.accrual),
    surchargeCents: toCents(row.surcharge),
  };
}

export interface StatementRailLine extends DerivedTotals {
  network: string;
  currency: string;
  /** Share of the month's gross, 0 to 1. */
  share: number;
}

export interface StatementDayLine extends DerivedTotals {
  day: string;
}

export interface Statement {
  month: string;
  label: string;
  totals: DerivedTotals;
  byRail: StatementRailLine[];
  byDay: StatementDayLine[];
}

export function buildStatement(month: string, rows: readonly StatementGroupRow[]): Statement {
  let totals = emptyTotals();
  const rails = new Map<string, { network: string; currency: string; totals: MoneyTotals }>();
  const days = new Map<string, MoneyTotals>();
  for (const row of rows) {
    const t = rowTotals(row);
    totals = addTotals(totals, t);
    const network = row.network || "unknown";
    const currency = row.currency || "unknown";
    const railKey = `${network}:${currency}`;
    const rail = rails.get(railKey) || { network, currency, totals: emptyTotals() };
    rail.totals = addTotals(rail.totals, t);
    rails.set(railKey, rail);
    const day = String(row.day || "").slice(0, 10);
    days.set(day, addTotals(days.get(day) || emptyTotals(), t));
  }
  const derived = deriveTotals(totals);
  const byRail = Array.from(rails.values())
    .map(({ network, currency, totals: t }) => ({
      network,
      currency,
      ...deriveTotals(t),
      share: derived.grossCents > 0 ? t.grossCents / derived.grossCents : 0,
    }))
    .sort((a, b) => b.grossCents - a.grossCents || a.network.localeCompare(b.network) || a.currency.localeCompare(b.currency));
  const byDay = Array.from(days.entries())
    .map(([day, t]) => ({ day, ...deriveTotals(t) }))
    .sort((a, b) => a.day.localeCompare(b.day));
  return { month, label: monthLabel(month), totals: derived, byRail, byDay };
}

/** One aggregated row per month from the database. */
export interface MonthGroupRow {
  month: string;
  n: number | string;
  gross: string | number | null;
  on_chain: string | number | null;
  accrual: string | number | null;
  surcharge: string | number | null;
}

export interface SummaryLine extends DerivedTotals {
  month: string;
  label: string;
}

/** One line per month in `months` (in that order), zero when nothing was paid. */
export function buildMonthlySummary(
  months: readonly string[],
  rows: readonly MonthGroupRow[]
): SummaryLine[] {
  const byMonth = new Map<string, MoneyTotals>();
  for (const row of rows) {
    const key = String(row.month || "").slice(0, 7);
    byMonth.set(key, addTotals(byMonth.get(key) || emptyTotals(), rowTotals(row)));
  }
  return months.map((month) => ({
    month,
    label: monthLabel(month),
    ...deriveTotals(byMonth.get(month) || emptyTotals()),
  }));
}

/** "$1,234.56"; negative amounts as "-$3.00". */
export function formatCents(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  return `${sign}$${dollars}.${pad2(abs % 100)}`;
}

/** "12.5%" with one decimal; "<0.1%" for tiny shares. */
export function formatShare(share: number): string {
  if (!(share > 0)) return "0%";
  const pct = share * 100;
  if (pct < 0.1) return "<0.1%";
  return `${pct.toFixed(1)}%`;
}

/** "1234.56" for CSV cells (no symbol, no thousands separator). */
export function centsToDecimal(cents: number): string {
  const sign = cents < 0 ? "-" : "";
  const abs = Math.abs(Math.round(cents));
  return `${sign}${Math.floor(abs / 100)}.${pad2(abs % 100)}`;
}

/** One paid invoice, as the CSV lists it. */
export interface StatementPaymentRow {
  id: string;
  paid_at: string | null;
  order_id: string | null;
  description: string | null;
  store_name: string | null;
  network: string | null;
  currency: string | null;
  pay_amount: string | null;
  payer_wallet: string | null;
  tx_hash: string | null;
  gross: string | number | null;
  on_chain: string | number | null;
  accrual: string | number | null;
  surcharge: string | number | null;
}

export const STATEMENT_CSV_HEADERS = [
  "paid_at_utc",
  "invoice_id",
  "order_id",
  "description",
  "store",
  "network",
  "coin",
  "coin_amount",
  "gross_usd",
  "on_chain_fee_usd",
  "received_in_wallet_usd",
  "fee_balance_accrual_usd",
  "white_label_surcharge_usd",
  "total_fees_usd",
  "net_usd",
  "payer_wallet",
  "tx_hash",
  "explorer_url",
] as const;

/**
 * The statement's payments as CSV: a UTF-8 byte order mark (so spreadsheet
 * programs read accents correctly), CRLF line ends, and cells protected
 * against formula injection by src/lib/csv.ts. Per row, gross - total fees
 * = net exactly.
 */
export function statementPaymentsCsv(
  rows: readonly StatementPaymentRow[],
  helpers: {
    networkName: (network: string) => string;
    explorerUrl: (network: string, txHash: string) => string;
  }
): string {
  const lines = rows.map((row) => {
    const t = deriveTotals(rowTotals({ n: 1, ...row }));
    const network = row.network || "";
    return toCsvRow([
      row.paid_at || "",
      row.id,
      row.order_id || "",
      row.description || "",
      row.store_name || "",
      network ? helpers.networkName(network) : "",
      row.currency || "",
      network ? row.pay_amount || "" : "",
      centsToDecimal(t.grossCents),
      centsToDecimal(t.onChainFeeCents),
      centsToDecimal(t.receivedCents),
      centsToDecimal(t.accrualCents),
      centsToDecimal(t.surchargeCents),
      centsToDecimal(t.feesCents),
      centsToDecimal(t.netCents),
      row.payer_wallet || "",
      row.tx_hash || "",
      row.tx_hash && network ? helpers.explorerUrl(network, row.tx_hash) : "",
    ]);
  });
  return "\u{FEFF}" + [STATEMENT_CSV_HEADERS.join(","), ...lines].join("\r\n") + "\r\n";
}
