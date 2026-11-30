import React from "react";
import { cookies } from "next/headers";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import { query, type BlogPostRow, type GuideRow } from "@/lib/db";
import { getUnlockedSuperAdmin } from "@/lib/admin-guard";
import { AdminBlogClient } from "@/components/AdminBlogClient";

export const dynamic = "force-dynamic";

export default async function AdminBlogPage() {
  // Must run before any data is loaded; the layout alone does not protect this page.
  const admin = await getUnlockedSuperAdmin();
  if (!admin) return null;

  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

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
