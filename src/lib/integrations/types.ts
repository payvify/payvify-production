/**
 * Shared shapes for the /integrations pages and the downloadable plugins.
 *
 * Every platform page (WooCommerce, PrestaShop, Shopify, Laravel, ...) is one
 * `IntegrationPageEntry`. Plugins are described by `PluginRelease` records that
 * scripts/build-plugins.mjs writes into src/lib/integrations/plugin-manifest.ts
 * from plugins/<slug>/plugin.json, so a page can show the exact version, size
 * and SHA-256 of the file it offers.
 *
 * Pure types: safe to import from client components.
 */

export type IntegrationCategory =
  | "ecommerce"
  | "billing"
  | "website-builder"
  | "developer"
  | "no-code";

export type IntegrationMethod =
  | "plugin"
  | "module"
  | "extension"
  | "gateway-module"
  | "payment-link"
  | "api"
  | "sdk";

export type IntegrationDifficulty = "Beginner" | "Intermediate" | "Developer";

export interface PluginRelease {
  /** Folder under plugins/ and key used by IntegrationPageEntry.pluginSlug, e.g. "woocommerce". */
  slug: string;
  /** Platform name as people search for it, e.g. "WooCommerce". */
  platform: string;
  /** Human name of the package, e.g. "Payvify for WooCommerce". */
  name: string;
  /** Semantic version, e.g. "2.0.0". */
  version: string;
  /** File name of the download, e.g. "payvify-woocommerce.zip". */
  fileName: string;
  /** Public path of the download, e.g. "/downloads/payvify-woocommerce.zip". */
  downloadPath: string;
  sizeBytes: number;
  /** Lowercase hex SHA-256 of the zip. */
  sha256: string;
  /** ISO date (YYYY-MM-DD) of this release. */
  releasedAt: string;
  /** Minimum versions, e.g. ["WordPress 6.0+", "WooCommerce 7.0+", "PHP 7.4+"]. */
  requires: string[];
  /** Versions it was checked against, e.g. ["WooCommerce 9.x"]. */
  testedUpTo: string[];
  /** One line per change in this version, newest first. */
  changelog: string[];
  /** Paths inside the zip, for the page that lists what is installed. */
  files: string[];
}

export interface IntegrationStep {
  title: string;
  /**
   * Plain text. Paragraphs are separated by a blank line, a line starting with
   * "- " is a bullet, `code` in backticks is shown as code. No HTML.
   */
  body: string;
  /** How the reader can tell the step worked. One or two sentences. */
  check: string;
}

export type IntegrationCodeLanguage =
  | "bash"
  | "php"
  | "javascript"
  | "typescript"
  | "python"
  | "ruby"
  | "go"
  | "html"
  | "json"
  | "text";

export interface IntegrationCodeSample {
  label: string;
  language: IntegrationCodeLanguage;
  code: string;
}

export interface IntegrationTroubleshootingRow {
  symptom: string;
  cause: string;
  fix: string;
}

export interface IntegrationFaq {
  question: string;
  answer: string;
}

export interface IntegrationLink {
  label: string;
  href: string;
}

export interface IntegrationPageEntry {
  /** URL segment under /integrations, lowercase with hyphens, e.g. "prestashop". */
  slug: string;
  /** Platform name, e.g. "PrestaShop". */
  name: string;
  category: IntegrationCategory;
  method: IntegrationMethod;
  /** Search title WITHOUT the " | Payvify" suffix, at most 50 characters. */
  metaTitle: string;
  /** 110 to 155 characters. */
  metaDescription: string;
  heroTitle: string;
  heroSubtitle: string;
  /** Two or three plain sentences: what the reader ends up with. */
  summary: string;
  /** Who this route suits, e.g. "Shops already running PrestaShop 8". */
  bestFor: string[];
  /** What to have ready before starting. */
  requirements: string[];
  /** Realistic time to finish, in minutes. */
  timeMinutes: number;
  difficulty: IntegrationDifficulty;
  /** Key of the PluginRelease offered on the page, when there is a download. */
  pluginSlug?: string;
  /** At least 4 steps, in order. */
  steps: IntegrationStep[];
  codeSamples?: IntegrationCodeSample[];
  /** How coins and networks are chosen with this route. */
  coinsNote: string;
  /** At least 3 rows. */
  troubleshooting: IntegrationTroubleshootingRow[];
  /** At least 4 questions. */
  faqs: IntegrationFaq[];
  /** Internal links (start with "/") to related pages. */
  related: IntegrationLink[];
  /** Honest limits of this route, e.g. what a platform does not allow. */
  limitations?: string[];
  /** ISO date (YYYY-MM-DD) the page content was last checked. */
  updatedAt: string;
  /** When the page lives elsewhere (e.g. "/docs/woocommerce"), the hub links there. */
  canonicalPath?: string;
}
