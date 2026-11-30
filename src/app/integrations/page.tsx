import React from "react";
import type { Metadata } from "next";
import { INTEGRATIONS_HUB_PATH } from "@/lib/integrations";
import { getPausedRailKeys } from "@/lib/integrations/rail-status";
import { buildPageMetadata } from "@/lib/schema";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { HUB_META } from "@/components/integrations/hub-content";
import { IntegrationsHubView } from "@/components/integrations/IntegrationsHubView";

/**
 * Rendered on each request: the hub quotes the super admin settings (the fee
 * in the FAQ, the pair count on some cards, the coins switched on), read
 * from the database, which a build never touches.
 */
export const dynamic = "force-dynamic";

/** HUB_META holds no settings tokens, so the metadata needs no settings. */
export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title: HUB_META.title,
    description: HUB_META.description,
    path: INTEGRATIONS_HUB_PATH,
    keywords: [
      "crypto payment plugin",
      "WooCommerce crypto plugin",
      "PrestaShop crypto payments",
      "Magento crypto payments",
      "WHMCS crypto gateway",
      "Shopify crypto payments",
      "crypto payment API",
    ],
  });
}

/**
 * Reads the super admin values on each request and renders the hub with them
 * (IntegrationsHubView).
 */
export default async function IntegrationsHubPage() {
  const [settingsText, pausedRails] = await Promise.all([getSettingsTextValues(), getPausedRailKeys()]);
  return <IntegrationsHubView settingsText={settingsText} pausedRails={pausedRails} />;
}
