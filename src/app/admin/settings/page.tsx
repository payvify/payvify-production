import React from "react";
import { getPlatformSettings } from "@/lib/db";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { AdminSettingsClient } from "@/components/AdminSettingsClient";

export const dynamic = "force-dynamic";

export default async function AdminSettingsPage() {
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
        platformFeeBps: runtime.platformFeeBps,
        promoZeroFee: runtime.promoZeroFee,
        invoiceExpiryMinutes: runtime.invoiceExpiryMinutes,
        minInvoiceUsd: runtime.minInvoiceUsd,
        maxInvoiceUsd: runtime.maxInvoiceUsd,
        confirmations: runtime.confirmationsRequired,
      }}
    />
  );
}
