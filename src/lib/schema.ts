import type { Metadata } from "next";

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
}

/**
 * Generates consistent multilingual hreflang alternates (`en`, `ru`, `es`, `fr`, `de`, `x-default`)
 * for Next.js Metadata and XML Sitemaps.
 */
export function buildHreflangAlternates(
  path: string,
  canonicalOverride?: string | null
): NonNullable<Metadata["alternates"]> {
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const fullUrl = `${SITE_BASE_URL}${normalizedPath === "/" ? "" : normalizedPath}`;
  const sep = normalizedPath.includes("?") ? "&" : "?";

  return {
    canonical: canonicalOverride?.trim() || normalizedPath,
    languages: {
      en: `${fullUrl}${sep}hl=en`,
      ru: `${fullUrl}${sep}hl=ru`,
      es: `${fullUrl}${sep}hl=es`,
      fr: `${fullUrl}${sep}hl=fr`,
      de: `${fullUrl}${sep}hl=de`,
      "x-default": fullUrl,
    },
  };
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
}): Metadata {
  const normalizedPath = params.path.startsWith("/")
    ? params.path
    : `/${params.path}`;
  const fullUrl = `${SITE_BASE_URL}${normalizedPath === "/" ? "" : normalizedPath}`;

  return {
    title: params.title,
    description: params.description,
    keywords: params.keywords,
    alternates: buildHreflangAlternates(
      normalizedPath,
      params.canonicalOverride
    ),
    openGraph: {
      type: params.ogType || "website",
      siteName: "Payvify.io",
      title: params.title,
      description: params.description,
      url: fullUrl,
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
      title: params.title,
      description: params.description,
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
    feePercent = 0.5,
  } = options;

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
        "Non-custodial multi-chain crypto payment processor and atomic settlement router enabling instant USDC, USDT, SOL, and BTC merchant checkout across Base, Solana, Bitcoin, Polygon, Arbitrum One, and BNB Smart Chain.",
      knowsAbout: [
        "Non-Custodial Crypto Payment Processing",
        "Solidity Smart Contract Payment Routers",
        "Solana SPL Token and Native SOL Settlement",
        "Bitcoin SegWit and Taproot UTXO Settlement",
        "USDC and USDT Layer-2 Settlement",
        "HMAC-SHA256 Webhook Cryptography",
        "WooCommerce Multi-Chain Crypto Integration",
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
      name: "Payvify.io — Non-Custodial Multi-Chain Crypto Payment Gateway",
      publisher: { "@id": orgId },
      inLanguage: ["en", "ru", "es", "fr", "de"],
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
        "Atomic Smart Contract Payment Splitting (PayvifyRouter.sol on EVM)",
        "Native Solana SPL USDC, USDT & SOL Atomic Transfers (~0.4s Block Time)",
        "Native Bitcoin SegWit & Taproot BIP-21 UTXO Settlement",
        "Multi-RPC & Esplora Failover Pool across Base, Solana, Bitcoin, Polygon, Arbitrum One, and BNB Smart Chain",
        "HMAC-SHA256 Signed Merchant Webhooks",
        "Single-File WordPress WooCommerce Multi-Chain Gateway Plugin",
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
      ...(docsArticle.dateModified
        ? { dateModified: docsArticle.dateModified }
        : {}),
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
    const authorId = `${SITE_BASE_URL}/#person-${authorSlug}`;
    const reviewerId = `${SITE_BASE_URL}/#person-${reviewerSlug}`;

    graph.push({
      "@type": "Person",
      "@id": authorId,
      name: article.authorName,
      jobTitle: article.authorRole,
      ...(article.authorBio ? { description: article.authorBio } : {}),
      worksFor: { "@id": orgId },
    });

    graph.push({
      "@type": "Person",
      "@id": reviewerId,
      name: reviewerCleanName,
      jobTitle:
        article.reviewerRole ||
        article.reviewerName.split(",").slice(1).join(",").trim() ||
        "Technical Security Reviewer",
      worksFor: { "@id": orgId },
    });

    const primaryType = article.schemaType || "TechArticle";
    const speakableCss = article.speakableSelectors?.length
      ? article.speakableSelectors
      : ["#executive-summary", "#article-takeaways"];

    graph.push({
      "@type": primaryType,
      "@id": `${articleUrl}#article`,
      headline: article.headline,
      description: article.description,
      url: articleUrl,
      mainEntityOfPage: articleUrl,
      datePublished: article.datePublished,
      dateModified: article.dateModified,
      ...(article.lastReviewedAt
        ? { lastReviewed: article.lastReviewedAt }
        : {}),
      ...(article.proficiencyLevel
        ? { proficiencyLevel: article.proficiencyLevel }
        : {}),
      articleSection: article.articleSection,
      keywords: Array.isArray(article.keywords)
        ? article.keywords.join(", ")
        : article.keywords,
      ...(article.wordCount ? { wordCount: article.wordCount } : {}),
      author: { "@id": authorId },
      reviewedBy: { "@id": reviewerId },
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

  return {
    "@context": "https://schema.org",
    "@graph": graph,
  };
}
