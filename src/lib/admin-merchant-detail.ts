import { z } from "zod";
import {
  ALL_SUPPORTED_NETWORKS,
  getExplorerAddressUrl,
  getExplorerTxUrl,
  isValidBitcoinAddress,
  isValidDogecoinAddress,
  isValidEvmAddress,
  isValidLitecoinAddress,
  isValidSolanaAddress,
  isValidTronAddress,
  normalizeAddressForAml,
  type NetworkKey,
} from "./chain-constants";
import { FEE_BALANCE_LIMIT_USD } from "./fee-ledger";

/**
 * Super admin merchant directory (/admin/merchants) and merchant detail page
 * (/admin/merchants/[userId]): the pure parts.
 *
 * Nothing here touches the database, so all of it is unit-tested
 * (tests/admin-merchant-detail.test.ts): reading the filters from the URL, the
 * SQL those filters produce (values always travel as parameters, never in the
 * text), the read-only statements the detail page runs, and the figures it
 * shows (conversion, running fee balance, sign-in IP summary, which audit rows
 * concern an account). The loaders that run the statements are in
 * src/app/admin/merchants/_lib/.
 *
 * Secrets never appear in these statements: no password or personal key
 * hashes, no API key hash or ciphertext, no webhook secret, no webhook
 * signature, no visitor hash, no contact IP hash. The only encrypted column
 * read is users.email_encrypted, which the loader decrypts on the server to
 * match contact messages and never hands to a page.
 */

// ---------------------------------------------------------------------------
// Search params
// ---------------------------------------------------------------------------

export type SearchParamsRecord = Record<string, string | string[] | undefined>;

/** The first value of a search param, or "" when it is missing. */
export function firstParam(params: SearchParamsRecord | null | undefined, key: string): string {
  const raw = params?.[key];
  const value = Array.isArray(raw) ? raw[0] : raw;
  return typeof value === "string" ? value : "";
}

