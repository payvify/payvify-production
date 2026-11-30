import { MAINNET_RAILS } from "@/lib/rail-controls";
import { tokenStandardFor } from "@/lib/invoice-rail";
import type { NetworkKey, SupportedCurrency } from "@/lib/chain-constants";
import { NETWORKS_COMMERCIAL_LIST } from "@/lib/commercial/networks-data";

/**
 * The coins a customer can pay with, grouped by network, for the coin
 * section of every integration page. Built from MAINNET_RAILS, so a rail
 * added to the platform appears here without editing any page.
 */

export type MainnetNetwork = Exclude<NetworkKey, "base_sepolia">;

/** The names the plugins and the payment page use. */
export const NETWORK_DISPLAY_NAMES: Record<MainnetNetwork, string> = {
  base: "Base",
  polygon: "Polygon",
  arbitrum: "Arbitrum One",
  bsc: "BNB Smart Chain",
  solana: "Solana",
  bitcoin: "Bitcoin",
  litecoin: "Litecoin",
  dogecoin: "Dogecoin",
  tron: "TRON",
};

/**
 * How the platform fee is collected on a coin, in the default setup (the same
 * rule as railFeeCollection in src/lib/commercial/api-reference.ts):
 * - "split": taken inside the payment (the router contract for USDC and USDT
 *   on the EVM networks, a second transfer on Solana).
 * - "split-when-listed": an EVM token other than USDC and USDT (EURC on Base).
 *   The router splits it only once the contract lists the token; until then
 *   the invoice is a direct transfer and the fee goes on the fee balance
 *   (invoices.ts asks the router with isTokenWhitelistedOnRouter).
 * - "balance": the merchant receives the whole payment and the fee is added
 *   to the fee balance (Bitcoin, Litecoin, Dogecoin, TRON and native EVM coins).
 */
export type FeeCollection = "split" | "split-when-listed" | "balance";

export function feeCollectionFor(network: string, currency: string): FeeCollection {
  if (network === "solana") return "split";
  if (network === "bitcoin" || network === "litecoin" || network === "dogecoin" || network === "tron") return "balance";
  if (currency === "ETH" || currency === "POL" || currency === "BNB") return "balance";
  if (currency === "USDC" || currency === "USDT") return "split";
  return "split-when-listed";
}

/** "EURC on Base": the coins whose fee is split only once the router lists them. */
export function splitWhenListedCoins(groups: readonly NetworkCoins[] = coinsByNetwork()): string[] {
  const out: string[] = [];
  for (const group of groups) {
    for (const coin of group.coins) {
      if (coin.fee === "split-when-listed") out.push(`${coin.currency} on ${group.name}`);
    }
  }
  return out;
}

/** The badge shown next to each coin. */
export const FEE_BADGE_LABEL: Record<FeeCollection, string> = {
  split: "Fee in the payment",
  "split-when-listed": "Fee in the payment or on your balance",
  balance: "Fee on your balance",
};

/** The badge on a pair the super admin has switched off (see src/lib/integrations/rail-status.ts). */
export const PAUSED_BADGE_LABEL = "Paused";

/** The sentence the coin grid adds to its legend while at least one pair is paused. */
export const PAUSED_LEGEND = `${PAUSED_BADGE_LABEL}: Payvify has switched this pair off for now, so customers cannot choose it until it is switched back on.`;

function joinInEnglish(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * The note under the coin grid that explains each badge. The fee is written
 * as the {{fee_percent}} and {{net_percent}} settings tokens and the fee
 * balance limit as {{fee_limit}}: CoinNetworkGrid replaces them with the
 * values set in the super admin (settings-text.ts).
 */
export function feeLegend(groups: readonly NetworkCoins[] = coinsByNetwork()): string {
  const parts = [
    `${FEE_BADGE_LABEL.split}: the {{fee_percent}} is split off inside the same transaction, so you receive {{net_percent}}.`,
    `${FEE_BADGE_LABEL.balance}: you receive the full amount and the {{fee_percent}} is added to your fee balance; when it reaches {{fee_limit}}, those coins pause until you pay it in USDC or USDT from the dashboard.`,
  ];
  const conditional = splitWhenListedCoins(groups);
  if (conditional.length === 1) {
    parts.push(
      `${FEE_BADGE_LABEL["split-when-listed"]}: ${conditional[0]} is split inside the payment only when the Payvify router contract lists that token; otherwise you receive the full amount, the fee goes on your fee balance and the coin pauses with the others at {{fee_limit}}.`
    );
  } else if (conditional.length > 1) {
    parts.push(
      `${FEE_BADGE_LABEL["split-when-listed"]}: ${joinInEnglish(conditional)} are split inside the payment only when the Payvify router contract lists those tokens; otherwise you receive the full amount, the fee goes on your fee balance and they pause with the others at {{fee_limit}}.`
    );
  }
  parts.push("A network that runs without the router contract also pays its tokens to you in full, with the fee on the balance.");
  return parts.join(" ");
}

export interface CoinOnNetwork {
  /** "base:USDC", the key the plugins use. */
  key: string;
  currency: SupportedCurrency;
  /** "ERC-20", "SPL token", "Native BTC", ... */
  standard: string;
  fee: FeeCollection;
}

export interface NetworkCoins {
  network: MainnetNetwork;
  name: string;
  /** The network page, when the site has one. */
  href?: string;
  coins: CoinOnNetwork[];
}

const NETWORK_PAGE: Partial<Record<string, string>> = Object.fromEntries(
  NETWORKS_COMMERCIAL_LIST.map((page) => [page.internalChainKey, `/networks/${page.slug}`])
);

export function coinsByNetwork(): NetworkCoins[] {
  const groups: NetworkCoins[] = [];
  for (const rail of MAINNET_RAILS) {
    const network = rail.network as MainnetNetwork;
    let group = groups.find((g) => g.network === network);
    if (!group) {
      group = {
        network,
        name: NETWORK_DISPLAY_NAMES[network] ?? network,
        href: NETWORK_PAGE[network],
        coins: [],
      };
      groups.push(group);
    }
    group.coins.push({
      key: rail.key,
      currency: rail.currency,
      standard: tokenStandardFor(rail.network, rail.currency),
      fee: feeCollectionFor(rail.network, rail.currency),
    });
  }
  return groups;
}

/** 22 today: every network and coin pair a customer can pay with. */
export function mainnetRailCount(): number {
  return MAINNET_RAILS.length;
}
