import type { MetadataRoute } from "next";
import { SITE_BASE_URL } from "@/lib/schema";

export default function robots(): MetadataRoute.Robots {
  const allowedPublicPaths = [
    "/",
    "/blog",
    "/glossary",
    "/docs",
    "/security",
    "/about",
    "/editorial-policy",
    "/status",
    "/terms",
    "/privacy",
    "/cookies",
    "/llms.txt",
    "/llms-full.txt",
  ];

  const disallowedPrivatePaths = [
    "/admin",
    "/admin/",
    "/dashboard",
    "/dashboard/",
    "/api/admin",
    "/api/admin/",
    "/api/user",
    "/api/user/",
    "/api/merchant/",
    "/api/auth/",
    "/pay/",
  ];

  const majorCrawlers = [
    "*",
    "Googlebot",
    "OAI-SearchBot",
    "PerplexityBot",
    "ChatGPT-User",
    "ClaudeBot",
    "Google-Extended",
  ];

  return {
    rules: majorCrawlers.map((ua) => ({
      userAgent: ua,
      allow: allowedPublicPaths,
      disallow: disallowedPrivatePaths,
    })),
    sitemap: `${SITE_BASE_URL}/sitemap.xml`,
    host: SITE_BASE_URL,
  };
}
