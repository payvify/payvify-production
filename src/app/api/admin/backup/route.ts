import {
  getPlatformSettings,
  getSystemSettingsMap,
  logAdminAudit,
  logSecurityEvent,
  query,
} from "@/lib/db";
import { listSafeAdminRpcEndpoints } from "@/lib/rpc-manager";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp } from "@/lib/security";

export const dynamic = "force-dynamic";
// A large database takes a while to read and stream.
export const maxDuration = 60;

/**
 * Row caps per table, newest rows first. A table that reaches its cap is
 * listed under `truncated` in the file, so a partial table is never mistaken
 * for a complete one.
 */
const LIMITS = {
  invoices: 5000,
  fee_ledger: 20000,
  webhook_logs: 2000,
  affiliate_clicks: 20000,
  affiliate_commissions: 20000,
  affiliate_payouts: 5000,
  security_logs: 10000,
  contact_messages: 5000,
  telegram_chats: 5000,
  aml_screened_addresses: 20000,
  aml_screening_events: 10000,
  admin_audit_logs: 2000,
} as const;

/**
 * Sanitized PostgreSQL export for disaster recovery.
 *
 * Every table that holds a secret is read with an explicit column list, so a
 * column added later is not exported by accident. Left out on purpose:
 * password hashes, personal access key hashes and ciphertexts, encrypted
 * emails, merchant API key hashes and ciphertexts, webhook secrets and webhook
 * signatures, vault secrets, 2FA secrets and recovery code hashes, OTP code
 * hashes, Telegram link token hashes, visitor hashes, contact IP hashes, raw
 * RPC URLs, analytics salts and uploaded image bytes.
 *
 * The file is streamed table by table, so a large export is not held in memory
 * as one string and is not cut off by a response-size limit.
 */
