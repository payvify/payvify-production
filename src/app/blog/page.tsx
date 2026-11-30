import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { BookOpen, ShieldCheck } from "lucide-react";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import { query as dbQuery, type BlogPostRow } from "@/lib/db";
import {
  buildLiveContentWhereClause,
  filterLiveBlogPosts,
} from "@/lib/content-visibility";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText, applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { JsonLd } from "@/components/JsonLd";
import { AdSlotBanner } from "@/components/AdSlotBanner";
import {
  BlogDirectoryClient,
  type PublicBlogCardItem,
} from "@/components/BlogDirectoryClient";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "Web3 Payment Economics, Non-Custodial Architecture & Security Research",
    description:
      "Peer-reviewed fintech economics and engineering research on credit card hidden fees, SWIFT vs. Layer-2 USDC/EURC settlement, friendly fraud chargebacks, and Solidity payment routing.",
    path: "/blog",
    keywords: [
      "crypto payment engineering blog",
      "non-custodial gateway research",
      "credit card hidden fees vs USDC",
      "B2B stablecoin settlement vs SWIFT",
      "USDC Layer-2 merchant economics",
    ],
  });
}

export default async function BlogIndexPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; category?: string }>;
}) {
  const sp = await searchParams;
  const query = (sp.q || "").trim();
  const categoryFilter = (sp.category || "").trim();

  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

  const { clause: liveClause, nowIso } = buildLiveContentWhereClause(
    undefined,
    1
  );
  const [rawPosts, settingsText] = await Promise.all([
    dbQuery<BlogPostRow>(
      `SELECT * FROM blog_posts
       WHERE is_published = 1 AND ${liveClause}
       ORDER BY featured DESC, published_at DESC`,
      [nowIso]
    ),
    getSettingsTextValues(),
  ]);
  const livePosts = filterLiveBlogPosts(rawPosts);

  const categories = applySettingsTextDeep(
    Array.from(new Set(livePosts.map((p) => p.category))),
    settingsText
  );

  const cards: PublicBlogCardItem[] = livePosts.map((post) => {
    let tags: string[] = [];
    try {
      tags = JSON.parse(post.tags_json || "[]") as string[];
    } catch {
      tags = [];
    }

    return {
      id: post.id,
      slug: post.slug,
      title: post.title,
      excerpt: post.excerpt || post.meta_description,
      category: post.category,
      focus_keyword: post.focus_keyword,
      tags,
      author_name: post.author_name,
      author_role: post.author_role,
      reviewer_name: post.reviewer_name.split(",")[0].trim(),
      reading_time_min: post.reading_time_min || post.reading_time || 11,
      last_reviewed_at: post.last_reviewed_at || post.updated_at,
      published_at: post.published_at,
      featured: post.featured,
    };
  });
  // Titles, excerpts and tags are stored text: settings tokens ({{fee_limit}})
  // are replaced here, before the cards reach the client component and JSON-LD.
  const cardItems = applySettingsTextDeep(cards, settingsText);

  return (
    <>
      <JsonLd
        webPage={{
          type: "CollectionPage",
          name: "Payvify Fintech Economics & Non-Custodial Engineering Research Blog",
          // The stablecoin rate is Payvify's fee, set in the super admin.
          description: applySettingsText(
            "Peer-reviewed editorial research covering global payment economics, card interchange vs. {{fee_percent}} Layer-2 stablecoins, B2B treasury architecture, and smart contract security.",
            settingsText
          ),
          path: "/blog",
        }}
        itemList={{
          name: "Published Payvify Research Articles",
          description:
            "Currently live, peer-reviewed fintech and Web3 payment engineering articles on Payvify.",
          path: "/blog",
          items: cardItems.map((p) => ({
            name: p.title,
            url: `/blog/${p.slug}`,
            description: p.excerpt,
          })),
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Research Blog", path: "/blog" },
        ]}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-10">
        <header className="max-w-3xl space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="eyebrow-pill">
              <BookOpen className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>{dict.blogHub.badge}</span>
            </div>
            <span className="inline-flex items-center px-3 py-1 rounded-full bg-carbon-900 border border-white/[0.08] font-mono tabular-metric text-xs font-semibold text-slate-200">
              {cardItems.length} Live Articles
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            {dict.blogHub.heading}
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {dict.blogHub.subheading}
          </p>
        </header>

        <BlogDirectoryClient
          posts={cardItems}
          categories={categories}
          initialQuery={query}
          initialCategory={categoryFilter}
          labels={dict.blogHub}
          sidebarSlot={
            <>
              <div className="p-6 rounded-2xl surface-card space-y-3">
                <div className="flex items-center gap-2 text-emerald-400 text-xs font-semibold uppercase tracking-wider">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>YMYL Editorial Review Standard</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Every article is checked by a second Payvify team against primary sources (issuer registries, EIPs, regulations and block explorers) before it is published, and corrected when the facts change.
                </p>
                <Link
                  href="/editorial-policy"
                  className="inline-block text-xs font-semibold text-emerald-400 hover:text-emerald-300 underline"
                >
                  Inspect Editorial &amp; Fact-Checking Policy &rarr;
                </Link>
              </div>

              <AdSlotBanner slotKey="blog_sidebar" />
            </>
          }
        />

        {/* Every live article as a plain link: the directory above pages on the
            client, and a crawler that does not click would miss what is past page one. */}
        <section aria-labelledby="blog-archive-heading" className="cv-auto pt-10 border-t border-white/[0.06] space-y-4">
          <h2 id="blog-archive-heading" className="text-lg font-bold text-white">
            All articles
          </h2>
          <ul className="grid sm:grid-cols-2 gap-x-8 gap-y-2">
            {cardItems.map((post) => (
              <li key={post.id} className="flex items-baseline justify-between gap-4 text-sm">
                <Link href={`/blog/${post.slug}`} className="text-slate-300 hover:text-emerald-300">
                  {post.title}
                </Link>
                <time dateTime={post.published_at} className="shrink-0 font-mono text-[11px] text-slate-500">
                  {post.published_at.slice(0, 10)}
                </time>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
