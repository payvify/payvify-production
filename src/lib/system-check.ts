/**
 * The super admin "System check": live, read-only diagnostics of every part of
 * Payvify, served by GET /api/admin/system-check and shown on the admin tab of
 * the same name.
 *
 * Everything here only reads:
 *   - Database reads run inside `BEGIN READ ONLY` transactions with their own
 *     statement, lock and idle timeouts, and are always rolled back. The
 *     configuration is built from those reads with the pure
 *     `buildResolvedConfig`, so no bootstrap or seeding path can run.
 *   - RPC endpoints and the router contracts are probed directly. The app's
 *     own failover helpers (withRpcFailover, withEndpointUrlFailover) are not
 *     used: they record endpoint health in rpc_endpoints, put failing
 *     endpoints on cooldown and can send a Telegram failover alert, and a
 *     diagnostic must never change how payments are routed.
 *   - Prices go through the normal price feed, which only fills its in-memory
 *     cache.
 *
 * Each check has its own time limit (3 to 8 seconds) and fails on its own: a
 * check that throws or runs out of time becomes one row and never holds up the
 * others. All checks start at once, so a run takes about as long as the
 * slowest check, and an overall limit stops it well under 25 seconds.
 *
 * No secret ever reaches the report: environment variables and vault keys are
 * reported as set or missing, RPC endpoints by their label, the name of their
 * environment variable or a public host, and every row is scrubbed of URLs,
 * tokens and keys before it is stored.
 *
 * The pure helpers (classification, thresholds, formatting, the task runner)
 * are exported for tests. Client components import types only: the module
 * itself depends on the database driver.
 */
import {
  BaseError,
  HttpRequestError,
  TimeoutError,
  createPublicClient,
  formatEther,
  formatUnits,
  http,
  parseAbi,
  parseEther,
  type Address,
} from "viem";
import type { QueryResultRow } from "pg";
import * as dbModule from "./db";
import { getPool, type PlatformSettingsRow } from "./db";
import {
  buildResolvedConfig,
  decryptStoredSecret,
  isRailEnabledInConfig,
  railLimitsInConfig,
  type ResolvedRuntimeConfig,
} from "./runtime-config";
import {
  ALL_SUPPORTED_NETWORKS,
  PRICE_QUOTED_CURRENCIES,
  SEED_PLACEHOLDER_EVM_TREASURY,
  SUPPORTED_EVM_NETWORKS,
  isValidEvmAddress,
  type PriceQuotedCurrency,
} from "./chain-constants";
import { MAINNET_RAILS, railKey } from "./rail-controls";
import {
  loadCandidatesForChain,
  parseTipHeightResponse,
  tronApiHeaders,
  type ResolvedRpcCandidate,
} from "./rpc-manager";
import { getAssetUsdSpotPrice, getEurUsdRate } from "./price-feed";
import { getUsdDisplayRates } from "./fiat-rates";
import {
  DEPLOYER_EVM_MAINNETS_META,
  SOLANA_GAS_NORMAL_MIN_SOL,
  classifySolanaGasLamports,
} from "./deployer-gas";
import { FEE_BALANCE_LIMIT_SETTING_KEY, FEE_BALANCE_LIMIT_USD } from "./fee-ledger";
import { FEE_BALANCES_SQL, effectiveFeeLimitSql, feeLimitSettingIsUnusable } from "./admin-merchant-detail";
import {
  WEBHOOK_EVENT_SQL_PATTERN,
  WEBHOOK_MAX_ATTEMPTS,
  webhookRetryCutoffs,
} from "./webhooks";
import { listFeeSettlementOptions } from "./invoices";
import { PLUGIN_RELEASES } from "./integrations/plugin-manifest";
import type { PluginRelease } from "./integrations/types";
import { CONTENT_SEED_MARKER_KEY } from "./seed";
import { CONTENT_CORRECTIONS_MARKER_KEY } from "./content-corrections";
import { CONTENT_SEO_METADATA_MARKER_KEY } from "./content-seo-metadata";
import { CONTENT_BYLINES_MARKER_KEY } from "./content-bylines";
import { CONTENT_VERTICALS_MARKER_KEY } from "./content-verticals";

// ---------------------------------------------------------------------------
// Report shape
// ---------------------------------------------------------------------------

export type SystemCheckStatus = "ok" | "warn" | "fail" | "info";
export type SystemCheckOverall = "ok" | "warn" | "fail";
export type DeploymentEnvironment = "production" | "preview" | "development";

/** The nine mainnet networks customers can pay on, in display order. */
export const MAINNET_NETWORKS = [
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "solana",
  "bitcoin",
  "litecoin",
  "dogecoin",
  "tron",
] as const;
export type MainnetNetworkKey = (typeof MAINNET_NETWORKS)[number];

export const EVM_MAINNETS = ["base", "polygon", "arbitrum", "bsc"] as const;
export type EvmMainnetKey = (typeof EVM_MAINNETS)[number];

export function isEvmMainnet(network: string): network is EvmMainnetKey {
  return (EVM_MAINNETS as readonly string[]).includes(network);
}

export function isMainnetNetwork(network: string): network is MainnetNetworkKey {
  return (MAINNET_NETWORKS as readonly string[]).includes(network);
}

export type SystemCheckCategoryId =
  | "database"
  | "platform"
  | `network-${MainnetNetworkKey}`
  | "prices"
  | "gas"
  | "jobs"
  | "webhooks"
  | "invoices"
  | "fees"
  | "notifications"
  | "security"
  | "content"
  | "plugins";

export interface SystemCheckResult {
  /** Stable identifier, e.g. "base.rpc" or "jobs.sweep". */
  id: string;
  category: SystemCheckCategoryId;
  label: string;
  status: SystemCheckStatus;
  /** What was found, in plain English. Never a secret. */
  detail: string;
  /** What to do about it, when there is something to do. */
  fix?: string;
  durationMs: number;
}

export interface SystemCheckCategoryReport {
  id: SystemCheckCategoryId;
  label: string;
  /** The worst status of its checks ("info" counts lowest). */
  status: SystemCheckStatus;
  counts: Record<SystemCheckStatus, number>;
  checks: SystemCheckResult[];
}

export interface SystemCheckReport {
  version: 1;
  startedAt: string;
  /** When the run finished (ISO). */
  generatedAt: string;
  durationMs: number;
  environment: DeploymentEnvironment;
  overall: SystemCheckOverall;
  counts: Record<SystemCheckStatus, number>;
  total: number;
  categories: SystemCheckCategoryReport[];
  /** The whole report as plain text, for "Copy report". */
  text: string;
}

export function networkLabel(network: MainnetNetworkKey): string {
  return ALL_SUPPORTED_NETWORKS[network].shortName;
}

export const SYSTEM_CHECK_CATEGORIES: ReadonlyArray<{ id: SystemCheckCategoryId; label: string }> = [
  { id: "database", label: "Database" },
  { id: "platform", label: "Platform" },
  ...MAINNET_NETWORKS.map((network) => ({
    id: `network-${network}` as SystemCheckCategoryId,
    label: networkLabel(network),
  })),
  { id: "prices", label: "Prices" },
  { id: "gas", label: "Gas wallets" },
  { id: "jobs", label: "Background jobs" },
  { id: "webhooks", label: "Webhooks" },
  { id: "invoices", label: "Invoices" },
  { id: "fees", label: "Fee balances" },
  { id: "notifications", label: "Notifications" },
  { id: "security", label: "Security" },
  { id: "content", label: "Content" },
  { id: "plugins", label: "Plugins" },
];

// ---------------------------------------------------------------------------
// Fixed lists and thresholds
// ---------------------------------------------------------------------------

/** Each check's own time limit lies in this range. */
export const CHECK_TIMEOUT_MIN_MS = 3_000;
export const CHECK_TIMEOUT_MAX_MS = 8_000;
/** Safety net over the whole run; every check has its own, shorter limit. */
export const SYSTEM_CHECK_HARD_DEADLINE_MS = 20_000;

export const DB_LATENCY_WARN_MS = 200;
export const DB_LATENCY_FAIL_MS = 1_000;
export const SWEEP_WARN_AFTER_MS = 40 * 60_000;
export const SWEEP_FAIL_AFTER_MS = 2 * 60 * 60_000;
export const MAINTENANCE_WARN_AFTER_MS = 26 * 60 * 60_000;
export const STUCK_CONFIRMING_AFTER_MS = 2 * 60 * 60_000;
/** A price fetched this recently counts as fresh (the feed refreshes every minute). */
export const PRICE_FRESH_MS = 90_000;
/** The feed never uses a price older than this (price-feed.ts MAX_STALE_PRICE_MS). */
export const PRICE_STALE_LIMIT_MS = 10 * 60_000;
export const WEBHOOK_SUCCESS_OK_RATE = 0.95;
/** A retry still not made this long after it fell due means the retries are not running. */
export const WEBHOOK_RETRY_OVERDUE_MS = 45 * 60_000;
/** A paid invoice whose webhook was never attempted after this long is late. */
export const WEBHOOK_NEVER_SENT_LATE_MS = 30 * 60_000;
export const FAILED_ADMIN_LOGINS_WARN = 5;
export const RPC_SLOW_MS = 3_000;
const PROBE_TIMEOUT_MS = 4_500;
const ROUTER_READ_BUDGET_MS = 7_000;
const BALANCE_READ_BUDGET_MS = 6_500;

const SOLANA_MAINNET_GENESIS_HASH = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

/**
 * The schema changes db.ts records in system_settings once applied
 * (MARKED_SCHEMA_MIGRATIONS). db.ts does not export the list yet, so this is
 * a copy; tests/system-check.test.ts fails when the two differ, and
 * `expectedSchemaMarkerKeys` prefers db.ts's own list once it is exported as
 * MARKED_SCHEMA_MIGRATION_KEYS.
 */
export const LOCAL_SCHEMA_MARKER_KEYS: readonly string[] = [
  "schema_paid_tx_unique_v1",
  "schema_invoice_tx_verified_v1",
  "schema_fee_ledger_v1",
  "schema_telegram_hub_v1",
  "schema_universal_checkout_v1",
  "schema_affiliate_payout_tx_unique_v1",
  "schema_alt_chain_payouts_v1",
  "schema_whitelabel_media_tour_v1",
  "schema_page_views_v1",
  "schema_round3_v1",
  "schema_fee_limit_override_v1",
];

/** The other keys the bootstrap fast path waits for (db.ts runBootstrap). */
export const BOOTSTRAP_MARKER_KEYS: readonly string[] = [
  "affiliate_enabled",
  "sprint9_schema_v1",
  CONTENT_SEED_MARKER_KEY,
  CONTENT_CORRECTIONS_MARKER_KEY,
  CONTENT_SEO_METADATA_MARKER_KEY,
  CONTENT_BYLINES_MARKER_KEY,
  CONTENT_VERTICALS_MARKER_KEY,
];

/** Reads an export without naming it statically, so its absence is not a build error. */
function optionalExport(namespace: object, name: string): unknown {
  return (namespace as Record<string, unknown>)[name];
}

export function expectedSchemaMarkerKeys(): readonly string[] {
  const exported = optionalExport(dbModule, "MARKED_SCHEMA_MIGRATION_KEYS");
  if (
    Array.isArray(exported) &&
    exported.length > 0 &&
    exported.every((key) => typeof key === "string" && key.length > 0)
  ) {
    return exported as string[];
  }
  return LOCAL_SCHEMA_MARKER_KEYS;
}

/** Every table db.ts creates (POSTGRES_SCHEMA_DDL and the marked migrations). */
export const EXPECTED_TABLES: readonly string[] = [
  "users",
  "otp_challenges",
  "merchants",
  "platform_settings",
  "invoices",
  "webhook_logs",
  "ad_slots",
  "blog_posts",
  "security_logs",
  "rate_limits",
  "rpc_endpoints",
  "system_settings",
  "admin_audit_logs",
  "admin_2fa_settings",
  "admin_recovery_codes",
  "aml_screened_addresses",
  "aml_screening_events",
  "contact_messages",
  "guides",
  "affiliate_clicks",
  "affiliate_commissions",
  "affiliate_payouts",
  "telegram_link_tokens",
  "telegram_chats",
  "fee_ledger",
  "image_assets",
  "page_views",
];

/** Created on first use by the content corrections; its absence is not an error. */
export const OPTIONAL_TABLES: readonly string[] = ["content_corrections_backup"];

/** Run records of the background jobs (contract C4, cron/_lib/run-record.ts). */
export const CRON_SETTING_KEYS = {
  sweep: { lastRunAt: "cron_sweep_last_run_at", lastResult: "cron_sweep_last_result" },
  maintenance: {
    lastRunAt: "cron_maintenance_last_run_at",
    lastResult: "cron_maintenance_last_result",
  },
} as const;
export const SWEEP_LEASE_SETTING_KEY = "cron_sweep_lease_until";

/**
 * The public endpoints rpc-manager.ts falls back to (PUBLIC_FALLBACK_URLS,
 * not exported; tests compare the two). The first one of each network is
 * its "public default", probed in every run.
 */
export const PUBLIC_RPC_FALLBACKS: Record<MainnetNetworkKey, readonly string[]> = {
  base: ["https://mainnet.base.org", "https://base-rpc.publicnode.com"],
  polygon: ["https://polygon-bor-rpc.publicnode.com", "https://polygon.drpc.org"],
  arbitrum: ["https://arb1.arbitrum.io/rpc", "https://arbitrum-one-rpc.publicnode.com"],
  bsc: ["https://bsc-dataseed.binance.org", "https://bsc-rpc.publicnode.com"],
  solana: ["https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com"],
  bitcoin: ["https://mempool.space/api", "https://blockstream.info/api"],
  litecoin: ["https://litecoinspace.org/api"],
  dogecoin: ["https://dogechain.com/api/v3"],
  tron: ["https://tron-rpc.publicnode.com", "https://api.trongrid.io"],
};

const TREASURY_ENV_VARS: Record<MainnetNetworkKey, string> = {
  base: "TREASURY_WALLET_BASE",
  polygon: "TREASURY_WALLET_POLYGON",
  arbitrum: "TREASURY_WALLET_ARBITRUM",
  bsc: "TREASURY_WALLET_BSC",
  solana: "TREASURY_WALLET_SOLANA",
  bitcoin: "TREASURY_WALLET_BITCOIN",
  litecoin: "TREASURY_WALLET_LITECOIN",
  dogecoin: "TREASURY_WALLET_DOGECOIN",
  tron: "TREASURY_WALLET_TRON",
};

/** Environment variables Payvify needs, and what goes wrong without each. */
export const REQUIRED_ENV_VARS: ReadonlyArray<{
  name: string;
  /** Severity when missing in a production build (NODE_ENV=production). */
  severity: "fail" | "warn";
  effect: string;
}> = [
  {
    name: "CRON_SECRET",
    severity: "fail",
    effect: "the payment sweep and the daily maintenance refuse every scheduled run",
  },
  {
    name: "MASTER_ENCRYPTION_KEY",
    severity: "fail",
    effect: "saved secrets (API keys, RPC URLs, webhook secrets) cannot be encrypted or read",
  },
  { name: "JWT_SECRET", severity: "fail", effect: "sign-in sessions cannot be issued or checked" },
  { name: "ADMIN_MASTER_PIN", severity: "fail", effect: "the admin console cannot be unlocked" },
  {
    name: "NEXT_PUBLIC_APP_URL",
    severity: "warn",
    effect: "links in emails, webhooks and the sitemap use https://payvify.io",
  },
];

// ---------------------------------------------------------------------------
// Status arithmetic
// ---------------------------------------------------------------------------

const STATUS_RANK: Record<SystemCheckStatus, number> = { info: 0, ok: 1, warn: 2, fail: 3 };
const VALID_STATUSES: ReadonlySet<string> = new Set(["ok", "warn", "fail", "info"]);

export function isSystemCheckStatus(value: unknown): value is SystemCheckStatus {
  return typeof value === "string" && VALID_STATUSES.has(value);
}

/** The most severe status: fail, then warn, then ok, then info. "info" when there are none. */
export function worstStatus(statuses: Iterable<SystemCheckStatus>): SystemCheckStatus {
  let worst: SystemCheckStatus | null = null;
  for (const status of statuses) {
    if (worst === null || STATUS_RANK[status] > STATUS_RANK[worst]) worst = status;
  }
  return worst ?? "info";
}

export function emptyStatusCounts(): Record<SystemCheckStatus, number> {
  return { ok: 0, warn: 0, fail: 0, info: 0 };
}

export function countStatuses(
  results: Iterable<{ status: SystemCheckStatus }>
): Record<SystemCheckStatus, number> {
  const counts = emptyStatusCounts();
  for (const result of results) counts[result.status] += 1;
  return counts;
}

/** "fail" when anything failed, else "warn" when anything warned, else "ok". Info never counts. */
export function overallFromCounts(counts: Record<SystemCheckStatus, number>): SystemCheckOverall {
  if (counts.fail > 0) return "fail";
  if (counts.warn > 0) return "warn";
  return "ok";
}

export interface CheckOutcome {
  status: SystemCheckStatus;
  detail: string;
  fix?: string;
}

/** While a network is off, what it lacks does not affect payments: problems become info. */
export function downgradeWhenNetworkOff(
  outcome: CheckOutcome,
  networkEnabled: boolean,
  networkName: string
): CheckOutcome {
  if (networkEnabled || (outcome.status !== "warn" && outcome.status !== "fail")) return outcome;
  return {
    status: "info",
    detail: `${networkName} is off, so this does not affect payments now. ${outcome.detail}`,
    ...(outcome.fix ? { fix: outcome.fix } : {}),
  };
}

// ---------------------------------------------------------------------------
// Thresholds
// ---------------------------------------------------------------------------

/** The 15-minute payment sweep: warn after 40 minutes, fail after 2 hours, warn when never recorded. */
export function classifySweepAge(ageMs: number | null): SystemCheckStatus {
  if (ageMs === null || !Number.isFinite(ageMs)) return "warn";
  if (ageMs > SWEEP_FAIL_AFTER_MS) return "fail";
  if (ageMs > SWEEP_WARN_AFTER_MS) return "warn";
  return "ok";
}

/** The daily maintenance: warn after 26 hours, and when never recorded. */
export function classifyMaintenanceAge(ageMs: number | null): SystemCheckStatus {
  if (ageMs === null || !Number.isFinite(ageMs)) return "warn";
  return ageMs > MAINTENANCE_WARN_AFTER_MS ? "warn" : "ok";
}

export function classifyDbLatency(ms: number): SystemCheckStatus {
  if (!Number.isFinite(ms)) return "fail";
  if (ms > DB_LATENCY_FAIL_MS) return "fail";
  if (ms > DB_LATENCY_WARN_MS) return "warn";
  return "ok";
}

export function classifyPriceAge(ageMs: number): SystemCheckStatus {
  if (!Number.isFinite(ageMs)) return "fail";
  if (ageMs <= PRICE_FRESH_MS) return "ok";
  if (ageMs <= PRICE_STALE_LIMIT_MS) return "warn";
  return "fail";
}

/** No deliveries: info. At least 95% delivered: ok. Otherwise warn (the endpoints are the merchants'). */
export function classifyWebhookSuccess(
  total: number,
  succeeded: number
): { status: SystemCheckStatus; rate: number | null } {
  if (!(total > 0)) return { status: "info", rate: null };
  const rate = Math.min(1, Math.max(0, succeeded / total));
  return { status: rate >= WEBHOOK_SUCCESS_OK_RATE ? "ok" : "warn", rate };
}

export function classifyFailedAdminLogins(count: number): SystemCheckStatus {
  if (!(count > 0)) return "ok";
  return count >= FAILED_ADMIN_LOGINS_WARN ? "warn" : "info";
}

