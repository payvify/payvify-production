import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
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
  confirmations_base: z.number().int().min(1).max(64).optional(),
  confirmations_polygon: z.number().int().min(1).max(128).optional(),
  confirmations_arbitrum: z.number().int().min(1).max(64).optional(),
  confirmations_bsc: z.number().int().min(1).max(64).optional(),
  confirmations_solana: z.number().int().min(1).max(32).optional(),
  confirmations_bitcoin: z.number().int().min(1).max(12).optional(),
  confirmations_base_sepolia: z.number().int().min(1).max(12).optional(),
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

export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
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

  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");
  const changedKeys: string[] = [];

  if (parsed.data.maintenance_mode !== undefined) {
    await setSystemSetting(
      "maintenance_mode",
      parsed.data.maintenance_mode ? "true" : "false"
    );
    changedKeys.push("maintenance_mode");
  }

  if (parsed.data.maintenance_checkout_paused !== undefined) {
    await setSystemSetting(
      "maintenance_checkout_paused",
      parsed.data.maintenance_checkout_paused ? "true" : "false"
    );
    changedKeys.push("maintenance_checkout_paused");
  }

  if (parsed.data.maintenance_message !== undefined) {
    await setSystemSetting(
      "maintenance_message",
      parsed.data.maintenance_message.trim()
    );
    changedKeys.push("maintenance_message");
  }

  if (parsed.data.enabled_chains !== undefined) {
    const uniqueChains = Array.from(new Set(parsed.data.enabled_chains));
    await setSystemSetting(
      "enabled_chains_json",
      JSON.stringify(uniqueChains)
    );
    for (const c of ALL_CHAINS) {
      await setSystemSetting(
        `chain_enabled_${c}`,
        uniqueChains.includes(c) ? "true" : "false"
      );
    }
    changedKeys.push("enabled_chains_json");
  }

  let anyExplicitChainToggle = false;
  for (const c of ALL_CHAINS) {
    const field = `chain_enabled_${c}` as const;
    if (parsed.data[field] !== undefined) {
      await setSystemSetting(field, parsed.data[field] ? "true" : "false");
      changedKeys.push(field);
      anyExplicitChainToggle = true;
    }
  }

  if (anyExplicitChainToggle && parsed.data.enabled_chains === undefined) {
    const mapAfter = await getSystemSettingsMap();
    let baseList: string[] = [...ALL_CHAINS];
    try {
      const p = JSON.parse(mapAfter.enabled_chains_json || "[]");
      if (Array.isArray(p)) baseList = p;
    } catch {
      baseList = [...ALL_CHAINS];
    }
    const syncedSet = new Set(baseList);
    for (const c of ALL_CHAINS) {
      if (mapAfter[`chain_enabled_${c}`] === "false") {
        syncedSet.delete(c);
      } else if (mapAfter[`chain_enabled_${c}`] === "true") {
        syncedSet.add(c);
      }
    }
    await setSystemSetting(
      "enabled_chains_json",
      JSON.stringify(Array.from(syncedSet))
    );
  }


  const numericKeys = [
    "invoice_expiry_minutes",
    "min_invoice_usd",
    "max_invoice_usd",
    "confirmations_base",
    "confirmations_polygon",
    "confirmations_arbitrum",
    "confirmations_bsc",
    "confirmations_solana",
    "confirmations_bitcoin",
    "confirmations_base_sepolia",
  ] as const;

  for (const nk of numericKeys) {
    if (parsed.data[nk] !== undefined) {
      await setSystemSetting(nk, String(parsed.data[nk]));
      if (nk === "confirmations_bitcoin") {
        await setSystemSetting(
          "btc_min_confirmations",
          String(parsed.data[nk])
        );
      }
      changedKeys.push(nk);
    }
  }

  if (parsed.data.terms_version !== undefined) {
    await setSystemSetting("terms_version", parsed.data.terms_version.trim());
    changedKeys.push("terms_version");
  }

  if (parsed.data.privacy_version !== undefined) {
    await setSystemSetting(
      "privacy_version",
      parsed.data.privacy_version.trim()
    );
    changedKeys.push("privacy_version");
  }

  if (parsed.data.cookie_policy_version !== undefined) {
    await setSystemSetting(
      "cookie_policy_version",
      parsed.data.cookie_policy_version.trim()
    );
    changedKeys.push("cookie_policy_version");
  }

  invalidateRuntimeConfigCache();

  const isKillSwitch =
    parsed.data.maintenance_mode !== undefined ||
    parsed.data.maintenance_checkout_paused !== undefined ||
    parsed.data.enabled_chains !== undefined ||
    anyExplicitChainToggle;

  const action = isKillSwitch
    ? "TOGGLE_KILL_SWITCH"
    : parsed.data.platform_fee_bps !== undefined
      ? "UPDATE_FEE_POLICY"
      : "UPDATE_SYSTEM_SETTINGS";

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action,
    target: "system_settings",
    details: {
      changed_keys: changedKeys,
      maintenance_mode: parsed.data.maintenance_mode,
      maintenance_checkout_paused: parsed.data.maintenance_checkout_paused,
      enabled_chains: parsed.data.enabled_chains,
      platform_fee_bps: parsed.data.platform_fee_bps,
      invoice_expiry_minutes: parsed.data.invoice_expiry_minutes,
    },
    ipAddress: ip,
    userAgent,
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: `ADMIN_${action}`,
    ipAddress: ip,
    userAgent,
    severity: isKillSwitch ? "warning" : "info",
    details: `Updated operational settings (${changedKeys.join(", ")}).`,
  });

  const [updatedMap, enabled_chains, runtime] = await Promise.all([
    getSystemSettingsMap(),
    getEnabledChainKeysFromSettings(),
    getRuntimeConfig({ bypassCache: true }),
  ]);

  return NextResponse.json({
    updated: true,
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