/** One line of plain text: control characters and runs of spaces collapsed. */
export function cleanSearchText(value: string, maxLength = 120): string {
  return value
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function pick<T extends string>(value: string, allowed: readonly T[], fallback: T): T {
  return (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

/** Escapes the LIKE wildcards (%, _) and the escape character itself (\). */
export function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

// ---------------------------------------------------------------------------
// Payout address fields (the 10 columns on merchants)
// ---------------------------------------------------------------------------

export const PAYOUT_ADDRESS_FIELDS = [
  { field: "wallet_base", network: "base", label: "Base" },
  { field: "wallet_polygon", network: "polygon", label: "Polygon" },
  { field: "wallet_arbitrum", network: "arbitrum", label: "Arbitrum One" },
  { field: "wallet_bsc", network: "bsc", label: "BNB Smart Chain" },
  { field: "solana_payout_address", network: "solana", label: "Solana" },
  { field: "bitcoin_payout_address", network: "bitcoin", label: "Bitcoin" },
  { field: "litecoin_payout_address", network: "litecoin", label: "Litecoin" },
  { field: "dogecoin_payout_address", network: "dogecoin", label: "Dogecoin" },
  { field: "tron_payout_address", network: "tron", label: "TRON" },
  {
    field: "wallet_base_sepolia",
    network: "base_sepolia",
    label: "Base Sepolia (test network, refused on payvify.io)",
  },
] as const satisfies ReadonlyArray<{ field: string; network: NetworkKey; label: string }>;

export type PayoutAddressField = (typeof PAYOUT_ADDRESS_FIELDS)[number]["field"];

export type PayoutAddressState = "missing" | "valid" | "invalid";

export interface PayoutAddressCheck {
  address: string;
  state: PayoutAddressState;
  /** Explorer page of the address, only for a valid address. */
  explorerUrl: string | null;
  /** The form aml_screened_addresses stores the address in ("" when missing). */
  amlKey: string;
}

export function isValidPayoutAddress(network: NetworkKey, address: string): boolean {
  switch (network) {
    case "solana":
      return isValidSolanaAddress(address);
    case "bitcoin":
      return isValidBitcoinAddress(address);
    case "litecoin":
      return isValidLitecoinAddress(address);
    case "dogecoin":
      return isValidDogecoinAddress(address);
    case "tron":
      return isValidTronAddress(address);
    default:
      return isValidEvmAddress(address);
  }
}

export function checkPayoutAddress(network: NetworkKey, raw: string | null | undefined): PayoutAddressCheck {
  const address = (raw || "").trim();
  if (!address) return { address: "", state: "missing", explorerUrl: null, amlKey: "" };
  const valid = isValidPayoutAddress(network, address);
  return {
    address,
    state: valid ? "valid" : "invalid",
    explorerUrl: valid ? getExplorerAddressUrl(network, address) : null,
    amlKey: normalizeAddressForAml(address, network),
  };
}

/** Explorer page of a transaction, or null when the network or hash is unknown. */
export function explorerTxUrl(network: string | null | undefined, txHash: string | null | undefined): string | null {
  const hash = (txHash || "").trim();
  if (!hash || !network || !(network in ALL_SUPPORTED_NETWORKS)) return null;
  return getExplorerTxUrl(network as NetworkKey, hash);
}

export function networkLabel(network: string | null | undefined): string {
  if (!network) return "Customer chooses";
  const net = ALL_SUPPORTED_NETWORKS[network as NetworkKey];
  if (!net) return network;
  return network === "base_sepolia" ? "Base Sepolia (test)" : net.shortName || net.name;
}

// ---------------------------------------------------------------------------
// Sign-in events (security_logs)
// ---------------------------------------------------------------------------

/** Events written when a sign-in completes (see api/auth/login and verify-2fa). */
export const LOGIN_SUCCESS_EVENTS = [
  "LOGIN_SUCCESS",
  "LOGIN_2FA_VERIFIED",
  "LOGIN_ADMIN_2FA_ENROLLMENT_REQUIRED",
] as const;

/** Refused sign-ins recorded under the account. Any LOGIN_FAILED_* counts too. */
export const LOGIN_FAILURE_EVENTS = [
  "LOGIN_FAILED_BAD_CREDENTIALS",
  "LOGIN_FAILED_UNKNOWN_USER",
  "LOGIN_2FA_FAILED",
  "LOGIN_2FA_LOCKED",
  "LOGIN_BLOCKED_BANNED",
] as const;

export function classifyLoginEvent(eventType: string | null | undefined): "success" | "failure" | null {
  const type = (eventType || "").trim();
  if ((LOGIN_SUCCESS_EVENTS as readonly string[]).includes(type)) return "success";
  if (type.startsWith("LOGIN_FAILED_") || (LOGIN_FAILURE_EVENTS as readonly string[]).includes(type)) {
    return "failure";
  }
  return null;
}

export interface LoginEventRow {
  ip_address: string | null;
  event_type: string;
  created_at: string;
  user_agent?: string | null;
}

export interface LoginIpSummary {
  ip: string;
  signIns: number;
  failures: number;
  total: number;
  firstSeen: string;
  lastSeen: string;
  lastUserAgent: string | null;
}

/**
 * Distinct addresses the account signed in from (or failed to), with first and
 * last time seen. Rows that are not sign-in events are ignored. Newest first.
 */
export function summarizeLoginIps(rows: readonly LoginEventRow[]): LoginIpSummary[] {
  const byIp = new Map<string, LoginIpSummary>();
  for (const row of rows) {
    const kind = classifyLoginEvent(row.event_type);
    if (!kind) continue;
    const at = String(row.created_at || "");
    if (!at) continue;
    const ip = (row.ip_address || "").trim() || "unknown";
    const entry =
      byIp.get(ip) ??
      ({ ip, signIns: 0, failures: 0, total: 0, firstSeen: at, lastSeen: at, lastUserAgent: null } as LoginIpSummary);
    if (kind === "success") entry.signIns += 1;
    else entry.failures += 1;
    entry.total += 1;
    if (at < entry.firstSeen) entry.firstSeen = at;
    if (at >= entry.lastSeen) {
      entry.lastSeen = at;
      entry.lastUserAgent = (row.user_agent || "").trim() || entry.lastUserAgent;
    }
    byIp.set(ip, entry);
  }
  return [...byIp.values()].sort((a, b) =>
    a.lastSeen === b.lastSeen ? b.total - a.total : a.lastSeen < b.lastSeen ? 1 : -1
  );
}

/** The most recent completed sign-in, or null. */
export function latestSignIn(rows: readonly LoginEventRow[]): LoginEventRow | null {
  let latest: LoginEventRow | null = null;
  for (const row of rows) {
    if (classifyLoginEvent(row.event_type) !== "success") continue;
    if (!latest || String(row.created_at) > String(latest.created_at)) latest = row;
  }
  return latest;
}

/** Refused sign-ins at or after `sinceIso`. */
export function countFailedLoginsSince(rows: readonly LoginEventRow[], sinceIso: string): number {
  return rows.filter(
    (row) => classifyLoginEvent(row.event_type) === "failure" && String(row.created_at) >= sinceIso
  ).length;
}

// ---------------------------------------------------------------------------
// Directory (/admin/merchants)
// ---------------------------------------------------------------------------

export const MERCHANT_DIRECTORY_PAGE_SIZE = 50;

export const DIRECTORY_STATUS_FILTERS = ["", "active", "banned"] as const;
export const DIRECTORY_ROLE_FILTERS = ["", "merchant", "super_admin"] as const;
export const DIRECTORY_TWO_FA_FILTERS = ["", "on", "off"] as const;
export const DIRECTORY_WHITELABEL_FILTERS = ["", "yes", "no"] as const;
export const DIRECTORY_FEE_FILTERS = ["", "owing", "at_limit"] as const;
export const DIRECTORY_SORTS = ["newest", "volume", "invoices", "last_login"] as const;

export interface MerchantDirectoryQuery {
  /** Partial match on username, user id, store name, store id or any payout address. */
  q: string;
  status: (typeof DIRECTORY_STATUS_FILTERS)[number];
  role: (typeof DIRECTORY_ROLE_FILTERS)[number];
  twofa: (typeof DIRECTORY_TWO_FA_FILTERS)[number];
  whitelabel: (typeof DIRECTORY_WHITELABEL_FILTERS)[number];
  fee: (typeof DIRECTORY_FEE_FILTERS)[number];
  sort: (typeof DIRECTORY_SORTS)[number];
  page: number;
}

export const DEFAULT_DIRECTORY_QUERY: MerchantDirectoryQuery = {
  q: "",
  status: "",
  role: "",
  twofa: "",
  whitelabel: "",
  fee: "",
  sort: "newest",
  page: 1,
};

export function parseMerchantDirectoryQuery(params?: SearchParamsRecord | null): MerchantDirectoryQuery {
  const pageRaw = firstParam(params, "page").trim();
  const page = /^\d{1,6}$/.test(pageRaw) ? Math.max(1, Number(pageRaw)) : 1;
  return {
    q: cleanSearchText(firstParam(params, "q")),
    status: pick(firstParam(params, "status"), DIRECTORY_STATUS_FILTERS, ""),
    role: pick(firstParam(params, "role"), DIRECTORY_ROLE_FILTERS, ""),
    twofa: pick(firstParam(params, "twofa"), DIRECTORY_TWO_FA_FILTERS, ""),
    whitelabel: pick(firstParam(params, "whitelabel"), DIRECTORY_WHITELABEL_FILTERS, ""),
    fee: pick(firstParam(params, "fee"), DIRECTORY_FEE_FILTERS, ""),
    sort: pick(firstParam(params, "sort"), DIRECTORY_SORTS, "newest"),
    page,
  };
}

/** True when any filter (not the sort or page) narrows the list. */
export function isDirectoryFiltered(query: MerchantDirectoryQuery): boolean {
  return Boolean(query.q || query.status || query.role || query.twofa || query.whitelabel || query.fee);
}

/** Link to the directory with these filters; defaults are left out of the URL. */
export function directoryHref(
  query: MerchantDirectoryQuery,
  overrides: Partial<MerchantDirectoryQuery> = {}
): string {
  const next = { ...query, ...overrides };
  const sp = new URLSearchParams();
  if (next.q) sp.set("q", next.q);
  if (next.status) sp.set("status", next.status);
  if (next.role) sp.set("role", next.role);
  if (next.twofa) sp.set("twofa", next.twofa);
  if (next.whitelabel) sp.set("whitelabel", next.whitelabel);
  if (next.fee) sp.set("fee", next.fee);
  if (next.sort !== "newest") sp.set("sort", next.sort);
  if (next.page > 1) sp.set("page", String(next.page));
  const qs = sp.toString();
  return qs ? `/admin/merchants?${qs}` : "/admin/merchants";
}

export function pageCount(total: number, pageSize = MERCHANT_DIRECTORY_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / pageSize));
}

export interface BuiltQuery {
  sql: string;
  params: unknown[];
}

/** Invoices that count as settled customer volume: paid, not a fee payment, not the test network. */
export const SETTLED_INVOICE_SQL = `i.status = 'paid'
    AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
    AND COALESCE(i.network, '') <> 'base_sepolia'`;

const DIRECTORY_CTES = `WITH store_stats AS (
  SELECT user_id,
         COUNT(*)::int AS store_count,
         COUNT(*) FILTER (WHERE COALESCE(is_whitelabel, 0) = 1)::int AS whitelabel_stores
  FROM merchants
  GROUP BY user_id
),
paid_stats AS (
  SELECT m.user_id,
         COALESCE(SUM(i.base_amount), 0)::float8 AS settled_usd,
         COUNT(*)::int AS paid_count
  FROM invoices i
  JOIN merchants m ON m.id = i.merchant_id
  WHERE ${SETTLED_INVOICE_SQL}
  GROUP BY m.user_id
),
fee_stats AS (
  SELECT user_id, COALESCE(SUM(amount_usd), 0) AS fee_balance
  FROM fee_ledger
  GROUP BY user_id
),
login_stats AS (
  SELECT user_id, MAX(created_at) AS last_login_at
  FROM security_logs
  WHERE user_id IS NOT NULL AND event_type = ANY($1::text[])
  GROUP BY user_id
)`;

const DIRECTORY_JOINS = `FROM users u
LEFT JOIN store_stats s ON s.user_id = u.id
LEFT JOIN paid_stats p ON p.user_id = u.id
LEFT JOIN fee_stats f ON f.user_id = u.id
LEFT JOIN login_stats l ON l.user_id = u.id`;

const DIRECTORY_ORDER: Record<MerchantDirectoryQuery["sort"], string> = {
  newest: "u.created_at DESC, u.id DESC",
  volume: "COALESCE(p.settled_usd, 0) DESC, u.created_at DESC, u.id DESC",
  invoices: "COALESCE(p.paid_count, 0) DESC, COALESCE(p.settled_usd, 0) DESC, u.created_at DESC, u.id DESC",
  last_login: "l.last_login_at DESC NULLS LAST, u.created_at DESC, u.id DESC",
};

/** Store columns a search matches: name, id and the 10 payout addresses. */
export const DIRECTORY_STORE_SEARCH_COLUMNS: readonly string[] = [
  "name",
  "id",
  ...PAYOUT_ADDRESS_FIELDS.map((f) => f.field),
];

/**
 * The page of accounts and the total count for the directory. The account
 * columns are listed one by one: no secret column is ever selected.
 */
export function buildMerchantDirectoryQueries(
  query: MerchantDirectoryQuery,
  options: { pageSize?: number; feeLimitUsd?: number } = {}
): { list: BuiltQuery; count: BuiltQuery; offset: number; pageSize: number } {
  const pageSize = options.pageSize ?? MERCHANT_DIRECTORY_PAGE_SIZE;
  const params: unknown[] = [[...LOGIN_SUCCESS_EVENTS]];
  const add = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };

  const where: string[] = [];
  if (query.q) {
    const p = add(`%${escapeLikePattern(query.q)}%`);
    const storeMatch = DIRECTORY_STORE_SEARCH_COLUMNS.map((c) => `ms.${c} ILIKE ${p}`).join(" OR ");
    where.push(
      `(u.username ILIKE ${p} OR u.id ILIKE ${p} OR u.default_payout_wallet ILIKE ${p}` +
        ` OR EXISTS (SELECT 1 FROM merchants ms WHERE ms.user_id = u.id AND (${storeMatch})))`
    );
  }
  if (query.status) where.push(`u.status = ${add(query.status)}`);
  if (query.role) where.push(`u.role = ${add(query.role)}`);
  if (query.twofa === "on") where.push("COALESCE(u.two_fa_enabled, 0) = 1");
  if (query.twofa === "off") where.push("COALESCE(u.two_fa_enabled, 0) <> 1");
  if (query.whitelabel === "yes") where.push("COALESCE(s.whitelabel_stores, 0) > 0");
  if (query.whitelabel === "no") where.push("COALESCE(s.whitelabel_stores, 0) = 0");
  // The balance is compared in cents, as describeFeeBalance does.
  if (query.fee === "owing") where.push("ROUND(COALESCE(f.fee_balance, 0), 2) > 0");
  if (query.fee === "at_limit") {
    where.push(`ROUND(COALESCE(f.fee_balance, 0), 2) >= ${add(options.feeLimitUsd ?? FEE_BALANCE_LIMIT_USD)}`);
  }

  const whereSql = where.length ? `WHERE ${where.join("\n  AND ")}` : "";
  const countParams = [...params];
  const offset = (Math.max(1, query.page) - 1) * pageSize;
  const limitParam = add(pageSize);
  const offsetParam = add(offset);

  const list = `${DIRECTORY_CTES}
SELECT u.id, u.username, u.role, u.status, u.is_verified, u.two_fa_enabled, u.created_at,
       COALESCE(s.store_count, 0)::int AS store_count,
       COALESCE(s.whitelabel_stores, 0)::int AS whitelabel_stores,
       COALESCE(p.settled_usd, 0)::float8 AS settled_usd,
       COALESCE(p.paid_count, 0)::int AS paid_count,
       COALESCE(f.fee_balance, 0)::float8 AS fee_balance_usd,
       l.last_login_at
${DIRECTORY_JOINS}
${whereSql}
ORDER BY ${DIRECTORY_ORDER[query.sort]}
LIMIT ${limitParam} OFFSET ${offsetParam}`;

  const count = `${DIRECTORY_CTES}
SELECT COUNT(*)::int AS total
${DIRECTORY_JOINS}
${whereSql}`;

  return { list: { sql: list, params }, count: { sql: count, params: countParams }, offset, pageSize };
}

