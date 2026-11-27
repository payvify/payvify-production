import React from "react";
import { query, type AdSlotRow } from "@/lib/db";
import { AdminAdsClient } from "@/components/AdminAdsClient";

export const dynamic = "force-dynamic";

export default async function AdminAdsPage() {
  const slots = await query<AdSlotRow>(
    "SELECT * FROM ad_slots ORDER BY slot_key ASC"
  );

  return <AdminAdsClient initialSlots={slots} />;
}
