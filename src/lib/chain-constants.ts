import {
  parseUnits,
  formatUnits,
  keccak256,
  toHex,
  getAddress,
  type Address,
  type Chain,
} from "viem";
import { base, polygon, arbitrum, bsc, baseSepolia } from "viem/chains";
import {
  isValidEvmAddressFormat,
  isValidSolanaAddress,
  isValidBitcoinAddress,
  isValidSolanaSignature,
  isValidBitcoinTxid,
  normalizeAddressForAml,
  isValidLitecoinAddress,
  isValidDogecoinAddress,
  isValidTronAddress,
  normalizeTronTxid,
} from "./address-validation";

export {
  isValidSolanaAddress,
  isValidBitcoinAddress,
  isValidSolanaSignature,
  isValidBitcoinTxid,
  normalizeAddressForAml,
  isValidLitecoinAddress,
  isValidDogecoinAddress,
  isValidTronAddress,
  normalizeTronTxid,
};

export type EvmNetworkKey =
  | "base"
  | "polygon"
  | "arbitrum"
  | "bsc"
  | "base_sepolia";

/** The UTXO chains: Bitcoin, Litecoin and Dogecoin (family "bitcoin"). */
export type UtxoNetworkKey = "bitcoin" | "litecoin" | "dogecoin";

export type NetworkKey = EvmNetworkKey | "solana" | UtxoNetworkKey | "tron";

/**
 * How a network is verified. "bitcoin" covers every UTXO chain (Bitcoin,
 * Litecoin, Dogecoin): payments are outputs to an address, found through an
 * Esplora-style API. "tron" is TRON: TRC-20 USDT and native TRX.
 */
export type ChainFamily = "evm" | "solana" | "bitcoin" | "tron";

export function isUtxoNetwork(network: string | null | undefined): network is UtxoNetworkKey {
  return network === "bitcoin" || network === "litecoin" || network === "dogecoin";
}

export type StablecoinSymbol = "USDC" | "USDT";
export type SupportedCurrency =
  | "USDC"
  | "USDT"
  | "EURC"
  | "SOL"
  | "BTC"
  | "ETH"
  | "POL"
  | "BNB"
  | "LTC"
  | "DOGE"
  | "TRX";

/**
 * Coins whose invoice amount comes from a live market price, as opposed to
 * the stablecoins, which are worth one dollar or one euro.
 */
export const PRICE_QUOTED_CURRENCIES = ["SOL", "BTC", "ETH", "POL", "BNB", "LTC", "DOGE", "TRX"] as const;
export type PriceQuotedCurrency = (typeof PRICE_QUOTED_CURRENCIES)[number];

export function isPriceQuotedCurrency(currency: unknown): currency is PriceQuotedCurrency {
  return (PRICE_QUOTED_CURRENCIES as readonly unknown[]).includes(currency);
}

/**
 * The native coins of the EVM networks. The router contract moves tokens only,
 * so these are paid straight to the merchant. A native transfer emits no log,
 * so a payment is matched by its transaction hash: the wallet flow reports it
 * by itself, and a QR or exchange payer pastes it on the checkout page. The
 * platform fee is recorded on the fee balance, as for Bitcoin.
 */
export const EVM_NATIVE_ASSETS = {
  ETH: "native_eth",
  POL: "native_pol",
  BNB: "native_bnb",
} as const;

export function isNativeEvmAsset(address: string | null | undefined): boolean {
  return (
    address === EVM_NATIVE_ASSETS.ETH ||
    address === EVM_NATIVE_ASSETS.POL ||
    address === EVM_NATIVE_ASSETS.BNB
  );
}

export const SOLANA_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const SOLANA_USDT_MINT = "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB";

/**
 * EURC, Circle's euro stablecoin. Circle issues it natively on Base and Solana
 * (and on chains Payvify does not serve), not on Polygon, Arbitrum or BNB Smart
 * Chain. Both addresses are the ones published in Circle's developer
 * documentation; `npm run check:chains` compares them with the chains.
 */