/** Blocks an endpoint may trail the others by: about a minute of blocks, at least 3. */
export function lagWarnBlocks(network: MainnetNetworkKey): number {
  const blockTime = ALL_SUPPORTED_NETWORKS[network].avgBlockTimeSec;
  return Math.max(3, Math.ceil(60 / Math.max(0.1, blockTime)));
}

export function classifyEvmGasBalance(
  balanceWei: bigint,
  normalMin: string,
  lowMin: string
): "Normal" | "Low" | "Empty" {
  if (balanceWei >= parseEther(normalMin)) return "Normal";
  if (balanceWei >= parseEther(lowMin)) return "Low";
  return "Empty";
}

export function deploymentEnvironment(
  env: Readonly<Record<string, string | undefined>>
): DeploymentEnvironment {
  const vercel = (env.VERCEL_ENV || "").trim().toLowerCase();
  if (vercel === "production" || vercel === "preview" || vercel === "development") return vercel;
  return (env.NODE_ENV || "").trim() === "production" ? "production" : "development";
}

// ---------------------------------------------------------------------------
// Formatting
// ---------------------------------------------------------------------------

export function formatInteger(value: number): string {
  return Math.round(Number.isFinite(value) ? value : 0).toLocaleString("en-US");
}

export function plural(count: number, one: string, many: string): string {
  return `${formatInteger(count)} ${count === 1 ? one : many}`;
}

