import { getAffiliateProgramConfig } from "./affiliates";
import { MAINNET_RAILS } from "./rail-controls";
import { getRuntimeConfig, isRailEnabledInConfig, type ResolvedRuntimeConfig } from "./runtime-config";
import {
  SETTINGS_TEXT_NETWORKS,
  WRITTEN_SETTINGS_TEXT_VALUES,
  type ResolvedSettingsTextValues,
  type SettingsTextNetwork,
} from "./settings-text";

/**
 * The current values behind the settings tokens (see settings-text.ts): the
 * runtime configuration (fee, fee-balance limit, white-label, invoice window
 * and amounts, networks and coins switched on, confirmations) and the
 * affiliate programme. Read once and kept for 15 seconds; the cache follows
 * the runtime configuration's, so saving any setting in the super admin
 * (which clears that cache) shows on the next request on this server, and
 * within 15 seconds on the others. Never throws: when the settings cannot be
 * read the WRITTEN values are used.
 */

const SETTINGS_TEXT_TTL_MS = 15_000;

interface SettingsTextCacheEntry {
  expiresAt: number;
  /** The runtime configuration object the values were built from. */
  source: ResolvedRuntimeConfig;
  values: Promise<ResolvedSettingsTextValues>;
}

declare global {
  // eslint-disable-next-line no-var
  var __payvifySettingsTextCache: SettingsTextCacheEntry | undefined;
}

/** The parts of the runtime configuration the values come from. */
export type SettingsTextRuntimeInput = Pick<
  ResolvedRuntimeConfig,
  | "baseFeeBps"
  | "feeBalanceLimitUsd"
  | "whitelabelSurchargeBps"
  | "whitelabelFreeThresholdUsd"
  | "invoiceExpiryMinutes"
  | "minInvoiceUsd"
  | "maxInvoiceUsd"
  | "confirmationsRequired"
  | "chainEnabled"
  | "disabledRails"
>;

/** Mainnet networks with a pair on, distinct coins on, and pairs on. */
export function settingsTextCounts(
  runtime: Pick<ResolvedRuntimeConfig, "chainEnabled" | "disabledRails">
): { networkCount: number; coinCount: number; railCount: number } {
  const on = MAINNET_RAILS.filter((rail) => isRailEnabledInConfig(runtime, rail.network, rail.currency));
  return {
    networkCount: new Set(on.map((rail) => rail.network)).size,
    coinCount: new Set(on.map((rail) => rail.currency)).size,
    railCount: on.length,
  };
}

/** The pairs switched on ("base:USDC"), with the same rule as the counts. */
export function settingsTextEnabledRails(runtime: Pick<ResolvedRuntimeConfig, "chainEnabled" | "disabledRails">): string[] {
  return MAINNET_RAILS.filter((rail) => isRailEnabledInConfig(runtime, rail.network, rail.currency)).map(
    (rail) => rail.key
  );
}

/**
 * The values from a runtime configuration and the affiliate programme
 * settings (null: the WRITTEN affiliate values). Pure; used by
 * getSettingsTextValues and by tests.
 */
export function buildSettingsTextValues(
  runtime: SettingsTextRuntimeInput,
  affiliate: { defaultSharePct: number; minPayoutUsd: number } | null
): ResolvedSettingsTextValues {
  const w = WRITTEN_SETTINGS_TEXT_VALUES;
  const confirmations = {} as Record<SettingsTextNetwork, number>;
  for (const net of SETTINGS_TEXT_NETWORKS) {
    const n = runtime.confirmationsRequired?.[net];
    confirmations[net] = Number.isFinite(n) ? n : w.confirmations[net];
  }
  return {
    feeLimitUsd: runtime.feeBalanceLimitUsd,
    // The configured rate, also while a zero-fee promotion is on: the text
    // describes the standard fee ("0.5% is added to your fee balance") and
    // the sales it takes to reach the limit at that rate. A configured fee of
    // 0 still gives a figure (settings-text.ts), never a broken sentence.
    feePercent: runtime.baseFeeBps / 100,
    whitelabelSurchargePercent: runtime.whitelabelSurchargeBps / 100,
    whitelabelFreeThresholdUsd: runtime.whitelabelFreeThresholdUsd,
    invoiceExpiryMinutes: runtime.invoiceExpiryMinutes,
    minInvoiceUsd: runtime.minInvoiceUsd,
    maxInvoiceUsd: runtime.maxInvoiceUsd,
    affiliateSharePercent: affiliate ? affiliate.defaultSharePct : w.affiliateSharePercent,
    affiliateMinPayoutUsd: affiliate ? affiliate.minPayoutUsd : w.affiliateMinPayoutUsd,
    ...settingsTextCounts(runtime),
    confirmations,
    enabledRails: settingsTextEnabledRails(runtime),
  };
}

async function loadValues(runtime: ResolvedRuntimeConfig): Promise<ResolvedSettingsTextValues> {
  try {
    const affiliate = await getAffiliateProgramConfig().catch(() => null);
    return buildSettingsTextValues(runtime, affiliate);
  } catch {
    return WRITTEN_SETTINGS_TEXT_VALUES;
  }
}

/** Forgets the cached values; the next read loads them again. */
export function invalidateSettingsTextCache(): void {
  globalThis.__payvifySettingsTextCache = undefined;
}

async function readSettingsTextValues(): Promise<ResolvedSettingsTextValues> {
  let runtime: ResolvedRuntimeConfig;
  try {
    runtime = await getRuntimeConfig();
  } catch {
    return WRITTEN_SETTINGS_TEXT_VALUES;
  }
  const now = Date.now();
  const cached = globalThis.__payvifySettingsTextCache;
  if (cached && cached.source === runtime && cached.expiresAt > now) return cached.values;
  const values = loadValues(runtime);
  globalThis.__payvifySettingsTextCache = { expiresAt: now + SETTINGS_TEXT_TTL_MS, source: runtime, values };
  return values;
}

/** The read in progress, shared by the callers that arrive while it runs. */
let inflight: Promise<ResolvedSettingsTextValues> | null = null;

/**
 * The current values, read once per 15 seconds. Callers that arrive while a
 * read is in progress (the root layout, the page and their metadata in one
 * request) share it, so a cold cache costs one runtime-configuration read and
 * one affiliate read, not one of each per caller. Never throws: the WRITTEN
 * values when the settings cannot be read.
 */
export function getSettingsTextValues(): Promise<ResolvedSettingsTextValues> {
  if (!inflight) {
    inflight = readSettingsTextValues().finally(() => {
      inflight = null;
    });
  }
  return inflight;
}
