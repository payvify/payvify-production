import { query, queryOne } from "./db";
import {
  ALL_SUPPORTED_NETWORKS,
  getExplorerTxUrl,
  type NetworkKey,
  type SupportedCurrency,
} from "./chain-constants";
import { CUSTOMER_RAIL_NETWORKS } from "./invoice-rail";
import { WEBHOOK_EVENT_SQL_PATTERN } from "./webhooks";

/**
 * Figures for the merchant dashboard: the home Overview (KPIs, chart, recent
 * activity), the payments explorer, the payment detail page, the CSV export
 * (and its file name) and the Developer workspace's recent webhook deliveries.
 *
 * Two halves:
 * - pure calculations and SQL statement builders (unit-tested, no database);
 * - thin runners at the bottom that execute those statements.
 *
 * Rules every figure follows:
 * - Only the merchant's own stores: every statement takes the store ids and
 *   filters `merchant_id = ANY($n)`; nothing reads a store id from the URL
 *   without the caller checking it against the merchant's stores first.
 * - Payments of the merchant's own fee balance (`kind = 'fee_settlement'`)
 *   are not income and are left out.
 * - The Base Sepolia test network is left out: it is not real money.
 * - Amounts are in US dollars (`base_amount` is USD for every invoice).
 * - Net = gross - on-chain fee - fee-balance accrual - white-label surcharge,
 *   so Gross - Fees = Net holds everywhere (KPIs, explorer totals, CSV).
 * - Timestamps are ISO strings (UTC); periods are whole UTC days.
 */

export const DAY_MS = 86_400_000;

export type InvoiceStatus = "pending" | "confirming" | "paid" | "expired";
export const INVOICE_STATUSES: readonly InvoiceStatus[] = ["pending", "confirming", "paid", "expired"];

export function isInvoiceStatus(value: unknown): value is InvoiceStatus {
  return typeof value === "string" && (INVOICE_STATUSES as readonly string[]).includes(value);
}

