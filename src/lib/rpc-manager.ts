import { createPublicClient, http } from "viem";
import {
  execute,
  getEnabledChainKeysFromSettings,
  getSystemSettingsMap,
  maskRpcUrl,
  query,
  queryOne,
  type RpcEndpointRow,
} from "./db";
import { getRuntimeConfig, sendAdminTelegramAlert } from "./runtime-config";
import { deferTask } from "./defer";
import { decryptAesGcm } from "./security";
import {
  ALL_SUPPORTED_NETWORKS,
  SUPPORTED_EVM_NETWORKS,
  isEvmNetwork,
  type EvmNetworkKey,
  type NetworkKey,
} from "./chain-constants";

const RPC_ATTEMPT_TIMEOUT_MS = 4500;
const POOL_CACHE_TTL_MS = 30_000;

export interface ResolvedRpcCandidate {
  id: string | null;
  label: string;
  url: string;
  priority: number;
  failureCount: number;
  inCooldown: boolean;
}

interface PoolCacheEntry {
  expiresAt: number;
  candidates: ResolvedRpcCandidate[];
}

declare global {
  // eslint-disable-next-line no-var
  var __payvifyRpcPoolCache: Map<NetworkKey, PoolCacheEntry> | undefined;
}

function getPoolCache(): Map<NetworkKey, PoolCacheEntry> {
  if (!globalThis.__payvifyRpcPoolCache) {
    globalThis.__payvifyRpcPoolCache = new Map();
  }
  return globalThis.__payvifyRpcPoolCache;
}

export function invalidateRpcPoolCache(chainKey?: NetworkKey): void {
  const cache = getPoolCache();
  if (chainKey) {
    cache.delete(chainKey);
  } else {
    cache.clear();
  }
}

/** Chains reached through a REST API (paths appended to the URL), not JSON-RPC. */
function isRestApiChain(chainKey: NetworkKey): boolean {
  return chainKey === "bitcoin" || chainKey === "litecoin" || chainKey === "dogecoin" || chainKey === "tron";
}

const ENV_RPC_KEYS: Record<NetworkKey, string[]> = {
  base: ["BASE_RPC_URL", "RPC_BASE_MAINNET"],
  polygon: ["POLYGON_RPC_URL", "RPC_POLYGON_MAINNET"],
  arbitrum: ["ARBITRUM_RPC_URL", "RPC_ARBITRUM_MAINNET"],
  bsc: ["BSC_RPC_URL", "RPC_BSC_MAINNET"],
  solana: ["SOLANA_RPC_URL", "RPC_SOLANA_MAINNET"],
  bitcoin: ["BITCOIN_API_URL", "ESPLORA_API_URL"],
  litecoin: ["LITECOIN_API_URL"],
  dogecoin: ["DOGECOIN_API_URL"],
  tron: ["TRON_API_URL"],
  base_sepolia: ["BASE_SEPOLIA_RPC_URL", "RPC_BASE_SEPOLIA"],
};

export const PUBLIC_FALLBACK_URLS: Record<NetworkKey, string[]> = {
  base: ["https://mainnet.base.org", "https://base-rpc.publicnode.com"],
  polygon: [
    "https://polygon-bor-rpc.publicnode.com",
    "https://polygon.drpc.org",
  ],
  arbitrum: [
    "https://arb1.arbitrum.io/rpc",
    "https://arbitrum-one-rpc.publicnode.com",
  ],
  bsc: [
    "https://bsc-dataseed.binance.org",
    "https://bsc-rpc.publicnode.com",
  ],
  solana: [
    "https://api.mainnet-beta.solana.com",
    "https://solana-rpc.publicnode.com",
  ],
  bitcoin: ["https://mempool.space/api", "https://blockstream.info/api"],
  // Free public APIs, no key needed (tested 2026-11-29): Litecoin Space runs
  // the same Esplora API as mempool.space; dogechain.com allows 120 requests
  // a minute; PublicNode serves TRON's wallet and walletsolidity APIs.
  litecoin: ["https://litecoinspace.org/api"],
  dogecoin: ["https://dogechain.com/api/v3"],
  tron: ["https://tron-rpc.publicnode.com", "https://api.trongrid.io"],
  base_sepolia: [
    "https://sepolia.base.org",
    "https://base-sepolia-rpc.publicnode.com",
  ],
};