export const BASE_EURC_ADDRESS = "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42";
export const SOLANA_EURC_MINT = "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr";

/** The fiat currency a stablecoin is pegged to, or null for SOL and BTC. */
export function getStablecoinPeg(currency: string): "USD" | "EUR" | null {
  if (currency === "USDC" || currency === "USDT") return "USD";
  if (currency === "EURC") return "EUR";
  return null;
}
export const SOLANA_NATIVE_MINT = "native_sol";
export const BITCOIN_NATIVE_ASSET = "native_btc";
export const BITCOIN_DUST_LIMIT_SATS = 546n;
export const LITECOIN_NATIVE_ASSET = "native_ltc";
export const DOGECOIN_NATIVE_ASSET = "native_doge";
export const TRON_NATIVE_ASSET = "native_trx";
/** Tether USD on TRON (TRC-20), the contract Tether publishes; 6 decimals. */
export const TRON_USDT_CONTRACT = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

/** The asset marker of a UTXO chain's native coin. */
export function utxoNativeAsset(network: UtxoNetworkKey): string {
  if (network === "litecoin") return LITECOIN_NATIVE_ASSET;
  if (network === "dogecoin") return DOGECOIN_NATIVE_ASSET;
  return BITCOIN_NATIVE_ASSET;
}

/** Validates a payout address for one UTXO chain (checksums included). */
export function isValidUtxoAddress(network: UtxoNetworkKey, addr: string): boolean {
  if (network === "litecoin") return isValidLitecoinAddress(addr);
  if (network === "dogecoin") return isValidDogecoinAddress(addr);
  return isValidBitcoinAddress(addr);
}

export const SEED_PLACEHOLDER_EVM_TREASURY =
  "0x71C7656EC7ab88b098defB751B7401B5f6d8976F";

export interface EvmTokenConfig {
  symbol: StablecoinSymbol;
  name: string;
  address: Address;
  decimals: number;
}

export interface MultiChainAssetConfig {
  symbol: SupportedCurrency;
  name: string;
  address: string;
  decimals: number;
  isStablecoin: boolean;
}

export interface EvmNetworkConfig {
  key: EvmNetworkKey;
  family: "evm";
  name: string;
  shortName: string;
  chainId: number;
  chainIdHex: string;
  isTestnet: boolean;
  nativeSymbol: string;
  rpcUrl: string;
  explorerUrl: string;
  avgBlockTimeSec: number;
  avgGasUsd: string;
  confirmationsRequired: number;
  viemChain: Chain;
  tokens: Record<StablecoinSymbol, EvmTokenConfig>;
  assets: Partial<Record<SupportedCurrency, MultiChainAssetConfig>>;
}

export interface UnifiedNetworkConfig {
  key: NetworkKey;
  family: ChainFamily;
  name: string;
  shortName: string;
  chainId: number;
  chainIdHex: string;
  chainLabel: string;
  isTestnet: boolean;
  nativeSymbol: string;
  rpcUrl: string;
  explorerUrl: string;
  avgBlockTimeSec: number;
  avgFinalityLabel: string;
  avgGasUsd: string;
  confirmationsRequired: number;
  supportedCurrencies: SupportedCurrency[];
  assets: Partial<Record<SupportedCurrency, MultiChainAssetConfig>>;
}