/** Platform totals for the strip above the directory ($1 = fee balance limit). */
export const DIRECTORY_KPI_SQL = `SELECT
  (SELECT COUNT(*) FROM users)::int AS accounts,
  (SELECT COUNT(*) FROM users WHERE status = 'active')::int AS active,
  (SELECT COUNT(*) FROM users WHERE status = 'banned')::int AS banned,
  (SELECT COUNT(*) FROM merchants)::int AS stores,
  (SELECT COALESCE(SUM(i.base_amount), 0) FROM invoices i WHERE ${SETTLED_INVOICE_SQL})::float8 AS volume_usd,
  (SELECT COUNT(*) FROM (
     SELECT user_id FROM fee_ledger GROUP BY user_id HAVING ROUND(SUM(amount_usd), 2) >= $1
   ) d)::int AS at_fee_limit`;

export interface MerchantDirectoryRow {
  id: string;
  username: string;
  role: string;
  status: string;
  is_verified: number;
  two_fa_enabled: number;
  created_at: string;
  store_count: number;
  whitelabel_stores: number;
  settled_usd: number;
  paid_count: number;
  fee_balance_usd: number;
  last_login_at: string | null;
}

export interface MerchantDirectoryKpis {
  accounts: number;
  active: number;
  banned: number;
  stores: number;
  volumeUsd: number;
  atFeeLimit: number;
}

// ---------------------------------------------------------------------------
// Invoices
// ---------------------------------------------------------------------------

export const INVOICE_STATUS_FILTERS = ["", "pending", "confirming", "paid", "expired"] as const;
export type InvoiceStatusFilter = (typeof INVOICE_STATUS_FILTERS)[number];

export interface InvoiceFilters {
  status: InvoiceStatusFilter;
  /** "" for every store of the account. */
  storeId: string;
  /** "" for every network, "none" for customer-choice invoices whose coin is not chosen yet. */
  network: string;
}

export function parseInvoiceFilters(
  params: SearchParamsRecord | null | undefined,
  storeIds: readonly string[]
): InvoiceFilters {
  const store = firstParam(params, "inv_store").trim();
  const network = firstParam(params, "inv_network").trim();
  return {
    status: pick(firstParam(params, "inv_status").trim(), INVOICE_STATUS_FILTERS, ""),
    storeId: storeIds.includes(store) ? store : "",
    network: network === "none" || network in ALL_SUPPORTED_NETWORKS ? network : "",
  };
}

/**
 * SQL conditions for an invoice's real state at `nowParam`, without waiting for
 * expireOverdueInvoices to run: a pending invoice past its window is expired,
 * and so is a confirming one whose transaction was never verified.
 */
export function invoiceStateSql(alias: string, nowParam: string): {
  open: string;
  pending: string;
  confirming: string;
  expired: string;
} {
  const a = alias;
  return {
    pending: `(${a}.status = 'pending' AND ${a}.expires_at > ${nowParam})`,
    confirming: `(${a}.status = 'confirming' AND (${a}.tx_verified_at IS NOT NULL OR ${a}.expires_at > ${nowParam}))`,
    open: `((${a}.status = 'pending' AND ${a}.expires_at > ${nowParam}) OR (${a}.status = 'confirming' AND (${a}.tx_verified_at IS NOT NULL OR ${a}.expires_at > ${nowParam})))`,
    expired: `(${a}.status = 'expired' OR (${a}.status = 'pending' AND ${a}.expires_at <= ${nowParam}) OR (${a}.status = 'confirming' AND ${a}.tx_verified_at IS NULL AND ${a}.expires_at <= ${nowParam}))`,
  };
}

export interface EffectiveInvoiceStatus {
  status: string;
  /** The stored status is behind: the invoice's window has passed. */
  overdue: boolean;
}

export function effectiveInvoiceStatus(
  invoice: { status: string; expires_at: string | null; tx_verified_at?: string | null },
  nowIso: string
): EffectiveInvoiceStatus {
  const passed = Boolean(invoice.expires_at) && String(invoice.expires_at) <= nowIso;
  if (invoice.status === "pending" && passed) return { status: "expired", overdue: true };
  if (invoice.status === "confirming" && !invoice.tx_verified_at && passed) {
    return { status: "expired", overdue: true };
  }
  return { status: invoice.status, overdue: false };
}

