import type {
  IntegrationCategory,
  IntegrationMethod,
  IntegrationPageEntry,
  PluginRelease,
} from "./types";
import { PLUGIN_RELEASES, getPluginRelease } from "./plugin-manifest";
import woocommerce from "./platforms/woocommerce";
import easyDigitalDownloads from "./platforms/easy-digital-downloads";
import prestashop from "./platforms/prestashop";
import opencart from "./platforms/opencart";
import magento from "./platforms/magento";
import whmcs from "./platforms/whmcs";
import shopify from "./platforms/shopify";
import wix from "./platforms/wix";
import squarespace from "./platforms/squarespace";
import webflow from "./platforms/webflow";
import wordpress from "./platforms/wordpress";
import htmlWebsite from "./platforms/html-website";
import paymentLinks from "./platforms/payment-links";
import nodejs from "./platforms/nodejs";
import nextjs from "./platforms/nextjs";
import php from "./platforms/php";
import laravel from "./platforms/laravel";
import python from "./platforms/python";
import rubyOnRails from "./platforms/ruby-on-rails";
import go from "./platforms/go";

/** The hub that lists every integration. */
export const INTEGRATIONS_HUB_PATH = "/integrations";

/**
 * The WooCommerce page keeps its original address: guides, the dashboard and
 * other sites link to it, and it also serves the single PHP file.
 */
export const WOOCOMMERCE_DOCS_PATH = "/docs/woocommerce";

/**
 * Every integration page, in the order the hub lists them. Each entry is one
 * file under ./platforms. Pure data: safe to import from client components,
 * but prefer server components (the entries carry long code samples).
 *
 * Values set in the super admin are written as settings tokens (see
 * settings-text.ts), never as amounts: {{fee_limit}}, {{fee_percent}},
 * {{invoice_expiry}}, {{rail_count}}. Every place that shows entry text
 * replaces them with the current values: the guide page (IntegrationGuide),
 * the hub (heroTitle, heroSubtitle, metaDescription) and llms.txt and
 * llms-full.txt (metaDescription, summary, requirements, limitations), whose
 * routes pass their whole text through applySettingsText. The dashboard and
 * the footer show only name, method, difficulty and time, and metadata uses
 * metaTitle: those fields hold no tokens (tests/integrations-pages.test.ts).
 */
export const INTEGRATION_ENTRIES: readonly IntegrationPageEntry[] = [
  // E-commerce plugins
  { ...woocommerce, canonicalPath: WOOCOMMERCE_DOCS_PATH },
  easyDigitalDownloads,
  prestashop,
  opencart,
  magento,
  // Billing
  whmcs,
  // Website builders and no-code
  shopify,
  wix,
  squarespace,
  webflow,
  wordpress,
  htmlWebsite,
  paymentLinks,
  // Developers
  nodejs,
  nextjs,
  php,
  laravel,
  python,
  rubyOnRails,
  go,
];

export function getIntegration(slug: string): IntegrationPageEntry | undefined {
  return INTEGRATION_ENTRIES.find((e) => e.slug === slug);
}

/** Where the page for an entry lives (WooCommerce keeps /docs/woocommerce). */
export function integrationHref(entry: Pick<IntegrationPageEntry, "slug" | "canonicalPath">): string {
  return entry.canonicalPath ?? `/integrations/${entry.slug}`;
}

/** Entries rendered by /integrations/[platform] (the others live at their canonicalPath). */
export function routedIntegrationEntries(): IntegrationPageEntry[] {
  return INTEGRATION_ENTRIES.filter((e) => !e.canonicalPath);
}

/** The downloadable package an entry offers, once scripts/build-plugins.mjs has built it. */
export function pluginReleaseFor(
  entry: Pick<IntegrationPageEntry, "pluginSlug">,
  releases?: readonly PluginRelease[]
): PluginRelease | undefined {
  if (!entry.pluginSlug) return undefined;
  return releases ? releases.find((r) => r.slug === entry.pluginSlug) : getPluginRelease(entry.pluginSlug);
}

// ---------------------------------------------------------------------------
// Labels and groups
// ---------------------------------------------------------------------------

export const INTEGRATION_CATEGORY_LABELS: Record<IntegrationCategory, string> = {
  ecommerce: "E-commerce",
  billing: "Billing",
  "website-builder": "Website builder",
  developer: "Developers",
  "no-code": "No code",
};

export const INTEGRATION_METHOD_LABELS: Record<IntegrationMethod, string> = {
  plugin: "Plugin",
  module: "Module",
  extension: "Extension",
  "gateway-module": "Gateway module",
  "payment-link": "Payment link or button",
  api: "API",
  sdk: "SDK",
};

