import type { MetadataRoute } from "next";
import { query, type BlogPostRow, type GuideRow } from "@/lib/db";
import {
  buildLiveContentWhereClause,
  filterLiveBlogPosts,
  filterLiveGuides,
} from "@/lib/content-visibility";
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

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const { clause, nowIso } = buildLiveContentWhereClause(undefined, 1);

  const rawPosts = await query<
    Pick<
      BlogPostRow,
      "slug" | "updated_at" | "is_published" | "publish_status" | "scheduled_for"
    >
  >(
    `SELECT slug, updated_at, is_published, publish_status, scheduled_for
     FROM blog_posts
     WHERE is_published = 1 AND ${clause}
     ORDER BY published_at DESC`,
    [nowIso]
  );
  const posts = filterLiveBlogPosts(rawPosts);

  const rawGuides = await query<
    Pick<GuideRow, "slug" | "updated_at" | "publish_status" | "scheduled_for">
  >(
    `SELECT slug, updated_at, publish_status, scheduled_for
     FROM guides
     WHERE ${clause}
     ORDER BY learning_track ASC, track_order ASC`,
    [nowIso]
  );
  const guides = filterLiveGuides(rawGuides);

  const now = new Date();

  const staticEntries: Array<{
    path: string;
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"];
    priority: number;
  }> = [
    { path: "/", changeFrequency: "daily", priority: 1.0 },
    { path: "/guides", changeFrequency: "weekly", priority: 0.93 },
    { path: "/no-kyc-compliance", changeFrequency: "weekly", priority: 0.92 },
    { path: "/affiliates", changeFrequency: "weekly", priority: 0.87 },
    ...ACCEPT_TOKEN_LIST.map((t) => ({
      path: `/accept/${t.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.9,
    })),
    ...NETWORKS_COMMERCIAL_LIST.map((n) => ({
      path: `/networks/${n.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.88,
    })),
    ...SOLUTIONS_INDUSTRY_LIST.map((s) => ({
      path: `/solutions/${s.slug}`,
      changeFrequency: "weekly" as const,
      priority: 0.88,
    })),
    ...COMPARE_PAGES_LIST.map((c) => ({
      path: `/compare/${c.slug}`,
      changeFrequency: "monthly" as const,
      priority: 0.86,
    })),
    { path: "/docs", changeFrequency: "weekly", priority: 0.9 },
    { path: "/docs/woocommerce", changeFrequency: "weekly", priority: 0.9 },
    { path: "/blog", changeFrequency: "daily", priority: 0.9 },
    { path: "/glossary", changeFrequency: "weekly", priority: 0.88 },
    { path: "/security", changeFrequency: "monthly", priority: 0.85 },
    { path: "/status", changeFrequency: "hourly", priority: 0.85 },
    { path: "/contact", changeFrequency: "monthly", priority: 0.8 },
    { path: "/about", changeFrequency: "monthly", priority: 0.8 },
    { path: "/editorial-policy", changeFrequency: "monthly", priority: 0.8 },
    { path: "/register", changeFrequency: "monthly", priority: 0.75 },
    { path: "/login", changeFrequency: "monthly", priority: 0.6 },
    { path: "/terms", changeFrequency: "yearly", priority: 0.55 },
    { path: "/privacy", changeFrequency: "yearly", priority: 0.55 },
    { path: "/cookies", changeFrequency: "yearly", priority: 0.55 },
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
      lastModified: new Date(g.updated_at),
      changeFrequency: "monthly",
      priority: 0.88,
      alternates: {
        languages: buildLanguageMap(guidePath),
      },
    };
  });

  const blogRoutes: MetadataRoute.Sitemap = posts.map((post) => {
    const postPath = `/blog/${post.slug}`;
    return {
      url: `${SITE_BASE_URL}${postPath}`,
      lastModified: new Date(post.updated_at),
      changeFrequency: "monthly",
      priority: 0.85,
      alternates: {
        languages: buildLanguageMap(postPath),
      },
    };
  });

  return [...staticRoutes, ...guideRoutes, ...blogRoutes];
}
