import { Pool, type PoolClient, type QueryResultRow } from "pg";
import { generateId } from "./security";
import { CONTENT_SEED_MARKER_KEY, seedDatabaseIfNeeded } from "./seed";
import { deferTask } from "./defer";
import { resolveChainToggles } from "./chain-toggles";
import {
  CONTENT_CORRECTIONS_MARKER_KEY,
  correctContentRow,
} from "./content-corrections";
import {
  CONTENT_SEO_METADATA_CHANGES,
  CONTENT_SEO_METADATA_MARKER_KEY,
} from "./content-seo-metadata";
import {
  BYLINE_REPLACEMENTS,
  CONTENT_BYLINES_MARKER_KEY,
  TEAM_BYLINES,
} from "./content-bylines";
import {
  CONTENT_VERTICALS_MARKER_KEY,
  VERTICAL_ARTICLES,
  VERTICAL_GUIDES,
} from "./content-verticals";
import {
  SETTINGS_TOKEN_KEY_COLUMN,
  SETTINGS_TOKEN_TABLES,
  planSettingsTokenRow,
  readsTheSame,
  selectSettingsTokenRows,
} from "./content-settings-tokens";

export interface PlatformSettingsRow {
  id: number;
  fee_percent: number;
  promo_zero_fee: number;
  treasury_base: string;
  treasury_polygon: string;
  treasury_arbitrum: string;
  treasury_bsc: string;
  treasury_base_sepolia: string;
  router_base: string;
  router_polygon: string;
  router_arbitrum: string;
  router_bsc: string;
  router_base_sepolia: string;
  updated_at: string;
}

export type AffiliatePayoutChain =
  | "base"
  | "polygon"
  | "arbitrum"
  | "bsc"
  | "solana";

export type AffiliatePayoutToken = "USDC" | "USDT";

export interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  email_encrypted: string | null;
  personal_key_hash: string;
  personal_key_encrypted: string;
  default_payout_wallet: string;
  role: "merchant" | "super_admin";
  status: "active" | "banned";
  is_verified: number;
  two_fa_enabled: number;
  telegram_chat_id: string | null;
  /** @username of the linked chat, for display. */
  telegram_username?: string | null;
  /** JSON object of notification switches; see telegram.ts. */
  telegram_prefs?: string | null;
  /** JSON: the guided tour's state per area ("dismissed" when "Don't show again" was chosen). */
  guided_tour_state?: string | null;
  /** A chat that pressed Start but still needs confirming (2FA accounts). */
  telegram_pending_chat_id?: string | null;
  telegram_pending_username?: string | null;
  telegram_pending_at?: string | null;
  dashboard_mode: "freelancer" | "developer";
  bio: string | null;
  mode_onboarded: number;
  referral_code: string | null;
  referred_by_user_id: string | null;
  affiliate_rate_override: number | null;
  affiliate_payout_chain: AffiliatePayoutChain;
  affiliate_payout_token: AffiliatePayoutToken;
  affiliate_payout_address: string;
  /**
   * This account's own fee-balance limit in USD (NUMERIC(18,2), read as text),
   * set by the operator; NULL means the platform-wide limit applies. See
   * resolveFeeBalanceLimit (fee-ledger.ts).
   */
  fee_balance_limit_usd: string | number | null;
  created_at: string;
  updated_at: string;
}

export interface AffiliateClickRow {
  id: string;
  referrer_user_id: string;
  referral_code: string;
  landing_path: string;
  visitor_hash: string;
  created_at: string;
}

export interface AffiliateCommissionRow {
  id: string;
  referrer_user_id: string;
  referred_merchant_id: string;
  invoice_id: string;
  chain: string;
  token: string;
  invoice_usd_amount: number;
  protocol_fee_usd: number;
  commission_rate: number;
  commission_usd: number;
  status: "pending" | "paid" | "reversed";
  payout_batch_id: string | null;
  created_at: string;
}

export interface AffiliatePayoutRow {
  id: string;
  affiliate_user_id: string;
  amount_usd: number;
  payout_chain: AffiliatePayoutChain;
  payout_token: AffiliatePayoutToken;
  payout_address: string;
  tx_hash: string;
  status: "completed";
  paid_by_admin_id: string;
  notes: string | null;
  created_at: string;
}

export interface MerchantRow {
  id: string;
  user_id: string;
  name: string;
  website_url: string | null;
  api_key_prefix: string;
  api_key_hash: string;
  api_key_encrypted: string;
  webhook_secret_encrypted: string;
  callback_url: string | null;
  default_settlement_mode: "auto" | "router_split" | "direct_p2p";
  /** 1 when the platform operator lets this store take EVM payments without the router. */
  allow_direct_settlement?: number;
  wallet_base: string;
  wallet_polygon: string;
  wallet_arbitrum: string;
  wallet_bsc: string;
  wallet_base_sepolia: string;
  solana_payout_address: string;
  bitcoin_payout_address: string;
  litecoin_payout_address?: string;
  dogecoin_payout_address?: string;
  tron_payout_address?: string;
  /** White-label checkout (whitelabel.ts). */
  is_whitelabel?: number;
  whitelabel_brand_name?: string | null;
  whitelabel_logo_asset?: string | null;
  whitelabel_accent_color?: string | null;
  whitelabel_support_email?: string | null;
  created_at: string;
  updated_at: string;
}

export interface InvoiceRow {
  id: string;
  merchant_id: string;
  order_id: string;
  base_amount: number;
  pay_amount: string;
  pay_amount_units: string;
  fee_percent: number;
  fee_amount: string;
  merchant_amount: string;
  /**
   * NULL, together with `network`, while the customer has not chosen how to
   * pay an invoice created without them (`customer_rail = 1`). Every process
   * that looks for payments works on a network, so it never sees such a row.
   */
  currency: "USDC" | "USDT" | "EURC" | "SOL" | "BTC" | "ETH" | "POL" | "BNB" | "LTC" | "DOGE" | "TRX" | null;
  network:
    | "base"
    | "polygon"
    | "arbitrum"
    | "bsc"
    | "base_sepolia"
    | "solana"
    | "bitcoin"
    | "litecoin"
    | "dogecoin"
    | "tron"
    | null;
  payment_family?: "evm" | "solana" | "bitcoin" | "tron";
  token_address: string;
  token_decimals: number;
  settlement_mode: "router_split" | "direct_p2p";
  merchant_wallet: string;
  treasury_wallet: string;
  router_address: string | null;
  invoice_bytes32: string;
  /**
   * Steps added to make the amount unique on a static address (see
   * unique-amounts.ts); 0 when the amount needs no offset. Open invoices with
   * an offset are covered by idx_invoices_open_amount_unique.
   */
  micro_offset: number;
  /** `fee_settlement` is a merchant paying their fee balance to the treasury. */
  kind?: "payment" | "fee_settlement";
  status: "pending" | "confirming" | "paid" | "expired";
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
  created_block: string | null;
  /**
   * Set when the verifier matched `tx_hash` on-chain. NULL while `tx_hash` is
   * only a hash the payer submitted and nothing has been verified yet.
   */
  tx_verified_at?: string | null;
  /** 1 when the customer chooses the network and coin at checkout. */
  customer_rail?: number;
  /** Set when the merchant limited the customer's choice to one network. */
  rail_network_filter?: string | null;
  /** Set when the merchant limited the customer's choice to one coin. */
  rail_currency_filter?: string | null;
  /** The currency the merchant stated the amount in: USD, or EUR. */
  amount_currency?: string | null;
  /** The amount as the merchant stated it, in `amount_currency`. */
  requested_amount?: number | null;
  /**
   * When the payment sweep last looked for this invoice's payment (ISO), so
   * the sweep can take the invoices it has not looked at longest first.
   * NULL until the first look. Written by the sweep (invoice-verification).
   */
  last_scanned_at?: string | null;
}

export interface AdSlotRow {
  slot_key:
    | "header_banner"
    | "checkout_top"
    | "checkout_verifying"
    | "checkout_bottom"
    | "blog_sidebar"
    | "footer_banner";
  label: string;
  dimensions: string;
  html_code: string;
  is_enabled: number;
  requires_consent: number;
  impressions: number;
  updated_at: string;
}

export interface BlogPostRow {
  id: string;
  title: string;
  slug: string;
  excerpt: string | null;
  meta_title: string;
  meta_description: string;
  canonical_url: string | null;
  focus_keyword: string;
  category: string;
  tags_json: string;
  key_takeaways_json: string;
  faq_json: string;
  sources_json: string;
  author_name: string;
  author_role: string;
  author_bio: string | null;
  reviewer_name: string;
  reviewer_role: string | null;
  last_reviewed_at: string | null;
  reading_time: number;
  reading_time_min: number;
  schema_type: "TechArticle" | "Article" | "HowTo";
  featured: number;
  content: string;
  is_published: number;
  publish_status: "published" | "scheduled" | "draft";
  scheduled_for: string | null;
  published_at: string;
  updated_at: string;
}

export type GuideDifficultyLevel =
  | "beginner"
  | "intermediate"
  | "advanced"
  | "expert";

export type GuideLearningTrack =
  | "fundamentals"
  | "merchants"
  | "developers"
  | "security";

export interface GuideStepItem {
  step_number: number;
  title: string;
  body_markdown: string;
  verification: string;
}

export interface GuideRelatedLink {
  label: string;
  href: string;
}

export interface GuideRow {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  meta_title: string;
  meta_description: string;
  difficulty_level: GuideDifficultyLevel;
  learning_track: GuideLearningTrack;
  track_order: number;
  estimated_minutes: number;
  prerequisites_json: string;
  key_takeaways_json: string;
  intro_markdown: string;
  steps_json: string;
  deep_dive_markdown: string;
  faq_json: string;
  sources_json: string;
  related_links_json: string;
  author_name: string;
  author_role: string;
  reviewer_name: string;
  reviewer_role: string;
  last_reviewed_at: string;
  publish_status: "published" | "scheduled" | "draft";
  scheduled_for: string | null;
  created_at: string;
  updated_at: string;
}

export interface WebhookLogRow {
  id: string;
  invoice_id: string;
  merchant_id: string;
  target_url: string;
  payload_json: string;
  signature: string;
  http_status: number | null;
  response_body: string | null;
  attempt_number: number;
  success: number;
  created_at: string;
}