export const SUPPORTED_EVM_NETWORKS: Record<EvmNetworkKey, EvmNetworkConfig> = {
  base: {
    key: "base",
    family: "evm",
    name: "Base Mainnet",
    shortName: "Base",
    chainId: 8453,
    chainIdHex: "0x2105",
    isTestnet: false,
    nativeSymbol: "ETH",
    rpcUrl: process.env.RPC_BASE_MAINNET || "https://mainnet.base.org",
    explorerUrl: "https://basescan.org",
    avgBlockTimeSec: 2,
    avgGasUsd: "$0.004",
    confirmationsRequired: 2,
    viemChain: base,
    tokens: {
      USDC: {
        symbol: "USDC",
        name: "USD Coin",
        address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        decimals: 6,
      },
      USDT: {
        symbol: "USDT",
        name: "Tether USD",
        address: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
        decimals: 6,
      },
    },
    assets: {
      ETH: {
        symbol: "ETH",
        name: "Ether",
        address: EVM_NATIVE_ASSETS.ETH,
        decimals: 18,
        isStablecoin: false,
      },
      USDC: {
        symbol: "USDC",
        name: "USD Coin",
        address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
        decimals: 6,
        isStablecoin: true,
      },
      USDT: {
        symbol: "USDT",
        name: "Tether USD",
        address: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
        decimals: 6,
        isStablecoin: true,
      },
      EURC: {
        symbol: "EURC",
        name: "Euro Coin",
        address: BASE_EURC_ADDRESS,
        decimals: 6,
        isStablecoin: true,
      },
    },
  },
  polygon: {
    key: "polygon",
    family: "evm",
    name: "Polygon Mainnet",
    shortName: "Polygon",
    chainId: 137,
    chainIdHex: "0x89",
    isTestnet: false,
    nativeSymbol: "POL",
    rpcUrl:
      process.env.RPC_POLYGON_MAINNET ||
      "https://polygon-bor-rpc.publicnode.com",
    explorerUrl: "https://polygonscan.com",
    avgBlockTimeSec: 2,
    avgGasUsd: "$0.008",
    confirmationsRequired: 3,
    viemChain: polygon,
    tokens: {
      USDC: {
        symbol: "USDC",
        name: "USD Coin",
        address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
        decimals: 6,
      },
      USDT: {
        symbol: "USDT",
        name: "Tether USD",
        address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
        decimals: 6,
      },
    },
    assets: {
      POL: {
        symbol: "POL",
        name: "Polygon Ecosystem Token",
        address: EVM_NATIVE_ASSETS.POL,
        decimals: 18,
        isStablecoin: false,
      },
      USDC: {
        symbol: "USDC",
        name: "USD Coin",
        address: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
        decimals: 6,
        isStablecoin: true,
      },
      USDT: {
        symbol: "USDT",
        name: "Tether USD",
        address: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
        decimals: 6,
        isStablecoin: true,
      },
    },
  },
  arbitrum: {
    key: "arbitrum",
    family: "evm",
    name: "Arbitrum One",
    shortName: "Arbitrum",
    chainId: 42161,
    chainIdHex: "0xa4b1",
    isTestnet: false,
    nativeSymbol: "ETH",
    rpcUrl: process.env.RPC_ARBITRUM_MAINNET || "https://arb1.arbitrum.io/rpc",
    explorerUrl: "https://arbiscan.io",
    avgBlockTimeSec: 1,
    avgGasUsd: "$0.01",
    confirmationsRequired: 2,
    viemChain: arbitrum,
    tokens: {
      USDC: {
        symbol: "USDC",
        name: "USD Coin",
        address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
        decimals: 6,
      },
      USDT: {
        symbol: "USDT",
        name: "Tether USD",
        address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
        decimals: 6,
      },
    },
    assets: {
      ETH: {
        symbol: "ETH",
        name: "Ether",
        address: EVM_NATIVE_ASSETS.ETH,
        decimals: 18,
        isStablecoin: false,
      },
      USDC: {
        symbol: "USDC",
        name: "USD Coin",
        address: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
        decimals: 6,
        isStablecoin: true,
      },
      USDT: {
        symbol: "USDT",
        name: "Tether USD",
        address: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
        decimals: 6,
        isStablecoin: true,
      },
    },
  },
  bsc: {
    key: "bsc",
    family: "evm",
    name: "BNB Smart Chain (BSC)",
    shortName: "BNB Chain",
    chainId: 56,
    chainIdHex: "0x38",
    isTestnet: false,
    nativeSymbol: "BNB",
    rpcUrl: process.env.RPC_BSC_MAINNET || "https://bsc-dataseed.binance.org",
    explorerUrl: "https://bscscan.com",
    avgBlockTimeSec: 3,
    avgGasUsd: "$0.03",
    confirmationsRequired: 3,
    viemChain: bsc,
    tokens: {
      USDT: {
        symbol: "USDT",
        name: "Binance-Peg BSC-USD (USDT)",
        address: "0x55d398326f99059fF775485246999027B3197955",
        decimals: 18,
      },
      USDC: {
        symbol: "USDC",
        name: "Binance-Peg USD Coin (USDC)",
        address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
        decimals: 18,
      },
    },
    assets: {
      BNB: {
        symbol: "BNB",
        name: "BNB",
        address: EVM_NATIVE_ASSETS.BNB,
        decimals: 18,
        isStablecoin: false,
      },
      USDC: {
        symbol: "USDC",
        name: "Binance-Peg USD Coin (USDC)",
        address: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
        decimals: 18,
        isStablecoin: true,
      },
      USDT: {
        symbol: "USDT",
        name: "Binance-Peg BSC-USD (USDT)",
        address: "0x55d398326f99059fF775485246999027B3197955",
        decimals: 18,
        isStablecoin: true,
      },
    },
  },
  base_sepolia: {
    key: "base_sepolia",
    family: "evm",
    name: "Base Sepolia Testnet",
    shortName: "Base Sepolia",
    chainId: 84532,
    chainIdHex: "0x14a34",
    isTestnet: true,
    nativeSymbol: "ETH",
    rpcUrl: process.env.RPC_BASE_SEPOLIA || "https://sepolia.base.org",
    explorerUrl: "https://sepolia.basescan.org",
    avgBlockTimeSec: 2,
    avgGasUsd: "$0.0001 (Testnet)",
    confirmationsRequired: 1,
    viemChain: baseSepolia,
    tokens: {
      USDC: {
        symbol: "USDC",
        name: "Testnet USD Coin",
        address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
        decimals: 6,
      },
      USDT: {
        symbol: "USDT",
        name: "Testnet Tether USD",
        address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
        decimals: 6,
      },
    },
    assets: {
      USDC: {
        symbol: "USDC",
        name: "Testnet USD Coin",
        address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
        decimals: 6,
        isStablecoin: true,
      },
      USDT: {
        symbol: "USDT",
        name: "Testnet Tether USD",
        address: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
        decimals: 6,
        isStablecoin: true,
      },
    },
  },
};

