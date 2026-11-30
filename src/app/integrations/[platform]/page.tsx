import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  getIntegration,
  integrationHref,
  pluginReleaseFor,
  routedIntegrationEntries,
} from "@/lib/integrations";
import { buildPageMetadata } from "@/lib/schema";
import { IntegrationGuide } from "@/components/integrations/IntegrationGuide";

export const dynamicParams = false;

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
  return buildPageMetadata({
    title: entry.metaTitle,
    description: entry.metaDescription,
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

export default async function IntegrationPlatformPage({
  params,
}: {
  params: Promise<{ platform: string }>;
}) {
  const { platform } = await params;
  const entry = routedEntry(platform);
  if (!entry) notFound();

  return <IntegrationGuide entry={entry} release={pluginReleaseFor(entry)} path={integrationHref(entry)} />;
}