export interface SecurityLogRow {
  id: string;
  user_id: string | null;
  event_type: string;
  ip_address: string;
  user_agent: string | null;
  severity: "info" | "warning" | "critical";
  details: string;
  created_at: string;
}

export interface RpcEndpointRow {
  id: string;
  chain_key:
    | "base"
    | "polygon"
    | "arbitrum"
    | "bsc"
    | "base_sepolia"
    | "solana"
    | "bitcoin"
    | "litecoin"
    | "dogecoin"
    | "tron";
  label: string;
  encrypted_url: string;
  priority: number;
  is_enabled: number;
  status: "healthy" | "cooldown" | "failed";
  last_latency_ms: number | null;
  last_block_number: string | null;
  failure_count: number;
  last_error: string | null;
  cooldown_until: string | null;
  last_checked_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SystemSettingRow {
  key: string;
  value: string;
  updated_at: string;
}

export interface AdminAuditLogRow {
  id: string;
  admin_user_id: string;
  admin_username: string;
  actor_email?: string | null;
  action: string;
  target: string;
  details_json: string;
  metadata_json?: Record<string, unknown> | null;
  ip_address: string;
  user_agent?: string | null;
  created_at: string;
}

export interface Admin2FaSettingsRow {
  user_id: string;
  totp_enabled: number;
  totp_secret_encrypted: string | null;
  totp_pending_secret_encrypted: string | null;
  telegram_enabled: number;
  telegram_chat_id: string | null;
  active_mode: "none" | "totp" | "telegram" | "both";
  updated_at: string;
}

export interface AdminRecoveryCodeRow {
  id: string;
  user_id: string;
  code_salt: string;
  code_hash: string;
  used_at: string | null;
  created_at: string;
}

export interface AmlScreenedAddressRow {
  id: string;
  address: string;
  chain_scope: string;
  risk_category: "sanctions" | "exploit" | "scam" | "custom_block";
  source: string;
  reason: string | null;
  is_active: number;
  created_at: string;
}

export interface AmlScreeningEventRow {
  id: string;
  address: string;
  context: "merchant_wallet_save" | "invoice_verify_payer" | "checkout_check";
  invoice_id: string | null;
  action_taken: "blocked" | "flagged";
  risk_category: string | null;
  created_at: string;
}

export type ContactMessageCategory =
  | "technical_support"
  | "merchant_integration"
  | "security_vulnerability"
  | "privacy_gdpr"
  | "business_partnership";

export type ContactMessageStatus =
  | "new"
  | "in_progress"
  | "replied"
  | "archived";

export interface ContactMessageRow {
  id: string;
  name: string;
  email: string;
  category: ContactMessageCategory;
  subject: string;
  message: string;
  status: ContactMessageStatus;
  admin_notes: string | null;
  reply_body: string | null;
  replied_at: string | null;
  replied_by: string | null;
  email_delivery_status: "pending" | "sent" | "skipped_no_api_key" | "failed";
  ip_hash: string | null;
  created_at: string;
  updated_at: string;
}

/**
 * One page view (see analytics.ts). There is no address and no user agent:
 * `visitor_hash` is made with that day's salt, and once the salt is deleted it
 * can no longer be matched to anyone.
 */
export interface PageViewRow {
  id: string;
  /** TIMESTAMPTZ, which pg returns as a Date. */
  created_at: Date;
  /** UTC day of the view. A DATE comes back from pg as a local-time Date; select it with to_char. */
  day: Date;
  /** The route path; checkout and profile paths are grouped, so no id or username is kept. */
  path: string;
  referrer_host: string | null;
  /** ISO 3166-1 alpha-2, or NULL when unknown. */
  country: string | null;
  device: "mobile" | "tablet" | "desktop";
  browser: string;
  visitor_hash: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
}

declare global {
  // eslint-disable-next-line no-var
  var __payvifyPgPool: Pool | undefined;
  // eslint-disable-next-line no-var
  var __payvifyInitPromise: Promise<void> | undefined;
  // eslint-disable-next-line no-var
  var __payvifyDbReady: boolean | undefined;
  // eslint-disable-next-line no-var
  var __payvifyRuntimeConfigCache:
    | { expiresAt: number; data: unknown }
    | undefined;
}

/**
 * Certificate authority for the database's TLS certificate, as PEM text in
 * `DATABASE_CA_CERT`. Managed PostgreSQL providers such as Supabase sign their
 * server certificates with their own CA, which is not in the system trust
 * store, so verification is only possible when that CA is supplied. Line breaks
 * may be written as `\n` for environments that keep variables on one line.
 */
function readDatabaseCaCertificate(): string | null {
  const raw = (process.env.DATABASE_CA_CERT || "").trim();
  if (!raw) return null;
  const pem = raw.includes("\\n") ? raw.replace(/\\n/g, "\n") : raw;
  return pem.includes("-----BEGIN CERTIFICATE-----") ? pem : null;
}

declare global {
  // eslint-disable-next-line no-var
  var __payvifyDbTlsWarned: boolean | undefined;
}

function shouldUseSsl(
  connectionString: string
): boolean | { rejectUnauthorized: boolean; ca?: string } {
  // With the provider's CA available the connection is fully verified:
  // certificate chain and host name. Without it the traffic is still encrypted
  // but the server's identity is not checked, which is logged once so the gap
  // is visible instead of silent.
  const ca = readDatabaseCaCertificate();
  if (ca) {
    return { rejectUnauthorized: true, ca };
  }
  if (
    process.env.NODE_ENV === "production" &&
    process.env.NEXT_PHASE !== "phase-production-build" &&
    !globalThis.__payvifyDbTlsWarned
  ) {
    globalThis.__payvifyDbTlsWarned = true;
    console.warn(
      "[Payvify DB] DATABASE_CA_CERT is not set: the database connection is encrypted but the server certificate is not verified."
    );
  }

  try {
    const parsed = new URL(connectionString);
    const host = parsed.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "::1") {
      return process.env.NODE_ENV === "production"
        ? { rejectUnauthorized: false }
        : false;
    }
    if (
      host.endsWith(".supabase.com") ||
      host.endsWith(".supabase.co") ||
      host.includes("supabase") ||
      process.env.NODE_ENV === "production"
    ) {
      return { rejectUnauthorized: false };
    }
    return { rejectUnauthorized: false };
  } catch {
    return process.env.NODE_ENV === "production"
      ? { rejectUnauthorized: false }
      : false;
  }
}

export function getPool(): Pool {
  if (globalThis.__payvifyPgPool) {
    return globalThis.__payvifyPgPool;
  }

  const connectionString = process.env.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      "DATABASE_URL environment variable is not configured for PostgreSQL."
    );
  }

  const pool = new Pool({
    connectionString,
    max: 5,
    idleTimeoutMillis: 20000,
    connectionTimeoutMillis: 10000,
    allowExitOnIdle: true,
    ssl: shouldUseSsl(connectionString),
  });

  pool.on("error", (err) => {
    console.error("[Payvify DB Pool] Unexpected idle client error:", err.message);
  });

  globalThis.__payvifyPgPool = pool;
  return pool;
}

/**
 * Low-level unnamed query helper (safe for Supabase PgBouncer Transaction Pooler port 6543).
 */
export async function rawQuery<T extends QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
  client?: PoolClient
): Promise<T[]> {
  const runner = client ?? getPool();
  const res =
    params.length > 0 ? await runner.query<T>(sql, params) : await runner.query<T>(sql);
  return res.rows;
}

export async function rawQueryOne<T extends QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = [],
  client?: PoolClient
): Promise<T | null> {
  const rows = await rawQuery<T>(sql, params, client);
  return rows[0] ?? null;
}

export async function rawExecute(
  sql: string,
  params: unknown[] = [],
  client?: PoolClient
): Promise<{ rowCount: number }> {
  const runner = client ?? getPool();
  const res = params.length > 0 ? await runner.query(sql, params) : await runner.query(sql);
  return { rowCount: res.rowCount ?? 0 };
}

export async function withRawTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch {
      // Ignore rollback error if connection dropped
    }
    throw err;
  } finally {
    client.release();
  }
}