/** The word that follows a platform name, as in "PrestaShop module". */
export const INTEGRATION_METHOD_NOUNS: Record<IntegrationMethod, string> = {
  plugin: "plugin",
  module: "module",
  extension: "extension",
  "gateway-module": "gateway module",
  "payment-link": "payment links",
  api: "API guide",
  sdk: "SDK",
};

/** True when orders are marked paid without the merchant doing anything. */
export function updatesOrdersAutomatically(method: IntegrationMethod): boolean {
  return method !== "payment-link";
}

const PACKAGE_METHODS: readonly IntegrationMethod[] = ["plugin", "module", "extension", "gateway-module"];

/** True for an integration installed as a package in the platform (plugin, module, extension). */
export function isPackageMethod(method: IntegrationMethod): boolean {
  return PACKAGE_METHODS.includes(method);
}

/** The store plugin pages, in hub order. */
export function pluginIntegrationEntries(): IntegrationPageEntry[] {
  return INTEGRATION_ENTRIES.filter((e) => e.pluginSlug || isPackageMethod(e.method));
}

export type IntegrationGroupId = "ecommerce" | "billing" | "builders" | "developers";

export interface IntegrationGroup {
  id: IntegrationGroupId;
  title: string;
  description: string;
  categories: readonly IntegrationCategory[];
}

/** How the hub groups the entries, in order. Every category belongs to exactly one group. */
export const INTEGRATION_GROUPS: readonly IntegrationGroup[] = [
  {
    id: "ecommerce",
    title: "E-commerce plugins",
    description:
      "Free plugins for the shop software you already run. Customers choose Pay with crypto at checkout and the order is marked paid on its own.",
    categories: ["ecommerce"],
  },
  {
    id: "billing",
    title: "Billing",
    description:
      "For hosting companies and software sellers that bill with WHMCS: clients pay their invoices in crypto and the payment is applied for you.",
    categories: ["billing"],
  },
  {
    id: "builders",
    title: "Website builders and no-code",
    description:
      "No plugin and no code: create a payment link in your dashboard and paste its button on your site, or share the link anywhere.",
    categories: ["website-builder", "no-code"],
  },
  {
    id: "developers",
    title: "Developers",
    description:
      "Create invoices from your server, verify signed webhooks and check the status as a fallback. Complete samples for each language.",
    categories: ["developer"],
  },
];

export function integrationGroupOf(entry: Pick<IntegrationPageEntry, "category">): IntegrationGroup | undefined {
  return INTEGRATION_GROUPS.find((g) => g.categories.includes(entry.category));
}

/** The entries of one hub group; `entries` lets the hub pass entries whose tokens it has replaced. */
export function integrationsInGroup(
  groupId: IntegrationGroupId,
  entries: readonly IntegrationPageEntry[] = INTEGRATION_ENTRIES
): IntegrationPageEntry[] {
  const group = INTEGRATION_GROUPS.find((g) => g.id === groupId);
  if (!group) return [];
  return entries.filter((e) => group.categories.includes(e.category));
}

// ---------------------------------------------------------------------------
// Dates, paths and sizes
// ---------------------------------------------------------------------------

/** The most recent updatedAt of all entries (YYYY-MM-DD). */
export function latestIntegrationUpdate(
  entries: readonly Pick<IntegrationPageEntry, "updatedAt">[] = INTEGRATION_ENTRIES
): string {
  let best = "";
  for (const e of entries) if (/^\d{4}-\d{2}-\d{2}$/.test(e.updatedAt) && e.updatedAt > best) best = e.updatedAt;
  return best || "2026-11-30";
}

/** The hub and every integration page, each with the date its content last changed. */
export function integrationSitemapEntries(
  entries: readonly IntegrationPageEntry[] = INTEGRATION_ENTRIES
): Array<{ path: string; lastModified: string }> {
  return [
    { path: INTEGRATIONS_HUB_PATH, lastModified: latestIntegrationUpdate(entries) },
    ...entries.map((e) => ({ path: integrationHref(e), lastModified: e.updatedAt })),
  ];
}

