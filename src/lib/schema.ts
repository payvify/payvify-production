import type { Metadata } from "next";
import { buildOgImagePath } from "./og";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  applySettingsTextDeep,
  type SettingsTextValues,
} from "./settings-text";

export const SITE_BASE_URL = (
  process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io"
).replace(/\/$/, "");

export const SUPPORTED_HREFLANGS = ["en", "ru", "es", "fr", "de"] as const;

export interface BreadcrumbItem {
  name: string;
  path: string;
}

export interface FaqSchemaItem {
  question: string;
  answer: string;
}

export interface HowToStepItem {
  name: string;
  text: string;
}

export interface CitationSourceItem {
  label: string;
  url: string;
}

export interface ArticleSchemaInput {
  headline: string;
  description: string;
  slug: string;
  pathOverride?: string;
  proficiencyLevel?: "Beginner" | "Intermediate" | "Advanced" | "Expert";
  schemaType?: "TechArticle" | "Article" | "HowTo";
  authorName: string;
  authorRole: string;
  authorBio?: string | null;
  reviewerName: string;
  reviewerRole?: string | null;
  datePublished: string;
  dateModified: string;
  lastReviewedAt?: string | null;
  keywords: string | string[];
  articleSection: string;
  wordCount?: number;
  citations?: CitationSourceItem[];
  speakableSelectors?: string[];
}

export interface DocsSchemaInput {
  headline: string;
  description: string;
  path: string;
  dateModified?: string;
  /** TechArticle proficiencyLevel: who the page is written for. */
  proficiencyLevel?: "Beginner" | "Expert";
}

/**
 * A downloadable package offered on a page (a store plugin), described as a
 * SoftwareApplication with its download, version and size.
 */
export interface SoftwareDownloadSchemaInput {
  /** e.g. "Payvify for WooCommerce". */
  name: string;
  description: string;
  /** The page that offers the download, e.g. "/docs/woocommerce". */
  path: string;
  /** Public path of the file, e.g. "/downloads/payvify-woocommerce.zip". */
  downloadPath: string;
  version: string;
  fileSizeBytes: number;
  /** YYYY-MM-DD. */
  datePublished?: string;
  /** The platform it runs on, e.g. "WordPress with WooCommerce". */
  operatingSystem?: string;
  /** e.g. ["WordPress 6.0+", "PHP 7.4+"]. */
  softwareRequirements?: string[];
  /** e.g. "Payment gateway plugin". */
  applicationSubCategory?: string;
  /** URL of the license. */
  license?: string;
}

export interface WebPageSchemaInput {
  type: "WebPage" | "AboutPage" | "ContactPage" | "CollectionPage";
  name: string;
  description: string;
  path: string;
  dateModified?: string;
}

export interface ServiceSchemaInput {
  name: string;
  description: string;
  serviceType: string;
  path: string;
  areaServed?: string;
}

export interface DefinedTermItem {
  term: string;
  slug: string;
  definition: string;
  level?: string;
}

export interface SchemaGraphOptions {
  /**
   * The super admin values (getSettingsTextValues) that settings tokens in the
   * graph ({{coin_count}}, {{fee_percent}}, ...) are replaced with. Without
   * them the built-in values are used, so no raw token reaches a crawler.
   */
  settingsText?: SettingsTextValues;
  breadcrumbs?: BreadcrumbItem[];
  faqs?: FaqSchemaItem[];
  howTo?: {
    name: string;
    description: string;
    totalTimeIso?: string;
    steps: HowToStepItem[];
  };
  article?: ArticleSchemaInput;
  docsArticle?: DocsSchemaInput;
  webPage?: WebPageSchemaInput;
  service?: ServiceSchemaInput;
  itemList?: {
    name: string;
    description: string;
    path: string;
    items: Array<{
      name: string;
      url: string;
      description?: string;
    }>;
  };
  definedTermSet?: {
    name: string;
    description: string;
    path: string;
    terms: DefinedTermItem[];
  };
  includeSoftwareApp?: boolean;
  feePercent?: number;
  /** A free downloadable plugin offered on the page. */
  softwareDownload?: SoftwareDownloadSchemaInput;
}