export const INVOICE_LIST_COLUMNS = `i.id, i.merchant_id, i.order_id, i.base_amount, i.pay_amount, i.currency, i.network,
       i.status, COALESCE(i.kind, 'payment') AS kind, i.tx_hash, i.tx_verified_at, i.payer_wallet,
       i.settlement_mode, i.allow_open_amount, COALESCE(i.customer_rail, 0) AS customer_rail,
       i.amount_currency, i.requested_amount, i.fee_amount, i.paid_at, i.expires_at, i.created_at`;

/** The latest invoices of these stores with the filters applied, and how many match. */
export function buildInvoiceListQueries(
  storeIds: readonly string[],
  filters: InvoiceFilters,
  nowIso: string,
  limit = 100
): { list: BuiltQuery; count: BuiltQuery } {
  const params: unknown[] = [
    filters.storeId && storeIds.includes(filters.storeId) ? [filters.storeId] : [...storeIds],
  ];
  const add = (value: unknown): string => {
    params.push(value);
    return `$${params.length}`;
  };
  const where = ["i.merchant_id = ANY($1::text[])"];
  if (filters.status === "paid") {
    where.push("i.status = 'paid'");
  } else if (filters.status) {
    const state = invoiceStateSql("i", add(nowIso));
    where.push(state[filters.status]);
  }
  if (filters.network === "none") where.push("i.network IS NULL");
  else if (filters.network) where.push(`i.network = ${add(filters.network)}`);

  const whereSql = where.join("\n  AND ");
  const countParams = [...params];
  const limitParam = add(Math.max(1, Math.min(1000, Math.floor(limit))));
  return {
    list: {
      sql: `SELECT ${INVOICE_LIST_COLUMNS}
FROM invoices i
WHERE ${whereSql}
ORDER BY i.created_at DESC, i.id DESC
LIMIT ${limitParam}`,
      params,
    },
    count: {
      sql: `SELECT COUNT(*)::int AS total
FROM invoices i
WHERE ${whereSql}`,
      params: countParams,
    },
  };
}

/** Paid / (paid + expired), or null when neither has happened yet. */
export function conversionRate(paid: number, expired: number): number | null {
  const p = Math.max(0, Number(paid) || 0);
  const e = Math.max(0, Number(expired) || 0);
  return p + e > 0 ? p / (p + e) : null;
}

export function averageAmount(totalUsd: number, count: number): number | null {
  const n = Number(count) || 0;
  return n > 0 ? (Number(totalUsd) || 0) / n : null;
}

// ---------------------------------------------------------------------------
// Fee ledger
// ---------------------------------------------------------------------------

export interface RunningBalanceInput {
  id: string;
  amount_usd: number | string;
  created_at: string;
}

const MICROS = 1_000_000;

function toMicros(value: number | string): number {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n * MICROS) : 0;
}

/**
 * Entries in the order they were recorded, each with the balance after it.
 * The amounts are summed in millionths of a dollar (the column is
 * NUMERIC(18,6)), so the running balance carries no floating-point drift.
 * `openingBalanceUsd` is the balance before the first entry given, for when
 * only the latest entries are shown.
 */
export function withRunningBalance<T extends RunningBalanceInput>(
  rows: readonly T[],
  openingBalanceUsd = 0
): Array<T & { balance_after_usd: number }> {
  const ordered = [...rows].sort((a, b) =>
    a.created_at === b.created_at ? (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) : a.created_at < b.created_at ? -1 : 1
  );
  let balance = toMicros(openingBalanceUsd);
  return ordered.map((row) => {
    balance += toMicros(row.amount_usd);
    return { ...row, balance_after_usd: balance / MICROS };
  });
}

/** The balance before `shownRows` when they are the latest entries of a ledger whose total is `totalUsd`. */
export function openingBalanceBefore(totalUsd: number | string, shownRows: readonly RunningBalanceInput[]): number {
  const shown = shownRows.reduce((sum, row) => sum + toMicros(row.amount_usd), 0);
  return (toMicros(totalUsd) - shown) / MICROS;
}

export const FEE_LEDGER_KIND_LABELS: Record<string, string> = {
  accrual: "Fee owed on a direct payment",
  surcharge: "White-label surcharge",
  payment: "Fee balance payment",
  adjustment: "Manual adjustment",
};

// ---------------------------------------------------------------------------
// Admin audit rows that concern an account
// ---------------------------------------------------------------------------

/** Ids shorter than this are never real account or store ids, so they never match. */
const MIN_AUDIT_ID_LENGTH = 4;

/**
 * Whether an admin audit target is one of these ids, in one of the two forms
 * the code writes:
 *
 * - "<label> (<id>)", from merchantAuditTarget and storeAuditTarget (and the
 *   older "<email> (<id>)" targets of the fees route): the id is the last
 *   thing in the target, in parentheses. The label in front is a username or
 *   a store name, which the account owner chooses, so it is never searched:
 *   a store named after another store's id, or a username equal to another
 *   account's id, gives "mrc_other (mrc_own)", which matches only mrc_own.
 * - the bare id (the affiliate routes).
 *
 * DETAIL_SQL.adminHistory and DETAIL_SQL.notes apply the same rule in SQL.
 */
export function auditTargetMentions(target: string | null | undefined, ids: readonly string[]): boolean {
  const text = target || "";
  if (!text) return false;
  for (const raw of ids) {
    const id = (raw || "").trim();
    if (id.length < MIN_AUDIT_ID_LENGTH) continue;
    if (text === id || text.endsWith(`(${id})`)) return true;
  }
  return false;
}

/** The target string an admin audit row uses for an account. Kept under the 180-character column limit. */
export function merchantAuditTarget(username: string, userId: string): string {
  return `${(username || "account").slice(0, 120)} (${userId})`;
}

export function storeAuditTarget(storeName: string, storeId: string): string {
  return `${(storeName || "store").slice(0, 120)} (${storeId})`;
}

/** Reads the text of an internal note from its audit row's details_json. */
export function noteFromDetailsJson(detailsJson: string | null | undefined): string {
  try {
    const parsed = JSON.parse(detailsJson || "{}") as { note?: unknown };
    return typeof parsed.note === "string" ? parsed.note : "";
  } catch {
    return "";
  }
}

// ---------------------------------------------------------------------------
// Small display helpers
// ---------------------------------------------------------------------------

/** "j***@example.com": enough to recognise the address, not enough to use it. */
export function maskEmail(email: string | null | undefined): string | null {
  const clean = (email || "").trim();
  const at = clean.lastIndexOf("@");
  if (at < 1 || at === clean.length - 1) return clean ? "hidden" : null;
  return `${clean[0]}***@${clean.slice(at + 1)}`;
}

/** The event name of a webhook delivery ("invoice.paid"), read from its stored body. */
export function webhookEventName(payloadJson: string | null | undefined): string | null {
  if (!payloadJson) return null;
  try {
    const parsed = JSON.parse(payloadJson) as { event?: unknown };
    return typeof parsed.event === "string" && parsed.event.length <= 64 ? parsed.event : null;
  } catch {
    return null;
  }
}

export function formatUsd(value: number | string | null | undefined, digits = 2): string {
  const n = Number(value);
  const safe = Number.isFinite(n) ? n : 0;
  const text = Math.abs(safe).toLocaleString("en-US", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
  // -0.004 rounds to "0.00": no minus sign for an amount that shows as zero.
  return safe < 0 && Number(text.replace(/,/g, "")) !== 0 ? `-$${text}` : `$${text}`;
}

export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return "n/a";
  return `${(ratio * 100).toFixed(digits)}%`;
}

/** "2026-11-30 14:05 UTC" (or the date alone); "" for an empty or unreadable value. */
export function formatUtc(value: string | Date | null | undefined, options: { dateOnly?: boolean } = {}): string {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime())) return "";
  const iso = date.toISOString();
  return options.dateOnly ? iso.slice(0, 10) : `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC`;
}

