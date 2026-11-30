import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  getEnabledChainKeysFromSettings,
  getSystemSettingsMap,
  logAdminAudit,
  logSecurityEvent,
  setSystemSetting,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import {
  getRuntimeConfig,
  invalidateRuntimeConfigCache,
} from "@/lib/runtime-config";
import { extractClientIp } from "@/lib/security";
import { ALL_CHAIN_KEYS } from "@/lib/chain-toggles";
import type { NetworkKey } from "@/lib/chain-constants";
import { planSystemSettingsPatch } from "@/lib/admin-networks-view";

const ALL_CHAINS = [
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "solana",
  "bitcoin",
  "litecoin",
  "dogecoin",
  "tron",
  "base_sepolia",
] as const;

const CHAIN_ENUM = z.enum(ALL_CHAINS);

const SystemSettingsPatchSchema = z.object({
  maintenance_mode: z.boolean().optional(),
  maintenance_checkout_paused: z.boolean().optional(),
  maintenance_message: z.string().min(5).max(500).optional(),
  enabled_chains: z.array(CHAIN_ENUM).optional(),
  chain_enabled_base: z.boolean().optional(),
  chain_enabled_polygon: z.boolean().optional(),
  chain_enabled_arbitrum: z.boolean().optional(),
  chain_enabled_bsc: z.boolean().optional(),
  chain_enabled_solana: z.boolean().optional(),
  chain_enabled_bitcoin: z.boolean().optional(),
  chain_enabled_litecoin: z.boolean().optional(),
  chain_enabled_dogecoin: z.boolean().optional(),
  chain_enabled_tron: z.boolean().optional(),
  chain_enabled_base_sepolia: z.boolean().optional(),
  // Accepted only so the attempt can be refused with an explanation (see PATCH).
  platform_fee_bps: z.unknown().optional(),
  invoice_expiry_minutes: z.number().int().min(5).max(1440).optional(),
  min_invoice_usd: z.number().min(0.1).max(100000).optional(),
  max_invoice_usd: z.number().min(1).max(10000000).optional(),
  terms_version: z.string().min(1).max(20).optional(),
  privacy_version: z.string().min(1).max(20).optional(),
  cookie_policy_version: z.string().min(1).max(20).optional(),
});

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const [map, runtime] = await Promise.all([
    getSystemSettingsMap(),
    getRuntimeConfig({ bypassCache: true }),
  ]);

  return NextResponse.json({
    maintenance_mode: map.maintenance_mode === "true",
    maintenance_checkout_paused: runtime.maintenanceCheckoutPaused,
    maintenance_message: runtime.maintenanceMessage,
    enabled_chains: runtime.enabledChainKeys,
    chain_enabled: runtime.chainEnabled,
    platform_fee_bps: runtime.platformFeeBps,
    invoice_expiry_minutes: runtime.invoiceExpiryMinutes,
    min_invoice_usd: runtime.minInvoiceUsd,
    max_invoice_usd: runtime.maxInvoiceUsd,
    confirmations: runtime.confirmationsRequired,
    terms_version: map.terms_version || "1.0",
    privacy_version: map.privacy_version || "1.0",
    cookie_policy_version: map.cookie_policy_version || "1.0",
  });
}

/**
 * PATCH: maintenance pause, network kill switches, invoice expiry and limits,
 * policy versions. No step-up (these are the emergency switches), so nothing
 * that decides how payments are verified or what they cost is accepted here:
 * the platform fee needs PUT /api/admin/settings and confirmations need
 * PATCH /api/admin/networks, both with step-up verification.
 *
 * Only values that differ from the stored ones are written, and the audit
 * lists each changed key with its old and new value.
 */
