/**
 * Network rules for code that runs against the production database inside the
 * verifier:
 *
 * - fetch is denied by default. Telegram, Resend and the external AML oracle
 *   are answered locally (and counted); a short list of read-only public
 *   chain and price APIs is allowed; anything that would broadcast a
 *   transaction is refused even there.
 * - node:http and node:https may only reach this machine (the local webhook
 *   receiver): merchant callbacks are sent with them, not with fetch.
 * - The RPC pool of every network is pinned to public endpoints with no
 *   database id, so the endpoint health columns are never written, and the
 *   pin survives the cache being cleared.
 */
import http from "node:http";
import https from "node:https";

/** Hosts the price feeds use (price-feed.ts, fiat-rates.ts); read-only GET APIs. */
export const PRICE_HOSTS: readonly string[] = [
  "api.coinbase.com",
  "api.kraken.com",
  "api.coingecko.com",
  "api.binance.com",
  "api.frankfurter.app",
  "open.er-api.com",
  "mempool.space",
];

/** TRON helpers outside the pool (tron-verifier.ts). */
export const TRON_EXTRA_HOSTS: readonly string[] = ["tron-evm-rpc.publicnode.com", "api.trongrid.io"];

/**
 * The public fallback endpoints of every network, read from rpc-manager.ts
 * (PUBLIC_FALLBACK_URLS) so they never drift from what the server uses.
 */
export function parsePublicFallbackUrls(rpcManagerSource: string): Record<string, string[]> {
  const start = rpcManagerSource.indexOf("const PUBLIC_FALLBACK_URLS");
  if (start < 0) return {};
  const open = rpcManagerSource.indexOf("{", start);
  let depth = 0;
  let end = -1;
  for (let k = open; k < rpcManagerSource.length; k++) {
    if (rpcManagerSource[k] === "{") depth++;
    else if (rpcManagerSource[k] === "}") {
      depth--;
      if (depth === 0) {
        end = k;
        break;
      }
    }
  }
  if (open < 0 || end < 0) return {};
  // Whole-line comments only: "//" also appears inside every URL.
  const block = rpcManagerSource.slice(open + 1, end).replace(/^\s*\/\/[^\n]*$/gm, "");
  const out: Record<string, string[]> = {};
  for (const m of block.matchAll(/([a-z_]+)\s*:\s*\[([^\]]*)\]/g)) {
    out[m[1]] = [...m[2].matchAll(/"(https?:\/\/[^"]+)"/g)].map((u) => u[1]);
  }
  return out;
}

export interface InterceptedTraffic {
  telegram: number;
  resend: Array<{ to: unknown; subject: unknown }>;
  aml: number;
  blocked: string[];
  allowed: number;
  refusedWrites: string[];
}

export interface NetworkGuard {
  traffic: InterceptedTraffic;
  restore(): void;
}

function hostMatches(host: string, allowed: ReadonlySet<string>): boolean {
  const h = host.toLowerCase();
  return allowed.has(h);
}

/** JSON-RPC methods and REST paths that broadcast or sign a transaction. */
const BROADCAST_METHODS = /^(eth_sendRawTransaction|eth_sendTransaction|eth_sign|personal_sign|sendTransaction|sendRawTransaction|requestAirdrop)$/i;
const BROADCAST_PATHS = /\/(tx|txs\/push|broadcasttransaction|broadcasthex|wallet\/broadcast\w*|send_tx|pushtx)\/?$/i;

function bodyText(init?: RequestInit): string {
  const b = init?.body;
  if (typeof b === "string") return b;
  if (b instanceof Uint8Array) return Buffer.from(b).toString("utf8");
  return "";
}