/** "0x1234ab...9f3e" for long identifiers; short values are returned as they are. */
export function shortenMiddle(value: string | null | undefined, head = 8, tail = 6): string {
  const clean = (value || "").trim();
  if (clean.length <= head + tail + 3) return clean;
  return `${clean.slice(0, head)}...${clean.slice(-tail)}`;
}

// ---------------------------------------------------------------------------
// Admin actions (POST /api/admin/merchants/[userId])
// ---------------------------------------------------------------------------

export const MERCHANT_ACTIONS = [
  "set_status",
  "set_verified",
  "reset_2fa",
  "rotate_api_key",
  "rotate_webhook_secret",
  "set_direct_settlement",
  "adjust_fee_balance",
  "add_note",
  "reveal_email",
] as const;
export type MerchantAction = (typeof MERCHANT_ACTIONS)[number];

const requiredReason = z
  .string({ error: "Give a reason (at least 3 characters)." })
  .trim()
  .min(3, "Give a reason (at least 3 characters).")
  .max(500, "Keep the reason under 500 characters.");
const optionalReason = z.string().trim().max(500, "Keep the reason under 500 characters.").optional();
const storeIdSchema = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9_-]{4,80}$/, "Unknown store.");

export const MerchantActionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("set_status"), status: z.enum(["active", "banned"]), reason: requiredReason }),
  z.object({ action: z.literal("set_verified"), is_verified: z.boolean(), reason: optionalReason }),
  z.object({ action: z.literal("reset_2fa"), reason: requiredReason }),
  z.object({ action: z.literal("rotate_api_key"), store_id: storeIdSchema, reason: requiredReason }),
  z.object({ action: z.literal("rotate_webhook_secret"), store_id: storeIdSchema, reason: requiredReason }),
  z.object({
    action: z.literal("set_direct_settlement"),
    store_id: storeIdSchema,
    allow_direct_settlement: z.boolean(),
    reason: optionalReason,
  }),
  z.object({
    action: z.literal("adjust_fee_balance"),
    /** Negative forgives part of the balance; positive adds to it. */
    amount_usd: z
      .number({ error: "Give the amount in US dollars." })
      .min(-100000, "The amount must be between -$100,000 and $100,000.")
      .max(100000, "The amount must be between -$100,000 and $100,000."),
    note: z
      .string({ error: "Give a note (at least 3 characters)." })
      .trim()
      .min(3, "Give a note (at least 3 characters).")
      .max(240, "Keep the note under 240 characters."),
  }),
  z.object({
    action: z.literal("add_note"),
    note: z
      .string({ error: "Write the note (at least 3 characters)." })
      .trim()
      .min(3, "Write the note (at least 3 characters).")
      .max(2000, "Keep the note under 2,000 characters."),
  }),
  z.object({ action: z.literal("reveal_email"), reason: optionalReason }),
]);

export type MerchantActionInput = z.infer<typeof MerchantActionSchema>;

/** The first readable problem with an action payload. */
export function describeActionError(issues: ReadonlyArray<{ message: string; path: PropertyKey[] }>): string {
  const first = issues[0];
  if (!first) return "Invalid request.";
  if (first.path[0] === "action") return "Unknown action.";
  return first.message || "Invalid request.";
}

/** Every action changes something or reveals personal data, except writing an internal note. */
export function actionNeedsStepUp(action: MerchantAction): boolean {
  return action !== "add_note";
}

/** Admin audit action names. Fee actions keep the names the fees route uses, so one history covers both. */
export const MERCHANT_ACTION_AUDIT: Record<MerchantAction, string> = {
  set_status: "ADMIN_SET_MERCHANT_STATUS",
  set_verified: "ADMIN_SET_MERCHANT_VERIFIED",
  reset_2fa: "ADMIN_RESET_MERCHANT_2FA",
  rotate_api_key: "ADMIN_ROTATE_STORE_API_KEY",
  rotate_webhook_secret: "ADMIN_ROTATE_STORE_WEBHOOK_SECRET",
  set_direct_settlement: "SET_DIRECT_SETTLEMENT_PERMISSION",
  adjust_fee_balance: "ADJUST_FEE_BALANCE",
  add_note: "ADMIN_MERCHANT_NOTE",
  reveal_email: "ADMIN_REVEAL_MERCHANT_EMAIL",
};

export const MERCHANT_PROFILE_EXPORT_AUDIT = "ADMIN_EXPORT_MERCHANT_PROFILE";

export interface ActionTargetAccount {
  id: string;
  role: string;
  status: string;
  two_fa_enabled: number | string | boolean;
}

/** Why an action is refused: 403 when it is never allowed, 409 when there is nothing to change. */
export interface ActionRefusal {
  message: string;
  status: 403 | 409;
}

/** Why a status change is refused, or null when it may go ahead. */
export function checkStatusChange(params: {
  actorUserId: string;
  target: ActionTargetAccount;
  nextStatus: string;
}): ActionRefusal | null {
  if (params.target.id === params.actorUserId) {
    return { message: "You cannot change the status of your own account.", status: 403 };
  }
  if (params.nextStatus === "banned" && params.target.role === "super_admin") {
    return { message: "Super admin accounts cannot be banned.", status: 403 };
  }
  return null;
}

/** Why an action is refused for this account, or null when it may go ahead. */
export function checkMerchantActionAllowed(
  input: MerchantActionInput,
  actorUserId: string,
  target: ActionTargetAccount
): ActionRefusal | null {
  if (input.action === "set_status") {
    return checkStatusChange({ actorUserId, target, nextStatus: input.status });
  }
  if (input.action === "reset_2fa") {
    if (target.id === actorUserId) {
      return { message: "You cannot reset the 2FA of your own account here.", status: 403 };
    }
    if (target.role === "super_admin") {
      return { message: "Super admin 2FA is mandatory and cannot be reset from this page.", status: 403 };
    }
    if (Number(target.two_fa_enabled) !== 1) {
      return { message: "2FA is already off for this account.", status: 409 };
    }
  }
  return null;
}

/** Security events written under the merchant's own user id, so they show on the account's timeline. */
export const MERCHANT_TIMELINE_EVENTS = {
  banned: "ADMIN_ACCOUNT_BANNED",
  reinstated: "ADMIN_ACCOUNT_REINSTATED",
  verified: "ADMIN_ACCOUNT_VERIFIED",
  unverified: "ADMIN_ACCOUNT_UNVERIFIED",
  twoFaReset: "ADMIN_ACCOUNT_2FA_RESET",
  apiKeyRotated: "ADMIN_STORE_API_KEY_ROTATED",
  webhookSecretRotated: "ADMIN_STORE_WEBHOOK_SECRET_ROTATED",
  directSettlement: "ADMIN_DIRECT_SETTLEMENT_CHANGED",
  feeAdjusted: "ADMIN_FEE_BALANCE_ADJUSTED",
  emailRevealed: "ADMIN_EMAIL_REVEALED",
} as const;

/**
 * The `ip_address` those events carry. The merchant may see their own security
 * log, so the operator's address is kept in the admin audit log only.
 */
export const ADMIN_CONSOLE_IP_LABEL = "admin-console";

/**
 * Text for the merchant's timeline. It says what happened and what to do; it
 * never names the operator or repeats the internal reason, which stay in the
 * admin audit log.
 */
