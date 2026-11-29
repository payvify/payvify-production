import { formatEther, parseEther } from "viem";
import { isValidEvmAddress, normalizeAddress } from "./chains";
import { withRpcFailover } from "./rpc-manager";
import { getRuntimeConfig } from "./runtime-config";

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

export interface DeployerGasInspectionSummary {
  configured: boolean;
  deployer_address: string | null;
  inspected_at: string;
  chains: DeployerGasChainResult[];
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
  overrideDeployerRaw?: string
): Promise<DeployerGasInspectionSummary> {
  const runtime = await getRuntimeConfig({ bypassCache: true });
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
        const balWei = await withRpcFailover(m.key, (client) =>
          client.getBalance({ address: validAddr })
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
          error: err instanceof Error ? err.message.slice(0, 160) : "RPC failed",
        };
      }
    })
  );

  return {
    configured: true,
    deployer_address: validAddr,
    inspected_at: inspectedAt,
    chains,
  };
}