const POSTGRES_SCHEMA_DDL = `
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    email_encrypted TEXT,
    personal_key_hash TEXT NOT NULL,
    personal_key_encrypted TEXT NOT NULL,
    default_payout_wallet TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'merchant',
    status TEXT NOT NULL DEFAULT 'active',
    is_verified INTEGER NOT NULL DEFAULT 0,
    two_fa_enabled INTEGER NOT NULL DEFAULT 0,
    telegram_chat_id TEXT,
    dashboard_mode TEXT NOT NULL DEFAULT 'freelancer',
    bio TEXT,
    mode_onboarded INTEGER NOT NULL DEFAULT 0,
    referral_code TEXT,
    referred_by_user_id TEXT REFERENCES users(id),
    affiliate_rate_override DOUBLE PRECISION,
    affiliate_payout_chain TEXT NOT NULL DEFAULT 'base',
    affiliate_payout_token TEXT NOT NULL DEFAULT 'USDC',
    affiliate_payout_address TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_username_lower
    ON users (LOWER(username));

  CREATE UNIQUE INDEX IF NOT EXISTS idx_users_referral_code
    ON users(referral_code)
    WHERE referral_code IS NOT NULL AND referral_code != '';

  CREATE TABLE IF NOT EXISTS otp_challenges (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    max_attempts INTEGER NOT NULL DEFAULT 3,
    expires_at BIGINT NOT NULL,
    consumed INTEGER NOT NULL DEFAULT 0,
    metadata_json TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS merchants (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    website_url TEXT,
    api_key_prefix TEXT NOT NULL,
    api_key_hash TEXT NOT NULL UNIQUE,
    api_key_encrypted TEXT NOT NULL,
    webhook_secret_encrypted TEXT NOT NULL,
    callback_url TEXT,
    default_settlement_mode TEXT NOT NULL DEFAULT 'auto',
    wallet_base TEXT NOT NULL,
    wallet_polygon TEXT NOT NULL,
    wallet_arbitrum TEXT NOT NULL,
    wallet_bsc TEXT NOT NULL,
    wallet_base_sepolia TEXT NOT NULL,
    solana_payout_address TEXT NOT NULL DEFAULT '',
    bitcoin_payout_address TEXT NOT NULL DEFAULT '',
    litecoin_payout_address TEXT NOT NULL DEFAULT '',
    dogecoin_payout_address TEXT NOT NULL DEFAULT '',
    tron_payout_address TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS platform_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    fee_percent DOUBLE PRECISION NOT NULL DEFAULT 0.50,
    promo_zero_fee INTEGER NOT NULL DEFAULT 0,
    treasury_base TEXT NOT NULL,
    treasury_polygon TEXT NOT NULL,
    treasury_arbitrum TEXT NOT NULL,
    treasury_bsc TEXT NOT NULL,
    treasury_base_sepolia TEXT NOT NULL,
    router_base TEXT NOT NULL DEFAULT '',
    router_polygon TEXT NOT NULL DEFAULT '',
    router_arbitrum TEXT NOT NULL DEFAULT '',
    router_bsc TEXT NOT NULL DEFAULT '',
    router_base_sepolia TEXT NOT NULL DEFAULT '',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS invoices (
    id TEXT PRIMARY KEY,
    merchant_id TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    order_id TEXT NOT NULL,
    base_amount DOUBLE PRECISION NOT NULL,
    pay_amount TEXT NOT NULL,
    pay_amount_units TEXT NOT NULL,
    fee_percent DOUBLE PRECISION NOT NULL,
    fee_amount TEXT NOT NULL,
    merchant_amount TEXT NOT NULL,
    currency TEXT NOT NULL,
    network TEXT NOT NULL,
    payment_family TEXT NOT NULL DEFAULT 'evm',
    token_address TEXT NOT NULL,
    token_decimals INTEGER NOT NULL,
    settlement_mode TEXT NOT NULL,
    merchant_wallet TEXT NOT NULL,
    treasury_wallet TEXT NOT NULL,
    router_address TEXT,
    invoice_bytes32 TEXT NOT NULL,
    micro_offset INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'pending',
    tx_hash TEXT,
    payer_wallet TEXT,
    confirmations INTEGER NOT NULL DEFAULT 0,
    callback_url TEXT,
    success_url TEXT,
    metadata_json TEXT,
    allow_open_amount INTEGER NOT NULL DEFAULT 0,
    description TEXT,
    paid_at TEXT,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    created_block TEXT,
    tx_verified_at TEXT
  );

  CREATE TABLE IF NOT EXISTS webhook_logs (
    id TEXT PRIMARY KEY,
    invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    merchant_id TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    target_url TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    signature TEXT NOT NULL,
    http_status INTEGER,
    response_body TEXT,
    attempt_number INTEGER NOT NULL DEFAULT 1,
    success INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS ad_slots (
    slot_key TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    dimensions TEXT NOT NULL,
    html_code TEXT NOT NULL,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    requires_consent INTEGER NOT NULL DEFAULT 0,
    impressions INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS blog_posts (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    excerpt TEXT,
    meta_title TEXT NOT NULL,
    meta_description TEXT NOT NULL,
    canonical_url TEXT,
    focus_keyword TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'Guides',
    tags_json TEXT NOT NULL DEFAULT '[]',
    key_takeaways_json TEXT NOT NULL DEFAULT '[]',
    faq_json TEXT NOT NULL DEFAULT '[]',
    sources_json TEXT NOT NULL DEFAULT '[]',
    author_name TEXT NOT NULL,
    author_role TEXT NOT NULL,
    author_bio TEXT,
    reviewer_name TEXT NOT NULL,
    reviewer_role TEXT,
    last_reviewed_at TEXT,
    reading_time INTEGER NOT NULL DEFAULT 10,
    reading_time_min INTEGER NOT NULL DEFAULT 10,
    schema_type TEXT NOT NULL DEFAULT 'TechArticle',
    featured INTEGER NOT NULL DEFAULT 0,
    content TEXT NOT NULL,
    is_published INTEGER NOT NULL DEFAULT 1,
    publish_status TEXT NOT NULL DEFAULT 'published',
    scheduled_for TEXT,
    published_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS security_logs (
    id TEXT PRIMARY KEY,
    user_id TEXT,
    event_type TEXT NOT NULL,
    ip_address TEXT NOT NULL,
    user_agent TEXT,
    severity TEXT NOT NULL DEFAULT 'info',
    details TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    count INTEGER NOT NULL,
    reset_at BIGINT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS rpc_endpoints (
    id TEXT PRIMARY KEY,
    chain_key TEXT NOT NULL,
    label TEXT NOT NULL,
    encrypted_url TEXT NOT NULL,
    priority INTEGER NOT NULL DEFAULT 1,
    is_enabled INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'healthy',
    last_latency_ms INTEGER,
    last_block_number TEXT,
    failure_count INTEGER NOT NULL DEFAULT 0,
    last_error TEXT,
    cooldown_until TEXT,
    last_checked_at TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS system_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_audit_logs (
    id TEXT PRIMARY KEY,
    admin_user_id TEXT NOT NULL,
    admin_username TEXT NOT NULL,
    actor_email TEXT,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    details_json TEXT NOT NULL,
    metadata_json JSONB,
    ip_address TEXT NOT NULL,
    user_agent TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_2fa_settings (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    totp_enabled INTEGER NOT NULL DEFAULT 0,
    totp_secret_encrypted TEXT,
    totp_pending_secret_encrypted TEXT,
    telegram_enabled INTEGER NOT NULL DEFAULT 0,
    telegram_chat_id TEXT,
    active_mode TEXT NOT NULL DEFAULT 'none',
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS admin_recovery_codes (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    code_salt TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS aml_screened_addresses (
    id TEXT PRIMARY KEY,
    address TEXT UNIQUE NOT NULL,
    chain_scope TEXT NOT NULL DEFAULT 'all',
    risk_category TEXT NOT NULL,
    source TEXT NOT NULL DEFAULT 'admin_manual',
    reason TEXT,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS aml_screening_events (
    id TEXT PRIMARY KEY,
    address TEXT NOT NULL,
    context TEXT NOT NULL,
    invoice_id TEXT,
    action_taken TEXT NOT NULL,
    risk_category TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS contact_messages (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    category TEXT NOT NULL,
    subject TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    admin_notes TEXT,
    reply_body TEXT,
    replied_at TEXT,
    replied_by TEXT,
    email_delivery_status TEXT NOT NULL DEFAULT 'pending',
    ip_hash TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS guides (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    title TEXT NOT NULL,
    subtitle TEXT NOT NULL,
    meta_title TEXT NOT NULL,
    meta_description TEXT NOT NULL,
    difficulty_level TEXT NOT NULL,
    learning_track TEXT NOT NULL,
    track_order INTEGER NOT NULL DEFAULT 1,
    estimated_minutes INTEGER NOT NULL DEFAULT 8,
    prerequisites_json TEXT NOT NULL DEFAULT '[]',
    key_takeaways_json TEXT NOT NULL DEFAULT '[]',
    intro_markdown TEXT NOT NULL,
    steps_json TEXT NOT NULL,
    deep_dive_markdown TEXT NOT NULL,
    faq_json TEXT NOT NULL DEFAULT '[]',
    sources_json TEXT NOT NULL DEFAULT '[]',
    related_links_json TEXT NOT NULL DEFAULT '[]',
    author_name TEXT NOT NULL,
    author_role TEXT NOT NULL,
    reviewer_name TEXT NOT NULL,
    reviewer_role TEXT NOT NULL,
    last_reviewed_at TEXT NOT NULL,
    publish_status TEXT NOT NULL DEFAULT 'published',
    scheduled_for TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS affiliate_clicks (
    id TEXT PRIMARY KEY,
    referrer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    referral_code TEXT NOT NULL,
    landing_path TEXT NOT NULL DEFAULT '/',
    visitor_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS affiliate_commissions (
    id TEXT PRIMARY KEY,
    referrer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    referred_merchant_id TEXT NOT NULL REFERENCES merchants(id) ON DELETE CASCADE,
    invoice_id TEXT UNIQUE NOT NULL,
    chain TEXT NOT NULL,
    token TEXT NOT NULL,
    invoice_usd_amount DOUBLE PRECISION NOT NULL,
    protocol_fee_usd DOUBLE PRECISION NOT NULL,
    commission_rate DOUBLE PRECISION NOT NULL,
    commission_usd DOUBLE PRECISION NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    payout_batch_id TEXT,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS affiliate_payouts (
    id TEXT PRIMARY KEY,
    affiliate_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    amount_usd DOUBLE PRECISION NOT NULL,
    payout_chain TEXT NOT NULL,
    payout_token TEXT NOT NULL,
    payout_address TEXT NOT NULL,
    tx_hash TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'completed',
    paid_by_admin_id TEXT NOT NULL,
    notes TEXT,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_merchants_user ON merchants(user_id);
  CREATE INDEX IF NOT EXISTS idx_invoices_merchant ON invoices(merchant_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_invoices_status ON invoices(status, expires_at);
  CREATE INDEX IF NOT EXISTS idx_webhook_logs_invoice ON webhook_logs(invoice_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_webhook_logs_merchant ON webhook_logs(merchant_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_blog_published ON blog_posts(is_published, published_at DESC);
  CREATE INDEX IF NOT EXISTS idx_security_logs_created ON security_logs(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_rpc_endpoints_chain ON rpc_endpoints(chain_key, priority ASC);
  CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_aml_addresses_lookup ON aml_screened_addresses(address, is_active);
  CREATE INDEX IF NOT EXISTS idx_aml_events_created ON aml_screening_events(created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_contact_messages_status ON contact_messages(status, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_guides_track ON guides(learning_track, track_order ASC);
  CREATE INDEX IF NOT EXISTS idx_guides_publish ON guides(publish_status, scheduled_for);
  CREATE INDEX IF NOT EXISTS idx_aff_clicks_ref ON affiliate_clicks(referrer_user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_aff_comm_ref ON affiliate_commissions(referrer_user_id, status, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_aff_payouts_user ON affiliate_payouts(affiliate_user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_admin_audit_action ON admin_audit_logs(action, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_admin_recovery_user ON admin_recovery_codes(user_id, used_at);
`;