/**
 * Preserve `SUPPORTED_NETWORKS` for EVM callers while providing `ALL_SUPPORTED_NETWORKS`
 * across all 10 networks: Base, Polygon, Arbitrum, BNB Smart Chain, Solana,
 * Bitcoin, Litecoin, Dogecoin, TRON and the Base Sepolia testnet.
 */
export const SUPPORTED_NETWORKS = SUPPORTED_EVM_NETWORKS;

export const ALL_SUPPORTED_NETWORKS: Record<NetworkKey, UnifiedNetworkConfig> = {
  base: {
    ...SUPPORTED_EVM_NETWORKS.base,
    chainLabel: "Chain ID 8453",
    avgFinalityLabel: "~2.0s",
    supportedCurrencies: ["USDC", "USDT", "EURC", "ETH"],
  },
  polygon: {
    ...SUPPORTED_EVM_NETWORKS.polygon,
    chainLabel: "Chain ID 137",
    avgFinalityLabel: "~2.2s",
    supportedCurrencies: ["USDC", "USDT", "POL"],
  },
  arbitrum: {
    ...SUPPORTED_EVM_NETWORKS.arbitrum,
    chainLabel: "Chain ID 42161",
    avgFinalityLabel: "~1.5s",
    supportedCurrencies: ["USDC", "USDT", "ETH"],
  },
  bsc: {
    ...SUPPORTED_EVM_NETWORKS.bsc,
    chainLabel: "Chain ID 56",
    avgFinalityLabel: "~3.0s",
    supportedCurrencies: ["USDC", "USDT", "BNB"],
  },
  solana: {
    key: "solana",
    family: "solana",
    name: "Solana Mainnet",
    shortName: "Solana",
    chainId: 101,
    chainIdHex: "solana-mainnet",
    chainLabel: "Mainnet-Beta",
    isTestnet: false,
    nativeSymbol: "SOL",
    rpcUrl:
      process.env.SOLANA_RPC_URL || "https://api.mainnet-beta.solana.com",
    explorerUrl: "https://solscan.io",
    avgBlockTimeSec: 0.4,
    avgFinalityLabel: "~0.4s",
    avgGasUsd: "~$0.0005",
    confirmationsRequired: 1,
    supportedCurrencies: ["USDC", "USDT", "EURC", "SOL"],
    assets: {
      USDC: {
        symbol: "USDC",
        name: "USD Coin (SPL)",
        address: SOLANA_USDC_MINT,
        decimals: 6,
        isStablecoin: true,
      },
      USDT: {
        symbol: "USDT",
        name: "Tether USD (SPL)",
        address: SOLANA_USDT_MINT,
        decimals: 6,
        isStablecoin: true,
      },
      EURC: {
        symbol: "EURC",
        name: "Euro Coin (SPL)",
        address: SOLANA_EURC_MINT,
        decimals: 6,
        isStablecoin: true,
      },
      SOL: {
        symbol: "SOL",
        name: "Solana Native",
        address: SOLANA_NATIVE_MINT,
        decimals: 9,
        isStablecoin: false,
      },
    },
  },
  bitcoin: {
    key: "bitcoin",
    family: "bitcoin",
    name: "Bitcoin Mainnet",
    shortName: "Bitcoin",
    chainId: 0,
    chainIdHex: "bitcoin-mainnet",
    chainLabel: "UTXO Mainnet",
    isTestnet: false,
    nativeSymbol: "BTC",
    rpcUrl: process.env.BITCOIN_API_URL || "https://mempool.space/api",
    explorerUrl: "https://mempool.space",
    avgBlockTimeSec: 600,
    avgFinalityLabel: "~10 min (1 block)",
    avgGasUsd: "~$0.95",
    confirmationsRequired: 1,
    supportedCurrencies: ["BTC"],
    assets: {
      BTC: {
        symbol: "BTC",
        name: "Bitcoin Native (UTXO)",
        address: BITCOIN_NATIVE_ASSET,
        decimals: 8,
        isStablecoin: false,
      },
    },
  },
  litecoin: {
    key: "litecoin",
    family: "bitcoin",
    name: "Litecoin Mainnet",
    shortName: "Litecoin",
    chainId: 2,
    chainIdHex: "litecoin-mainnet",
    chainLabel: "UTXO Mainnet",
    isTestnet: false,
    nativeSymbol: "LTC",
    rpcUrl: process.env.LITECOIN_API_URL || "https://litecoinspace.org/api",
    explorerUrl: "https://litecoinspace.org",
    avgBlockTimeSec: 150,
    avgFinalityLabel: "~5 min (2 blocks)",
    avgGasUsd: "~$0.01",
    confirmationsRequired: 2,
    supportedCurrencies: ["LTC"],
    assets: {
      LTC: {
        symbol: "LTC",
        name: "Litecoin Native (UTXO)",
        address: LITECOIN_NATIVE_ASSET,
        decimals: 8,
        isStablecoin: false,
      },
    },
  },
  dogecoin: {
    key: "dogecoin",
    family: "bitcoin",
    name: "Dogecoin Mainnet",
    shortName: "Dogecoin",
    chainId: 3,
    chainIdHex: "dogecoin-mainnet",
    chainLabel: "UTXO Mainnet",
    isTestnet: false,
    nativeSymbol: "DOGE",
    rpcUrl: process.env.DOGECOIN_API_URL || "https://dogechain.com/api/v3",
    explorerUrl: "https://dogechain.com",
    avgBlockTimeSec: 60,
    avgFinalityLabel: "~6 min (6 blocks)",
    avgGasUsd: "~$0.01",
    confirmationsRequired: 6,
    supportedCurrencies: ["DOGE"],
    assets: {
      DOGE: {
        symbol: "DOGE",
        name: "Dogecoin Native (UTXO)",
        address: DOGECOIN_NATIVE_ASSET,
        decimals: 8,
        isStablecoin: false,
      },
    },
  },
  tron: {
    key: "tron",
    family: "tron",
    name: "TRON Mainnet",
    shortName: "TRON",
    chainId: 728126428,
    chainIdHex: "0x2b6653dc",
    chainLabel: "TRC-20",
    isTestnet: false,
    nativeSymbol: "TRX",
    rpcUrl: process.env.TRON_API_URL || "https://tron-rpc.publicnode.com",
    explorerUrl: "https://tronscan.org",
    avgBlockTimeSec: 3,
    avgFinalityLabel: "~1 min (solidified)",
    avgGasUsd: "~$1 (energy)",
    confirmationsRequired: 1,
    supportedCurrencies: ["USDT", "TRX"],
    assets: {
      USDT: {
        symbol: "USDT",
        name: "Tether USD (TRC-20)",
        address: TRON_USDT_CONTRACT,
        decimals: 6,
        isStablecoin: true,
      },
      TRX: {
        symbol: "TRX",
        name: "TRON Native",
        address: TRON_NATIVE_ASSET,
        decimals: 6,
        isStablecoin: false,
      },
    },
  },
  base_sepolia: {
    ...SUPPORTED_EVM_NETWORKS.base_sepolia,
    chainLabel: "Chain ID 84532",
    avgFinalityLabel: "~2.0s",
    supportedCurrencies: ["USDC", "USDT"],
  },
};

