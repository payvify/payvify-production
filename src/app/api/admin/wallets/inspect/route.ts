import { NextResponse } from "next/server";
import { formatEther } from "viem";
import { logAdminAudit } from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import {
  inspectDeployerGasBalances,
  type DeployerGasChainResult,
  type DeployerGasInspectionSummary,
  type DeployerGasStatus,
} from "@/lib/deployer-gas";
import {
  detectTreasuryWarnings,
  getRuntimeConfig,
  SEED_PLACEHOLDER_EVM_TREASURY,
} from "@/lib/runtime-config";

export type {
  DeployerGasChainResult,
  DeployerGasInspectionSummary,
  DeployerGasStatus,
};
import {
  isValidBitcoinAddress,
  isValidEvmAddress,
  isValidSolanaAddress,
  normalizeAddress,
  type EvmNetworkKey,
} from "@/lib/chains";
import {
  withEndpointUrlFailover,
  withRpcFailover,
} from "@/lib/rpc-manager";
import { extractClientIp } from "@/lib/security";
import { readRouterOnChainConfig } from "@/lib/router-onchain";

export const maxDuration = 60;

export interface ChainWalletInspectionResult {
  chain_key:
    | "base"
    | "polygon"
    | "arbitrum"
    | "bsc"
    | "base_sepolia"
    | "solana"
    | "bitcoin";
  chain_name: string;
  native_symbol: string;
  treasury_address: string;
  is_placeholder_or_empty: boolean;
  native_balance: string | null;
  low_rent_warning: boolean;
  router_address: string | null;
  router_status:
    | "DEPLOYED"
    | "NOT_DEPLOYED"
    | "DIRECT_P2P_FALLBACK"
    | "NATIVE_NON_EVM";
  router_bytecode_bytes: number;
  rpc_ok: boolean;
  error: string | null;
  /** Fee the router contract actually charges, in basis points. EVM only. */
  router_onchain_fee_bps?: number | null;
  /** Address the router contract actually pays the fee to. EVM only. */
  router_onchain_treasury?: string | null;
  /** Wallet that can change the router's fee and treasury. EVM only. */
  router_onchain_owner?: string | null;
  /** Contract version ("1" for the first deployment, "2" for the current source). EVM only. */
  router_onchain_version?: string | null;
  /** Differences between the contract and the admin settings, in plain words. */
  router_config_mismatches?: string[];
}

