import {
  ALL_SUPPORTED_NETWORKS,
  isValidBitcoinAddress,
  isValidDogecoinAddress,
  isValidEvmAddress,
  isValidLitecoinAddress,
  isValidSolanaAddress,
  isValidTronAddress,
  type NetworkKey,
  type SupportedCurrency,
} from "@/lib/chain-constants";
import {
  describeStorePaymentMethods,
  resolvePaymentMethodStatus,
  type PaymentMethodStatus,
} from "@/lib/payment-methods";
import { getFeeBalanceForUser } from "@/lib/fee-ledger-store";
import {
  getRuntimeConfig,
  isRailEnabledInConfig,
  railLimitsInConfig,
} from "@/lib/runtime-config";
import { MAINNET_RAILS, railKey } from "@/lib/rail-controls";
import { NETWORK_LABELS, railLabel } from "@/components/dashboard/links/link-format";

/**
 * The coins a store can be paid in right now, one entry per mainnet
 * network/coin pair, with the reason when one is not available. Used by the
 * payment link builder (/dashboard/links), the public payment page
 * (/@username) and POST /api/merchant/payment-links, so all three agree on
 * what "All coins on my store" means.
 *
 * Statuses follow describeStorePaymentMethods (resolvePaymentMethodStatus):
 * network switch, coin switch, payout address, then the fee-balance limit.
 * Which coins the limit pauses depends on how each coin's fee is taken, which
 * can need on-chain reads, so the full description is only asked for while
 * the account's balance is at the limit; otherwise no RPC call is made (the
 * public page stays fast).
 *
 * Server only. A store from getMerchantContext (SafeStore) can be passed as it is.
 */

export interface StoreRail {
  /** "network:CURRENCY". */
  key: string;
  network: NetworkKey;
  currency: SupportedCurrency;
  label: string;
  available: boolean;
  /** Why the coin cannot be used now, written for the merchant; null when available. */
  reason: string | null;
  /** The USD range an invoice on this coin must fall in (global and per-coin limits). */
  minUsd: number;
  maxUsd: number;
}

type StoreForRails = Parameters<typeof describeStorePaymentMethods>[0];

function payoutAddressFor(store: StoreForRails, network: NetworkKey): string {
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

export function hasValidPayoutAddress(store: StoreForRails, network: NetworkKey): boolean {
  const address = payoutAddressFor(store, network).trim();
  if (!address) return false;
  if (network === "solana") return isValidSolanaAddress(address);
  if (network === "bitcoin") return isValidBitcoinAddress(address);
  if (network === "litecoin") return isValidLitecoinAddress(address);
  if (network === "dogecoin") return isValidDogecoinAddress(address);
  if (network === "tron") return isValidTronAddress(address);
  return isValidEvmAddress(address);
}

/**
 * When the payment-method description cannot be read while the balance is
 * at its limit: the coins whose fee almost always goes on the fee balance
 * (UTXO chains, TRON, the native EVM coins) are treated as paused. Invoice
 * creation applies the exact rule in any case.
 */
function likelyFeeBalanceCoin(network: NetworkKey, currency: SupportedCurrency): boolean {
  if (network === "bitcoin" || network === "litecoin" || network === "dogecoin" || network === "tron") {
    return true;
  }
  return currency === "ETH" || currency === "POL" || currency === "BNB";
}

function reasonFor(status: PaymentMethodStatus, label: string, networkName: string): string | null {
  switch (status) {
    case "active":
      return null;
    case "paused":
      return `Payments on ${networkName} are paused by Payvify right now.`;
    case "coin_paused":
      return `${label} is paused by Payvify right now.`;
    case "needs_address":
      return `Add a ${networkName} payout address to this store first.`;
    case "fee_balance_due":
      return "Paused until your fee balance is paid (fee balance card on the dashboard home).";
    default:
      return "Not available right now.";
  }
}

export async function listStoreRails(
  store: StoreForRails,
  userId: string
): Promise<StoreRail[]> {
  const runtime = await getRuntimeConfig();
  let feeBalanceBlocked = false;
  try {
    feeBalanceBlocked = (await getFeeBalanceForUser(userId)).blocked;
  } catch {
    feeBalanceBlocked = false;
  }

  let pausedByFeeBalance: (key: string, network: NetworkKey, currency: SupportedCurrency) => boolean = () =>
    false;
  if (feeBalanceBlocked) {
    try {
      const methods = await describeStorePaymentMethods(store, { feeBalanceBlocked: true });
      const due = new Set(
        methods.filter((m) => m.status === "fee_balance_due").map((m) => railKey(m.network, m.currency))
      );
      pausedByFeeBalance = (key) => due.has(key);
    } catch {
      pausedByFeeBalance = (_key, network, currency) => likelyFeeBalanceCoin(network, currency);
    }
  }

  return MAINNET_RAILS.map((rail) => {
    const { network, currency, key } = rail;
    const status = resolvePaymentMethodStatus({
      networkEnabled: Boolean(runtime.chainEnabled[network]),
      coinEnabled: isRailEnabledInConfig(runtime, network, currency),
      hasAddress: hasValidPayoutAddress(store, network),
      feeBalanceBlocked,
      pausedByFeeBalance: pausedByFeeBalance(key, network, currency),
    });
    const label = railLabel(key);
    const networkName =
      NETWORK_LABELS[network] || ALL_SUPPORTED_NETWORKS[network]?.name || network;
    const reason = reasonFor(status, label, networkName);
    const limits = railLimitsInConfig(runtime, network, currency);
    return {
      key,
      network,
      currency,
      label,
      available: reason === null,
      reason,
      minUsd: limits.minUsd,
      maxUsd: limits.maxUsd,
    };
  });
}