/** "a", "a and b", "a, b and c". */
export function listText(items: readonly string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

export function formatUsd(value: number): string {
  const v = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${v < 0 ? "-" : ""}$${abs}`;
}

/** A coin price: cents from $1, four significant digits below it ($0.1234). */
export function formatPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "$0";
  return value >= 1 ? formatUsd(value) : `$${Number(value.toPrecision(4))}`;
}

export function formatBps(bps: number): string {
  return `${formatInteger(bps)} bps (${(bps / 100).toFixed(2)}%)`;
}

/** "12 s", "5 min", "2 h 5 min", "3 days". */
export function formatSpan(ms: number): string {
  const value = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const seconds = Math.floor(value / 1000);
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 48) {
    const rest = minutes % 60;
    return rest ? `${hours} h ${rest} min` : `${hours} h`;
  }
  return `${Math.floor(hours / 24)} days`;
}

/** "just now", "12 s ago", "5 min ago". */
export function formatAgo(ms: number): string {
  const value = Math.max(0, Number.isFinite(ms) ? ms : 0);
  return value < 5_000 ? "just now" : `${formatSpan(value)} ago`;
}

/** "850 ms", "7.4 s", then minutes and hours. */
export function formatDurationMs(ms: number): string {
  const value = Math.max(0, Number.isFinite(ms) ? ms : 0);
  if (value < 1_000) return `${Math.round(value)} ms`;
  if (value < 60_000) return `${(value / 1000).toFixed(1)} s`;
  return formatSpan(value);
}

/** "2026-11-30 14:05:12 UTC". */
export function formatUtc(value: number | string): string {
  const ms = typeof value === "number" ? value : Date.parse(value);
  if (!Number.isFinite(ms)) return "an unknown time";
  return `${new Date(ms).toISOString().replace("T", " ").slice(0, 19)} UTC`;
}

/** "0x71C7...976F": enough to recognise an address, short enough to read. */
export function shortAddress(address: string | null | undefined): string {
  const clean = (address || "").trim();
  if (clean.length <= 14) return clean;
  return `${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

/** A decimal coin amount with grouped digits and at most `decimals` decimals: "303,337.176103". */
export function formatCoinAmount(amount: string, decimals: number): string {
  const [wholeRaw, fraction = ""] = String(amount).split(".");
  const whole = /^\d+$/.test(wholeRaw) ? BigInt(wholeRaw).toLocaleString("en-US") : wholeRaw;
  const cut = fraction.slice(0, decimals).replace(/0+$/, "");
  return cut ? `${whole}.${cut}` : whole;
}

function parseIsoMs(value: string | null | undefined): number | null {
  const ms = Date.parse((value || "").trim());
  return Number.isFinite(ms) ? ms : null;
}

// ---------------------------------------------------------------------------
// Secrets never reach a row
// ---------------------------------------------------------------------------

/**
 * A URL reduced to its host. The scheme is dropped on purpose, so scrubbing
 * text a second time finds no URL to change (scrubSecrets is idempotent).
 */
function hostOnly(url: string): string {
  try {
    const parsed = new URL(url);
    const hasMore = (parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash;
    return `${parsed.host}${hasMore ? " (path hidden)" : ""}`;
  } catch {
    return "(URL hidden)";
  }
}

/**
 * Removes what could be a secret from text meant for the report: database
 * URLs, the path and query of any URL (provider keys sit there), Telegram bot
 * tokens, API keys with a known prefix, long hex strings and the user name in
 * a database error.
 */
export function scrubSecrets(text: string): string {
  return String(text ?? "")
    .replace(/\b(?:postgres(?:ql)?|mysql|redis|rediss|mongodb(?:\+srv)?):\/\/[^\s"'<>]+/gi, "[database URL hidden]")
    .replace(/\bhttps?:\/\/[^\s"'<>)\]]+/gi, (url) => hostOnly(url))
    .replace(/\b\d{6,12}:[A-Za-z0-9_-]{30,}\b/g, "[token hidden]")
    .replace(/\b(?:pvf_live|pvf_user|whsec|re|sk|rk|pk)_[A-Za-z0-9_-]{16,}\b/g, "[key hidden]")
    .replace(/\b(?:0x)?[A-Fa-f0-9]{64,}\b/g, "[hex hidden]")
    .replace(/\b(user|role|database)\s+"[^"]*"/gi, '$1 "[hidden]"');
}

/** A short, secret-free description of an error. `secrets` are replaced wherever they appear. */
export function sanitizeErrorText(err: unknown, secrets: readonly string[] = []): string {
  let text = "Unknown error";
  if (err instanceof Error) {
    const short = (err as { shortMessage?: unknown }).shortMessage;
    text = typeof short === "string" && short.trim() ? short : err.message;
    const status = (err as { status?: unknown }).status;
    if (typeof status === "number" && !text.includes(String(status))) text += ` (HTTP ${status})`;
  } else if (typeof err === "string") {
    text = err;
  }
  for (const secret of secrets) {
    const clean = (secret || "").trim();
    if (clean.length >= 6) text = text.split(clean).join("[hidden]");
  }
  const cleaned = scrubSecrets(text).replace(/\s+/g, " ").trim();
  return (cleaned || "Unknown error").slice(0, 200);
}

/** Endpoint and setting labels typed by an admin: no URL, bounded length. */
function cleanLabel(label: string | null | undefined, fallback: string): string {
  const clean = scrubSecrets((label || "").trim()).replace(/\s+/g, " ").slice(0, 60);
  return clean || fallback;
}

// ---------------------------------------------------------------------------
// Running checks: each with its own time limit and its own failure
// ---------------------------------------------------------------------------

export interface CheckRow extends CheckOutcome {
  id: string;
  label: string;
}

export interface SystemCheckTask {
  id: string;
  category: SystemCheckCategoryId;
  label: string;
  /** Between CHECK_TIMEOUT_MIN_MS and CHECK_TIMEOUT_MAX_MS for real checks. */
  timeoutMs: number;
  /** Status of the row written when the check throws or runs out of time. */
  failureStatus?: SystemCheckStatus;
  failureFix?: string;
  /** One outcome (one row with the task's id and label), or several rows of its own. */
  run: () => Promise<CheckOutcome | CheckRow[]>;
}

class CheckTimeoutError extends Error {
  readonly timeoutMs: number;
  constructor(timeoutMs: number) {
    super(`Did not finish within ${formatDurationMs(timeoutMs)}.`);
    this.name = "CheckTimeoutError";
    this.timeoutMs = timeoutMs;
  }
}

function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CheckTimeoutError(timeoutMs)), timeoutMs);
  });
  return Promise.race([work, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

const MAX_DETAIL_CHARS = 1_400;
const MAX_FIX_CHARS = 700;

function toResult(
  category: SystemCheckCategoryId,
  row: CheckRow,
  durationMs: number
): SystemCheckResult {
  const fix = row.fix ? scrubSecrets(row.fix).trim().slice(0, MAX_FIX_CHARS) : "";
  return {
    id: row.id,
    category,
    label: row.label,
    status: isSystemCheckStatus(row.status) ? row.status : "fail",
    detail: scrubSecrets(row.detail || "No detail.").trim().slice(0, MAX_DETAIL_CHARS) || "No detail.",
    ...(fix ? { fix } : {}),
    durationMs: Math.max(0, Math.round(durationMs)),
  };
}

function failureRow(task: SystemCheckTask, err: unknown): CheckRow {
  const detail =
    err instanceof CheckTimeoutError
      ? `Did not finish within ${formatDurationMs(err.timeoutMs)}, so this could not be checked.`
      : `Could not be checked: ${sanitizeErrorText(err)}`;
  return {
    id: task.id,
    label: task.label,
    status: task.failureStatus ?? "fail",
    detail,
    ...(task.failureFix ? { fix: task.failureFix } : {}),
  };
}

/**
 * Runs every task at once. A task that throws or passes its time limit
 * becomes one row with its failure status; the others are unaffected. Rows
 * come back in task order.
 */
export async function runSystemCheckTasks(
  tasks: readonly SystemCheckTask[],
  options: { hardDeadlineMs?: number } = {}
): Promise<SystemCheckResult[]> {
  const hardDeadlineMs = Math.max(1, options.hardDeadlineMs ?? SYSTEM_CHECK_HARD_DEADLINE_MS);
  const slots: Array<SystemCheckResult[] | undefined> = new Array(tasks.length);

  const runs = tasks.map(async (task, index) => {
    const started = Date.now();
    let rows: CheckRow[];
    try {
      const outcome = await withTimeout(
        Promise.resolve().then(() => task.run()),
        Math.max(1, task.timeoutMs)
      );
      rows = Array.isArray(outcome) ? outcome : [{ id: task.id, label: task.label, ...outcome }];
      if (rows.length === 0) {
        rows = [{ id: task.id, label: task.label, status: "info", detail: "Nothing to check." }];
      }
    } catch (err) {
      rows = [failureRow(task, err)];
    }
    const durationMs = Date.now() - started;
    slots[index] = rows.map((row) => toResult(task.category, row, durationMs));
  });

  let deadlineTimer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled(runs),
    new Promise<void>((resolve) => {
      deadlineTimer = setTimeout(resolve, hardDeadlineMs);
    }),
  ]);
  if (deadlineTimer) clearTimeout(deadlineTimer);

  return tasks.flatMap(
    (task, index) =>
      slots[index] ?? [
        toResult(
          task.category,
          {
            id: task.id,
            label: task.label,
            status: task.failureStatus ?? "fail",
            detail: `Did not finish before the run's overall limit of ${formatDurationMs(hardDeadlineMs)}.`,
          },
          hardDeadlineMs
        ),
      ]
  );
}

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

const STATUS_TAG: Record<SystemCheckStatus, string> = {
  ok: "OK  ",
  warn: "WARN",
  fail: "FAIL",
  info: "INFO",
};

const STATUS_WORD: Record<SystemCheckStatus, string> = {
  ok: "ok",
  warn: "needs attention",
  fail: "failing",
  info: "information only",
};

const OVERALL_WORD: Record<SystemCheckOverall, string> = {
  ok: "everything checked is working",
  warn: "some checks need attention",
  fail: "some checks failed",
};

export function describeCounts(counts: Record<SystemCheckStatus, number>): string {
  return [
    plural(counts.fail, "failure", "failures"),
    plural(counts.warn, "warning", "warnings"),
    `${formatInteger(counts.ok)} ok`,
    `${formatInteger(counts.info)} for information`,
  ].join(", ");
}

/** The plain-text form of a report, for pasting into a ticket or a chat. */
export function formatSystemCheckText(report: Omit<SystemCheckReport, "text">): string {
  const lines: string[] = [
    "Payvify system check",
    `Started ${formatUtc(report.startedAt)}, took ${formatDurationMs(report.durationMs)}, ${report.environment} deployment.`,
    `Overall: ${OVERALL_WORD[report.overall]} (${describeCounts(report.counts)}).`,
  ];
  for (const category of report.categories) {
    lines.push("", `${category.label}: ${STATUS_WORD[category.status]}`);
    for (const check of category.checks) {
      lines.push(`  [${STATUS_TAG[check.status]}] ${check.label}: ${check.detail}`);
      if (check.fix) lines.push(`         Fix: ${check.fix}`);
    }
  }
  return lines.join("\n");
}

/** Groups rows by category in the fixed category order and adds the counts and the text. */
export function buildSystemCheckReport(params: {
  results: readonly SystemCheckResult[];
  startedAtMs: number;
  finishedAtMs: number;
  environment: DeploymentEnvironment;
}): SystemCheckReport {
  const byCategory = new Map<SystemCheckCategoryId, SystemCheckResult[]>();
  for (const result of params.results) {
    const list = byCategory.get(result.category);
    if (list) list.push(result);
    else byCategory.set(result.category, [result]);
  }
  const categories: SystemCheckCategoryReport[] = SYSTEM_CHECK_CATEGORIES.filter((c) =>
    byCategory.has(c.id)
  ).map((c) => {
    const checks = byCategory.get(c.id) ?? [];
    return {
      id: c.id,
      label: c.label,
      status: worstStatus(checks.map((check) => check.status)),
      counts: countStatuses(checks),
      checks,
    };
  });
  const included = categories.flatMap((c) => c.checks);
  const counts = countStatuses(included);
  const base: Omit<SystemCheckReport, "text"> = {
    version: 1,
    startedAt: new Date(params.startedAtMs).toISOString(),
    generatedAt: new Date(params.finishedAtMs).toISOString(),
    durationMs: Math.max(0, Math.round(params.finishedAtMs - params.startedAtMs)),
    environment: params.environment,
    overall: overallFromCounts(counts),
    counts,
    total: included.length,
    categories,
  };
  return { ...base, text: formatSystemCheckText(base) };
}

// ---------------------------------------------------------------------------
// Evaluations (pure): database
// ---------------------------------------------------------------------------

export function evaluateDbLatency(samplesMs: readonly number[]): CheckOutcome {
  const sorted = samplesMs.filter((v) => Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (sorted.length === 0) return { status: "fail", detail: "No round trip could be measured." };
  const median = sorted[Math.floor(sorted.length / 2)];
  const status = classifyDbLatency(median);
  return {
    status,
    detail: `Median round trip ${formatDurationMs(median)} over ${plural(sorted.length, "query", "queries")} (fastest ${formatDurationMs(sorted[0])}, slowest ${formatDurationMs(sorted[sorted.length - 1])}).`,
    ...(status === "ok"
      ? {}
      : {
          fix: "A slow database slows every page and API call. Check the database provider's dashboard for load and connection limits, and that the database runs in the same region as the app (fra1).",
        }),
  };
}

export function evaluateMarkers(params: {
  schemaKeys: readonly string[];
  bootstrapKeys: readonly string[];
  present: Iterable<string>;
}): CheckOutcome {
  const present = new Set(params.present);
  const missingSchema = params.schemaKeys.filter((key) => !present.has(key));
  const missingBootstrap = params.bootstrapKeys.filter((key) => !present.has(key));
  if (missingSchema.length > 0) {
    return {
      status: "fail",
      detail: `${plural(missingSchema.length, "schema change is", "schema changes are")} not recorded: ${missingSchema.join(", ")}. The next cold start tries again; if this stays, a migration keeps failing and the features that need it break.`,
      fix: 'Look for "[Payvify DB] Schema migration ... failed" in the Vercel function logs and fix its cause.',
    };
  }
  if (missingBootstrap.length > 0) {
    return {
      status: "warn",
      detail: `All ${params.schemaKeys.length} schema changes are recorded, but ${plural(missingBootstrap.length, "setup marker is", "setup markers are")} missing: ${missingBootstrap.join(", ")}. Every cold start runs the full setup again until they are recorded, which slows the first request.`,
      fix: 'Look for "[Payvify DB]" errors (content corrections, bylines, calendar) in the Vercel function logs.',
    };
  }
  return {
    status: "ok",
    detail: `All ${params.schemaKeys.length} schema changes and ${params.bootstrapKeys.length} setup and content markers are recorded.`,
  };
}

export function evaluateTables(params: {
  required: readonly string[];
  optional: readonly string[];
  present: Iterable<string>;
}): CheckOutcome {
  const present = new Set(params.present);
  const missing = params.required.filter((t) => !present.has(t));
  const missingOptional = params.optional.filter((t) => !present.has(t));
  if (missing.length > 0) {
    return {
      status: "fail",
      detail: `${plural(missing.length, "table is", "tables are")} missing: ${missing.join(", ")}.`,
      fix: "The schema setup did not finish. Check the Vercel function logs for database errors at cold start.",
    };
  }
  return {
    status: "ok",
    detail: `All ${params.required.length} tables exist.${
      missingOptional.length ? ` Not created yet (created on first use): ${missingOptional.join(", ")}.` : ""
    }`,
  };
}

const ROW_COUNT_LABELS: Record<string, [string, string]> = {
  users: ["account", "accounts"],
  merchants: ["store", "stores"],
  invoices: ["invoice", "invoices"],
  webhook_logs: ["webhook delivery", "webhook deliveries"],
  fee_ledger: ["fee ledger row", "fee ledger rows"],
  blog_posts: ["article", "articles"],
  guides: ["guide", "guides"],
  rpc_endpoints: ["saved RPC endpoint", "saved RPC endpoints"],
  page_views: ["page view", "page views"],
  security_logs: ["security log row", "security log rows"],
  admin_audit_logs: ["audit log row", "audit log rows"],
};

export function describeRowCounts(
  exact: Readonly<Record<string, number>>,
  estimated: Readonly<Record<string, number>>
): CheckOutcome {
  const label = (table: string, n: number) => {
    const [one, many] = ROW_COUNT_LABELS[table] ?? [table, table];
    return plural(n, one, many);
  };
  const exactParts = Object.entries(exact).map(([table, n]) => label(table, n));
  const estimatedParts = Object.entries(estimated).map(([table, n]) => label(table, n));
  const parts = [exactParts.join(", ")];
  if (estimatedParts.length) parts.push(`about ${estimatedParts.join(", ")} (estimates)`);
  return { status: "info", detail: `${parts.filter(Boolean).join("; ")}.` };
}

// ---------------------------------------------------------------------------
// Evaluations (pure): platform
// ---------------------------------------------------------------------------

export function evaluateRequiredEnv(env: Readonly<Record<string, string | undefined>>): CheckOutcome {
  const strict = (env.NODE_ENV || "").trim() === "production";
  const missing = REQUIRED_ENV_VARS.filter((v) => !(env[v.name] || "").trim());
  const appUrl = (env.NEXT_PUBLIC_APP_URL || "").trim();
  let appUrlNotHttps = false;
  if (appUrl && strict) {
    try {
      appUrlNotHttps = new URL(appUrl).protocol !== "https:";
    } catch {
      appUrlNotHttps = true;
    }
  }
  const names = REQUIRED_ENV_VARS.map((v) => v.name);
  if (missing.length === 0 && !appUrlNotHttps) {
    return { status: "ok", detail: `All ${names.length} are set: ${names.join(", ")}. Only presence is checked; no value is read into the report.` };
  }
  if (!strict) {
    return {
      status: "info",
      detail: `Not set in this development environment: ${missing.map((v) => v.name).join(", ") || "none"}. Development uses built-in fallbacks; production must set all of ${names.join(", ")}.`,
    };
  }
  const status = worstStatus([
    ...missing.map((v) => v.severity),
    ...(appUrlNotHttps ? (["warn"] as const) : []),
  ]);
  const sentences = missing.map((v) => `${v.name} is missing, so ${v.effect}.`);
  if (appUrlNotHttps) sentences.push("NEXT_PUBLIC_APP_URL is set but is not an https:// address.");
  return {
    status,
    detail: sentences.join(" "),
    fix: "Add the missing variables to the Production environment in the Vercel project settings, then redeploy.",
  };
}

export function evaluateTestnetFlag(
  env: Readonly<Record<string, string | undefined>>,
  baseSepoliaInSavedList: boolean
): CheckOutcome {
  // The same rule as testnet.ts: on only when exactly "true" (any case).
  const on = (env.NEXT_PUBLIC_ENABLE_TESTNET ?? "false").toLowerCase() === "true";
  const environment = deploymentEnvironment(env);
  if (on && environment === "production") {
    return {
      status: "fail",
      detail: 'NEXT_PUBLIC_ENABLE_TESTNET is "true" in production. Base Sepolia test invoices can then be settled without a real payment.',
      fix: "Remove NEXT_PUBLIC_ENABLE_TESTNET from the Production environment in Vercel (or set it to false) and redeploy.",
    };
  }
  if (on) {
    return {
      status: "info",
      detail: `The Base Sepolia test network is on in this ${environment} deployment. It must stay off in production.`,
    };
  }
  return {
    status: "ok",
    detail: `Off: Base Sepolia invoices are refused${
      baseSepoliaInSavedList ? ", even though Base Sepolia is still in the saved network list" : ""
    }. Payvify has no testnet; the honest test is a real $1 payment in USDC on Base or Solana.`,
  };
}

export function evaluateMaintenance(runtime: Pick<ResolvedRuntimeConfig, "maintenanceCheckoutPaused" | "maintenanceMessage">): CheckOutcome {
  if (!runtime.maintenanceCheckoutPaused) {
    return { status: "ok", detail: "Not paused: new invoices can be created." };
  }
  const message = runtime.maintenanceMessage.replace(/\s+/g, " ").trim().slice(0, 200);
  return {
    status: "warn",
    detail: `Checkout is paused: new invoices are refused with the message "${message}". Invoices already created are still verified and settled.`,
    fix: "Turn the pause off in Kill-Switches & Fees when the maintenance is over.",
  };
}

export function evaluatePromo(runtime: Pick<ResolvedRuntimeConfig, "promoZeroFee" | "baseFeeBps">): CheckOutcome {
  if (!runtime.promoZeroFee) {
    return { status: "ok", detail: `Off: the platform fee of ${formatBps(runtime.baseFeeBps)} applies.` };
  }
  return {
    status: "warn",
    detail: `On: invoices carry no platform fee (the configured fee is ${formatBps(runtime.baseFeeBps)}), and no fee is added to fee balances.`,
    fix: "Turn the zero-fee promotion off in Kill-Switches & Fees when it ends.",
  };
}

export function evaluateInvoiceLimits(
  runtime: Pick<ResolvedRuntimeConfig, "minInvoiceUsd" | "maxInvoiceUsd" | "railLimits">
): CheckOutcome {
  const own = Object.keys(runtime.railLimits || {}).length;
  return {
    status: "info",
    detail: `Invoices from ${formatUsd(runtime.minInvoiceUsd)} to ${formatUsd(runtime.maxInvoiceUsd)}.${
      own ? ` ${plural(own, "coin has", "coins have")} tighter limits of its own (see each network).` : " No coin has limits of its own."
    } Fee balance payments are not held to the minimum.`,
  };
}

export function evaluateInvoiceWindow(runtime: Pick<ResolvedRuntimeConfig, "invoiceExpiryMinutes">): CheckOutcome {
  return {
    status: "info",
    detail: `Customers have ${plural(runtime.invoiceExpiryMinutes, "minute", "minutes")} to pay an invoice. A payment that arrives shortly after is still found by the payment sweep.`,
  };
}

// ---------------------------------------------------------------------------
// Evaluations (pure): routers
// ---------------------------------------------------------------------------

export interface RouterTokenState {
  symbol: "USDC" | "USDT" | "EURC";
  address: string;
  /** null when the contract could not be asked. */
  whitelisted: boolean | null;
}

export interface RouterSnapshot {
  network: EvmMainnetKey;
  address: string;
  state: "not_set" | "invalid" | "unreadable" | "no_code" | "not_router" | "ok";
  feeBps: number | null;
  treasuryWallet: string | null;
  owner: string | null;
  version: string | null;
  tokens: RouterTokenState[];
  /** Label of the endpoint that answered. */
  endpoint: string | null;
  error: string | null;
}

export function evaluateFeeAgainstRouters(params: {
  configuredFeeBps: number;
  promoZeroFee: boolean;
  routers: ReadonlyArray<{ network: EvmMainnetKey; enabled: boolean; snapshot: RouterSnapshot | null }>;
}): CheckOutcome {
  const admin = `Admin fee: ${formatBps(params.configuredFeeBps)}.`;
  const relevant = params.routers.filter((r) => r.enabled && r.snapshot?.state !== "not_set");
  if (relevant.length === 0) {
    return {
      status: "info",
      detail: `${admin} No router contract is set on an enabled EVM network, so there is nothing to compare.`,
    };
  }
  const parts: string[] = [];
  const mismatched: string[] = [];
  const unreadable: string[] = [];
  for (const r of relevant) {
    const name = networkLabel(r.network);
    const snap = r.snapshot;
    if (!snap || snap.state !== "ok" || snap.feeBps === null) {
      unreadable.push(name);
      parts.push(`${name} not readable`);
      continue;
    }
    parts.push(`${name} ${formatInteger(snap.feeBps)} bps`);
    if (snap.feeBps !== params.configuredFeeBps) mismatched.push(name);
  }
  const off = params.routers.filter((r) => !r.enabled).map((r) => networkLabel(r.network));
  let detail = `${admin} Routers: ${parts.join(", ")}.`;
  if (off.length) detail += ` Not compared because the network is off: ${listText(off)}.`;
  if (params.promoZeroFee) {
    detail += " The zero-fee promotion is on, so invoices carry no fee and do not use the routers until it ends.";
  }
  if (mismatched.length > 0) {
    return {
      status: "warn",
      detail: `${detail} The router on ${listText(mismatched)} charges a different rate: router payments pay the contract's rate, while fees recorded on fee balances use the admin rate.`,
      fix: "Make them equal: change the fee in Kill-Switches & Fees, or call setFeeBps on the router from its owner wallet.",
    };
  }
  if (unreadable.length > 0) {
    return {
      status: "warn",
      detail: `${detail} The fee of ${listText(unreadable)} could not be read, so it was not compared.`,
      fix: `See the Router contract ${unreadable.length === 1 ? "check" : "checks"} of ${listText(unreadable)}.`,
    };
  }
  return { status: "ok", detail: `${detail} Every router charges the admin rate.` };
}

export function evaluateRouter(snapshot: RouterSnapshot, feeWallet: string): CheckOutcome {
  const name = networkLabel(snapshot.network);
  const at = shortAddress(snapshot.address);
  switch (snapshot.state) {
    case "not_set":
      return {
        status: "warn",
        detail: `No router contract is set for ${name}. USDC and USDT invoices there are paid straight to the merchant, and their fee goes on the fee balance.`,
        fix: `Deploy PayvifyRouter on ${name} and save its address in Wallets & Contracts.`,
      };
    case "invalid":
      return {
        status: "fail",
        detail: `The ${name} router address (${at}) is not a valid EVM address, so router payments cannot be made.`,
        fix: "Correct the router address in Wallets & Contracts.",
      };
    case "unreadable":
      return {
        status: "warn",
        detail: `The ${name} router at ${at} could not be read: ${snapshot.error || "no RPC endpoint answered"}.`,
        fix: `Check the ${name} RPC endpoints; the router is read through them.`,
      };
    case "no_code":
      return {
        status: "fail",
        detail: `There is no contract at ${at} on ${name}. A router payment sent there would not reach the merchant.`,
        fix: "Compare the router address in Wallets & Contracts with the deployment.",
      };
    case "not_router":
      return {
        status: "fail",
        detail: `The contract at ${at} on ${name} does not answer like a PayvifyRouter (its fee could not be read).`,
        fix: "Compare the router address in Wallets & Contracts with the deployment.",
      };
    default:
      break;
  }
  const notes: string[] = [];
  const fixes: string[] = [];
  let status: SystemCheckStatus = "ok";
  const walletUsable =
    isValidEvmAddress(feeWallet) &&
    feeWallet.toLowerCase() !== SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase();
  if (
    walletUsable &&
    snapshot.treasuryWallet &&
    snapshot.treasuryWallet.toLowerCase() !== feeWallet.toLowerCase()
  ) {
    status = "warn";
    notes.push(
      `The router sends fees to ${shortAddress(snapshot.treasuryWallet)}, but the ${name} fee wallet setting is ${shortAddress(feeWallet)}: router fees and fee balance payments end up in different wallets.`
    );
    fixes.push(
      "Make them the same: change the fee wallet in Wallets & Contracts, or call setTreasuryWallet on the router from its owner wallet."
    );
  }
  if (snapshot.version === "1") {
    status = "warn";
    notes.push(
      "This is router version 1: a third party can block an invoice, and tokens sent to it by mistake cannot be returned. Version 2 fixes both."
    );
    fixes.push(`Deploy router version 2 on ${name} and save its address in Wallets & Contracts.`);
  }
  const facts = [
    `PayvifyRouter version ${snapshot.version ?? "unknown"} at ${at}`,
    snapshot.feeBps !== null ? `fee ${formatBps(snapshot.feeBps)}` : "fee unknown",
    snapshot.treasuryWallet ? `fees go to ${shortAddress(snapshot.treasuryWallet)}` : "fee wallet unknown",
    snapshot.owner ? `owner ${shortAddress(snapshot.owner)}` : "owner unknown",
  ];
  return {
    status,
    detail: `${facts.join(", ")}.${notes.length ? ` ${notes.join(" ")}` : ""}`,
    ...(fixes.length ? { fix: fixes.join(" ") } : {}),
  };
}

export function evaluateRouterTokens(snapshot: RouterSnapshot, routerInUse: boolean): CheckOutcome {
  const name = networkLabel(snapshot.network);
  if (snapshot.state === "not_set") {
    return { status: "info", detail: "No router is set, so there is no token list to check." };
  }
  if (snapshot.state !== "ok") {
    return { status: "info", detail: "Skipped: the router could not be read (see Router contract)." };
  }
  const word = (t: RouterTokenState) =>
    t.whitelisted === true ? "accepted" : t.whitelisted === false ? "not accepted" : "could not be read";
  const parts = snapshot.tokens.map((t) => `${t.symbol} ${word(t)}`);
  const refusedStable = snapshot.tokens.filter(
    (t) => (t.symbol === "USDC" || t.symbol === "USDT") && t.whitelisted === false
  );
  const refusedEurc = snapshot.tokens.filter((t) => t.symbol === "EURC" && t.whitelisted === false);
  const unknown = snapshot.tokens.filter((t) => t.whitelisted === null);
  const notes: string[] = [];
  const fixes: string[] = [];
  let status: SystemCheckStatus = "ok";
  if (refusedStable.length > 0) {
    status = routerInUse ? "fail" : "warn";
    const symbols = listText(refusedStable.map((t) => t.symbol));
    notes.push(
      routerInUse
        ? `Invoices send ${symbols} through the router without asking it first, so those payments revert.`
        : `Once invoices use the router, ${symbols} payments would revert.`
    );
    fixes.push(
      `Call setTokenWhitelist(token, true) on the ${name} router from its owner wallet for ${refusedStable
        .map((t) => `${t.symbol} (${shortAddress(t.address)})`)
        .join(" and ")}.`
    );
  }
  if (refusedEurc.length > 0) {
    status = worstStatus([status, "warn"]);
    notes.push("EURC invoices are paid straight to the merchant, so their fee goes on the fee balance.");
    fixes.push(
      `To take the EURC fee on-chain, call setTokenWhitelist(${shortAddress(refusedEurc[0].address)}, true) on the router from its owner wallet.`
    );
  }
  if (unknown.length > 0) {
    status = worstStatus([status, "warn"]);
    notes.push(`The list could not be read for ${listText(unknown.map((t) => t.symbol))}.`);
  }
  return {
    status,
    detail: `${parts.join(", ")}.${notes.length ? ` ${notes.join(" ")}` : ""}`,
    ...(fixes.length ? { fix: fixes.join(" ") } : {}),
  };
}

// ---------------------------------------------------------------------------
// Evaluations (pure): networks
// ---------------------------------------------------------------------------

export interface ConfigSnapshot {
  platform: PlatformSettingsRow;
  settings: Record<string, string>;
  runtime: ResolvedRuntimeConfig;
}

export function evaluateNetworkStatus(network: MainnetNetworkKey, runtime: ResolvedRuntimeConfig): CheckOutcome {
  const name = networkLabel(network);
  const coins = ALL_SUPPORTED_NETWORKS[network].supportedCurrencies;
  const disabled = coins.filter((c) => (runtime.disabledRails || []).includes(railKey(network, c)));
  const on = coins.filter((c) => !disabled.includes(c));
  const limits = coins
    .filter((c) => runtime.railLimits?.[railKey(network, c)])
    .map((c) => {
      const { minUsd, maxUsd } = railLimitsInConfig(runtime, network, c);
      return `${c} ${formatUsd(minUsd)} to ${formatUsd(maxUsd)}`;
    });
  const limitText = limits.length ? ` Own limits: ${limits.join("; ")}.` : "";
  const offText = disabled.length ? ` Switched off: ${disabled.join(", ")}.` : "";
  if (!runtime.chainEnabled[network]) {
    return {
      status: "info",
      detail: `Off: no new invoices on ${name}. Invoices already created are still verified.${offText}`,
    };
  }
  if (on.length === 0) {
    return {
      status: "warn",
      detail: `On, but every coin is switched off (${coins.join(", ")}), so ${name} takes no payments.`,
      fix: "Turn a coin back on in Networks & Coins, or turn the network off.",
    };
  }
  return { status: "ok", detail: `On. Coins taken: ${on.join(", ")}.${offText}${limitText}` };
}

function sameAddress(network: MainnetNetworkKey, a: string, b: string): boolean {
  const left = (a || "").trim();
  const right = (b || "").trim();
  if (!left || !right) return false;
  if (isEvmMainnet(network)) return left.toLowerCase() === right.toLowerCase();
  if (/^(bc1|ltc1)/i.test(left) && /^(bc1|ltc1)/i.test(right)) {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

/** Where the effective fee wallet comes from. */
function feeWalletSource(network: MainnetNetworkKey, snapshot: ConfigSnapshot, effective: string): string {
  const saved = isEvmMainnet(network)
    ? String((snapshot.platform as unknown as Record<string, unknown>)[`treasury_${network}`] ?? "")
    : snapshot.settings[`treasury_${network}_address`] || "";
  return sameAddress(network, saved, effective)
    ? "saved in Wallets & Contracts"
    : `from the ${TREASURY_ENV_VARS[network]} environment variable`;
}

function savedButIgnored(network: MainnetNetworkKey, snapshot: ConfigSnapshot, effective: string): boolean {
  if (isEvmMainnet(network)) return false;
  const saved = (snapshot.settings[`treasury_${network}_address`] || "").trim();
  return Boolean(saved) && !sameAddress(network, saved, effective);
}

export function evaluateFeeWallet(network: MainnetNetworkKey, snapshot: ConfigSnapshot): CheckOutcome {
  const name = networkLabel(network);
  const runtime = snapshot.runtime;
  const effective = String(runtime.treasuries[network] || "").trim();
  const ignoredNote = savedButIgnored(network, snapshot, effective)
    ? ` The saved ${name} address is not a valid ${name} address, so it is ignored.`
    : "";

  if (isEvmMainnet(network)) {
    if (!isValidEvmAddress(effective) || effective.toLowerCase() === SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase()) {
      return {
        status: "fail",
        detail: `The ${name} fee wallet is still the seed placeholder (${shortAddress(SEED_PLACEHOLDER_EVM_TREASURY)}), so invoices cannot use the router: USDC and USDT payments go straight to the merchant, their fee goes on the fee balance, and fee balances cannot be paid on ${name}.`,
        fix: `Set the ${name} fee wallet in Wallets & Contracts to the platform's own address.`,
      };
    }
    return {
      status: "ok",
      detail: `${shortAddress(effective)}, ${feeWalletSource(network, snapshot, effective)}. Invoices can use the router, and fee balance payments on ${name} go to it.`,
    };
  }

  if (network === "solana") {
    if (!effective) {
      return {
        status: "warn",
        detail: `Not set: Solana payments carry no fee transfer, so their fee goes on the fee balance, and fee balances cannot be paid on Solana.${ignoredNote}`,
        fix: "Set the Solana fee wallet in Wallets & Contracts.",
      };
    }
    return {
      status: "ok",
      detail: `${shortAddress(effective)}, ${feeWalletSource(network, snapshot, effective)}. Solana payments made at the checkout send the fee to it in the same transaction.${ignoredNote}`,
    };
  }

  if (network === "bitcoin") {
    if (runtime.btcFeeMode === "atomic_multi_output") {
      if (!effective) {
        return {
          status: "warn",
          detail: `The Bitcoin fee mode is split output, but no Bitcoin fee wallet is set, so Bitcoin fees go on the fee balance.${ignoredNote}`,
          fix: "Set the Bitcoin fee wallet in Wallets & Contracts, or switch the fee mode back to direct.",
        };
      }
      return {
        status: "ok",
        detail: `${shortAddress(effective)}, ${feeWalletSource(network, snapshot, effective)}. Split-output mode: a payment with an output to it pays the fee on-chain; a single-output payment settles to the merchant and the fee goes on the fee balance.${ignoredNote}`,
      };
    }
    return {
      status: effective ? "ok" : "info",
      detail: `Bitcoin fees go on the fee balance (direct mode). ${
        effective
          ? `Fee wallet ${shortAddress(effective)}, ${feeWalletSource(network, snapshot, effective)}; it marks the platform's own store, which owes no fee.`
          : "No Bitcoin fee wallet is set; it is optional in direct mode."
      }${ignoredNote}`,
    };
  }

  if (network === "tron") {
    if (!effective) {
      return {
        status: "info",
        detail: `Not set. TRON fees go on the fee balance; with a TRON fee wallet, fee balances can also be paid in USDT on TRON.${ignoredNote}`,
        fix: "Optional: set the TRON fee wallet in Wallets & Contracts.",
      };
    }
    return {
      status: "ok",
      detail: `${shortAddress(effective)}, ${feeWalletSource(network, snapshot, effective)}. TRON fees go on the fee balance, which can be paid to it in USDT.${ignoredNote}`,
    };
  }

  // Litecoin and Dogecoin.
  if (!effective) {
    return {
      status: "info",
      detail: `Not set. Optional: ${name} fees always go on the fee balance; the address only marks the platform's own store, which owes no fee.${ignoredNote}`,
    };
  }
  return {
    status: "ok",
    detail: `${shortAddress(effective)}, ${feeWalletSource(network, snapshot, effective)}. ${name} fees go on the fee balance.${ignoredNote}`,
  };
}

function approximateDuration(seconds: number): string {
  if (seconds < 1) return "under a second";
  return `about ${formatSpan(Math.round(seconds) * 1000)}`;
}

export function evaluateConfirmations(network: MainnetNetworkKey, runtime: ResolvedRuntimeConfig): CheckOutcome {
  const name = networkLabel(network);
  if (network === "tron") {
    return {
      status: "ok",
      detail: "A TRON payment counts once its block is solidified (final), about a minute after it is sent.",
    };
  }
  const config = ALL_SUPPORTED_NETWORKS[network];
  const required = runtime.confirmationsRequired[network];
  const recommended = config.confirmationsRequired;
  const wait = approximateDuration(required * config.avgBlockTimeSec);
  if (required < recommended) {
    return {
      status: "warn",
      detail: `${plural(required, "confirmation", "confirmations")} required (${wait}), fewer than the recommended ${recommended}. A chain reorganisation could undo a payment already marked paid.`,
      fix: `Set ${name} confirmations to at least ${recommended} in Networks & Coins.`,
    };
  }
  return { status: "ok", detail: `${plural(required, "confirmation", "confirmations")} required (${wait}).` };
}

// ---------------------------------------------------------------------------
// RPC endpoints
// ---------------------------------------------------------------------------

export type EndpointKind = "saved" | "setting" | "env" | "public";

export interface ProbeTarget {
  label: string;
  kind: EndpointKind;
  url: string;
  inCooldown: boolean;
}

export interface EndpointProbeResult {
  label: string;
  kind: EndpointKind;
  ok: boolean;
  latencyMs: number | null;
  height: number | null;
  /** Set when the endpoint answers for another chain (EVM chain ID, Solana genesis hash). */
  wrongChain?: string;
  error?: string;
  inCooldown?: boolean;
}

function normalizeUrl(url: string): string {
  return (url || "").trim().replace(/\/+$/, "").toLowerCase();
}

function publicHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return "public endpoint";
  }
}

/**
 * The endpoints one run probes, in the app's own order: every saved endpoint
 * that is switched on, endpoints from saved settings and the environment,
 * then the network's public default. Other public fallbacks are left out.
 * URLs stay in memory; only the labels reach the report.
 */
export function selectProbeTargets(
  network: MainnetNetworkKey,
  candidates: ReadonlyArray<Pick<ResolvedRpcCandidate, "id" | "label" | "url" | "inCooldown">>,
  maxTargets = 6
): ProbeTarget[] {
  const publicUrls = new Set(PUBLIC_RPC_FALLBACKS[network].map(normalizeUrl));
  const own: ProbeTarget[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    const key = normalizeUrl(candidate.url);
    if (!key || seen.has(key)) continue;
    if (candidate.id) {
      seen.add(key);
      own.push({
        label: cleanLabel(candidate.label, "Saved endpoint"),
        kind: "saved",
        url: candidate.url,
        inCooldown: Boolean(candidate.inCooldown),
      });
      continue;
    }
    if (publicUrls.has(key)) continue;
    seen.add(key);
    const envName = /^Env Fallback \(([A-Z0-9_]+)\)/.exec(candidate.label || "")?.[1];
    const settingName = /\(([a-z0-9_]+)\)/.exec(candidate.label || "")?.[1];
    own.push(
      envName
        ? { label: `Environment ${envName}`, kind: "env", url: candidate.url, inCooldown: false }
        : {
            label: settingName ? `Setting ${settingName}` : cleanLabel(candidate.label, "Configured endpoint"),
            kind: "setting",
            url: candidate.url,
            inCooldown: false,
          }
    );
  }
  const order: Record<EndpointKind, number> = { saved: 0, setting: 1, env: 2, public: 3 };
  own.sort((a, b) => order[a.kind] - order[b.kind]);
  const targets = own.slice(0, Math.max(0, maxTargets - 1));
  const publicDefault = PUBLIC_RPC_FALLBACKS[network][0];
  if (publicDefault && !seen.has(normalizeUrl(publicDefault))) {
    targets.push({
      label: `Public default ${publicHost(publicDefault)}`,
      kind: "public",
      url: publicDefault,
      inCooldown: false,
    });
  }
  return targets;
}

export function summarizeEndpointProbes(
  network: MainnetNetworkKey,
  probes: readonly EndpointProbeResult[],
  extra: {
    unusableSaved?: readonly string[];
    disabledSaved?: number;
    /** Set when the configured endpoints could not be loaded, so only the public default was tried. */
    candidatesError?: string | null;
  } = {}
): CheckOutcome {
  const name = networkLabel(network);
  const unit = network === "solana" ? ["slot", "slots"] : ["block", "blocks"];
  const blockTime = ALL_SUPPORTED_NETWORKS[network].avgBlockTimeSec;
  if (probes.length === 0) {
    return {
      status: "fail",
      detail: `No endpoint is known for ${name}.`,
      fix: `Add an endpoint for ${name} on the Multi-RPC Pool tab, or set its API URL in the environment.`,
    };
  }
  const usable = probes.filter((p) => p.ok && !p.wrongChain && p.height !== null);
  const tip = usable.length ? Math.max(...usable.map((p) => p.height as number)) : null;
  const lagLimit = lagWarnBlocks(network);
  const lagOf = (p: EndpointProbeResult) => (tip !== null && p.height !== null ? Math.max(0, tip - p.height) : 0);
  const lagText = (blocks: number) =>
    `${plural(blocks, unit[0], unit[1])} behind (${approximateDuration(blocks * blockTime)})`;

  const describe = (p: EndpointProbeResult): string => {
    const cooldown = p.inCooldown ? ", on cooldown" : "";
    if (!p.ok) return `${p.label}: no answer (${p.error || "unknown error"}${cooldown}).`;
    if (p.wrongChain) return `${p.label}: answers for ${p.wrongChain}${cooldown}.`;
    const lag = lagOf(p);
    return `${p.label}: ${formatDurationMs(p.latencyMs ?? 0)}, ${unit[0]} ${formatInteger(p.height ?? 0)}${
      lag > 0 ? `, ${lagText(lag)}` : ""
    }${cooldown}.`;
  };

  const failed = probes.filter((p) => !p.ok);
  const wrong = probes.filter((p) => p.ok && p.wrongChain);
  const lagging = usable.filter((p) => lagOf(p) > lagLimit);
  const ownProbes = probes.filter((p) => p.kind !== "public");
  const ownUsable = usable.filter((p) => p.kind !== "public");
  const fastest = usable.length ? Math.min(...usable.map((p) => p.latencyMs ?? Number.POSITIVE_INFINITY)) : null;
  const needsDedicated = isEvmMainnet(network) || network === "solana";

  const notes: string[] = [];
  const fixes: string[] = [];
  let status: SystemCheckStatus = "ok";

  if (usable.length === 0) {
    status = "fail";
    notes.push(`No endpoint gave a usable answer, so ${name} payments cannot be verified now.`);
    fixes.push(`Test the ${name} endpoints on the Multi-RPC Pool tab and add one that answers.`);
  }
  if (wrong.length > 0) {
    status = "fail";
    notes.push(
      `${listText(wrong.map((p) => p.label))} ${wrong.length === 1 ? "answers" : "answer"} for another chain; payments checked through ${wrong.length === 1 ? "it" : "them"} are never found.`
    );
    fixes.push("Correct or remove the endpoint that answers for another chain on the Multi-RPC Pool tab.");
  }
  if (usable.length > 0 && needsDedicated && ownUsable.length === 0) {
    status = worstStatus([status, "warn"]);
    notes.push(
      ownProbes.length === 0
        ? "Only the public default is used. It is rate limited and can be withdrawn without notice."
        : "Only the public default answered. It is rate limited and can be withdrawn without notice."
    );
    fixes.push(`Add a dedicated ${name} endpoint (a provider URL with your own key) on the Multi-RPC Pool tab.`);
  }
  if (failed.length > 0 && usable.length > 0) {
    status = worstStatus([status, "warn"]);
    fixes.push(
      `Test ${failed.length === 1 ? "the endpoint that did not answer" : "the endpoints that did not answer"} on the Multi-RPC Pool tab; fix the URL or remove it.`
    );
  }
  if (lagging.length > 0) {
    status = worstStatus([status, "warn"]);
    notes.push(
      `${listText(lagging.map((p) => p.label))} ${lagging.length === 1 ? "is" : "are"} more than ${plural(lagLimit, unit[0], unit[1])} behind the others.`
    );
    fixes.push("Lower the priority of the endpoint that is behind, or switch it off.");
  }
  if (fastest !== null && fastest > RPC_SLOW_MS) {
    status = worstStatus([status, "warn"]);
    notes.push(`Even the fastest endpoint took ${formatDurationMs(fastest)}.`);
  }
  if (extra.candidatesError) {
    status = worstStatus([status, "warn"]);
    notes.push(
      `The configured endpoints could not be loaded (${extra.candidatesError}), so only the public default was tried.`
    );
    fixes.push("See the Database checks: the endpoint list is read from the database.");
  }
  if (extra.unusableSaved && extra.unusableSaved.length > 0) {
    status = worstStatus([status, "warn"]);
    notes.push(
      `${plural(extra.unusableSaved.length, "saved endpoint is", "saved endpoints are")} not used (${extra.unusableSaved.join(", ")}): the URL could not be decrypted, is not an http(s) URL, or repeats another one.`
    );
    fixes.push("Edit or remove the unused endpoint on the Multi-RPC Pool tab.");
  }
  const spread =
    usable.length > 1
      ? ` Largest gap between endpoints: ${(() => {
          const gap = Math.max(...usable.map(lagOf));
          return gap > 0 ? plural(gap, unit[0], unit[1]) : "none";
        })()}.`
      : "";
  const disabledNote = extra.disabledSaved ? ` ${plural(extra.disabledSaved, "saved endpoint is", "saved endpoints are")} switched off.` : "";
  const headline =
    wrong.length > 0
      ? `${usable.length} of ${probes.length} endpoints gave a usable answer.`
      : `${usable.length} of ${probes.length} endpoints answered.`;
  return {
    status,
    detail: `${headline} ${probes.map(describe).join(" ")}${spread}${disabledNote}${
      notes.length ? ` ${notes.join(" ")}` : ""
    }`,
    ...(fixes.length ? { fix: fixes.join(" ") } : {}),
  };
}

// ---------------------------------------------------------------------------
// Evaluations (pure): prices, gas
// ---------------------------------------------------------------------------

export function evaluatePrice(params: {
  coin: PriceQuotedCurrency;
  price: number | null;
  ageMs: number | null;
  error: string | null;
  /** Networks that offer the coin right now; empty when it is not offered. */
  usedOn: readonly string[];
}): CheckOutcome {
  const inUse = params.usedOn.length > 0;
  const use = inUse ? ` Used for ${params.coin} on ${listText([...params.usedOn])}.` : "";
  let outcome: CheckOutcome;
  if (params.price === null) {
    outcome = {
      status: "fail",
      detail: `No live price source answered and no price from the last 10 minutes is held, so new invoices in ${params.coin} are refused.${params.error ? ` (${params.error})` : ""}`,
      fix: "Usually temporary. If it lasts, check that Coinbase, Kraken and CoinGecko are reachable from the server, or add a CoinGecko key in API Vault.",
    };
  } else {
    const age = params.ageMs ?? 0;
    const status = classifyPriceAge(age);
    outcome =
      status === "ok"
        ? { status, detail: `${formatPrice(params.price)}, fetched ${formatAgo(age)}.${use}` }
        : {
            status,
            detail: `${formatPrice(params.price)}, from ${formatAgo(age)}: the live sources did not answer just now, so invoices use this price for up to 10 minutes after it was fetched.${use}`,
            fix: "Usually temporary. If it lasts, check that the price sources are reachable from the server.",
          };
  }
  if (!inUse && outcome.status !== "ok" && outcome.status !== "info") {
    return {
      status: "info",
      detail: `Not offered on any enabled network, so this does not affect invoices now. ${outcome.detail}`,
    };
  }
  if (!inUse && outcome.status === "ok") {
    return { ...outcome, detail: `${outcome.detail} Not offered on any enabled network now.` };
  }
  return outcome;
}

export function evaluateEurUsd(params: { rate: number | null; ageMs: number | null; error: string | null }): CheckOutcome {
  if (params.rate === null) {
    return {
      status: "fail",
      detail: `No EUR/USD rate is available, so invoices stated in euros and EURC payments are refused.${params.error ? ` (${params.error})` : ""}`,
      fix: "Usually temporary. If it lasts, check that Coinbase, Kraken and the ECB rate (frankfurter.app) are reachable from the server.",
    };
  }
  const age = params.ageMs ?? 0;
  const status = classifyPriceAge(age);
  return {
    status,
    detail: `1 EUR = ${params.rate.toFixed(4)} USD, fetched ${formatAgo(age)}. Used for EURC and for invoices stated in euros.`,
    ...(status === "ok" ? {} : { fix: "Usually temporary. If it lasts, check that the rate sources are reachable." }),
  };
}

export function evaluateDisplayRates(result: { currencies: number; fetchedAtMs: number | null } | null, nowMs: number): CheckOutcome {
  if (!result || result.currencies === 0) {
    return {
      status: "warn",
      detail: "No exchange rates for local currencies could be fetched, so the checkout shows amounts in dollars only.",
      fix: "Usually temporary. If it lasts, check that open.er-api.com and Coinbase are reachable from the server.",
    };
  }
  return {
    status: "ok",
    detail: `${plural(result.currencies, "currency", "currencies")} available for showing amounts at the checkout${
      result.fetchedAtMs ? `, fetched ${formatAgo(nowMs - result.fetchedAtMs)}` : ""
    }. Display only: no payment amount is computed from them.`,
  };
}

export function evaluateDeployerGas(params: {
  network: EvmMainnetKey;
  balanceWei: bigint | null;
  error: string | null;
  normalMin: string;
  lowMin: string;
  symbol: string;
}): CheckOutcome {
  const name = networkLabel(params.network);
  if (params.balanceWei === null) {
    return {
      status: "warn",
      detail: `The balance could not be read: ${params.error || "no RPC endpoint answered"}.`,
      fix: `Check the ${name} RPC endpoints.`,
    };
  }
  const level = classifyEvmGasBalance(params.balanceWei, params.normalMin, params.lowMin);
  const amount = `${formatCoinAmount(formatEther(params.balanceWei), 6)} ${params.symbol}`;
  if (level === "Normal") {
    return { status: "ok", detail: `${amount}: enough for contract transactions (normal from ${params.normalMin} ${params.symbol}).` };
  }
  return {
    status: "warn",
    detail: `${amount}: ${level === "Low" ? "low" : "empty"} (normal from ${params.normalMin} ${params.symbol}). Deploying or changing the router on ${name} is paid from this wallet.`,
    fix: `Send ${params.symbol} on ${name} to the deployer wallet before the next contract transaction.`,
  };
}

export function evaluateSolanaGas(params: { lamports: bigint | null; error: string | null }): CheckOutcome {
  if (params.lamports === null) {
    return {
      status: "warn",
      detail: `The balance could not be read: ${params.error || "no Solana endpoint answered"}.`,
      fix: "Check the Solana RPC endpoints.",
    };
  }
  const level = classifySolanaGasLamports(params.lamports);
  const amount = `${formatCoinAmount(formatUnits(params.lamports, 9), 6)} SOL`;
  if (level === "Normal") {
    return { status: "ok", detail: `${amount}: enough for the operator's Solana transactions (normal from ${SOLANA_GAS_NORMAL_MIN_SOL} SOL).` };
  }
  return {
    status: "warn",
    detail: `${amount}: ${level === "Low" ? "low" : "empty"} (normal from ${SOLANA_GAS_NORMAL_MIN_SOL} SOL).`,
    fix: "Send SOL to the Solana gas wallet before the next Solana transaction of your own.",
  };
}

// ---------------------------------------------------------------------------
// Evaluations (pure): background jobs
// ---------------------------------------------------------------------------

export interface CronResultSummary {
  ok: boolean | null;
  /** What the run did, e.g. "2 invoices expired; 14 checked, 1 settled". */
  summary: string;
  errors: string[];
  durationMs: number | null;
  skipped: string | null;
  lowGas: string[];
  truncated: boolean;
}

export function summarizeCronResult(raw: string | null | undefined): CronResultSummary {
  const empty: CronResultSummary = {
    ok: null,
    summary: "",
    errors: [],
    durationMs: null,
    skipped: null,
    lowGas: [],
    truncated: false,
  };
  if (!raw || !raw.trim()) return empty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ...empty, summary: "the recorded result could not be read" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ...empty, summary: "the recorded result could not be read" };
  }
  const r = parsed as Record<string, unknown>;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const obj = (v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  const parts: string[] = [];
  const expired = num(r.expiredInvoices);
  if (expired !== null) parts.push(`${plural(expired, "invoice", "invoices")} expired`);
  const sweep = obj(r.paymentSweep);
  if (sweep) {
    const checked = num(sweep.checked);
    const settled = num(sweep.settled);
    if (checked !== null) parts.push(`${formatInteger(checked)} checked, ${formatInteger(settled ?? 0)} settled`);
  }
  const hooks = obj(r.webhookRetries);
  if (hooks) {
    const attempted = num(hooks.attempted) ?? 0;
    const succeeded = num(hooks.succeeded) ?? 0;
    parts.push(
      attempted > 0
        ? `${plural(attempted, "webhook retry", "webhook retries")}, ${formatInteger(succeeded)} delivered`
        : "no webhook retry due"
    );
  }
  const errors = Array.isArray(r.errors)
    ? r.errors.filter((e): e is string => typeof e === "string").slice(0, 3).map((e) => sanitizeErrorText(e))
    : typeof r.error === "string"
      ? [sanitizeErrorText(r.error)]
      : [];
  const skipped =
    typeof r.skipped === "string" ? r.skipped : typeof r.sweepSkipped === "string" ? r.sweepSkipped : null;
  const lowGas = Array.isArray(r.lowGasWallets)
    ? r.lowGasWallets.filter((e): e is string => typeof e === "string").slice(0, 6).map((e) => scrubSecrets(e).slice(0, 120))
    : [];
  return {
    ok: typeof r.ok === "boolean" ? r.ok : null,
    summary: parts.join("; "),
    errors,
    durationMs: num(r.durationMs),
    skipped: skipped ? scrubSecrets(skipped).slice(0, 160) : null,
    lowGas,
    truncated: r.truncated === true,
  };
}

export function evaluateCronRun(params: {
  kind: "sweep" | "maintenance";
  lastRunAt: string | null | undefined;
  lastResult: string | null | undefined;
  leaseValue?: string | null;
  nowMs: number;
  cronSecretSet: boolean;
  /** NODE_ENV is production: scheduled runs need CRON_SECRET. */
  strictEnv: boolean;
}): CheckOutcome {
  const runMs = parseIsoMs(params.lastRunAt);
  const ageMs = runMs === null ? null : Math.max(0, params.nowMs - runMs);
  const ageStatus = params.kind === "sweep" ? classifySweepAge(ageMs) : classifyMaintenanceAge(ageMs);
  const result = summarizeCronResult(params.lastResult);
  const status = result.ok === false ? worstStatus([ageStatus, "warn"]) : ageStatus;
  const schedule =
    params.kind === "sweep"
      ? "It runs every 15 minutes (the payment-sweep schedule in vercel.json)."
      : "It runs every day at 03:00 UTC (the crons entry in vercel.json).";

  const parts: string[] = [];
  if (runMs === null || ageMs === null) {
    parts.push("No run has been recorded yet.");
  } else {
    parts.push(
      `Last run ${formatAgo(ageMs)} (${formatUtc(runMs)})${
        result.durationMs !== null ? `, took ${formatDurationMs(result.durationMs)}` : ""
      }${result.ok === false ? ", with errors" : ""}.`
    );
    if (result.skipped) parts.push(`It did no work: ${result.skipped}`);
    if (result.summary) parts.push(`Result: ${result.summary}.`);
    if (result.errors.length) parts.push(`Errors: ${result.errors.join("; ")}.`);
    if (result.lowGas.length) parts.push(`Low gas reported: ${result.lowGas.join("; ")}.`);
  }
  if (params.kind === "sweep" && params.leaseValue) {
    const until = parseIsoMs(params.leaseValue.split("|")[0]);
    if (until !== null && until > params.nowMs) parts.push("A sweep is running right now.");
  }
  parts.push(schedule);
  if (params.kind === "sweep" && ageStatus === "fail") {
    parts.push("Until it runs, payments nobody is watching for are not found and failed webhooks are not retried.");
  }

  const fixes: string[] = [];
  if (status === "warn" || status === "fail") {
    if (params.strictEnv && !params.cronSecretSet) {
      fixes.push("CRON_SECRET is not set, so every scheduled run is refused: add it in the Vercel project settings and redeploy.");
    }
    if (ageStatus !== "ok") {
      fixes.push(
        params.kind === "sweep"
          ? "Check the payment-sweep schedule and its recent runs in the Vercel dashboard."
          : "Check the daily cron job and its recent runs in the Vercel dashboard."
      );
    }
    if (result.ok === false) {
      fixes.push(`Read the errors in the function logs of /api/cron/${params.kind}.`);
    }
  }
  return { status, detail: parts.join(" "), ...(fixes.length ? { fix: fixes.join(" ") } : {}) };
}

// ---------------------------------------------------------------------------
// Evaluations (pure): webhooks, invoices, fees
// ---------------------------------------------------------------------------

export function evaluateWebhookQueue(q: {
  waiting: number;
  dueNow: number;
  overdue: number;
  gaveUp: number;
  neverSentWaiting: number;
  neverSentLate: number;
  oldestWaitingAgeMs: number | null;
}): CheckOutcome {
  const gaveUpNote =
    q.gaveUp > 0
      ? ` ${plural(q.gaveUp, "event", "events")} gave up after ${WEBHOOK_MAX_ATTEMPTS} attempts in the last 7 days; the merchant can resend them from the dashboard.`
      : "";
  if (q.overdue > 0 || q.neverSentLate > 0) {
    const reasons: string[] = [];
    if (q.overdue > 0) reasons.push(`${plural(q.overdue, "retry was", "retries were")} due more than 45 minutes ago`);
    if (q.neverSentLate > 0) {
      reasons.push(`${plural(q.neverSentLate, "paid invoice has", "paid invoices have")} had no webhook sent for more than 30 minutes`);
    }
    return {
      status: "warn",
      detail: `${listText(reasons)}: the automatic retries do not seem to run. ${plural(q.waiting, "delivery is", "deliveries are")} waiting in total.${gaveUpNote}`,
      fix: "Check the payment sweep under Background jobs: it makes the retries every 15 minutes.",
    };
  }
  if (q.waiting > 0 || q.neverSentWaiting > 0) {
    const oldest = q.oldestWaitingAgeMs !== null ? ` The oldest failed attempt was ${formatAgo(q.oldestWaitingAgeMs)}.` : "";
    return {
      status: "info",
      detail: `${plural(q.waiting + q.neverSentWaiting, "delivery is", "deliveries are")} waiting for the next automatic attempt (${formatInteger(q.dueNow)} due now); each event gets up to ${WEBHOOK_MAX_ATTEMPTS} attempts in total.${oldest}${gaveUpNote}`,
    };
  }
  return {
    status: q.gaveUp > 0 ? "info" : "ok",
    detail: `No webhook delivery is waiting for a retry.${gaveUpNote}`,
  };
}

function describeHttpStatuses(rows: ReadonlyArray<{ http_status: number; n: number }>): string {
  return rows
    .map((r) => `${r.http_status > 0 ? `HTTP ${r.http_status}` : "no answer"} (${formatInteger(r.n)})`)
    .join(", ");
}

export function evaluateWebhookSuccess(params: {
  windowLabel: string;
  total: number;
  succeeded: number;
  failures: ReadonlyArray<{ http_status: number; n: number }>;
}): CheckOutcome {
  const { status, rate } = classifyWebhookSuccess(params.total, params.succeeded);
  if (rate === null) {
    return { status, detail: `No webhook was sent in the ${params.windowLabel}.` };
  }
  const percent = rate === 1 ? "100%" : `${(rate * 100).toFixed(1)}%`;
  const failures = params.failures.length ? ` Failures: ${describeHttpStatuses(params.failures)}.` : "";
  return {
    status,
    detail: `${percent} of ${plural(params.total, "delivery", "deliveries")} in the ${params.windowLabel} succeeded (${formatInteger(params.succeeded)}).${failures}`,
    ...(status === "ok"
      ? {}
      : {
          fix: "Open the Audit Trail tab to see the failing deliveries. Most failures come from the store's own endpoint (down, slow, or answering an error); the merchant can fix it and resend.",
        }),
  };
}

export function evaluateOpenInvoices(p: {
  open: number;
  pending: number;
  confirming: number;
  oldestOpenAgeMs: number | null;
  overduePending: number;
}): CheckOutcome {
  if (p.open === 0) return { status: "info", detail: "No invoice is open." };
  const oldest = p.oldestOpenAgeMs !== null ? ` The oldest was created ${formatAgo(p.oldestOpenAgeMs)}.` : "";
  const overdue =
    p.overduePending > 0
      ? ` ${plural(p.overduePending, "pending invoice is", "pending invoices are")} past its payment window and not yet expired; the next sweep or page load expires them.`
      : "";
  return {
    status: "info",
    detail: `${formatInteger(p.open)} open: ${formatInteger(p.pending)} pending, ${formatInteger(p.confirming)} confirming.${oldest}${overdue}`,
  };
}

export function evaluateConfirmingInvoices(p: {
  confirming: number;
  stuck: number;
  oldestConfirmingAgeMs: number | null;
}): CheckOutcome {
  if (p.stuck > 0) {
    return {
      status: "warn",
      detail: `${plural(p.stuck, "invoice has", "invoices have")} been confirming for more than 2 hours${
        p.oldestConfirmingAgeMs !== null ? ` (the oldest for ${formatSpan(p.oldestConfirmingAgeMs)})` : ""
      }. Their payment was seen or submitted but never reached the required confirmations.`,
      fix: "Look these invoices up on the Overview tab and check their transactions on the explorer: a dropped or replaced transaction never confirms.",
    };
  }
  return {
    status: "ok",
    detail: `No invoice has been confirming for more than 2 hours (${formatInteger(p.confirming)} confirming now).`,
  };
}

export function evaluatePaidInvoices(p: { paid: number; usd: number }): CheckOutcome {
  if (p.paid === 0) return { status: "info", detail: "No invoice was paid in the last 24 hours." };
  return {
    status: "info",
    detail: `${plural(p.paid, "invoice", "invoices")} paid in the last 24 hours, ${formatUsd(p.usd)} in total (fee balance payments not counted).`,
  };
}

/**
 * Accounts whose fee balance reached their own limit: the platform default
 * (`defaultLimitUsd`), or the limit set on the account's merchant profile.
 */
export function evaluateFeeBalances(p: {
  atLimit: number;
  owing: number;
  outstandingUsd: number;
  /** The platform default limit; $5 when not given. */
  defaultLimitUsd?: number;
  /** Accounts with a limit of their own. */
  customLimits?: number;
}): CheckOutcome {
  const defaultLimit = formatUsd(
    typeof p.defaultLimitUsd === "number" && Number.isFinite(p.defaultLimitUsd) ? p.defaultLimitUsd : FEE_BALANCE_LIMIT_USD
  );
  const custom = Math.max(0, Number(p.customLimits) || 0);
  const limits =
    custom > 0
      ? `The limit is ${defaultLimit} by default; ${plural(custom, "account has", "accounts have")} a limit of ${custom === 1 ? "its" : "their"} own.`
      : `The limit is ${defaultLimit} for every account.`;
  const owing =
    p.owing > 0
      ? `${plural(p.owing, "account owes", "accounts owe")} ${formatUsd(p.outstandingUsd)} in total.`
      : "No account owes a fee.";
  if (p.atLimit > 0) {
    const one = p.atLimit === 1;
    return {
      status: "warn",
      detail: `${plural(p.atLimit, "account has", "accounts have")} reached ${one ? "its" : "their"} fee balance limit, so ${
        one ? "its" : "their"
      } Bitcoin, Litecoin, Dogecoin, TRON, native-coin and direct-transfer payments are paused until ${
        one ? "it pays" : "they pay"
      }. ${owing} ${limits}`,
      fix: "See Fees not taken on-chain on the Wallets & Contracts tab. An account's own limit is set on its merchant profile.",
    };
  }
  return { status: "ok", detail: `No account has reached its fee balance limit. ${owing} ${limits}` };
}

/**
 * The platform default fee balance limit as saved (system_settings
 * fee_balance_limit_usd, "" when never set) against the one the runtime uses,
 * and the accounts with a limit of their own. A saved value the runtime
 * cannot use is flagged: the default then applies without anyone noticing.
 * Public pages, docs and guides quote the value in force through the
 * {{fee_limit}} token (settings-text.ts), so the report says so at any value.
 */
export function evaluateFeeBalanceLimitSetting(p: {
  saved: string;
  effectiveUsd: number;
  custom: { count: number; lowestUsd: number | null; highestUsd: number | null };
}): CheckOutcome {
  const saved = String(p.saved ?? "").trim();
  const effective = formatUsd(p.effectiveUsd);
  const count = Math.max(0, Number(p.custom.count) || 0);
  let customText = " No account has a limit of its own.";
  if (count > 0) {
    const { lowestUsd, highestUsd } = p.custom;
    const range =
      lowestUsd === null || highestUsd === null
        ? ""
        : lowestUsd === highestUsd
          ? ` (${formatUsd(lowestUsd)})`
          : ` (from ${formatUsd(lowestUsd)} to ${formatUsd(highestUsd)})`;
    customText = ` ${plural(count, "account has", "accounts have")} a limit of ${count === 1 ? "its" : "their"} own${range}, set on the merchant profile.`;
  }
  // The same rule as the Kill-Switches & Fees form, which then saves the field even unchanged.
  if (feeLimitSettingIsUnusable(saved, p.effectiveUsd)) {
    return {
      status: "warn",
      detail: `The saved platform default "${saved.slice(0, 20)}" is not a limit from $1 to $100,000 in dollars and cents, so ${effective} applies.${customText}`,
      fix: "Enter the limit you want in Kill-Switches & Fees and save it; that replaces the saved value.",
    };
  }
  const source = saved ? "set in Kill-Switches & Fees" : "the built-in default";
  return {
    status: "info",
    detail: `Platform default ${effective} (${source}): rails whose fee goes on the balance pause for an account when it owes this much.${customText} Public pages, docs and guides show this value.`,
  };
}

export function evaluateFeePaymentOptions(
  options: ReadonlyArray<{ network: string; currencies: readonly string[] }>
): CheckOutcome {
  if (options.length === 0) {
    return {
      status: "fail",
      detail: "A merchant who reaches their fee balance limit cannot pay the balance: no enabled network has a valid fee wallet with an enabled stablecoin.",
      fix: "Set a fee wallet on Base, Polygon, Arbitrum, BNB Chain, Solana or TRON in Wallets & Contracts, and keep its USDC or USDT on.",
    };
  }
  const names = options.map((o) => {
    const label = isMainnetNetwork(o.network) ? networkLabel(o.network) : o.network;
    return `${label} (${o.currencies.join(", ")})`;
  });
  return { status: "ok", detail: `Fee balances can be paid on ${listText(names)}.` };
}

// ---------------------------------------------------------------------------
// Evaluations (pure): notifications, security, content, plugins
// ---------------------------------------------------------------------------

export type SecretSource = "vault" | "env" | "none";

/** Where a vault secret comes from, and whether a saved copy cannot be decrypted. */
export function secretSource(
  settings: Readonly<Record<string, string>>,
  dbKey: string,
  envKeys: readonly string[],
  env: Readonly<Record<string, string | undefined>>
): { source: SecretSource; undecryptable: boolean; envName: string | null } {
  const raw = (settings[dbKey] || "").trim();
  const decrypted = raw ? decryptStoredSecret(raw) : "";
  const envName = envKeys.find((k) => (env[k] || "").trim()) ?? null;
  if (decrypted) return { source: "vault", undecryptable: false, envName };
  return { source: envName ? "env" : "none", undecryptable: Boolean(raw), envName };
}

function sourceText(s: { source: SecretSource; envName: string | null }): string {
  return s.source === "vault" ? "saved in API Vault" : `from the ${s.envName ?? "environment"} environment variable`;
}

const UNDECRYPTABLE_NOTE =
  " A copy saved in API Vault cannot be decrypted (was MASTER_ENCRYPTION_KEY changed?); save the key again.";

export function evaluateEmailKey(params: {
  configured: boolean;
  source: { source: SecretSource; undecryptable: boolean; envName: string | null };
  fromAddress: string;
}): CheckOutcome {
  const note = params.source.undecryptable ? UNDECRYPTABLE_NOTE : "";
  if (!params.configured) {
    return {
      status: "warn",
      detail: `No Resend API key is set, so no email is sent (welcome emails, replies from the inbox).${note}`,
      fix: "Add the Resend API key in API Vault.",
    };
  }
  const from = params.fromAddress.replace(/\s+/g, " ").trim().slice(0, 120);
  return {
    status: params.source.undecryptable ? "warn" : "ok",
    detail: `A Resend API key is set (${sourceText(params.source)}). Emails are sent from ${from}.${note}`,
    ...(params.source.undecryptable ? { fix: "Save the Resend API key again in API Vault." } : {}),
  };
}

export function evaluateTelegramBot(params: {
  configured: boolean;
  source: { source: SecretSource; undecryptable: boolean; envName: string | null };
}): CheckOutcome {
  const note = params.source.undecryptable ? UNDECRYPTABLE_NOTE : "";
  if (!params.configured) {
    return {
      status: "warn",
      detail: `No Telegram bot token is set: no operator alerts, no merchant notifications and no Telegram sign-in codes.${note}`,
      fix: "Add the Telegram bot token in API Vault.",
    };
  }
  return {
    status: params.source.undecryptable ? "warn" : "ok",
    detail: `A Telegram bot token is set (${sourceText(params.source)}). It carries operator alerts, merchant notifications and sign-in codes.${note}`,
    ...(params.source.undecryptable ? { fix: "Save the Telegram bot token again in API Vault." } : {}),
  };
}

export function evaluateAdminChat(params: { chatId: string; fromEnv: boolean; botConfigured: boolean }): CheckOutcome {
  if (!params.chatId.trim()) {
    return {
      status: "warn",
      detail: "No admin Telegram chat is linked (system setting telegram_admin_chat_id), so operator alerts such as admin sign-ins, large payments, RPC failover and low gas have nowhere to go.",
      // Worded exactly as specified for this check.
      fix: "Link your Telegram chat in API Vault",
    };
  }
  if (!params.botConfigured) {
    return {
      status: "warn",
      detail: "An admin chat is linked, but there is no Telegram bot token, so nothing can be sent to it.",
      fix: "Add the Telegram bot token in API Vault.",
    };
  }
  return {
    status: "ok",
    detail: `An admin chat is linked${params.fromEnv ? " (from the TELEGRAM_ADMIN_CHAT_ID environment variable)" : ""}; operator alerts are sent there.`,
  };
}

export function describeAlertSwitches(
  alerts: ResolvedRuntimeConfig["alerts"],
  deliverable: boolean
): CheckOutcome {
  const entries: Array<[boolean, string]> = [
    [alerts.adminLogin, "admin sign-ins"],
    [alerts.newMerchant, "new merchants"],
    [alerts.largeInvoicePaid, `payments over ${formatUsd(alerts.largeInvoiceThresholdUsd)}`],
    [alerts.rpcFailover, "RPC failover"],
    [alerts.contactForm, "contact form messages"],
    [alerts.paymentConfirmed, "every confirmed payment"],
    [alerts.lowGas, "low gas"],
    [alerts.securityAlerts, "security events (payout wallet changes, new sign-in locations)"],
  ];
  const on = entries.filter(([enabled]) => enabled).map(([, label]) => label);
  const off = entries.filter(([enabled]) => !enabled).map(([, label]) => label);
  return {
    status: "info",
    detail: `On: ${on.length ? listText(on) : "none"}. Off: ${off.length ? listText(off) : "none"}.${
      deliverable ? "" : " They are not delivered until a bot token and an admin chat are set."
    }`,
  };
}

export function evaluateAdminTwoFactor(
  row: {
    two_fa_enabled: number | string | null;
    active_mode: string | null;
    totp_enabled: number | string | null;
    unused_codes: number | string | null;
    total_codes: number | string | null;
  } | null
): CheckOutcome {
  if (!row) {
    return { status: "warn", detail: "Your account could not be found, so its two-factor sign-in could not be checked." };
  }
  const mode = (row.active_mode || "none").trim();
  const legacyTelegram = Number(row.two_fa_enabled) === 1;
  const totp = Number(row.totp_enabled) === 1 && (mode === "totp" || mode === "both");
  const telegram = mode === "telegram" || mode === "both" || (legacyTelegram && mode === "none");
  const unused = Number(row.unused_codes ?? 0);
  const total = Number(row.total_codes ?? 0);
  if (!totp && !telegram) {
    return {
      status: "warn",
      detail: "Off: your super admin account signs in with a password and personal key only.",
      fix: "Turn on an authenticator app in Security & 2FA, and keep the recovery codes offline.",
    };
  }
  const methods = listText([...(totp ? ["an authenticator app"] : []), ...(telegram ? ["Telegram codes"] : [])]);
  if (totp && unused === 0) {
    return {
      status: "warn",
      detail: `On (${methods}), but no unused recovery code is left: losing the phone would lock you out.`,
      fix: "Create new recovery codes in Security & 2FA.",
    };
  }
  return {
    status: "ok",
    detail: `On: ${methods}.${total > 0 ? ` ${formatInteger(unused)} of ${formatInteger(total)} recovery codes unused.` : ""}`,
  };
}

export function evaluateSuperAdmins(p: { total: number; withTwoFa: number }): CheckOutcome {
  if (p.total === 0) {
    return { status: "warn", detail: "No active super admin account was found." };
  }
  const without = Math.max(0, p.total - p.withTwoFa);
  if (without > 0) {
    return {
      status: "warn",
      detail: `${plural(p.total, "active super admin account", "active super admin accounts")}; ${plural(without, "has", "have")} no two-factor sign-in.`,
      fix: "Ask every super admin to turn on two-factor sign-in in Security & 2FA, or remove the role from accounts that do not need it.",
    };
  }
  return {
    status: "ok",
    detail: `${plural(p.total, "active super admin account", "active super admin accounts")}, ${p.total === 1 ? "with" : "all with"} two-factor sign-in.`,
  };
}

export function evaluateFailedAdminLogins(p: {
  password: number;
  twoFa: number;
  pin: number;
  unlockTwoFa: number;
}): CheckOutcome {
  const total = p.password + p.twoFa + p.pin + p.unlockTwoFa;
  const status = classifyFailedAdminLogins(total);
  if (total === 0) return { status, detail: "None in the last 24 hours." };
  const parts: string[] = [];
  if (p.password) parts.push(plural(p.password, "wrong password or personal key", "wrong passwords or personal keys"));
  if (p.twoFa) parts.push(plural(p.twoFa, "wrong two-factor code at sign-in", "wrong two-factor codes at sign-in"));
  if (p.pin) parts.push(plural(p.pin, "wrong master PIN", "wrong master PINs"));
  if (p.unlockTwoFa) parts.push(plural(p.unlockTwoFa, "wrong code at console unlock", "wrong codes at console unlock"));
  return {
    status,
    detail: `${formatInteger(total)} in the last 24 hours on super admin accounts: ${listText(parts)}.`,
    ...(status === "warn"
      ? {
          fix: "If these were not you, someone may be guessing: review the Security log on the Overview tab, and change the password, personal key and master PIN.",
        }
      : {}),
  };
}

export function evaluateScheduledContent(
  p: {
    postsWaiting: number;
    postsNext: string | null;
    guidesWaiting: number;
    guidesNext: string | null;
    undated: number;
  },
  nowMs: number
): CheckOutcome {
  const next = (iso: string | null) => {
    const ms = parseIsoMs(iso);
    return ms === null ? "" : `, next ${formatUtc(ms).slice(0, 10)} (in ${formatSpan(ms - nowMs)})`;
  };
  const posts = p.postsWaiting
    ? `${plural(p.postsWaiting, "article", "articles")} waiting${next(p.postsNext)}`
    : "no article waiting";
  const guides = p.guidesWaiting
    ? `${plural(p.guidesWaiting, "guide", "guides")} waiting${next(p.guidesNext)}`
    : "no guide waiting";
  const detail = `${posts[0].toUpperCase()}${posts.slice(1)}; ${guides}. Each goes live by itself at its date.`;
  if (p.undated > 0) {
    return {
      status: "warn",
      detail: `${detail} ${plural(p.undated, "scheduled item has", "scheduled items have")} no date, so ${p.undated === 1 ? "it never goes" : "they never go"} live.`,
      fix: "Give the undated items a date, or publish them, in Blog & Guides CMS.",
    };
  }
  return { status: "info", detail };
}

export function evaluatePublishedContent(p: {
  postsLive: number;
  guidesLive: number;
  postsDraft: number;
  guidesDraft: number;
}): CheckOutcome {
  const drafts = p.postsDraft + p.guidesDraft;
  return {
    status: "info",
    detail: `${plural(p.postsLive, "article", "articles")} and ${plural(p.guidesLive, "guide", "guides")} are live.${
      drafts ? ` Drafts: ${formatInteger(p.postsDraft)} articles, ${formatInteger(p.guidesDraft)} guides.` : ""
    }`,
  };
}

export function evaluatePluginReleases(releases: readonly PluginRelease[]): CheckOutcome {
  if (releases.length === 0) {
    return {
      status: "info",
      detail: "No plugin release is listed in the manifest (src/lib/integrations/plugin-manifest.ts, written by npm run build:plugins).",
    };
  }
  const list = releases.map((r) => `${r.platform} ${r.version} (${r.releasedAt}, ${formatInteger(Math.round(r.sizeBytes / 1024))} KB)`);
  return { status: "ok", detail: `${plural(releases.length, "release", "releases")}: ${list.join("; ")}.` };
}

// ---------------------------------------------------------------------------
// Database access: read-only transactions only
// ---------------------------------------------------------------------------

type ReadQuery = <T extends QueryResultRow>(sql: string, params?: unknown[]) => Promise<T[]>;

/**
 * Runs `work` in its own `BEGIN READ ONLY` transaction with a statement
 * timeout, a lock timeout and an idle timeout, then rolls back. Any write
 * would be refused by the database. Never call it from inside another
 * `readOnly` callback: holding one pool connection while waiting for another
 * can run the small pool dry.
 */
async function readOnly<T>(work: (q: ReadQuery) => Promise<T>, statementTimeoutMs = 5_000): Promise<T> {
  const timeout = Math.round(Math.min(20_000, Math.max(500, statementTimeoutMs)));
  const client = await getPool().connect();
  let reusable = true;
  try {
    await client.query(
      `BEGIN READ ONLY; SET LOCAL statement_timeout = ${timeout}; SET LOCAL lock_timeout = 2000; SET LOCAL idle_in_transaction_session_timeout = ${timeout + 15_000}`
    );
    const q: ReadQuery = async <R extends QueryResultRow>(sql: string, params: unknown[] = []) =>
      (await client.query<R>(sql, params)).rows;
    return await work(q);
  } finally {
    try {
      await client.query("ROLLBACK");
    } catch {
      reusable = false;
    }
    client.release(reusable ? undefined : true);
  }
}

const EXISTING_TABLES_SQL = `SELECT c.relname
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname = ANY($1::text[])`;

/** Counted exactly; these stay small. */
const EXACT_COUNT_TABLES = [
  "users",
  "merchants",
  "invoices",
  "webhook_logs",
  "fee_ledger",
  "blog_posts",
  "guides",
  "rpc_endpoints",
] as const;
/** Estimated from the planner's statistics; these can grow large. */
const ESTIMATED_COUNT_TABLES = ["page_views", "security_logs", "admin_audit_logs"] as const;

async function loadConfigSnapshot(): Promise<ConfigSnapshot> {
  return readOnly(async (q) => {
    const platformRows = await q<PlatformSettingsRow>("SELECT * FROM platform_settings WHERE id = 1");
    const settingRows = await q<{ key: string; value: string }>("SELECT key, value FROM system_settings");
    const row = platformRows[0];
    if (!row) throw new Error("The platform_settings row is missing.");
    const platform: PlatformSettingsRow = {
      ...row,
      id: Number(row.id),
      fee_percent: Number(row.fee_percent),
      promo_zero_fee: Number(row.promo_zero_fee),
    };
    const settings: Record<string, string> = {};
    for (const setting of settingRows) settings[setting.key] = String(setting.value ?? "");
    return { platform, settings, runtime: buildResolvedConfig(platform, settings) };
  }, 6_000);
}

interface EndpointRowMeta {
  id: string;
  chain_key: string;
  label: string;
  is_enabled: number | string;
}

// ---------------------------------------------------------------------------
// Chain access: direct probes, nothing recorded
// ---------------------------------------------------------------------------

const ROUTER_READ_ABI = parseAbi([
  "function feeBps() view returns (uint256)",
  "function treasuryWallet() view returns (address)",
  "function owner() view returns (address)",
  "function VERSION() view returns (string)",
  "function whitelistedTokens(address) view returns (bool)",
]);

function evmClient(network: EvmMainnetKey, url: string, timeoutMs: number) {
  return createPublicClient({
    chain: SUPPORTED_EVM_NETWORKS[network].viemChain,
    transport: http(url, { timeout: timeoutMs, retryCount: 0 }),
  });
}

function isAbortError(err: unknown): boolean {
  const name = (err as { name?: unknown } | null)?.name;
  return name === "TimeoutError" || name === "AbortError" || err instanceof CheckTimeoutError;
}

/** A failure to reach the endpoint, as opposed to an answer from the contract. */
function isTransportError(err: unknown): boolean {
  if (isAbortError(err)) return true;
  if (err instanceof BaseError) {
    return Boolean(err.walk((e) => e instanceof HttpRequestError || e instanceof TimeoutError));
  }
  return false;
}

async function solanaRpc<T>(url: string, method: string, params: unknown[], timeoutMs: number): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const body = (await res.json()) as { result?: T; error?: { message?: string } };
  if (body.error) throw new Error(body.error.message || `${method} failed`);
  if (body.result === undefined) throw new Error(`${method} returned no result`);
  return body.result;
}

async function fetchTronTip(baseUrl: string, apiKey: string, timeoutMs: number): Promise<bigint> {
  const post = async (path: string, body: string) => {
    const url = `${baseUrl}${path}`;
    const res = await fetch(url, {
      method: "POST",
      headers: tronApiHeaders(url, apiKey, { "Content-Type": "application/json", Accept: "application/json" }),
      body,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseTipHeightResponse("tron", await res.json());
  };
  try {
    // The block header only (about 500 bytes); getnowblock returns every
    // transaction of the block (hundreds of kilobytes).
    return await post("/wallet/getblock", JSON.stringify({ detail: false }));
  } catch (err) {
    if (isAbortError(err)) throw err;
    return await post("/wallet/getnowblock", "{}");
  }
}

/** The chain tip as one endpoint reports it, and whether it is the expected chain. */
async function probeTip(
  network: MainnetNetworkKey,
  url: string,
  tronApiKey: string
): Promise<{ height: number; wrongChain?: string }> {
  if (isEvmMainnet(network)) {
    const client = evmClient(network, url, PROBE_TIMEOUT_MS);
    const [chainId, block] = await Promise.all([client.getChainId(), client.getBlockNumber({ cacheTime: 0 })]);
    const expected = SUPPORTED_EVM_NETWORKS[network].chainId;
    return {
      height: Number(block),
      ...(chainId === expected ? {} : { wrongChain: `chain ID ${chainId} instead of ${expected}` }),
    };
  }
  if (network === "solana") {
    const [slot, genesis] = await Promise.all([
      solanaRpc<number>(url, "getSlot", [{ commitment: "confirmed" }], PROBE_TIMEOUT_MS),
      solanaRpc<string>(url, "getGenesisHash", [], PROBE_TIMEOUT_MS),
    ]);
    if (typeof slot !== "number" || !Number.isFinite(slot) || slot <= 0) throw new Error("Invalid getSlot answer");
    return {
      height: slot,
      ...(genesis === SOLANA_MAINNET_GENESIS_HASH ? {} : { wrongChain: "a Solana cluster other than mainnet-beta" }),
    };
  }
  const base = url.trim().replace(/\/+$/, "");
  if (network === "tron") return { height: Number(await fetchTronTip(base, tronApiKey, PROBE_TIMEOUT_MS)) };
  if (network === "dogecoin") {
    const res = await fetch(`${base}/network`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return { height: Number(parseTipHeightResponse("dogecoin", await res.json())) };
  }
  // Bitcoin and Litecoin: Esplora.
  const res = await fetch(`${base}/blocks/tip/height`, {
    headers: { Accept: "text/plain, application/json" },
    signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return { height: Number(parseTipHeightResponse(network, await res.text())) };
}

/** Probes one endpoint: its tip, latency and chain. Never throws; never records anything. */
export async function probeRpcEndpoint(
  network: MainnetNetworkKey,
  target: ProbeTarget,
  tronApiKey: string
): Promise<EndpointProbeResult> {
  const started = performance.now();
  try {
    const tip = await withTimeout(probeTip(network, target.url, tronApiKey), PROBE_TIMEOUT_MS + 500);
    return {
      label: target.label,
      kind: target.kind,
      inCooldown: target.inCooldown,
      ok: true,
      latencyMs: Math.round(performance.now() - started),
      height: tip.height,
      ...(tip.wrongChain ? { wrongChain: tip.wrongChain } : {}),
    };
  } catch (err) {
    return {
      label: target.label,
      kind: target.kind,
      inCooldown: target.inCooldown,
      ok: false,
      latencyMs: null,
      height: null,
      error: isAbortError(err) ? "timed out" : sanitizeErrorText(err, [target.url, tronApiKey]),
    };
  }
}

/** Tries the network's endpoints in order until one answers, within `budgetMs`. */
async function withEndpoints<T>(
  targets: readonly ProbeTarget[],
  budgetMs: number,
  attempt: (target: ProbeTarget, timeoutMs: number) => Promise<T>
): Promise<T> {
  const deadline = Date.now() + budgetMs;
  let lastError = "no endpoint is available";
  for (const target of targets.slice(0, 3)) {
    const remaining = deadline - Date.now();
    if (remaining < 800) break;
    const timeoutMs = Math.min(4_000, remaining);
    try {
      return await withTimeout(attempt(target, timeoutMs), timeoutMs + 200);
    } catch (err) {
      lastError = isAbortError(err) ? `${target.label} timed out` : `${target.label}: ${sanitizeErrorText(err, [target.url])}`;
    }
  }
  throw new Error(lastError);
}

function routerTokenList(network: EvmMainnetKey): Array<{ symbol: RouterTokenState["symbol"]; address: string }> {
  const tokens: Array<{ symbol: RouterTokenState["symbol"]; address: string }> = [
    { symbol: "USDC", address: SUPPORTED_EVM_NETWORKS[network].tokens.USDC.address },
    { symbol: "USDT", address: SUPPORTED_EVM_NETWORKS[network].tokens.USDT.address },
  ];
  const eurc = ALL_SUPPORTED_NETWORKS[network].assets.EURC;
  if (eurc && isValidEvmAddress(eurc.address)) tokens.push({ symbol: "EURC", address: eurc.address });
  return tokens;
}

/** The network's endpoints in the app's order; the public default alone when the list cannot be loaded. */
async function readTargets(ctx: SystemCheckContext, network: MainnetNetworkKey): Promise<ProbeTarget[]> {
  try {
    return selectProbeTargets(network, await ctx.candidates(network));
  } catch {
    return selectProbeTargets(network, []);
  }
}

/**
 * Reads a router contract directly (code, fee, fee wallet, owner, version and
 * token list) through the network's endpoints in order. Throws only when the
 * configuration itself cannot be read.
 */
export async function readRouterSnapshot(ctx: SystemCheckContext, network: EvmMainnetKey): Promise<RouterSnapshot> {
  const { runtime } = await ctx.snapshot();
  const address = String(runtime.routers[network] || "").trim();
  const tokens = routerTokenList(network);
  const base: RouterSnapshot = {
    network,
    address,
    state: "not_set",
    feeBps: null,
    treasuryWallet: null,
    owner: null,
    version: null,
    tokens: tokens.map((t) => ({ ...t, whitelisted: null })),
    endpoint: null,
    error: null,
  };
  if (!address) return base;
  if (!isValidEvmAddress(address)) return { ...base, state: "invalid" };

  const targets = await readTargets(ctx, network);
  const deadline = Date.now() + ROUTER_READ_BUDGET_MS;
  let lastError = "no RPC endpoint is available";
  for (const target of targets.slice(0, 3)) {
    const remaining = deadline - Date.now();
    if (remaining < 800) break;
    const attemptMs = Math.min(4_000, remaining);
    const client = evmClient(network, target.url, attemptMs);
    let code: string | undefined;
    try {
      code = await withTimeout(client.getCode({ address: address as Address }), attemptMs + 200);
    } catch (err) {
      lastError = isAbortError(err) ? `${target.label} timed out` : `${target.label}: ${sanitizeErrorText(err, [target.url])}`;
      continue;
    }
    if (!code || code === "0x") return { ...base, state: "no_code", endpoint: target.label };

    const readMs = Math.max(800, Math.min(4_000, deadline - Date.now()));
    const settle = <T>(p: Promise<T>) =>
      withTimeout(p, readMs).then(
        (value) => ({ ok: true as const, value }),
        (error: unknown) => ({ ok: false as const, error })
      );
    const contract = { address: address as Address, abi: ROUTER_READ_ABI };
    const [[fee, treasury, owner, version], listed] = await Promise.all([
      Promise.all([
        settle(client.readContract({ ...contract, functionName: "feeBps" })),
        settle(client.readContract({ ...contract, functionName: "treasuryWallet" })),
        settle(client.readContract({ ...contract, functionName: "owner" })),
        settle(client.readContract({ ...contract, functionName: "VERSION" })),
      ]),
      Promise.all(
        tokens.map((t) =>
          settle(client.readContract({ ...contract, functionName: "whitelistedTokens", args: [t.address as Address] }))
        )
      ),
    ]);

    if (!fee.ok) {
      if (isTransportError(fee.error)) {
        lastError = `${target.label}: ${isAbortError(fee.error) ? "timed out" : sanitizeErrorText(fee.error, [target.url])}`;
        continue;
      }
      return { ...base, state: "not_router", endpoint: target.label };
    }
    const feeBps = Number(fee.value);
    if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 500) {
      return { ...base, state: "not_router", endpoint: target.label };
    }
    return {
      ...base,
      state: "ok",
      feeBps,
      treasuryWallet: treasury.ok ? String(treasury.value) : null,
      owner: owner.ok ? String(owner.value) : null,
      // The first deployment has no VERSION(): the call reverts, which means version 1.
      version: version.ok
        ? String(version.value).slice(0, 8) || "1"
        : isTransportError(version.error)
          ? null
          : "1",
      tokens: tokens.map((t, i) => ({
        ...t,
        whitelisted: listed[i].ok ? Boolean((listed[i] as { ok: true; value: boolean }).value) : null,
      })),
      endpoint: target.label,
    };
  }
  return { ...base, state: "unreadable", error: lastError };
}

// ---------------------------------------------------------------------------
// The checks
// ---------------------------------------------------------------------------

export interface SystemCheckContext {
  env: Readonly<Record<string, string | undefined>>;
  adminUserId: string | null;
  snapshot: () => Promise<ConfigSnapshot>;
  endpointRows: () => Promise<EndpointRowMeta[]>;
  candidates: (network: MainnetNetworkKey) => Promise<ResolvedRpcCandidate[]>;
  router: (network: EvmMainnetKey) => Promise<RouterSnapshot>;
}

function once<T>(load: () => Promise<T>): () => Promise<T> {
  let promise: Promise<T> | null = null;
  return () => {
    if (!promise) {
      promise = load();
      // Marked as handled; every caller still sees the rejection.
      promise.catch(() => undefined);
    }
    return promise;
  };
}

function oncePer<K, T>(load: (key: K) => Promise<T>): (key: K) => Promise<T> {
  const cache = new Map<K, Promise<T>>();
  return (key) => {
    let promise = cache.get(key);
    if (!promise) {
      promise = load(key);
      promise.catch(() => undefined);
      cache.set(key, promise);
    }
    return promise;
  };
}

export function createSystemCheckContext(options: {
  env?: Readonly<Record<string, string | undefined>>;
  adminUserId?: string | null;
} = {}): SystemCheckContext {
  const ctx: SystemCheckContext = {
    env: options.env ?? process.env,
    adminUserId: options.adminUserId ?? null,
    snapshot: once(loadConfigSnapshot),
    endpointRows: once(() =>
      readOnly(
        (q) =>
          q<EndpointRowMeta>(
            "SELECT id, chain_key, label, is_enabled FROM rpc_endpoints ORDER BY chain_key, priority, created_at"
          ),
        4_000
      )
    ),
    candidates: oncePer((network: MainnetNetworkKey) => loadCandidatesForChain(network)),
    router: () => Promise.reject(new Error("not ready")),
  };
  ctx.router = oncePer((network: EvmMainnetKey) => readRouterSnapshot(ctx, network));
  return ctx;
}

/** Settles a promise within `ms`: its value, or null when it failed or took longer. */
async function settleWithin<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  try {
    return await withTimeout(promise, Math.max(1, ms));
  } catch {
    return null;
  }
}

const DB_FIX = "Check DATABASE_URL in the Vercel project settings and the database provider's status page.";

function databaseTasks(): SystemCheckTask[] {
  return [
    {
      id: "database.reachable",
      category: "database",
      label: "Database reachable",
      timeoutMs: 6_000,
      failureFix: DB_FIX,
      run: async () => {
        const started = performance.now();
        const row = await readOnly(
          async (q) =>
            (
              await q<{ version: string; read_only: string }>(
                "SELECT current_setting('server_version') AS version, current_setting('transaction_read_only') AS read_only"
              )
            )[0],
          4_000
        );
        const ms = performance.now() - started;
        const version = String(row?.version || "").split(" ")[0] || "version unknown";
        const readOnlyOn = row?.read_only === "on";
        return {
          status: readOnlyOn ? "ok" : "warn",
          detail: `Connected and answered in ${formatDurationMs(ms)}, PostgreSQL ${version}. ${
            readOnlyOn
              ? "Every check reads inside a read-only transaction that is rolled back."
              : "The transaction did not report read-only mode; the checks only read, but this is unexpected."
          }`,
        };
      },
    },
    {
      id: "database.latency",
      category: "database",
      label: "Database latency",
      timeoutMs: 5_000,
      run: async () => {
        const samples = await readOnly(async (q) => {
          const out: number[] = [];
          for (let i = 0; i < 3; i++) {
            const t = performance.now();
            await q("SELECT 1");
            out.push(performance.now() - t);
          }
          return out;
        }, 3_000);
        return evaluateDbLatency(samples);
      },
    },
    {
      id: "database.markers",
      category: "database",
      label: "Schema and content markers",
      timeoutMs: 5_000,
      run: async () => {
        const schemaKeys = expectedSchemaMarkerKeys();
        const rows = await readOnly(
          (q) =>
            q<{ key: string }>("SELECT key FROM system_settings WHERE key = ANY($1::text[])", [
              [...schemaKeys, ...BOOTSTRAP_MARKER_KEYS],
            ]),
          4_000
        );
        return evaluateMarkers({
          schemaKeys,
          bootstrapKeys: BOOTSTRAP_MARKER_KEYS,
          present: rows.map((r) => r.key),
        });
      },
    },
    {
      id: "database.tables",
      category: "database",
      label: "Tables",
      timeoutMs: 5_000,
      run: async () => {
        const rows = await readOnly(
          (q) => q<{ relname: string }>(EXISTING_TABLES_SQL, [[...EXPECTED_TABLES, ...OPTIONAL_TABLES]]),
          4_000
        );
        return evaluateTables({ required: EXPECTED_TABLES, optional: OPTIONAL_TABLES, present: rows.map((r) => r.relname) });
      },
    },
    {
      id: "database.rows",
      category: "database",
      label: "Row counts",
      timeoutMs: 6_000,
      failureStatus: "warn",
      run: async () =>
        readOnly(async (q) => {
          const existing = new Set(
            (
              await q<{ relname: string }>(EXISTING_TABLES_SQL, [[...EXACT_COUNT_TABLES, ...ESTIMATED_COUNT_TABLES]])
            ).map((r) => r.relname)
          );
          const exactTables = EXACT_COUNT_TABLES.filter((t) => existing.has(t));
          const exact: Record<string, number> = {};
          if (exactTables.length > 0) {
            // Table names come from the fixed list above only.
            const row =
              (
                await q<Record<string, string>>(
                  `SELECT ${exactTables.map((t) => `(SELECT COUNT(*) FROM ${t})::bigint AS ${t}`).join(", ")}`
                )
              )[0] ?? {};
            for (const t of exactTables) exact[t] = Number(row[t] ?? 0);
          }
          const estimated: Record<string, number> = {};
          const estimates = await q<{ relname: string; estimate: string }>(
            `SELECT c.relname, GREATEST(c.reltuples, 0)::bigint AS estimate
             FROM pg_catalog.pg_class c
             JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
             WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') AND c.relname = ANY($1::text[])`,
            [[...ESTIMATED_COUNT_TABLES]]
          );
          for (const t of ESTIMATED_COUNT_TABLES) {
            const found = estimates.find((e) => e.relname === t);
            if (found) estimated[t] = Number(found.estimate);
          }
          return describeRowCounts(exact, estimated);
        }, 5_000),
    },
  ];
}

function platformTasks(ctx: SystemCheckContext): SystemCheckTask[] {
  return [
    {
      id: "platform.env",
      category: "platform",
      label: "Required environment variables",
      timeoutMs: 3_000,
      run: async () => evaluateRequiredEnv(ctx.env),
    },
    {
      id: "platform.testnet",
      category: "platform",
      label: "Testnet switch",
      timeoutMs: 3_000,
      run: async () => {
        let inSavedList = false;
        try {
          inSavedList = Boolean((await ctx.snapshot()).runtime.chainEnabled.base_sepolia);
        } catch {
          // The flag itself is what matters; the saved list only adds a note.
        }
        return evaluateTestnetFlag(ctx.env, inSavedList);
      },
    },
    {
      id: "platform.maintenance",
      category: "platform",
      label: "Checkout maintenance pause",
      timeoutMs: 3_000,
      run: async () => evaluateMaintenance((await ctx.snapshot()).runtime),
    },
    {
      id: "platform.fee_rate",
      category: "platform",
      label: "Fee rate and router contracts",
      timeoutMs: 8_000,
      failureStatus: "warn",
      run: async () => {
        const { runtime } = await ctx.snapshot();
        const routers = await Promise.all(
          EVM_MAINNETS.map(async (network) => {
            const enabled = Boolean(runtime.chainEnabled[network]);
            const snapshot = enabled ? await settleWithin(ctx.router(network), 7_500) : null;
            return { network, enabled, snapshot };
          })
        );
        return evaluateFeeAgainstRouters({
          configuredFeeBps: runtime.baseFeeBps,
          promoZeroFee: runtime.promoZeroFee,
          routers,
        });
      },
    },
    {
      id: "platform.promo",
      category: "platform",
      label: "Zero-fee promotion",
      timeoutMs: 3_000,
      run: async () => evaluatePromo((await ctx.snapshot()).runtime),
    },
    {
      id: "platform.invoice_limits",
      category: "platform",
      label: "Invoice amount limits",
      timeoutMs: 3_000,
      run: async () => evaluateInvoiceLimits((await ctx.snapshot()).runtime),
    },
    {
      id: "platform.invoice_window",
      category: "platform",
      label: "Invoice payment window",
      timeoutMs: 3_000,
      run: async () => evaluateInvoiceWindow((await ctx.snapshot()).runtime),
    },
  ];
}

function networkTasks(ctx: SystemCheckContext, network: MainnetNetworkKey): SystemCheckTask[] {
  const category = `network-${network}` as SystemCheckCategoryId;
  const name = networkLabel(network);
  const tasks: SystemCheckTask[] = [
    {
      id: `${network}.status`,
      category,
      label: "Network and coins",
      timeoutMs: 3_000,
      run: async () => evaluateNetworkStatus(network, (await ctx.snapshot()).runtime),
    },
    {
      id: `${network}.fee_wallet`,
      category,
      label: "Fee wallet",
      timeoutMs: 3_000,
      run: async () => {
        const snapshot = await ctx.snapshot();
        return downgradeWhenNetworkOff(
          evaluateFeeWallet(network, snapshot),
          Boolean(snapshot.runtime.chainEnabled[network]),
          name
        );
      },
    },
  ];
  if (isEvmMainnet(network)) {
    tasks.push(
      {
        id: `${network}.router`,
        category,
        label: "Router contract",
        timeoutMs: 8_000,
        failureStatus: "warn",
        run: async () => {
          const { runtime } = await ctx.snapshot();
          if (!runtime.chainEnabled[network]) {
            return { status: "info", detail: `Skipped: ${name} is off.` };
          }
          return evaluateRouter(await ctx.router(network), String(runtime.treasuries[network] || ""));
        },
      },
      {
        id: `${network}.router_tokens`,
        category,
        label: "Router token list",
        timeoutMs: 8_000,
        failureStatus: "warn",
        run: async () => {
          const { runtime } = await ctx.snapshot();
          if (!runtime.chainEnabled[network]) {
            return { status: "info", detail: `Skipped: ${name} is off.` };
          }
          const feeWallet = String(runtime.treasuries[network] || "");
          const routerInUse =
            isValidEvmAddress(feeWallet) &&
            feeWallet.toLowerCase() !== SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase() &&
            runtime.effectiveFeePercent > 0;
          return evaluateRouterTokens(await ctx.router(network), routerInUse);
        },
      }
    );
  }
  tasks.push(
    {
      id: `${network}.rpc`,
      category,
      label: "RPC endpoints",
      timeoutMs: 8_000,
      run: async () => {
        const { runtime } = await ctx.snapshot();
        if (!runtime.chainEnabled[network]) {
          return { status: "info", detail: `Skipped: ${name} is off, so its endpoints were not probed.` };
        }
        let candidates: ResolvedRpcCandidate[] = [];
        let candidatesError: string | null = null;
        try {
          candidates = await ctx.candidates(network);
        } catch (err) {
          candidatesError = sanitizeErrorText(err);
        }
        const rows = candidatesError ? [] : await ctx.endpointRows().catch(() => [] as EndpointRowMeta[]);
        const targets = selectProbeTargets(network, candidates);
        const tronKey = network === "tron" ? String(runtime.trongridApiKey || "") : "";
        const probes = await Promise.all(targets.map((t) => probeRpcEndpoint(network, t, tronKey)));
        const savedRows = rows.filter((r) => r.chain_key === network);
        const usedIds = new Set(candidates.map((c) => c.id).filter((id): id is string => Boolean(id)));
        const unusableSaved = savedRows
          .filter((r) => Number(r.is_enabled) === 1 && !usedIds.has(r.id))
          .map((r) => cleanLabel(r.label, "Saved endpoint"));
        const disabledSaved = savedRows.filter((r) => Number(r.is_enabled) !== 1).length;
        return summarizeEndpointProbes(network, probes, { unusableSaved, disabledSaved, candidatesError });
      },
    },
    {
      id: `${network}.confirmations`,
      category,
      label: "Confirmations",
      timeoutMs: 3_000,
      run: async () => {
        const { runtime } = await ctx.snapshot();
        return downgradeWhenNetworkOff(
          evaluateConfirmations(network, runtime),
          Boolean(runtime.chainEnabled[network]),
          name
        );
      },
    }
  );
  return tasks;
}

function priceTasks(ctx: SystemCheckContext): SystemCheckTask[] {
  const coins: readonly PriceQuotedCurrency[] = PRICE_QUOTED_CURRENCIES;
  const tasks: SystemCheckTask[] = coins.map((coin) => ({
    id: `prices.${coin}`,
    category: "prices" as const,
    label: `${coin} price`,
    timeoutMs: 8_000,
    run: async () => {
      const { runtime } = await ctx.snapshot();
      const usedOn = MAINNET_RAILS.filter(
        (r) => r.currency === coin && isRailEnabledInConfig(runtime, r.network, r.currency)
      ).map((r) => ALL_SUPPORTED_NETWORKS[r.network].shortName);
      let price: number | null = null;
      let error: string | null = null;
      try {
        price = await getAssetUsdSpotPrice(coin);
      } catch (err) {
        error = sanitizeErrorText(err);
      }
      const entry = globalThis.__payvifySpotPriceCache?.get(coin);
      const ageMs = price !== null && entry ? Math.max(0, Date.now() - entry.fetchedAt) : null;
      return evaluatePrice({ coin, price, ageMs, error, usedOn });
    },
  }));
  tasks.push(
    {
      id: "prices.eur_usd",
      category: "prices",
      label: "EUR/USD rate",
      timeoutMs: 8_000,
      run: async () => {
        let rate: number | null = null;
        let error: string | null = null;
        try {
          rate = await getEurUsdRate();
        } catch (err) {
          error = sanitizeErrorText(err);
        }
        const entry = globalThis.__payvifySpotPriceCache?.get("EUR");
        const ageMs = rate !== null && entry ? Math.max(0, Date.now() - entry.fetchedAt) : null;
        return evaluateEurUsd({ rate, ageMs, error });
      },
    },
    {
      id: "prices.display_rates",
      category: "prices",
      label: "Checkout display currencies",
      timeoutMs: 8_000,
      failureStatus: "warn",
      run: async () => {
        const result = await getUsdDisplayRates();
        const fetchedAtMs = result ? parseIsoMs(result.fetchedAt) : null;
        const currencies = result ? Object.keys(result.rates).filter((code) => code !== "USD").length : 0;
        return evaluateDisplayRates(result ? { currencies, fetchedAtMs } : null, Date.now());
      },
    }
  );
  return tasks;
}

function gasTasks(ctx: SystemCheckContext): SystemCheckTask[] {
  return [
    {
      id: "gas.deployer",
      category: "gas",
      label: "Deployer wallet",
      timeoutMs: 8_000,
      failureStatus: "warn",
      run: async () => {
        const { runtime } = await ctx.snapshot();
        const deployer = String(runtime.deployerWalletAddress || "").trim();
        if (!deployer || !isValidEvmAddress(deployer)) {
          return {
            status: "info",
            detail: "No deployer wallet is set. It is optional until you deploy or change a router contract.",
          };
        }
        return Promise.all(
          EVM_MAINNETS.map(async (network): Promise<CheckRow> => {
            const meta = DEPLOYER_EVM_MAINNETS_META.find((m) => m.key === network);
            const symbol = meta?.symbol ?? ALL_SUPPORTED_NETWORKS[network].nativeSymbol;
            let balanceWei: bigint | null = null;
            let error: string | null = null;
            try {
              const targets = await readTargets(ctx, network);
              balanceWei = await withEndpoints(targets, BALANCE_READ_BUDGET_MS, (target, timeoutMs) =>
                evmClient(network, target.url, timeoutMs).getBalance({ address: deployer as Address })
              );
            } catch (err) {
              error = sanitizeErrorText(err);
            }
            const outcome = evaluateDeployerGas({
              network,
              balanceWei,
              error,
              normalMin: meta?.normalMinStr ?? "0",
              lowMin: meta?.lowMinStr ?? "0",
              symbol,
            });
            return {
              id: `gas.deployer.${network}`,
              label: `Deployer gas on ${networkLabel(network)}`,
              ...downgradeWhenNetworkOff(outcome, Boolean(runtime.chainEnabled[network]), networkLabel(network)),
            };
          })
        );
      },
    },
    {
      id: "gas.solana",
      category: "gas",
      label: "Solana gas wallet",
      timeoutMs: 8_000,
      failureStatus: "warn",
      run: async () => {
        const { runtime } = await ctx.snapshot();
        const address = String(runtime.solanaGasWalletAddress || "").trim();
        if (!address) {
          return {
            status: "info",
            detail: "No Solana gas wallet is set. It is optional: it only holds SOL for the operator's own Solana transactions.",
          };
        }
        let lamports: bigint | null = null;
        let error: string | null = null;
        try {
          const targets = await readTargets(ctx, "solana");
          lamports = await withEndpoints(targets, BALANCE_READ_BUDGET_MS, async (target, timeoutMs) => {
            const result = await solanaRpc<{ value?: number }>(
              target.url,
              "getBalance",
              [address, { commitment: "confirmed" }],
              timeoutMs
            );
            if (typeof result?.value !== "number") throw new Error("getBalance returned no value");
            return BigInt(Math.max(0, Math.floor(result.value)));
          });
        } catch (err) {
          error = sanitizeErrorText(err);
        }
        return downgradeWhenNetworkOff(
          evaluateSolanaGas({ lamports, error }),
          Boolean(runtime.chainEnabled.solana),
          "Solana"
        );
      },
    },
  ];
}

function jobTasks(ctx: SystemCheckContext): SystemCheckTask[] {
  const cronTask = (kind: "sweep" | "maintenance", label: string): SystemCheckTask => ({
    id: `jobs.${kind}`,
    category: "jobs",
    label,
    timeoutMs: 5_000,
    run: async () => {
      const { settings } = await ctx.snapshot();
      const keys = CRON_SETTING_KEYS[kind];
      return evaluateCronRun({
        kind,
        lastRunAt: settings[keys.lastRunAt],
        lastResult: settings[keys.lastResult],
        leaseValue: settings[SWEEP_LEASE_SETTING_KEY],
        nowMs: Date.now(),
        cronSecretSet: Boolean((ctx.env.CRON_SECRET || "").trim()),
        strictEnv: (ctx.env.NODE_ENV || "").trim() === "production",
      });
    },
  });
  return [cronTask("sweep", "Payment sweep"), cronTask("maintenance", "Daily maintenance")];
}

function webhookTasks(): SystemCheckTask[] {
  const stats = once(async () => {
    const now = Date.now();
    const dayAgo = new Date(now - 24 * 60 * 60_000).toISOString();
    const weekAgo = new Date(now - 7 * 24 * 60 * 60_000).toISOString();
    return readOnly(async (q) => {
      const totals =
        (
          await q<{ day_total: number; day_ok: number; week_total: number; week_ok: number }>(
            `SELECT
               COUNT(*) FILTER (WHERE created_at > $1)::int AS day_total,
               COUNT(*) FILTER (WHERE created_at > $1 AND success = 1)::int AS day_ok,
               COUNT(*)::int AS week_total,
               COUNT(*) FILTER (WHERE success = 1)::int AS week_ok
             FROM webhook_logs
             WHERE created_at > $2`,
            [dayAgo, weekAgo]
          )
        )[0] ?? { day_total: 0, day_ok: 0, week_total: 0, week_ok: 0 };
      const failures = async (since: string) =>
        (
          await q<{ http_status: number; n: number }>(
            `SELECT COALESCE(http_status, -1)::int AS http_status, COUNT(*)::int AS n
             FROM webhook_logs
             WHERE created_at > $1 AND success = 0
             GROUP BY 1
             ORDER BY n DESC
             LIMIT 4`,
            [since]
          )
        ).map((r) => ({ http_status: Number(r.http_status), n: Number(r.n) }));
      return {
        day: { total: Number(totals.day_total), ok: Number(totals.day_ok), failures: await failures(dayAgo) },
        week: { total: Number(totals.week_total), ok: Number(totals.week_ok), failures: await failures(weekAgo) },
      };
    }, 5_000);
  });

  return [
    {
      id: "webhooks.retries",
      category: "webhooks",
      label: "Deliveries waiting for a retry",
      timeoutMs: 6_000,
      run: async () => {
        const now = Date.now();
        const due = webhookRetryCutoffs(now);
        const overdue = webhookRetryCutoffs(now - WEBHOOK_RETRY_OVERDUE_MS);
        return readOnly(async (q) => {
          const queue = (
            await q<{
              waiting: number;
              due_now: number;
              overdue: number;
              gave_up: number;
              oldest_waiting_at: string | null;
            }>(
              `WITH recent AS (
                 SELECT DISTINCT invoice_id FROM webhook_logs WHERE created_at > $1 AND success = 0
               ),
               per_event AS (
                 SELECT w.invoice_id,
                        substring(w.payload_json from $2::text) AS event,
                        COUNT(*)::int AS attempts,
                        MAX(w.success)::int AS any_success,
                        MAX(w.created_at) AS last_attempt_at
                 FROM webhook_logs w
                 JOIN recent r ON r.invoice_id = w.invoice_id
                 GROUP BY w.invoice_id, substring(w.payload_json from $2::text)
               ),
               open_events AS (
                 SELECT p.attempts, p.last_attempt_at
                 FROM per_event p
                 JOIN invoices i ON i.id = p.invoice_id
                 WHERE p.event = 'invoice.' || i.status
                   AND p.any_success = 0
                   AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
               )
               SELECT
                 COUNT(*) FILTER (WHERE attempts < $3)::int AS waiting,
                 COUNT(*) FILTER (WHERE attempts < $3 AND (
                      (attempts <= 1 AND last_attempt_at <= $4)
                   OR (attempts = 2 AND last_attempt_at <= $5)
                   OR (attempts = 3 AND last_attempt_at <= $6)
                   OR (attempts >= 4 AND last_attempt_at <= $7)))::int AS due_now,
                 COUNT(*) FILTER (WHERE attempts < $3 AND (
                      (attempts <= 1 AND last_attempt_at <= $8)
                   OR (attempts = 2 AND last_attempt_at <= $9)
                   OR (attempts = 3 AND last_attempt_at <= $10)
                   OR (attempts >= 4 AND last_attempt_at <= $11)))::int AS overdue,
                 COUNT(*) FILTER (WHERE attempts >= $3)::int AS gave_up,
                 MIN(last_attempt_at) FILTER (WHERE attempts < $3) AS oldest_waiting_at
               FROM open_events`,
              [
                new Date(now - 7 * 24 * 60 * 60_000).toISOString(),
                WEBHOOK_EVENT_SQL_PATTERN,
                WEBHOOK_MAX_ATTEMPTS,
                due.afterOne,
                due.afterTwo,
                due.afterThree,
                due.afterFourOrMore,
                overdue.afterOne,
                overdue.afterTwo,
                overdue.afterThree,
                overdue.afterFourOrMore,
              ]
            )
          )[0];
          const neverSent = (
            await q<{ waiting: number; late: number }>(
              `SELECT COUNT(*)::int AS waiting,
                      COUNT(*) FILTER (WHERE i.paid_at <= $4)::int AS late
               FROM invoices i
               JOIN merchants m ON m.id = i.merchant_id
               WHERE i.status = 'paid'
                 AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
                 AND i.paid_at > $1
                 AND i.paid_at <= $2
                 AND COALESCE(NULLIF(TRIM(i.callback_url), ''), NULLIF(TRIM(m.callback_url), '')) IS NOT NULL
                 AND NOT EXISTS (
                   SELECT 1 FROM webhook_logs w
                   WHERE w.invoice_id = i.id
                     AND substring(w.payload_json from $3::text) = 'invoice.paid'
                 )`,
              [
                new Date(now - 24 * 60 * 60_000).toISOString(),
                new Date(now - 3 * 60_000).toISOString(),
                WEBHOOK_EVENT_SQL_PATTERN,
                new Date(now - WEBHOOK_NEVER_SENT_LATE_MS).toISOString(),
              ]
            )
          )[0];
          const oldestMs = parseIsoMs(queue?.oldest_waiting_at ?? null);
          return evaluateWebhookQueue({
            waiting: Number(queue?.waiting ?? 0),
            dueNow: Number(queue?.due_now ?? 0),
            overdue: Number(queue?.overdue ?? 0),
            gaveUp: Number(queue?.gave_up ?? 0),
            neverSentWaiting: Number(neverSent?.waiting ?? 0),
            neverSentLate: Number(neverSent?.late ?? 0),
            oldestWaitingAgeMs: oldestMs === null ? null : Math.max(0, now - oldestMs),
          });
        }, 5_000);
      },
    },
    {
      id: "webhooks.success_24h",
      category: "webhooks",
      label: "Delivery success, last 24 hours",
      timeoutMs: 6_000,
      run: async () => {
        const s = await stats();
        return evaluateWebhookSuccess({ windowLabel: "last 24 hours", total: s.day.total, succeeded: s.day.ok, failures: s.day.failures });
      },
    },
    {
      id: "webhooks.success_7d",
      category: "webhooks",
      label: "Delivery success, last 7 days",
      timeoutMs: 6_000,
      run: async () => {
        const s = await stats();
        return evaluateWebhookSuccess({ windowLabel: "last 7 days", total: s.week.total, succeeded: s.week.ok, failures: s.week.failures });
      },
    },
  ];
}

function invoiceTasks(): SystemCheckTask[] {
  const stats = once(async () => {
    const now = Date.now();
    return readOnly(async (q) => {
      const open =
        (
          await q<{
            open: number;
            pending: number;
            confirming: number;
            oldest_open_at: string | null;
            overdue_pending: number;
            stuck: number;
            oldest_confirming_at: string | null;
          }>(
            `SELECT
               COUNT(*)::int AS open,
               COUNT(*) FILTER (WHERE status = 'pending')::int AS pending,
               COUNT(*) FILTER (WHERE status = 'confirming')::int AS confirming,
               MIN(created_at) AS oldest_open_at,
               COUNT(*) FILTER (WHERE status = 'pending' AND expires_at <= $1)::int AS overdue_pending,
               COUNT(*) FILTER (WHERE status = 'confirming' AND COALESCE(tx_verified_at, created_at) <= $2)::int AS stuck,
               MIN(COALESCE(tx_verified_at, created_at)) FILTER (WHERE status = 'confirming') AS oldest_confirming_at
             FROM invoices
             WHERE status IN ('pending', 'confirming')`,
            [new Date(now - 60 * 60_000).toISOString(), new Date(now - STUCK_CONFIRMING_AFTER_MS).toISOString()]
          )
        )[0] ?? null;
      const paid =
        (
          await q<{ paid: number; usd: number | string | null }>(
            `SELECT COUNT(*)::int AS paid, COALESCE(SUM(base_amount), 0)::float8 AS usd
             FROM invoices
             WHERE status = 'paid' AND paid_at >= $1 AND COALESCE(kind, 'payment') <> 'fee_settlement'`,
            [new Date(now - 24 * 60 * 60_000).toISOString()]
          )
        )[0] ?? null;
      return { now, open, paid };
    }, 5_000);
  });
  const age = (now: number, iso: string | null | undefined) => {
    const ms = parseIsoMs(iso ?? null);
    return ms === null ? null : Math.max(0, now - ms);
  };
  return [
    {
      id: "invoices.open",
      category: "invoices",
      label: "Open invoices",
      timeoutMs: 6_000,
      run: async () => {
        const { now, open } = await stats();
        return evaluateOpenInvoices({
          open: Number(open?.open ?? 0),
          pending: Number(open?.pending ?? 0),
          confirming: Number(open?.confirming ?? 0),
          oldestOpenAgeMs: age(now, open?.oldest_open_at),
          overduePending: Number(open?.overdue_pending ?? 0),
        });
      },
    },
    {
      id: "invoices.confirming",
      category: "invoices",
      label: "Stuck in confirming",
      timeoutMs: 6_000,
      run: async () => {
        const { now, open } = await stats();
        return evaluateConfirmingInvoices({
          confirming: Number(open?.confirming ?? 0),
          stuck: Number(open?.stuck ?? 0),
          oldestConfirmingAgeMs: age(now, open?.oldest_confirming_at),
        });
      },
    },
    {
      id: "invoices.paid_24h",
      category: "invoices",
      label: "Paid in the last 24 hours",
      timeoutMs: 6_000,
      run: async () => {
        const { paid } = await stats();
        return evaluatePaidInvoices({ paid: Number(paid?.paid ?? 0), usd: Number(paid?.usd ?? 0) });
      },
    },
  ];
}

function feeTasks(ctx: SystemCheckContext): SystemCheckTask[] {
  return [
    {
      id: "fees.at_limit",
      category: "fees",
      label: "Accounts at their fee balance limit",
      timeoutMs: 6_000,
      run: async () => {
        // Read before the query: readOnly calls must never nest.
        const defaultLimitUsd = (await ctx.snapshot()).runtime.feeBalanceLimitUsd;
        const row = await readOnly(
          async (q) =>
            (
              await q<{ at_limit: number; owing: number; outstanding: string; custom_limits: number }>(
                // Rounded to the cent before comparing, as fee-ledger.ts describeFeeBalance does,
                // and against each account's own limit when it has one.
                `WITH balances AS (${FEE_BALANCES_SQL})
                 SELECT COUNT(*) FILTER (WHERE b.balance >= ${effectiveFeeLimitSql("u", "$1")})::int AS at_limit,
                        COUNT(*) FILTER (WHERE b.balance > 0)::int AS owing,
                        COALESCE(SUM(b.balance) FILTER (WHERE b.balance > 0), 0)::text AS outstanding,
                        (SELECT COUNT(*) FROM users WHERE fee_balance_limit_usd IS NOT NULL)::int AS custom_limits
                 FROM balances b
                 LEFT JOIN users u ON u.id = b.user_id`,
                [defaultLimitUsd]
              )
            )[0],
          5_000
        );
        return evaluateFeeBalances({
          atLimit: Number(row?.at_limit ?? 0),
          owing: Number(row?.owing ?? 0),
          outstandingUsd: Number(row?.outstanding ?? 0),
          defaultLimitUsd,
          customLimits: Number(row?.custom_limits ?? 0),
        });
      },
    },
    {
      id: "fees.limit_setting",
      category: "fees",
      label: "Fee balance limit",
      timeoutMs: 5_000,
      run: async () => {
        const { runtime, settings } = await ctx.snapshot();
        const row = await readOnly(
          async (q) =>
            (
              await q<{ n: number; lowest: string | null; highest: string | null }>(
                `SELECT COUNT(*)::int AS n,
                        MIN(fee_balance_limit_usd)::text AS lowest,
                        MAX(fee_balance_limit_usd)::text AS highest
                 FROM users WHERE fee_balance_limit_usd IS NOT NULL`
              )
            )[0],
          4_000
        );
        const amount = (value: string | null | undefined) =>
          value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
        return evaluateFeeBalanceLimitSetting({
          saved: settings[FEE_BALANCE_LIMIT_SETTING_KEY] ?? "",
          effectiveUsd: runtime.feeBalanceLimitUsd,
          custom: { count: Number(row?.n ?? 0), lowestUsd: amount(row?.lowest), highestUsd: amount(row?.highest) },
        });
      },
    },
    {
      id: "fees.payment_options",
      category: "fees",
      label: "Ways to pay a fee balance",
      timeoutMs: 5_000,
      run: async () => evaluateFeePaymentOptions(await listFeeSettlementOptions()),
    },
  ];
}

function notificationTasks(ctx: SystemCheckContext): SystemCheckTask[] {
  return [
    {
      id: "notifications.email",
      category: "notifications",
      label: "Email (Resend)",
      timeoutMs: 3_000,
      run: async () => {
        const { runtime, settings } = await ctx.snapshot();
        return evaluateEmailKey({
          configured: Boolean(runtime.resendApiKey),
          source: secretSource(settings, "vault_resend_api_key_enc", ["RESEND_API_KEY"], ctx.env),
          fromAddress: runtime.contactFromEmail,
        });
      },
    },
    {
      id: "notifications.telegram_bot",
      category: "notifications",
      label: "Telegram bot",
      timeoutMs: 3_000,
      run: async () => {
        const { runtime, settings } = await ctx.snapshot();
        return evaluateTelegramBot({
          configured: Boolean(runtime.telegramBotToken),
          source: secretSource(settings, "vault_telegram_bot_token_enc", ["TELEGRAM_BOT_TOKEN"], ctx.env),
        });
      },
    },
    {
      id: "notifications.admin_chat",
      category: "notifications",
      label: "Admin Telegram chat",
      timeoutMs: 3_000,
      run: async () => {
        const { runtime, settings } = await ctx.snapshot();
        return evaluateAdminChat({
          chatId: runtime.telegramAdminChatId || "",
          fromEnv: !(settings.telegram_admin_chat_id || "").trim() && Boolean((runtime.telegramAdminChatId || "").trim()),
          botConfigured: Boolean(runtime.telegramBotToken),
        });
      },
    },
    {
      id: "notifications.alerts",
      category: "notifications",
      label: "Alert switches",
      timeoutMs: 3_000,
      run: async () => {
        const { runtime } = await ctx.snapshot();
        return describeAlertSwitches(
          runtime.alerts,
          Boolean(runtime.telegramBotToken) && Boolean((runtime.telegramAdminChatId || "").trim())
        );
      },
    },
  ];
}

function securityTasks(ctx: SystemCheckContext): SystemCheckTask[] {
  return [
    {
      id: "security.admin_2fa",
      category: "security",
      label: "Your two-factor sign-in",
      timeoutMs: 5_000,
      run: async () => {
        if (!ctx.adminUserId) {
          return { status: "info", detail: "Skipped: the check was not run by a signed-in admin." };
        }
        const row = await readOnly(
          async (q) =>
            (
              await q<{
                two_fa_enabled: number | null;
                active_mode: string | null;
                totp_enabled: number | null;
                unused_codes: number;
                total_codes: number;
              }>(
                `SELECT u.two_fa_enabled, s.active_mode, s.totp_enabled,
                        (SELECT COUNT(*)::int FROM admin_recovery_codes r WHERE r.user_id = u.id AND r.used_at IS NULL) AS unused_codes,
                        (SELECT COUNT(*)::int FROM admin_recovery_codes r WHERE r.user_id = u.id) AS total_codes
                 FROM users u
                 LEFT JOIN admin_2fa_settings s ON s.user_id = u.id
                 WHERE u.id = $1`,
                [ctx.adminUserId]
              )
            )[0] ?? null,
          4_000
        );
        return evaluateAdminTwoFactor(row);
      },
    },
    {
      id: "security.super_admins",
      category: "security",
      label: "Super admin accounts",
      timeoutMs: 5_000,
      run: async () => {
        const row = await readOnly(
          async (q) =>
            (
              await q<{ total: number; with_two_fa: number }>(
                `SELECT COUNT(*)::int AS total,
                        COUNT(*) FILTER (
                          WHERE COALESCE(u.two_fa_enabled, 0) = 1 OR COALESCE(s.active_mode, 'none') <> 'none'
                        )::int AS with_two_fa
                 FROM users u
                 LEFT JOIN admin_2fa_settings s ON s.user_id = u.id
                 WHERE u.role = 'super_admin' AND u.status = 'active'`
              )
            )[0],
          4_000
        );
        return evaluateSuperAdmins({ total: Number(row?.total ?? 0), withTwoFa: Number(row?.with_two_fa ?? 0) });
      },
    },
    {
      id: "security.failed_logins",
      category: "security",
      label: "Failed admin sign-ins, last 24 hours",
      timeoutMs: 5_000,
      run: async () => {
        const since = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
        const result = await readOnly(async (q) => {
          const logins =
            (
              await q<{ password: number; two_fa: number; pin: number }>(
                `SELECT
                   COUNT(*) FILTER (WHERE starts_with(l.event_type, 'LOGIN_FAILED_'))::int AS password,
                   COUNT(*) FILTER (WHERE l.event_type IN ('LOGIN_2FA_FAILED', 'LOGIN_2FA_LOCKED'))::int AS two_fa,
                   COUNT(*) FILTER (WHERE l.event_type = 'ADMIN_MASTER_PIN_FAILED')::int AS pin
                 FROM security_logs l
                 JOIN users u ON u.id = l.user_id
                 WHERE u.role = 'super_admin'
                   AND l.created_at >= $1
                   AND (
                     starts_with(l.event_type, 'LOGIN_FAILED_')
                     OR l.event_type IN ('LOGIN_2FA_FAILED', 'LOGIN_2FA_LOCKED', 'ADMIN_MASTER_PIN_FAILED')
                   )`,
                [since]
              )
            )[0] ?? { password: 0, two_fa: 0, pin: 0 };
          const unlock =
            (
              await q<{ n: number }>(
                "SELECT COUNT(*)::int AS n FROM admin_audit_logs WHERE action = 'ADMIN_UNLOCK_2FA_FAILED' AND created_at >= $1",
                [since]
              )
            )[0] ?? { n: 0 };
          return { logins, unlock };
        }, 4_000);
        return evaluateFailedAdminLogins({
          password: Number(result.logins.password),
          twoFa: Number(result.logins.two_fa),
          pin: Number(result.logins.pin),
          unlockTwoFa: Number(result.unlock.n),
        });
      },
    },
  ];
}

function contentTasks(): SystemCheckTask[] {
  const stats = once(async () => {
    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const row = await readOnly(
      async (q) =>
        (
          await q<{
            posts_waiting: number;
            posts_next: string | null;
            guides_waiting: number;
            guides_next: string | null;
            undated: number;
            posts_live: number;
            guides_live: number;
            posts_draft: number;
            guides_draft: number;
          }>(
            // Live follows content-visibility.ts: published (and not switched
            // off), or scheduled with a date that has passed.
            `SELECT
               (SELECT COUNT(*)::int FROM blog_posts WHERE publish_status = 'scheduled' AND scheduled_for > $1) AS posts_waiting,
               (SELECT MIN(scheduled_for) FROM blog_posts WHERE publish_status = 'scheduled' AND scheduled_for > $1) AS posts_next,
               (SELECT COUNT(*)::int FROM guides WHERE publish_status = 'scheduled' AND scheduled_for > $1) AS guides_waiting,
               (SELECT MIN(scheduled_for) FROM guides WHERE publish_status = 'scheduled' AND scheduled_for > $1) AS guides_next,
               ((SELECT COUNT(*)::int FROM blog_posts WHERE publish_status = 'scheduled' AND COALESCE(TRIM(scheduled_for), '') = '')
                + (SELECT COUNT(*)::int FROM guides WHERE publish_status = 'scheduled' AND COALESCE(TRIM(scheduled_for), '') = '')) AS undated,
               (SELECT COUNT(*)::int FROM blog_posts
                 WHERE (publish_status = 'published' AND COALESCE(is_published, 1) <> 0)
                    OR (publish_status = 'scheduled' AND scheduled_for IS NOT NULL AND scheduled_for <= $1)) AS posts_live,
               (SELECT COUNT(*)::int FROM guides
                 WHERE publish_status = 'published'
                    OR (publish_status = 'scheduled' AND scheduled_for IS NOT NULL AND scheduled_for <= $1)) AS guides_live,
               (SELECT COUNT(*)::int FROM blog_posts WHERE publish_status = 'draft') AS posts_draft,
               (SELECT COUNT(*)::int FROM guides WHERE publish_status = 'draft') AS guides_draft`,
            [nowIso]
          )
        )[0],
      5_000
    );
    return { now, row };
  });
  return [
    {
      id: "content.scheduled",
      category: "content",
      label: "Scheduled articles and guides",
      timeoutMs: 6_000,
      failureStatus: "warn",
      run: async () => {
        const { now, row } = await stats();
        return evaluateScheduledContent(
          {
            postsWaiting: Number(row?.posts_waiting ?? 0),
            postsNext: row?.posts_next ?? null,
            guidesWaiting: Number(row?.guides_waiting ?? 0),
            guidesNext: row?.guides_next ?? null,
            undated: Number(row?.undated ?? 0),
          },
          now
        );
      },
    },
    {
      id: "content.published",
      category: "content",
      label: "Published articles and guides",
      timeoutMs: 6_000,
      failureStatus: "warn",
      run: async () => {
        const { row } = await stats();
        return evaluatePublishedContent({
          postsLive: Number(row?.posts_live ?? 0),
          guidesLive: Number(row?.guides_live ?? 0),
          postsDraft: Number(row?.posts_draft ?? 0),
          guidesDraft: Number(row?.guides_draft ?? 0),
        });
      },
    },
  ];
}

function pluginTasks(): SystemCheckTask[] {
  return [
    {
      id: "plugins.releases",
      category: "plugins",
      label: "Plugin releases",
      timeoutMs: 3_000,
      run: async () => evaluatePluginReleases(PLUGIN_RELEASES),
    },
  ];
}

/** Every check of a run, in report order. Building them reads nothing. */
export function buildSystemCheckTasks(ctx: SystemCheckContext): SystemCheckTask[] {
  return [
    ...databaseTasks(),
    ...platformTasks(ctx),
    ...MAINNET_NETWORKS.flatMap((network) => networkTasks(ctx, network)),
    ...priceTasks(ctx),
    ...gasTasks(ctx),
    ...jobTasks(ctx),
    ...webhookTasks(),
    ...invoiceTasks(),
    ...feeTasks(ctx),
    ...notificationTasks(ctx),
    ...securityTasks(ctx),
    ...contentTasks(),
    ...pluginTasks(),
  ];
}

export interface RunSystemCheckOptions {
  /** The super admin running the check, for "Your two-factor sign-in". */
  adminUserId?: string | null;
}

/** Runs every check (read-only) and returns the report. Never throws. */
export async function runSystemCheck(options: RunSystemCheckOptions = {}): Promise<SystemCheckReport> {
  const startedAtMs = Date.now();
  const ctx = createSystemCheckContext({ adminUserId: options.adminUserId ?? null });
  let results: SystemCheckResult[];
  try {
    results = await runSystemCheckTasks(buildSystemCheckTasks(ctx));
  } catch (err) {
    results = [
      {
        id: "system.run",
        category: "platform",
        label: "System check",
        status: "fail",
        detail: `The checks could not be started: ${sanitizeErrorText(err)}`,
        durationMs: Date.now() - startedAtMs,
      },
    ];
  }
  return buildSystemCheckReport({
    results,
    startedAtMs,
    finishedAtMs: Date.now(),
    environment: deploymentEnvironment(ctx.env),
  });
}
