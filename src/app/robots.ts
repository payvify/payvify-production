import type { MetadataRoute } from "next";
import { SITE_BASE_URL } from "@/lib/schema";

export default function robots(): MetadataRoute.Robots {
  const disallowedPrivatePaths = [
    "/admin",
    "/admin/",
    "/dashboard",
    "/dashboard/",
    "/api/",
    "/pay/",
  ];

  const crawlers = [
    "*",
    "Googlebot",
    "Bingbot",
    "OAI-SearchBot",
    "GPTBot",
    "ChatGPT-User",
    "ClaudeBot",
    "PerplexityBot",
    "Google-Extended",
    "Applebot-Extended",
  ];

  return {
    rules: crawlers.map((ua) => ({
      userAgent: ua,
      allow: "/",
      disallow: disallowedPrivatePaths,
    })),
    sitemap: `${SITE_BASE_URL}/sitemap.xml`,
    host: SITE_BASE_URL,
  };
}