function decodeSettingUrl(raw: string | undefined): string {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) {
    return trimmed;
  }
  try {
    const dec = decryptAesGcm(trimmed).trim();
    if (dec.startsWith("http://") || dec.startsWith("https://")) {
      return dec;
    }
  } catch {
    // Ignore undecryptable placeholder
  }
  return "";
}

/**
 * Strips raw URLs, query parameters, and API key tokens from error messages
 * before persisting `last_error` in PostgreSQL or returning diagnostics.
 */
export function sanitizeRpcErrorMessage(
  err: unknown,
  rawUrl?: string
): string {
  let msg =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "RPC request failed";

  if (rawUrl) {
    msg = msg.split(rawUrl).join(maskRpcUrl(rawUrl));
  }

  msg = msg.replace(/https?:\/\/[^\s"')]+/gi, (matched) =>
    maskRpcUrl(matched)
  );
  msg = msg.replace(/\s+/g, " ").trim();
  return msg.slice(0, 280);
}

function isAuthOrQuotaExhaustedError(errorMsg: string): boolean {
  return /\b(401|403|unauthorized|forbidden|invalid api key|project id|quota exceeded|plan limit|monthly limit)\b/i.test(
    errorMsg
  );
}

function computeCooldownMinutes(
  nextFailureCount: number,
  errorMsg: string
): number {
  if (isAuthOrQuotaExhaustedError(errorMsg)) {
    return 60;
  }
  if (nextFailureCount <= 1) return 5;
  if (nextFailureCount === 2) return 15;
  return 60;
}

export async function loadCandidatesForChain(
  chainKey: NetworkKey
): Promise<ResolvedRpcCandidate[]> {
  const cache = getPoolCache();
  const now = Date.now();
  const cached = cache.get(chainKey);
  if (cached && cached.expiresAt > now) {
    return cached.candidates;
  }

  const rows = await query<RpcEndpointRow>(
    `SELECT * FROM rpc_endpoints
     WHERE chain_key = $1 AND is_enabled = 1
     ORDER BY priority ASC, created_at ASC`,
    [chainKey]
  );

  const activeHealthyOrHalfOpen: ResolvedRpcCandidate[] = [];
  const coolingDown: ResolvedRpcCandidate[] = [];
  const seenUrls = new Set<string>();

  const sysMap = await getSystemSettingsMap();
  if (chainKey === "solana") {
    for (const [idx, key] of [
      "solana_rpc_primary",
      "solana_rpc_secondary",
      "solana_rpc_tertiary",
    ].entries()) {
      const resolved = decodeSettingUrl(sysMap[key]);
      if (resolved && !seenUrls.has(resolved.toLowerCase())) {
        seenUrls.add(resolved.toLowerCase());
        activeHealthyOrHalfOpen.push({
          id: null,
          label: `Admin Setting (${key})`,
          url: resolved,
          priority: idx + 1,
          failureCount: 0,
          inCooldown: false,
        });
      }
    }
  } else if (chainKey === "bitcoin") {
    for (const [idx, key] of [
      "bitcoin_api_primary",
      "bitcoin_api_secondary",
    ].entries()) {
      const resolved = decodeSettingUrl(sysMap[key]);
      if (resolved && !seenUrls.has(resolved.toLowerCase())) {
        seenUrls.add(resolved.toLowerCase());
        activeHealthyOrHalfOpen.push({
          id: null,
          label: `Bitcoin API (${key})`,
          url: resolved.replace(/\/$/, ""),
          priority: 100 + idx,
          failureCount: 0,
          inCooldown: false,
        });
      }
    }
  }

  for (const row of rows) {
    let decryptedUrl = "";
    try {
      decryptedUrl = decryptAesGcm(row.encrypted_url).trim();
    } catch {
      continue;
    }
    if (!decryptedUrl.startsWith("http")) continue;
    const cleanDecrypted =
      isRestApiChain(chainKey) ? decryptedUrl.replace(/\/$/, "") : decryptedUrl;

    if (seenUrls.has(cleanDecrypted.toLowerCase())) {
      const existingIdx = activeHealthyOrHalfOpen.findIndex(
        (c) =>
          c.id === null && c.url.toLowerCase() === cleanDecrypted.toLowerCase()
      );
      if (existingIdx !== -1) {
        activeHealthyOrHalfOpen.splice(existingIdx, 1);
      } else {
        continue;
      }
    }
    seenUrls.add(cleanDecrypted.toLowerCase());

    const cooldownActive =
      row.status === "cooldown" &&
      Boolean(row.cooldown_until) &&
      new Date(row.cooldown_until as string).getTime() > now;

    const candidate: ResolvedRpcCandidate = {
      id: row.id,
      label: row.label,
      url: cleanDecrypted,
      priority: Number(row.priority),
      failureCount: Number(row.failure_count),
      inCooldown: cooldownActive,
    };

    if (cooldownActive) {
      coolingDown.push(candidate);
    } else {
      activeHealthyOrHalfOpen.push(candidate);
    }
  }

  activeHealthyOrHalfOpen.sort((a, b) => a.priority - b.priority);

  const fallbacks: ResolvedRpcCandidate[] = [];

  for (const envKey of ENV_RPC_KEYS[chainKey] || []) {
    const val = process.env[envKey]?.trim();
    if (val && val.startsWith("http") && !seenUrls.has(val.toLowerCase())) {
      seenUrls.add(val.toLowerCase());
      fallbacks.push({
        id: null,
        label: `Env Fallback (${envKey})`,
        url: isRestApiChain(chainKey) ? val.replace(/\/$/, "") : val,
        priority: 900,
        failureCount: 0,
        inCooldown: false,
      });
    }
  }

  for (const pubUrl of PUBLIC_FALLBACK_URLS[chainKey] || []) {
    const cleanPub =
      isRestApiChain(chainKey) ? pubUrl.replace(/\/$/, "") : pubUrl;
    if (!seenUrls.has(cleanPub.toLowerCase())) {
      seenUrls.add(cleanPub.toLowerCase());
      fallbacks.push({
        id: null,
        label: "Public Network Fallback",
        url: cleanPub,
        priority: 999,
        failureCount: 0,
        inCooldown: false,
      });
    }
  }

  const ordered = [...activeHealthyOrHalfOpen, ...fallbacks, ...coolingDown];
  cache.set(chainKey, {
    expiresAt: now + POOL_CACHE_TTL_MS,
    candidates: ordered,
  });

  return ordered;
}

async function recordEndpointSuccess(
  endpointId: string,
  latencyMs: number,
  blockNumber?: bigint | null
): Promise<void> {
  const nowIso = new Date().toISOString();
  if (blockNumber !== undefined && blockNumber !== null) {
    await execute(
      `UPDATE rpc_endpoints
       SET status = 'healthy',
           failure_count = 0,
           cooldown_until = NULL,
           last_error = NULL,
           last_latency_ms = $1,
           last_block_number = $2,
           last_checked_at = $3,
           updated_at = $4
       WHERE id = $5`,
      [latencyMs, blockNumber.toString(), nowIso, nowIso, endpointId]
    );
  } else {
    await execute(
      `UPDATE rpc_endpoints
       SET status = 'healthy',
           failure_count = 0,
           cooldown_until = NULL,
           last_error = NULL,
           last_latency_ms = $1,
           last_checked_at = $2,
           updated_at = $3
       WHERE id = $4`,
      [latencyMs, nowIso, nowIso, endpointId]
    );
  }
}

async function recordEndpointFailure(
  chainKey: NetworkKey,
  endpointId: string,
  previousFailures: number,
  sanitizedError: string
): Promise<void> {
  const nextFailures = previousFailures + 1;
  const cooldownMins = computeCooldownMinutes(nextFailures, sanitizedError);
  const cooldownUntil = new Date(
    Date.now() + cooldownMins * 60_000
  ).toISOString();
  const nowIso = new Date().toISOString();

  await execute(
    `UPDATE rpc_endpoints
     SET status = 'cooldown',
         failure_count = $1,
         cooldown_until = $2,
         last_error = $3,
         last_checked_at = $4,
         updated_at = $5
     WHERE id = $6`,
    [nextFailures, cooldownUntil, sanitizedError, nowIso, nowIso, endpointId]
  );

  invalidateRpcPoolCache(chainKey);
  deferTask("alert-rpc-failover", () => sendAdminTelegramAlert("rpcFailover", [
    `Chain: ${chainKey}`,
    `Endpoint ID: ${endpointId}`,
    `Cooldown: ${cooldownMins} min (Failure #${nextFailures})`,
    `Reason: ${sanitizedError}`,
  ]));
}

function createTimedViemClient(chainKey: EvmNetworkKey, rpcUrl: string) {
  const net = SUPPORTED_EVM_NETWORKS[chainKey];
  return createPublicClient({
    chain: net.viemChain,
    transport: http(rpcUrl, {
      timeout: RPC_ATTEMPT_TIMEOUT_MS,
      retryCount: 0,
    }),
  });
}

async function runWithTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`RPC timeout after ${timeoutMs}ms`)),
          timeoutMs
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type ViemPublicClientInstance = ReturnType<typeof createTimedViemClient>;

