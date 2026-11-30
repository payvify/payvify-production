import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  getIntegration,
  integrationHref,
  pluginReleaseFor,
  routedIntegrationEntries,
} from "@/lib/integrations";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { getPausedRailKeys } from "@/lib/integrations/rail-status";
import { IntegrationGuide } from "@/components/integrations/IntegrationGuide";

export const dynamicParams = false;

/**
 * Rendered on each request: the guide quotes the super admin settings (the
 * fee, the fee balance limit, the invoice window, the pairs switched on),
 * read from the database, which a build never touches.
 */
export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return routedIntegrationEntries().map((entry) => ({ platform: entry.slug }));
}

/** Only entries without their own canonicalPath are served here. */
function routedEntry(slug: string) {
  const entry = getIntegration(slug);
  return entry && !entry.canonicalPath ? entry : undefined;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ platform: string }>;
}): Promise<Metadata> {
  const { platform } = await params;
  const entry = routedEntry(platform);
  if (!entry) {
    return buildPageMetadata({
      title: "Integration not found",
      description: "This integration page does not exist. See every way to add Payvify to a website on the integrations hub.",
      path: `/integrations/${platform}`,
      noindex: true,
    });
  }
  const settingsText = await getSettingsTextValues();
  return buildPageMetadata({
    title: applySettingsText(entry.metaTitle, settingsText),
    description: applySettingsText(entry.metaDescription, settingsText),
    path: integrationHref(entry),
    keywords: [
      `${entry.name} crypto payments`,
      `accept crypto on ${entry.name}`,
      `${entry.name} USDC payments`,
      `${entry.name} Bitcoin payments`,
      "non-custodial crypto payment gateway",
    ],
  });
}

/**
 * The guide quotes the settings as they are now: a change in the super admin
 * shows within the 15 seconds the runtime settings are cached, and a pair
 * switched off is marked Paused in the coin grid.
 */
export default async function IntegrationPlatformPage({
  params,
}: {
  params: Promise<{ platform: string }>;
}) {
  const { platform } = await params;
  const entry = routedEntry(platform);
  if (!entry) notFound();
  const [settingsText, pausedRails] = await Promise.all([getSettingsTextValues(), getPausedRailKeys()]);

  return (
    <IntegrationGuide
      entry={entry}
      release={pluginReleaseFor(entry)}
      path={integrationHref(entry)}
      settingsText={settingsText}
      pausedRails={pausedRails}
    />
  );
}
