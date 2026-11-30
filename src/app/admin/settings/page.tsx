import React from "react";
import { getPlatformSettings } from "@/lib/db";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { getUnlockedSuperAdmin } from "@/lib/admin-guard";
import { AdminSettingsClient } from "@/components/AdminSettingsClient";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
  // Must run before any data is loaded; the layout alone does not protect this page.
  const admin = await getUnlockedSuperAdmin();
  if (!admin) return null;

  const [settings, runtime] = await Promise.all([
    getPlatformSettings(),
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
      }}
    />
  );
}
