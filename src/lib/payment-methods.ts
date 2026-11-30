import type { MerchantRow } from "./db";
import {
  ALL_SUPPORTED_NETWORKS,
  getChainFamily,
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
import {
  getRuntimeConfig,
  isRailEnabledInConfig,
  railLimitsInConfig,
  type ResolvedRuntimeConfig,
} from "./runtime-config";
import { getRouterOnChainFeePercent, isTokenWhitelistedOnRouter } from "./router-onchain";
import { isFeeUncollectableRail, isSameWallet } from "./fee-ledger";

/**
 * Every way a store can be paid, and whether it works right now: what the
 * merchant sees as "Payment methods" in the dashboard. It answers the usual
 * question "why can my customer not pay in SOL?" with the reason (no Solana
 * payout address, the network or the coin paused by the platform, or the fee
 * balance at its limit) and says how the platform fee is taken for each coin.
 */

/**
 * active: customers can pay with it.
 * needs_address: the store has no valid payout address on the network.
 * paused: the platform switched the whole network off.
 * coin_paused: the platform switched this coin off on the network.
 * fee_balance_due: the coin cannot take the fee on-chain and the account's fee
 *   balance has reached its limit (the account's own, or the platform-wide
 *   one); it resumes once the balance is paid or the limit is raised.
 */
export type PaymentMethodStatus =
  | "active"
  | "needs_address"
  | "paused"
  | "coin_paused"
  | "fee_balance_due";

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
  /** Smallest invoice on this coin, in USD: the platform minimum or the coin's own. */
  min_usd: number;
  /** Largest invoice on this coin, in USD: the platform maximum or the coin's own. Never Infinity. */
  max_usd: number;
  /** The platform fee on this coin, in percent (the router's own rate on EVM); 0 with no fee. */
  fee_percent: number;
  /** True when this coin's own limits are narrower than the platform-wide ones. */
  custom_limits?: boolean;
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
    // Even in the split-output mode the fee output is not enforced: the
    // checkout's QR code and exchange withdrawals pay the whole amount to the
    // store, and the fee then goes on the balance. Bitcoin is therefore a
    // fee-balance coin, paused at the limit like the others.
    return "fee_balance";
  }

  // Litecoin, Dogecoin and TRON pay the merchant directly: the fee is recorded
  // on the fee balance, except for the platform's own address.
  if (network === "litecoin" || network === "dogecoin" || network === "tron") {
    const treasury = (runtime.treasuries[network] || "").trim();
    return treasury && isSameWallet(network, treasury, address) ? "none" : "fee_balance";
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

/**
 * The router contracts' own fee rates, read once and in parallel (each read is
 * cached for a minute). A network without a readable router is left out.
 */
async function readRouterFeePercents(
  runtime: ResolvedRuntimeConfig
): Promise<Partial<Record<EvmNetworkKey, number>>> {
  if (runtime.effectiveFeePercent <= 0) return {};
  const networks = CUSTOMER_RAIL_NETWORKS.filter(
    (network): network is EvmNetworkKey =>
      getChainFamily(network) === "evm" &&
      isValidEvmAddress((runtime.routers[network as EvmNetworkKey] || "").trim())
  );
  const rates = await Promise.all(
    networks.map((network) =>
      getRouterOnChainFeePercent(network, runtime.routers[network].trim()).catch(() => null)
    )
  );
  const out: Partial<Record<EvmNetworkKey, number>> = {};
  networks.forEach((network, i) => {
    const rate = rates[i];
    if (rate !== null) out[network] = rate;
  });
  return out;
}

/**
 * The fee rate behind a method's fee: the router contract's own rate for a
 * router payment on EVM (when it can be read), otherwise the platform rate.
 */
function feePercentFor(
  network: NetworkKey,
  fee: PaymentMethodFee,
  runtime: ResolvedRuntimeConfig,
  routerFeePercents: Partial<Record<EvmNetworkKey, number>>
): number {
  if (fee === "none") return 0;
  if (fee === "on_chain" && getChainFamily(network) === "evm") {
    const onChain = routerFeePercents[network as EvmNetworkKey];
    if (onChain !== undefined) return onChain;
  }
  return runtime.effectiveFeePercent;
}

/**
 * Whether the fee-balance limit pauses a method: the rule of
 * assertFeeBalanceAllowsRail (fee-ledger-store.ts), told from the method's fee.
 * Pure.
 */
export function isMethodPausedByFeeBalance(network: NetworkKey, fee: PaymentMethodFee): boolean {
  // "none": nothing would be owed (no fee, or the store is the platform).
  if (fee === "none") return false;
  return isFeeUncollectableRail({
    network,
    family: getChainFamily(network),
    resolvedMode: fee === "on_chain" ? "router_split" : "direct_p2p",
  });
}

/** A method's status, from the most to the least fundamental reason. Pure. */
export function resolvePaymentMethodStatus(params: {
  networkEnabled: boolean;
  coinEnabled: boolean;
  hasAddress: boolean;
  feeBalanceBlocked: boolean;
  pausedByFeeBalance: boolean;
}): PaymentMethodStatus {
  if (!params.networkEnabled) return "paused";
  if (!params.coinEnabled) return "coin_paused";
  if (!params.hasAddress) return "needs_address";
  if (params.feeBalanceBlocked && params.pausedByFeeBalance) return "fee_balance_due";
  return "active";
}

export async function describeStorePaymentMethods(
  store: PaymentStore,
  opts?: {
    /**
     * True when the account's fee balance has reached its limit
     * (getFeeBalanceForUser(...).blocked, which compares it with the
     * account's own limit or the platform-wide one): coins that cannot take
     * the fee on-chain are then shown as paused until it is paid.
     */
    feeBalanceBlocked?: boolean;
  }
): Promise<PaymentMethod[]> {
  const runtime = await getRuntimeConfig();
  const routerFeePercents = await readRouterFeePercents(runtime);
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
    const hasAddress = hasValidAddress(address, kind);
    for (const currency of net.supportedCurrencies) {
      const fee = await feeFor({ store, network, currency, address, runtime });
      const limits = railLimitsInConfig(runtime, network, currency);
      methods.push({
        network,
        network_name: net.name,
        currency,
        token_standard: tokenStandardFor(network, currency),
        status: resolvePaymentMethodStatus({
          networkEnabled: Boolean(runtime.chainEnabled[network]),
          coinEnabled: isRailEnabledInConfig(runtime, network, currency),
          hasAddress,
          feeBalanceBlocked: Boolean(opts?.feeBalanceBlocked),
          pausedByFeeBalance: isMethodPausedByFeeBalance(network, fee),
        }),
        fee,
        address_kind: kind,
        min_usd: limits.minUsd,
        max_usd: limits.maxUsd,
        fee_percent: feePercentFor(network, fee, runtime, routerFeePercents),
        custom_limits:
          limits.minUsd > runtime.minInvoiceUsd || limits.maxUsd < runtime.maxInvoiceUsd,
      });
    }
  }
  return methods;
}
