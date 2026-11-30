import { ACCEPT_TOKEN_LIST, type AcceptTokenEntry } from "@/lib/commercial/accept-data";
import { ALL_SUPPORTED_NETWORKS, type NetworkKey } from "@/lib/chain-constants";
import { MAINNET_RAILS } from "@/lib/rail-controls";
import { settingsNumberWord } from "@/lib/settings-text";

/**
 * Text for llms.txt and llms-full.txt that is built from the site's own data,
 * so the two files list every coin page and every coin a network carries
 * without anyone editing them, and never claim more than the code does.
 * Some of it quotes super admin settings as tokens ({{rail_count}},
 * {{blocks:litecoin,word}}, ...; see src/lib/settings-text.ts): both routes
 * pass their whole text through applySettingsText with the current values.
 * Pure: no database access, safe to unit test.
 */

/** "0.50%": the platform fee as both files print it. */
export function formatFeePercent(feePercent: number): string {
  return `${(Number.isFinite(feePercent) ? feePercent : 0).toFixed(2)}%`;
}

/** "USDC, USDT, EURC and ETH". */
export function joinWithAnd(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The coins a customer can pay with on a network, from chain-constants. */
export function networkCoinList(network: NetworkKey): string {
  return joinWithAnd(ALL_SUPPORTED_NETWORKS[network]?.supportedCurrencies ?? []);
}

/**
 * 22: every network and coin pair the code supports. The text quotes the
 * pairs switched on in the super admin instead, as {{rail_count}}.
 */
export function mainnetPairCount(): number {
  return MAINNET_RAILS.length;
}

/**
 * How long Litecoin's confirmations take, at about 2.5 minutes a block:
 * "about five minutes" for 2 blocks, "about 15 minutes" for 6.
 */
export function litecoinWaitPhrase(confirmations: number): string {
  const blocks = Number.isFinite(confirmations) && confirmations > 0 ? confirmations : 1;
  const minutes = Math.max(1, Math.round(blocks * 2.5));
  const count = (minutes <= 10 && settingsNumberWord(minutes)) || String(minutes);
  return `about ${count} ${minutes === 1 ? "minute" : "minutes"}`;
}

interface AcceptPageText {
  /** The link text. */
  label: string;
  /** One line for AI readers. `{fee}` becomes the live platform fee. */
  summary: string;
}

/**
 * One line per /accept page. Keyed by the page slugs, so a coin page added to
 * accept-data.ts does not compile until it has its line here. Where the fee is
 * taken follows the code: split off inside the payment by PayvifyRouter (USDC
 * and USDT on EVM networks with a router, EURC when the router lists it) and on
 * Solana; added to the merchant's fee balance on Bitcoin, Litecoin, Dogecoin,
 * TRON and the native EVM coins, which the router does not handle.
 */
export const ACCEPT_PAGE_LLMS_TEXT: Record<AcceptTokenEntry["slug"], AcceptPageText> = {
  usdc: {
    label: "Accept USDC Payments",
    summary:
      "USDC on Base, Polygon, Arbitrum One, BNB Smart Chain and Solana, paid into the merchant's own wallet; the {fee} platform fee is split off in the same transaction by PayvifyRouter on EVM networks that have one, and by a second transfer on Solana.",
  },
  usdt: {
    label: "Accept USDT Payments",
    summary:
      "USDT on Base, Polygon, Arbitrum One, BNB Smart Chain, Solana and TRON (TRC-20), paid into the merchant's own wallet. The {fee} platform fee is split off in the same transaction on EVM networks with a PayvifyRouter and on Solana; on TRON the merchant receives the full payment and the fee goes on the fee balance.",
  },
  eurc: {
    label: "Accept EURC Payments",
    summary:
      "Circle's euro stablecoin on Base and Solana: an invoice stated in euros is paid in exactly that many EURC, straight to the merchant's wallet. The {fee} platform fee is split off on Solana, and on Base when the router lists EURC; otherwise it goes on the fee balance.",
  },
  sol: {
    label: "Accept Solana (SOL) Payments",
    summary:
      "Native SOL on Solana, priced at the live rate and paid into the merchant's own wallet, with the {fee} platform fee sent to the treasury in the same transaction.",
  },
  btc: {
    label: "Accept Bitcoin (BTC) Payments",
    summary:
      "Native Bitcoin to the merchant's own address with a BIP-21 QR code, priced at the live rate; the merchant receives the full payment and the {fee} platform fee goes on the fee balance.",
  },
  eth: {
    label: "Accept ETH Payments",
    summary:
      "Native ETH on Base and Arbitrum One, priced at the live rate and paid straight to the merchant's wallet; the {fee} platform fee goes on the fee balance.",
  },
  pol: {
    label: "Accept POL Payments",
    summary:
      "Native POL on Polygon, priced at the live rate and paid straight to the merchant's wallet; the {fee} platform fee goes on the fee balance.",
  },
  bnb: {
    label: "Accept BNB Payments",
    summary:
      "Native BNB on BNB Smart Chain, priced at the live rate and paid straight to the merchant's wallet; the {fee} platform fee goes on the fee balance.",
  },
  trx: {
    label: "Accept TRX Payments",
    summary:
      "Native TRX on TRON, priced at the live rate and credited once the block is solidified (about a minute); the {fee} platform fee goes on the fee balance.",
  },
  ltc: {
    label: "Accept Litecoin (LTC) Payments",
    summary:
      "Native Litecoin to the merchant's own address, priced at the live rate and counted after {{blocks:litecoin,word}}; the {fee} platform fee goes on the fee balance.",
  },
  doge: {
    label: "Accept Dogecoin (DOGE) Payments",
    summary:
      "Native Dogecoin to the merchant's own address, priced at the live rate and counted after {{confirmations:dogecoin,word}} one-minute {{blocks:dogecoin,unit}}; the {fee} platform fee goes on the fee balance.",
  },
};

type AcceptPage = Pick<AcceptTokenEntry, "slug" | "symbol" | "metaDescription">;

/**
 * One markdown line per /accept page, in the order of accept-data.ts. The
 * lines may hold settings tokens: the caller applies the current values.
 */
export function buildAcceptLlmsLines(
  baseUrl: string,
  feePercent: number,
  pages: readonly AcceptPage[] = ACCEPT_TOKEN_LIST
): string {
  const base = baseUrl.replace(/\/$/, "");
  const fee = formatFeePercent(feePercent);
  return pages
    .map((page) => {
      const text: AcceptPageText | undefined = ACCEPT_PAGE_LLMS_TEXT[page.slug];
      // A page without its own line still gets listed, with its meta description.
      const label = text?.label ?? `Accept ${page.symbol} Payments`;
      const summary = (text?.summary ?? page.metaDescription).replace(/\{fee\}/g, fee);
      return `- [${label}](${base}/accept/${page.slug}): ${summary}`;
    })
    .join("\n");
}

/** Every /accept page address, for the route index of llms-full.txt. */
export function acceptPageUrls(
  baseUrl: string,
  pages: readonly Pick<AcceptTokenEntry, "slug">[] = ACCEPT_TOKEN_LIST
): string[] {
  const base = baseUrl.replace(/\/$/, "");
  return pages.map((page) => `${base}/accept/${page.slug}`);
}

/**
 * The /solutions/woocommerce line: what the plugin accepts, in which stores.
 * {{rail_count}} is the number of pairs switched on in the super admin.
 */
export function wooCommerceSolutionSummary(): string {
  return "Free WooCommerce plugin for stores priced in USD or EUR: customers pay with any of the {{rail_count}} network and coin pairs the store has a payout address for, from USDC and USDT to Bitcoin, straight to the merchant's wallet, and orders are marked paid automatically.";
}