export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Confirmations moved to PATCH /api/admin/networks, which requires step-up.
  // Refuse them loudly instead of silently dropping them.
  if (body && typeof body === "object" && !Array.isArray(body)) {
    const confirmationKeys = Object.keys(body as Record<string, unknown>).filter(
      (k) => k.startsWith("confirmations_") || k === "btc_min_confirmations"
    );
    if (confirmationKeys.length > 0) {
      return NextResponse.json(
        {
          error:
            "Confirmations are no longer changed here. Set them in Networks & Coins, which requires step-up verification.",
          code: "CONFIRMATIONS_MOVED",
          keys: confirmationKeys.slice(0, 12),
        },
        { status: 400 }
      );
    }
  }

  const parsed = SystemSettingsPatchSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid system settings payload.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  // The platform fee is money policy. It can only be changed through
  // PUT /api/admin/settings, which demands step-up verification (master PIN or
  // a current 2FA code). This route has no step-up, so it must not offer a way
  // around that.
  if (parsed.data.platform_fee_bps !== undefined) {
    return NextResponse.json(
      {
        error:
          "The platform fee cannot be changed here. Use Settings, which requires step-up verification.",
        code: "STEP_UP_REQUIRED",
      },
      { status: 403 }
    );
  }

  if (
    parsed.data.min_invoice_usd !== undefined &&
    parsed.data.max_invoice_usd !== undefined &&
    parsed.data.min_invoice_usd > parsed.data.max_invoice_usd
  ) {
    return NextResponse.json(
      { error: "min_invoice_usd cannot exceed max_invoice_usd." },
      { status: 400 }
    );
  }

  const limit = await checkRateLimit(`admin_system_patch:${guard.auth.user.id}`, 60, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many changes in a short time. Wait a minute and try again." },
      { status: 429 }
    );
  }

  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");

  const chainToggles: Partial<Record<NetworkKey, boolean>> = {};
  let anyExplicitChainToggle = false;
  for (const c of ALL_CHAIN_KEYS) {
    const value = parsed.data[`chain_enabled_${c}` as `chain_enabled_${(typeof ALL_CHAINS)[number]}`];
    if (value !== undefined) {
      chainToggles[c] = value;
      anyExplicitChainToggle = true;
    }
  }

  // Current values are read fresh here; the request only says what to change.
  const [currentMap, currentRuntime] = await Promise.all([
    getSystemSettingsMap(),
    getRuntimeConfig({ bypassCache: true }),
  ]);
  const plan = planSystemSettingsPatch(
    currentMap,
    {
      maintenanceMessage: currentRuntime.maintenanceMessage,
      invoiceExpiryMinutes: currentRuntime.invoiceExpiryMinutes,
      minInvoiceUsd: currentRuntime.minInvoiceUsd,
      maxInvoiceUsd: currentRuntime.maxInvoiceUsd,
    },
    {
      maintenance_mode: parsed.data.maintenance_mode,
      maintenance_checkout_paused: parsed.data.maintenance_checkout_paused,
      maintenance_message: parsed.data.maintenance_message,
      enabled_chains: parsed.data.enabled_chains,
      chain_toggles: anyExplicitChainToggle ? chainToggles : undefined,
      invoice_expiry_minutes: parsed.data.invoice_expiry_minutes,
      min_invoice_usd: parsed.data.min_invoice_usd,
      max_invoice_usd: parsed.data.max_invoice_usd,
      terms_version: parsed.data.terms_version,
      privacy_version: parsed.data.privacy_version,
      cookie_policy_version: parsed.data.cookie_policy_version,
    }
  );
  if (!plan.ok) {
    return NextResponse.json({ error: plan.error }, { status: 400 });
  }

  for (const write of plan.writes) {
    await setSystemSetting(write.key, write.value);
  }
  if (plan.writes.length > 0) invalidateRuntimeConfigCache();

  const changedKeys = Object.keys(plan.changes);
  if (changedKeys.length > 0) {
    const action = plan.killSwitch ? "TOGGLE_KILL_SWITCH" : "UPDATE_SYSTEM_SETTINGS";
    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action,
      target: "system_settings",
      details: {
        changed_keys: changedKeys,
        changes: plan.changes,
      },
      ipAddress: ip,
      userAgent,
    });

    await logSecurityEvent({
      userId: guard.auth.user.id,
      eventType: `ADMIN_${action}`,
      ipAddress: ip,
      userAgent,
      severity: plan.killSwitch ? "warning" : "info",
      details: `Updated operational settings: ${changedKeys
        .map((k) => `${k} ${String(plan.changes[k].from).slice(0, 40)} -> ${String(plan.changes[k].to).slice(0, 40)}`)
        .join(", ")}.`.slice(0, 1000),
    });
  }

  const [updatedMap, enabled_chains, runtime] = await Promise.all([
    getSystemSettingsMap(),
    getEnabledChainKeysFromSettings(),
    getRuntimeConfig({ bypassCache: true }),
  ]);

  return NextResponse.json({
    updated: true,
    changed_keys: changedKeys,
    changes: plan.changes,
    maintenance_mode: updatedMap.maintenance_mode === "true",
    maintenance_checkout_paused: runtime.maintenanceCheckoutPaused,
    maintenance_message: runtime.maintenanceMessage,
    enabled_chains,
    chain_enabled: runtime.chainEnabled,
    platform_fee_bps: runtime.platformFeeBps,
    invoice_expiry_minutes: runtime.invoiceExpiryMinutes,
    min_invoice_usd: runtime.minInvoiceUsd,
    max_invoice_usd: runtime.maxInvoiceUsd,
    confirmations: runtime.confirmationsRequired,
    terms_version: updatedMap.terms_version || "1.0",
    privacy_version: updatedMap.privacy_version || "1.0",
    cookie_policy_version: updatedMap.cookie_policy_version || "1.0",
  });
}
