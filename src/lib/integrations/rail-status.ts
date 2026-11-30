import { MAINNET_RAILS } from "../rail-controls";
import { getRuntimeConfig, isRailEnabledInConfig, type ResolvedRuntimeConfig } from "../runtime-config";

/**
 * The network and coin pairs the super admin has switched off, either the
 * pair itself (Networks & Coins) or its whole network, as "network:CURRENCY"
 * keys in MAINNET_RAILS order. The integration guides, the hub and /docs
 * mark these pairs Paused. The {{rail_count}}, {{coin_count}} and
 * {{network_count}} settings tokens count the pairs that are on with the same
 * rule (settingsTextCounts in settings-text-server.ts), so the counts in the
 * text and the pairs marked Paused always agree.
 */
export function pausedRailKeys(config: Pick<ResolvedRuntimeConfig, "chainEnabled" | "disabledRails">): string[] {
  return MAINNET_RAILS.filter((rail) => !isRailEnabledInConfig(config, rail.network, rail.currency)).map(
    (rail) => rail.key
  );
}

/**
 * The paused pairs from the runtime settings (cached for 15 seconds and
 * cleared when the super admin saves). Server only. Never throws: when the
 * settings cannot be read, no pair is shown as paused, the same fallback as
 * getSettingsTextValues(), whose counts then assume every pair is on.
 */
export async function getPausedRailKeys(): Promise<string[]> {
  try {
    return pausedRailKeys(await getRuntimeConfig());
  } catch {
    return [];
  }
}
