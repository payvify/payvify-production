import { formatUnits } from "viem";
import type { SupportedCurrency } from "./chain-constants";
import { getRuntimeConfig } from "./runtime-config";

interface PriceCacheEntry {
  usdPrice: number;
  /** When this price was fetched from a live source. */
  fetchedAt: number;
}

/** A fetched price is reused for this long before asking the feeds again. */
const PRICE_TTL_MS = 60_000;

/**
 * If every feed is unreachable, the last price actually fetched may still be
 * used for this long. Beyond that there is no price: an invoice must never be
 * denominated at an invented or badly outdated rate.
 */
const MAX_STALE_PRICE_MS = 10 * 60_000;

/**
 * Thrown when no live USD price can be obtained for SOL or BTC. Callers must
 * refuse to create the invoice rather than guess.
 */
export class PriceFeedUnavailableError extends Error {
  public readonly currency: "SOL" | "BTC" | "EUR";

  constructor(currency: "SOL" | "BTC" | "EUR") {
    super(
      currency === "EUR"
        ? "The live EUR/USD rate is temporarily unavailable. Try again in a moment or pay in USDC or USDT."
        : `Live ${currency}/USD price is temporarily unavailable. Try again in a moment or pay with a stablecoin.`
    );
    this.name = "PriceFeedUnavailableError";
    this.currency = currency;
  }
}

/**
 * Decides which price to use given the cache and the result of a live fetch.
 * Pure, so the rule can be unit-tested.
 */
export function resolveSpotPrice(params: {
  cached: PriceCacheEntry | undefined;
  /** Result of asking the live feeds now; null when all of them failed. */
  live: number | null;
  now: number;
}): { usdPrice: number; fetchedAt: number } | null {
  if (params.live !== null && Number.isFinite(params.live) && params.live > 0) {
    return { usdPrice: params.live, fetchedAt: params.now };
  }
  if (
    params.cached &&
    params.now - params.cached.fetchedAt <= MAX_STALE_PRICE_MS
  ) {
    return params.cached;
  }
  return null;
}

declare global {
  // eslint-disable-next-line no-var
  var __payvifySpotPriceCache: Map<string, PriceCacheEntry> | undefined;
}

function getPriceCache(): Map<string, PriceCacheEntry> {
  if (!globalThis.__payvifySpotPriceCache) {
    globalThis.__payvifySpotPriceCache = new Map();
  }
  return globalThis.__payvifySpotPriceCache;
}

async function fetchCoinGeckoSpotUsd(
  symbol: "SOL" | "BTC",
  apiKey: string
): Promise<number | null> {
  const cgId = symbol === "BTC" ? "bitcoin" : "solana";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (apiKey) {
    headers["x-cg-demo-api-key"] = apiKey;
  }

  try {
    const res = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${cgId}&vs_currencies=usd`,
      {
        headers,
        signal: AbortSignal.timeout(2500),
      }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as Record<string, { usd?: number }>;
    const val = Number(json?.[cgId]?.usd);
    if (Number.isFinite(val) && val > 0) {
      return val;
    }
  } catch {
    // Ignore and fall back
  }
  return null;
}

async function fetchLiveSpotUsd(symbol: "SOL" | "BTC"): Promise<number | null> {
  // Primary: Coinbase public spot endpoint
  try {
    const res = await fetch(
      `https://api.coinbase.com/v2/prices/${symbol}-USD/spot`,
      {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(2200),
      }
    );
    if (res.ok) {
      const json = (await res.json()) as { data?: { amount?: string } };
      const val = Number(json.data?.amount);
      if (Number.isFinite(val) && val > 0) {
        return val;
      }
    }
  } catch {
    // Try secondary feed
  }

  // Secondary: CoinGecko API (uses encrypted Vault key when configured)
  try {
    const cfg = await getRuntimeConfig();
    if (cfg.coingeckoApiKey) {
      const cgVal = await fetchCoinGeckoSpotUsd(symbol, cfg.coingeckoApiKey);
      if (cgVal && cgVal > 0) {
        return cgVal;
      }
    }
  } catch {
    // Continue to public secondary feed
  }

  // Tertiary: Mempool.space for BTC, Binance ticker for SOL
  try {
    if (symbol === "BTC") {
      const res = await fetch("https://mempool.space/api/v1/prices", {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(2200),
      });
      if (res.ok) {
        const json = (await res.json()) as { USD?: number };
        if (typeof json.USD === "number" && json.USD > 0) {
          return json.USD;
        }
      }
    } else {
      const res = await fetch(
        "https://api.binance.com/api/v3/ticker/price?symbol=SOLUSDT",
        {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(2200),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as { price?: string };
        const val = Number(json.price);
        if (Number.isFinite(val) && val > 0) {
          return val;
        }
      }
    }
  } catch {
    // Every feed failed
  }

  return null;
}

