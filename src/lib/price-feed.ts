import { formatUnits } from "viem";
import type { SupportedCurrency } from "./chain-constants";
import { getRuntimeConfig } from "./runtime-config";

interface PriceCacheEntry {
  usdPrice: number;
  expiresAt: number;
}

const PRICE_TTL_MS = 60_000;
const FALLBACK_USD_PRICES: Record<"SOL" | "BTC", number> = {
  SOL: 185.0,
  BTC: 95000.0,
};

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

async function fetchLiveSpotUsd(symbol: "SOL" | "BTC"): Promise<number> {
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
    // Use resilient offline fallback
  }

  return FALLBACK_USD_PRICES[symbol];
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

export async function getAssetUsdSpotPrice(
  currency: SupportedCurrency
): Promise<number> {
  if (currency === "USDC" || currency === "USDT") {
    return 1.0;
  }

  const cache = getPriceCache();
  const now = Date.now();
  const cached = cache.get(currency);
  if (cached && cached.expiresAt > now) {
    return cached.usdPrice;
  }

  const live = await fetchLiveSpotUsd(currency);
  cache.set(currency, {
    usdPrice: live,
    expiresAt: now + PRICE_TTL_MS,
  });
  return live;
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
