import { parseAbi, type Address } from "viem";
import { isValidEvmAddress, type EvmNetworkKey } from "./chain-constants";
import { withRpcFailover } from "./rpc-manager";

/**
 * Reads the settings that actually govern a PayvifyRouter payment.
 *
 * The router contract holds its own fee rate and treasury address, changeable
 * only by the contract owner's wallet. The values in the admin panel are a copy
 * kept for display and for the non-EVM chains; they do not reach the contract.
 * Reading the contract is the only way to know what a router payment will do.
 */

const ROUTER_READ_ABI = parseAbi([
  "function feeBps() view returns (uint256)",
  "function treasuryWallet() view returns (address)",
  "function owner() view returns (address)",
  "function VERSION() view returns (string)",
]);

export interface RouterOnChainConfig {
  feeBps: number;
  treasuryWallet: string;
  owner: string;
  /**
   * Contract version. The first deployment has no `VERSION()` and reports "1".
   * Version 1 can have an invoice blocked by a third party and cannot return
   * tokens sent to it by mistake; version 2 fixes both.
   */
  version: string;
}

const ROUTER_CONFIG_TTL_MS = 60_000;

declare global {
  // eslint-disable-next-line no-var
  var __payvifyRouterConfigCache:
    | Map<string, { fetchedAt: number; config: RouterOnChainConfig }>
    | undefined;
}

function getCache() {
  if (!globalThis.__payvifyRouterConfigCache) {
    globalThis.__payvifyRouterConfigCache = new Map();
  }
  return globalThis.__payvifyRouterConfigCache;
}

/**
 * Returns the router's on-chain fee, treasury, owner and version, or null when the
 * address is not a readable PayvifyRouter (no contract there, wrong contract,
 * or every RPC endpoint failed).
 */
export async function readRouterOnChainConfig(
  network: EvmNetworkKey,
  routerAddress: string,
  options?: { bypassCache?: boolean }
): Promise<RouterOnChainConfig | null> {
  const address = (routerAddress || "").trim();
  if (!isValidEvmAddress(address)) return null;

  const cacheKey = `${network}:${address.toLowerCase()}`;
  const cache = getCache();
  const cached = cache.get(cacheKey);
  if (
    !options?.bypassCache &&
    cached &&
    Date.now() - cached.fetchedAt < ROUTER_CONFIG_TTL_MS
  ) {
    return cached.config;
  }

  try {
    const config = await withRpcFailover(network, async (client) => {
      const contract = { address: address as Address, abi: ROUTER_READ_ABI };
      const [feeBps, treasuryWallet, owner, version] = await Promise.all([
        client.readContract({ ...contract, functionName: "feeBps" }),
        client.readContract({ ...contract, functionName: "treasuryWallet" }),
        client.readContract({ ...contract, functionName: "owner" }),
        // Absent on the first deployment, where the call reverts.
        client
          .readContract({ ...contract, functionName: "VERSION" })
          .then((value) => String(value).slice(0, 8) || "1")
          .catch(() => "1"),
      ]);
      return {
        feeBps: Number(feeBps),
        treasuryWallet: String(treasuryWallet),
        owner: String(owner),
        version,
      };
    });

    // The contract caps the fee at 500 bps; anything else is not this contract.
    if (
      !Number.isInteger(config.feeBps) ||
      config.feeBps < 0 ||
      config.feeBps > 500
    ) {
      return null;
    }

    cache.set(cacheKey, { fetchedAt: Date.now(), config });
    return config;
  } catch {
    return null;
  }
}

const WHITELIST_ABI = parseAbi([
  "function whitelistedTokens(address) view returns (bool)",
]);

declare global {
  // eslint-disable-next-line no-var
  var __payvifyRouterWhitelistCache:
    | Map<string, { fetchedAt: number; allowed: boolean }>
    | undefined;
}

/**
 * Whether the router will move this token, read from the contract. Returns
 * null when the contract could not be read, so the caller can decline to rely
 * on the router rather than create an invoice that cannot be paid.
 */
export async function isTokenWhitelistedOnRouter(
  network: EvmNetworkKey,
  routerAddress: string,
  tokenAddress: string,
  options?: { bypassCache?: boolean }
): Promise<boolean | null> {
  const router = (routerAddress || "").trim();
  const token = (tokenAddress || "").trim();
  if (!isValidEvmAddress(router) || !isValidEvmAddress(token)) return null;

  const cache = (globalThis.__payvifyRouterWhitelistCache ||= new Map());
  const key = `${network}:${router.toLowerCase()}:${token.toLowerCase()}`;
  const cached = cache.get(key);
  if (
    !options?.bypassCache &&
    cached &&
    Date.now() - cached.fetchedAt < ROUTER_CONFIG_TTL_MS
  ) {
    return cached.allowed;
  }
  try {
    const allowed = await withRpcFailover(network, (client) =>
      client.readContract({
        address: router as Address,
        abi: WHITELIST_ABI,
        functionName: "whitelistedTokens",
        args: [token as Address],
      })
    );
    cache.set(key, { fetchedAt: Date.now(), allowed: Boolean(allowed) });
    return Boolean(allowed);
  } catch {
    return null;
  }
}

/** The router's fee as a percentage (50 bps -> 0.5), or null when unreadable. */
export async function getRouterOnChainFeePercent(
  network: EvmNetworkKey,
  routerAddress: string
): Promise<number | null> {
  const config = await readRouterOnChainConfig(network, routerAddress);
  return config ? config.feeBps / 100 : null;
}
