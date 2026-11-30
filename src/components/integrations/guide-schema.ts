import type { SchemaGraphOptions } from "@/lib/schema";
import type { IntegrationPageEntry, PluginRelease } from "@/lib/integrations/types";
import { INTEGRATIONS_HUB_PATH, isoDuration } from "@/lib/integrations";
import { toPlainText } from "./rich-text";

/** FAQ text as it is shown and indexed: backticks are markup, not content. */
export function plainFaqs(entry: Pick<IntegrationPageEntry, "faqs">): Array<{ question: string; answer: string }> {
  return entry.faqs.map((f) => ({ question: toPlainText(f.question), answer: toPlainText(f.answer) }));
}

const PLATFORM_OS: Record<string, string> = {
  woocommerce: "WordPress with WooCommerce",
  "easy-digital-downloads": "WordPress with Easy Digital Downloads",
  prestashop: "PrestaShop",
  opencart: "OpenCart",
  magento: "Magento Open Source and Adobe Commerce",
  whmcs: "WHMCS",
};

/**
 * Structured data of an integration page: a TechArticle, a HowTo for the
 * steps, the breadcrumb trail, the FAQ, and, when a package is published,
 * a free SoftwareApplication with its download.
 */
export function integrationGuideSchema(
  entry: IntegrationPageEntry,
  release: PluginRelease | undefined,
  path: string
): SchemaGraphOptions {
  const proficiency =
    entry.difficulty === "Developer" ? "Expert" : entry.difficulty === "Beginner" ? "Beginner" : undefined;
  return {
    docsArticle: {
      headline: entry.heroTitle,
      description: entry.metaDescription,
      path,
      dateModified: entry.updatedAt,
      ...(proficiency ? { proficiencyLevel: proficiency } : {}),
    },
    ...(entry.steps.length > 0
      ? {
          howTo: {
            name: entry.heroTitle,
            description: toPlainText(entry.summary) || entry.metaDescription,
            totalTimeIso: isoDuration(entry.timeMinutes),
            steps: entry.steps.map((s) => ({
              name: s.title,
              text: `${toPlainText(s.body)} Check: ${toPlainText(s.check)}`.trim(),
            })),
          },
        }
      : {}),
    breadcrumbs: [
      { name: "Home", path: "/" },
      { name: "Integrations", path: INTEGRATIONS_HUB_PATH },
      { name: entry.name, path },
    ],
    faqs: plainFaqs(entry),
    ...(release
      ? {
          softwareDownload: {
            name: release.name,
            description: entry.metaDescription,
            path,
            downloadPath: release.downloadPath,
            version: release.version,
            fileSizeBytes: release.sizeBytes,
            datePublished: release.releasedAt,
            operatingSystem: PLATFORM_OS[entry.slug] ?? release.platform,
            softwareRequirements: release.requires,
            applicationSubCategory: `Payment gateway ${entry.method === "plugin" ? "plugin" : entry.method === "gateway-module" ? "module" : entry.method} for ${release.platform}`,
            license: "https://opensource.org/licenses/MIT",
          },
        }
      : {}),
  };
}
