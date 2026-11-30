import {
  getPlatformSettings,
  getSystemSettingsMap,
  maskRpcUrl,
  type PlatformSettingsRow,
} from "@/lib/db";
import { decryptAesGcm } from "@/lib/security";
import {
  BASE_EURC_ADDRESS,
  isValidEvmAddress,
  type EvmNetworkKey,
  type NetworkKey,
  type SupportedCurrency,
} from "@/lib/chain-constants";
import {
  getRuntimeConfig,
  type ResolvedRuntimeConfig,
} from "@/lib/runtime-config";
import { listSafeAdminRpcEndpoints, type SafeAdminRpcEndpointView } from "@/lib/rpc-manager";
import { isTokenWhitelistedOnRouter, readRouterOnChainConfig } from "@/lib/router-onchain";
import { getAssetUsdSpotPrice } from "@/lib/price-feed";
import {
  ROUTER_ENV_KEYS,
  TREASURY_ENV_KEYS,
  buildAdminNetworksView,
  describeAddressSource,
  describeFeeWalletPurpose,
  isSameAddress,
  isUsableFeeWallet,
  savedRouterFor,
  savedTreasuryFor,
  type AddressSource,
  type AdminNetworksView,
  type NetworksLiveInput,
  type RouterOnChainInput,
} from "@/lib/admin-networks-view";

/** The fee wallets that can be set in Wallets & Contracts, in display order. */
export const FEE_WALLET_NETWORKS = [
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "base_sepolia",
  "solana",
  "bitcoin",
  "litecoin",
  "dogecoin",
  "tron",
] as const satisfies readonly NetworkKey[];

export type FeeWalletNetwork = (typeof FEE_WALLET_NETWORKS)[number];

const ROUTER_NETWORKS = ["base", "polygon", "arbitrum", "bsc", "base_sepolia"] as const satisfies readonly EvmNetworkKey[];

/** A saved address next to the one the platform actually uses. */
export interface EffectiveAddressView {
  saved: string;
  /** What payments use: the runtime config, with its environment fallbacks. */
  effective: string;
  source: AddressSource;
  /** The environment variable the runtime config falls back to. */
  env_key: string;
  /** Saved and used values differ, so both are shown. */
  differs: boolean;
  /** The used address can serve as the fee wallet (valid, not the seed placeholder). */
  usable: boolean;
  /** What this address does on its network, in plain words (fee wallets only). */
  purpose?: string;
}

export interface MultiChainAdminSettingsView {
  deployer_wallet_address: string;
  solana_gas_wallet_address: string;
  treasury_solana_address: string;
  treasury_bitcoin_address: string;
  treasury_litecoin_address: string;
  treasury_dogecoin_address: string;
  treasury_tron_address: string;
  btc_fee_mode: "direct_merchant_verified" | "atomic_multi_output";
  btc_min_confirmations: number;
  solana_rpc_primary_masked: string;
  solana_rpc_secondary_masked: string;
  solana_rpc_tertiary_masked: string;
  bitcoin_api_primary: string;
  bitcoin_api_secondary: string;
  /** Saved and used fee wallets per network (the inputs edit the saved values). */
  effective_treasuries: Record<FeeWalletNetwork, EffectiveAddressView>;
  /** Saved and used router contracts per EVM network. */
  effective_routers: Record<(typeof ROUTER_NETWORKS)[number], EffectiveAddressView>;
}

export async function getMultiChainAdminSettingsView(prefetched?: {
  sysMap?: Record<string, string>;
  platform?: PlatformSettingsRow;
  runtime?: ResolvedRuntimeConfig;
}): Promise<MultiChainAdminSettingsView> {
  const [sys, platform, runtime] = await Promise.all([
    prefetched?.sysMap ? Promise.resolve(prefetched.sysMap) : getSystemSettingsMap(),
    prefetched?.platform ? Promise.resolve(prefetched.platform) : getPlatformSettings(),
    prefetched?.runtime ? Promise.resolve(prefetched.runtime) : getRuntimeConfig({ bypassCache: true }),
  ]);
  const maskOptional = (raw?: string) => {
    const v = (raw || "").trim();
    if (!v) return "";
    if (v.startsWith("http")) return maskRpcUrl(v);
    try {
      return maskRpcUrl(decryptAesGcm(v));
    } catch {
      return "https://****";
    }
  };

  const platformRecord = platform as unknown as Record<string, unknown>;
  const effective_treasuries = {} as Record<FeeWalletNetwork, EffectiveAddressView>;
  for (const network of FEE_WALLET_NETWORKS) {
    const saved = savedTreasuryFor(network, sys, platformRecord);
    const used = String(runtime.treasuries[network] ?? "").trim();
    effective_treasuries[network] = {
      saved,
      effective: used,
      source: describeAddressSource(network, saved, used),
      env_key: TREASURY_ENV_KEYS[network],
      differs: !isSameAddress(network, saved, used),
      usable: isUsableFeeWallet(network, used),
      purpose: describeFeeWalletPurpose(network),
    };
  }
  const effective_routers = {} as Record<(typeof ROUTER_NETWORKS)[number], EffectiveAddressView>;
  for (const network of ROUTER_NETWORKS) {
    const saved = savedRouterFor(network, platformRecord);
    const used = String(runtime.routers[network] ?? "").trim();
    effective_routers[network] = {
      saved,
      effective: used,
      source: !used ? "none" : isSameAddress(network, saved, used) ? "saved" : "env",
      env_key: ROUTER_ENV_KEYS[network],
      differs: !isSameAddress(network, saved, used),
      usable: isValidEvmAddress(used),
    };
  }

  return {
    deployer_wallet_address: sys.deployer_wallet_address || "",
    solana_gas_wallet_address: sys.solana_gas_wallet_address || "",
    treasury_solana_address: sys.treasury_solana_address || "",
    treasury_bitcoin_address: sys.treasury_bitcoin_address || "",
    treasury_litecoin_address: sys.treasury_litecoin_address || "",
    treasury_dogecoin_address: sys.treasury_dogecoin_address || "",
    treasury_tron_address: sys.treasury_tron_address || "",
    btc_fee_mode:
      sys.btc_fee_mode === "atomic_multi_output"
        ? "atomic_multi_output"
        : "direct_merchant_verified",
    btc_min_confirmations: Math.max(
      1,
      Math.min(12, Number(sys.btc_min_confirmations || "1") || 1)
    ),
    solana_rpc_primary_masked: maskOptional(sys.solana_rpc_primary),
    solana_rpc_secondary_masked: maskOptional(sys.solana_rpc_secondary),
    solana_rpc_tertiary_masked: maskOptional(sys.solana_rpc_tertiary),
    bitcoin_api_primary: sys.bitcoin_api_primary || "https://mempool.space/api",
    bitcoin_api_secondary:
      sys.bitcoin_api_secondary || "https://blockstream.info/api",
    effective_treasuries,
    effective_routers,
  };
}

