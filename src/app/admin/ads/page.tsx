import React from "react";
import { query, type AdSlotRow } from "@/lib/db";
import { getUnlockedSuperAdmin } from "@/lib/admin-guard";
import { AdminAdsClient } from "@/components/AdminAdsClient";

export const dynamic = "force-dynamic";

export default async function AdminAdsPage() {
  // Must run before any data is loaded; the layout alone does not protect this page.
  const admin = await getUnlockedSuperAdmin();
  if (!admin) return null;

  const slots = await query<AdSlotRow>(
    "SELECT * FROM ad_slots ORDER BY slot_key ASC"
  );

  return <AdminAdsClient initialSlots={slots} />;
}