/** Pill label and colours: pending amber, confirming sky, paid emerald, expired slate. */
export const INVOICE_STATUS_META: Record<InvoiceStatus, { label: string; className: string }> = {
  pending: { label: "Pending", className: "bg-amber-500/15 border-amber-500/40 text-amber-200" },
  confirming: { label: "Confirming", className: "bg-sky-500/15 border-sky-500/40 text-sky-200" },
  paid: { label: "Paid", className: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300" },
  expired: { label: "Expired", className: "bg-slate-500/15 border-slate-500/40 text-slate-300" },
};

/** Every coin a payment can be made in, in the order the filters list them. */
export const EXPLORER_COINS: readonly SupportedCurrency[] = [
  "USDC",
  "USDT",
  "EURC",
  "ETH",
  "POL",
  "BNB",
  "SOL",
  "BTC",
  "LTC",
  "DOGE",
  "TRX",
];

/** The value of the network filter for customer-choice invoices still without a network. */
export const NETWORK_NOT_CHOSEN = "none";

export const EXPLORER_NETWORK_OPTIONS: ReadonlyArray<{ value: string; label: string }> = [
  ...CUSTOMER_RAIL_NETWORKS.map((n) => ({ value: n as string, label: ALL_SUPPORTED_NETWORKS[n].shortName })),
  { value: NETWORK_NOT_CHOSEN, label: "Not chosen yet" },
];

// ---------------------------------------------------------------------------
// Numbers and text
// ---------------------------------------------------------------------------

function toNumber(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

/** Rounds to 6 decimals (the fee ledger's precision) so sums do not drift. */
export function roundUsd6(value: number): number {
  const n = Math.round(toNumber(value) * 1e6) / 1e6;
  return Object.is(n, -0) ? 0 : n;
}

const USD_FORMAT = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const EUR_FORMAT = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "EUR",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const COUNT_FORMAT = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** "$1,234.56"; never "-$0.00". */
export function formatUsd(value: number): string {
  const cents = Math.round(toNumber(value) * 100) / 100;
  return USD_FORMAT.format(Object.is(cents, -0) || cents === 0 ? 0 : cents);
}

/** An amount in the currency the merchant stated it in (USD or EUR). */
export function formatMoney(value: number, currency: string | null | undefined): string {
  if ((currency || "").toUpperCase() === "EUR") {
    const cents = Math.round(toNumber(value) * 100) / 100;
    return EUR_FORMAT.format(cents === 0 ? 0 : cents);
  }
  return formatUsd(value);
}

export function formatCount(value: number): string {
  return COUNT_FORMAT.format(Math.round(toNumber(value)));
}

/** 0.875 -> "87.5%". */
export function formatPercent(ratio: number): string {
  return `${(toNumber(ratio) * 100).toFixed(1)}%`;
}

/**
 * A USD amount for a spreadsheet: no symbol or separators, at least 2 and at
 * most 6 decimals, so "25.00", "0.125", "24.875" (exact, nothing rounded away).
 */
export function formatUsdPlain(value: number): string {
  const fixed = roundUsd6(value).toFixed(6);
  return fixed.replace(/(\.\d{2}\d*?)0+$/, "$1");
}

/** "0x1234ab...cdef" for long addresses and hashes; short values unchanged. */
export function shortenMiddle(value: string | null | undefined, head = 6, tail = 4): string {
  const text = (value || "").trim();
  if (text.length <= head + tail + 3) return text;
  return `${text.slice(0, head)}...${text.slice(-tail)}`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** "30 Nov 2026, 14:05 UTC" (with seconds: "14:05:09 UTC"); "" when the value is not a date. */
export function formatUtcDateTime(iso: string | null | undefined, opts: { seconds?: boolean } = {}): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const time = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}${opts.seconds ? `:${pad2(d.getUTCSeconds())}` : ""}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${time} UTC`;
}

/** "YYYY-MM-DD" -> "30 Nov 2026"; "" when invalid. */
export function formatUtcDay(day: string): string {
  if (!parseUtcDay(day)) return "";
  const [y, m, d] = day.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

/** A valid calendar day "YYYY-MM-DD" between 2020 and 2100, otherwise "". */
export function parseUtcDay(raw: unknown): string {
  const value = (Array.isArray(raw) ? raw[0] : raw) as unknown;
  if (typeof value !== "string") return "";
  const text = value.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2020 || y > 2100) return "";
  const roundTrip = new Date(Date.UTC(y, mo - 1, d)).toISOString().slice(0, 10);
  return roundTrip === text ? text : "";
}

export function startOfUtcDayMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function dayStartIso(day: string): string {
  return `${day}T00:00:00.000Z`;
}

function nextDayStartIso(day: string): string {
  return new Date(Date.parse(dayStartIso(day)) + DAY_MS).toISOString();
}

/** A network's short name ("Base", "BNB Chain", "TRON"); the raw key for unknown values. */
export function networkName(network: string | null | undefined): string {
  if (!network) return "";
  const net = ALL_SUPPORTED_NETWORKS[network as NetworkKey];
  return net ? net.shortName : network;
}

/** "USDC on Base"; for a customer-choice invoice still without a network: "Customer chooses". */
export function coinOnNetworkLabel(params: {
  currency: string | null | undefined;
  network: string | null | undefined;
  customerRail?: number | null;
}): string {
  if (params.network && params.currency) return `${params.currency} on ${networkName(params.network)}`;
  if (Number(params.customerRail ?? 0) === 1) {
    return params.currency ? `${params.currency}, customer chooses the network` : "Customer chooses";
  }
  return "Not set";
}

// ---------------------------------------------------------------------------
// Overview periods
// ---------------------------------------------------------------------------

export const OVERVIEW_PERIODS = ["7d", "30d", "90d"] as const;
export type OverviewPeriod = (typeof OVERVIEW_PERIODS)[number];
export const DEFAULT_OVERVIEW_PERIOD: OverviewPeriod = "30d";
export const PERIOD_DAYS: Record<OverviewPeriod, number> = { "7d": 7, "30d": 30, "90d": 90 };

export function parseOverviewPeriod(raw: unknown): OverviewPeriod {
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" && (OVERVIEW_PERIODS as readonly string[]).includes(value)
    ? (value as OverviewPeriod)
    : DEFAULT_OVERVIEW_PERIOD;
}

export interface PeriodWindow {
  period: OverviewPeriod;
  days: number;
  /** 00:00 UTC of the first day shown. */
  currentStart: string;
  /** Exclusive end: the moment the page was rendered. */
  currentEnd: string;
  /** The same stretch of time, `days` days earlier. */
  previousStart: string;
  previousEnd: string;
  /** The first and the last UTC day of the current period (YYYY-MM-DD). */
  firstDay: string;
  lastDay: string;
}

/**
 * The last `days` UTC days including today, up to now, and the same stretch
 * `days` days earlier. Both windows have exactly the same length, so today's
 * partial day is compared with the same part of the day `days` days before.
 * The chart shows exactly these days (fillRevenueDays with the same `days`).
 */
export function buildPeriodWindow(period: OverviewPeriod, now: Date = new Date()): PeriodWindow {
  const days = PERIOD_DAYS[period];
  const nowMs = now.getTime();
  const todayMs = startOfUtcDayMs(nowMs);
  const currentStartMs = todayMs - (days - 1) * DAY_MS;
  const shift = days * DAY_MS;
  return {
    period,
    days,
    currentStart: new Date(currentStartMs).toISOString(),
    currentEnd: new Date(nowMs).toISOString(),
    previousStart: new Date(currentStartMs - shift).toISOString(),
    previousEnd: new Date(nowMs - shift).toISOString(),
    firstDay: new Date(currentStartMs).toISOString().slice(0, 10),
    lastDay: new Date(todayMs).toISOString().slice(0, 10),
  };
}

// ---------------------------------------------------------------------------
// KPIs
// ---------------------------------------------------------------------------

/** Sums over one period, straight from the database. */
export interface PeriodTotals {
  paidCount: number;
  expiredCount: number;
  grossUsd: number;
  onchainFeeUsd: number;
  accrualUsd: number;
  surchargeUsd: number;
}

export const EMPTY_PERIOD_TOTALS: PeriodTotals = {
  paidCount: 0,
  expiredCount: 0,
  grossUsd: 0,
  onchainFeeUsd: 0,
  accrualUsd: 0,
  surchargeUsd: 0,
};

export interface DerivedTotals extends PeriodTotals {
  /** On-chain fee + fee-balance accrual + white-label surcharge. */
  feesUsd: number;
  /** Gross - fees. */
  netUsd: number;
  /** Gross per paid invoice; 0 without payments. */
  averageUsd: number;
  /** paid / (paid + expired); null when neither happened. */
  conversion: number | null;
}

export function deriveTotals(t: PeriodTotals): DerivedTotals {
  const paidCount = Math.max(0, Math.round(toNumber(t.paidCount)));
  const expiredCount = Math.max(0, Math.round(toNumber(t.expiredCount)));
  const grossUsd = roundUsd6(t.grossUsd);
  const onchainFeeUsd = roundUsd6(t.onchainFeeUsd);
  const accrualUsd = roundUsd6(t.accrualUsd);
  const surchargeUsd = roundUsd6(t.surchargeUsd);
  const feesUsd = roundUsd6(onchainFeeUsd + accrualUsd + surchargeUsd);
  const decided = paidCount + expiredCount;
  return {
    paidCount,
    expiredCount,
    grossUsd,
    onchainFeeUsd,
    accrualUsd,
    surchargeUsd,
    feesUsd,
    netUsd: roundUsd6(grossUsd - feesUsd),
    averageUsd: paidCount > 0 ? roundUsd6(grossUsd / paidCount) : 0,
    conversion: decided > 0 ? paidCount / decided : null,
  };
}

export interface OpenInvoicesSnapshot {
  count: number;
  amountUsd: number;
  /** Open-amount links whose customer has not entered the amount yet (no USD value). */
  customerEntersAmount: number;
}

export type ChangeDirection = "up" | "down" | "flat" | "new" | "none";

export interface KpiChange {
  direction: ChangeDirection;
  /** Short visible text: "+12.3%", "-2.0 pts", "No change", "New". */
  text: string;
  /** Full sentence for screen readers and the title attribute. */
  description: string;
  tone: "good" | "bad" | "neutral";
}

function formatSignedPercent(pct: number): string {
  const abs = Math.abs(pct);
  const digits = abs >= 100 ? 0 : 1;
  const text = abs.toLocaleString("en-US", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  return `${pct > 0 ? "+" : "-"}${text}%`;
}

/**
 * The change of a KPI against the previous period. `percent` compares amounts
 * and counts; `points` compares two rates (conversion) in percentage points.
 * `higherIsBetter` colours the change; null keeps it neutral (fees).
 */
export function describeChange(
  current: number | null,
  previous: number | null,
  opts: { mode: "percent" | "points"; higherIsBetter: boolean | null; comparedWith: string }
): KpiChange {
  const versus = `the ${opts.comparedWith}`;
  if (current === null || !Number.isFinite(current)) {
    return { direction: "none", text: "No data", description: "Nothing to measure in this period", tone: "neutral" };
  }
  const toneFor = (direction: "up" | "down"): KpiChange["tone"] => {
    if (opts.higherIsBetter === null) return "neutral";
    return (direction === "up") === opts.higherIsBetter ? "good" : "bad";
  };

  if (opts.mode === "points") {
    if (previous === null || !Number.isFinite(previous)) {
      return { direction: "new", text: "New", description: `Nothing in ${versus} to compare with`, tone: "neutral" };
    }
    const diff = (current - previous) * 100;
    if (Math.abs(diff) < 0.05) {
      return { direction: "flat", text: "No change", description: `No change from ${versus}`, tone: "neutral" };
    }
    const direction = diff > 0 ? "up" : "down";
    const text = `${diff > 0 ? "+" : "-"}${Math.abs(diff).toFixed(1)} pts`;
    return {
      direction,
      text,
      description: `${direction === "up" ? "Up" : "Down"} ${Math.abs(diff).toFixed(1)} percentage points from ${versus}`,
      tone: toneFor(direction),
    };
  }

  const prev = previous === null || !Number.isFinite(previous) ? 0 : previous;
  if (prev === 0) {
    if (Math.abs(current) < 1e-9) {
      return { direction: "flat", text: "No change", description: `No change from ${versus}`, tone: "neutral" };
    }
    return { direction: "new", text: "New", description: `Nothing in ${versus} to compare with`, tone: "neutral" };
  }
  const pct = ((current - prev) / Math.abs(prev)) * 100;
  if (Math.abs(pct) < 0.05) {
    return { direction: "flat", text: "No change", description: `No change from ${versus}`, tone: "neutral" };
  }
  const direction = pct > 0 ? "up" : "down";
  const text = formatSignedPercent(pct);
  return {
    direction,
    text,
    description: `${direction === "up" ? "Up" : "Down"} ${text.slice(1)} from ${versus}`,
    tone: toneFor(direction),
  };
}

export type KpiId = "gross" | "net" | "payments" | "average" | "conversion" | "open" | "fees";

export interface KpiCard {
  id: KpiId;
  label: string;
  value: string;
  detail: string;
  /** Null for a snapshot (open invoices), which has no previous period. */
  change: KpiChange | null;
}

function plural(n: number, one: string, many: string): string {
  return `${formatCount(n)} ${n === 1 ? one : many}`;
}

/** The seven Overview cards, in display order. */
export function buildKpiCards(input: {
  current: PeriodTotals;
  previous: PeriodTotals;
  open: OpenInvoicesSnapshot;
  days: number;
}): KpiCard[] {
  const cur = deriveTotals(input.current);
  const prev = deriveTotals(input.previous);
  const comparedWith = `previous ${input.days} days`;
  const percent = (higherIsBetter: boolean | null) => ({ mode: "percent" as const, higherIsBetter, comparedWith });

  const feeParts = [`${formatUsd(cur.onchainFeeUsd)} taken on-chain`, `${formatUsd(cur.accrualUsd)} added to your fee balance`];
  if (cur.surchargeUsd > 0) feeParts.push(`${formatUsd(cur.surchargeUsd)} white-label surcharge`);

  const openDetail =
    input.open.count === 0
      ? "Nothing waiting for payment"
      : `${formatUsd(input.open.amountUsd)} waiting for payment` +
        (input.open.customerEntersAmount > 0
          ? `, plus ${plural(input.open.customerEntersAmount, "link", "links")} where the customer enters the amount`
          : "");

  return [
    {
      id: "gross",
      label: "Gross volume",
      value: formatUsd(cur.grossUsd),
      detail: `From ${plural(cur.paidCount, "paid invoice", "paid invoices")}`,
      change: describeChange(cur.grossUsd, prev.grossUsd, percent(true)),
    },
    {
      id: "net",
      label: "Net received",
      value: formatUsd(cur.netUsd),
      detail: "Gross volume minus every Payvify fee",
      change: describeChange(cur.netUsd, prev.netUsd, percent(true)),
    },
    {
      id: "payments",
      label: "Payments",
      value: formatCount(cur.paidCount),
      detail: "Invoices paid in this period",
      change: describeChange(cur.paidCount, prev.paidCount, percent(true)),
    },
    {
      id: "average",
      label: "Average payment",
      value: formatUsd(cur.averageUsd),
      detail: "Gross volume per paid invoice",
      change: describeChange(
        cur.paidCount > 0 ? cur.averageUsd : null,
        prev.paidCount > 0 ? prev.averageUsd : null,
        percent(true)
      ),
    },
    {
      id: "conversion",
      label: "Conversion",
      value: cur.conversion === null ? "No data" : formatPercent(cur.conversion),
      detail: `${formatCount(cur.paidCount)} paid, ${formatCount(cur.expiredCount)} expired`,
      change: describeChange(cur.conversion, prev.conversion, { mode: "points", higherIsBetter: true, comparedWith }),
    },
    {
      id: "open",
      label: "Open invoices",
      value: formatCount(input.open.count),
      detail: openDetail,
      change: null,
    },
    {
      id: "fees",
      label: "Fees",
      value: formatUsd(cur.feesUsd),
      detail: feeParts.join(", "),
      change: describeChange(cur.feesUsd, prev.feesUsd, percent(null)),
    },
  ];
}

// ---------------------------------------------------------------------------
// One invoice: money, activity, timeline, metadata
// ---------------------------------------------------------------------------

export interface InvoiceMoney {
  grossUsd: number;
  onchainFeeUsd: number;
  accrualUsd: number;
  surchargeUsd: number;
  /** On-chain fee + accrual + surcharge. */
  feesUsd: number;
  /** Gross - fees: what the merchant keeps once every fee is settled. */
  netUsd: number;
  /** What the payment sent to the merchant's wallet (gross - on-chain fee). */
  inWalletUsd: number;
}

export function invoiceMoney(input: {
  baseAmount: unknown;
  feeAmount: unknown;
  merchantAmount: unknown;
  accrualUsd?: unknown;
  surchargeUsd?: unknown;
}): InvoiceMoney {
  const grossUsd = roundUsd6(toNumber(input.baseAmount));
  const onchainFeeUsd = roundUsd6(toNumber(input.feeAmount));
  const accrualUsd = roundUsd6(toNumber(input.accrualUsd));
  const surchargeUsd = roundUsd6(toNumber(input.surchargeUsd));
  const feesUsd = roundUsd6(onchainFeeUsd + accrualUsd + surchargeUsd);
  return {
    grossUsd,
    onchainFeeUsd,
    accrualUsd,
    surchargeUsd,
    feesUsd,
    netUsd: roundUsd6(grossUsd - feesUsd),
    inWalletUsd: roundUsd6(toNumber(input.merchantAmount)),
  };
}

/** How the platform fee of one invoice is (or will be) taken, in one line. */
export function invoiceFeeSummary(params: {
  status: string;
  kind?: string | null;
  settlementMode: string | null | undefined;
  network: string | null;
  feePercent: number;
  money: InvoiceMoney;
  /** The platform rate today, used for the estimate on unpaid direct invoices. */
  platformFeePercent: number;
}): string {
  const paid = params.status === "paid";
  if (params.kind === "fee_settlement") return "None: this invoice pays your fee balance";
  if (params.money.onchainFeeUsd > 0) {
    const pct = `${toNumber(params.feePercent).toFixed(2)}%`;
    return paid
      ? `${formatUsd(params.money.onchainFeeUsd)} (${pct}) taken on-chain inside the payment`
      : `${formatUsd(params.money.onchainFeeUsd)} (${pct}), taken on-chain inside the payment when it is paid`;
  }
  if (params.money.accrualUsd > 0) return `${formatUsd(params.money.accrualUsd)} added to your fee balance`;
  if (paid) return "None";
  if (!params.network) return "Depends on the coin the customer chooses";
  if (params.settlementMode === "direct_p2p" && params.platformFeePercent > 0) {
    const estimate = (params.money.grossUsd * params.platformFeePercent) / 100;
    return `About ${formatUsd(estimate)} (${params.platformFeePercent.toFixed(2)}%), added to your fee balance when it is paid`;
  }
  return "None";
}

export const FEE_LEDGER_KIND_LABELS: Record<string, string> = {
  accrual: "Fee added to your balance",
  surcharge: "White-label surcharge",
  payment: "Fee balance payment",
  adjustment: "Adjustment by Payvify",
};

/** Invoice ids are "inv_" plus hex; anything outside this shape is rejected before a query. */
export function isPlausibleInvoiceId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{4,80}$/.test(value);
}

/** The amount column of a list: USD, or what the customer still has to enter. */
export function invoiceAmountUsdLabel(row: { base_amount: unknown; allow_open_amount?: unknown }): string {
  if (Number(row.allow_open_amount ?? 0) === 1 && toNumber(row.base_amount) <= 0) return "Customer enters amount";
  return formatUsd(toNumber(row.base_amount));
}

/** "EUR 50.00 requested" style line for invoices stated in euros; null for USD. */
export function requestedAmountLabel(row: { amount_currency?: string | null; requested_amount?: unknown }): string | null {
  if ((row.amount_currency || "USD").toUpperCase() !== "EUR") return null;
  if (row.requested_amount === null || row.requested_amount === undefined) return null;
  return `${formatMoney(toNumber(row.requested_amount), "EUR")} requested`;
}

export type ActivityKind = "paid" | "expired" | "detected" | "submitted" | "created";

/**
 * What last happened to an invoice, for the Recent activity list. Must match
 * the `event_at` expression of recentActivityStatement.
 */
export function activityEvent(row: {
  status: string;
  created_at: string;
  paid_at?: string | null;
  expires_at: string;
  tx_verified_at?: string | null;
}): { kind: ActivityKind; label: string; at: string } {
  switch (row.status) {
    case "paid":
      return { kind: "paid", label: "Paid", at: row.paid_at || row.created_at };
    case "expired":
      return { kind: "expired", label: "Expired", at: row.expires_at };
    case "confirming":
      return row.tx_verified_at
        ? { kind: "detected", label: "Payment detected", at: row.tx_verified_at }
        : { kind: "submitted", label: "Transaction submitted", at: row.created_at };
    default:
      return { kind: "created", label: "Created", at: row.created_at };
  }
}

export interface TimelineStep {
  key: "created" | "coin" | "amount" | "detected" | "confirmations" | "verified" | "paid" | "expired" | "expires";
  label: string;
  state: "done" | "current" | "upcoming" | "failed";
  /** ISO time, or null when the step's time is not recorded. */
  at: string | null;
  detail?: string;
}

export interface TimelineInvoice {
  status: string;
  created_at: string;
  paid_at: string | null;
  expires_at: string;
  tx_hash: string | null;
  tx_verified_at?: string | null;
  confirmations: number | string | null;
  network: string | null;
  currency: string | null;
  customer_rail?: number | null;
  allow_open_amount?: number | null;
  base_amount: number | string;
}

function confirmationsDetail(count: number, required: number | null): string {
  if (!required || required <= 0) return `${formatCount(count)} ${count === 1 ? "confirmation" : "confirmations"}`;
  if (count >= required) return `${formatCount(count)} ${count === 1 ? "confirmation" : "confirmations"}, ${formatCount(required)} required`;
  return `${formatCount(count)} of ${formatCount(required)} confirmations`;
}

/**
 * The life of an invoice as far as the database records it. Times that are not
 * stored (when the customer chose the coin, when a transaction was first seen
 * on a paid invoice) are shown without a time rather than guessed.
 */
export function buildInvoiceTimeline(
  inv: TimelineInvoice,
  opts: { confirmationsRequired: number | null }
): TimelineStep[] {
  const steps: TimelineStep[] = [];
  const customerRail = Number(inv.customer_rail ?? 0) === 1;
  const openAmount = Number(inv.allow_open_amount ?? 0) === 1;
  const chosen = Boolean(inv.network && inv.currency);
  const confirmations = Math.max(0, Math.round(toNumber(inv.confirmations)));
  const status = inv.status;

  steps.push({
    key: "created",
    label: "Invoice created",
    state: "done",
    at: inv.created_at,
    detail: customerRail
      ? "The customer chooses the network and coin at checkout."
      : chosen
        ? `To be paid in ${coinOnNetworkLabel({ currency: inv.currency, network: inv.network })}.`
        : undefined,
  });

  let waitingOnCustomer = false;
  if (customerRail) {
    if (chosen) {
      steps.push({
        key: "coin",
        label: "Coin chosen by the customer",
        state: "done",
        at: null,
        detail: `${coinOnNetworkLabel({ currency: inv.currency, network: inv.network })}. The time of the choice is not recorded.`,
      });
    } else if (status === "pending") {
      waitingOnCustomer = true;
      steps.push({ key: "coin", label: "Waiting for the customer to choose a coin", state: "current", at: null });
    } else {
      steps.push({ key: "coin", label: "No coin was chosen", state: "failed", at: null });
    }
  }

  if (openAmount) {
    if (toNumber(inv.base_amount) > 0) {
      steps.push({
        key: "amount",
        label: "Amount entered by the customer",
        state: "done",
        at: null,
        detail: formatUsd(toNumber(inv.base_amount)),
      });
    } else if (status === "pending") {
      if (!waitingOnCustomer) {
        steps.push({ key: "amount", label: "Waiting for the customer to enter the amount", state: "current", at: null });
      } else {
        steps.push({ key: "amount", label: "The customer enters the amount", state: "upcoming", at: null });
      }
      waitingOnCustomer = true;
    } else {
      steps.push({ key: "amount", label: "No amount was entered", state: "failed", at: null });
    }
  }

  if (status === "paid") {
    steps.push({ key: "detected", label: "Transaction detected", state: "done", at: null });
    steps.push({
      key: "confirmations",
      label: "Confirmations",
      state: "done",
      at: null,
      detail: confirmationsDetail(confirmations, opts.confirmationsRequired),
    });
    steps.push({ key: "verified", label: "Verified on-chain", state: "done", at: inv.tx_verified_at || inv.paid_at });
    steps.push({ key: "paid", label: "Paid", state: "done", at: inv.paid_at });
    return steps;
  }

  if (status === "confirming") {
    if (inv.tx_verified_at) {
      steps.push({ key: "detected", label: "Transaction detected", state: "done", at: inv.tx_verified_at });
      steps.push({
        key: "confirmations",
        label: "Waiting for confirmations",
        state: "current",
        at: null,
        detail: confirmationsDetail(confirmations, opts.confirmationsRequired),
      });
    } else {
      steps.push({
        key: "detected",
        label: "Transaction submitted by the payer",
        state: "current",
        at: null,
        detail: "The hash was submitted but has not been matched on-chain yet.",
      });
      steps.push({ key: "expires", label: "Expires unless the payment is matched", state: "upcoming", at: inv.expires_at });
    }
    steps.push({ key: "verified", label: "Verified on-chain", state: "upcoming", at: null });
    steps.push({ key: "paid", label: "Paid", state: "upcoming", at: null });
    return steps;
  }

  if (status === "pending") {
    steps.push({
      key: "detected",
      label: "Waiting for the payment",
      state: waitingOnCustomer ? "upcoming" : "current",
      at: null,
    });
    steps.push({ key: "expires", label: "Expires", state: "upcoming", at: inv.expires_at });
    return steps;
  }

  // Expired (or any unknown status).
  steps.push({
    key: "detected",
    label: inv.tx_hash ? "A transaction was submitted but never matched" : "No payment was detected",
    state: "failed",
    at: null,
  });
  steps.push({ key: "expired", label: "Expired", state: "failed", at: inv.expires_at });
  return steps;
}

/** The event name of a stored webhook body ("invoice.paid"), read from its first characters. */
export function webhookEventFromPayload(payloadHead: string | null | undefined): string {
  const m = /"event"\s*:\s*"([a-z_.]{1,40})"/.exec(payloadHead || "");
  return m ? m[1] : "unknown";
}

export interface AmlFlag {
  category: string;
  address: string;
  screenedAt: string;
}

/** The AML flag the screening adds to an invoice's metadata, or null. */
export function amlFlagFromMetadata(metadataJson: string | null | undefined): AmlFlag | null {
  if (!metadataJson) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(metadataJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const meta = parsed as Record<string, unknown>;
  if (meta.aml_flagged !== true && meta.aml_flagged !== "true" && meta.aml_flagged !== 1) return null;
  return {
    category: typeof meta.aml_risk_category === "string" ? meta.aml_risk_category : "",
    address: typeof meta.aml_flagged_address === "string" ? meta.aml_flagged_address : "",
    screenedAt: typeof meta.aml_screened_at === "string" ? meta.aml_screened_at : "",
  };
}

/**
 * Metadata for display: pretty-printed when it is JSON, the raw text otherwise
 * (it is stored cut at 4000 characters, which can break the JSON). The caller
 * renders it as text, so nothing in it is interpreted as markup.
 */
export function prettyMetadata(metadataJson: string | null | undefined): { text: string; valid: boolean } | null {
  if (!metadataJson || !metadataJson.trim()) return null;
  try {
    const parsed: unknown = JSON.parse(metadataJson);
    if (parsed && typeof parsed === "object" && Object.keys(parsed as object).length === 0) return null;
    return { text: JSON.stringify(parsed, null, 2), valid: true };
  } catch {
    return { text: metadataJson, valid: false };
  }
}

// ---------------------------------------------------------------------------
// Payments explorer filters
// ---------------------------------------------------------------------------

export const PAYMENTS_PAGE_SIZE = 25;
export const PAYMENT_SORTS = ["newest", "oldest", "amount"] as const;
export type PaymentSort = (typeof PAYMENT_SORTS)[number];
export const PAYMENT_SORT_LABELS: Record<PaymentSort, string> = {
  newest: "Newest first",
  oldest: "Oldest first",
  amount: "Largest amount",
};

const MAX_QUERY_LENGTH = 128;
const MAX_PAGE = 10_000;

export interface PaymentFilters {
  /** Order id, invoice id, transaction hash or payer wallet (substring). */
  q: string;
  status: InvoiceStatus | "";
  /** The requested store id, unchecked: the caller keeps it only if the merchant owns it. */
  store: string;
  network: NetworkKey | typeof NETWORK_NOT_CHOSEN | "";
  coin: SupportedCurrency | "";
  /** Created on or after this UTC day (YYYY-MM-DD). */
  from: string;
  /** Created on or before this UTC day (YYYY-MM-DD). */
  to: string;
  sort: PaymentSort;
  page: number;
}

export const DEFAULT_PAYMENT_FILTERS: PaymentFilters = {
  q: "",
  status: "",
  store: "",
  network: "",
  coin: "",
  from: "",
  to: "",
  sort: "newest",
  page: 1,
};

export type SearchParamsRecord = Record<string, string | string[] | undefined>;

function firstParam(sp: SearchParamsRecord, key: string): string {
  const value = sp[key];
  const text = Array.isArray(value) ? value[0] : value;
  return typeof text === "string" ? text : "";
}

/** URLSearchParams -> the record pages receive (first value of each key). */
export function searchParamsToRecord(params: URLSearchParams): SearchParamsRecord {
  const out: SearchParamsRecord = {};
  for (const [key, value] of params) {
    if (!(key in out)) out[key] = value;
  }
  return out;
}

/** Reads the explorer's GET form; anything unknown or malformed falls back to "all". */
export function parsePaymentFilters(sp: SearchParamsRecord): PaymentFilters {
  // eslint-disable-next-line no-control-regex
  const q = firstParam(sp, "q").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, MAX_QUERY_LENGTH);
  const statusRaw = firstParam(sp, "status");
  const networkRaw = firstParam(sp, "network");
  const coinRaw = firstParam(sp, "coin").toUpperCase();
  const sortRaw = firstParam(sp, "sort");
  let from = parseUtcDay(firstParam(sp, "from"));
  let to = parseUtcDay(firstParam(sp, "to"));
  if (from && to && from > to) [from, to] = [to, from];
  const pageNum = Number.parseInt(firstParam(sp, "page"), 10);
  const store = firstParam(sp, "store").trim();
  return {
    q,
    status: isInvoiceStatus(statusRaw) ? statusRaw : "",
    store: /^[A-Za-z0-9_-]{1,80}$/.test(store) ? store : "",
    network:
      networkRaw === NETWORK_NOT_CHOSEN
        ? NETWORK_NOT_CHOSEN
        : (CUSTOMER_RAIL_NETWORKS as readonly string[]).includes(networkRaw)
          ? (networkRaw as NetworkKey)
          : "",
    coin: (EXPLORER_COINS as readonly string[]).includes(coinRaw) ? (coinRaw as SupportedCurrency) : "",
    from,
    to,
    sort: (PAYMENT_SORTS as readonly string[]).includes(sortRaw) ? (sortRaw as PaymentSort) : "newest",
    page: Number.isFinite(pageNum) && pageNum >= 1 ? Math.min(pageNum, MAX_PAGE) : 1,
  };
}

/** True when a filter other than sort and page is set. */
export function hasActivePaymentFilters(f: PaymentFilters): boolean {
  return Boolean(f.q || f.status || f.store || f.network || f.coin || f.from || f.to);
}

/**
 * The query string for these filters, defaults left out ("" when nothing is
 * set). `page: undefined` in overrides drops the page (for the export link).
 */
export function paymentFiltersToQuery(f: PaymentFilters, overrides: Partial<PaymentFilters> = {}): string {
  const merged: PaymentFilters = { ...f, ...overrides };
  const params = new URLSearchParams();
  if (merged.q) params.set("q", merged.q);
  if (merged.status) params.set("status", merged.status);
  if (merged.store) params.set("store", merged.store);
  if (merged.network) params.set("network", merged.network);
  if (merged.coin) params.set("coin", merged.coin);
  if (merged.from) params.set("from", merged.from);
  if (merged.to) params.set("to", merged.to);
  if (merged.sort && merged.sort !== "newest") params.set("sort", merged.sort);
  const dropPage = "page" in overrides && overrides.page === undefined;
  if (!dropPage && merged.page > 1) params.set("page", String(merged.page));
  const text = params.toString();
  return text ? `?${text}` : "";
}

/** Escapes LIKE wildcards so the merchant's text is matched literally (backslash is the default escape). */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export interface SqlStatement {
  text: string;
  values: unknown[];
}

const PAYMENT_ROW_SCOPE = `COALESCE(i.kind, 'payment') <> 'fee_settlement'
    AND i.network IS DISTINCT FROM 'base_sepolia'`;

/**
 * The WHERE clause (without the keyword) for the explorer and the export.
 * Placeholders start at `$${firstIndex}`; `values` holds them in order.
 */
export function buildPaymentsWhere(
  storeIds: readonly string[],
  f: PaymentFilters,
  firstIndex = 1
): { sql: string; values: unknown[] } {
  const values: unknown[] = [];
  const next = (value: unknown) => {
    values.push(value);
    return `$${firstIndex + values.length - 1}`;
  };
  const clauses = [`i.merchant_id = ANY(${next([...storeIds])}::text[])`, PAYMENT_ROW_SCOPE];
  if (f.status) clauses.push(`i.status = ${next(f.status)}`);
  if (f.network === NETWORK_NOT_CHOSEN) clauses.push("i.network IS NULL");
  else if (f.network) clauses.push(`i.network = ${next(f.network)}`);
  if (f.coin) clauses.push(`i.currency = ${next(f.coin)}`);
  if (f.from) clauses.push(`i.created_at >= ${next(dayStartIso(f.from))}`);
  if (f.to) clauses.push(`i.created_at < ${next(nextDayStartIso(f.to))}`);
  if (f.q) {
    const p = next(`%${escapeLikePattern(f.q)}%`);
    clauses.push(
      `(i.order_id ILIKE ${p} OR i.id ILIKE ${p} OR COALESCE(i.tx_hash, '') ILIKE ${p} OR COALESCE(i.payer_wallet, '') ILIKE ${p})`
    );
  }
  return { sql: clauses.join("\n    AND "), values };
}

export function paymentsOrderBy(sort: PaymentSort): string {
  if (sort === "oldest") return "i.created_at ASC, i.id ASC";
  if (sort === "amount") return "i.base_amount DESC, i.created_at DESC, i.id DESC";
  return "i.created_at DESC, i.id DESC";
}

export function pageCount(total: number, pageSize = PAYMENTS_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / pageSize));
}

/** Page numbers to link, with "gap" where pages are left out: 1 ... 4 5 6 ... 13. */
export function paginationItems(current: number, total: number): Array<number | "gap"> {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
  const wanted = new Set([1, total, current - 1, current, current + 1]);
  if (current <= 3) [2, 3, 4].forEach((p) => wanted.add(p));
  if (current >= total - 2) [total - 3, total - 2, total - 1].forEach((p) => wanted.add(p));
  const pages = [...wanted].filter((p) => p >= 1 && p <= total).sort((a, b) => a - b);
  const out: Array<number | "gap"> = [];
  pages.forEach((p, i) => {
    if (i > 0 && p - pages[i - 1] > 1) out.push("gap");
    out.push(p);
  });
  return out;
}

// ---------------------------------------------------------------------------
// SQL statements (pure: text and values; run by the functions further down)
// ---------------------------------------------------------------------------

/** Paid and expired invoices of both periods, bucketed, with their fee-ledger rows. */
export function overviewTotalsStatement(storeIds: readonly string[], w: PeriodWindow): SqlStatement {
  return {
    text: `WITH scoped AS (
  SELECT i.id, i.status, i.base_amount,
         COALESCE(NULLIF(i.fee_amount, '')::numeric, 0) AS onchain_fee,
         CASE WHEN i.status = 'paid' THEN i.paid_at ELSE i.expires_at END AS at
  FROM invoices i
  WHERE i.merchant_id = ANY($1::text[])
    AND ${PAYMENT_ROW_SCOPE}
    AND (
      (i.status = 'paid' AND i.paid_at >= $2 AND i.paid_at < $5)
      OR (i.status = 'expired' AND i.expires_at >= $2 AND i.expires_at < $5)
    )
),
tagged AS (
  SELECT s.*,
         CASE WHEN s.at >= $4 THEN 'current' WHEN s.at < $3 THEN 'previous' END AS bucket
  FROM scoped s
),
ledger AS (
  SELECT l.invoice_id,
         SUM(l.amount_usd) FILTER (WHERE l.kind = 'accrual') AS accrual,
         SUM(l.amount_usd) FILTER (WHERE l.kind = 'surcharge') AS surcharge
  FROM fee_ledger l
  WHERE l.kind IN ('accrual', 'surcharge')
    AND l.invoice_id IN (SELECT t.id FROM tagged t WHERE t.status = 'paid' AND t.bucket IS NOT NULL)
  GROUP BY l.invoice_id
)
SELECT t.bucket,
       COUNT(*) FILTER (WHERE t.status = 'paid')::int AS paid_count,
       COUNT(*) FILTER (WHERE t.status = 'expired')::int AS expired_count,
       COALESCE(SUM(t.base_amount) FILTER (WHERE t.status = 'paid'), 0)::float8 AS gross,
       COALESCE(SUM(t.onchain_fee) FILTER (WHERE t.status = 'paid'), 0)::float8 AS onchain_fee,
       COALESCE(SUM(g.accrual), 0)::float8 AS accrual,
       COALESCE(SUM(g.surcharge), 0)::float8 AS surcharge
FROM tagged t
LEFT JOIN ledger g ON g.invoice_id = t.id
WHERE t.bucket IS NOT NULL
GROUP BY t.bucket`,
    values: [[...storeIds], w.previousStart, w.previousEnd, w.currentStart, w.currentEnd],
  };
}

/** Invoices that can still be paid right now. */
export function openInvoicesStatement(storeIds: readonly string[], nowIso: string): SqlStatement {
  return {
    text: `SELECT COUNT(*)::int AS open_count,
       COALESCE(SUM(i.base_amount), 0)::float8 AS open_usd,
       COUNT(*) FILTER (WHERE i.allow_open_amount = 1 AND i.base_amount <= 0)::int AS customer_amount_count
FROM invoices i
WHERE i.merchant_id = ANY($1::text[])
  AND ${PAYMENT_ROW_SCOPE}
  AND (
    (i.status = 'pending' AND i.expires_at > $2)
    OR (i.status = 'confirming' AND (i.expires_at > $2 OR i.tx_verified_at IS NOT NULL))
  )`,
    values: [[...storeIds], nowIso],
  };
}

/** The invoices whose last event (created, detected, paid, expired) is the most recent. */
export function recentActivityStatement(storeIds: readonly string[], limit = 8): SqlStatement {
  return {
    text: `SELECT i.id, i.merchant_id, i.order_id, i.status, i.base_amount, i.currency, i.network,
       i.customer_rail, i.allow_open_amount, i.amount_currency, i.requested_amount,
       i.created_at, i.paid_at, i.expires_at, i.tx_verified_at,
       CASE i.status
         WHEN 'paid' THEN COALESCE(i.paid_at, i.created_at)
         WHEN 'expired' THEN i.expires_at
         WHEN 'confirming' THEN COALESCE(i.tx_verified_at, i.created_at)
         ELSE i.created_at
       END AS event_at
FROM invoices i
WHERE i.merchant_id = ANY($1::text[])
  AND ${PAYMENT_ROW_SCOPE}
ORDER BY event_at DESC, i.id DESC
LIMIT $2`,
    values: [[...storeIds], Math.max(1, Math.min(50, Math.round(limit)))],
  };
}

/** Paid volume per UTC day of the current period (exactly the chart's days). */
export function dailyRevenueStatement(storeIds: readonly string[], w: PeriodWindow): SqlStatement {
  return {
    text: `SELECT substr(i.paid_at, 1, 10) AS day,
       COALESCE(SUM(i.base_amount), 0)::float8 AS gross,
       COUNT(*)::int AS n
FROM invoices i
WHERE i.merchant_id = ANY($1::text[])
  AND i.status = 'paid'
  AND i.paid_at >= $2 AND i.paid_at < $3
  AND ${PAYMENT_ROW_SCOPE}
GROUP BY substr(i.paid_at, 1, 10)
ORDER BY day`,
    values: [[...storeIds], w.currentStart, w.currentEnd],
  };
}

/** Paid volume per coin and network over the current period (every row: at most 22 rails). */
export function revenueByMethodStatement(storeIds: readonly string[], w: PeriodWindow): SqlStatement {
  return {
    text: `SELECT i.currency, i.network,
       COALESCE(SUM(i.base_amount), 0)::float8 AS gross,
       COUNT(*)::int AS n
FROM invoices i
WHERE i.merchant_id = ANY($1::text[])
  AND i.status = 'paid'
  AND i.paid_at >= $2 AND i.paid_at < $3
  AND ${PAYMENT_ROW_SCOPE}
GROUP BY i.currency, i.network
ORDER BY gross DESC, n DESC`,
    values: [[...storeIds], w.currentStart, w.currentEnd],
  };
}

/** Per-invoice fee-ledger sums, joined to `i`. */
const INVOICE_LEDGER_LATERAL = `LEFT JOIN LATERAL (
  SELECT SUM(fl.amount_usd) FILTER (WHERE fl.kind = 'accrual') AS accrual,
         SUM(fl.amount_usd) FILTER (WHERE fl.kind = 'surcharge') AS surcharge
  FROM fee_ledger fl
  WHERE fl.invoice_id = i.id AND fl.kind IN ('accrual', 'surcharge')
) l ON true`;

/** Every paid customer invoice, ever. */
export function lifetimeEarningsStatement(storeIds: readonly string[]): SqlStatement {
  return {
    text: `SELECT COUNT(*)::int AS paid_count,
       COALESCE(SUM(i.base_amount), 0)::float8 AS gross,
       COALESCE(SUM(COALESCE(NULLIF(i.fee_amount, '')::numeric, 0)), 0)::float8 AS onchain_fee,
       COALESCE(SUM(l.accrual), 0)::float8 AS accrual,
       COALESCE(SUM(l.surcharge), 0)::float8 AS surcharge
FROM invoices i
${INVOICE_LEDGER_LATERAL}
WHERE i.merchant_id = ANY($1::text[])
  AND i.status = 'paid'
  AND ${PAYMENT_ROW_SCOPE}`,
    values: [[...storeIds]],
  };
}

/** Count and sums of everything the filters match (all pages). */
export function paymentsTotalsStatement(storeIds: readonly string[], f: PaymentFilters): SqlStatement {
  const where = buildPaymentsWhere(storeIds, f);
  return {
    text: `SELECT COUNT(*)::int AS invoice_count,
       COALESCE(SUM(i.base_amount), 0)::float8 AS amount_usd,
       COUNT(*) FILTER (WHERE i.status = 'paid')::int AS paid_count,
       COALESCE(SUM(i.base_amount) FILTER (WHERE i.status = 'paid'), 0)::float8 AS paid_gross,
       COALESCE(SUM(COALESCE(NULLIF(i.fee_amount, '')::numeric, 0)) FILTER (WHERE i.status = 'paid'), 0)::float8 AS paid_onchain_fee,
       COALESCE(SUM(l.accrual) FILTER (WHERE i.status = 'paid'), 0)::float8 AS paid_accrual,
       COALESCE(SUM(l.surcharge) FILTER (WHERE i.status = 'paid'), 0)::float8 AS paid_surcharge
FROM invoices i
${INVOICE_LEDGER_LATERAL}
WHERE ${where.sql}`,
    values: where.values,
  };
}

/** One page of the explorer. */
export function paymentsPageStatement(storeIds: readonly string[], f: PaymentFilters, page: number): SqlStatement {
  const where = buildPaymentsWhere(storeIds, f);
  const offset = (Math.max(1, Math.round(page)) - 1) * PAYMENTS_PAGE_SIZE;
  const limitIdx = where.values.length + 1;
  return {
    text: `SELECT i.id, i.merchant_id, i.order_id, i.base_amount, i.pay_amount, i.currency, i.network, i.status,
       i.payer_wallet, i.tx_hash, i.created_at, i.paid_at, i.expires_at, i.allow_open_amount,
       i.customer_rail, i.amount_currency, i.requested_amount
FROM invoices i
WHERE ${where.sql}
ORDER BY ${paymentsOrderBy(f.sort)}
LIMIT $${limitIdx} OFFSET $${limitIdx + 1}`,
    values: [...where.values, PAYMENTS_PAGE_SIZE, offset],
  };
}

/** The CSV export: the same filters, the store name and the fee-ledger amounts of each invoice. */
export function exportInvoicesStatement(storeIds: readonly string[], f: PaymentFilters, limit: number): SqlStatement {
  const where = buildPaymentsWhere(storeIds, f);
  return {
    text: `SELECT i.id, i.merchant_id, m.name AS store_name, i.order_id, i.description, i.created_at, i.paid_at,
       i.network, i.currency, i.base_amount, i.fee_percent, i.fee_amount, i.merchant_amount, i.status,
       i.merchant_wallet, i.payer_wallet, i.tx_hash, i.pay_amount, i.amount_currency, i.requested_amount,
       COALESCE(l.accrual, 0)::float8 AS accrual_usd,
       COALESCE(l.surcharge, 0)::float8 AS surcharge_usd
FROM invoices i
JOIN merchants m ON m.id = i.merchant_id
${INVOICE_LEDGER_LATERAL}
WHERE ${where.sql}
ORDER BY ${paymentsOrderBy(f.sort)}
LIMIT $${where.values.length + 1}`,
    values: [...where.values, Math.max(1, Math.round(limit))],
  };
}

/** One invoice, only when it belongs to one of these stores. */
export function invoiceDetailStatement(storeIds: readonly string[], invoiceId: string): SqlStatement {
  return {
    text: `SELECT i.*, m.name AS store_name, m.callback_url AS store_callback_url
FROM invoices i
JOIN merchants m ON m.id = i.merchant_id
WHERE i.id = $1 AND i.merchant_id = ANY($2::text[])
LIMIT 1`,
    values: [invoiceId, [...storeIds]],
  };
}

/**
 * Webhook deliveries of one invoice. The signature column is never read.
 *
 * `event_attempt` is the delivery's place among the deliveries of its own
 * event (invoice.paid, or the status a resend sent), from 1, counted the way
 * the retry policy, the resend answer and /dashboard/webhooks count it
 * (webhook_logs.attempt_number counts every delivery of the invoice instead).
 * The window runs before the LIMIT, so the count covers every delivery, not
 * only the 50 shown. $1 invoice id, $2 store ids, $3 WEBHOOK_EVENT_SQL_PATTERN.
 */
export function invoiceWebhookDeliveriesStatement(storeIds: readonly string[], invoiceId: string): SqlStatement {
  return {
    text: `SELECT w.id, w.created_at, w.http_status, w.attempt_number, w.success, w.target_url,
       LEFT(COALESCE(w.response_body, ''), 400) AS response_excerpt,
       LEFT(COALESCE(w.payload_json, ''), 200) AS payload_head,
       ROW_NUMBER() OVER (
         PARTITION BY substring(w.payload_json from $3::text)
         ORDER BY w.created_at ASC, w.id ASC
       )::int AS event_attempt
FROM webhook_logs w
WHERE w.invoice_id = $1 AND w.merchant_id = ANY($2::text[])
ORDER BY w.created_at DESC, w.id DESC
LIMIT 50`,
    values: [invoiceId, [...storeIds], WEBHOOK_EVENT_SQL_PATTERN],
  };
}

/**
 * The latest webhook deliveries of these stores, for the Developer workspace
 * on the home page. Never the signature column. Each row carries its event
 * (null for a payload of another shape) and its place among the deliveries of
 * that event of the invoice, counted as /dashboard/webhooks counts it.
 * $1 store ids, $2 WEBHOOK_EVENT_SQL_PATTERN, $3 limit.
 */
export function recentWebhookDeliveriesStatement(storeIds: readonly string[], limit: number): SqlStatement {
  return {
    text: `WITH recent AS (
  SELECT w.id, w.invoice_id, w.merchant_id, w.target_url, w.payload_json, w.http_status,
         w.response_body, w.attempt_number, w.success, w.created_at,
         substring(w.payload_json from $2::text) AS event
  FROM webhook_logs w
  WHERE w.merchant_id = ANY($1::text[])
  ORDER BY w.created_at DESC, w.id DESC
  LIMIT $3
)
SELECT r.*, ev.event_attempt
FROM recent r
LEFT JOIN LATERAL (
  SELECT COUNT(*)::int AS event_attempt
  FROM webhook_logs w2
  WHERE w2.invoice_id = r.invoice_id
    AND substring(w2.payload_json from $2::text) IS NOT DISTINCT FROM r.event
    AND (w2.created_at < r.created_at OR (w2.created_at = r.created_at AND w2.id <= r.id))
) ev ON true
ORDER BY r.created_at DESC, r.id DESC`,
    values: [[...storeIds], WEBHOOK_EVENT_SQL_PATTERN, Math.max(1, Math.min(200, Math.round(limit)))],
  };
}

/** Fee-ledger rows written for one invoice. */
export function invoiceFeeLedgerStatement(storeIds: readonly string[], invoiceId: string): SqlStatement {
  return {
    text: `SELECT l.id, l.kind, l.amount_usd::text AS amount_usd, l.network, l.note, l.created_at
FROM fee_ledger l
WHERE l.invoice_id = $1 AND l.merchant_id = ANY($2::text[])
ORDER BY l.created_at ASC, l.id ASC`,
    values: [invoiceId, [...storeIds]],
  };
}

// ---------------------------------------------------------------------------
// CSV export rows (pure)
// ---------------------------------------------------------------------------

/** The first 17 columns are the export's historical ones, unchanged; new columns follow. */
export const EXPORT_CSV_HEADERS = [
  "invoice_id",
  "created_at",
  "paid_at",
  "order_id",
  "memo",
  "network",
  "currency",
  "gross_amount_usd",
  "fee_percent",
  "platform_fee_usd",
  "net_received_in_wallet_usd",
  "status",
  "merchant_wallet",
  "payer_wallet",
  "tx_hash",
  "block_explorer_url",
  "pay_amount",
  "store_name",
  "amount_currency",
  "requested_amount",
  "fee_balance_accrual_usd",
  "whitelabel_surcharge_usd",
  "total_fees_usd",
  "net_usd",
] as const;

export interface ExportInvoiceRow {
  id: string;
  merchant_id: string;
  store_name: string | null;
  order_id: string;
  description: string | null;
  created_at: string;
  paid_at: string | null;
  network: string | null;
  currency: string | null;
  base_amount: number | string;
  fee_percent: number | string;
  fee_amount: string | null;
  merchant_amount: string | null;
  status: string;
  merchant_wallet: string | null;
  payer_wallet: string | null;
  tx_hash: string | null;
  pay_amount: string | null;
  amount_currency: string | null;
  requested_amount: number | string | null;
  accrual_usd: number | string | null;
  surcharge_usd: number | string | null;
}

/**
 * One CSV line's values, in EXPORT_CSV_HEADERS order. The fee and net columns
 * are filled for paid invoices only (nothing was received otherwise), and for
 * those gross_amount_usd - total_fees_usd = net_usd exactly.
 */
export function exportCsvValues(inv: ExportInvoiceRow): string[] {
  const network = inv.network ? (inv.network as NetworkKey) : null;
  const paid = inv.status === "paid";
  const money = invoiceMoney({
    baseAmount: inv.base_amount,
    feeAmount: inv.fee_amount,
    merchantAmount: inv.merchant_amount,
    accrualUsd: inv.accrual_usd,
    surchargeUsd: inv.surcharge_usd,
  });
  const requested =
    inv.requested_amount === null || inv.requested_amount === undefined || inv.requested_amount === ""
      ? ""
      : toNumber(inv.requested_amount).toFixed(2);
  return [
    inv.id,
    inv.created_at,
    inv.paid_at || "",
    inv.order_id,
    inv.description || "",
    network ? ALL_SUPPORTED_NETWORKS[network]?.name || network : "Not chosen yet",
    inv.currency ?? "",
    toNumber(inv.base_amount).toFixed(2),
    toNumber(inv.fee_percent).toFixed(2),
    inv.fee_amount ?? "",
    inv.merchant_amount ?? "",
    inv.status,
    inv.merchant_wallet ?? "",
    inv.payer_wallet || "",
    inv.tx_hash || "",
    inv.tx_hash && network && ALL_SUPPORTED_NETWORKS[network] ? getExplorerTxUrl(network, inv.tx_hash) : "",
    network ? inv.pay_amount ?? "" : "",
    inv.store_name || "",
    (inv.amount_currency || "USD").toUpperCase(),
    requested,
    paid ? formatUsdPlain(money.accrualUsd) : "",
    paid ? formatUsdPlain(money.surchargeUsd) : "",
    paid ? formatUsdPlain(money.feesUsd) : "",
    paid ? formatUsdPlain(money.netUsd) : "",
  ];
}

// ---------------------------------------------------------------------------
// Download file names (pure)
// ---------------------------------------------------------------------------

/**
 * One part of a file name: letters and digits (of any script when `unicode`,
 * ASCII otherwise), "_", "." and "-"; every run of other characters becomes
 * one "_". A part with no letter or digit left says nothing and is dropped.
 */
function fileNamePart(value: string, unicode: boolean): string {
  const part = (value || "")
    .normalize("NFC")
    .replace(unicode ? /[^\p{L}\p{N}_.-]+/gu : /[^A-Za-z0-9_.-]+/g, "_")
    .slice(0, 60);
  return (unicode ? /[\p{L}\p{N}]/u : /[A-Za-z0-9]/).test(part) ? part : "";
}

/**
 * The CSV export's file name, payvify-ledger-<username>-<YYYY-MM-DD>.csv:
 * `unicode` keeps the username's letters in any script (registration accepts
 * them), `ascii` is the fallback for clients that cannot read the UTF-8 name.
 */
export function ledgerExportFileNames(username: string, isoDay: string): { unicode: string; ascii: string } {
  const build = (unicode: boolean) =>
    `${["payvify-ledger", fileNamePart(username, unicode), fileNamePart(isoDay, false)].filter(Boolean).join("-")}.csv`;
  return { unicode: build(true), ascii: build(false) };
}

/**
 * A Content-Disposition header value for a file download. Header values must
 * be Latin-1 (a Fetch ByteString: anything else makes `new Response()` throw),
 * so `filename` carries an ASCII-only name and `filename*` the real UTF-8 name,
 * percent-encoded (RFC 6266, RFC 8187). Browsers use `filename*` when present.
 */
export function attachmentContentDisposition(names: { unicode: string; ascii: string }): string {
  const ascii = names.ascii.replace(/[^A-Za-z0-9_.-]/g, "_") || "download";
  const encoded = encodeURIComponent(names.unicode || ascii).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

// ---------------------------------------------------------------------------
// Runners (database)
// ---------------------------------------------------------------------------

interface TotalsRow {
  bucket: "current" | "previous";
  paid_count: number;
  expired_count: number;
  gross: number;
  onchain_fee: number;
  accrual: number;
  surcharge: number;
}

function toPeriodTotals(row: TotalsRow | undefined): PeriodTotals {
  if (!row) return { ...EMPTY_PERIOD_TOTALS };
  return {
    paidCount: toNumber(row.paid_count),
    expiredCount: toNumber(row.expired_count),
    grossUsd: toNumber(row.gross),
    onchainFeeUsd: toNumber(row.onchain_fee),
    accrualUsd: toNumber(row.accrual),
    surchargeUsd: toNumber(row.surcharge),
  };
}

export interface RevenueDayRow {
  day: string;
  grossUsd: number;
  count: number;
}

export interface RevenueMethodRow {
  currency: string;
  network: string;
  grossUsd: number;
  count: number;
}

export interface RecentActivityRow {
  id: string;
  merchant_id: string;
  order_id: string;
  status: InvoiceStatus;
  base_amount: number;
  currency: string | null;
  network: string | null;
  customer_rail: number | null;
  allow_open_amount: number;
  amount_currency: string | null;
  requested_amount: number | null;
  created_at: string;
  paid_at: string | null;
  expires_at: string;
  tx_verified_at: string | null;
  event_at: string;
}

export interface OverviewData {
  window: PeriodWindow;
  current: PeriodTotals;
  previous: PeriodTotals;
  open: OpenInvoicesSnapshot;
  days: RevenueDayRow[];
  methods: RevenueMethodRow[];
  recent: RecentActivityRow[];
}

/** Everything the home Overview shows, for these stores and this period. */
export async function loadOverview(storeIds: readonly string[], w: PeriodWindow): Promise<OverviewData> {
  if (storeIds.length === 0) {
    return {
      window: w,
      current: { ...EMPTY_PERIOD_TOTALS },
      previous: { ...EMPTY_PERIOD_TOTALS },
      open: { count: 0, amountUsd: 0, customerEntersAmount: 0 },
      days: [],
      methods: [],
      recent: [],
    };
  }
  const totals = overviewTotalsStatement(storeIds, w);
  const open = openInvoicesStatement(storeIds, w.currentEnd);
  const daily = dailyRevenueStatement(storeIds, w);
  const byMethod = revenueByMethodStatement(storeIds, w);
  const recent = recentActivityStatement(storeIds, 8);
  const [totalRows, openRow, dayRows, methodRows, recentRows] = await Promise.all([
    query<TotalsRow & Record<string, unknown>>(totals.text, totals.values),
    queryOne<{ open_count: number; open_usd: number; customer_amount_count: number }>(open.text, open.values),
    query<{ day: string; gross: number; n: number }>(daily.text, daily.values),
    query<{ currency: string | null; network: string | null; gross: number; n: number }>(byMethod.text, byMethod.values),
    query<RecentActivityRow & Record<string, unknown>>(recent.text, recent.values),
  ]);
  return {
    window: w,
    current: toPeriodTotals(totalRows.find((r) => r.bucket === "current")),
    previous: toPeriodTotals(totalRows.find((r) => r.bucket === "previous")),
    open: {
      count: toNumber(openRow?.open_count),
      amountUsd: toNumber(openRow?.open_usd),
      customerEntersAmount: toNumber(openRow?.customer_amount_count),
    },
    days: dayRows.map((r) => ({ day: r.day, grossUsd: toNumber(r.gross), count: toNumber(r.n) })),
    methods: methodRows.map((r) => ({
      currency: r.currency || "",
      network: r.network || "",
      grossUsd: toNumber(r.gross),
      count: toNumber(r.n),
    })),
    recent: recentRows.map((r) => ({
      ...r,
      base_amount: toNumber(r.base_amount),
      allow_open_amount: toNumber(r.allow_open_amount),
      requested_amount: r.requested_amount === null ? null : toNumber(r.requested_amount),
    })),
  };
}

export interface LifetimeEarnings {
  paidCount: number;
  grossUsd: number;
  feesUsd: number;
  netUsd: number;
}

/** Totals over the whole history (paid customer payments), Gross - Fees = Net. */
export async function loadLifetimeEarnings(storeIds: readonly string[]): Promise<LifetimeEarnings> {
  if (storeIds.length === 0) return { paidCount: 0, grossUsd: 0, feesUsd: 0, netUsd: 0 };
  const stmt = lifetimeEarningsStatement(storeIds);
  const row = await queryOne<{ paid_count: number; gross: number; onchain_fee: number; accrual: number; surcharge: number }>(
    stmt.text,
    stmt.values
  );
  const totals = deriveTotals({
    paidCount: toNumber(row?.paid_count),
    expiredCount: 0,
    grossUsd: toNumber(row?.gross),
    onchainFeeUsd: toNumber(row?.onchain_fee),
    accrualUsd: toNumber(row?.accrual),
    surchargeUsd: toNumber(row?.surcharge),
  });
  return { paidCount: totals.paidCount, grossUsd: totals.grossUsd, feesUsd: totals.feesUsd, netUsd: totals.netUsd };
}

export interface PaymentsTotals {
  count: number;
  amountUsd: number;
  paidCount: number;
  paidGrossUsd: number;
  paidFeesUsd: number;
  paidNetUsd: number;
}

export async function loadPaymentsTotals(storeIds: readonly string[], f: PaymentFilters): Promise<PaymentsTotals> {
  if (storeIds.length === 0) {
    return { count: 0, amountUsd: 0, paidCount: 0, paidGrossUsd: 0, paidFeesUsd: 0, paidNetUsd: 0 };
  }
  const stmt = paymentsTotalsStatement(storeIds, f);
  const row = await queryOne<{
    invoice_count: number;
    amount_usd: number;
    paid_count: number;
    paid_gross: number;
    paid_onchain_fee: number;
    paid_accrual: number;
    paid_surcharge: number;
  }>(stmt.text, stmt.values);
  const paid = deriveTotals({
    paidCount: toNumber(row?.paid_count),
    expiredCount: 0,
    grossUsd: toNumber(row?.paid_gross),
    onchainFeeUsd: toNumber(row?.paid_onchain_fee),
    accrualUsd: toNumber(row?.paid_accrual),
    surchargeUsd: toNumber(row?.paid_surcharge),
  });
  return {
    count: toNumber(row?.invoice_count),
    amountUsd: roundUsd6(toNumber(row?.amount_usd)),
    paidCount: paid.paidCount,
    paidGrossUsd: paid.grossUsd,
    paidFeesUsd: paid.feesUsd,
    paidNetUsd: paid.netUsd,
  };
}

export interface PaymentListRow {
  id: string;
  merchant_id: string;
  order_id: string;
  base_amount: number;
  pay_amount: string;
  currency: string | null;
  network: string | null;
  status: InvoiceStatus;
  payer_wallet: string | null;
  tx_hash: string | null;
  created_at: string;
  paid_at: string | null;
  expires_at: string;
  allow_open_amount: number;
  customer_rail: number | null;
  amount_currency: string | null;
  requested_amount: number | null;
}

export async function loadPaymentsPage(
  storeIds: readonly string[],
  f: PaymentFilters,
  page: number
): Promise<PaymentListRow[]> {
  if (storeIds.length === 0) return [];
  const stmt = paymentsPageStatement(storeIds, f, page);
  const rows = await query<PaymentListRow & Record<string, unknown>>(stmt.text, stmt.values);
  return rows.map((r) => ({
    ...r,
    base_amount: toNumber(r.base_amount),
    allow_open_amount: toNumber(r.allow_open_amount),
    requested_amount: r.requested_amount === null ? null : toNumber(r.requested_amount),
  }));
}

export async function loadExportRows(
  storeIds: readonly string[],
  f: PaymentFilters,
  limit: number
): Promise<ExportInvoiceRow[]> {
  if (storeIds.length === 0) return [];
  const stmt = exportInvoicesStatement(storeIds, f, limit);
  return query<ExportInvoiceRow & Record<string, unknown>>(stmt.text, stmt.values);
}

export interface WebhookDeliveryRow {
  id: string;
  created_at: string;
  http_status: number | null;
  /** Every delivery of the invoice so far, all events together (webhook_logs.attempt_number). */
  attempt_number: number;
  /** Place among the deliveries of this row's event, from 1: what "n of 5" shows. */
  event_attempt: number;
  success: number;
  target_url: string;
  response_excerpt: string;
  event: string;
}

/** A recent webhook delivery for the Developer workspace: no signature, with its place in its event. */
export interface RecentWebhookDelivery {
  id: string;
  invoice_id: string;
  merchant_id: string;
  target_url: string;
  payload_json: string;
  http_status: number | null;
  response_body: string | null;
  /** Every delivery of the invoice so far, all events together. */
  attempt_number: number;
  success: number;
  created_at: string;
  /** invoice.<status> from the stored payload; null for a payload of another shape. */
  event: string | null;
  /** Place among the deliveries of the same event of the invoice, from 1. */
  event_attempt: number;
}

/** The latest webhook deliveries of these stores, newest first (at most `limit`, up to 200). */
export async function loadRecentWebhookDeliveries(
  storeIds: readonly string[],
  limit = 50
): Promise<RecentWebhookDelivery[]> {
  if (storeIds.length === 0) return [];
  const stmt = recentWebhookDeliveriesStatement(storeIds, limit);
  const rows = await query<RecentWebhookDelivery & Record<string, unknown>>(stmt.text, stmt.values);
  return rows.map((r) => ({
    id: r.id,
    invoice_id: r.invoice_id,
    merchant_id: r.merchant_id,
    target_url: r.target_url,
    payload_json: r.payload_json,
    http_status: r.http_status === null || r.http_status === undefined ? null : toNumber(r.http_status),
    response_body: r.response_body ?? null,
    attempt_number: toNumber(r.attempt_number),
    success: toNumber(r.success),
    created_at: r.created_at,
    event: r.event ?? null,
    event_attempt: Math.max(1, toNumber(r.event_attempt)),
  }));
}

export interface FeeLedgerRow {
  id: string;
  kind: string;
  amount_usd: number;
  network: string | null;
  note: string | null;
  created_at: string;
}

export interface InvoiceDetailRow {
  id: string;
  merchant_id: string;
  store_name: string;
  store_callback_url: string | null;
  order_id: string;
  base_amount: number;
  pay_amount: string;
  pay_amount_units: string;
  fee_percent: number;
  fee_amount: string;
  merchant_amount: string;
  currency: string | null;
  network: string | null;
  settlement_mode: string;
  merchant_wallet: string;
  kind?: string | null;
  status: InvoiceStatus;
  tx_hash: string | null;
  payer_wallet: string | null;
  confirmations: number;
  callback_url: string | null;
  success_url: string | null;
  metadata_json: string | null;
  allow_open_amount: number;
  description: string | null;
  paid_at: string | null;
  expires_at: string;
  created_at: string;
  tx_verified_at?: string | null;
  customer_rail?: number | null;
  rail_network_filter?: string | null;
  rail_currency_filter?: string | null;
  amount_currency?: string | null;
  requested_amount?: number | null;
}

export interface InvoiceDetail {
  invoice: InvoiceDetailRow;
  deliveries: WebhookDeliveryRow[];
  ledger: FeeLedgerRow[];
}

/** One invoice with its webhook deliveries and fee-ledger rows; null unless it belongs to these stores. */
export async function loadInvoiceDetail(storeIds: readonly string[], invoiceId: string): Promise<InvoiceDetail | null> {
  if (storeIds.length === 0 || !invoiceId) return null;
  const detail = invoiceDetailStatement(storeIds, invoiceId);
  const invoice = await queryOne<InvoiceDetailRow & Record<string, unknown>>(detail.text, detail.values);
  if (!invoice) return null;
  const deliveriesStmt = invoiceWebhookDeliveriesStatement(storeIds, invoice.id);
  const ledgerStmt = invoiceFeeLedgerStatement(storeIds, invoice.id);
  const [deliveryRows, ledgerRows] = await Promise.all([
    query<{
      id: string;
      created_at: string;
      http_status: number | null;
      attempt_number: number;
      event_attempt: number;
      success: number;
      target_url: string;
      response_excerpt: string;
      payload_head: string;
    }>(deliveriesStmt.text, deliveriesStmt.values),
    query<{ id: string; kind: string; amount_usd: string; network: string | null; note: string | null; created_at: string }>(
      ledgerStmt.text,
      ledgerStmt.values
    ),
  ]);
  return {
    invoice: {
      ...invoice,
      base_amount: toNumber(invoice.base_amount),
      fee_percent: toNumber(invoice.fee_percent),
      confirmations: toNumber(invoice.confirmations),
      allow_open_amount: toNumber(invoice.allow_open_amount),
      requested_amount:
        invoice.requested_amount === null || invoice.requested_amount === undefined
          ? null
          : toNumber(invoice.requested_amount),
    },
    deliveries: deliveryRows.map((d) => ({
      id: d.id,
      created_at: d.created_at,
      http_status: d.http_status === null ? null : toNumber(d.http_status),
      attempt_number: toNumber(d.attempt_number),
      event_attempt: Math.max(1, toNumber(d.event_attempt)),
      success: toNumber(d.success),
      target_url: d.target_url,
      response_excerpt: d.response_excerpt || "",
      event: webhookEventFromPayload(d.payload_head),
    })),
    ledger: ledgerRows.map((r) => ({ ...r, amount_usd: toNumber(r.amount_usd) })),
  };
}
