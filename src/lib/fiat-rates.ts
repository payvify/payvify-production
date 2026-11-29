/**
 * Exchange rates for showing an invoice's value in the buyer's currency.
 *
 * Display only: invoices are priced and settled in their own currency, and no
 * amount anyone pays is ever computed from these rates. Even so, a rate is never
 * invented: when no source answers and no recent rate is held, the checkout
 * shows the dollar value alone.
 */

export const DISPLAY_FIAT_CODES = [
  "USD",
  "EUR",
  "GBP",
  "RUB",
  "JPY",
  "CHF",
  "CAD",
  "AUD",
  "RON",
  "TRY",
  "AED",
  "INR",
  "BRL",
] as const;

export type DisplayFiatCode = (typeof DISPLAY_FIAT_CODES)[number];

export const DISPLAY_FIATS: Record<DisplayFiatCode, { symbol: string; name: string; decimals: number }> = {
  USD: { symbol: "$", name: "US dollar", decimals: 2 },
  EUR: { symbol: "€", name: "Euro", decimals: 2 },
  GBP: { symbol: "£", name: "Pound sterling", decimals: 2 },
  RUB: { symbol: "₽", name: "Russian ruble", decimals: 2 },
  JPY: { symbol: "¥", name: "Japanese yen", decimals: 0 },
  CHF: { symbol: "CHF ", name: "Swiss franc", decimals: 2 },
  CAD: { symbol: "CA$", name: "Canadian dollar", decimals: 2 },
  AUD: { symbol: "A$", name: "Australian dollar", decimals: 2 },
  RON: { symbol: "lei ", name: "Romanian leu", decimals: 2 },
  TRY: { symbol: "₺", name: "Turkish lira", decimals: 2 },
  AED: { symbol: "AED ", name: "UAE dirham", decimals: 2 },
  INR: { symbol: "₹", name: "Indian rupee", decimals: 2 },
  BRL: { symbol: "R$", name: "Brazilian real", decimals: 2 },
};

export function isDisplayFiatCode(value: unknown): value is DisplayFiatCode {
  return typeof value === "string" && (DISPLAY_FIAT_CODES as readonly string[]).includes(value);
}

/** Units of each currency per US dollar. */
export type UsdRates = Partial<Record<DisplayFiatCode, number>>;

/**
 * Keeps only rates that are usable numbers, and rejects a whole source whose
 * euro rate is implausible: that means the source changed format or broke.
 */
export function sanitizeUsdRates(raw: Record<string, unknown> | null | undefined): UsdRates | null {
  if (!raw || typeof raw !== "object") return null;
  const eur = Number(raw.EUR);
  if (!Number.isFinite(eur) || eur < 0.5 || eur > 1.6) return null;
  const out: UsdRates = { USD: 1 };
  for (const code of DISPLAY_FIAT_CODES) {
    if (code === "USD") continue;
    const value = Number(raw[code]);
    if (Number.isFinite(value) && value > 0 && value < 1_000_000) out[code] = value;
  }
  return out;
}

/** Fills the currencies one source lacks from the next one. */
export function mergeUsdRates(sources: Array<UsdRates | null>): UsdRates | null {
  const usable = sources.filter((s): s is UsdRates => Boolean(s));
  if (usable.length === 0) return null;
  const out: UsdRates = { USD: 1 };
  for (const code of DISPLAY_FIAT_CODES) {
    for (const source of usable) {
      if (typeof source[code] === "number") {
        out[code] = source[code];
        break;
      }
    }
  }
  return out;
}

/** "$10.00", "€9.14", "¥1,595" — grouping and decimals per currency. */
export function formatFiatAmount(amount: number, code: DisplayFiatCode): string {
  const { symbol, decimals } = DISPLAY_FIATS[code];
  const fixed = Math.abs(amount).toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${amount < 0 ? "-" : ""}${symbol}${fixed}`;
}

/** The USD amount in another currency, or null when there is no rate for it. */
export function convertUsd(usdAmount: number, code: DisplayFiatCode, rates: UsdRates | null): number | null {
  if (code === "USD") return usdAmount;
  const rate = rates?.[code];
  if (typeof rate !== "number" || !Number.isFinite(usdAmount)) return null;
  return usdAmount * rate;
}

// ---------------------------------------------------------------------------
// Fetching (server only)
// ---------------------------------------------------------------------------

const FRESH_MS = 30 * 60_000;
/** Beyond this, an old rate is not shown at all. */
const MAX_AGE_MS = 6 * 60 * 60_000;

declare global {
  // eslint-disable-next-line no-var
  var __payvifyFiatRates: { rates: UsdRates; fetchedAt: number } | undefined;
}

async function fetchJson(url: string): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(3500),
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function fetchLiveUsdRates(): Promise<UsdRates | null> {
  const [coinbase, erApi] = await Promise.all([
    fetchJson("https://api.coinbase.com/v2/exchange-rates?currency=USD"),
    fetchJson("https://open.er-api.com/v6/latest/USD"),
  ]);
  const sources: Array<UsdRates | null> = [
    sanitizeUsdRates((coinbase?.data as { rates?: Record<string, unknown> } | undefined)?.rates),
    sanitizeUsdRates(erApi?.rates as Record<string, unknown> | undefined),
  ];
  if (!sources[0] && !sources[1]) {
    // The European Central Bank's reference rates: no RUB or AED, but better than nothing.
    const ecb = await fetchJson("https://api.frankfurter.app/latest?from=USD");
    sources.push(sanitizeUsdRates(ecb?.rates as Record<string, unknown> | undefined));
  }
  return mergeUsdRates(sources);
}

export async function getUsdDisplayRates(): Promise<{ rates: UsdRates; fetchedAt: string } | null> {
  const cached = globalThis.__payvifyFiatRates;
  const now = Date.now();
  if (cached && now - cached.fetchedAt < FRESH_MS) {
    return { rates: cached.rates, fetchedAt: new Date(cached.fetchedAt).toISOString() };
  }
  const live = await fetchLiveUsdRates();
  if (live) {
    globalThis.__payvifyFiatRates = { rates: live, fetchedAt: now };
    return { rates: live, fetchedAt: new Date(now).toISOString() };
  }
  if (cached && now - cached.fetchedAt < MAX_AGE_MS) {
    return { rates: cached.rates, fetchedAt: new Date(cached.fetchedAt).toISOString() };
  }
  return null;
}
