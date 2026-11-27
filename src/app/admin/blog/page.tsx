import React from "react";
import { cookies } from "next/headers";
import { LOCALE_COOKIE_NAME, resolveLocale, getDictionary } from "@/i18n";
import { query, type BlogPostRow, type GuideRow } from "@/lib/db";
import { AdminBlogClient } from "@/components/AdminBlogClient";

export const dynamic = "force-dynamic";

export default async function AdminBlogPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = getDictionary(locale);

  const [posts, guides] = await Promise.all([
    query<BlogPostRow>("SELECT * FROM blog_posts ORDER BY published_at DESC"),
    query<GuideRow>("SELECT * FROM guides ORDER BY track_order ASC"),
  ]);

  return (
    <AdminBlogClient
      initialPosts={posts}
      initialGuides={guides}
      labels={dict.adminAutoDrip}
    />
  );
}