const POSTGRES_SAFE_COLUMN_MIGRATIONS = `
  ALTER TABLE users ADD COLUMN IF NOT EXISTS dashboard_mode TEXT NOT NULL DEFAULT 'freelancer';
  ALTER TABLE users ADD COLUMN IF NOT EXISTS bio TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS mode_onboarded INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS referral_code TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS referred_by_user_id TEXT REFERENCES users(id);
  ALTER TABLE users ADD COLUMN IF NOT EXISTS affiliate_rate_override DOUBLE PRECISION;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS affiliate_payout_chain TEXT NOT NULL DEFAULT 'base';
  ALTER TABLE users ADD COLUMN IF NOT EXISTS affiliate_payout_token TEXT NOT NULL DEFAULT 'USDC';
  ALTER TABLE users ADD COLUMN IF NOT EXISTS affiliate_payout_address TEXT NOT NULL DEFAULT '';

  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS solana_payout_address TEXT NOT NULL DEFAULT '';
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS bitcoin_payout_address TEXT NOT NULL DEFAULT '';

  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS allow_open_amount INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS description TEXT;
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS payment_family TEXT NOT NULL DEFAULT 'evm';
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tx_verified_at TEXT;

  ALTER TABLE ad_slots ADD COLUMN IF NOT EXISTS requires_consent INTEGER NOT NULL DEFAULT 0;

  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS excerpt TEXT;
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS canonical_url TEXT;
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS tags_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS key_takeaways_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS sources_json TEXT NOT NULL DEFAULT '[]';
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS author_bio TEXT;
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS reviewer_role TEXT;
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS last_reviewed_at TEXT;
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS reading_time_min INTEGER NOT NULL DEFAULT 10;
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS schema_type TEXT NOT NULL DEFAULT 'TechArticle';
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS featured INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS publish_status TEXT NOT NULL DEFAULT 'published';
  ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS scheduled_for TEXT;

  ALTER TABLE admin_audit_logs ADD COLUMN IF NOT EXISTS actor_email TEXT;
  ALTER TABLE admin_audit_logs ADD COLUMN IF NOT EXISTS user_agent TEXT;
  ALTER TABLE admin_audit_logs ADD COLUMN IF NOT EXISTS metadata_json JSONB;
`;

async function backfillMissingReferralCodes(): Promise<void> {
  const missingRefUsers = await rawQuery<{ id: string }>(
    "SELECT id FROM users WHERE referral_code IS NULL OR referral_code = ''"
  );
  if (missingRefUsers.length === 0) return;

  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (const u of missingRefUsers) {
    let assigned = "";
    for (let i = 0; i < 25; i++) {
      let code = "PVF";
      for (let c = 0; c < 6; c++) {
        code += alphabet[Math.floor(Math.random() * alphabet.length)];
      }
      const exists = await rawQueryOne<{ id: string }>(
        "SELECT id FROM users WHERE referral_code = $1 LIMIT 1",
        [code]
      );
      if (!exists) {
        assigned = code;
        break;
      }
    }
    if (!assigned) {
      assigned = `PVF${u.id.replace(/[^a-zA-Z0-9]/g, "").slice(-6).toUpperCase()}`;
    }
    await rawExecute(
      "UPDATE users SET referral_code = $1 WHERE id = $2",
      [assigned, u.id]
    );
  }
}

/**
 * One on-chain transaction may settle one invoice. The index covers settled
 * invoices only: a hash a payer merely submitted is an unverified hint and must
 * not be able to reserve a transaction that belongs to someone else's invoice.
 * The expression matches `NORMALIZED_TX_HASH_SQL` in `invoice-settlement.ts`.
 */
const PAID_TX_UNIQUE_INDEX_DDL = `
  CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_paid_tx_unique
    ON invoices (network, (CASE WHEN network = 'solana' THEN tx_hash ELSE LOWER(tx_hash) END))
    WHERE status = 'paid' AND tx_hash IS NOT NULL
`;

/**
 * Telegram hub (see telegram-hub.ts): one-click link tokens, the chats that
 * talked to the bot (which replaces getUpdates once the webhook is active), and
 * per-user notification settings.
 */
const TELEGRAM_HUB_DDL = `
  ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_username TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_prefs TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_pending_chat_id TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_pending_username TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS telegram_pending_at TEXT;
  CREATE TABLE IF NOT EXISTS telegram_link_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    purpose TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    used_at TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_telegram_link_tokens_user ON telegram_link_tokens (user_id);
  ALTER TABLE telegram_link_tokens ENABLE ROW LEVEL SECURITY;
  CREATE TABLE IF NOT EXISTS telegram_chats (
    chat_id TEXT PRIMARY KEY,
    username TEXT,
    first_name TEXT,
    chat_type TEXT,
    last_command TEXT,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL
  );
  ALTER TABLE telegram_chats ENABLE ROW LEVEL SECURITY;
`;

/**
 * Fees that could not be taken on-chain (see fee-ledger.ts). Rows are signed:
 * positive is owed, negative is paid. One row per invoice and kind, so settling
 * the same invoice twice cannot record the fee twice.
 */
const FEE_LEDGER_DDL = `
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'payment';
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS allow_direct_settlement INTEGER NOT NULL DEFAULT 0;
  CREATE TABLE IF NOT EXISTS fee_ledger (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    merchant_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    amount_usd NUMERIC(18,6) NOT NULL,
    invoice_id TEXT,
    network TEXT,
    note TEXT,
    created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_fee_ledger_invoice_kind
    ON fee_ledger (invoice_id, kind) WHERE invoice_id IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_fee_ledger_user ON fee_ledger (user_id);
  ALTER TABLE fee_ledger ENABLE ROW LEVEL SECURITY;
`;

/**
 * Schema changes for databases that already exist. The bootstrap fast path skips
 * all DDL once the content is seeded, so each change here carries a marker key in
 * `system_settings`; a missing marker sends the next cold start down the full
 * path, which applies the statement and records the marker.
 *
 * A failing statement is logged and retried on a later cold start instead of
 * taking the application down.
 */
/**
 * Invoices the customer completes at checkout: created without a network and
 * coin, which stay NULL until the customer picks them (see invoice-rail.ts).
 * Existing rows keep their values; dropping NOT NULL changes nothing in them.
 */
const UNIVERSAL_CHECKOUT_DDL = `
  ALTER TABLE invoices ALTER COLUMN network DROP NOT NULL;
  ALTER TABLE invoices ALTER COLUMN currency DROP NOT NULL;
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS customer_rail INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS rail_network_filter TEXT;
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS rail_currency_filter TEXT;
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS amount_currency TEXT NOT NULL DEFAULT 'USD';
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS requested_amount DOUBLE PRECISION;
`;

const ALT_CHAIN_PAYOUTS_DDL = `
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS litecoin_payout_address TEXT NOT NULL DEFAULT '';
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS dogecoin_payout_address TEXT NOT NULL DEFAULT '';
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS tron_payout_address TEXT NOT NULL DEFAULT '';
`;

const WHITELABEL_MEDIA_TOUR_DDL = `
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS is_whitelabel INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS whitelabel_brand_name TEXT;
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS whitelabel_logo_asset TEXT;
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS whitelabel_accent_color TEXT;
  ALTER TABLE merchants ADD COLUMN IF NOT EXISTS whitelabel_support_email TEXT;
  ALTER TABLE users ADD COLUMN IF NOT EXISTS guided_tour_state TEXT;
  CREATE TABLE IF NOT EXISTS image_assets (
    id TEXT PRIMARY KEY,
    owner_type TEXT NOT NULL,
    owner_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    content_type TEXT NOT NULL,
    bytes BYTEA NOT NULL,
    width INTEGER,
    height INTEGER,
    size_bytes INTEGER NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_image_assets_owner ON image_assets (owner_type, owner_id);
  ALTER TABLE image_assets ENABLE ROW LEVEL SECURITY;
`;

/**
 * Visit counting without cookies (see analytics.ts): one row per page view,
 * with no address and no user agent. The report reads by day range and the
 * live count and retention read by time. No policies: the table is reachable
 * only through this server's connection, never through the public API roles.
 */
const PAGE_VIEWS_DDL = `
  CREATE TABLE IF NOT EXISTS page_views (
    id TEXT PRIMARY KEY,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    day DATE NOT NULL,
    path TEXT NOT NULL,
    referrer_host TEXT,
    country TEXT,
    device TEXT NOT NULL,
    browser TEXT NOT NULL,
    visitor_hash TEXT NOT NULL,
    utm_source TEXT,
    utm_medium TEXT,
    utm_campaign TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_page_views_created ON page_views (created_at);
  CREATE INDEX IF NOT EXISTS idx_page_views_day_path ON page_views (day, path);
  ALTER TABLE page_views ENABLE ROW LEVEL SECURITY;
`;

/**
 * Round 3 (one marker, every statement idempotent). The only data change is
 * the header banner text, and only while it still holds the seeded wording
 * (USDC and USDT on four networks); a banner the admin edited is left alone.
 * The new wording states the coin and network counts and the fee as settings
 * tokens (settings-text.ts), as seed-ad-slots.ts does.
 *
 * - idx_invoices_open_amount_unique: no two open invoices ask for the same
 *   amount of the same coin on the same address (see unique-amounts.ts). It
 *   covers every amount the application made unique (`micro_offset > 0`):
 *   direct transfers matched by amount, Bitcoin invoices in both settlement
 *   modes, and Solana fee-balance payments into the platform's address. A
 *   store's Solana payments carry the invoice's reference key and router
 *   payments name the invoice in their event, so they get no offset and are
 *   left out. Before round 3 only direct stablecoin transfers outside Solana
 *   got an offset, and their amounts were already kept apart; market-priced
 *   rows from then have no offset and are left out, so the index builds
 *   whatever is open when it is created.
 * - idx_invoices_merchant_order: the idempotent create looks up a store's open
 *   invoice for an order_id.
 * - idx_security_logs_user_created, idx_admin_audit_target: account and
 *   merchant views read these by user and by target.
 * - invoices.last_scanned_at: when the payment sweep last looked at an invoice.
 *
 * (merchant_id, created_at DESC) is already covered by idx_invoices_merchant.
 */