export function merchantTimelineDetails(
  event: keyof typeof MERCHANT_TIMELINE_EVENTS,
  context: { storeName?: string; storeId?: string; allowed?: boolean; amountUsd?: number } = {}
): string {
  const store = context.storeId ? `store "${context.storeName || "store"}" (${context.storeId})` : "the store";
  switch (event) {
    case "banned":
      return "Account suspended by Payvify support: sign-in, new invoices and the public payment page are blocked.";
    case "reinstated":
      return "Account reinstated by Payvify support.";
    case "verified":
      return "Account marked as verified by Payvify support.";
    case "unverified":
      return "Verified badge removed by Payvify support.";
    case "twoFaReset":
      return "Two-factor sign-in codes were turned off by Payvify support. Turn 2FA on again from the dashboard.";
    case "apiKeyRotated":
      return `The API key of ${store} was replaced by Payvify support. The previous key no longer works; copy the new key from the dashboard.`;
    case "webhookSecretRotated":
      return `The webhook signing secret of ${store} was replaced by Payvify support. Update your server with the new secret from the dashboard.`;
    case "directSettlement":
      return context.allowed
        ? `Direct EVM settlement was allowed for ${store} by Payvify support.`
        : `Direct EVM settlement was turned off for ${store} by Payvify support.`;
    case "feeAdjusted": {
      const amount = Number(context.amountUsd) || 0;
      return `Fee balance adjusted by ${amount < 0 ? "-" : "+"}${formatUsd(Math.abs(amount))} by Payvify support.`;
    }
    case "emailRevealed":
      return "Payvify support viewed the email address on this account.";
    default:
      return "Account updated by Payvify support.";
  }
}

// ---------------------------------------------------------------------------
// Read-only statements of the detail page
// ---------------------------------------------------------------------------

/**
 * Every statement is a SELECT with explicit columns. Parameters:
 * $1 is the user id or the array of the account's store ids, as named.
 */
