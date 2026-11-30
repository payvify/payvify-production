import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  Clock,
  ShieldCheck,
  UserCheck,
  ListTree,
  ArrowRight,
  CheckCircle2,
  BookOpen,
  ExternalLink,
  Calculator,
  ChevronRight,
} from "lucide-react";
import {
  getEffectiveFeePercent,
  getPlatformSettings,
  query,
  queryOne,
  type BlogPostRow,
} from "@/lib/db";
import {
  buildLiveContentWhereClause,
  filterLiveBlogPosts,
  isContentLive,
} from "@/lib/content-visibility";
import {
  buildPageMetadata,
  type CitationSourceItem,
  type FaqSchemaItem,
} from "@/lib/schema";
import { applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import {
  MarkdownRenderer,
  extractTocHeadings,
} from "@/components/MarkdownRenderer";
import { FaqAccordion } from "@/components/FaqAccordion";
import { JsonLd } from "@/components/JsonLd";
import { AdSlotBanner } from "@/components/AdSlotBanner";
import { ReadingProgressBar } from "@/components/ReadingProgressBar";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [row, settingsText] = await Promise.all([
    queryOne<BlogPostRow>("SELECT * FROM blog_posts WHERE slug = $1", [slug]),
    getSettingsTextValues(),
  ]);

  if (!row || !isContentLive(row)) {
    return { title: "Article Not Found" };
  }
  // Stored text may quote admin settings ({{fee_limit}}): the title and
  // description carry the current values, like the page itself.
  const post = applySettingsTextDeep({ ...row }, settingsText);

  let tags: string[] = [];
  try {
    tags = JSON.parse(post.tags_json || "[]") as string[];
  } catch {
    tags = [];
  }

  return buildPageMetadata({
    title: post.meta_title,
    description: post.meta_description,
    path: `/blog/${post.slug}`,
    canonicalOverride: post.canonical_url,
    keywords: [post.focus_keyword, post.category, ...tags, "Payvify"],
    ogType: "article",
    publishedTime: post.published_at,
    modifiedTime: post.updated_at,
    authors: [post.author_name],
    section: post.category,
  });
}