const SCHEMA_ROUND3_DDL = `
  ALTER TABLE invoices ADD COLUMN IF NOT EXISTS last_scanned_at TEXT;
  CREATE INDEX IF NOT EXISTS idx_invoices_merchant_order ON invoices (merchant_id, order_id);
  CREATE INDEX IF NOT EXISTS idx_security_logs_user_created ON security_logs (user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_admin_audit_target ON admin_audit_logs (target);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_invoices_open_amount_unique
    ON invoices (network, LOWER(merchant_wallet), currency, pay_amount_units)
    WHERE status IN ('pending', 'confirming')
      AND micro_offset > 0;
  UPDATE ad_slots
     SET html_code = REPLACE(REPLACE(html_code,
           'Accept USDC & USDT Globally at 0.50% Flat Fee',
           'Accept {{coin_count}} Coins on {{network_count}} Networks at a {{fee_percent,dp2}} Flat Fee'),
           'Instant Layer-2 settlement straight to your own wallet on Base, Polygon, Arbitrum & BSC.',
           'USDC, USDT, BTC, ETH, SOL and more, straight to your own wallet: no custody, no chargebacks.'),
         updated_at = to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
   WHERE slot_key = 'header_banner'
     AND position('Accept USDC & USDT Globally at 0.50% Flat Fee' in html_code) > 0;
`;

/**
 * An account's own fee-balance limit, set by the operator on the merchant
 * profile; NULL (every existing row) keeps the platform-wide limit. No
 * default, so adding the column is a catalog change with no table rewrite;
 * the CHECK is validated with one read of the table, where every row is NULL.
 * Its range is the one the admin API accepts and the invoice gate clamps to
 * (FEE_BALANCE_LIMIT_MIN_USD and FEE_BALANCE_LIMIT_MAX_USD in fee-ledger.ts),
 * so a value written by hand cannot make the SQL counts of accounts at their
 * limit disagree with the gate.
 */
const FEE_LIMIT_OVERRIDE_DDL = `
  ALTER TABLE users ADD COLUMN IF NOT EXISTS fee_balance_limit_usd NUMERIC(18,2)
    CONSTRAINT users_fee_balance_limit_usd_range
    CHECK (fee_balance_limit_usd IS NULL OR fee_balance_limit_usd BETWEEN 1 AND 100000);
`;

const MARKED_SCHEMA_MIGRATIONS: ReadonlyArray<{ key: string; sql: string }> = [
  { key: "schema_paid_tx_unique_v1", sql: PAID_TX_UNIQUE_INDEX_DDL },
  {
    key: "schema_invoice_tx_verified_v1",
    sql: "ALTER TABLE invoices ADD COLUMN IF NOT EXISTS tx_verified_at TEXT",
  },
  { key: "schema_fee_ledger_v1", sql: FEE_LEDGER_DDL },
  { key: "schema_telegram_hub_v1", sql: TELEGRAM_HUB_DDL },
  { key: "schema_universal_checkout_v1", sql: UNIVERSAL_CHECKOUT_DDL },
  {
    key: "schema_affiliate_payout_tx_unique_v1",
    sql: "CREATE UNIQUE INDEX IF NOT EXISTS idx_affiliate_payouts_chain_tx ON affiliate_payouts (payout_chain, lower(tx_hash))",
  },
  // Payout addresses for Litecoin, Dogecoin and TRON. A constant default makes
  // each ADD COLUMN a catalog change: no table rewrite.
  { key: "schema_alt_chain_payouts_v1", sql: ALT_CHAIN_PAYOUTS_DDL },
  // White-label checkout settings, uploaded images (stored as WebP) and the
  // guided tour's per-user state.
  { key: "schema_whitelabel_media_tour_v1", sql: WHITELABEL_MEDIA_TOUR_DDL },
  { key: "schema_page_views_v1", sql: PAGE_VIEWS_DDL },
  { key: "schema_round3_v1", sql: SCHEMA_ROUND3_DDL },
  // An account's own fee-balance limit, from $1 to $100,000 (see FEE_LIMIT_OVERRIDE_DDL).
  { key: "schema_fee_limit_override_v1", sql: FEE_LIMIT_OVERRIDE_DDL },
];

/** Keys of every marked schema migration, for read-only health checks. */
export const MARKED_SCHEMA_MIGRATION_KEYS: readonly string[] = MARKED_SCHEMA_MIGRATIONS.map((m) => m.key);

