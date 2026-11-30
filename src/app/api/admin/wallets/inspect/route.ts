import { NextResponse } from "next/server";
import { formatEther, formatUnits } from "viem";
import { checkRateLimit, logAdminAudit } from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import {
  TRON_USDT_CONTRACT,
  isValidDogecoinAddress,
  isValidLitecoinAddress,
  isValidTronAddress,
} from "@/lib/chain-constants";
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
    | "bitcoin"
    | "litecoin"
    | "dogecoin"
    | "tron";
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
  /** Token balances held by the fee wallet (USDT on TRON); balance null when it could not be read. */
  token_balances?: Array<{ symbol: string; balance: string | null }>;
  /** A plain-words remark about the wallet (an account not activated yet, for instance). */
  note?: string | null;
}

/** Each external balance read gets this long in total, failover included. */
const BALANCE_READ_TIMEOUT_MS = 10_000;

/** Resolves to the value or rejects with "timed out" after `ms`. */
async function withTimeLimit<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${what} timed out after ${Math.round(ms / 1000)} s`)), ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function couldNotRead(err: unknown, fallback: string): string {
  const reason = err instanceof Error ? err.message : fallback;
  // Never echo a URL (a provider key can sit in it).
  return `Could not read: ${reason.replace(/https?:\/\/\S+/gi, "[endpoint]").slice(0, 150)}`;
}

/** A decimal coin amount from an API ("12.34000000"), checked and kept as text. */
function cleanDecimal(raw: unknown): string | null {
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  return /^\d+(\.\d+)?$/.test(text) ? text : null;
}

function emptyNonEvmRow(
  key: "litecoin" | "dogecoin" | "tron",
  name: string,
  symbol: string,
  address: string,
  emptyLabel: string
): ChainWalletInspectionResult {
  return {
    chain_key: key,
    chain_name: name,
    native_symbol: symbol,
    treasury_address: address || emptyLabel,
    is_placeholder_or_empty: true,
    native_balance: null,
    low_rent_warning: false,
    router_address: null,
    router_status: "NATIVE_NON_EVM",
    router_bytecode_bytes: 0,
    rpc_ok: true,
    error: address ? "Not a valid address for this network" : null,
  };
}

/** Litecoin fee wallet balance through the Esplora API (admin endpoints first, then litecoinspace.org). */
async function inspectLitecoinTreasury(address: string): Promise<ChainWalletInspectionResult> {
  if (!address || !isValidLitecoinAddress(address)) {
    return emptyNonEvmRow("litecoin", "Litecoin Mainnet", "LTC", address, "(not set: fees go on the fee balance)");
  }
  const base: ChainWalletInspectionResult = {
    chain_key: "litecoin",
    chain_name: "Litecoin Mainnet",
    native_symbol: "LTC",
    treasury_address: address,
    is_placeholder_or_empty: false,
    native_balance: null,
    low_rent_warning: false,
    router_address: null,
    router_status: "NATIVE_NON_EVM",
    router_bytecode_bytes: 0,
    rpc_ok: false,
    error: null,
  };
  try {
    const litoshi = await withTimeLimit(
      withEndpointUrlFailover("litecoin", async (baseApi, signal) => {
        const r = await fetch(`${baseApi.replace(/\/$/, "")}/address/${encodeURIComponent(address)}`, {
          headers: { Accept: "application/json" },
          signal,
        });
        if (!r.ok) throw new Error(`Litecoin Esplora HTTP ${r.status}`);
        const json = (await r.json()) as {
          chain_stats?: { funded_txo_sum?: number; spent_txo_sum?: number };
        };
        if (!json.chain_stats) throw new Error("Unexpected Litecoin Esplora answer");
        const funded = BigInt(Math.trunc(Number(json.chain_stats.funded_txo_sum ?? 0)));
        const spent = BigInt(Math.trunc(Number(json.chain_stats.spent_txo_sum ?? 0)));
        return funded > spent ? funded - spent : 0n;
      }),
      BALANCE_READ_TIMEOUT_MS,
      "Litecoin balance"
    );
    return { ...base, native_balance: formatUnits(litoshi, 8), rpc_ok: true };
  } catch (err) {
    return { ...base, error: couldNotRead(err, "Litecoin API error") };
  }
}

/** Dogecoin fee wallet balance through the API the verifier uses (dogechain.com v3 by default). */
async function inspectDogecoinTreasury(address: string): Promise<ChainWalletInspectionResult> {
  if (!address || !isValidDogecoinAddress(address)) {
    return emptyNonEvmRow("dogecoin", "Dogecoin Mainnet", "DOGE", address, "(not set: fees go on the fee balance)");
  }
  const base: ChainWalletInspectionResult = {
    chain_key: "dogecoin",
    chain_name: "Dogecoin Mainnet",
    native_symbol: "DOGE",
    treasury_address: address,
    is_placeholder_or_empty: false,
    native_balance: null,
    low_rent_warning: false,
    router_address: null,
    router_status: "NATIVE_NON_EVM",
    router_bytecode_bytes: 0,
    rpc_ok: false,
    error: null,
  };
  try {
    const summary = await withTimeLimit(
      withEndpointUrlFailover("dogecoin", async (baseApi, signal) => {
        const r = await fetch(`${baseApi.replace(/\/$/, "")}/address/${encodeURIComponent(address)}?page=1`, {
          headers: { Accept: "application/json" },
          signal,
        });
        // An address that never received anything is unknown to the API: its balance is 0.
        if (r.status === 404) return { confirmed: "0", unconfirmed: "0" };
        if (!r.ok) throw new Error(`Dogecoin API HTTP ${r.status}`);
        const json = (await r.json()) as {
          data?: { summary?: { confirmed_balance?: unknown; unconfirmed_balance?: unknown } };
        };
        const confirmed = cleanDecimal(json.data?.summary?.confirmed_balance);
        if (confirmed === null) throw new Error("Unexpected Dogecoin API answer");
        return { confirmed, unconfirmed: cleanDecimal(json.data?.summary?.unconfirmed_balance) ?? "0" };
      }),
      BALANCE_READ_TIMEOUT_MS,
      "Dogecoin balance"
    );
    const pending = Number(summary.unconfirmed);
    return {
      ...base,
      native_balance: summary.confirmed,
      rpc_ok: true,
      note: Number.isFinite(pending) && pending !== 0 ? `${summary.unconfirmed} DOGE not confirmed yet` : null,
    };
  } catch (err) {
    return { ...base, error: couldNotRead(err, "Dogecoin API error") };
  }
}

const TRONGRID_ACCOUNTS_URL = "https://api.trongrid.io/v1/accounts";

/** TRON fee wallet TRX and USDT (TRC-20) balances from TronGrid. */
async function inspectTronTreasury(address: string, trongridApiKey: string): Promise<ChainWalletInspectionResult> {
  if (!address || !isValidTronAddress(address)) {
    return {
      ...emptyNonEvmRow(
        "tron",
        "TRON Mainnet",
        "TRX",
        address,
        "(not set: fee-balance payments in USDT on TRON are not possible)"
      ),
      token_balances: [{ symbol: "USDT", balance: null }],
    };
  }
  const base: ChainWalletInspectionResult = {
    chain_key: "tron",
    chain_name: "TRON Mainnet",
    native_symbol: "TRX",
    treasury_address: address,
    is_placeholder_or_empty: false,
    native_balance: null,
    low_rent_warning: false,
    router_address: null,
    router_status: "NATIVE_NON_EVM",
    router_bytecode_bytes: 0,
    rpc_ok: false,
    error: null,
    token_balances: [{ symbol: "USDT", balance: null }],
  };
  try {
    const headers: Record<string, string> = { Accept: "application/json" };
    // The key raises TronGrid's rate limit; it is sent only to TronGrid and never returned.
    if (trongridApiKey) headers["TRON-PRO-API-KEY"] = trongridApiKey;
    const r = await fetch(`${TRONGRID_ACCOUNTS_URL}/${encodeURIComponent(address)}`, {
      headers,
      signal: AbortSignal.timeout(BALANCE_READ_TIMEOUT_MS),
    });
    if (!r.ok) throw new Error(`TronGrid HTTP ${r.status}`);
    const json = (await r.json()) as {
      success?: boolean;
      data?: Array<{ balance?: number | string; trc20?: Array<Record<string, string>> }>;
    };
    if (json.success === false || !Array.isArray(json.data)) throw new Error("Unexpected TronGrid answer");
    const account = json.data[0];
    if (!account) {
      return {
        ...base,
        native_balance: "0",
        rpc_ok: true,
        token_balances: [{ symbol: "USDT", balance: "0" }],
        note: "Not activated on TRON yet: the account appears on-chain with its first incoming transfer.",
      };
    }
    const sun = BigInt(String(account.balance ?? "0").replace(/\D/g, "") || "0");
    let usdtUnits = 0n;
    for (const entry of account.trc20 ?? []) {
      const raw = entry?.[TRON_USDT_CONTRACT];
      if (typeof raw === "string" && /^\d+$/.test(raw)) usdtUnits = BigInt(raw);
    }
    return {
      ...base,
      native_balance: formatUnits(sun, 6),
      rpc_ok: true,
      token_balances: [{ symbol: "USDT", balance: formatUnits(usdtUnits, 6) }],
    };
  } catch (err) {
    const timedOut = err instanceof Error && (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      ...base,
      error: timedOut
        ? `Could not read: TronGrid did not answer within ${BALANCE_READ_TIMEOUT_MS / 1000} s`
        : couldNotRead(err, "TronGrid error"),
    };
  }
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

/**
 * GET: only the gas / deployer wallet balances (the cards on the Wallets
 * tab), loaded when the tab is opened instead of on every admin page load.
 */
export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  const limit = await checkRateLimit(`admin_wallets_gas:${guard.auth.user.id}`, 30, 60_000);
  if (!limit.allowed) {
    return NextResponse.json({ error: "Too many balance checks. Wait a minute and try again." }, { status: 429 });
  }
  const deployerGas = await inspectDeployerGasBalances();
  return NextResponse.json({ deployer_gas: deployerGas });
}

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  // Every inspection asks RPC endpoints and public APIs on ten networks.
  const limit = await checkRateLimit(`admin_wallets_inspect:${guard.auth.user.id}`, 12, 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Too many live inspections. Wait a minute and try again." },
      { status: 429 }
    );
  }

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
          error: couldNotRead(err, "RPC failed"),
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
      const lamports = await withTimeLimit(withEndpointUrlFailover(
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
      ), BALANCE_READ_TIMEOUT_MS, "Solana balance");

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
        error: couldNotRead(err, "Solana RPC error"),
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
      const sats = await withTimeLimit(withEndpointUrlFailover(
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
      ), BALANCE_READ_TIMEOUT_MS, "Bitcoin balance");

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
        error: couldNotRead(err, "Esplora error"),
      };
    }
  })();

  const [evmResults, solResult, btcResult, ltcResult, dogeResult, tronResult, deployerGas] =
    await Promise.all([
      evmInspectionsPromise,
      solanaInspectionPromise,
      bitcoinInspectionPromise,
      inspectLitecoinTreasury((runtime.treasuries.litecoin || "").trim()),
      inspectDogecoinTreasury((runtime.treasuries.dogecoin || "").trim()),
      inspectTronTreasury((runtime.treasuries.tron || "").trim(), runtime.trongridApiKey || ""),
      deployerGasPromise,
    ]);

  const chains = [...evmResults, solResult, btcResult, ltcResult, dogeResult, tronResult];
  const warnings = detectTreasuryWarnings({
    treasury_base: runtime.treasuries.base,
    treasury_polygon: runtime.treasuries.polygon,
    treasury_arbitrum: runtime.treasuries.arbitrum,
    treasury_bsc: runtime.treasuries.bsc,
    treasury_solana_address: runtime.treasuries.solana,
    treasury_bitcoin_address: runtime.treasuries.bitcoin,
    treasury_litecoin_address: runtime.treasuries.litecoin,
    treasury_dogecoin_address: runtime.treasuries.dogecoin,
    treasury_tron_address: runtime.treasuries.tron,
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
      unreadable_chains: chains.filter((c) => !c.rpc_ok).map((c) => c.chain_key),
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