/**
 * RPC endpoints handed to payers' browsers (for `wallet_addEthereumChain` and for
 * waiting on a receipt). These are always the networks' public endpoints. The
 * endpoints the server itself uses may carry provider API keys and must never
 * be serialized into a response.
 */
export const PUBLIC_WALLET_RPC_LISTS: Record<EvmNetworkKey, readonly string[]> = {
  base: [
    "https://mainnet.base.org",
    "https://base-rpc.publicnode.com",
    "https://base.drpc.org",
  ],
  polygon: [
    "https://polygon-bor-rpc.publicnode.com",
    "https://polygon.drpc.org",
    "https://1rpc.io/matic",
  ],
  arbitrum: [
    "https://arb1.arbitrum.io/rpc",
    "https://arbitrum-one-rpc.publicnode.com",
    "https://arbitrum.drpc.org",
  ],
  bsc: ["https://bsc-dataseed.binance.org", "https://bsc-rpc.publicnode.com"],
  base_sepolia: [
    "https://sepolia.base.org",
    "https://base-sepolia-rpc.publicnode.com",
  ],
};

/**
 * The first endpoint of each list. A public endpoint can be withdrawn by its
 * operator without notice (Polygon's long-standing one was), which is why the
 * checkout is given the whole list and falls back through it.
 */
