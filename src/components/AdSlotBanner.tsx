import React from "react";
import { queryOne, type AdSlotRow } from "@/lib/db";
import { applySettingsText } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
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

  // A slot's text may quote settings as tokens, for example "Accept
  // {{coin_count}} Coins on {{network_count}} Networks" in the header banner.
  // They become the values set in the super admin here, on the server, so the
  // page and the data sent with it never carry a raw token.
  const settingsText = await getSettingsTextValues();

  return (
    <aside
      aria-label={applySettingsText(slot.label, settingsText)}
      className={`my-3 ${className}`}
      data-ad-slot={slotKey}
    >
      <AdSlotClient
        slotKey={slot.slot_key}
        htmlCode={applySettingsText(slot.html_code, settingsText)}
        requiresConsent={Number(slot.requires_consent) === 1}
      />
    </aside>
  );
}