/**
 * Executes an EVM read-only blockchain operation across the prioritized Multi-RPC Failover Pool.
 */
export async function withRpcFailover<T>(
  chainKey: EvmNetworkKey,
  operation: (client: ViemPublicClientInstance) => Promise<T>,
  options?: {
    /**
     * Return false for an error that says nothing about the endpoint's health
     * (a plan limit on one kind of query, for instance). The next endpoint is
     * still tried, but this one is not put on cooldown.
     */
    shouldPenalize?: (err: unknown) => boolean;
  }
): Promise<T> {
  const candidates = await loadCandidatesForChain(chainKey);
  if (candidates.length === 0) {
    throw new Error(`No RPC endpoints available for network ${chainKey}`);
  }

  let lastErr: unknown = null;

  for (const candidate of candidates) {
    const start = Date.now();
    const client = createTimedViemClient(chainKey, candidate.url);

    try {
      const result = await runWithTimeout(
        operation(client),
        RPC_ATTEMPT_TIMEOUT_MS
      );
      const elapsed = Math.max(1, Date.now() - start);
      if (candidate.id) {
        await recordEndpointSuccess(candidate.id, elapsed);
      }
      return result;
    } catch (err) {
      lastErr = err;
      if (candidate.id && (options?.shouldPenalize?.(err) ?? true)) {
        const safeErr = sanitizeRpcErrorMessage(err, candidate.url);
        await recordEndpointFailure(
          chainKey,
          candidate.id,
          candidate.failureCount,
          safeErr
        );
      }
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(`All RPC endpoints failed for network ${chainKey}`);
}

/**
 * Generic URL-based Multi-Provider Failover & Circuit-Breaker executor for Solana JSON-RPC
 * and Bitcoin Esplora REST providers.
 */
export async function withEndpointUrlFailover<T>(
  chainKey: NetworkKey,
  operation: (endpointUrl: string, signal: AbortSignal) => Promise<T>,
  timeoutMs = RPC_ATTEMPT_TIMEOUT_MS
): Promise<T> {
  const candidates = await loadCandidatesForChain(chainKey);
  if (candidates.length === 0) {
    throw new Error(`No endpoints available for network ${chainKey}`);
  }

  let lastErr: unknown = null;

  for (const candidate of candidates) {
    const start = Date.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const result = await operation(candidate.url, controller.signal);
      const elapsed = Math.max(1, Date.now() - start);
      if (candidate.id) {
        await recordEndpointSuccess(candidate.id, elapsed);
      }
      return result;
    } catch (err) {
      lastErr = err;
      if (candidate.id) {
        const safeErr = sanitizeRpcErrorMessage(err, candidate.url);
        await recordEndpointFailure(
          chainKey,
          candidate.id,
          candidate.failureCount,
          safeErr
        );
      }
    } finally {
      clearTimeout(timer);
    }
  }

  throw lastErr instanceof Error
    ? lastErr
    : new Error(`All endpoints failed for network ${chainKey}`);
}

export interface SafeAdminRpcEndpointView {
  id: string;
  chain_key: NetworkKey;
  label: string;
  masked_url: string;
  priority: number;
  is_enabled: boolean;
  status: "healthy" | "cooldown" | "failed";
  last_latency_ms: number | null;
  last_block_number: string | null;
  failure_count: number;
  last_error: string | null;
  cooldown_until: string | null;
  last_checked_at: string | null;
}

export async function listSafeAdminRpcEndpoints(): Promise<
  SafeAdminRpcEndpointView[]
> {
  const rows = await query<RpcEndpointRow>(
    "SELECT * FROM rpc_endpoints ORDER BY chain_key ASC, priority ASC, created_at ASC"
  );

  return rows.map((row) => {
    let masked = "https://****";
    try {
      masked = maskRpcUrl(decryptAesGcm(row.encrypted_url));
    } catch {
      masked = "https://**** (decryption error)";
    }

    return {
      id: row.id,
      chain_key: row.chain_key,
      label: row.label,
      masked_url: masked,
      priority: Number(row.priority),
      is_enabled: Number(row.is_enabled) === 1,
      status: row.status,
      last_latency_ms:
        row.last_latency_ms !== null ? Number(row.last_latency_ms) : null,
      last_block_number: row.last_block_number,
      failure_count: Number(row.failure_count),
      last_error: row.last_error,
      cooldown_until: row.cooldown_until,
      last_checked_at: row.last_checked_at,
    };
  });
}

/** Hosts that take the TronGrid API key. It is never sent anywhere else. */
export function isTronGridUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === "trongrid.io" || host.endsWith(".trongrid.io");
  } catch {
    return false;
  }
}