// ---------------------------------------------------------------- Networks & Coins

/** Resolves to the value, or to `fallback` when the promise fails or takes longer than `ms`. */
async function settleWithin<T, F>(promise: Promise<T>, ms: number, fallback: F): Promise<T | F> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<F>((resolve) => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  try {
    return await Promise.race([promise.catch(() => fallback), timeout]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

const LIVE_ROUTER_NETWORKS = ["base", "polygon", "arbitrum", "bsc"] as const satisfies readonly EvmNetworkKey[];
const LIVE_PRICE_CURRENCIES: readonly SupportedCurrency[] = [
  "EURC",
  "SOL",
  "BTC",
  "ETH",
  "POL",
  "BNB",
  "LTC",
  "DOGE",
  "TRX",
];

/**
 * Reads what only the chains and the price feeds know: each router's fee,
 * treasury, owner and version (and whether the Base router accepts EURC), and
 * whether every market-priced coin has a price right now. Every read has its
 * own time limit; a failed read is reported as "could not read", never as an
 * error of the whole view.
 */
export async function loadNetworksLiveData(
  runtime: Pick<ResolvedRuntimeConfig, "routers">,
  options?: { bypassCache?: boolean }
): Promise<NetworksLiveInput> {
  const bypassCache = Boolean(options?.bypassCache);
  const routerEntries = await Promise.all(
    LIVE_ROUTER_NETWORKS.map(async (network): Promise<[EvmNetworkKey, RouterOnChainInput] | null> => {
      const router = String(runtime.routers[network] ?? "").trim();
      if (!isValidEvmAddress(router)) return null;
      const [config, acceptsEurc] = await Promise.all([
        settleWithin(readRouterOnChainConfig(network, router, { bypassCache }), 12_000, null),
        network === "base"
          ? settleWithin(
              isTokenWhitelistedOnRouter(network, router, BASE_EURC_ADDRESS, { bypassCache }),
              12_000,
              null
            )
          : Promise.resolve(undefined),
      ]);
      if (!config) return [network, { ok: false }];
      return [
        network,
        {
          ok: true,
          feeBps: config.feeBps,
          treasuryWallet: config.treasuryWallet,
          owner: config.owner,
          version: config.version,
          ...(acceptsEurc !== undefined ? { acceptsEurc } : {}),
        },
      ];
    })
  );
  const priceEntries = await Promise.all(
    LIVE_PRICE_CURRENCIES.map(async (currency): Promise<[SupportedCurrency, number | null]> => {
      const price = await settleWithin(getAssetUsdSpotPrice(currency), 8_000, null);
      return [currency, typeof price === "number" && Number.isFinite(price) && price > 0 ? price : null];
    })
  );
  const routers: Partial<Record<EvmNetworkKey, RouterOnChainInput>> = {};
  for (const entry of routerEntries) if (entry) routers[entry[0]] = entry[1];
  return {
    loadedAt: new Date().toISOString(),
    routers,
    prices: Object.fromEntries(priceEntries) as Partial<Record<SupportedCurrency, number | null>>,
  };
}

/**
 * The Networks & Coins view from fresh settings. Live chain and price reads
 * are made only when asked for (they take seconds); the admin page never
 * waits for them.
 */
export async function loadAdminNetworksView(options?: {
  live?: boolean;
  bypassLiveCache?: boolean;
  prefetched?: {
    sysMap?: Record<string, string>;
    platform?: PlatformSettingsRow;
    runtime?: ResolvedRuntimeConfig;
    rpcEndpoints?: SafeAdminRpcEndpointView[];
  };
}): Promise<AdminNetworksView> {
  const pre = options?.prefetched;
  const [sysMap, platform, runtime, rpcEndpoints] = await Promise.all([
    pre?.sysMap ? Promise.resolve(pre.sysMap) : getSystemSettingsMap(),
    pre?.platform ? Promise.resolve(pre.platform) : getPlatformSettings(),
    pre?.runtime ? Promise.resolve(pre.runtime) : getRuntimeConfig({ bypassCache: true }),
    pre?.rpcEndpoints ? Promise.resolve(pre.rpcEndpoints) : listSafeAdminRpcEndpoints(),
  ]);
  const live = options?.live
    ? await loadNetworksLiveData(runtime, { bypassCache: options.bypassLiveCache })
    : null;
  return buildAdminNetworksView({
    settings: sysMap,
    platform: platform as unknown as Record<string, unknown>,
    runtime,
    rpcEndpoints,
    live,
  });
}
