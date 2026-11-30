import { resolveSettingsTextValues, type SettingsTextValues } from "@/lib/settings-text";

/**
 * The home page's search description. Pure. It names the best-known coins and
 * the networks they run on, so it is built from the pairs switched on in the
 * super admin: a coin or network that is paused is not named.
 */

/** The coins the description names, in its order (not every coin). */
const HEADLINE_COINS = ["USDC", "USDT", "BTC", "SOL", "ETH", "TRX", "LTC", "DOGE"] as const;

function joinWithAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * "Accept USDC, ... and DOGE straight into your own wallet on
 * {{network_count}} networks, from Base and Solana to TRON. ..." with only the
 * coins and networks that are on. The token is replaced by buildPageMetadata.
 */
export function homeMetaDescription(values?: SettingsTextValues | null): string {
  const v = resolveSettingsTextValues(values);
  const coinsOn = new Set(v.enabledRails.map((key) => key.slice(key.indexOf(":") + 1)));
  const networksOn = new Set(v.enabledRails.map((key) => key.slice(0, key.indexOf(":"))));
  const coins = HEADLINE_COINS.filter((coin) => coinsOn.has(coin));
  const what = coins.length ? joinWithAnd(coins) : "crypto payments";
  const range = ["base", "solana", "tron"].every((net) => networksOn.has(net)) ? ", from Base and Solana to TRON" : "";
  return `Accept ${what} straight into your own wallet on {{network_count}} networks${range}. No custody, no chargebacks.`;
}
