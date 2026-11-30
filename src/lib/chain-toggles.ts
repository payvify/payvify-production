import type { NetworkKey } from "./chain-constants";

/**
 * Which networks are switched on, read from system_settings. One rule set,
 * used by runtime-config.ts (payments) and db.ts (admin lists, RPC health),
 * so the two can never disagree.
 *
 * Two kinds of keys exist:
 *   enabled_chains_json   JSON array of network keys (the saved list)
 *   chain_enabled_<net>   "true" | "false", written by the admin toggles
 *
 * Rules:
 *   - chain_enabled_<net> = "true" turns the network on, also when the saved
 *     list leaves it out;
 *   - chain_enabled_<net> = "false" turns it off;
 *   - any other value, or no key, follows the saved list;
 *   - Litecoin, Dogecoin and TRON were added after lists had been saved, so
 *     they are on while their chain_enabled_<net> key does not exist at all;
 *   - a missing, empty or unreadable list means the default list.
 *
 * Pure: safe to import from client components and from tests.
 */

/** Every network key, in display order. */
export const ALL_CHAIN_KEYS: readonly NetworkKey[] = [
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "solana",
  "bitcoin",
  "litecoin",
  "dogecoin",
  "tron",
  "base_sepolia",
];

/** The saved list used while enabled_chains_json is missing or unreadable. */
export const DEFAULT_ENABLED_CHAINS: readonly NetworkKey[] = [
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "solana",
  "bitcoin",
  "base_sepolia",
];

/** Networks that count as on while their chain_enabled_<net> key is absent. */
export const CHAINS_ON_UNTIL_SET: readonly NetworkKey[] = ["litecoin", "dogecoin", "tron"];

export function chainToggleKey(network: string): string {
  return `chain_enabled_${network}`;
}

/**
 * The saved list of enabled networks. Non-string entries are ignored; a value
 * that is not a JSON array falls back to the default list.
 */
export function parseEnabledChainsList(raw: string | null | undefined): Set<string> {
  if (!raw || !raw.trim()) return new Set(DEFAULT_ENABLED_CHAINS);
  try {
    const parsed: unknown = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return new Set(parsed.filter((v): v is string => typeof v === "string"));
    }
  } catch {
    // fall through to the default list
  }
  return new Set(DEFAULT_ENABLED_CHAINS);
}

export interface ChainToggleState {
  chainEnabled: Record<NetworkKey, boolean>;
  /** The networks that are on, in display order (ALL_CHAIN_KEYS). */
  enabledChainKeys: NetworkKey[];
}

/** Whether one network is on, given the saved list and its explicit toggle (if any). */
export function isChainOn(
  network: NetworkKey,
  savedList: ReadonlySet<string>,
  toggle: string | undefined
): boolean {
  if (toggle === "true") return true;
  if (toggle === "false") return false;
  if (toggle === undefined && CHAINS_ON_UNTIL_SET.includes(network)) return true;
  return savedList.has(network);
}

export function resolveChainToggles(
  settings: Readonly<Record<string, string | undefined>>
): ChainToggleState {
  const savedList = parseEnabledChainsList(settings.enabled_chains_json);
  const chainEnabled = {} as Record<NetworkKey, boolean>;
  const enabledChainKeys: NetworkKey[] = [];
  for (const network of ALL_CHAIN_KEYS) {
    const toggle = Object.prototype.hasOwnProperty.call(settings, chainToggleKey(network))
      ? settings[chainToggleKey(network)]
      : undefined;
    const on = isChainOn(network, savedList, toggle);
    chainEnabled[network] = on;
    if (on) enabledChainKeys.push(network);
  }
  return { chainEnabled, enabledChainKeys };
}
