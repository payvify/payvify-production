import { formatUnits } from "viem";
import type { PriceQuotedCurrency, SupportedCurrency } from "./chain-constants";
import { getRuntimeConfig } from "./runtime-config";

export interface PriceCacheEntry {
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
 * Thrown when no live USD price can be obtained for a coin. Callers must
 * refuse to create the invoice rather than guess.
 */
export class PriceFeedUnavailableError extends Error {
  public readonly currency: PriceQuotedCurrency | "EUR";

  constructor(currency: PriceQuotedCurrency | "EUR") {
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
  // eslint-disable-next-line no-var
  var __payvifySpotPriceFailures: Map<string, number> | undefined;
}

function getPriceCache(): Map<string, PriceCacheEntry> {
  if (!globalThis.__payvifySpotPriceCache) {
    globalThis.__payvifySpotPriceCache = new Map();
  }
  return globalThis.__payvifySpotPriceCache;
}

/** When asking every feed for a price last failed, per coin ("EUR" for the rate). */
function getFailureMap(): Map<string, number> {
  if (!globalThis.__payvifySpotPriceFailures) {
    globalThis.__payvifySpotPriceFailures = new Map();
  }
  return globalThis.__payvifySpotPriceFailures;
}

/** A failed lookup is remembered this long, so offers can leave the coin out without asking again. */
const PRICE_FAILURE_MEMORY_MS = PRICE_TTL_MS;

export type SpotPricePeek =
  | { status: "known"; usdPrice: number }
  | { status: "unavailable" }
  | { status: "unknown" };

/**
 * What can be said about a price without asking a feed. Pure, so the rule can
 * be unit-tested: "known" when a fetched price is still usable (fresh, or
 * within the stale fallback), "unavailable" when the last attempt failed
 * recently and nothing usable is cached, otherwise "unknown".
 */
export function classifyCachedPrice(params: {
  cached: PriceCacheEntry | undefined;
  failedAt: number | undefined;
  now: number;
}): SpotPricePeek {
  if (params.cached && params.now - params.cached.fetchedAt <= MAX_STALE_PRICE_MS) {
    return { status: "known", usdPrice: params.cached.usdPrice };
  }
  if (params.failedAt !== undefined && params.now - params.failedAt <= PRICE_FAILURE_MEMORY_MS) {
    return { status: "unavailable" };
  }
  return { status: "unknown" };
}

/**
 * The cheap answer to "can this coin be priced right now?", read from the
 * cache only. Stablecoins pegged to the dollar are always known.
 */
export function peekSpotPrice(currency: SupportedCurrency | "EUR", now = Date.now()): SpotPricePeek {
  if (currency === "USDC" || currency === "USDT") return { status: "known", usdPrice: 1 };
  const key = currency === "EURC" ? "EUR" : currency;
  return classifyCachedPrice({
    cached: getPriceCache().get(key),
    failedAt: getFailureMap().get(key),
    now,
  });
}

/**
 * Where each market-priced coin is quoted. A source that does not list a coin
 * simply answers with an error and the next one is asked.
 */
const MARKETS: Record<
  PriceQuotedCurrency,
  { coinbase: string; kraken: string; coingecko: string; binance: string }
> = {
  BTC: { coinbase: "BTC", kraken: "XBTUSD", coingecko: "bitcoin", binance: "BTCUSDT" },
  SOL: { coinbase: "SOL", kraken: "SOLUSD", coingecko: "solana", binance: "SOLUSDT" },
  ETH: { coinbase: "ETH", kraken: "ETHUSD", coingecko: "ethereum", binance: "ETHUSDT" },
  POL: { coinbase: "POL", kraken: "POLUSD", coingecko: "polygon-ecosystem-token", binance: "POLUSDT" },
  BNB: { coinbase: "BNB", kraken: "BNBUSD", coingecko: "binancecoin", binance: "BNBUSDT" },
  LTC: { coinbase: "LTC", kraken: "LTCUSD", coingecko: "litecoin", binance: "LTCUSDT" },
  DOGE: { coinbase: "DOGE", kraken: "XDGUSD", coingecko: "dogecoin", binance: "DOGEUSDT" },
  TRX: { coinbase: "TRX", kraken: "TRXUSD", coingecko: "tron", binance: "TRXUSDT" },
};

/**
 * Decimals of each coin, how many of them a quoted amount keeps, and the
 * smallest amount ever asked for. BTC and SOL keep their full precision, as
 * before; the 18-decimal coins are quoted to 8 decimals, an amount a person can
 * read and type.
 */
const UNITS: Record<
  PriceQuotedCurrency,
  { decimals: number; quoteDecimals: number; minUnits: bigint }
> = {
  BTC: { decimals: 8, quoteDecimals: 8, minUnits: 1000n },
  SOL: { decimals: 9, quoteDecimals: 9, minUnits: 100_000n },
  ETH: { decimals: 18, quoteDecimals: 8, minUnits: 10n ** 10n },
  POL: { decimals: 18, quoteDecimals: 8, minUnits: 10n ** 10n },
  BNB: { decimals: 18, quoteDecimals: 8, minUnits: 10n ** 10n },
  // LTC and DOGE keep all 8 decimals (litoshi, koinu); TRX all 6 (sun). The
  // minimums are well above each chain's dust limit.
  LTC: { decimals: 8, quoteDecimals: 8, minUnits: 10_000n },
  DOGE: { decimals: 8, quoteDecimals: 8, minUnits: 100_000_000n },
  TRX: { decimals: 6, quoteDecimals: 6, minUnits: 1_000_000n },
};

async function fetchPositiveNumber(
  url: string,
  pick: (json: unknown) => unknown,
  headers: Record<string, string> = {}
): Promise<number | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json", ...headers },
      signal: AbortSignal.timeout(2200),
    });
    if (!res.ok) return null;
    const val = Number(pick(await res.json()));
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch {
    return null;
  }
}

