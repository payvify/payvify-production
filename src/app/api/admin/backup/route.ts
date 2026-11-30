import { NextResponse } from "next/server";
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

export async function GET(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const ip = extractClientIp(request.headers);

  // Strictly sanitized PostgreSQL export: zero password hashes, API keys, webhook secrets, encrypted emails, or raw RPC URLs
  const [
    sanitizedUsers,
    sanitizedMerchants,
    invoices,
    adSlots,
    blogPosts,
    guides,
    affiliatePayouts,
    auditLogs,
    platformSettings,
    systemSettings,
    rpcEndpointsMasked,
  ] = await Promise.all([
    query(
      `SELECT id, username, default_payout_wallet, role, status, is_verified,
              two_fa_enabled, dashboard_mode, bio, mode_onboarded,
              referral_code, affiliate_payout_chain, affiliate_payout_token,
              affiliate_payout_address, created_at, updated_at
       FROM users
       ORDER BY created_at DESC`
    ),
    query(
      `SELECT id, user_id, name, website_url, api_key_prefix, callback_url,
              default_settlement_mode, wallet_base, wallet_polygon, wallet_arbitrum,
              wallet_bsc, wallet_base_sepolia, solana_payout_address,
              bitcoin_payout_address, created_at, updated_at
       FROM merchants
       ORDER BY created_at DESC`
    ),
    query("SELECT * FROM invoices ORDER BY created_at DESC LIMIT 5000"),
    query("SELECT * FROM ad_slots ORDER BY slot_key ASC"),
    query("SELECT * FROM blog_posts ORDER BY published_at DESC"),
    query("SELECT * FROM guides ORDER BY learning_track ASC, track_order ASC"),
    query(
      "SELECT id, affiliate_user_id, amount_usd, payout_chain, payout_token, payout_address, tx_hash, status, notes, created_at FROM affiliate_payouts ORDER BY created_at DESC LIMIT 1000"
    ),
    query(
      "SELECT * FROM admin_audit_logs ORDER BY created_at DESC LIMIT 1000"
    ),
    getPlatformSettings(),
    getSystemSettingsMap(),
    listSafeAdminRpcEndpoints(),
  ]);

  const rawSystemSettings = await getSystemSettingsMap();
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

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "EXPORT_BACKUP",
    target: "postgresql (sanitized)",
    details: {
      users_count: sanitizedUsers.length,
      merchants_count: sanitizedMerchants.length,
      invoices_count: invoices.length,
      blog_posts_count: blogPosts.length,
      guides_count: guides.length,
    },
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

  const backupPayload = {
    schema_version: "3.1-postgresql-sprint9",
    exported_at: nowIso,
    exported_by: guard.auth.user.username,
    sanitization_notice:
      "Password hashes, personal API keys, merchant API keys, webhook HMAC secrets, encrypted emails, Vault secrets, 2FA secrets, recovery hashes, and raw RPC URLs are intentionally excluded from this snapshot.",
    platform_settings: platformSettings,
    system_settings: sanitizedSystemSettings,
    rpc_endpoints_masked: rpcEndpointsMasked,
    users: sanitizedUsers,
    merchants: sanitizedMerchants,
    invoices,
    ad_slots: adSlots,
    blog_posts: blogPosts,
    guides,
    affiliate_payouts: affiliatePayouts,
    admin_audit_logs: auditLogs,
  };

  return new NextResponse(JSON.stringify(backupPayload, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="payvify-sanitized-backup-${dateStamp}.json"`,
      "Cache-Control": "no-store",
    },
  });
}