export async function testPriceFeedConnection(): Promise<{
  ok: boolean;
  btcUsd: number | null;
  solUsd: number | null;
  usedCoinGeckoKey: boolean;
  error?: string;
}> {
  try {
    const cfg = await getRuntimeConfig();
    if (cfg.coingeckoApiKey) {
      const [btc, sol] = await Promise.all([
        fetchCoinGeckoSpotUsd("BTC", cfg.coingeckoApiKey),
        fetchCoinGeckoSpotUsd("SOL", cfg.coingeckoApiKey),
      ]);
      if (btc && sol) {
        return { ok: true, btcUsd: btc, solUsd: sol, usedCoinGeckoKey: true };
      }
      return {
        ok: false,
        btcUsd: null,
        solUsd: null,
        usedCoinGeckoKey: true,
        error: "CoinGecko API key request failed or rate-limited.",
      };
    }

    const [btc, sol] = await Promise.all([
      fetchLiveSpotUsd("BTC"),
      fetchLiveSpotUsd("SOL"),
    ]);
    if (btc === null || sol === null) {
      return {
        ok: false,
        btcUsd: btc,
        solUsd: sol,
        usedCoinGeckoKey: false,
        error: "No live price source answered for BTC and/or SOL.",
      };
    }
    return { ok: true, btcUsd: btc, solUsd: sol, usedCoinGeckoKey: false };
  } catch (err) {
    return {
      ok: false,
      btcUsd: null,
      solUsd: null,
      usedCoinGeckoKey: false,
      error: err instanceof Error ? err.message : "Price feed test failed.",
    };
  }
}

/** EUR/USD outside this band is a broken feed, not a market move. */
export function isPlausibleEurUsd(rate: unknown): rate is number {
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0.6 && rate < 2;
}

/**
 * The euro's price in dollars, from foreign-exchange sources. EURC is treated
 * as one euro exactly as USDC is treated as one dollar, so this is the fiat
 * rate, not the token's own market price.
 */
async function fetchLiveEurUsd(): Promise<number | null> {
  const sources: Array<{ url: string; pick: (json: unknown) => unknown }> = [
    {
      url: "https://api.coinbase.com/v2/exchange-rates?currency=EUR",
      pick: (j) => Number((j as { data?: { rates?: { USD?: string } } }).data?.rates?.USD),
    },
    {
      url: "https://api.kraken.com/0/public/Ticker?pair=EURUSD",
      pick: (j) => {
        const result = (j as { result?: Record<string, { c?: string[] }> }).result || {};
        return Number(Object.values(result)[0]?.c?.[0]);
      },
    },
    {
      // The European Central Bank's daily reference rate.
      url: "https://api.frankfurter.app/latest?from=EUR&to=USD",
      pick: (j) => Number((j as { rates?: { USD?: number } }).rates?.USD),
    },
  ];
  for (const source of sources) {
    try {
      const res = await fetch(source.url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) continue;
      const rate = source.pick(await res.json());
      if (isPlausibleEurUsd(rate)) return rate;
    } catch {
      // next source
    }
  }
  return null;
}

/** Live EUR/USD rate, cached briefly. Throws when no source can be reached. */
export async function getEurUsdRate(): Promise<number> {
  const cache = getPriceCache();
  const now = Date.now();
  const cached = cache.get("EUR");
  if (cached && now - cached.fetchedAt < PRICE_TTL_MS) {
    return cached.usdPrice;
  }
  const resolved = resolveSpotPrice({ cached, live: await fetchLiveEurUsd(), now });
  if (!resolved) {
    throw new PriceFeedUnavailableError("EUR");
  }
  cache.set("EUR", resolved);
  return resolved.usdPrice;
}

export async function getAssetUsdSpotPrice(
  currency: SupportedCurrency
): Promise<number> {
  if (currency === "USDC" || currency === "USDT") {
    return 1.0;
  }
  if (currency === "EURC") {
    return getEurUsdRate();
  }

  const cache = getPriceCache();
  const now = Date.now();
  const cached = cache.get(currency);
  if (cached && now - cached.fetchedAt < PRICE_TTL_MS) {
    return cached.usdPrice;
  }

  const resolved = resolveSpotPrice({
    cached,
    live: await fetchLiveSpotUsd(currency),
    now,
  });
  if (!resolved) {
    throw new PriceFeedUnavailableError(currency);
  }
  cache.set(currency, resolved);
  return resolved.usdPrice;
}

/**
 * Converts a USD invoice amount into exact native SOL (9 decimals) or BTC (8 decimals)
 * integer base units and formatted decimal string.
 */
export async function convertUsdToNativeAssetUnits(params: {
  usdAmount: number;
  currency: "SOL" | "BTC";
}): Promise<{
  spotUsd: number;
  payAmountUnits: bigint;
  payAmountFormatted: string;
}> {
  const spotUsd = await getAssetUsdSpotPrice(params.currency);
  const decimals = params.currency === "SOL" ? 9 : 8;
  const scale = 10 ** decimals;

  const rawUnits = Math.max(
    params.currency === "BTC" ? 1000 : 100_000,
    Math.round((params.usdAmount / spotUsd) * scale)
  );
  const unitsBigInt = BigInt(rawUnits);
  const formatted = formatUnits(unitsBigInt, decimals);

  return {
    spotUsd,
    payAmountUnits: unitsBigInt,
    payAmountFormatted: formatted,
  };
}
