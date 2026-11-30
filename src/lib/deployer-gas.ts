import { formatEther, parseEther } from "viem";
import { isValidEvmAddress, normalizeAddress } from "./chains";
import { withRpcFailover } from "./rpc-manager";
import { getRuntimeConfig } from "./runtime-config";
import { isValidSolanaAddress } from "./address-validation";
import { getSolanaBalanceLamports } from "./solana-verifier";

export type DeployerGasStatus =
  | "Normal"
  | "Low"
  | "Empty"
  | "Unconfigured"
  | "RPC Error";

export interface DeployerGasChainResult {
  chain_key: "base" | "polygon" | "arbitrum" | "bsc";
  chain_name: string;
  chain_id: number;
  native_symbol: "ETH" | "POL" | "BNB";
  native_balance: string | null;
  normal_threshold: string;
  low_threshold: string;
  gas_status: DeployerGasStatus;
  ready_for_deploy: boolean;
  rpc_ok: boolean;
  error: string | null;
}

/**
 * The Solana gas wallet: a public address the operator keeps SOL in to pay for
 * their own Solana transactions. It is separate from the Solana treasury, which
 * only receives fees. Payvify holds no keys, so nothing spends from either.
 */
export interface SolanaGasInspection {
  configured: boolean;
  address: string | null;
  native_balance: string | null;
  normal_threshold: string;
  low_threshold: string;
  gas_status: DeployerGasStatus;
  rpc_ok: boolean;
  error: string | null;
}

export interface DeployerGasInspectionSummary {
  configured: boolean;
  deployer_address: string | null;
  inspected_at: string;
  chains: DeployerGasChainResult[];
  solana?: SolanaGasInspection;
}

export const SOLANA_GAS_NORMAL_MIN_SOL = "0.02";
export const SOLANA_GAS_LOW_MIN_SOL = "0.002";

/** Each balance read gets this long in total, RPC failover included. */
const GAS_READ_TIMEOUT_MS = 10_000;

async function withGasTimeLimit<T>(promise: Promise<T>, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`${what} did not answer within ${GAS_READ_TIMEOUT_MS / 1000} s`)),
          GAS_READ_TIMEOUT_MS
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Error text for the admin and the alerts: never an endpoint URL (a provider key can sit in it). */
function gasErrorText(err: unknown, fallback: string): string {
  const raw = err instanceof Error ? err.message : fallback;
  return raw.replace(/https?:\/\/\S+/gi, "[endpoint]").replace(/\s+/g, " ").trim().slice(0, 160) || fallback;
}

export function classifySolanaGasLamports(lamports: bigint): DeployerGasStatus {
  if (lamports >= 20_000_000n) return "Normal";
  if (lamports >= 2_000_000n) return "Low";
  return "Empty";
}

function formatSol(lamports: bigint): string {
  const whole = lamports / 1_000_000_000n;
  const frac = (lamports % 1_000_000_000n).toString().padStart(9, "0").slice(0, 6);
  return whole.toString() + "." + frac;
}

export async function inspectSolanaGasWallet(
  addressRaw: string
): Promise<SolanaGasInspection> {
  const address = (addressRaw || "").trim();
  const base = {
    normal_threshold: SOLANA_GAS_NORMAL_MIN_SOL,
    low_threshold: SOLANA_GAS_LOW_MIN_SOL,
  };
  if (!address || !isValidSolanaAddress(address)) {
    return {
      ...base,
      configured: false,
      address: null,
      native_balance: null,
      gas_status: "Unconfigured",
      rpc_ok: false,
      error: "Solana gas wallet not configured",
    };
  }
  try {
    const lamports = await withGasTimeLimit(getSolanaBalanceLamports(address), "Solana RPC");
    return {
      ...base,
      configured: true,
      address,
      native_balance: formatSol(lamports),
      gas_status: classifySolanaGasLamports(lamports),
      rpc_ok: true,
      error: null,
    };
  } catch (err) {
    return {
      ...base,
      configured: true,
      address,
      native_balance: null,
      gas_status: "RPC Error",
      rpc_ok: false,
      error: gasErrorText(err, "Solana RPC failed"),
    };
  }
}