const EVM_CHAINS_META: Array<{
  key: EvmNetworkKey;
  name: string;
  symbol: string;
}> = [
  { key: "base", name: "Base Mainnet (8453)", symbol: "ETH" },
  { key: "polygon", name: "Polygon Mainnet (137)", symbol: "POL" },
  { key: "arbitrum", name: "Arbitrum One (42161)", symbol: "ETH" },
  { key: "bsc", name: "BNB Smart Chain (56)", symbol: "BNB" },
  { key: "base_sepolia", name: "Base Sepolia Testnet (84532)", symbol: "ETH" },
];

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let overrideDeployerRaw = "";
  let overrideSolanaGasRaw = "";
  try {
    const text = await request.text();
    if (text.trim()) {
      const parsed = JSON.parse(text) as {
        deployer_wallet_address?: unknown;
        solana_gas_wallet_address?: unknown;
      };
      if (typeof parsed.deployer_wallet_address === "string") {
        overrideDeployerRaw = parsed.deployer_wallet_address.trim();
      }
      if (typeof parsed.solana_gas_wallet_address === "string") {
        overrideSolanaGasRaw = parsed.solana_gas_wallet_address.trim();
      }
    }
  } catch {
    // Empty or non-JSON request body — use persisted runtime config
  }

  const runtime = await getRuntimeConfig({ bypassCache: true });
  const deployerGasPromise = inspectDeployerGasBalances(
    overrideDeployerRaw,
    overrideSolanaGasRaw
  );

  const evmInspectionsPromise = Promise.all(
    EVM_CHAINS_META.map(async (meta): Promise<ChainWalletInspectionResult> => {
      const treasuryRaw = (runtime.treasuries[meta.key] || "").trim();
      const routerRaw = (runtime.routers[meta.key] || "").trim();
      const isPlaceholder =
        !treasuryRaw ||
        treasuryRaw.toLowerCase() ===
          SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase();

      if (!isValidEvmAddress(treasuryRaw)) {
        return {
          chain_key: meta.key,
          chain_name: meta.name,
          native_symbol: meta.symbol,
          treasury_address: treasuryRaw || "(not configured)",
          is_placeholder_or_empty: true,
          native_balance: null,
          low_rent_warning: false,
          router_address: routerRaw || null,
          router_status: "DIRECT_P2P_FALLBACK",
          router_bytecode_bytes: 0,
          rpc_ok: false,
          error: "Invalid EVM treasury address",
        };
      }

      const normTreasury = normalizeAddress(treasuryRaw) as `0x${string}`;
      const hasRouterAddr = Boolean(routerRaw && isValidEvmAddress(routerRaw));
      const normRouter = hasRouterAddr
        ? (normalizeAddress(routerRaw) as `0x${string}`)
        : null;

      try {
        const res = await withRpcFailover(meta.key, async (client) => {
          const [balWei, codeHex] = await Promise.all([
            client.getBalance({ address: normTreasury }),
            normRouter
              ? client.getCode({ address: normRouter })
              : Promise.resolve(undefined),
          ]);
          return { balWei, codeHex };
        });

        const formattedBal = Number(formatEther(res.balWei)).toFixed(6);
        let routerStatus: ChainWalletInspectionResult["router_status"] =
          "DIRECT_P2P_FALLBACK";
        let codeBytes = 0;

        if (normRouter) {
          if (res.codeHex && res.codeHex !== "0x" && res.codeHex.length > 2) {
            routerStatus = "DEPLOYED";
            codeBytes = Math.floor((res.codeHex.length - 2) / 2);
          } else {
            routerStatus = "NOT_DEPLOYED";
          }
        }

        // What the contract itself says. This, not the admin setting, is what
        // a router payment is charged and where the fee goes.
        const onChain =
          normRouter && routerStatus === "DEPLOYED"
            ? await readRouterOnChainConfig(meta.key, normRouter, {
                bypassCache: true,
              })
            : null;
        const mismatches: string[] = [];
        if (onChain) {
          if (
            !runtime.promoZeroFee &&
            onChain.feeBps !== runtime.platformFeeBps
          ) {
            mismatches.push(
              `Contract charges ${onChain.feeBps} bps; the admin fee setting is ${runtime.platformFeeBps} bps. Router payments use the contract value.`
            );
          }
          if (onChain.treasuryWallet.toLowerCase() !== normTreasury.toLowerCase()) {
            mismatches.push(
              `Contract sends fees to ${onChain.treasuryWallet}, not to the treasury configured here.`
            );
          }
        } else if (normRouter && routerStatus === "DEPLOYED") {
          mismatches.push(
            "The address has bytecode but did not answer as a PayvifyRouter (feeBps / treasuryWallet / owner)."
          );
        }

        return {
          chain_key: meta.key,
          chain_name: meta.name,
          native_symbol: meta.symbol,
          treasury_address: normTreasury,
          is_placeholder_or_empty: isPlaceholder,
          native_balance: formattedBal,
          low_rent_warning: false,
          router_address: normRouter,
          router_status: routerStatus,
          router_bytecode_bytes: codeBytes,
          rpc_ok: true,
          error: null,
          router_onchain_fee_bps: onChain ? onChain.feeBps : null,
          router_onchain_treasury: onChain ? onChain.treasuryWallet : null,
          router_onchain_owner: onChain ? onChain.owner : null,
          router_onchain_version: onChain ? onChain.version : null,
          router_config_mismatches: mismatches,
        };
      } catch (err) {
        return {
          chain_key: meta.key,
          chain_name: meta.name,
          native_symbol: meta.symbol,
          treasury_address: normTreasury,
          is_placeholder_or_empty: isPlaceholder,
          native_balance: null,
          low_rent_warning: false,
          router_address: normRouter,
          router_status: normRouter ? "NOT_DEPLOYED" : "DIRECT_P2P_FALLBACK",
          router_bytecode_bytes: 0,
          rpc_ok: false,
          error: err instanceof Error ? err.message.slice(0, 160) : "RPC failed",
        };
      }
    })
  );

  const solanaInspectionPromise = (async (): Promise<ChainWalletInspectionResult> => {
    const solAddr = (runtime.treasuries.solana || "").trim();
    if (!solAddr || !isValidSolanaAddress(solAddr)) {
      return {
        chain_key: "solana",
        chain_name: "Solana Mainnet",
        native_symbol: "SOL",
        treasury_address: solAddr || "(empty — direct merchant mode)",
        is_placeholder_or_empty: true,
        native_balance: null,
        low_rent_warning: false,
        router_address: null,
        router_status: "NATIVE_NON_EVM",
        router_bytecode_bytes: 0,
        rpc_ok: true,
        error: null,
      };
    }

    try {
      const lamports = await withEndpointUrlFailover(
        "solana",
        async (endpointUrl, signal) => {
          const r = await fetch(endpointUrl, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "getBalance",
              params: [solAddr, { commitment: "confirmed" }],
            }),
            signal,
          });
          if (!r.ok) throw new Error(`Solana HTTP ${r.status}`);
          const json = (await r.json()) as {
            result?: { value?: number };
            error?: { message?: string };
          };
          if (json.error || typeof json.result?.value !== "number") {
            throw new Error(json.error?.message || "Invalid getBalance response");
          }
          return json.result.value;
        }
      );

      const solNum = lamports / 1e9;
      return {
        chain_key: "solana",
        chain_name: "Solana Mainnet",
        native_symbol: "SOL",
        treasury_address: solAddr,
        is_placeholder_or_empty: false,
        native_balance: solNum.toFixed(6),
        // The treasury only has to exist on-chain to receive SOL fees of any
        // size. SOL for paying transactions belongs in the gas wallet.
        low_rent_warning: solNum < 0.00089088,
        router_address: null,
        router_status: "NATIVE_NON_EVM",
        router_bytecode_bytes: 0,
        rpc_ok: true,
        error: null,
      };
    } catch (err) {
      return {
        chain_key: "solana",
        chain_name: "Solana Mainnet",
        native_symbol: "SOL",
        treasury_address: solAddr,
        is_placeholder_or_empty: false,
        native_balance: null,
        low_rent_warning: false,
        router_address: null,
        router_status: "NATIVE_NON_EVM",
        router_bytecode_bytes: 0,
        rpc_ok: false,
        error: err instanceof Error ? err.message.slice(0, 160) : "Solana RPC error",
      };
    }
  })();

  const bitcoinInspectionPromise = (async (): Promise<ChainWalletInspectionResult> => {
    const btcAddr = (runtime.treasuries.bitcoin || "").trim();
    if (!btcAddr || !isValidBitcoinAddress(btcAddr)) {
      return {
        chain_key: "bitcoin",
        chain_name: "Bitcoin Mainnet",
        native_symbol: "BTC",
        treasury_address: btcAddr || "(empty — direct merchant UTXO mode)",
        is_placeholder_or_empty: true,
        native_balance: null,
        low_rent_warning: false,
        router_address: null,
        router_status: "NATIVE_NON_EVM",
        router_bytecode_bytes: 0,
        rpc_ok: true,
        error: null,
      };
    }

    try {
      const sats = await withEndpointUrlFailover(
        "bitcoin",
        async (baseApi, signal) => {
          const r = await fetch(
            `${baseApi.replace(/\/$/, "")}/address/${encodeURIComponent(btcAddr)}`,
            {
              headers: { Accept: "application/json" },
              signal,
            }
          );
          if (!r.ok) throw new Error(`Bitcoin Esplora HTTP ${r.status}`);
          const json = (await r.json()) as {
            chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number };
          };
          const funded = Number(json.chain_stats?.funded_txo_sum ?? 0);
          const spent = Number(json.chain_stats?.spent_txo_sum ?? 0);
          return Math.max(0, funded - spent);
        }
      );

      const btcNum = sats / 1e8;
      return {
        chain_key: "bitcoin",
        chain_name: "Bitcoin Mainnet",
        native_symbol: "BTC",
        treasury_address: btcAddr,
        is_placeholder_or_empty: false,
        native_balance: btcNum.toFixed(8),
        low_rent_warning: false,
        router_address: null,
        router_status: "NATIVE_NON_EVM",
        router_bytecode_bytes: 0,
        rpc_ok: true,
        error: null,
      };
    } catch (err) {
      return {
        chain_key: "bitcoin",
        chain_name: "Bitcoin Mainnet",
        native_symbol: "BTC",
        treasury_address: btcAddr,
        is_placeholder_or_empty: false,
        native_balance: null,
        low_rent_warning: false,
        router_address: null,
        router_status: "NATIVE_NON_EVM",
        router_bytecode_bytes: 0,
        rpc_ok: false,
        error:
          err instanceof Error ? err.message.slice(0, 160) : "Esplora error",
      };
    }
  })();

  const [evmResults, solResult, btcResult, deployerGas] = await Promise.all([
    evmInspectionsPromise,
    solanaInspectionPromise,
    bitcoinInspectionPromise,
    deployerGasPromise,
  ]);

  const chains = [...evmResults, solResult, btcResult];
  const warnings = detectTreasuryWarnings({
    treasury_base: runtime.treasuries.base,
    treasury_polygon: runtime.treasuries.polygon,
    treasury_arbitrum: runtime.treasuries.arbitrum,
    treasury_bsc: runtime.treasuries.bsc,
    treasury_solana_address: runtime.treasuries.solana,
    treasury_bitcoin_address: runtime.treasuries.bitcoin,
  });

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "INSPECT_WALLETS_ONCHAIN",
    target: "wallets_and_routers",
    details: {
      inspected_chains: chains.length,
      deployed_routers: chains.filter((c) => c.router_status === "DEPLOYED")
        .length,
      deployer_address: deployerGas.deployer_address,
      deployer_ready_chains: deployerGas.chains.filter(
        (c) => c.ready_for_deploy
      ).length,
      has_warnings: warnings.hasWarnings,
    },
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json({
    inspected_at: new Date().toISOString(),
    warnings,
    chains,
    deployer_gas: deployerGas,
  });
}
