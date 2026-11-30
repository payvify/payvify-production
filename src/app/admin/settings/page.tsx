import React from "react";
import { getPlatformSettings, getSystemSettingsMap } from "@/lib/db";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { getUnlockedSuperAdmin } from "@/lib/admin-guard";
import { feeLimitSettingIsUnusable } from "@/lib/admin-merchant-detail";
import { FEE_BALANCE_LIMIT_SETTING_KEY } from "@/lib/fee-ledger";
import { AdminSettingsClient } from "@/components/AdminSettingsClient";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  // Must run before any data is loaded; the layout alone does not protect this page.
  const admin = await getUnlockedSuperAdmin();
  if (!admin) return null;

  const [settings, sysMap, runtime] = await Promise.all([
    getPlatformSettings(),
    getSystemSettingsMap(),
    getRuntimeConfig({ bypassCache: true }),
  ]);

  return (
    <AdminSettingsClient
      initialSettings={settings}
      initialPolicy={{
        maintenanceCheckoutPaused: runtime.maintenanceCheckoutPaused,
        maintenanceMessage: runtime.maintenanceMessage,
        chainEnabled: runtime.chainEnabled,
        platformFeeBps: runtime.baseFeeBps,
        promoZeroFee: runtime.promoZeroFee,
        invoiceExpiryMinutes: runtime.invoiceExpiryMinutes,
        minInvoiceUsd: runtime.minInvoiceUsd,
        maxInvoiceUsd: runtime.maxInvoiceUsd,
        confirmations: runtime.confirmationsRequired,
        whitelabelSurchargeBps: runtime.whitelabelSurchargeBps,
        whitelabelFreeThresholdUsd: runtime.whitelabelFreeThresholdUsd,
        feeBalanceLimitUsd: runtime.feeBalanceLimitUsd,
        // A saved default the runtime cannot use: saving the field, even unchanged, replaces it.
        feeBalanceLimitSavedUnusable: feeLimitSettingIsUnusable(
          sysMap[FEE_BALANCE_LIMIT_SETTING_KEY],
          runtime.feeBalanceLimitUsd
        ),
      }}
    />
  );
}
