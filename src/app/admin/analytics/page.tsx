import React from "react";
import type { Metadata } from "next";
import { getUnlockedSuperAdmin } from "@/lib/admin-guard";
import { DEFAULT_ANALYTICS_RANGE_DAYS, type VisitAnalyticsReport } from "@/lib/analytics";
import { getVisitAnalytics } from "@/lib/analytics-store";
import { AdminAnalyticsClient } from "@/components/AdminAnalyticsClient";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Visitor Analytics",
};

export default async function AdminAnalyticsPage() {
  // Must run before any data is loaded; the layout alone does not protect this page.
  const admin = await getUnlockedSuperAdmin();
  if (!admin) return null;

  // A failed read shows a notice with a retry instead of an error page.
  let report: VisitAnalyticsReport | null = null;
  try {
    report = await getVisitAnalytics(DEFAULT_ANALYTICS_RANGE_DAYS);
  } catch (err) {
    console.error(
      "[Payvify Analytics] Report failed:",
      err instanceof Error ? err.message : err
    );
  }

  return <AdminAnalyticsClient initialReport={report} />;
}