export const DETAIL_SQL = {
  /** $1 user id. email_encrypted is decrypted on the server only. */
  account: `SELECT id, username, role, status, is_verified, two_fa_enabled, default_payout_wallet,
       email_encrypted, telegram_chat_id, telegram_username, telegram_prefs,
       telegram_pending_chat_id, telegram_pending_username, telegram_pending_at,
       dashboard_mode, bio, mode_onboarded, referral_code, referred_by_user_id,
       affiliate_rate_override, affiliate_payout_chain, affiliate_payout_token,
       affiliate_payout_address, created_at, updated_at
FROM users WHERE id = $1`,

  /** $1 user id. */
  accountName: `SELECT id, username, status FROM users WHERE id = $1`,

  /** $1 user id. No API key hash or ciphertext, no webhook secret. */
  stores: `SELECT id, user_id, name, website_url, api_key_prefix, callback_url, default_settlement_mode,
       COALESCE(allow_direct_settlement, 0)::int AS allow_direct_settlement,
       wallet_base, wallet_polygon, wallet_arbitrum, wallet_bsc, wallet_base_sepolia,
       solana_payout_address, bitcoin_payout_address, litecoin_payout_address,
       dogecoin_payout_address, tron_payout_address,
       COALESCE(is_whitelabel, 0)::int AS is_whitelabel, whitelabel_brand_name, whitelabel_logo_asset,
       whitelabel_accent_color, whitelabel_support_email, created_at, updated_at
FROM merchants WHERE user_id = $1
ORDER BY created_at ASC, id ASC`,

  /** $1 store ids. Settled volume and last invoice per store. */
  storeVolumes: `SELECT i.merchant_id,
       COUNT(*) FILTER (WHERE ${SETTLED_INVOICE_SQL})::int AS paid_count,
       COALESCE(SUM(i.base_amount) FILTER (WHERE ${SETTLED_INVOICE_SQL}), 0)::float8 AS settled_usd,
       COUNT(*)::int AS invoice_count,
       MAX(i.created_at) AS last_invoice_at
FROM invoices i
WHERE i.merchant_id = ANY($1::text[])
GROUP BY i.merchant_id`,

  /** $1 store ids, $2 start of the 30-day window, $3 now. Customer payments only, test network left out. */
  invoiceKpis: `SELECT
  COUNT(*) FILTER (WHERE i.status = 'paid')::int AS paid_count,
  COALESCE(SUM(i.base_amount) FILTER (WHERE i.status = 'paid'), 0)::float8 AS lifetime_usd,
  COUNT(*) FILTER (WHERE i.status = 'paid' AND i.paid_at >= $2)::int AS paid_30d_count,
  COALESCE(SUM(i.base_amount) FILTER (WHERE i.status = 'paid' AND i.paid_at >= $2), 0)::float8 AS volume_30d_usd,
  COUNT(*) FILTER (WHERE ${invoiceStateSql("i", "$3").expired})::int AS expired_count,
  COUNT(*) FILTER (WHERE ${invoiceStateSql("i", "$3").open})::int AS open_count,
  COALESCE(SUM(i.base_amount) FILTER (WHERE ${invoiceStateSql("i", "$3").open}), 0)::float8 AS open_usd,
  COALESCE(SUM(NULLIF(i.fee_amount, '')::float8) FILTER (WHERE i.status = 'paid'), 0)::float8 AS onchain_fees_usd,
  COUNT(DISTINCT (CASE WHEN i.payer_wallet ~* '^0x[0-9a-f]{40}$' THEN LOWER(i.payer_wallet) ELSE i.payer_wallet END))
    FILTER (WHERE i.status = 'paid' AND COALESCE(i.payer_wallet, '') <> '')::int AS unique_payers,
  COUNT(*)::int AS invoice_count,
  MIN(i.created_at) AS first_invoice_at,
  MAX(i.paid_at) AS last_paid_at
FROM invoices i
WHERE i.merchant_id = ANY($1::text[])
  AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
  AND COALESCE(i.network, '') <> 'base_sepolia'`,

  /** $1 store ids, $2 start of the window. Paid volume per UTC day. */
  revenueDays: `SELECT substr(i.paid_at, 1, 10) AS day,
       COALESCE(SUM(i.base_amount), 0)::float8 AS gross,
       COUNT(*)::int AS n
FROM invoices i
WHERE i.merchant_id = ANY($1::text[]) AND i.paid_at >= $2 AND ${SETTLED_INVOICE_SQL}
GROUP BY substr(i.paid_at, 1, 10)
ORDER BY day`,

  /** $1 store ids, $2 start of the window. What the window's payments were made with. */
  revenueMethods: `SELECT i.currency, i.network,
       COALESCE(SUM(i.base_amount), 0)::float8 AS gross,
       COUNT(*)::int AS n
FROM invoices i
WHERE i.merchant_id = ANY($1::text[]) AND i.paid_at >= $2 AND ${SETTLED_INVOICE_SQL}
GROUP BY i.currency, i.network
ORDER BY gross DESC`,

  /** $1 store ids. Coin and network mix over the whole history. */
  lifetimeMix: `SELECT i.currency, i.network,
       COUNT(*)::int AS n,
       COALESCE(SUM(i.base_amount), 0)::float8 AS gross,
       COALESCE(SUM(NULLIF(i.fee_amount, '')::float8), 0)::float8 AS onchain_fees
FROM invoices i
WHERE i.merchant_id = ANY($1::text[]) AND ${SETTLED_INVOICE_SQL}
GROUP BY i.currency, i.network
ORDER BY gross DESC`,

  /** $1 user id. Totals per kind; NUMERIC sums are read as text to keep every digit. */
  feeTotals: `SELECT COALESCE(SUM(amount_usd), 0)::text AS balance,
       COALESCE(SUM(amount_usd) FILTER (WHERE kind = 'accrual'), 0)::text AS accrued,
       COALESCE(SUM(amount_usd) FILTER (WHERE kind = 'surcharge'), 0)::text AS surcharges,
       COALESCE(SUM(amount_usd) FILTER (WHERE kind = 'payment'), 0)::text AS payments,
       COALESCE(SUM(amount_usd) FILTER (WHERE kind = 'adjustment'), 0)::text AS adjustments,
       COUNT(*)::int AS entries
FROM fee_ledger WHERE user_id = $1`,

  /** $1 user id, $2 limit. Newest first. */
  feeLedger: `SELECT id, merchant_id, kind, amount_usd::text AS amount_usd, invoice_id, network, note, created_at
FROM fee_ledger WHERE user_id = $1
ORDER BY created_at DESC, id DESC
LIMIT $2`,

  /** $1 store ids, $2 limit. Never the signature. */
  webhookDeliveries: `SELECT w.id, w.invoice_id, w.merchant_id, w.target_url, w.payload_json, w.http_status,
       LEFT(COALESCE(w.response_body, ''), 300) AS response_excerpt,
       w.attempt_number, w.success, w.created_at
FROM webhook_logs w
WHERE w.merchant_id = ANY($1::text[])
ORDER BY w.created_at DESC
LIMIT $2`,

  /** $1 store ids. */
  webhookStats: `SELECT COUNT(*)::int AS attempts,
       COUNT(*) FILTER (WHERE success = 1)::int AS delivered,
       COUNT(DISTINCT invoice_id)::int AS invoices,
       COUNT(DISTINCT invoice_id) FILTER (WHERE success = 1)::int AS invoices_delivered,
       MAX(created_at) FILTER (WHERE success <> 1) AS last_failure_at
FROM webhook_logs WHERE merchant_id = ANY($1::text[])`,

  /** $1 user id, $2 limit. */
  securityTimeline: `SELECT id, event_type, ip_address, user_agent, severity, details, created_at
FROM security_logs WHERE user_id = $1
ORDER BY created_at DESC
LIMIT $2`,

  /** $1 user id, $2 sign-in event types, $3 limit. Any LOGIN_FAILED_* is included as well. */
  loginEvents: `SELECT ip_address, event_type, user_agent, created_at
FROM security_logs
WHERE user_id = $1 AND (event_type = ANY($2::text[]) OR LEFT(event_type, 13) = 'LOGIN_FAILED_')
ORDER BY created_at DESC
LIMIT $3`,

  /** $1 user id, $2 failure event types, $3 since. */
  failedLoginsSince: `SELECT COUNT(*)::int AS failed
FROM security_logs
WHERE user_id = $1 AND created_at >= $3
  AND (event_type = ANY($2::text[]) OR LEFT(event_type, 13) = 'LOGIN_FAILED_')`,

  /** $1 user id, $2 since. Click counts only: never the visitor hash. */
  affiliateCounts: `SELECT
  (SELECT COUNT(*) FROM affiliate_clicks WHERE referrer_user_id = $1)::int AS clicks,
  (SELECT COUNT(*) FROM affiliate_clicks WHERE referrer_user_id = $1 AND created_at >= $2)::int AS clicks_30d,
  (SELECT COUNT(*) FROM users WHERE referred_by_user_id = $1)::int AS referred_count`,

  /** $1 user id, $2 limit. */
  referredAccounts: `SELECT id, username, status, created_at
FROM users WHERE referred_by_user_id = $1
ORDER BY created_at DESC
LIMIT $2`,

  /** $1 user id. Commissions this account earned as a referrer. */
  commissionTotals: `SELECT
  COALESCE(SUM(commission_usd) FILTER (WHERE status IN ('pending', 'paid')), 0)::float8 AS earned,
  COALESCE(SUM(commission_usd) FILTER (WHERE status = 'pending'), 0)::float8 AS pending,
  COALESCE(SUM(commission_usd) FILTER (WHERE status = 'paid'), 0)::float8 AS paid,
  COALESCE(SUM(commission_usd) FILTER (WHERE status = 'reversed'), 0)::float8 AS reversed,
  COUNT(*)::int AS entries
FROM affiliate_commissions WHERE referrer_user_id = $1`,

  /** $1 user id, $2 limit. */
  commissions: `SELECT id, referred_merchant_id, invoice_id, chain, token, invoice_usd_amount, protocol_fee_usd,
       commission_rate, commission_usd, status, payout_batch_id, created_at
FROM affiliate_commissions WHERE referrer_user_id = $1
ORDER BY created_at DESC
LIMIT $2`,

  /** $1 user id, $2 limit. */
  payouts: `SELECT id, amount_usd, payout_chain, payout_token, payout_address, tx_hash, status, notes, created_at
FROM affiliate_payouts WHERE affiliate_user_id = $1
ORDER BY created_at DESC
LIMIT $2`,

  /** $1 store ids. Commissions the account's own payments earned for whoever referred it. */
  commissionsGenerated: `SELECT COUNT(*)::int AS entries, COALESCE(SUM(commission_usd), 0)::float8 AS usd
FROM affiliate_commissions WHERE referred_merchant_id = ANY($1::text[])`,

  /** $1 chat id. */
  telegramChat: `SELECT chat_id, username, first_name, chat_type, last_command, first_seen_at, last_seen_at
FROM telegram_chats WHERE chat_id = $1`,

  /** $1 lower-cased email, $2 limit. Never the IP hash. */
  contactMessages: `SELECT id, name, category, subject, message, status, admin_notes, reply_body, replied_at,
       replied_by, email_delivery_status, created_at
FROM contact_messages WHERE LOWER(TRIM(email)) = $1
ORDER BY created_at DESC
LIMIT $2`,

  /** $1 store ids, $2 normalised addresses, $3 limit. */
  amlEvents: `SELECT e.id, e.address, e.context, e.invoice_id, e.action_taken, e.risk_category, e.created_at
FROM aml_screening_events e
WHERE e.address = ANY($2::text[])
   OR e.invoice_id IN (SELECT i.id FROM invoices i WHERE i.merchant_id = ANY($1::text[]))
ORDER BY e.created_at DESC
LIMIT $3`,

  /** $1 normalised addresses. */
  amlListed: `SELECT address, chain_scope, risk_category, source, reason, is_active, created_at
FROM aml_screened_addresses WHERE address = ANY($1::text[])`,

  /**
   * $1 the user id and store ids, $2 limit. A row matches when its target is
   * one of the ids or ends with "(<id>)", the rule of auditTargetMentions
   * (which checks every row again): never an id anywhere in the target, since
   * the label in front is a username or store name the account owner chooses.
   */
  adminHistory: `SELECT a.id, a.admin_user_id, a.admin_username, a.action, a.target, a.details_json, a.ip_address, a.created_at
FROM admin_audit_logs a
WHERE EXISTS (
  SELECT 1 FROM unnest($1::text[]) AS t(id)
  WHERE length(t.id) >= 4
    AND (a.target = t.id OR right(a.target, length(t.id) + 2) = '(' || t.id || ')')
)
ORDER BY a.created_at DESC
LIMIT $2`,

  /** $1 user id, $2 limit. Same target rule as adminHistory. */
  notes: `SELECT id, admin_username, target, details_json, created_at
FROM admin_audit_logs
WHERE action = 'ADMIN_MERCHANT_NOTE'
  AND length($1::text) >= 4
  AND (target = $1::text OR right(target, length($1::text) + 2) = '(' || $1::text || ')')
ORDER BY created_at DESC
LIMIT $2`,
} as const;

// ---------------------------------------------------------------------------
// The detail page's data (built by src/app/admin/merchants/_lib/detail-data.ts)
// ---------------------------------------------------------------------------

export interface AmlListing {
  address: string;
  chainScope: string;
  riskCategory: string;
  source: string;
  reason: string | null;
  active: boolean;
}

export interface StorePayoutAddressView extends PayoutAddressCheck {
  field: PayoutAddressField;
  network: NetworkKey;
  label: string;
  aml: AmlListing[];
}