export async function GET(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const ip = extractClientIp(request.headers);

  const [
    sanitizedUsers,
    sanitizedMerchants,
    invoices,
    feeLedger,
    webhookLogs,
    adSlots,
    blogPosts,
    guides,
    affiliateClicks,
    affiliateCommissions,
    affiliatePayouts,
    securityLogs,
    contactMessages,
    telegramChats,
    amlScreenedAddresses,
    amlScreeningEvents,
    auditLogs,
    platformSettings,
    rawSystemSettings,
    rpcEndpointsMasked,
  ] = await Promise.all([
    // fee_balance_limit_usd is added by the schema_fee_limit_override_v1
    // migration on the first cold start; until then the column does not exist
    // (42703) and the export simply leaves it out instead of failing.
    query(
      `SELECT id, username, default_payout_wallet, role, status, is_verified,
              two_fa_enabled, telegram_chat_id, telegram_username, telegram_prefs,
              telegram_pending_chat_id, telegram_pending_username, telegram_pending_at,
              dashboard_mode, bio, mode_onboarded, guided_tour_state,
              referral_code, referred_by_user_id, affiliate_rate_override,
              affiliate_payout_chain, affiliate_payout_token, affiliate_payout_address,
              fee_balance_limit_usd::text AS fee_balance_limit_usd,
              created_at, updated_at
       FROM users
       ORDER BY created_at DESC`
    ).catch((err: unknown) => {
      if ((err as { code?: unknown })?.code !== "42703") throw err;
      return query(
        `SELECT id, username, default_payout_wallet, role, status, is_verified,
                two_fa_enabled, telegram_chat_id, telegram_username, telegram_prefs,
                telegram_pending_chat_id, telegram_pending_username, telegram_pending_at,
                dashboard_mode, bio, mode_onboarded, guided_tour_state,
                referral_code, referred_by_user_id, affiliate_rate_override,
                affiliate_payout_chain, affiliate_payout_token, affiliate_payout_address,
                created_at, updated_at
         FROM users
         ORDER BY created_at DESC`
      );
    }),
    query(
      `SELECT id, user_id, name, website_url, api_key_prefix, callback_url,
              default_settlement_mode, allow_direct_settlement,
              wallet_base, wallet_polygon, wallet_arbitrum, wallet_bsc, wallet_base_sepolia,
              solana_payout_address, bitcoin_payout_address, litecoin_payout_address,
              dogecoin_payout_address, tron_payout_address,
              is_whitelabel, whitelabel_brand_name, whitelabel_logo_asset,
              whitelabel_accent_color, whitelabel_support_email,
              created_at, updated_at
       FROM merchants
       ORDER BY created_at DESC`
    ),
    // Invoices hold no secret: addresses and amounts are public on-chain.
    query("SELECT * FROM invoices ORDER BY created_at DESC LIMIT $1", [LIMITS.invoices]),
    query(
      `SELECT id, user_id, merchant_id, kind, amount_usd::text AS amount_usd, invoice_id,
              network, note, created_at
       FROM fee_ledger
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.fee_ledger]
    ),
    query(
      `SELECT id, invoice_id, merchant_id, target_url, payload_json, http_status,
              response_body, attempt_number, success, created_at
       FROM webhook_logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.webhook_logs]
    ),
    query("SELECT * FROM ad_slots ORDER BY slot_key ASC"),
    query("SELECT * FROM blog_posts ORDER BY published_at DESC"),
    query("SELECT * FROM guides ORDER BY learning_track ASC, track_order ASC"),
    query(
      `SELECT id, referrer_user_id, referral_code, landing_path, created_at
       FROM affiliate_clicks
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.affiliate_clicks]
    ),
    query(
      `SELECT id, referrer_user_id, referred_merchant_id, invoice_id, chain, token,
              invoice_usd_amount, protocol_fee_usd, commission_rate, commission_usd,
              status, payout_batch_id, created_at
       FROM affiliate_commissions
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.affiliate_commissions]
    ),
    query(
      `SELECT id, affiliate_user_id, amount_usd, payout_chain, payout_token, payout_address,
              tx_hash, status, paid_by_admin_id, notes, created_at
       FROM affiliate_payouts
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.affiliate_payouts]
    ),
    query(
      `SELECT id, user_id, event_type, ip_address, user_agent, severity, details, created_at
       FROM security_logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.security_logs]
    ),
    query(
      `SELECT id, name, email, category, subject, message, status, admin_notes, reply_body,
              replied_at, replied_by, email_delivery_status, created_at, updated_at
       FROM contact_messages
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.contact_messages]
    ),
    query(
      `SELECT chat_id, username, first_name, chat_type, last_command, first_seen_at, last_seen_at
       FROM telegram_chats
       ORDER BY last_seen_at DESC
       LIMIT $1`,
      [LIMITS.telegram_chats]
    ),
    query(
      `SELECT id, address, chain_scope, risk_category, source, reason, is_active, created_at
       FROM aml_screened_addresses
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.aml_screened_addresses]
    ),
    query(
      `SELECT id, address, context, invoice_id, action_taken, risk_category, created_at
       FROM aml_screening_events
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.aml_screening_events]
    ),
    query(
      `SELECT id, admin_user_id, admin_username, actor_email, action, target, details_json,
              ip_address, user_agent, created_at
       FROM admin_audit_logs
       ORDER BY created_at DESC
       LIMIT $1`,
      [LIMITS.admin_audit_logs]
    ),
    getPlatformSettings(),
    getSystemSettingsMap(),
    listSafeAdminRpcEndpoints(),
  ]);

  const sanitizedSystemSettings: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawSystemSettings)) {
    // The visit-counting salt is deleted after its day so that day's visitor
    // hashes can never be recomputed; a copy in a backup file would undo that.
    // A restore does not need it: every day creates its own.
    if (k.startsWith("analytics_salt_")) continue;
    if (
      // Anything that can carry a credential: encrypted values, keys, tokens,
      // and provider URLs (a Bitcoin or RPC endpoint URL may embed an API key).
      /_enc$|secret|token|api_key|api_primary|api_secondary|rpc_primary|rpc_secondary|rpc_tertiary|password|private_key|master_pin/i.test(
        k
      )
    ) {
      sanitizedSystemSettings[k] = v ? "[ENCRYPTED_VAULT_REDACTED]" : "";
    } else {
      sanitizedSystemSettings[k] = v;
    }
  }

  const tables: Array<[string, unknown[]]> = [
    ["users", sanitizedUsers],
    ["merchants", sanitizedMerchants],
    ["invoices", invoices],
    ["fee_ledger", feeLedger],
    ["webhook_logs", webhookLogs],
    ["ad_slots", adSlots],
    ["blog_posts", blogPosts],
    ["guides", guides],
    ["affiliate_clicks", affiliateClicks],
    ["affiliate_commissions", affiliateCommissions],
    ["affiliate_payouts", affiliatePayouts],
    ["security_logs", securityLogs],
    ["contact_messages", contactMessages],
    ["telegram_chats", telegramChats],
    ["aml_screened_addresses", amlScreenedAddresses],
    ["aml_screening_events", amlScreeningEvents],
    ["admin_audit_logs", auditLogs],
  ];

  const counts: Record<string, number> = {};
  const truncated: string[] = [];
  for (const [name, rows] of tables) {
    counts[name] = rows.length;
    const cap = (LIMITS as Record<string, number>)[name];
    if (cap !== undefined && rows.length >= cap) truncated.push(name);
  }

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "EXPORT_BACKUP",
    target: "postgresql (sanitized)",
    details: { ...counts, truncated_tables: truncated },
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_EXPORT_SANITIZED_BACKUP",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: "info",
    details: "Exported sanitized PostgreSQL JSON snapshot (secrets excluded).",
  });

  const nowIso = new Date().toISOString();
  const dateStamp = nowIso.slice(0, 10);

  const header = {
    schema_version: "3.2-postgresql-round3",
    exported_at: nowIso,
    exported_by: guard.auth.user.username,
    sanitization_notice:
      "Password hashes, personal access keys, encrypted emails, merchant API keys, webhook secrets and signatures, Vault secrets, 2FA secrets, recovery and OTP hashes, Telegram link tokens, visitor and IP hashes, analytics salts, raw RPC URLs and uploaded image bytes are intentionally excluded from this snapshot.",
    row_limits: LIMITS,
    row_counts: counts,
    truncated,
    platform_settings: platformSettings,
    system_settings: sanitizedSystemSettings,
    rpc_endpoints_masked: rpcEndpointsMasked,
  };

  // One JSON document, serialised a row at a time as the download is read:
  // the header object, then one key per table with one row per line.
  function* backupChunks(): Generator<string> {
    const headerJson = JSON.stringify(header, null, 2);
    yield headerJson.slice(0, headerJson.lastIndexOf("}")).trimEnd();
    for (const [name, rows] of tables) {
      yield `,\n  ${JSON.stringify(name)}: [`;
      for (let i = 0; i < rows.length; i++) {
        yield `${i === 0 ? "" : ","}\n    ${JSON.stringify(rows[i])}`;
      }
      yield rows.length ? "\n  ]" : "]";
    }
    yield "\n}\n";
  }
  const chunks = backupChunks();
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      let buffer = "";
      while (buffer.length < 64 * 1024) {
        const next = chunks.next();
        if (next.done) {
          if (buffer) controller.enqueue(encoder.encode(buffer));
          controller.close();
          return;
        }
        buffer += next.value;
      }
      controller.enqueue(encoder.encode(buffer));
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="payvify-sanitized-backup-${dateStamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