export const DEPLOYER_EVM_MAINNETS_META: Array<{
  key: "base" | "polygon" | "arbitrum" | "bsc";
  name: string;
  chainId: number;
  symbol: "ETH" | "POL" | "BNB";
  normalMinStr: string;
  lowMinStr: string;
}> = [
  {
    key: "base",
    name: "Base Mainnet (8453)",
    chainId: 8453,
    symbol: "ETH",
    normalMinStr: "0.0008",
    lowMinStr: "0.0001",
  },
  {
    key: "polygon",
    name: "Polygon Mainnet (137)",
    chainId: 137,
    symbol: "POL",
    normalMinStr: "1.5",
    lowMinStr: "0.2",
  },
  {
    key: "arbitrum",
    name: "Arbitrum One (42161)",
    chainId: 42161,
    symbol: "ETH",
    normalMinStr: "0.0008",
    lowMinStr: "0.0001",
  },
  {
    key: "bsc",
    name: "BNB Smart Chain (56)",
    chainId: 56,
    symbol: "BNB",
    normalMinStr: "0.004",
    lowMinStr: "0.0005",
  },
];

function classifyGasBalance(
  balWei: bigint,
  normalMinStr: string,
  lowMinStr: string
): DeployerGasStatus {
  const normalWei = parseEther(normalMinStr);
  const lowWei = parseEther(lowMinStr);
  if (balWei >= normalWei) return "Normal";
  if (balWei >= lowWei) return "Low";
  return "Empty";
}

function formatExactNativeBalance(balWei: bigint): string {
  const raw = formatEther(balWei);
  const [intPart, fracPart = ""] = raw.split(".");
  if (balWei === 0n) return "0.000000";
  const padded6 = (fracPart + "000000").slice(0, 6);
  if (BigInt(intPart) === 0n && padded6 === "000000") {
    return raw.slice(0, 14);
  }
  return `${intPart}.${padded6}`;
}

export async function inspectDeployerGasBalances(
  overrideDeployerRaw?: string,
  overrideSolanaGasRaw?: string
): Promise<DeployerGasInspectionSummary> {
  const runtime = await getRuntimeConfig({ bypassCache: true });
  const solanaPromise = inspectSolanaGasWallet(
    (overrideSolanaGasRaw || "").trim() || runtime.solanaGasWalletAddress
  );
  const candidate = (overrideDeployerRaw || "").trim() || runtime.deployerWalletAddress;
  const validAddr =
    candidate && isValidEvmAddress(candidate)
      ? (normalizeAddress(candidate) as `0x${string}`)
      : null;

  const inspectedAt = new Date().toISOString();

  if (!validAddr) {
    return {
      configured: false,
      deployer_address: null,
      inspected_at: inspectedAt,
      solana: await solanaPromise,
      chains: DEPLOYER_EVM_MAINNETS_META.map((m) => ({
        chain_key: m.key,
        chain_name: m.name,
        chain_id: m.chainId,
        native_symbol: m.symbol,
        native_balance: null,
        normal_threshold: m.normalMinStr,
        low_threshold: m.lowMinStr,
        gas_status: "Unconfigured",
        ready_for_deploy: false,
        rpc_ok: false,
        error: "Gas / Deployer Wallet not configured",
      })),
    };
  }

  const chains = await Promise.all(
    DEPLOYER_EVM_MAINNETS_META.map(async (m): Promise<DeployerGasChainResult> => {
      try {
        const balWei = await withGasTimeLimit(
          withRpcFailover(m.key, (client) => client.getBalance({ address: validAddr })),
          `${m.name} RPC`
        );
        const gasStatus = classifyGasBalance(balWei, m.normalMinStr, m.lowMinStr);
        return {
          chain_key: m.key,
          chain_name: m.name,
          chain_id: m.chainId,
          native_symbol: m.symbol,
          native_balance: formatExactNativeBalance(balWei),
          normal_threshold: m.normalMinStr,
          low_threshold: m.lowMinStr,
          gas_status: gasStatus,
          ready_for_deploy: gasStatus === "Normal" || gasStatus === "Low",
          rpc_ok: true,
          error: null,
        };
      } catch (err) {
        return {
          chain_key: m.key,
          chain_name: m.name,
          chain_id: m.chainId,
          native_symbol: m.symbol,
          native_balance: null,
          normal_threshold: m.normalMinStr,
          low_threshold: m.lowMinStr,
          gas_status: "RPC Error",
          ready_for_deploy: false,
          rpc_ok: false,
          error: gasErrorText(err, "RPC failed"),
        };
      }
    })
  );

  return {
    configured: true,
    deployer_address: validAddr,
    inspected_at: inspectedAt,
    chains,
    solana: await solanaPromise,
  };
}
