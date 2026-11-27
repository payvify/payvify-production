import React from "react";
import { queryOne, type AdSlotRow } from "@/lib/db";
import { AdSlotClient } from "./AdSlotClient";

interface AdSlotBannerProps {
  slotKey: AdSlotRow["slot_key"];
  className?: string;
}

export async function AdSlotBanner({
  slotKey,
  className = "",
}: AdSlotBannerProps) {
  const slot = await queryOne<AdSlotRow>(
    "SELECT * FROM ad_slots WHERE slot_key = $1",
    [slotKey]
  );

  if (!slot || Number(slot.is_enabled) !== 1 || !slot.html_code.trim()) {
    return null;
  }

  return (
    <aside
      aria-label={slot.label}
      className={`my-3 ${className}`}
      data-ad-slot={slotKey}
    >
      <AdSlotClient
        slotKey={slot.slot_key}
        htmlCode={slot.html_code}
        requiresConsent={Number(slot.requires_consent) === 1}
      />
    </aside>
  );
}