async function applyMarkedSchemaMigrations(): Promise<void> {
  for (const migration of MARKED_SCHEMA_MIGRATIONS) {
    try {
      await rawExecute(migration.sql);
      await rawExecute(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ($1, 'applied', $2)
         ON CONFLICT (key) DO NOTHING`,
        [migration.key, new Date().toISOString()]
      );
    } catch (err) {
      console.error(
        `[Payvify DB] Schema migration ${migration.key} failed:`,
        err instanceof Error ? err.message : err
      );
    }
  }
}

/**
 * Applies the text corrections in content-corrections.ts to stored articles and
 * guides. The original of every changed column is kept in
 * `content_corrections_backup`, so a correction can be reversed by copying it
 * back. Safe to run again: corrected text no longer matches any rule, and an
 * existing backup row is never overwritten.
 *
 * Returns false when it could not complete, so the marker is not recorded and a
 * later cold start tries again.
 */
async function applyStoredContentCorrections(): Promise<boolean> {
  try {
    await rawExecute(
      `CREATE TABLE IF NOT EXISTS content_corrections_backup (
         table_name TEXT NOT NULL,
         row_id TEXT NOT NULL,
         column_name TEXT NOT NULL,
         original TEXT NOT NULL,
         corrected_at TEXT NOT NULL,
         PRIMARY KEY (table_name, row_id, column_name)
       )`
    );
    // No policies: the table is reachable only through this server's connection.
    await rawExecute(
      "ALTER TABLE content_corrections_backup ENABLE ROW LEVEL SECURITY"
    );

    let changedColumns = 0;
    for (const table of ["blog_posts", "guides"] as const) {
      const rows = await rawQuery<Record<string, unknown>>(
        `SELECT * FROM ${table}`
      );
      for (const row of rows) {
        const rowId = String(row.id ?? "");
        if (!rowId) continue;
        for (const change of correctContentRow(row)) {
          // The column name comes from the row's own keys; it is still checked
          // before being placed in SQL.
          if (!/^[a-z_][a-z0-9_]*$/.test(change.column)) continue;
          await rawExecute(
            `INSERT INTO content_corrections_backup
               (table_name, row_id, column_name, original, corrected_at)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (table_name, row_id, column_name) DO NOTHING`,
            [table, rowId, change.column, change.original, new Date().toISOString()]
          );
          await rawExecute(
            `UPDATE ${table} SET ${change.column} = $1 WHERE id = $2 AND ${change.column} = $3`,
            [change.corrected, rowId, change.original]
          );
          changedColumns++;
        }
      }
    }
    if (changedColumns > 0) {
      console.log(
        `[Payvify DB] Content corrections applied to ${changedColumns} column(s).`
      );
    }
    return true;
  } catch (err) {
    console.error(
      "[Payvify DB] Content corrections failed:",
      err instanceof Error ? err.message : err
    );
    return false;
  }
}

/**
 * Applies the search titles and descriptions in content-seo-metadata.ts. A
 * change applies only while the stored text is still the text it replaces,
 * read at the WRITTEN settings (a seed text that states the fee as
 * {{fee_percent}} matches the "0.5%" of the text it replaces), and the
 * original is copied to content_corrections_backup first. Safe to run again:
 * once applied, no change matches. Returns false when it could not complete,
 * so the marker is not recorded and a later cold start tries again.
 */
export async function applyContentSeoMetadata(): Promise<{ ok: boolean; changed: number }> {
  try {
    await rawExecute(
      `CREATE TABLE IF NOT EXISTS content_corrections_backup (
         table_name TEXT NOT NULL,
         row_id TEXT NOT NULL,
         column_name TEXT NOT NULL,
         original TEXT NOT NULL,
         corrected_at TEXT NOT NULL,
         PRIMARY KEY (table_name, row_id, column_name)
       )`
    );
    let changed = 0;
    const now = new Date().toISOString();
    for (const change of CONTENT_SEO_METADATA_CHANGES) {
      // Table and column names come from these two fixed lists only.
      const table = change.table === "guides" ? "guides" : "blog_posts";
      const edits = [
        ["meta_title", change.title],
        ["meta_description", change.description],
      ] as const;
      for (const [column, edit] of edits) {
        if (!edit) continue;
        const rows = await rawQuery<{ id: string; value: string | null }>(
          `SELECT id, ${column} AS value FROM ${table} WHERE slug = $1`,
          [change.slug]
        );
        for (const row of rows) {
          if (typeof row.value !== "string" || row.value === edit.to || !readsTheSame(row.value, edit.from)) continue;
          await rawExecute(
            `INSERT INTO content_corrections_backup (table_name, row_id, column_name, original, corrected_at)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (table_name, row_id, column_name) DO NOTHING`,
            [table, row.id, column, row.value, now]
          );
          // The exact value read: a title edited meanwhile is left alone.
          const res = await rawExecute(
            `UPDATE ${table} SET ${column} = $1 WHERE id = $2 AND ${column} = $3`,
            [edit.to, row.id, row.value]
          );
          changed += res.rowCount;
        }
      }
    }
    if (changed > 0) {
      console.log(`[Payvify DB] Search titles and descriptions updated: ${changed} column(s).`);
    }
    return { ok: true, changed };
  } catch (err) {
    console.error(
      "[Payvify DB] Search metadata update failed:",
      err instanceof Error ? err.message : err
    );
    return { ok: false, changed: 0 };
  }
}

/**
 * Replaces the seeded individual bylines with Payvify team bylines (see
 * content-bylines.ts). Runs once: after its marker is recorded a later
 * bootstrap leaves bylines alone, so an admin's own edits are never undone.
 * Every changed value is copied to content_corrections_backup first.
 */
export async function applyContentBylines(): Promise<{ ok: boolean; changed: number }> {
  try {
    const done = await rawQueryOne<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM system_settings WHERE key = $1",
      [CONTENT_BYLINES_MARKER_KEY]
    );
    if (Number(done?.n) > 0) return { ok: true, changed: 0 };
    await rawExecute(
      `CREATE TABLE IF NOT EXISTS content_corrections_backup (
         table_name TEXT NOT NULL,
         row_id TEXT NOT NULL,
         column_name TEXT NOT NULL,
         original TEXT NOT NULL,
         corrected_at TEXT NOT NULL,
         PRIMARY KEY (table_name, row_id, column_name)
       )`
    );
    const now = new Date().toISOString();
    let changed = 0;
    // Table and column names below come from fixed lists only.
    const backup = (table: string, column: string, where: string, params: unknown[]) =>
      rawExecute(
        `INSERT INTO content_corrections_backup (table_name, row_id, column_name, original, corrected_at)
         SELECT '${table}', id, '${column}', COALESCE(${column}, ''), '${now}' FROM ${table} WHERE ${where}
         ON CONFLICT (table_name, row_id, column_name) DO NOTHING`,
        params
      );
    for (const table of ["blog_posts", "guides"] as const) {
      for (const person of BYLINE_REPLACEMENTS) {
        await backup(table, "author_name", "author_name = $1", [person.from]);
        changed += (
          await rawExecute(`UPDATE ${table} SET author_name = $1 WHERE author_name = $2`, [person.to, person.from])
        ).rowCount;
        const reviewerMatch = "btrim(split_part(reviewer_name, ',', 1)) = $1";
        await backup(table, "reviewer_name", reviewerMatch, [person.from]);
        changed += (
          await rawExecute(
            `UPDATE ${table} SET reviewer_name = $1 WHERE btrim(split_part(reviewer_name, ',', 1)) = $2`,
            [person.to, person.from]
          )
        ).rowCount;
      }
      for (const team of TEAM_BYLINES) {
        const columns: Array<[string, string, string]> = [
          ["author_role", "author_name", team.role],
          ["reviewer_role", "reviewer_name", team.role],
        ];
        if (table === "blog_posts") columns.push(["author_bio", "author_name", team.bio]);
        for (const [column, nameColumn, value] of columns) {
          const where = `${nameColumn} = $1 AND ${column} IS DISTINCT FROM $2`;
          await backup(table, column, where, [team.name, value]);
          changed += (
            await rawExecute(`UPDATE ${table} SET ${column} = $2 WHERE ${where}`, [team.name, value])
          ).rowCount;
        }
      }
    }
    if (changed > 0) {
      console.log(`[Payvify DB] Team bylines applied: ${changed} value(s).`);
    }
    return { ok: true, changed };
  } catch (err) {
    console.error(
      "[Payvify DB] Byline update failed:",
      err instanceof Error ? err.message : err
    );
    return { ok: false, changed: 0 };
  }
}

/**
 * Adds the articles and guides of the content calendar as scheduled posts,
 * once: the marker is checked first, so a post the operator later deletes
 * is not put back by a future bootstrap. Existing slugs are never touched.
 */
export async function applyContentVerticals(): Promise<{ ok: boolean; inserted: number }> {
  try {
    const done = await rawQueryOne<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM system_settings WHERE key = $1",
      [CONTENT_VERTICALS_MARKER_KEY]
    );
    if (Number(done?.n) > 0) return { ok: true, inserted: 0 };
    const baseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/$/, "");
    const now = new Date().toISOString();
    const inserted = await withRawTransaction(async (client) => {
      let count = 0;
      for (const a of VERTICAL_ARTICLES) {
        const res = await rawExecute(
          `INSERT INTO blog_posts (
             id, title, slug, excerpt, meta_title, meta_description, canonical_url,
             focus_keyword, category, tags_json, key_takeaways_json, faq_json, sources_json,
             author_name, author_role, author_bio, reviewer_name, reviewer_role,
             last_reviewed_at, reading_time, reading_time_min, schema_type, featured,
             content, is_published, publish_status, scheduled_for, published_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6, $7,
             $8, $9, $10, $11, $12, $13,
             $14, $15, $16, $17, $18,
             $19, $20, $20, $21, 0,
             $22, 1, 'scheduled', $23, $23, $24
           ) ON CONFLICT (slug) DO NOTHING`,
          [
            a.id,
            a.title,
            a.slug,
            a.excerpt,
            a.meta_title,
            a.meta_description,
            `${baseUrl}/blog/${a.slug}`,
            a.focus_keyword,
            a.category,
            JSON.stringify(a.tags),
            JSON.stringify(a.key_takeaways),
            JSON.stringify(a.faqs),
            JSON.stringify(a.sources),
            a.author_name,
            a.author_role,
            a.author_bio,
            a.reviewer_name,
            a.reviewer_role,
            a.scheduled_for,
            a.reading_time_min,
            a.schema_type,
            a.content,
            a.scheduled_for,
            now,
          ],
          client
        );
        count += res.rowCount;
      }
      for (const g of VERTICAL_GUIDES) {
        const res = await rawExecute(
          `INSERT INTO guides (
             id, slug, title, subtitle, meta_title, meta_description,
             difficulty_level, learning_track, track_order, estimated_minutes,
             prerequisites_json, key_takeaways_json, intro_markdown, steps_json,
             deep_dive_markdown, faq_json, sources_json, related_links_json,
             author_name, author_role, reviewer_name, reviewer_role, last_reviewed_at,
             publish_status, scheduled_for, created_at, updated_at
           ) VALUES (
             $1, $2, $3, $4, $5, $6,
             $7, $8, $9, $10,
             $11, $12, $13, $14,
             $15, $16, $17, $18,
             $19, $20, $21, $22, $23,
             'scheduled', $23, $24, $24
           ) ON CONFLICT (slug) DO NOTHING`,
          [
            g.id,
            g.slug,
            g.title,
            g.subtitle,
            g.meta_title,
            g.meta_description,
            g.difficulty_level,
            g.learning_track,
            g.track_order,
            g.estimated_minutes,
            JSON.stringify(g.prerequisites),
            JSON.stringify(g.key_takeaways),
            g.intro_markdown,
            JSON.stringify(g.steps),
            g.deep_dive_markdown,
            JSON.stringify(g.faqs),
            JSON.stringify(g.sources),
            JSON.stringify(g.related_links),
            g.author_name,
            g.author_role,
            g.reviewer_name,
            g.reviewer_role,
            g.scheduled_for,
            now,
          ],
          client
        );
        count += res.rowCount;
      }
      return count;
    });
    if (inserted > 0) {
      console.log(`[Payvify DB] Content calendar: ${inserted} scheduled article(s) and guide(s) added.`);
    }
    return { ok: true, inserted };
  } catch (err) {
    console.error(
      "[Payvify DB] Content calendar insert failed:",
      err instanceof Error ? err.message : err
    );
    return { ok: false, inserted: 0 };
  }
}

/** A row changed between the read and the write; it is left for a later run. */
class ContentRowChangedError extends Error {}

/**
 * Writes settings tokens into the stored articles and guides, the header
 * banner and the blog sidebar ad (content-settings-tokens.ts): every
 * visitor-facing column then reads exactly as before at the WRITTEN settings,
 * and follows the super admin from then on.
 * Row by row, each in a short transaction with a lock timeout, so no row stays
 * locked for long. The UPDATE names the exact values it read: a row edited
 * meanwhile is left alone and the step reports itself incomplete. Before a
 * column changes, its stored text is copied to content_corrections_backup,
 * under the column's own name when that column has no backup yet (the table
 * keeps a column's first original, as every content step does) and otherwise
 * under "<column>@<marker key>". Safe to run again: a converted column has
 * nothing left to convert. ok is false when a row could not be written, so the
 * marker is not recorded and a later cold start tries again. Runs once per
 * CONTENT_CORRECTIONS_MARKER_KEY: once that marker is recorded, a bootstrap
 * started for another missing marker leaves the stored text alone, so a
 * figure the admin writes later stays as the admin wrote it.
 */
export async function applyContentSettingsTokens(): Promise<{ ok: boolean; changed: number; failed: number }> {
  try {
    const done = await rawQueryOne<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM system_settings WHERE key = $1",
      [CONTENT_CORRECTIONS_MARKER_KEY]
    );
    if (Number(done?.n) > 0) return { ok: true, changed: 0, failed: 0 };
    await rawExecute(
      `CREATE TABLE IF NOT EXISTS content_corrections_backup (
         table_name TEXT NOT NULL,
         row_id TEXT NOT NULL,
         column_name TEXT NOT NULL,
         original TEXT NOT NULL,
         corrected_at TEXT NOT NULL,
         PRIMARY KEY (table_name, row_id, column_name)
       )`
    );
    const now = new Date().toISOString();
    let changed = 0;
    let failed = 0;
    for (const table of SETTINGS_TOKEN_TABLES) {
      const keyColumn = SETTINGS_TOKEN_KEY_COLUMN[table];
      const select = selectSettingsTokenRows(table);
      const rows = await rawQuery<Record<string, unknown>>(select.sql, select.params);
      for (const row of rows) {
        const rowKey = String(row[keyColumn] ?? "");
        try {
          // Planned inside the try: a row the planner cannot handle is logged
          // and counted as failed, and the other rows still go ahead.
          const plan = planSettingsTokenRow(table, row);
          // Table and column names come from the fixed lists of the planner; checked again here.
          const changes = plan.changes.filter((c) => /^[a-z_][a-z0-9_]*$/.test(c.column));
          if (changes.length === 0) continue;
          await withRawTransaction(async (client) => {
            // Short waits only: a row another writer holds is left for a later run.
            await client.query("SET LOCAL lock_timeout = '2s'; SET LOCAL statement_timeout = '20s'");
            for (const change of changes) {
              const first = await rawExecute(
                `INSERT INTO content_corrections_backup (table_name, row_id, column_name, original, corrected_at)
                 VALUES ($1, $2, $3, $4, $5)
                 ON CONFLICT (table_name, row_id, column_name) DO NOTHING`,
                [table, plan.key, change.column, change.original, now],
                client
              );
              if (first.rowCount === 0) {
                await rawExecute(
                  `INSERT INTO content_corrections_backup (table_name, row_id, column_name, original, corrected_at)
                   VALUES ($1, $2, $3, $4, $5)
                   ON CONFLICT (table_name, row_id, column_name) DO NOTHING`,
                  [table, plan.key, `${change.column}@${CONTENT_CORRECTIONS_MARKER_KEY}`, change.original, now],
                  client
                );
              }
            }
            const n = changes.length;
            const sets = changes.map((c, i) => `${c.column} = $${i + 1}`).join(", ");
            const guards = changes.map((c, i) => `${c.column} = $${n + 2 + i}`).join(" AND ");
            const res = await rawExecute(
              `UPDATE ${table} SET ${sets} WHERE ${keyColumn} = $${n + 1} AND ${guards}`,
              [...changes.map((c) => c.updated), plan.key, ...changes.map((c) => c.original)],
              client
            );
            if (res.rowCount !== 1) throw new ContentRowChangedError("the row changed since it was read");
          });
          changed += changes.length;
        } catch (err) {
          failed++;
          console.error(
            `[Payvify DB] Settings tokens: ${table} ${rowKey} left for a later run:`,
            err instanceof Error ? err.message : err
          );
        }
      }
    }
    if (changed > 0) {
      console.log(`[Payvify DB] Settings tokens written into ${changed} stored column(s).`);
    }
    return { ok: failed === 0, changed, failed };
  } catch (err) {
    console.error(
      "[Payvify DB] Settings tokens step failed:",
      err instanceof Error ? err.message : err
    );
    return { ok: false, changed: 0, failed: 0 };
  }
}

async function runBootstrap(forceFullSeed: boolean): Promise<void> {
  if (!forceFullSeed) {
    try {
      // Ready means: every schema migration and the content seed have been
      // recorded. Row counts are deliberately not part of this, so removing
      // content never sends a cold start back through DDL and seeding.
      const probe = await rawQueryOne<{
        s: number;
        s9: number;
        txu: number;
        seeded: number;
      }>(
        `SELECT
          (SELECT COUNT(*)::int FROM system_settings WHERE key = 'affiliate_enabled') AS s,
          (SELECT COUNT(*)::int FROM system_settings WHERE key = 'sprint9_schema_v1') AS s9,
          (SELECT COUNT(*)::int FROM system_settings WHERE key = ANY($1::text[])) AS txu,
          (SELECT COUNT(*)::int FROM system_settings WHERE key = $2) AS seeded`,
        [
          [
            ...MARKED_SCHEMA_MIGRATIONS.map((m) => m.key),
            CONTENT_CORRECTIONS_MARKER_KEY,
            CONTENT_SEO_METADATA_MARKER_KEY,
            CONTENT_BYLINES_MARKER_KEY,
            CONTENT_VERTICALS_MARKER_KEY,
          ],
          CONTENT_SEED_MARKER_KEY,
        ]
      );
      if (
        probe &&
        Number(probe.s) >= 1 &&
        Number(probe.s9) >= 1 &&
        Number(probe.txu) >= MARKED_SCHEMA_MIGRATIONS.length + 4 &&
        Number(probe.seeded) >= 1
      ) {
        globalThis.__payvifyDbReady = true;
        return;
      }
    } catch {
      // Tables or columns not initialized yet; fall through to full DDL + idempotent seed.
    }
  }

  const pool = getPool();
  await pool.query(POSTGRES_SCHEMA_DDL);
  await pool.query(POSTGRES_SAFE_COLUMN_MIGRATIONS);
  await applyMarkedSchemaMigrations();
  await backfillMissingReferralCodes();
  await seedDatabaseIfNeeded({ force: forceFullSeed });
  await rawExecute(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES ($1, 'applied', $2)
     ON CONFLICT (key) DO NOTHING`,
    [CONTENT_SEED_MARKER_KEY, new Date().toISOString()]
  );
  // After seeding, so a fresh install's seeded text is corrected as well. Its
  // marker is recorded at the end, once the settings tokens are written too.
  const contentCorrected = await applyStoredContentCorrections();
  // After the corrections, whose rules may have touched the same text.
  if ((await applyContentSeoMetadata()).ok) {
    await rawExecute(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ($1, 'applied', $2)
       ON CONFLICT (key) DO NOTHING`,
      [CONTENT_SEO_METADATA_MARKER_KEY, new Date().toISOString()]
    );
  }
  if ((await applyContentBylines()).ok) {
    await rawExecute(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ($1, 'applied', $2)
       ON CONFLICT (key) DO NOTHING`,
      [CONTENT_BYLINES_MARKER_KEY, new Date().toISOString()]
    );
  }
  if ((await applyContentVerticals()).ok) {
    await rawExecute(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ($1, 'applied', $2)
       ON CONFLICT (key) DO NOTHING`,
      [CONTENT_VERTICALS_MARKER_KEY, new Date().toISOString()]
    );
  }
  // Last, after every content step above (the calendar included): the stored
  // articles, guides and seeded ad slots state the admin settings as tokens.
  // CONTENT_CORRECTIONS_MARKER_KEY stands for the corrections and this step.
  if (contentCorrected && (await applyContentSettingsTokens()).ok) {
    await rawExecute(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ($1, 'applied', $2)
       ON CONFLICT (key) DO NOTHING`,
      [CONTENT_CORRECTIONS_MARKER_KEY, new Date().toISOString()]
    );
  }
  globalThis.__payvifyDbReady = true;
}

export async function ensureDatabaseReady(options?: {
  forceFullSeed?: boolean;
}): Promise<void> {
  const forceFullSeed = Boolean(options?.forceFullSeed);

  if (!forceFullSeed && globalThis.__payvifyDbReady) {
    return;
  }

  if (!forceFullSeed && globalThis.__payvifyInitPromise) {
    return globalThis.__payvifyInitPromise;
  }

  const promise = runBootstrap(forceFullSeed).catch((err) => {
    globalThis.__payvifyInitPromise = undefined;
    globalThis.__payvifyDbReady = false;
    throw err;
  });

  if (!forceFullSeed) {
    globalThis.__payvifyInitPromise = promise;
  }

  return promise;
}

export async function query<T extends QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T[]> {
  await ensureDatabaseReady();
  return rawQuery<T>(sql, params);
}

export async function queryOne<T extends QueryResultRow = Record<string, unknown>>(
  sql: string,
  params: unknown[] = []
): Promise<T | null> {
  await ensureDatabaseReady();
  return rawQueryOne<T>(sql, params);
}

export async function execute(
  sql: string,
  params: unknown[] = []
): Promise<{ rowCount: number }> {
  await ensureDatabaseReady();
  return rawExecute(sql, params);
}

export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  await ensureDatabaseReady();
  return withRawTransaction(fn);
}

export async function getPlatformSettings(): Promise<PlatformSettingsRow> {
  let row = await queryOne<PlatformSettingsRow>(
    "SELECT * FROM platform_settings WHERE id = 1"
  );
  if (!row) {
    await ensureDatabaseReady({ forceFullSeed: true });
    row = await queryOne<PlatformSettingsRow>(
      "SELECT * FROM platform_settings WHERE id = 1"
    );
  }
  if (!row) {
    throw new Error("Platform settings singleton row could not be initialized.");
  }
  return {
    ...row,
    id: Number(row.id),
    fee_percent: Number(row.fee_percent),
    promo_zero_fee: Number(row.promo_zero_fee),
  };
}

export function getEffectiveFeePercent(settings: PlatformSettingsRow): number {
  if (Number(settings.promo_zero_fee) === 1) {
    return 0;
  }
  return Math.max(0, Math.min(5.0, Number(settings.fee_percent)));
}

export async function getSystemSettingsMap(): Promise<Record<string, string>> {
  const rows = await query<{ key: string; value: string }>(
    "SELECT key, value FROM system_settings"
  );
  const out: Record<string, string> = {};
  for (const r of rows) {
    out[r.key] = r.value;
  }
  return out;
}

export async function getSystemSetting(
  key: string,
  fallback = ""
): Promise<string> {
  const row = await queryOne<{ value: string }>(
    "SELECT value FROM system_settings WHERE key = $1",
    [key]
  );
  return row ? row.value : fallback;
}

export async function setSystemSetting(
  key: string,
  value: string
): Promise<void> {
  const now = new Date().toISOString();
  await execute(
    `INSERT INTO system_settings (key, value, updated_at)
     VALUES ($1, $2, $3)
     ON CONFLICT (key) DO UPDATE
     SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    [key, value, now]
  );
  globalThis.__payvifyRuntimeConfigCache = undefined;
}

/**
 * The networks that are switched on, in display order. Same rules as the
 * runtime config (chain-toggles.ts): chain_enabled_<net> "true" turns a
 * network on, "false" off, anything else follows enabled_chains_json.
 */
export async function getEnabledChainKeysFromSettings(): Promise<string[]> {
  const map = await getSystemSettingsMap();
  return resolveChainToggles(map).enabledChainKeys;
}

/**
 * Masks any API keys/tokens in an RPC URL so neither UI nor audit logs ever leak raw credentials.
 */
export function maskRpcUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl.trim());
    const segments = u.pathname.split("/").filter(Boolean);
    const maskedSegments = segments.map((seg, idx) => {
      if (
        seg.length >= 12 ||
        (idx === segments.length - 1 &&
          seg.length > 6 &&
          !/^(rpc|v1|v2|v3|eth|mainnet|sepolia)$/i.test(seg))
      ) {
        return `****${seg.slice(-4)}`;
      }
      return seg;
    });
    const pathPart = maskedSegments.length ? `/${maskedSegments.join("/")}` : "";
    const queryKeys = Array.from(u.searchParams.keys());
    const queryPart = queryKeys.length
      ? `?${queryKeys.map((k) => `${k}=****`).join("&")}`
      : "";
    return `${u.protocol}//${u.host}${pathPart}${queryPart}`;
  } catch {
    return "https://****";
  }
}

function sanitizeAuditValue(key: string, val: unknown): unknown {
  if (/password|secret|pin|otp|private|encrypted|token|api_key|recovery|totp|database_url|jwt|cipher/i.test(key)) {
    return "[REDACTED]";
  }
  if (typeof val === "string") {
    if (/url/i.test(key) && val.startsWith("http")) {
      return maskRpcUrl(val);
    }
    if (/^(pvf_live_|pvf_user_|whsec_|re_|alch_)/i.test(val.trim())) {
      const clean = val.trim();
      return `****${clean.slice(-4)}`;
    }
    return val.replace(/https?:\/\/[^\s"']+/gi, (m) => maskRpcUrl(m));
  }
  if (Array.isArray(val)) {
    return val.map((item) => sanitizeAuditValue("item", item));
  }
  if (val && typeof val === "object") {
    const nested: Record<string, unknown> = {};
    for (const [nk, nv] of Object.entries(val as Record<string, unknown>)) {
      if (/password|secret|pin|otp|private|encrypted|token|api_key|recovery|totp|database_url|jwt|cipher/i.test(nk)) {
        continue;
      }
      nested[nk] = sanitizeAuditValue(nk, nv);
    }
    return nested;
  }
  return val;
}

/**
 * Sanitized Enterprise Admin Audit Logger (NEVER persists secrets, PINs, passwords, recovery codes, or raw RPC URLs).
 */
export async function logAdminAudit(params: {
  adminUserId: string;
  adminUsername: string;
  actorEmail?: string | null;
  action: string;
  target: string;
  details: Record<string, unknown>;
  ipAddress: string;
  userAgent?: string | null;
}): Promise<void> {
  const safeDetails: Record<string, unknown> = {};

  for (const [k, v] of Object.entries(params.details)) {
    if (/password|secret|pin|otp|private|encrypted|token|api_key|recovery|totp|database_url|jwt|cipher/i.test(k)) {
      continue;
    }
    if (v === undefined) continue;
    safeDetails[k] = sanitizeAuditValue(k, v);
  }

  const serializedJson = JSON.stringify(safeDetails).slice(0, 4000);
  let jsonbValue: string = "{}";
  try {
    JSON.parse(serializedJson);
    jsonbValue = serializedJson;
  } catch {
    jsonbValue = JSON.stringify({ summary: "truncated_metadata" });
  }

  await execute(
    `INSERT INTO admin_audit_logs (
      id, admin_user_id, admin_username, actor_email, action, target,
      details_json, metadata_json, ip_address, user_agent, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $11)`,
    [
      generateId("aud"),
      params.adminUserId,
      params.adminUsername,
      params.actorEmail ? params.actorEmail.slice(0, 180) : null,
      params.action,
      params.target.slice(0, 180),
      serializedJson,
      jsonbValue,
      params.ipAddress.slice(0, 64),
      params.userAgent ? params.userAgent.slice(0, 255) : null,
      new Date().toISOString(),
    ]
  );
}

/**
 * Counts one hit against `key` in a single atomic statement and returns the
 * count inside the current window. Read-then-write would let parallel requests
 * all see the same count and all pass.
 */
async function bumpRateLimitCounter(
  key: string,
  windowMs: number
): Promise<{ count: number; resetAt: number }> {
  await ensureDatabaseReady();
  const now = Date.now();

  if (Math.random() < 0.05) {
    await rawExecute("DELETE FROM rate_limits WHERE reset_at < $1", [now]);
  }

  const row = await rawQueryOne<{ count: number; reset_at: string | number }>(
    `INSERT INTO rate_limits (key, count, reset_at)
     VALUES ($1, 1, $2)
     ON CONFLICT (key) DO UPDATE SET
       count = CASE WHEN rate_limits.reset_at <= $3 THEN 1 ELSE rate_limits.count + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= $3 THEN EXCLUDED.reset_at ELSE rate_limits.reset_at END
     RETURNING count, reset_at`,
    [key, now + windowMs, now]
  );

  return {
    count: Number(row?.count ?? 1),
    resetAt: Number(row?.reset_at ?? now + windowMs),
  };
}

export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; remaining: number; resetAt: number }> {
  const { count, resetAt } = await bumpRateLimitCounter(key, windowMs);
  return {
    allowed: count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    resetAt,
  };
}

/**
 * Failure-only limiter for secret guesses (PIN, OTP, TOTP, recovery codes).
 * Unlike `checkRateLimit`, a correct attempt costs nothing, so a legitimate
 * operator is never throttled for working quickly; only wrong guesses count.
 *
 * Call `isFailureLimitReached` before verifying and `recordFailedAttempt` after
 * a wrong guess.
 */
export async function isFailureLimitReached(
  key: string,
  maxFailures: number
): Promise<boolean> {
  await ensureDatabaseReady();
  const row = await rawQueryOne<{ count: number; reset_at: string | number }>(
    "SELECT count, reset_at FROM rate_limits WHERE key = $1",
    [key]
  );
  return (
    Boolean(row) &&
    Number(row!.reset_at) > Date.now() &&
    Number(row!.count) >= maxFailures
  );
}

export async function recordFailedAttempt(
  key: string,
  windowMs: number
): Promise<void> {
  await bumpRateLimitCounter(key, windowMs);
}

export async function logSecurityEvent(params: {
  userId?: string | null;
  eventType: string;
  ipAddress: string;
  userAgent?: string | null;
  severity?: "info" | "warning" | "critical";
  details: string;
}): Promise<void> {
  await execute(
    `INSERT INTO security_logs (id, user_id, event_type, ip_address, user_agent, severity, details, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      generateId("sec"),
      params.userId ?? null,
      params.eventType,
      params.ipAddress,
      params.userAgent ? params.userAgent.slice(0, 255) : null,
      params.severity ?? "info",
      params.details.slice(0, 1000),
      new Date().toISOString(),
    ]
  );
}

/** One invoice whose amount is in use on an address (see listPayAmountUnitsInUse). */
export interface PayAmountInUse {
  pay_amount_units: string;
  settlement_mode: string;
  fee_percent: number;
}

/**
 * Amounts (base units, as stored in pay_amount_units) asked for by other
 * invoices that pay the same address with the same coin: the open ones, which
 * a new amount must not repeat, and the ones that expired since
 * `recentlyExpiredSinceIso`, which it should avoid (see unique-amounts.ts).
 */
export async function listPayAmountUnitsInUse(params: {
  network: string;
  merchantWallet: string;
  currency: string;
  recentlyExpiredSinceIso: string;
  /** The invoice being priced, whose own current amount does not count. */
  excludeInvoiceId?: string | null;
  /**
   * Every amount a payment of a listed invoice can be recognised by, when
   * that is more than its pay_amount_units (a Bitcoin split-output invoice is
   * also recognised by the store's share). Defaults to pay_amount_units.
   */
  matchAmounts?: (row: PayAmountInUse) => readonly string[];
}): Promise<{ open: Set<string>; recentlyExpired: Set<string> }> {
  const rows = await query<{
    pay_amount_units: string;
    status: string;
    settlement_mode: string | null;
    fee_percent: number | string | null;
  }>(
    `SELECT pay_amount_units, status, settlement_mode, fee_percent FROM invoices
     WHERE network = $1
       AND LOWER(merchant_wallet) = LOWER($2)
       AND currency = $3
       AND id <> $4
       AND (status IN ('pending', 'confirming') OR (status = 'expired' AND expires_at > $5))`,
    [
      params.network,
      params.merchantWallet,
      params.currency,
      params.excludeInvoiceId ?? "",
      params.recentlyExpiredSinceIso,
    ]
  );
  const open = new Set<string>();
  const recentlyExpired = new Set<string>();
  for (const row of rows) {
    const units = String(row.pay_amount_units ?? "").trim();
    if (!units) continue;
    const target = row.status === "expired" ? recentlyExpired : open;
    const amounts = params.matchAmounts
      ? params.matchAmounts({
          pay_amount_units: units,
          settlement_mode: String(row.settlement_mode ?? ""),
          fee_percent: Number(row.fee_percent) || 0,
        })
      : [units];
    for (const amount of amounts) target.add(amount);
  }
  return { open, recentlyExpired };
}

/**
 * @deprecated Kept for compatibility only. Invoices get their unique amount
 * from invoices.ts (unique-amounts.ts), which covers every coin matched by
 * amount and is race-safe through idx_invoices_open_amount_unique.
 */
export async function allocateDirectP2pMicroAmount(params: {
  merchantWallet: string;
  network: string;
  currency: string;
  baseAmount: number;
}): Promise<{ microOffset: number; payAmount: string }> {
  const nowIso = new Date().toISOString();
  const baseCents = Math.round(params.baseAmount * 100);

  const activeRows = await query<{
    micro_offset: number;
    base_amount: number;
    pay_amount: string;
  }>(
    `SELECT micro_offset, base_amount, pay_amount FROM invoices
     WHERE LOWER(merchant_wallet) = LOWER($1)
       AND network = $2
       AND currency = $3
       AND settlement_mode = 'direct_p2p'
       AND status IN ('pending', 'confirming')
       AND expires_at > $4`,
    [params.merchantWallet, params.network, params.currency, nowIso]
  );

  // What makes two invoices distinguishable on-chain is the amount the payer
  // sends, so that is what must not repeat. (Comparing the USD value instead
  // would let two euro invoices of the same amount collide once the exchange
  // rate moved between them.)
  const formatPayAmount = (offset: number): string => {
    const total = baseCents * 100 + offset;
    return `${Math.floor(total / 10000)}.${String(total % 10000).padStart(4, "0")}`;
  };
  const usedPayAmounts = new Set(
    activeRows.map((row) => String(row.pay_amount || "").trim())
  );
  const usedOffsets = new Set<number>();
  for (let offset = 1; offset <= 9998; offset++) {
    if (usedPayAmounts.has(formatPayAmount(offset))) usedOffsets.add(offset);
  }

  const countRow = await queryOne<{ c: number }>(
    "SELECT COUNT(*)::int AS c FROM invoices"
  );
  const totalInvoices = Number(countRow?.c ?? 0);
  const startCandidate = ((totalInvoices * 13 + 14) % 85) + 11;

  let chosenOffset = 1;
  for (let i = 0; i < 9998; i++) {
    const candidate = ((startCandidate + i - 1) % 9998) + 1;
    if (!usedOffsets.has(candidate)) {
      chosenOffset = candidate;
      break;
    }
  }

  const totalTenThousandths = baseCents * 100 + chosenOffset;
  const wholePart = Math.floor(totalTenThousandths / 10000);
  const fracPart = String(totalTenThousandths % 10000).padStart(4, "0");

  return {
    microOffset: chosenOffset,
    payAmount: `${wholePart}.${fracPart}`,
  };
}

/**
 * Closes invoices whose payment window has passed.
 *
 * `confirming` covers two situations. With `tx_verified_at` set, a payment was
 * matched on-chain and is only waiting for confirmations, so it must not expire.
 * Without it, the payer merely submitted a hash that was never matched; that
 * invoice expires like a pending one instead of staying `confirming` forever.
 */
export async function expireOverdueInvoices(): Promise<number> {
  const nowIso = new Date().toISOString();
  const expired = await query<{ id: string }>(
    `UPDATE invoices
     SET status = 'expired'
     WHERE expires_at <= $1
       AND (
         status = 'pending'
         OR (status = 'confirming' AND tx_verified_at IS NULL)
       )
     RETURNING id`,
    [nowIso]
  );
  if (expired.length > 0) {
    // Each invoice changes state once, here, so each is reported once. The
    // module is loaded on demand: it depends on this one.
    const ids = expired.map((row) => row.id);
    deferTask("notify-invoices-expired", async () => {
      const { notifyInvoicesExpired } = await import("./telegram-notify");
      await notifyInvoicesExpired(ids);
    });
  }
  return expired.length;
}