/**
 * Request headers for a TRON API call: `base`, plus the `TRON-PRO-API-KEY`
 * header when a TronGrid key is configured and the URL is TronGrid's. With a
 * key TronGrid allows far more than its keyless rate (about one request a
 * second).
 */
export function tronApiHeaders(
  url: string,
  apiKey: string | null | undefined,
  base: Record<string, string> = {}
): Record<string, string> {
  const headers: Record<string, string> = { ...base };
  const key = (apiKey || "").trim();
  if (key && isTronGridUrl(url)) headers["TRON-PRO-API-KEY"] = key;
  return headers;
}

/** The TronGrid key (vault, else env TRONGRID_API_KEY), or "" when none is set. */
export async function getTronGridApiKey(): Promise<string> {
  try {
    return ((await getRuntimeConfig()).trongridApiKey || "").trim();
  } catch {
    return (process.env.TRONGRID_API_KEY || "").trim();
  }
}

/**
 * The chain tip height in an API's answer, for the REST chains: Esplora
 * (Bitcoin, Litecoin: `/blocks/tip/height`, plain text), dogechain.com
 * (`/network`: `data.info.block_count`) and TRON (`/wallet/getnowblock`:
 * `block_header.raw_data.number`). Throws when it is missing or not a
 * positive whole number.
 */