export default async function BlogArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [row, settingsText] = await Promise.all([
    queryOne<BlogPostRow>("SELECT * FROM blog_posts WHERE slug = $1", [slug]),
    getSettingsTextValues(),
  ]);

  if (!row || !isContentLive(row)) {
    notFound();
  }
  // Settings tokens in the stored text ({{fee_limit}} and the like, see
  // settings-text.ts) become the values set in the super admin before anything
  // below reads the row: body, FAQ, takeaways, table of contents and JSON-LD.
  const post = applySettingsTextDeep({ ...row }, settingsText);

  const activeFee = getEffectiveFeePercent(await getPlatformSettings());
  const { clause: liveClause, nowIso } = buildLiveContentWhereClause(
    undefined,
    1
  );

  const rawRelatedPosts = await query<{
    title: string;
    slug: string;
    category: string;
    reading_time_min: number;
    summary: string;
    is_published: number;
    publish_status: "published" | "scheduled" | "draft";
    scheduled_for: string | null;
  }>(
    `SELECT title, slug, category,
            COALESCE(reading_time_min, reading_time) AS reading_time_min,
            COALESCE(excerpt, meta_description) AS summary,
            is_published, publish_status, scheduled_for
     FROM blog_posts
     WHERE is_published = 1 AND ${liveClause} AND slug != $2
     ORDER BY CASE WHEN category = $3 THEN 0 ELSE 1 END ASC, published_at DESC
     LIMIT 6`,
    // The stored category, as the column holds it.
    [nowIso, slug, row.category]
  );
  const relatedPosts = filterLiveBlogPosts(rawRelatedPosts)
    .slice(0, 3)
    .map((rel) => applySettingsTextDeep({ ...rel }, settingsText));

  const tocHeadings = extractTocHeadings(post.content, settingsText);

  let faqs: FaqSchemaItem[] = [];
  try {
    faqs = JSON.parse(post.faq_json || "[]") as FaqSchemaItem[];
  } catch {
    faqs = [];
  }

  let keyTakeaways: string[] = [];
  try {
    keyTakeaways = JSON.parse(post.key_takeaways_json || "[]") as string[];
  } catch {
    keyTakeaways = [];
  }

  let sources: CitationSourceItem[] = [];
  try {
    sources = JSON.parse(post.sources_json || "[]") as CitationSourceItem[];
  } catch {
    sources = [];
  }

  let tags: string[] = [];
  try {
    tags = JSON.parse(post.tags_json || "[]") as string[];
  } catch {
    tags = [];
  }

  const wordCount = post.content
    .replace(/[`#*_|>-]/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  const reviewerCleanName = post.reviewer_name.split(",")[0].trim();
  const reviewerRole =
    post.reviewer_role ||
    post.reviewer_name.split(",").slice(1).join(",").trim() ||
    "Technical Security Reviewer";

  const readMin = post.reading_time_min || post.reading_time || 10;
  const lastReviewedIso = post.last_reviewed_at || post.updated_at;

  return (
    <>
      <ReadingProgressBar />

      <JsonLd
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Blog", path: "/blog" },
          {
            name: post.category,
            path: `/blog?category=${encodeURIComponent(post.category)}`,
          },
          { name: post.title, path: `/blog/${post.slug}` },
        ]}
        article={{
          headline: post.title,
          description: post.meta_description,
          slug: post.slug,
          schemaType: post.schema_type || "TechArticle",
          authorName: post.author_name,
          authorRole: post.author_role,
          authorBio: post.author_bio,
          reviewerName: reviewerCleanName,
          reviewerRole,
          datePublished: post.published_at,
          dateModified: post.updated_at,
          lastReviewedAt: lastReviewedIso,
          keywords: [post.focus_keyword, ...tags],
          articleSection: post.category,
          wordCount,
          citations: sources,
          speakableSelectors: ["#executive-summary", "#article-takeaways"],
        }}
        faqs={faqs}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        {/* Visible Semantic Breadcrumb Navigation */}
        <nav
          aria-label="Breadcrumb"
          className="mb-8 flex flex-wrap items-center gap-1.5 text-xs text-slate-400"
        >
          <Link href="/" className="hover:text-emerald-400 transition-colors">
            Home
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <Link
            href="/blog"
            className="hover:text-emerald-400 transition-colors"
          >
            Blog
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <Link
            href={`/blog?category=${encodeURIComponent(post.category)}`}
            className="text-emerald-300 hover:underline"
          >
            {post.category}
          </Link>
          <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
          <span className="text-slate-300 truncate max-w-xs sm:max-w-md">
            {post.title}
          </span>
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Main Article Column */}
          <article className="lg:col-span-8 space-y-8">
            <header className="space-y-5 pb-8 border-b border-slate-800">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-semibold">
                  {post.category}
                </span>
                <span className="inline-flex items-center gap-1 text-slate-300">
                  <Clock className="w-3.5 h-3.5 text-emerald-400" />
                  {readMin} min technical read ({wordCount.toLocaleString("en-US")}{" "}
                  words)
                </span>
                <span>
                  Published{" "}
                  {new Date(post.published_at).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
                <span className="text-emerald-300">
                  Technically Reviewed{" "}
                  {new Date(lastReviewedIso).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
                {post.title}
              </h1>

              <p
                id="executive-summary"
                className="text-base text-slate-300 leading-relaxed"
              >
                {post.excerpt || post.meta_description}
              </p>

              {/* E-E-A-T Author & Technical Reviewer Header */}
              <div className="p-4 rounded-2xl surface-card grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0">
                    <UserCheck className="w-4 h-4 text-emerald-400" />
                  </div>
                  <div>
                    <div className="text-slate-400">Authored By</div>
                    <div className="font-bold text-white">{post.author_name}</div>
                    <div className="text-slate-400">{post.author_role}</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/35 flex items-center justify-center shrink-0">
                    <ShieldCheck className="w-4 h-4 text-sky-400" />
                  </div>
                  <div>
                    <div className="text-slate-400">Technically Reviewed By</div>
                    <div className="font-bold text-white">
                      {reviewerCleanName}
                    </div>
                    <div className="text-emerald-400">{reviewerRole}</div>
                  </div>
                </div>
              </div>

              {/* Answer-First Executive Summary / Key Takeaways Box (GEO & AI Overviews) */}
              {keyTakeaways.length > 0 && (
                <section
                  id="article-takeaways"
                  aria-label="Executive Summary and Key Takeaways"
                  className="p-5 sm:p-6 rounded-2xl bg-emerald-950/25 border border-emerald-500/35 space-y-3"
                >
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
                    <BookOpen className="w-4 h-4 text-emerald-400" />
                    <span>Executive Summary &amp; Key Takeaways</span>
                  </div>
                  <ul className="space-y-2.5 text-xs sm:text-sm text-slate-200 leading-relaxed">
                    {keyTakeaways.map((point, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </header>

            <MarkdownRenderer content={post.content} settings={settingsText} />

            {/* Interactive FAQ Accordion (Matching FAQPage JSON-LD) */}
            {faqs.length > 0 && (
              <FaqAccordion
                title="Frequently Asked Technical Questions"
                items={faqs}
              />
            )}

            {/* Sources & Primary Technical References */}
            {sources.length > 0 && (
              <section
                aria-label="Sources and Technical References"
                className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3"
              >
                <h2 className="text-base font-bold text-white">
                  Sources &amp; Verifiable Technical References
                </h2>
                <ol className="space-y-2 text-xs text-slate-300 list-decimal pl-5 marker:text-emerald-400">
                  {sources.map((src, idx) => (
                    <li key={idx}>
                      <a
                        href={src.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-sky-300 hover:text-emerald-300 hover:underline break-all"
                      >
                        <span>{src.label}</span>
                        <ExternalLink className="w-3 h-3 shrink-0" />
                      </a>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {/* Author & Technical Reviewer Bio Box */}
            <section
              aria-label="Author and technical review"
              className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                  Author &amp; Technical Review
                </div>
                <Link
                  href="/editorial-policy"
                  className="text-xs font-semibold text-emerald-400 hover:underline"
                >
                  YMYL Editorial Policy &rarr;
                </Link>
              </div>

              <div className="space-y-2">
                <div className="text-sm font-bold text-white">
                  {post.author_name}{" "}
                  <span className="text-xs font-normal text-slate-400">
                    &mdash; {post.author_role}
                  </span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  {post.author_bio ||
                    "Written and maintained by the team that builds and runs Payvify."}
                </p>
              </div>

              <div className="pt-3 border-t border-slate-800 text-xs text-slate-400 leading-relaxed">
                <strong className="text-slate-200">Technical Verification:</strong>{" "}
                Reviewed by{" "}
                <strong className="text-white">{reviewerCleanName}</strong> (
                {reviewerRole}) on{" "}
                {new Date(lastReviewedIso).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })}{" "}
                against canonical ERC-20 contracts and OpenZeppelin v5 standards.
              </div>
            </section>

            {/* Non-Intrusive Calculator & Account CTA */}
            <section className="p-6 sm:p-7 rounded-2xl surface-bento flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="space-y-1.5">
                <h2 className="text-lg font-bold text-white">
                  Compare {activeFee.toFixed(2)}% Non-Custodial Routing Against Card Fees
                </h2>
                <p className="text-xs text-slate-300 leading-relaxed max-w-xl">
                  Model your exact net savings versus 2.9% + $0.30 processors or deploy a free non-custodial merchant account in 30 seconds.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                <Link
                  href="/#fee-calculator-heading"
                  className="btn-secondary-fintech !min-h-0 px-4 py-2.5 rounded-xl text-xs"
                >
                  <Calculator className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Test {activeFee.toFixed(2)}% Calculator</span>
                </Link>
                <Link
                  href="/register"
                  className="btn-primary-fintech !min-h-0 px-4 py-2.5 rounded-xl text-xs"
                >
                  <span>Open Free Account</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </section>

            {/* Related Internal Linking Cluster */}
            {relatedPosts.length > 0 && (
              <section className="pt-6 border-t border-slate-800 space-y-5">
                <h2 className="text-xl font-bold text-white">
                  Related Architecture &amp; Integration Guides
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  {relatedPosts.map((rel) => (
                    <Link
                      key={rel.slug}
                      href={`/blog/${rel.slug}`}
                      className="p-4 rounded-xl bg-carbon-900 border border-slate-800 hover:border-emerald-500/40 transition-colors flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-2">
                        <span className="text-[11px] font-semibold text-emerald-400">
                          {rel.category}
                        </span>
                        <h3 className="text-sm font-bold text-white leading-snug">
                          {rel.title}
                        </h3>
                        <p className="text-[11px] text-slate-400 line-clamp-2">
                          {rel.summary}
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
                        {rel.reading_time_min} min read
                        <ArrowRight className="w-3 h-3" />
                      </span>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </article>

          {/* Sticky Table of Contents + Sidebar Ad Slot */}
          <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-24">
            {tocHeadings.length > 0 && (
              <nav
                aria-label="Table of Contents"
                className="p-5 rounded-2xl surface-card space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
                  <ListTree className="w-4 h-4 text-emerald-400" />
                  <span>Table of Contents</span>
                </div>
                <ul className="space-y-2 text-xs border-l border-white/[0.08] pl-3">
                  {tocHeadings.map((h) => (
                    <li key={h.id} className={h.level === 3 ? "pl-3" : ""}>
                      <a
                        href={`#${h.id}`}
                        className="text-slate-400 hover:text-emerald-400 transition-colors block py-0.5 leading-snug"
                      >
                        {h.text}
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}

            <AdSlotBanner slotKey="blog_sidebar" />

            <div className="p-5 rounded-2xl surface-bento space-y-3">
              <div className="text-sm font-bold text-white">
                Zero Custody. Instant Settlement.
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Generate your first non-custodial USDC/USDT payment link on Base, Polygon, Arbitrum, or BNB Chain in 30 seconds.
              </p>
              <Link
                href="/register"
                className="btn-primary-fintech !min-h-0 px-4 py-2 rounded-xl text-xs"
              >
                Deploy Merchant Account
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </>
  );
}
