import type { InvoiceRow } from "./db";
import {
  ALL_SUPPORTED_NETWORKS,
  type NetworkKey,
  type SupportedCurrency,
} from "./chain-constants";

/**
 * Invoices whose customer chooses the network and coin ("universal checkout").
 *
 * Such an invoice is created with `customer_rail = 1` and with `network` and
 * `currency` NULL. The customer's choice fills them in (and may be changed
 * until a payment is seen), after which the invoice is an ordinary one.
 * Every process that looks for payments selects invoices by network, so an
 * invoice without one is never scanned, verified or settled.
 *
 * Pure: safe to import from client components.
 */

/** Networks a customer may choose, in the order they are shown. Never a testnet. */
export const CUSTOMER_RAIL_NETWORKS: readonly NetworkKey[] = [
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "solana",
  "bitcoin",
  "litecoin",
  "dogecoin",
  "tron",
];

const CURRENCIES: readonly SupportedCurrency[] = ["USDC", "USDT", "EURC", "SOL", "BTC", "ETH", "POL", "BNB", "LTC", "DOGE", "TRX"];

export type LockedInvoiceRow = InvoiceRow & {
  network: NetworkKey;
  currency: SupportedCurrency;
};

export function isNetworkKey(value: unknown): value is NetworkKey {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(ALL_SUPPORTED_NETWORKS, value);
}

export function isSupportedCurrency(value: unknown): value is SupportedCurrency {
  return typeof value === "string" && (CURRENCIES as readonly string[]).includes(value);
}

/** True once the invoice has a network and a coin, chosen by the merchant or the customer. */
export function isRailLocked<T extends Pick<InvoiceRow, "network" | "currency">>(
  invoice: T
): invoice is T & { network: NetworkKey; currency: SupportedCurrency } {
  return Boolean(invoice.network) && Boolean(invoice.currency);
}

/** True for an invoice whose customer chooses the network and coin. */
export function isCustomerRailInvoice(invoice: Pick<InvoiceRow, "customer_rail">): boolean {
  return Number(invoice.customer_rail ?? 0) === 1;
}

/**
 * The network and coin pairs a customer may be offered, within the merchant's
 * limits, before any check on the store or the platform.
 */
export function candidateRails(filters: {
  network?: string | null;
  currency?: string | null;
}): Array<{ network: NetworkKey; currency: SupportedCurrency }> {
  const out: Array<{ network: NetworkKey; currency: SupportedCurrency }> = [];
  for (const network of CUSTOMER_RAIL_NETWORKS) {
    if (filters.network && filters.network !== network) continue;
    for (const currency of ALL_SUPPORTED_NETWORKS[network].supportedCurrencies) {
      if (filters.currency && filters.currency !== currency) continue;
      out.push({ network, currency });
    }
  }
  return out;
}

/** How a wallet or an exchange names the asset on its network. */
export function tokenStandardFor(network: string, currency: string): string {
  if (network === "bitcoin") return "Native BTC";
  if (network === "litecoin") return "Native LTC";
  if (network === "dogecoin") return "Native DOGE";
  if (network === "tron") return currency === "TRX" ? "Native TRX" : "TRC-20";
  if (currency === "ETH" || currency === "POL" || currency === "BNB") return `Native ${currency}`;
  if (network === "solana") return currency === "SOL" ? "Native SOL" : "SPL token";
  if (network === "bsc") return "BEP-20";
  return "ERC-20";
}

/** What the merchant left to the customer, for lists and notifications. */
export function describeCustomerChoice(filters: {
  network?: string | null;
  currency?: string | null;
}): string {
  const networkName = filters.network && isNetworkKey(filters.network)
    ? ALL_SUPPORTED_NETWORKS[filters.network].name
    : null;
  if (filters.currency && networkName) return `${filters.currency} on ${networkName}`;
  if (filters.currency) return `${filters.currency}, network chosen by the customer`;
  if (networkName) return `Coin chosen by the customer, on ${networkName}`;
  return "Network and coin chosen by the customer";
}
