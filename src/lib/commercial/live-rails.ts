import { MAINNET_RAILS, railKey } from "@/lib/rail-controls";
import { getRuntimeConfig, isRailEnabledInConfig, type ResolvedRuntimeConfig } from "@/lib/runtime-config";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  renderSettingsToken,
  type ResolvedSettingsTextValues,
  type SettingsTextNetwork,
} from "@/lib/settings-text";

/**
 * What the commercial pages (/networks, /accept and the coverage table on the
 * home page) need from the super admin's network and coin switches: which
 * network and coin pairs customers can pay with right now. A pair or a whole
 * network the admin switched off shows as paused on those pages, never as
 * accepted.
 */

/** The parts of the runtime configuration that switch pairs on and off. */
export type LiveRailsInput = Pick<ResolvedRuntimeConfig, "chainEnabled"> &
  Partial<Pick<ResolvedRuntimeConfig, "disabledRails">>;

export interface LiveRails {
  /** True when customers can pay with this coin on this network now. */
  pairOn(network: string, currency: string): boolean;
  /** True when at least one coin on this network is on. */
  networkOn(network: string): boolean;
  /** True when this coin is on on at least one network. */
  coinOn(currency: string): boolean;
  /** The mainnet pairs switched off ("network:CURRENCY"), in display order. */
  pausedKeys: readonly string[];
}

/**
 * The pairs on in a runtime configuration; with null, every mainnet pair (the
 * state the text was written for). Pure.
 */
export function liveRailsFrom(cfg: LiveRailsInput | null): LiveRails {
  const on = new Set(
    MAINNET_RAILS.filter((rail) => cfg === null || isRailEnabledInConfig(cfg, rail.network, rail.currency)).map(
      (rail) => rail.key
    )
  );
  const live = MAINNET_RAILS.filter((rail) => on.has(rail.key));
  const networks = new Set<string>(live.map((rail) => rail.network));
  const coins = new Set<string>(live.map((rail) => rail.currency));
  return {
    pairOn: (network, currency) => on.has(railKey(network, currency)),
    networkOn: (network) => networks.has(network),
    coinOn: (currency) => coins.has(currency),
    pausedKeys: MAINNET_RAILS.filter((rail) => !on.has(rail.key)).map((rail) => rail.key),
  };
}

/** Every mainnet pair on. */
export const ALL_RAILS_ON: LiveRails = liveRailsFrom(null);

/** The coins customers can pay with on a network, in display order. */
export function networkCoins(network: string): string[] {
  return MAINNET_RAILS.filter((rail) => rail.network === network).map((rail) => rail.currency);
}

/** "USDC", "USDC and USDT", "USDC, USDT and ETH". */
export function listWithAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * What a /networks page says when the super admin switched off the network or
 * some of its coins; null while every coin on it is on.
 */
export function networkPausedText(networkName: string, network: string, rails: LiveRails): string | null {
  const coins = networkCoins(network);
  const paused = coins.filter((coin) => !rails.pairOn(network, coin));
  if (paused.length === 0) return null;
  const live = coins.filter((coin) => rails.pairOn(network, coin));
  if (live.length === 0) {
    return `Payments on ${networkName} are paused by the platform right now: customers cannot choose this network for new payments until it is switched back on. Invoices already created are still verified.`;
  }
  return `${listWithAnd(paused)} on ${networkName} ${paused.length === 1 ? "is" : "are"} paused by the platform right now; customers can still pay with ${listWithAnd(live)} on this network.`;
}

/**
 * What an /accept page says when the super admin switched off the coin on
 * some or all of the networks it is accepted on (`networks`: each one's name
 * as the page shows it and its network key; a null key counts as on); null
 * while the coin is on everywhere.
 */
export function coinPausedText(
  symbol: string,
  networks: ReadonlyArray<{ name: string; key: string | null }>,
  rails: LiveRails
): string | null {
  const on = (n: { key: string | null }) => n.key === null || rails.pairOn(n.key, symbol);
  const paused = networks.filter((n) => !on(n)).map((n) => n.name);
  if (paused.length === 0) return null;
  const live = networks.filter(on).map((n) => n.name);
  if (live.length === 0) {
    return `${symbol} payments are paused by the platform right now: customers cannot choose ${symbol} for new payments until it is switched back on. Invoices already created are still verified.`;
  }
  return `${symbol} is paused by the platform on ${listWithAnd(paused)} right now; customers can still pay in ${symbol} on ${listWithAnd(live)}.`;
}

/**
 * The coin a token label on a network page names, among that network's coins
 * ("Native Circle USDC" is USDC, "Polygon USDT0" is USDT). On a network with
 * one coin, a label that names none ("Taproot (bc1p)", an address format) is
 * that coin. Null otherwise.
 */
export function coinOfLabel(label: string, coins: readonly string[]): string | null {
  for (const coin of coins) {
    if (new RegExp(`(?<![A-Za-z])${coin}(?![A-Za-z])`).test(label)) return coin;
  }
  return coins.length === 1 ? coins[0] : null;
}

/**
 * The pairs on right now, from the runtime configuration (cached 15 s and
 * cleared when the admin saves, like the settings text values). Never throws:
 * when the settings cannot be read, every pair counts as on, the same state
 * getSettingsTextValues() then reports.
 */
export async function getLiveRails(): Promise<LiveRails> {
  try {
    return liveRailsFrom(await getRuntimeConfig());
  } catch {
    return ALL_RAILS_ON;
  }
}

/**
 * A finality text that starts with a network's built-in confirmation count
 * and adds the time those blocks take ("2 blocks (~5 minutes)", "6 blocks,
 * about 6 minutes") is true while the platform requires that count. When the
 * super admin sets another count the time no longer applies, so the text is
 * the count alone ("4 blocks"). Any other text comes back as it is. Pure.
 */
export function finalityForLiveCount(
  text: string,
  network: SettingsTextNetwork,
  values: ResolvedSettingsTextValues
): string {
  const m = /^(\d+) blocks?\b/.exec(text);
  if (!m) return text;
  const written = WRITTEN_SETTINGS_TEXT_VALUES.confirmations[network];
  if (Number(m[1]) !== written || values.confirmations[network] === written) return text;
  return renderSettingsToken(`{{blocks:${network}}}`, values) ?? text;
}
