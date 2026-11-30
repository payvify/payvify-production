import type { MerchantRow } from "./db";
import {
  ALL_SUPPORTED_NETWORKS,
  isNativeEvmAsset,
  isValidBitcoinAddress,
  isValidLitecoinAddress,
  isValidDogecoinAddress,
  isValidTronAddress,
  isValidEvmAddress,
  isValidSolanaAddress,
  normalizeAddressForAml,
  type EvmNetworkKey,
  type NetworkKey,
  type SupportedCurrency,
} from "./chains";
import { CUSTOMER_RAIL_NETWORKS, tokenStandardFor } from "./invoice-rail";
import { isConfiguredNonPlaceholderEvmTreasury } from "./invoices";
import { getRuntimeConfig, type ResolvedRuntimeConfig } from "./runtime-config";
import { isTokenWhitelistedOnRouter } from "./router-onchain";

/**
 * Every way a store can be paid, and whether it works right now: what the
 * merchant sees as "Payment methods" in the dashboard. It answers the usual
 * question "why can my customer not pay in SOL?" with the reason (no Solana
 * payout address, or the network paused by the platform) and says how the
 * platform fee is taken for each coin.
 */

export type PaymentMethodStatus = "active" | "needs_address" | "paused";

/**
 * on_chain: split off inside the payment (router contract, Solana split).
 * fee_balance: the store receives everything; the fee is added to its balance.
 * none: no fee (the platform charges none, or the store is the treasury).
 */
export type PaymentMethodFee = "on_chain" | "fee_balance" | "none";

export interface PaymentMethod {
  network: NetworkKey;
  network_name: string;
  currency: SupportedCurrency;
  token_standard: string;
  status: PaymentMethodStatus;
  fee: PaymentMethodFee;
  /** The kind of payout address this network pays to. */
  address_kind: "evm" | "solana" | "bitcoin" | "litecoin" | "dogecoin" | "tron";
}

type PaymentStore = Pick<
  MerchantRow,
  | "wallet_base"
  | "wallet_polygon"
  | "wallet_arbitrum"
  | "wallet_bsc"
  | "solana_payout_address"
  | "bitcoin_payout_address"
  | "litecoin_payout_address"
  | "dogecoin_payout_address"
  | "tron_payout_address"
  | "default_settlement_mode"
  | "allow_direct_settlement"
>;

function payoutAddress(store: PaymentStore, network: NetworkKey): string {
  switch (network) {
    case "base":
      return store.wallet_base || "";
    case "polygon":
      return store.wallet_polygon || "";
    case "arbitrum":
      return store.wallet_arbitrum || "";
    case "bsc":
      return store.wallet_bsc || "";
    case "solana":
      return store.solana_payout_address || "";
    case "bitcoin":
      return store.bitcoin_payout_address || "";
    case "litecoin":
      return store.litecoin_payout_address || "";
    case "dogecoin":
      return store.dogecoin_payout_address || "";
    case "tron":
      return store.tron_payout_address || "";
    default:
      return "";
  }
}

function hasValidAddress(address: string, kind: PaymentMethod["address_kind"]): boolean {
  const clean = address.trim();
  if (kind === "solana") return isValidSolanaAddress(clean);
  if (kind === "bitcoin") return isValidBitcoinAddress(clean);
  if (kind === "litecoin") return isValidLitecoinAddress(clean);
  if (kind === "dogecoin") return isValidDogecoinAddress(clean);
  if (kind === "tron") return isValidTronAddress(clean);
  return isValidEvmAddress(clean);
}

async function feeFor(params: {
  store: PaymentStore;
  network: NetworkKey;
  currency: SupportedCurrency;
  address: string;
  runtime: ResolvedRuntimeConfig;
}): Promise<PaymentMethodFee> {
  const { store, network, currency, address, runtime } = params;
  if (runtime.effectiveFeePercent <= 0) return "none";

  const assetAddress = ALL_SUPPORTED_NETWORKS[network].assets[currency]?.address || "";
  if (network === "solana") {
    const treasury = (runtime.treasuries.solana || "").trim();
    if (!isValidSolanaAddress(treasury)) return "fee_balance";
    return treasury === address.trim() ? "none" : "on_chain";
  }
  if (network === "bitcoin") {
    const treasury = (runtime.treasuries.bitcoin || "").trim();
    if (
      isValidBitcoinAddress(treasury) &&
      normalizeAddressForAml(treasury, "bitcoin") === normalizeAddressForAml(address, "bitcoin")
    ) {
      return "none";
    }
    return runtime.btcFeeMode === "atomic_multi_output" && isValidBitcoinAddress(treasury)
      ? "on_chain"
      : "fee_balance";
  }

  // Litecoin, Dogecoin and TRON pay the merchant directly: the fee is always
  // recorded on the fee balance.
  if (network === "litecoin" || network === "dogecoin" || network === "tron") {
    return "fee_balance";
  }

  const evm = network as EvmNetworkKey;
  const treasury = runtime.treasuries[evm];
  if (isConfiguredNonPlaceholderEvmTreasury(treasury) && treasury.toLowerCase() === address.trim().toLowerCase()) {
    return "none";
  }
  if (isNativeEvmAsset(assetAddress)) return "fee_balance";
  const router = (runtime.routers[evm] || "").trim();
  if (!isValidEvmAddress(router) || !isConfiguredNonPlaceholderEvmTreasury(treasury)) {
    return "fee_balance";
  }
  // A store the operator lets pay without the router, and that chose to.
  if (Number(store.allow_direct_settlement ?? 0) === 1 && store.default_settlement_mode === "direct_p2p") {
    return "fee_balance";
  }
  if (currency === "USDC" || currency === "USDT") return "on_chain";
  return (await isTokenWhitelistedOnRouter(evm, router, assetAddress)) === true
    ? "on_chain"
    : "fee_balance";
}

export async function describeStorePaymentMethods(store: PaymentStore): Promise<PaymentMethod[]> {
  const runtime = await getRuntimeConfig();
  const methods: PaymentMethod[] = [];
  for (const network of CUSTOMER_RAIL_NETWORKS) {
    const net = ALL_SUPPORTED_NETWORKS[network];
    const kind: PaymentMethod["address_kind"] =
      network === "solana" ||
      network === "bitcoin" ||
      network === "litecoin" ||
      network === "dogecoin" ||
      network === "tron"
        ? network
        : "evm";
    const address = payoutAddress(store, network);
    const status: PaymentMethodStatus = !runtime.chainEnabled[network]
      ? "paused"
      : hasValidAddress(address, kind)
        ? "active"
        : "needs_address";
    for (const currency of net.supportedCurrencies) {
      methods.push({
        network,
        network_name: net.name,
        currency,
        token_standard: tokenStandardFor(network, currency),
        status,
        fee: await feeFor({ store, network, currency, address, runtime }),
        address_kind: kind,
      });
    }
  }
  return methods;
}