export const PUBLIC_WALLET_RPC_URLS: Record<EvmNetworkKey, string> = {
  base: PUBLIC_WALLET_RPC_LISTS.base[0],
  polygon: PUBLIC_WALLET_RPC_LISTS.polygon[0],
  arbitrum: PUBLIC_WALLET_RPC_LISTS.arbitrum[0],
  bsc: PUBLIC_WALLET_RPC_LISTS.bsc[0],
  base_sepolia: PUBLIC_WALLET_RPC_LISTS.base_sepolia[0],
};

export function isEvmNetwork(network: string): network is EvmNetworkKey {
  return (
    network === "base" ||
    network === "polygon" ||
    network === "arbitrum" ||
    network === "bsc" ||
    network === "base_sepolia"
  );
}

export function getChainFamily(network: NetworkKey): ChainFamily {
  if (network === "solana") return "solana";
  if (isUtxoNetwork(network)) return "bitcoin";
  if (network === "tron") return "tron";
  return "evm";
}

export function getUnifiedNetworkConfig(
  network: NetworkKey
): UnifiedNetworkConfig {
  return ALL_SUPPORTED_NETWORKS[network];
}

export function getEnabledNetworks(): EvmNetworkConfig[] {
  // The same rule as isTestnetEnabled (testnet.ts): off unless explicitly "true".
  const enableTestnet =
    (process.env.NEXT_PUBLIC_ENABLE_TESTNET ?? "false").toLowerCase() === "true";
  return Object.values(SUPPORTED_EVM_NETWORKS).filter(
    (net) => !net.isTestnet || enableTestnet
  );
}