async function fetchCoinGeckoSpotUsd(
  symbol: PriceQuotedCurrency,
  apiKey: string
): Promise<number | null> {
  const cgId = MARKETS[symbol].coingecko;
  return fetchPositiveNumber(
    `https://api.coingecko.com/api/v3/simple/price?ids=${cgId}&vs_currencies=usd`,
    (j) => (j as Record<string, { usd?: number }>)?.[cgId]?.usd,
    apiKey ? { "x-cg-demo-api-key": apiKey } : {}
  );
}

/**
 * The coin's dollar price from the first market that answers: Coinbase, then
 * Kraken (both reachable from the servers' region), then CoinGecko, then
 * mempool.space for BTC, then Binance (which refuses some regions).
 */
async function fetchLiveSpotUsd(symbol: PriceQuotedCurrency): Promise<number | null> {
  const market = MARKETS[symbol];

  const coinbase = await fetchPositiveNumber(
    `https://api.coinbase.com/v2/prices/${market.coinbase}-USD/spot`,
    (j) => (j as { data?: { amount?: string } })?.data?.amount
  );
  if (coinbase) return coinbase;

  const kraken = await fetchPositiveNumber(
    `https://api.kraken.com/0/public/Ticker?pair=${market.kraken}`,
    (j) => {
      const body = j as { error?: unknown[]; result?: Record<string, { c?: string[] }> };
      if (Array.isArray(body?.error) && body.error.length > 0) return null;
      return Object.values(body?.result ?? {})[0]?.c?.[0];
    }
  );
  if (kraken) return kraken;

  try {
    const cfg = await getRuntimeConfig();
    const gecko = await fetchCoinGeckoSpotUsd(symbol, cfg.coingeckoApiKey);
    if (gecko) return gecko;
  } catch {
    // next source
  }

  if (symbol === "BTC") {
    const mempool = await fetchPositiveNumber(
      "https://mempool.space/api/v1/prices",
      (j) => (j as { USD?: number })?.USD
    );
    if (mempool) return mempool;
  }

  return fetchPositiveNumber(
    `https://api.binance.com/api/v3/ticker/price?symbol=${market.binance}`,
    (j) => (j as { price?: string })?.price
  );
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
    getFailureMap().set("EUR", now);
    throw new PriceFeedUnavailableError("EUR");
  }
  getFailureMap().delete("EUR");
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
    getFailureMap().set(currency, now);
    throw new PriceFeedUnavailableError(currency);
  }
  getFailureMap().delete(currency);
  cache.set(currency, resolved);
  return resolved.usdPrice;
}

/** Base-unit decimals of a market-priced coin (8 for BTC, 18 for ETH). */
export function coinDecimals(currency: PriceQuotedCurrency): number {
  return UNITS[currency].decimals;
}

/**
 * One step of the precision a quote is shown with, in base units: 1 satoshi
 * for BTC, LTC and DOGE, 1 sun for TRX, 10^10 wei for the 18-decimal coins
 * (quoted to 8 decimals). An amount made unique is moved by whole steps, so
 * the amount shown to the payer stays exactly the amount expected.
 */
