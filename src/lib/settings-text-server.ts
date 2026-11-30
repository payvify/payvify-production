import { getRuntimeConfig } from "./runtime-config";
import { DEFAULT_SETTINGS_TEXT_VALUES, type SettingsTextValues } from "./settings-text";

/**
 * The current values behind the settings tokens (see settings-text.ts), read
 * from the runtime configuration (cached for 15 seconds), so public text
 * follows a change in the super admin within seconds. Never throws: when the
 * settings cannot be read the built-in defaults are used.
 */
export async function getSettingsTextValues(): Promise<SettingsTextValues> {
  try {
    const runtime = await getRuntimeConfig();
    return {
      feeLimitUsd: runtime.feeBalanceLimitUsd,
      // The configured rate, also while a zero-fee promotion is on: the text
      // describes the standard fee ("0.5% is added to your fee balance") and
      // the sales it takes to reach the limit at that rate. A configured fee of
      // 0 still gives a figure (settings-text.ts), never a broken sentence.
      feePercent: runtime.baseFeeBps / 100,
    };
  } catch {
    return DEFAULT_SETTINGS_TEXT_VALUES;
  }
}
