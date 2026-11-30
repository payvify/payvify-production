import {
  SETTINGS_TEXT_NETWORKS,
  SETTINGS_TEXT_NETWORK_NAMES,
  SETTINGS_TEXT_RAILS,
  resolveSettingsTextValues,
  type SettingsTextValues,
} from "./settings-text";

/**
 * Text about the network and coin pairs the super admin has switched off.
 * Pure and client-safe. Some text lists every pair Payvify supports (a
 * plugin's FAQ, llms.txt): it keeps the full list, which stays true of what
 * the software supports, and adds this sentence while pairs are paused, so
 * the page never offers a pair customers cannot choose right now.
 */

/** The pairs switched off ("dogecoin:DOGE"), in the order of every pair. */
export function pausedRailKeysFromValues(values: SettingsTextValues | null | undefined): string[] {
  const on = new Set(resolveSettingsTextValues(values).enabledRails);
  return SETTINGS_TEXT_RAILS.filter((key) => !on.has(key));
}

function joinWithAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * "Paused by Payvify right now: USDC and USDT on Polygon; DOGE on Dogecoin."
 * for the paused pairs ("network:COIN" keys; unknown keys are ignored), or ""
 * when none is paused.
 */
export function pausedPairsSentence(pausedKeys: readonly string[]): string {
  const paused = new Set(pausedKeys);
  const groups: string[] = [];
  for (const network of SETTINGS_TEXT_NETWORKS) {
    const coins = SETTINGS_TEXT_RAILS.filter((key) => key.startsWith(`${network}:`) && paused.has(key)).map((key) =>
      key.slice(network.length + 1)
    );
    if (coins.length) groups.push(`${joinWithAnd(coins)} on ${SETTINGS_TEXT_NETWORK_NAMES[network]}`);
  }
  return groups.length ? `Paused by Payvify right now: ${groups.join("; ")}.` : "";
}

/** Text naming every supported pair, as "22 network and coin pairs". */
export const ALL_PAIRS_PHRASE = new RegExp(`\\b${SETTINGS_TEXT_RAILS.length} network and coin pairs\\b`);

/**
 * The text with the paused sentence after it, when the text names every
 * supported pair (ALL_PAIRS_PHRASE) and some pairs are paused; otherwise the
 * text as it is.
 */
export function withPausedPairsNote(text: string, pausedKeys: readonly string[]): string {
  const sentence = pausedPairsSentence(pausedKeys);
  if (!sentence || !ALL_PAIRS_PHRASE.test(text)) return text;
  return `${text.trimEnd()} ${sentence}`;
}
