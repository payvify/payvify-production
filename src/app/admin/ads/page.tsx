import React from "react";
import { query, type AdSlotRow } from "@/lib/db";
import { getUnlockedSuperAdmin } from "@/lib/admin-guard";
import { AdminAdsClient } from "@/components/AdminAdsClient";
import { AdminMediaUploader } from "@/components/AdminMediaUploader";

export const dynamic = "force-dynamic";

export default async function AdminAdsPage() {
  // Must run before any data is loaded; the layout alone does not protect this page.
  const admin = await getUnlockedSuperAdmin();
  if (!admin) return null;

  const slots = await query<AdSlotRow>(
    "SELECT * FROM ad_slots ORDER BY slot_key ASC"
  );

  return (
    <div className="space-y-6">
      <AdminMediaUploader />
      <AdminAdsClient initialSlots={slots} />
    </div>
  );
}