export function parseTipHeightResponse(chainKey: NetworkKey, body: unknown): bigint {
  let raw: unknown = body;
  if (chainKey === "dogecoin") {
    raw = (body as { data?: { info?: { block_count?: unknown } } } | null)?.data?.info?.block_count;
  } else if (chainKey === "tron") {
    raw = (body as { block_header?: { raw_data?: { number?: unknown } } } | null)?.block_header
      ?.raw_data?.number;
  }
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!/^\d+$/.test(text) || BigInt(text) <= 0n) {
    throw new Error(`Invalid ${chainKey} tip height response`);
  }
  return BigInt(text);
}

async function probeChainTipHeight(
  chainKey: NetworkKey,
  rawUrl: string
): Promise<bigint> {
  if (isEvmNetwork(chainKey)) {
    const client = createTimedViemClient(chainKey, rawUrl);
    return await runWithTimeout(client.getBlockNumber(), RPC_ATTEMPT_TIMEOUT_MS);
  }

  const base = rawUrl.replace(/\/$/, "");

  if (chainKey === "dogecoin") {
    const res = await fetch(`${base}/network`, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(RPC_ATTEMPT_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Dogecoin API HTTP ${res.status}`);
    }
    return parseTipHeightResponse("dogecoin", await res.json());
  }

  if (chainKey === "tron") {
    const url = `${base}/wallet/getnowblock`;
    const res = await fetch(url, {
      method: "POST",
      headers: tronApiHeaders(url, await getTronGridApiKey(), {
        "Content-Type": "application/json",
        Accept: "application/json",
      }),
      body: "{}",
      signal: AbortSignal.timeout(RPC_ATTEMPT_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`TRON API HTTP ${res.status}`);
    }
    return parseTipHeightResponse("tron", await res.json());
  }

  if (chainKey === "solana") {
    const res = await fetch(rawUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "getSlot",
        params: [{ commitment: "confirmed" }],
      }),
      signal: AbortSignal.timeout(RPC_ATTEMPT_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`Solana RPC HTTP ${res.status}`);
    }
    const json = (await res.json()) as {
      result?: number;
      error?: { message?: string };
    };
    if (json.error || typeof json.result !== "number") {
      throw new Error(json.error?.message || "Invalid getSlot response");
    }
    return BigInt(json.result);
  }

  // Bitcoin and Litecoin: Esplora.
  const res = await fetch(`${base}/blocks/tip/height`, {
    method: "GET",
    headers: { Accept: "text/plain, application/json" },
    signal: AbortSignal.timeout(RPC_ATTEMPT_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`${chainKey === "litecoin" ? "Litecoin" : "Bitcoin"} Esplora HTTP ${res.status}`);
  }
  return parseTipHeightResponse(chainKey, await res.text());
}

export async function testSingleRpcEndpoint(endpointId: string): Promise<{
  id: string;
  chain_key: NetworkKey;
  label: string;
  ok: boolean;
  status: "healthy" | "cooldown" | "failed";
  latency_ms: number | null;
  block_number: string | null;
  error: string | null;
}> {
  const row = await queryOne<RpcEndpointRow>(
    "SELECT * FROM rpc_endpoints WHERE id = $1",
    [endpointId]
  );

  if (!row) {
    throw new Error("RPC endpoint not found.");
  }

  let decryptedUrl = "";
  try {
    decryptedUrl = decryptAesGcm(row.encrypted_url).trim();
  } catch {
    return {
      id: row.id,
      chain_key: row.chain_key,
      label: row.label,
      ok: false,
      status: "failed",
      latency_ms: null,
      block_number: null,
      error: "Stored URL ciphertext could not be decrypted.",
    };
  }

  const start = Date.now();

  try {
    const blockNum = await probeChainTipHeight(row.chain_key, decryptedUrl);
    const latency = Math.max(1, Date.now() - start);
    await recordEndpointSuccess(row.id, latency, blockNum);
    invalidateRpcPoolCache(row.chain_key);

    return {
      id: row.id,
      chain_key: row.chain_key,
      label: row.label,
      ok: true,
      status: "healthy",
      latency_ms: latency,
      block_number: blockNum.toString(),
      error: null,
    };
  } catch (err) {
    const safeErr = sanitizeRpcErrorMessage(err, decryptedUrl);
    await recordEndpointFailure(
      row.chain_key,
      row.id,
      Number(row.failure_count),
      safeErr
    );

    return {
      id: row.id,
      chain_key: row.chain_key,
      label: row.label,
      ok: false,
      status: "cooldown",
      latency_ms: null,
      block_number: null,
      error: safeErr,
    };
  }
}

export async function testAllRpcEndpoints(chainFilter?: NetworkKey) {
  const rows = await (chainFilter
    ? query<{ id: string }>(
        "SELECT id FROM rpc_endpoints WHERE chain_key = $1 ORDER BY priority ASC",
        [chainFilter]
      )
    : query<{ id: string }>(
        "SELECT id FROM rpc_endpoints ORDER BY chain_key ASC, priority ASC"
      ));

  const results = await Promise.all(
    rows.map((r) => testSingleRpcEndpoint(r.id))
  );
  return results;
}

export interface PublicNetworkHealthSummary {
  chain_key: NetworkKey;
  family: "evm" | "solana" | "bitcoin" | "tron";
  name: string;
  chain_id: number;
  chain_label: string;
  is_testnet: boolean;
  is_enabled: boolean;
  explorer_url: string;
  operational_status: "operational" | "degraded" | "disabled";
  configured_endpoints: number;
  healthy_endpoints: number;
  avg_latency_ms: number | null;
  latest_block: string | null;
  last_checked_at: string | null;
}

/**
 * Safe public aggregator for `/status` across EVM, Solana, and Bitcoin —
 * NEVER exposes private RPC URLs, labels, or API keys.
 */
export async function getPublicNetworkStatusSummary(options?: {
  refreshIfStale?: boolean;
}): Promise<PublicNetworkHealthSummary[]> {
  const enabledKeys = new Set(await getEnabledChainKeysFromSettings());

  if (options?.refreshIfStale) {
    const staleRow = await queryOne<{ c: number }>(
      `SELECT COUNT(*)::int AS c FROM rpc_endpoints
       WHERE is_enabled = 1 AND (last_checked_at IS NULL OR last_block_number IS NULL)`
    );
    if (Number(staleRow?.c ?? 0) > 0) {
      const primaries = await query<{ id: string }>(
        `SELECT id FROM rpc_endpoints
         WHERE is_enabled = 1 AND priority = 1`
      );
      await Promise.allSettled(
        primaries.map((p) => testSingleRpcEndpoint(p.id))
      );
    }
  }

  const allRows = await query<RpcEndpointRow>(
    "SELECT * FROM rpc_endpoints WHERE is_enabled = 1"
  );

  const summaries: PublicNetworkHealthSummary[] = [];

  for (const net of Object.values(ALL_SUPPORTED_NETWORKS)) {
    const isChainEnabled = enabledKeys.has(net.key);
    const chainRows = allRows.filter((r) => r.chain_key === net.key);
    const healthyRows = chainRows.filter((r) => r.status === "healthy");

    const latencies = healthyRows
      .map((r) =>
        r.last_latency_ms !== null ? Number(r.last_latency_ms) : null
      )
      .filter((v): v is number => typeof v === "number" && v > 0);
    const avgLatency =
      latencies.length > 0
        ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
        : null;

    let maxBlock: bigint | null = null;
    let latestCheck: string | null = null;
    for (const r of chainRows) {
      if (r.last_block_number) {
        try {
          const b = BigInt(r.last_block_number);
          if (maxBlock === null || b > maxBlock) maxBlock = b;
        } catch {
          // Ignore malformed block string
        }
      }
      if (
        r.last_checked_at &&
        (!latestCheck || r.last_checked_at > latestCheck)
      ) {
        latestCheck = r.last_checked_at;
      }
    }

    let opStatus: "operational" | "degraded" | "disabled" = "operational";
    if (!isChainEnabled) {
      opStatus = "disabled";
    } else if (chainRows.length > 0 && healthyRows.length === 0) {
      opStatus = "degraded";
    }

    summaries.push({
      chain_key: net.key,
      family: net.family,
      name: net.name,
      chain_id: net.chainId,
      chain_label: net.chainLabel,
      is_testnet: net.isTestnet,
      is_enabled: isChainEnabled,
      explorer_url: net.explorerUrl,
      operational_status: opStatus,
      configured_endpoints: chainRows.length,
      healthy_endpoints: healthyRows.length,
      avg_latency_ms: avgLatency,
      latest_block: maxBlock !== null ? maxBlock.toString() : null,
      last_checked_at: latestCheck,
    });
  }

  return summaries;
}