/** "48.2 KB", "1.4 MB": what a person reads next to a download button. */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${Math.round(bytes)} bytes`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

/** "about 10 minutes", "about 2 hours". */
export function formatDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "";
  if (minutes < 60) return `about ${Math.round(minutes)} minutes`;
  const hours = minutes / 60;
  const rounded = Math.round(hours * 2) / 2;
  return `about ${rounded} hour${rounded === 1 ? "" : "s"}`;
}

/** schema.org duration, e.g. "PT15M" or "PT2H". */
export function isoDuration(minutes: number): string {
  const m = Math.max(1, Math.round(Number.isFinite(minutes) ? minutes : 1));
  return m % 60 === 0 ? `PT${m / 60}H` : m > 60 ? `PT${Math.floor(m / 60)}H${m % 60}M` : `PT${m}M`;
}

// ---------------------------------------------------------------------------
// llms.txt and llms-full.txt
// ---------------------------------------------------------------------------

function oneLine(text: string): string {
  return String(text || "").replace(/\s+/g, " ").trim();
}

function releaseLine(baseUrl: string, release: PluginRelease): string {
  const requires = release.requires.length ? `; requires ${release.requires.join(", ")}` : "";
  return `- ${release.name} ${release.version} (${release.platform}): ${baseUrl}${release.downloadPath} (${formatFileSize(release.sizeBytes)}, SHA-256 ${release.sha256}${requires})`;
}

/**
 * The Integrations section of llms.txt (`detailed: false`) or llms-full.txt
 * (`detailed: true`), generated from the registry and the plugin manifest so
 * it never claims more than the pages and packages do.
 */
export function buildIntegrationsLlmsSection(
  baseUrl: string,
  options: {
    detailed?: boolean;
    entries?: readonly IntegrationPageEntry[];
    releases?: readonly PluginRelease[];
  } = {}
): string {
  const entries = options.entries ?? INTEGRATION_ENTRIES;
  const releases = options.releases ?? PLUGIN_RELEASES;
  const base = baseUrl.replace(/\/$/, "");
  const hubLine = `- [Integrations hub](${base}${INTEGRATIONS_HUB_PATH}): every way to add Payvify to a website: store plugins, payment links and buttons, and the API with server samples.`;

  // In group order, so the text reads like the hub page.
  const ordered: Array<{ entry: IntegrationPageEntry; group: IntegrationGroup }> = [];
  for (const group of INTEGRATION_GROUPS) {
    for (const entry of entries) if (group.categories.includes(entry.category)) ordered.push({ entry, group });
  }

  const plugins = entries.filter((e) => e.pluginSlug);
  const downloadLines = plugins
    .map((e) => pluginReleaseFor(e, releases))
    .filter((r): r is PluginRelease => Boolean(r))
    .map((r) => releaseLine(base, r));
  if (downloadLines.length === 0 && plugins.length > 0) {
    downloadLines.push(
      `- Each plugin page lists its download, version and SHA-256: ${plugins.map((e) => `${base}${integrationHref(e)}`).join(", ")}`
    );
  }
  if (entries.some((e) => e.slug === "woocommerce")) {
    downloadLines.push(
      `- The WooCommerce plugin is also offered as its single PHP file (payvify-woocommerce.php) at ${base}/api/docs/woocommerce-plugin, for installing by FTP.`
    );
  }

  if (!options.detailed) {
    const pageLines = ordered.map(
      ({ entry: e }) =>
        `- [${e.name} ${INTEGRATION_METHOD_NOUNS[e.method]}](${base}${integrationHref(e)}): ${oneLine(e.metaDescription)}`
    );
    return [hubLine, ...pageLines, "", "Plugin downloads:", ...downloadLines].join("\n");
  }

  const blocks = ordered.map(({ entry: e, group }) => {
    const release = pluginReleaseFor(e, releases);
    return [
      `### ${e.name}`,
      `URL: ${base}${integrationHref(e)}`,
      `Group: ${group.title} | Method: ${INTEGRATION_METHOD_LABELS[e.method]} | Difficulty: ${e.difficulty} | Time: ${formatDuration(e.timeMinutes)} | Orders update automatically: ${updatesOrdersAutomatically(e.method) ? "yes" : "no"}`,
      `Summary: ${oneLine(e.summary)}`,
      e.requirements.length ? `Requirements: ${e.requirements.map(oneLine).join("; ")}` : "",
      release
        ? `Download: ${base}${release.downloadPath} (version ${release.version}, ${formatFileSize(release.sizeBytes)}, SHA-256 ${release.sha256})`
        : e.pluginSlug
          ? "Download: listed on the page once the package is published."
          : "",
      e.limitations?.length ? `Limitations: ${e.limitations.map(oneLine).join(" ")}` : "",
    ]
      .filter(Boolean)
      .join("\n");
  });
  return [hubLine, ...blocks, ["### Plugin downloads", ...downloadLines].join("\n")].join("\n\n");
}