export interface PaymentMethodView {
  network: string;
  networkName: string;
  currency: string;
  tokenStandard: string;
  status: string;
  fee: string;
  minUsd: number | null;
  maxUsd: number | null;
  feePercent: number | null;
}

export interface StoreWhiteLabelView {
  enabled: boolean;
  active: boolean;
  suspended: boolean;
  brandName: string | null;
  logoUrl: string | null;
  accentColor: string | null;
  supportEmail: string | null;
  settledVolumeUsd: number;
  thresholdUsd: number;
  surchargePercent: number;
  freeTierUnlocked: boolean;
}

export interface MerchantDetailStore {
  id: string;
  name: string;
  websiteUrl: string | null;
  callbackUrl: string | null;
  apiKeyPrefix: string;
  defaultSettlementMode: string;
  allowDirectSettlement: boolean;
  createdAt: string;
  updatedAt: string;
  paidCount: number;
  settledUsd: number;
  invoiceCount: number;
  lastInvoiceAt: string | null;
  payoutAddresses: StorePayoutAddressView[];
  whiteLabel: StoreWhiteLabelView | null;
  /** null when the methods could not be read. */
  paymentMethods: PaymentMethodView[] | null;
}

export interface MerchantDetailAccount {
  id: string;
  username: string;
  role: string;
  status: string;
  isVerified: boolean;
  twoFaEnabled: boolean;
  defaultPayoutWallet: string;
  dashboardMode: string;
  modeOnboarded: boolean;
  bio: string | null;
  createdAt: string;
  updatedAt: string;
  emailOnFile: boolean;
  emailMasked: string | null;
  referralCode: string | null;
  referredBy: { id: string; username: string | null } | null;
  /** Decimal share (0.25 = 25%), or null for the programme default. */
  affiliateRateOverride: number | null;
  affiliatePayoutChain: string;
  affiliatePayoutToken: string;
  affiliatePayoutAddress: string;
}

export interface MerchantDetailKpis {
  lifetimeVolumeUsd: number;
  volume30dUsd: number;
  paid30dCount: number;
  paidCount: number;
  expiredCount: number;
  conversion: number | null;
  averagePaymentUsd: number | null;
  openCount: number;
  openUsd: number;
  onChainFeesUsd: number;
  feeAccrualsUsd: number;
  whiteLabelSurchargesUsd: number;
  feePaymentsUsd: number;
  feeAdjustmentsUsd: number;
  feeBalanceUsd: number;
  feeBalanceRawUsd: number;
  feeBalanceAtLimit: boolean;
  feeLimitUsd: number;
  uniquePayers: number;
  invoiceCount: number;
  firstInvoiceAt: string | null;
  lastPaidAt: string | null;
}

export interface MerchantDetailInvoice {
  id: string;
  storeId: string;
  storeName: string;
  orderId: string;
  baseAmountUsd: number;
  payAmount: string;
  currency: string | null;
  network: string | null;
  status: string;
  storedStatus: string;
  overdue: boolean;
  kind: string;
  txHash: string | null;
  txUrl: string | null;
  payerWallet: string | null;
  settlementMode: string;
  openAmount: boolean;
  customerRail: boolean;
  amountCurrency: string | null;
  requestedAmount: number | null;
  feeAmountUsd: number;
  createdAt: string;
  paidAt: string | null;
  expiresAt: string;
}

export interface MerchantDetailLedgerEntry {
  id: string;
  storeId: string;
  kind: string;
  amountUsd: number;
  balanceAfterUsd: number;
  invoiceId: string | null;
  network: string | null;
  note: string | null;
  createdAt: string;
}

export interface MerchantDetailWebhook {
  id: string;
  invoiceId: string;
  storeId: string;
  targetUrl: string;
  event: string | null;
  httpStatus: number | null;
  attempt: number;
  success: boolean;
  responseExcerpt: string;
  createdAt: string;
}

export interface MerchantDetailSecurityEvent {
  id: string;
  eventType: string;
  ipAddress: string;
  userAgent: string | null;
  severity: string;
  details: string;
  createdAt: string;
}

export interface MerchantDetailAuditRow {
  id: string;
  adminUsername: string;
  action: string;
  target: string;
  detailsJson: string;
  ipAddress: string;
  createdAt: string;
}

export interface MerchantDetailNote {
  id: string;
  adminUsername: string;
  note: string;
  createdAt: string;
}

export interface MerchantDetail {
  generatedAt: string;
  account: MerchantDetailAccount;
  lastSignIn: { at: string; ip: string; userAgent: string | null } | null;
  kpis: MerchantDetailKpis;
  revenue: {
    days: Array<{ day: string; grossUsd: number; count: number }>;
    methods30d: Array<{ currency: string; network: string; count: number; grossUsd: number }>;
    lifetimeMix: Array<{ currency: string; network: string; count: number; grossUsd: number; onChainFeesUsd: number }>;
  };
  platform: {
    feePercent: number;
    minInvoiceUsd: number;
    maxInvoiceUsd: number;
  };
  stores: MerchantDetailStore[];
  invoices: { filters: InvoiceFilters; total: number; rows: MerchantDetailInvoice[] };
  feeLedger: {
    totalEntries: number;
    entries: MerchantDetailLedgerEntry[];
  };
  webhooks: {
    attempts: number;
    delivered: number;
    successRate: number | null;
    invoices: number;
    invoicesDelivered: number;
    lastFailureAt: string | null;
    rows: MerchantDetailWebhook[];
  };
  security: {
    timeline: MerchantDetailSecurityEvent[];
    ipSummary: LoginIpSummary[];
    failedLast30d: number;
    recentFailures: LoginEventRow[];
  };
  affiliates: {
    programEnabled: boolean;
    defaultSharePct: number;
    activeSharePct: number;
    isOverride: boolean;
    minPayoutUsd: number;
    clicks: number;
    clicks30d: number;
    referredCount: number;
    referred: Array<{ id: string; username: string; status: string; createdAt: string }>;
    commissions: { earnedUsd: number; pendingUsd: number; paidUsd: number; reversedUsd: number; entries: number };
    commissionRows: Array<{
      id: string;
      referredStoreId: string;
      invoiceId: string;
      chain: string;
      token: string;
      invoiceUsd: number;
      feeUsd: number;
      rate: number;
      commissionUsd: number;
      status: string;
      createdAt: string;
    }>;
    payouts: Array<{
      id: string;
      amountUsd: number;
      chain: string;
      token: string;
      address: string;
      txHash: string;
      txUrl: string | null;
      status: string;
      notes: string | null;
      createdAt: string;
    }>;
    generatedForReferrer: { entries: number; usd: number };
  };
  telegram: {
    linked: boolean;
    chatIdMasked: string;
    username: string | null;
    prefs: Record<string, boolean>;
    pending: { chatIdMasked: string; username: string | null; at: string | null } | null;
    chat: {
      username: string | null;
      firstName: string | null;
      chatType: string | null;
      lastCommand: string | null;
      firstSeenAt: string;
      lastSeenAt: string;
    } | null;
  };
  contact: {
    messages: Array<{
      id: string;
      name: string;
      category: string;
      subject: string;
      message: string;
      status: string;
      adminNotes: string | null;
      replyBody: string | null;
      repliedAt: string | null;
      repliedBy: string | null;
      deliveryStatus: string;
      createdAt: string;
    }>;
  };
  aml: {
    events: Array<{
      id: string;
      address: string;
      context: string;
      invoiceId: string | null;
      actionTaken: string;
      riskCategory: string | null;
      createdAt: string;
    }>;
    listedCount: number;
  };
  adminHistory: MerchantDetailAuditRow[];
  notes: MerchantDetailNote[];
  /** Sections that could not be read; the page shows a notice for each instead of failing. */
  sectionErrors: string[];
}
