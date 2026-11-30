import {
  ALL_SUPPORTED_NETWORKS,
  type NetworkKey,
  type SupportedCurrency,
} from "./chain-constants";
import { CUSTOMER_RAIL_NETWORKS } from "./invoice-rail";

/**
 * Per-coin controls set by the super admin: which network/coin pairs
 * ("rails") are switched off, and per-rail USD limits on top of the global
 * min/max invoice amounts.
 *
 * Stored in system_settings:
 *   disabled_rails_json  JSON array of "network:CURRENCY", e.g. ["dogecoin:DOGE"]
 *   rail_limits_json     JSON object {"bitcoin:BTC": {"minUsd": 10, "maxUsd": 50000}}
 *
 * A rail is offered only when its network is enabled AND the rail is not in
 * the disabled list. Turning a rail off stops new invoices and new customer
 * choices on it; invoices already created keep being verified and settled.
 *
 * Pure: safe to import from client components.
 */

export const DISABLED_RAILS_SETTING_KEY = "disabled_rails_json";
export const RAIL_LIMITS_SETTING_KEY = "rail_limits_json";

export interface RailLimit {
  minUsd?: number;
  maxUsd?: number;
}

export interface MainnetRail {
  network: NetworkKey;
  currency: SupportedCurrency;
  key: string;
}

export function railKey(network: string, currency: string): string {
  return `${network}:${currency}`;
}

/** Every mainnet network/coin pair a customer can pay with (22 today), in display order. */
export const MAINNET_RAILS: readonly MainnetRail[] = CUSTOMER_RAIL_NETWORKS.flatMap((network) =>
  ALL_SUPPORTED_NETWORKS[network].supportedCurrencies.map((currency) => ({
    network,
    currency,
    key: railKey(network, currency),
  }))
);

const KNOWN_RAIL_KEYS = new Set(MAINNET_RAILS.map((r) => r.key));

export function isKnownRailKey(key: unknown): key is string {
  return typeof key === "string" && KNOWN_RAIL_KEYS.has(key);
}

/** Unknown entries and malformed JSON are ignored (nothing is disabled by mistake). */
export function parseDisabledRails(raw: string | null | undefined): Set<string> {
  const out = new Set<string>();
  if (!raw) return out;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      for (const v of parsed) if (isKnownRailKey(v)) out.add(v);
    }
  } catch {
    // keep everything enabled
  }
  return out;
}

export function serializeDisabledRails(keys: Iterable<string>): string {
  return JSON.stringify([...new Set([...keys].filter(isKnownRailKey))].sort());
}

function cleanAmount(value: unknown): number | undefined {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return Math.round(n * 100) / 100;
}

/**
 * Unknown rails, non-positive amounts and a minimum above the maximum are
 * dropped, so a bad value can never block a rail entirely.
 */
export function parseRailLimits(raw: string | null | undefined): Record<string, RailLimit> {
  const out: Record<string, RailLimit> = {};
  if (!raw) return out;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return out;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return out;
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    if (!isKnownRailKey(key) || !value || typeof value !== "object") continue;
    const v = value as Record<string, unknown>;
    const minUsd = cleanAmount(v.minUsd);
    const maxUsd = cleanAmount(v.maxUsd);
    if (minUsd !== undefined && maxUsd !== undefined && minUsd > maxUsd) continue;
    if (minUsd === undefined && maxUsd === undefined) continue;
    out[key] = { ...(minUsd !== undefined ? { minUsd } : {}), ...(maxUsd !== undefined ? { maxUsd } : {}) };
  }
  return out;
}

export function serializeRailLimits(limits: Record<string, RailLimit>): string {
  const sorted: Record<string, RailLimit> = {};
  for (const key of Object.keys(limits).filter(isKnownRailKey).sort()) {
    const minUsd = cleanAmount(limits[key]?.minUsd);
    const maxUsd = cleanAmount(limits[key]?.maxUsd);
    if (minUsd === undefined && maxUsd === undefined) continue;
    if (minUsd !== undefined && maxUsd !== undefined && minUsd > maxUsd) continue;
    sorted[key] = { ...(minUsd !== undefined ? { minUsd } : {}), ...(maxUsd !== undefined ? { maxUsd } : {}) };
  }
  return JSON.stringify(sorted);
}

/** The USD range an invoice on this rail must fall in: the stricter of global and per-rail. */
export function effectiveRailLimits(params: {
  globalMinUsd: number;
  globalMaxUsd: number;
  limit?: RailLimit;
}): { minUsd: number; maxUsd: number } {
  const minUsd = Math.max(params.globalMinUsd, params.limit?.minUsd ?? 0);
  const maxUsd = Math.min(params.globalMaxUsd, params.limit?.maxUsd ?? Number.POSITIVE_INFINITY);
  return { minUsd, maxUsd: Math.max(minUsd, maxUsd) };
}

export function isRailEnabled(
  params: {
    chainEnabled: Partial<Record<NetworkKey, boolean>>;
    disabledRails: ReadonlySet<string> | readonly string[];
  },
  network: string,
  currency: string
): boolean {
  if (!params.chainEnabled[network as NetworkKey]) return false;
  const key = railKey(network, currency);
  const disabled = params.disabledRails;
  return Array.isArray(disabled)
    ? !(disabled as readonly string[]).includes(key)
    : !(disabled as ReadonlySet<string>).has(key);
}