/** Installs the guards; restore() puts the original functions back. */
export function installNetworkGuards(options: { allowHosts: Iterable<string> }): NetworkGuard {
  const allowed = new Set([...options.allowHosts].map((h) => h.toLowerCase()));
  const traffic: InterceptedTraffic = { telegram: 0, resend: [], aml: 0, blocked: [], allowed: 0, refusedWrites: [] };
  const realFetch = globalThis.fetch;
  let telegramMessageId = 0;

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input as Request).url;
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new TypeError(`verify harness: fetch of an unparsable URL was blocked`);
    }
    const host = url.hostname.toLowerCase();
    const method = (init?.method || (typeof input === "object" && "method" in input ? (input as Request).method : "GET") || "GET").toUpperCase();

    if (host === "api.telegram.org") {
      traffic.telegram++;
      const apiMethod = url.pathname.split("/").pop() || "";
      const result =
        apiMethod === "getMe"
          ? { id: 1, is_bot: true, username: "PayvifyVerifyBot" }
          : apiMethod === "getWebhookInfo"
            ? { url: "", pending_update_count: 0 }
            : apiMethod === "sendMessage"
              ? { message_id: ++telegramMessageId }
              : true;
      return json({ ok: true, result });
    }
    if (host === "api.resend.com") {
      let parsed: Record<string, unknown> = {};
      try {
        parsed = JSON.parse(bodyText(init) || "{}") as Record<string, unknown>;
      } catch {
        parsed = {};
      }
      traffic.resend.push({ to: parsed.to, subject: parsed.subject });
      return json({ id: `verify-email-${traffic.resend.length}` });
    }
    if (host === "public.chainalysis.com" || host.endsWith(".chainalysis.com")) {
      traffic.aml++;
      return json({ identifications: [] });
    }
    if (!hostMatches(host, allowed)) {
      if (traffic.blocked.length < 100 && !traffic.blocked.includes(host)) traffic.blocked.push(host);
      throw new TypeError(`verify harness: fetch to ${host} is not allowed in the database suite`);
    }
    if (method !== "GET" && method !== "HEAD") {
      const text = bodyText(init);
      let rpcMethods: string[] = [];
      try {
        const parsed: unknown = text ? JSON.parse(text) : null;
        const calls = Array.isArray(parsed) ? parsed : parsed ? [parsed] : [];
        rpcMethods = calls.map((c) => String((c as { method?: unknown })?.method ?? ""));
      } catch {
        rpcMethods = [];
      }
      const broadcast = rpcMethods.find((m) => BROADCAST_METHODS.test(m));
      if (broadcast || BROADCAST_PATHS.test(url.pathname)) {
        traffic.refusedWrites.push(`${host} ${broadcast || url.pathname}`);
        throw new TypeError(`verify harness: ${broadcast || url.pathname} on ${host} would broadcast a transaction and is refused`);
      }
    }
    traffic.allowed++;
    return realFetch(input as RequestInfo, init);
  }) as typeof fetch;

  // Merchant callbacks use node:http(s) directly; only this machine may be reached.
  const isLocal = (options: unknown): boolean => {
    let hostname = "";
    if (typeof options === "string") {
      try {
        hostname = new URL(options).hostname;
      } catch {
        hostname = "";
      }
    } else if (options instanceof URL) hostname = options.hostname;
    else if (options && typeof options === "object") {
      const o = options as { hostname?: string; host?: string };
      hostname = (o.hostname || o.host || "").replace(/:\d+$/, "");
    }
    const h = hostname.replace(/^\[|\]$/g, "").toLowerCase();
    return h === "127.0.0.1" || h === "localhost" || h === "::1";
  };
  const originals = {
    httpRequest: http.request,
    httpGet: http.get,
    httpsRequest: https.request,
    httpsGet: https.get,
  };
  const wrap = <F extends (...args: never[]) => unknown>(fn: F, label: string): F =>
    ((...args: Parameters<F>) => {
      if (!isLocal(args[0])) {
        throw new Error(`verify harness: ${label} to a host other than this machine is refused`);
      }
      return fn(...args);
    }) as unknown as F;
  (http as { request: typeof http.request }).request = wrap(originals.httpRequest, "http.request");
  (http as { get: typeof http.get }).get = wrap(originals.httpGet, "http.get");
  (https as { request: typeof https.request }).request = wrap(originals.httpsRequest, "https.request");
  (https as { get: typeof https.get }).get = wrap(originals.httpsGet, "https.get");

  return {
    traffic,
    restore() {
      globalThis.fetch = realFetch;
      (http as { request: typeof http.request }).request = originals.httpRequest;
      (http as { get: typeof http.get }).get = originals.httpGet;
      (https as { request: typeof https.request }).request = originals.httpsRequest;
      (https as { get: typeof https.get }).get = originals.httpsGet;
    },
  };
}

interface PinnedEntry {
  expiresAt: number;
  candidates: Array<{ id: null; label: string; url: string; priority: number; failureCount: number; inCooldown: boolean }>;
}

/**
 * A pool cache whose pinned networks always answer with public, id-less
 * candidates: clear() and delete() cannot remove them, so code that resets
 * the cache (invalidateRuntimeConfigCache) never falls back to the database
 * rows or to the environment's keyed endpoints.
 */
export class PinnedRpcPoolCache extends Map<string, PinnedEntry> {
  private readonly pinned = new Map<string, PinnedEntry>();

  pin(network: string, urls: readonly string[]): void {
    const entry: PinnedEntry = {
      expiresAt: Date.now() + 24 * 3600_000,
      candidates: urls.map((url, i) => ({ id: null, label: "verify (public)", url, priority: i + 1, failureCount: 0, inCooldown: false })),
    };
    this.pinned.set(network, entry);
  }

  override get(key: string): PinnedEntry | undefined {
    const pinned = this.pinned.get(key);
    if (pinned) return { ...pinned, expiresAt: Date.now() + 24 * 3600_000 };
    return super.get(key);
  }

  override has(key: string): boolean {
    return this.pinned.has(key) || super.has(key);
  }

  /**
   * Replaces a pinned network's candidates (a test pointing a network at a
   * local chain copy does this); the replacement stays pinned. The
   * application only sets an entry after a cache miss, which a pinned network
   * never has.
   */
  override set(key: string, value: PinnedEntry): this {
    if (this.pinned.has(key)) {
      this.pinned.set(key, {
        expiresAt: Date.now() + 24 * 3600_000,
        candidates: value.candidates.map((c) => ({ ...c, id: null })),
      });
      return this;
    }
    return super.set(key, value);
  }

  override delete(key: string): boolean {
    if (this.pinned.has(key)) return false;
    return super.delete(key);
  }

  override clear(): void {
    super.clear();
  }

  pinnedNetworks(): string[] {
    return [...this.pinned.keys()];
  }
}

/** Pins every network to its public fallback endpoints; returns the hosts used. */
export function pinRpcPool(fallbacks: Record<string, string[]>, overrides: Record<string, string[]> = {}): { cache: PinnedRpcPoolCache; hosts: Set<string> } {
  const cache = new PinnedRpcPoolCache();
  const hosts = new Set<string>();
  for (const [network, urls] of Object.entries({ ...fallbacks, ...overrides })) {
    if (!urls.length) continue;
    cache.pin(network, urls);
    for (const u of urls) {
      try {
        hosts.add(new URL(u).hostname.toLowerCase());
      } catch {
        // ignore
      }
    }
  }
  (globalThis as { __payvifyRpcPoolCache?: unknown }).__payvifyRpcPoolCache = cache;
  return { cache, hosts };
}
