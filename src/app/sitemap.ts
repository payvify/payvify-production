import type { MetadataRoute } from "next";
import { query, queryOne, type BlogPostRow, type GuideRow } from "@/lib/db";
import { filterLiveBlogPosts, filterLiveGuides } from "@/lib/content-visibility";
import { SITE_BASE_URL } from "@/lib/schema";
import { ACCEPT_TOKEN_LIST } from "@/lib/commercial/accept-data";
import { NETWORKS_COMMERCIAL_LIST } from "@/lib/commercial/networks-data";
import { SOLUTIONS_INDUSTRY_LIST } from "@/lib/commercial/solutions-data";
import { COMPARE_PAGES_LIST } from "@/lib/commercial/compare-data";

export const dynamic = "force-dynamic";

function buildLanguageMap(path: string): Record<string, string> {
  const fullUrl = `${SITE_BASE_URL}${path === "/" ? "" : path}`;
  return {
    en: `${fullUrl}?hl=en`,
    ru: `${fullUrl}?hl=ru`,
    es: `${fullUrl}?hl=es`,
    fr: `${fullUrl}?hl=fr`,
    de: `${fullUrl}?hl=de`,
    "x-default": fullUrl,
  };
}

function safeLastModified(raw: string | null | undefined, fallback: Date): Date {
  if (!raw) return fallback;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? fallback : parsed;
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  let now = new Date();
  let posts: Array<
    Pick<
      BlogPostRow,
      "slug" | "updated_at" | "is_published" | "publish_status" | "scheduled_for"
    >
  > = [];
  let guides: Array<
    Pick<GuideRow, "slug" | "updated_at" | "publish_status" | "scheduled_for">
  > = [];

  try {
    const clockRow = await queryOne<{ db_now: string }>(
      "SELECT NOW()::text AS db_now"
    );
    if (clockRow?.db_now) {
      const dbDate = new Date(clockRow.db_now);
      if (!Number.isNaN(dbDate.getTime())) {
        now = dbDate;
      }
    }

    const nowIso = now.toISOString();
    const liveClause =
      "(publish_status = 'published' OR (publish_status = 'scheduled' AND scheduled_for IS NOT NULL AND scheduled_for <= $1))";

    const [rawPosts, rawGuides] = await Promise.all([
      query<
        Pick<
          BlogPostRow,
          "slug" | "updated_at" | "is_published" | "publish_status" | "scheduled_for"
        >
      >(
        `SELECT slug, updated_at, is_published, publish_status, scheduled_for
         FROM blog_posts
         WHERE is_published = 1 AND ${liveClause}
         ORDER BY published_at DESC`,
        [nowIso]
      ),
      query<
        Pick<GuideRow, "slug" | "updated_at" | "publish_status" | "scheduled_for">
      >(
        `SELECT slug, updated_at, publish_status, scheduled_for
         FROM guides
         WHERE ${liveClause}
         ORDER BY learning_track ASC, track_order ASC`,
        [nowIso]
      ),
    ]);

    posts = filterLiveBlogPosts(rawPosts, now);
    guides = filterLiveGuides(rawGuides, now);
  } catch {
    // Graceful fallback if database is unreachable during build or cold start
    posts = [];
    guides = [];
  }

  const staticEntries: Array<{
    path: string;
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
    priority: number;
  }> = [
    { path: "/", changeFrequency: "daily", priority: 1.0 },
    { path: "/guides", changeFrequency: "weekly", priority: 0.8 },
    { path: "/docs", changeFrequency: "weekly", priority: 0.8 },
    { path: "/docs/woocommerce", changeFrequency: "weekly", priority: 0.8 },
    { path: "/no-kyc-compliance", changeFrequency: "weekly", priority: 0.8 },
    { path: "/security", changeFrequency: "monthly", priority: 0.8 },
    { path: "/affiliates", changeFrequency: "weekly", priority: 0.8 },
    { path: "/glossary", changeFrequency: "weekly", priority: 0.8 },
    ...ACCEPT_TOKEN_LIST.map((t) => ({
      path: `/accept/${t.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...NETWORKS_COMMERCIAL_LIST.map((n) => ({
      path: `/networks/${n.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...SOLUTIONS_INDUSTRY_LIST.map((s) => ({
      path: `/solutions/${s.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    ...COMPARE_PAGES_LIST.map((c) => ({
      path: `/compare/${c.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.8,
    })),
    { path: "/blog", changeFrequency: "daily", priority: 0.7 },
    { path: "/about", changeFrequency: "monthly", priority: 0.7 },
    { path: "/editorial-policy", changeFrequency: "monthly", priority: 0.6 },
    { path: "/contact", changeFrequency: "monthly", priority: 0.6 },
    { path: "/register", changeFrequency: "monthly", priority: 0.6 },
    { path: "/login", changeFrequency: "monthly", priority: 0.5 },
    { path: "/status", changeFrequency: "hourly", priority: 0.5 },
    { path: "/privacy", changeFrequency: "yearly", priority: 0.5 },
    { path: "/terms", changeFrequency: "yearly", priority: 0.5 },
    { path: "/cookies", changeFrequency: "yearly", priority: 0.5 },
  ];

  const staticRoutes: MetadataRoute.Sitemap = staticEntries.map((item) => ({
    url: `${SITE_BASE_URL}${item.path === "/" ? "/" : item.path}`,
    lastModified: now,
    changeFrequency: item.changeFrequency,
    priority: item.priority,
    alternates: {
      languages: buildLanguageMap(item.path),
    },
  }));

  const guideRoutes: MetadataRoute.Sitemap = guides.map((g) => {
    const guidePath = `/guides/${g.slug}`;
    return {
      url: `${SITE_BASE_URL}${guidePath}`,
      lastModified: safeLastModified(g.updated_at, now),
      changeFrequency: "monthly",
      priority: 0.8,
      alternates: {
        languages: buildLanguageMap(guidePath),
      },
    };
  });

  const blogRoutes: MetadataRoute.Sitemap = posts.map((post) => {
    const postPath = `/blog/${post.slug}`;
    return {
      url: `${SITE_BASE_URL}${postPath}`,
      lastModified: safeLastModified(post.updated_at, now),
      changeFrequency: "monthly",
      priority: 0.7,
      alternates: {
        languages: buildLanguageMap(postPath),
      },
    };
  });

  return [...staticRoutes, ...guideRoutes, ...blogRoutes];
}