export function isValidEvmAddress(addr: string): boolean {
  return isValidEvmAddressFormat(addr);
}

export function normalizeAddress(addr: string): Address {
  return getAddress(addr.trim().toLowerCase());
}

export function invoiceIdToBytes32(invoiceId: string): `0x${string}` {
  return keccak256(toHex(invoiceId));
}

export function toTokenSmallestUnits(
  decimalAmount: string,
  decimals: number
): bigint {
  return parseUnits(decimalAmount, decimals);
}

export function fromTokenSmallestUnits(
  units: bigint,
  decimals: number
): string {
  return formatUnits(units, decimals);
}

/**
 * Computes exact integer merchant & protocol fee base units (lamports, satoshis, or ERC-20/SPL units)
 * using pure BigInt arithmetic with zero rounding drift (`merchantUnits + feeUnits === totalUnits`).
 */
export function computeAtomicSplitUnits(
  totalUnits: bigint,
  feePercent: number
): { merchantUnits: bigint; feeUnits: bigint } {
  if (totalUnits <= 0n) {
    return { merchantUnits: 0n, feeUnits: 0n };
  }
  const clampedPct = Math.max(0, Math.min(5, Number(feePercent) || 0));
  const feeBps = BigInt(Math.round(clampedPct * 100));
  const feeUnits = (totalUnits * feeBps) / 10000n;
  const merchantUnits = totalUnits - feeUnits;
  return { merchantUnits, feeUnits };
}

export const PAYVIFY_ROUTER_ABI = [
  {
    type: "function",
    name: "processPayment",
    stateMutability: "nonpayable",
    inputs: [
      { name: "invoiceId", type: "bytes32" },
      { name: "merchant", type: "address" },
      { name: "token", type: "address" },
      { name: "totalAmount", type: "uint256" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "feeBps",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "event",
    name: "PaymentRouted",
    inputs: [
      { name: "invoiceId", type: "bytes32", indexed: true },
      { name: "merchant", type: "address", indexed: true },
      { name: "payer", type: "address", indexed: true },
      { name: "token", type: "address", indexed: false },
      { name: "totalAmount", type: "uint256", indexed: false },
      { name: "merchantAmount", type: "uint256", indexed: false },
      { name: "feeAmount", type: "uint256", indexed: false },
    ],
  },
] as const;

export const ERC20_ABI = [
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "transfer",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
] as const;

export function getExplorerTxUrl(network: NetworkKey, txHash: string): string {
  const net = ALL_SUPPORTED_NETWORKS[network];
  if (!net) return `https://basescan.org/tx/${txHash}`;
  if (network === "tron") return `${net.explorerUrl}/#/transaction/${txHash}`;
  if (network === "dogecoin") return `${net.explorerUrl}/tx/${txHash}`;
  return `${net.explorerUrl}/tx/${txHash}`;
}

export function getExplorerAddressUrl(
  network: NetworkKey,
  address: string
): string {
  const net = ALL_SUPPORTED_NETWORKS[network];
  if (!net) return `https://basescan.org/address/${address}`;
  if (network === "solana") {
    return `${net.explorerUrl}/account/${address}`;
  }
  if (network === "tron") return `${net.explorerUrl}/#/address/${address}`;
  return `${net.explorerUrl}/address/${address}`;
}