export function quoteStepUnits(currency: PriceQuotedCurrency): bigint {
  const units = UNITS[currency];
  return 10n ** BigInt(units.decimals - units.quoteDecimals);
}

/** The smallest amount of a coin an invoice may ask for, in base units. */
export function coinMinimumUnits(currency: PriceQuotedCurrency): bigint {
  return UNITS[currency].minUnits;
}

/** The quote at the shown precision, before the coin's minimum is applied. Pure. */
export function rawQuoteUnits(
  usdAmount: number,
  spotUsd: number,
  currency: PriceQuotedCurrency
): bigint {
  const units = UNITS[currency];
  return (
    BigInt(Math.round((usdAmount / spotUsd) * 10 ** units.quoteDecimals)) *
    10n ** BigInt(units.decimals - units.quoteDecimals)
  );
}

/**
 * Turns a dollar amount into whole base units of a coin at a given price.
 * Pure, so the rounding can be tested. Never below the coin's minimum; an
 * invoice refuses such an amount instead (see isBelowCoinMinimum).
 */
export function quoteUnits(
  usdAmount: number,
  spotUsd: number,
  currency: PriceQuotedCurrency
): { payAmountUnits: bigint; payAmountFormatted: string } {
  const units = UNITS[currency];
  const quoted = rawQuoteUnits(usdAmount, spotUsd, currency);
  const payAmountUnits = quoted > units.minUnits ? quoted : units.minUnits;
  return {
    payAmountUnits,
    payAmountFormatted: formatUnits(payAmountUnits, units.decimals),
  };
}

/** True when the amount at this price is less than the coin's minimum. Pure. */
export function isBelowCoinMinimum(
  usdAmount: number,
  spotUsd: number,
  currency: PriceQuotedCurrency
): boolean {
  return rawQuoteUnits(usdAmount, spotUsd, currency) < UNITS[currency].minUnits;
}

/** The coin's minimum in the coin, e.g. "1 DOGE" or "0.00001 BTC". */
export function formatCoinMinimum(currency: PriceQuotedCurrency): string {
  const units = UNITS[currency];
  return `${formatUnits(units.minUnits, units.decimals)} ${currency}`;
}

/** The minimum's dollar value at this price, rounded up to the cent. */
export function coinMinimumUsd(currency: PriceQuotedCurrency, spotUsd: number): number {
  const units = UNITS[currency];
  const coins = Number(formatUnits(units.minUnits, units.decimals));
  return Math.max(0.01, Math.ceil(coins * spotUsd * 100 - 1e-9) / 100);
}

export function coinMinimumMessage(currency: PriceQuotedCurrency, spotUsd: number): string {
  return `This amount is too small to pay in ${currency} (minimum ${formatCoinMinimum(
    currency
  )}, about $${coinMinimumUsd(currency, spotUsd).toFixed(2)}).`;
}

/**
 * The amount is worth less than the smallest amount of the coin an invoice may
 * ask for. Raising it to the minimum would overcharge the payer, so the
 * invoice is refused instead (HTTP 400).
 */
export class CoinAmountTooSmallError extends Error {
  public readonly code = "AMOUNT_BELOW_COIN_MINIMUM";
  public readonly statusCode = 400;
  public readonly currency: PriceQuotedCurrency;
  public readonly minimumUsd: number;

  constructor(currency: PriceQuotedCurrency, spotUsd: number) {
    super(coinMinimumMessage(currency, spotUsd));
    this.name = "CoinAmountTooSmallError";
    this.currency = currency;
    this.minimumUsd = coinMinimumUsd(currency, spotUsd);
  }
}

/**
 * Converts a USD invoice amount into exact base units of a market-priced coin
 * (SOL, BTC, ETH, POL, BNB, LTC, DOGE, TRX) at the live price. Throws
 * PriceFeedUnavailableError without a price and CoinAmountTooSmallError for an
 * amount below the coin's minimum (it is never rounded up).
 */
export async function convertUsdToNativeAssetUnits(params: {
  usdAmount: number;
  currency: PriceQuotedCurrency;
}): Promise<{
  spotUsd: number;
  payAmountUnits: bigint;
  payAmountFormatted: string;
}> {
  const spotUsd = await getAssetUsdSpotPrice(params.currency);
  if (isBelowCoinMinimum(params.usdAmount, spotUsd, params.currency)) {
    throw new CoinAmountTooSmallError(params.currency, spotUsd);
  }
  return { spotUsd, ...quoteUnits(params.usdAmount, spotUsd, params.currency) };
}