/** schema.org fileSize: a number with its unit, e.g. "48 KB". */
function schemaFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "";
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * The canonical URL of a page. There are no language alternates: the
 * interface language is a visitor preference stored in a cookie, so every URL
 * serves one document and a ?hl= variant would only be a duplicate of it.
 */
export function buildHreflangAlternates(
  path: string,
  canonicalOverride?: string | null
): NonNullable<Metadata["alternates"]> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return { canonical: canonicalOverride?.trim() || normalizedPath };
}

const BRAND_SUFFIX = /\s*[|\u2014\u2013-]\s*Payvify(?:\.io)?(?:\s+Guide)?\s*$/i;

/** A title without a trailing "| Payvify" (the brand is added once, where it fits). */
export function stripBrandSuffix(title: string): string {
  return String(title || "").replace(/\s+/g, " ").trim().replace(BRAND_SUFFIX, "").trim();
}

/**
 * The <title> for search results: at most 60 characters, which is what a
 * result shows before it is cut. A longer title keeps its main clause (the
 * text before " | " or an em dash), then drops a trailing parenthesis, then
 * ends at a word. "| Payvify" is added when it fits and the title does not
 * already name Payvify.
 */
export function buildSearchTitle(raw: string, max = 60): string {
  let t = stripBrandSuffix(raw);
  if (t.length > max) {
    const pipe = t.indexOf(" | ");
    if (pipe >= 24) t = t.slice(0, pipe).trim();
  }
  if (t.length > max) {
    const dash = t.search(/ [\u2014\u2013] /);
    if (dash >= 12) t = t.slice(0, dash).trim();
  }
  if (t.length > max) {
    const noParen = t.replace(/\s*\([^)]*\)\s*$/, "").trim();
    if (noParen.length >= 24) t = noParen;
  }
  if (t.length > max) {
    const cut = t.slice(0, max + 1);
    t = cut.slice(0, cut.lastIndexOf(" ")).replace(/[\s,:;&|\u2014\u2013-]+$/, "").trim();
  }
  if (!/payvify/i.test(t) && t.length + 10 <= max) t = `${t} | Payvify`;
  return t;
}

/**
 * A meta description of at most 155 characters: whole sentences when they
 * fit, otherwise cut at a word with an ellipsis.
 */
