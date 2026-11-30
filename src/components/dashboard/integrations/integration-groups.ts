import type {
  IntegrationCategory,
  IntegrationMethod,
  IntegrationPageEntry,
  PluginRelease,
} from "@/lib/integrations/types";

/**
 * How the dashboard's Integrations page groups the guides: the same groups
 * as the public hub at /integrations. Pure: safe for client components and tests.
 */

export interface IntegrationGroup {
  id: string;
  title: string;
  description: string;
  categories: readonly IntegrationCategory[];
}

export const INTEGRATION_GROUPS: readonly IntegrationGroup[] = [
  {
    id: "ecommerce",
    title: "E-commerce plugins",
    description: "Install a plugin and orders turn paid by themselves.",
    categories: ["ecommerce"],
  },
  {
    id: "billing",
    title: "Billing",
    description: "Invoices for hosting, services and subscriptions.",
    categories: ["billing"],
  },
  {
    id: "builders",
    title: "Website builders and no-code",
    description: "Paste a pay button made under Payment links; no code needed.",
    categories: ["website-builder", "no-code"],
  },
  {
    id: "developers",
    title: "Developers",
    description: "Create invoices with the API and confirm orders with signed webhooks.",
    categories: ["developer"],
  },
];

export const METHOD_LABELS: Readonly<Record<IntegrationMethod, string>> = {
  plugin: "Plugin",
  module: "Module",
  extension: "Extension",
  "gateway-module": "Gateway module",
  "payment-link": "Payment link",
  api: "API",
  sdk: "SDK",
};

/** Draft entries (no steps yet) are not linked from the dashboard. */
export function isPublishedIntegration(entry: Pick<IntegrationPageEntry, "steps" | "summary">): boolean {
  return entry.steps.length > 0 && entry.summary.trim().toLowerCase() !== "draft";
}

export interface GroupedIntegrations {
  group: IntegrationGroup;
  entries: IntegrationPageEntry[];
}

/** Published entries by group, in registry order; groups without entries are left out. */
export function groupIntegrations(entries: readonly IntegrationPageEntry[]): GroupedIntegrations[] {
  const published = entries.filter(isPublishedIntegration);
  return INTEGRATION_GROUPS.map((group) => ({
    group,
    entries: published.filter((e) => group.categories.includes(e.category)),
  })).filter((g) => g.entries.length > 0);
}

/** The guide that offers a plugin's download, when there is one. */
export function guideForPlugin(
  release: Pick<PluginRelease, "slug">,
  entries: readonly IntegrationPageEntry[]
): IntegrationPageEntry | undefined {
  return entries.find((e) => e.pluginSlug === release.slug);
}

/** "512 bytes", "34.5 KB", "1.2 MB". */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} bytes`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** "About 15 minutes". */
export function formatSetupTime(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  if (minutes < 60) return `About ${Math.round(minutes)} minutes`;
  const hours = Math.round((minutes / 60) * 10) / 10;
  return `About ${hours} hour${hours === 1 ? "" : "s"}`;
}