export function clampDescription(raw: string, max = 155): string {
  const text = String(raw || "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const window = text.slice(0, max + 1);
  const sentence = /^(.*[.!?])\s/.exec(window);
  if (sentence && sentence[1].length >= 100) return sentence[1];
  const cut = window.slice(0, window.lastIndexOf(" ", max - 1));
  return `${cut.replace(/[\s,;:\u2014\u2013-]+$/, "")}\u2026`;
}

/**
 * Standardized Next.js Metadata builder with Canonical, Hreflang, OpenGraph, and Twitter cards.
 */
export function buildPageMetadata(params: {
  title: string;
  description: string;
  path: string;
  keywords?: string[];
  canonicalOverride?: string | null;
  ogType?: "website" | "article";
  publishedTime?: string;
  modifiedTime?: string;
  authors?: string[];
  section?: string;
  /** Keep the page out of search results (sign-in and similar pages). */
  noindex?: boolean;
  /**
   * The super admin values (getSettingsTextValues) for settings tokens in the
   * title, description and keywords ({{fee_percent}}, ...). They are replaced
   * before the title is shortened and the preview image is signed; without
   * values the built-in ones are used, so no raw token reaches a crawler.
   */
  settingsText?: SettingsTextValues;
}): Metadata {
  const normalizedPath = params.path.startsWith("/")
    ? params.path
    : `/${params.path}`;
  const fullUrl = `${SITE_BASE_URL}${normalizedPath === "/" ? "" : normalizedPath}`;
  const values = params.settingsText ?? WRITTEN_SETTINGS_TEXT_VALUES;
  const title = applySettingsText(params.title, values);
  const keywords = params.keywords?.map((keyword) => applySettingsText(keyword, values));
  // Search results get the short title; social cards the full one.
  const searchTitle = buildSearchTitle(title);
  const socialTitle = stripBrandSuffix(title);
  const description = clampDescription(applySettingsText(params.description, values));
  const image = {
    url: buildOgImagePath(socialTitle, normalizedPath),
    width: 1200,
    height: 630,
    alt: socialTitle,
  };

  return {
    title: { absolute: searchTitle },
    description,
    ...(params.noindex ? { robots: { index: false, follow: true } } : {}),
    keywords,
    alternates: buildHreflangAlternates(
      normalizedPath,
      params.canonicalOverride
    ),
    openGraph: {
      type: params.ogType || "website",
      siteName: "Payvify",
      locale: "en_US",
      title: socialTitle,
      description,
      url: fullUrl,
      images: [image],
      ...(params.ogType === "article"
        ? {
            publishedTime: params.publishedTime,
            modifiedTime: params.modifiedTime,
            authors: params.authors,
            section: params.section,
          }
        : {}),
    },
    twitter: {
      card: "summary_large_image",
      title: socialTitle,
      description,
      images: [image.url],
    },
  };
}

/**
 * Centralized Type-Safe Schema.org `@graph` Builder.
 */
export function buildSchemaGraph(options: SchemaGraphOptions = {}): {
  "@context": "https://schema.org";
  "@graph": Array<Record<string, unknown>>;
} {
  const {
    breadcrumbs,
    faqs,
    howTo,
    article,
    docsArticle,
    webPage,
    service,
    itemList,
    definedTermSet,
    includeSoftwareApp = false,
    softwareDownload,
    settingsText = WRITTEN_SETTINGS_TEXT_VALUES,
  } = options;
  // The fee quoted in the offers follows the super admin settings (through
  // settingsText) unless the caller passes its own value.
  const feePercent = options.feePercent ?? settingsText.feePercent;

  const orgId = `${SITE_BASE_URL}/#organization`;
  const websiteId = `${SITE_BASE_URL}/#website`;

  const graph: Array<Record<string, unknown>> = [
    {
      "@type": "Organization",
      "@id": orgId,
      name: "Payvify",
      legalName: "Payvify Non-Custodial Payment Systems",
      url: SITE_BASE_URL,
      logo: {
        "@type": "ImageObject",
        url: "https://payvify.io/logo.svg",
        contentUrl: `${SITE_BASE_URL}/logo.svg`,
      },
      description:
        "Non-custodial crypto payment gateway: customers pay USDC, USDT, EURC, ETH, POL, BNB, SOL, BTC, LTC, DOGE or TRX straight into the merchant's own wallet on Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON.",
      knowsAbout: [
        "Non-Custodial Crypto Payment Processing",
        "Solidity Smart Contract Payment Routers",
        "Solana SPL Token and Native SOL Settlement",
        "Bitcoin, Litecoin and Dogecoin UTXO Payments",
        "USDC, USDT and EURC Stablecoin Settlement",
        "USDT TRC-20 and TRX Payments on TRON",
        "HMAC-SHA256 Webhook Cryptography",
        "E-commerce Plugins for WooCommerce, PrestaShop, OpenCart, Magento and WHMCS",
      ],
      contactPoint: {
        "@type": "ContactPoint",
        contactType: "technical support",
        url: `${SITE_BASE_URL}/docs`,
        availableLanguage: [
          "English",
          "Russian",
          "Spanish",
          "French",
          "German",
        ],
      },
    },
    {
      "@type": "WebSite",
      "@id": websiteId,
      url: SITE_BASE_URL,
      name: "Payvify",
      alternateName: "Payvify.io",
      description: "Non-custodial multi-chain crypto payment gateway: customers pay straight into the merchant's own wallet.",
      publisher: { "@id": orgId },
      inLanguage: "en",
      potentialAction: {
        "@type": "SearchAction",
        target: {
          "@type": "EntryPoint",
          urlTemplate: `${SITE_BASE_URL}/blog?q={search_term_string}`,
        },
        "query-input": "required name=search_term_string",
      },
    },
  ];

  if (includeSoftwareApp) {
    graph.push({
      "@type": "SoftwareApplication",
      "@id": `${SITE_BASE_URL}/#software`,
      name: "Payvify Non-Custodial Crypto Payment Gateway",
      applicationCategory: "FinanceApplication",
      operatingSystem: "Web",
      provider: { "@id": orgId },
      featureList: [
        // The coins and networks switched on in the super admin, listed and counted.
        "{{coin_count}} coins on {{network_count}} networks: {{coin_list}} on {{network_list}}",
        "Fee split inside the payment for USDC and USDT on EVM networks (PayvifyRouter contract), for EURC on Base only when the router lists it, and for every Solana coin",
        "Bitcoin, Litecoin, Dogecoin and TRON paid straight to the merchant's address, with the fee on a fee balance",
        "Multi-provider RPC failover across Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON",
        "HMAC-SHA256 Signed Merchant Webhooks",
        "Free plugins for WooCommerce, Easy Digital Downloads, PrestaShop, OpenCart, Magento 2 and WHMCS",
        "Payment links, payment buttons and QR codes for sites without a plugin",
        "AES-256-GCM Encrypted Key Vault & Dual 2FA Security",
      ],
      offers: {
        "@type": "Offer",
        name: "Non-Custodial Pay-As-You-Go Routing",
        price: "0",
        priceCurrency: "USD",
        description: `Zero monthly base cost ($0/month) and flat ${feePercent.toFixed(2)}% non-custodial protocol routing fee per settled transaction (hardcoded 5.00% maximum Solidity cap).`,
      },
    });
  }

  if (webPage) {
    const pageUrl = `${SITE_BASE_URL}${webPage.path === "/" ? "" : webPage.path}`;
    graph.push({
      "@type": webPage.type,
      "@id": `${pageUrl}#webpage`,
      url: pageUrl,
      name: webPage.name,
      description: webPage.description,
      isPartOf: { "@id": websiteId },
      about: { "@id": orgId },
      ...(webPage.dateModified ? { dateModified: webPage.dateModified } : {}),
    });
  }

  if (service) {
    const serviceUrl = `${SITE_BASE_URL}${service.path}`;
    graph.push({
      "@type": "Service",
      "@id": `${serviceUrl}#service`,
      name: service.name,
      description: service.description,
      serviceType: service.serviceType,
      url: serviceUrl,
      provider: { "@id": orgId },
      areaServed: service.areaServed || "Worldwide",
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        description: `Non-custodial ${feePercent.toFixed(2)}% atomic smart contract payment routing with zero custody and zero monthly fees.`,
      },
    });
  }

  if (docsArticle) {
    const docUrl = `${SITE_BASE_URL}${docsArticle.path}`;
    graph.push({
      "@type": "TechArticle",
      "@id": `${docUrl}#techarticle`,
      headline: docsArticle.headline,
      description: docsArticle.description,
      url: docUrl,
      mainEntityOfPage: docUrl,
      author: { "@id": orgId },
      publisher: { "@id": orgId },
      isPartOf: { "@id": websiteId },
      inLanguage: "en",
      ...(docsArticle.dateModified
        ? { dateModified: docsArticle.dateModified }
        : {}),
      ...(docsArticle.proficiencyLevel
        ? { proficiencyLevel: docsArticle.proficiencyLevel }
        : {}),
    });
  }

  if (softwareDownload) {
    const pagePath = softwareDownload.path.startsWith("/") ? softwareDownload.path : `/${softwareDownload.path}`;
    const pageUrl = `${SITE_BASE_URL}${pagePath === "/" ? "" : pagePath}`;
    const downloadUrl = /^https?:\/\//.test(softwareDownload.downloadPath)
      ? softwareDownload.downloadPath
      : `${SITE_BASE_URL}${softwareDownload.downloadPath.startsWith("/") ? "" : "/"}${softwareDownload.downloadPath}`;
    const fileSize = schemaFileSize(softwareDownload.fileSizeBytes);
    graph.push({
      "@type": "SoftwareApplication",
      "@id": `${pageUrl}#software`,
      name: softwareDownload.name,
      description: softwareDownload.description,
      url: pageUrl,
      applicationCategory: "BusinessApplication",
      ...(softwareDownload.applicationSubCategory
        ? { applicationSubCategory: softwareDownload.applicationSubCategory }
        : {}),
      ...(softwareDownload.operatingSystem ? { operatingSystem: softwareDownload.operatingSystem } : {}),
      softwareVersion: softwareDownload.version,
      downloadUrl,
      ...(fileSize ? { fileSize } : {}),
      ...(softwareDownload.datePublished ? { datePublished: softwareDownload.datePublished } : {}),
      ...(softwareDownload.softwareRequirements?.length
        ? { softwareRequirements: softwareDownload.softwareRequirements.join(", ") }
        : {}),
      ...(softwareDownload.license ? { license: softwareDownload.license } : {}),
      isAccessibleForFree: true,
      author: { "@id": orgId },
      publisher: { "@id": orgId },
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        url: pageUrl,
      },
    });
  }

  if (article) {
    const relativePath = article.pathOverride
      ? article.pathOverride.startsWith("/")
        ? article.pathOverride
        : `/${article.pathOverride}`
      : `/blog/${article.slug}`;
    const articleUrl = `${SITE_BASE_URL}${relativePath}`;
    const authorSlug = article.authorName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    const reviewerCleanName = article.reviewerName.split(",")[0].trim();
    const reviewerSlug = reviewerCleanName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-");
    const authorId = `${SITE_BASE_URL}/#author-${authorSlug}`;
    const reviewerId = `${SITE_BASE_URL}/#author-${reviewerSlug}`;

    // A team byline ("Payvify Security Engineering") is part of the
    // organization; a person's name stays a Person.
    const bylineNode = (id: string, name: string, role: string | undefined, bio?: string) =>
      /^payvify\b/i.test(name)
        ? {
            "@type": "Organization",
            "@id": id,
            name,
            ...(bio || role ? { description: bio || role } : {}),
            parentOrganization: { "@id": orgId },
          }
        : {
            "@type": "Person",
            "@id": id,
            name,
            ...(role ? { jobTitle: role } : {}),
            ...(bio ? { description: bio } : {}),
            worksFor: { "@id": orgId },
          };
    graph.push(bylineNode(authorId, article.authorName, article.authorRole, article.authorBio || undefined));
    graph.push(
      bylineNode(
        reviewerId,
        reviewerCleanName,
        article.reviewerRole || article.reviewerName.split(",").slice(1).join(",").trim() || undefined
      )
    );

    const primaryType = article.schemaType || "TechArticle";
    const speakableCss = article.speakableSelectors?.length
      ? article.speakableSelectors
      : ["#executive-summary", "#article-takeaways"];

    // Review details belong to the page (schema.org defines lastReviewed and
    // reviewedBy on WebPage, not on Article); the article is its main entity.
    graph.push({
      "@type": "WebPage",
      "@id": `${articleUrl}#webpage`,
      url: articleUrl,
      name: article.headline,
      inLanguage: "en",
      isPartOf: { "@id": websiteId },
      mainEntity: { "@id": `${articleUrl}#article` },
      ...(article.lastReviewedAt ? { lastReviewed: article.lastReviewedAt } : {}),
      reviewedBy: { "@id": reviewerId },
    });

    graph.push({
      "@type": primaryType,
      "@id": `${articleUrl}#article`,
      headline: article.headline,
      description: article.description,
      url: articleUrl,
      mainEntityOfPage: { "@id": `${articleUrl}#webpage` },
      image: `${SITE_BASE_URL}${buildOgImagePath(article.headline, relativePath)}`,
      inLanguage: "en",
      datePublished: article.datePublished,
      dateModified: article.dateModified,
      ...(article.proficiencyLevel && primaryType === "TechArticle"
        ? { proficiencyLevel: article.proficiencyLevel }
        : {}),
      articleSection: article.articleSection,
      keywords: Array.isArray(article.keywords)
        ? article.keywords.join(", ")
        : article.keywords,
      ...(article.wordCount ? { wordCount: article.wordCount } : {}),
      author: { "@id": authorId },
      publisher: { "@id": orgId },
      isPartOf: { "@id": websiteId },
      speakable: {
        "@type": "SpeakableSpecification",
        cssSelector: speakableCss,
      },
      ...(article.citations && article.citations.length > 0
        ? {
            citation: article.citations.map((c) => ({
              "@type": "CreativeWork",
              name: c.label,
              url: c.url,
            })),
          }
        : {}),
    });
  }

  if (breadcrumbs && breadcrumbs.length > 0) {
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: breadcrumbs.map((crumb, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: crumb.name,
        item: `${SITE_BASE_URL}${crumb.path === "/" ? "" : crumb.path}`,
      })),
    });
  }

  if (faqs && faqs.length > 0) {
    graph.push({
      "@type": "FAQPage",
      mainEntity: faqs.map((f) => ({
        "@type": "Question",
        name: f.question,
        acceptedAnswer: {
          "@type": "Answer",
          text: f.answer,
        },
      })),
    });
  }

  if (howTo && howTo.steps.length > 0) {
    graph.push({
      "@type": "HowTo",
      name: howTo.name,
      description: howTo.description,
      totalTime: howTo.totalTimeIso || "PT5M",
      step: howTo.steps.map((s, idx) => ({
        "@type": "HowToStep",
        position: idx + 1,
        name: s.name,
        text: s.text,
      })),
    });
  }

  if (itemList && itemList.items.length > 0) {
    const listUrl = `${SITE_BASE_URL}${itemList.path}`;
    graph.push({
      "@type": "ItemList",
      "@id": `${listUrl}#itemlist`,
      name: itemList.name,
      description: itemList.description,
      numberOfItems: itemList.items.length,
      itemListElement: itemList.items.map((it, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        name: it.name,
        url: it.url.startsWith("http") ? it.url : `${SITE_BASE_URL}${it.url}`,
        ...(it.description ? { description: it.description } : {}),
      })),
    });
  }

  if (definedTermSet && definedTermSet.terms.length > 0) {
    const setUrl = `${SITE_BASE_URL}${definedTermSet.path}`;
    graph.push({
      "@type": "DefinedTermSet",
      "@id": `${setUrl}#termset`,
      name: definedTermSet.name,
      description: definedTermSet.description,
      url: setUrl,
      inLanguage: "en",
      publisher: { "@id": orgId },
      hasDefinedTerm: definedTermSet.terms.map((t) => ({
        "@type": "DefinedTerm",
        "@id": `${setUrl}#${t.slug}`,
        name: t.term,
        description: t.definition,
        inDefinedTermSet: `${setUrl}#termset`,
        url: `${setUrl}#${t.slug}`,
      })),
    });
  }

  // Settings tokens anywhere in the graph (this file's own text, and FAQs or
  // descriptions a page passes in) become the values set in the super admin.
  return applySettingsTextDeep(
    {
      "@context": "https://schema.org" as const,
      "@graph": graph,
    },
    settingsText
  );
}
