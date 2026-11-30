/**
 * Values from the super admin settings that public text quotes, written as
 * tokens in the text and replaced when the page is rendered, so a change in
 * the admin shows everywhere at once (guides, docs, blog posts, FAQs, llms.txt,
 * emails, client components).
 *
 * Pure and client-safe: no server imports. The values come from the server
 * (getSettingsTextValues in settings-text-server.ts); client components get
 * them from SettingsTextProvider (useSettingsText) or as props.
 *
 * GRAMMAR
 *   {{name}}  {{name:arg}}  optionally followed by flags: {{name,flag,flag}}
 *   e.g. {{fee_percent,dp2}}  {{fee_of:1000,dp2}}  {{affiliate_share,sp}}
 *   No spaces inside a token. Flags use commas, never "|" (that breaks
 *   Markdown tables). Anything else is not a token and is left as it is:
 *   unknown names, a bad argument, an unknown flag, a flag that does not fit
 *   the token, or "{{ name }}" with spaces (Liquid and Handlebars).
 *
 * NAMES (value at the WRITTEN settings in brackets)
 *   fee_percent           platform fee, the configured rate also while a
 *                         zero-fee promotion is on ("0.5%")
 *   net_percent           100 minus the fee ("99.5%")
 *   fee_bps, net_bps      the fee and the rest in basis points ("50", "9950")
 *   fee_limit             platform fee-balance limit ("$5"; production $150)
 *   fee_limit_sales       sales whose fee reaches that limit, rounded up
 *                         ("$1,000"; never a phrase)
 *   wl_surcharge          white-label surcharge ("0.5%")
 *   wl_free_threshold     settled volume from which white-label is free ("$20,000")
 *   wl_total_percent      fee plus surcharge ("1%")
 *   invoice_expiry        invoice window ("30 minutes"; whole hours as hours:
 *                         "1 hour", "2 hours"; otherwise minutes: "90 minutes")
 *   invoice_expiry:<+N>   the window plus or minus N minutes, for a figure
 *                         derived from it: {{invoice_expiry:+2}} "32 minutes",
 *                         {{invoice_expiry:-1.5,num}} "28.5"
 *   min_invoice           smallest invoice ("$0.50")
 *   max_invoice           largest invoice ("$1,000,000")
 *   affiliate_share       affiliate share of the platform fee ("20%")
 *   affiliate_min_payout  smallest affiliate payout ("$10")
 *   network_count         mainnet networks with at least one coin on ("9")
 *   coin_count            distinct coins on ("11")
 *   rail_count            network and coin pairs on ("22")
 *   confirmations:<net>   confirmations a network waits for ("6"; with the
 *                         noun flag "6 confirmations", "1 confirmation")
 *   blocks:<net>          the same as blocks ("6 blocks", "1 block")
 *   wait:<net>            how long those confirmations take at the network's
 *                         average block time ("5 minutes" on Litecoin,
 *                         "4 seconds" on Base); the text says "about"
 *   fee_of:<amount>       the fee on that USD amount ("$5" for 1000)
 *   net_of:<amount>       the amount minus the fee ("$995")
 *   fee_units:<amount>    fee_of in coin units, no symbol ("0.5" for 100)
 *   net_units:<amount>    net_of in coin units ("99.5")
 *   wl_fee_of:<amount>    the white-label surcharge on that amount ("$5")
 *   wl_total_of:<amount>  the fee plus the surcharge on that amount ("$10")
 *   wl_months:<amount>    months a store selling that amount a month takes
 *                         to settle the white-label free threshold ("4" for
 *                         5000), rounded up
 *   affiliate_of:<amount> the affiliate share of the fee on that amount ("$1")
 *   coin_list             the coins switched on ("USDC, USDT, EURC, ETH, POL,
 *                         BNB, SOL, BTC, LTC, DOGE and TRX")
 *   network_list          the networks switched on ("Base, Polygon, Arbitrum
 *                         One, BNB Smart Chain, Solana, Bitcoin, Litecoin,
 *                         Dogecoin and TRON")
 *   <net> is a mainnet network key (base, polygon, arbitrum, bsc, solana,
 *   bitcoin, litecoin, dogecoin, tron). <amount> is a plain decimal number
 *   with no "$" and no commas ("1000", "2.99"), or a setting: "min" (the
 *   smallest invoice), "max" (the largest) or "threshold" (the white-label
 *   free threshold).
 *
 * FORMAT
 *   Money: "$5", "$0.50", "$1,250" (cents only when not whole). Percent and
 *   coin units: no trailing zeros ("0.5%", "1%", "0.25%"). Counts in digits.
 *
 * FLAGS (which tokens take them)
 *   dp2    exactly two decimals: "0.50%", "$5.00", "995.00"   (percent, money, units)
 *   dc     decimal comma: "0,5%"; thousands then use a period:
 *          "1.000,50"                                         (percent, money, units)
 *   sp     a space before the sign: "0,5 %", "20 %"; money puts
 *          the sign after the number: "10 $"                  (percent, money)
 *   num    bare number: "0.5", "30" (invoice_expiry in minutes
 *          always), "6", "1,000,000"                           (percent, money,
 *                                                               duration, blocks)
 *   short  "$20k", "$1M", "$1.5M" (under $1,000 as usual)     (money)
 *   adj    adjectival: "30-minute", "1-hour", "6-block",
 *          with noun "6-confirmation"                          (duration, blocks,
 *                                                               confirmations)
 *   noun   confirmations with their noun: "6 confirmations",
 *          "1 confirmation"                                    (confirmations)
 *   word   English number words up to twenty, digits above
 *          ("nine", "six blocks", but "30 minutes")            (counts, duration,
 *                                                               blocks, confirmations)
 *   cap    capital first letter: "Nine", "Thirty minutes"     (every kind but lists;
 *          with "a", the article: "A 30-minute"                 no-op on digits)
 *   title  capital first letter of every word: "30-Minute",   (counts, duration,
 *          "1 Hour", "Six Blocks"                               blocks, confirmations)
 *   sec    the invoice window in seconds, grouped: "1,800"     (invoice_expiry)
 *   cents  an amount under a dollar in cents: "half a cent",
 *          "2.5 cents", "1 cent", "nothing"; a dollar or more
 *          as money ("$1.25")                                  (money)
 *   unit   only the noun, agreeing with the count: "blocks",
 *          "block", "confirmations"                            (blocks, confirmations)
 *   a      the indefinite article first: "a 30-minute",
 *          "an 80-minute", "an $8", "an 11%", "an eight-block" (every kind but lists)
 *   Not together: dp2 with short; num with adj, word, sp, noun or short;
 *   cents with dp2, dc, sp, num or short; sec with adj, num, word, title, a or
 *   cap; unit with num, word, adj, noun or a.
 *
 * Text stored in the database (blog posts, guides) and text in the code use
 * the same tokens: tokenizeSettingsLiterals (settings-text-tokenize.ts) turns
 * literal statements of the WRITTEN values into tokens, and rendering a
 * converted text at WRITTEN_SETTINGS_TEXT_VALUES gives back the original.
 */

/** The mainnet networks a confirmations or blocks token can name. */
export type SettingsTextNetwork =
  | "base"
  | "polygon"
  | "arbitrum"
  | "bsc"
  | "solana"
  | "bitcoin"
  | "litecoin"
  | "dogecoin"
  | "tron";

export const SETTINGS_TEXT_NETWORKS: readonly SettingsTextNetwork[] = [
  "base",
  "polygon",
  "arbitrum",
  "bsc",
  "solana",
  "bitcoin",
  "litecoin",
  "dogecoin",
  "tron",
];

/** How the text names each network ({{network_list}}). */
export const SETTINGS_TEXT_NETWORK_NAMES: Readonly<Record<SettingsTextNetwork, string>> = Object.freeze({
  base: "Base",
  polygon: "Polygon",
  arbitrum: "Arbitrum One",
  bsc: "BNB Smart Chain",
  solana: "Solana",
  bitcoin: "Bitcoin",
  litecoin: "Litecoin",
  dogecoin: "Dogecoin",
  tron: "TRON",
});

/**
 * Every mainnet network and coin pair ("network:COIN"), in the order of
 * MAINNET_RAILS (rail-controls.ts, which this client-safe module cannot
 * import; a test keeps the two equal). {{coin_list}} lists coins in the order
 * they first appear here.
 */
export const SETTINGS_TEXT_RAILS: readonly string[] = Object.freeze([
  "base:USDC",
  "base:USDT",
  "base:EURC",
  "base:ETH",
  "polygon:USDC",
  "polygon:USDT",
  "polygon:POL",
  "arbitrum:USDC",
  "arbitrum:USDT",
  "arbitrum:ETH",
  "bsc:USDC",
  "bsc:USDT",
  "bsc:BNB",
  "solana:USDC",
  "solana:USDT",
  "solana:EURC",
  "solana:SOL",
  "bitcoin:BTC",
  "litecoin:LTC",
  "dogecoin:DOGE",
  "tron:USDT",
  "tron:TRX",
]);

/**
 * Average seconds per block ({{wait:<net>}}), the avgBlockTimeSec values of
 * chain-constants.ts (a test keeps them equal).
 */
export const SETTINGS_TEXT_BLOCK_SECONDS: Readonly<Record<SettingsTextNetwork, number>> = Object.freeze({
  base: 2,
  polygon: 2,
  arbitrum: 1,
  bsc: 3,
  solana: 0.4,
  bitcoin: 600,
  litecoin: 150,
  dogecoin: 60,
  tron: 3,
});

/**
 * The values behind the tokens. Only the first two are required, so values
 * written before the other tokens existed keep working: a value left out
 * takes its WRITTEN value. getSettingsTextValues() always gives all of them.
 */
export interface SettingsTextValues {
  /** Platform fee balance limit in USD (the default; accounts may have their own). */
  feeLimitUsd: number;
  /**
   * The configured platform fee rate in percent, e.g. 0.5: the standard rate
   * the text describes, which a zero-fee promotion does not change.
   */
  feePercent: number;
  /** White-label surcharge in percent (whitelabel_surcharge_bps / 100). */
  whitelabelSurchargePercent?: number;
  /** Settled volume in USD from which white-label is free. */
  whitelabelFreeThresholdUsd?: number;
  /** Invoice window in minutes. */
  invoiceExpiryMinutes?: number;
  minInvoiceUsd?: number;
  maxInvoiceUsd?: number;
  /** Affiliate share of the platform fee in percent. */
  affiliateSharePercent?: number;
  affiliateMinPayoutUsd?: number;
  /** Mainnet networks with at least one network/coin pair switched on. */
  networkCount?: number;
  /** Distinct coins among the pairs switched on. */
  coinCount?: number;
  /** Network/coin pairs switched on. */
  railCount?: number;
  /** Confirmations each network waits for. */
  confirmations?: Partial<Record<SettingsTextNetwork, number>>;
  /**
   * The network and coin pairs switched on ("base:USDC"), counted with the
   * same rule as railCount. Left out: every pair.
   */
  enabledRails?: readonly string[];
}

/** Every value present: what getSettingsTextValues() returns. */
export interface ResolvedSettingsTextValues extends Required<Omit<SettingsTextValues, "confirmations">> {
  confirmations: Record<SettingsTextNetwork, number>;
}

export const SETTINGS_TOKENS = {
  feeLimit: "{{fee_limit}}",
  feeLimitSales: "{{fee_limit_sales}}",
  feePercent: "{{fee_percent}}",
} as const;

/**
 * The values the current text was written with. Rendering converted text at
 * these values gives back the original text exactly. Also the values used
 * when no settings are available.
 */
export const WRITTEN_SETTINGS_TEXT_VALUES: ResolvedSettingsTextValues = Object.freeze({
  feeLimitUsd: 5,
  feePercent: 0.5,
  whitelabelSurchargePercent: 0.5,
  whitelabelFreeThresholdUsd: 20000,
  invoiceExpiryMinutes: 30,
  minInvoiceUsd: 0.5,
  maxInvoiceUsd: 1000000,
  affiliateSharePercent: 20,
  affiliateMinPayoutUsd: 10,
  networkCount: 9,
  coinCount: 11,
  railCount: 22,
  // The defaults in chain-constants.ts (ALL_SUPPORTED_NETWORKS), which the
  // runtime configuration falls back to; a test keeps them equal.
  confirmations: Object.freeze({
    base: 2,
    polygon: 3,
    arbitrum: 2,
    bsc: 3,
    solana: 1,
    bitcoin: 1,
    litecoin: 2,
    dogecoin: 6,
    tron: 1,
  }),
  enabledRails: SETTINGS_TEXT_RAILS,
});

/** The built-in values: the same object as WRITTEN_SETTINGS_TEXT_VALUES. */
export const DEFAULT_SETTINGS_TEXT_VALUES = WRITTEN_SETTINGS_TEXT_VALUES;

/** Every value, a missing one taken from WRITTEN_SETTINGS_TEXT_VALUES. */
export function resolveSettingsTextValues(values?: SettingsTextValues | null): ResolvedSettingsTextValues {
  const w = WRITTEN_SETTINGS_TEXT_VALUES;
  if (!values) return w;
  if (values === w) return w;
  const confirmations = { ...w.confirmations };
  for (const net of SETTINGS_TEXT_NETWORKS) {
    const n = values.confirmations?.[net];
    if (typeof n === "number") confirmations[net] = n;
  }
  const pick = (v: number | undefined, fallback: number) => (typeof v === "number" ? v : fallback);
  return {
    feeLimitUsd: pick(values.feeLimitUsd, w.feeLimitUsd),
    feePercent: pick(values.feePercent, w.feePercent),
    whitelabelSurchargePercent: pick(values.whitelabelSurchargePercent, w.whitelabelSurchargePercent),
    whitelabelFreeThresholdUsd: pick(values.whitelabelFreeThresholdUsd, w.whitelabelFreeThresholdUsd),
    invoiceExpiryMinutes: pick(values.invoiceExpiryMinutes, w.invoiceExpiryMinutes),
    minInvoiceUsd: pick(values.minInvoiceUsd, w.minInvoiceUsd),
    maxInvoiceUsd: pick(values.maxInvoiceUsd, w.maxInvoiceUsd),
    affiliateSharePercent: pick(values.affiliateSharePercent, w.affiliateSharePercent),
    affiliateMinPayoutUsd: pick(values.affiliateMinPayoutUsd, w.affiliateMinPayoutUsd),
    networkCount: pick(values.networkCount, w.networkCount),
    coinCount: pick(values.coinCount, w.coinCount),
    railCount: pick(values.railCount, w.railCount),
    confirmations,
    enabledRails: Array.isArray(values.enabledRails)
      ? SETTINGS_TEXT_RAILS.filter((key) => values.enabledRails!.includes(key))
      : w.enabledRails,
  };
}

/** "$150", "$12.50", "$1,250": cents only when there are some. */
export function formatUsdForText(value: number): string {
  const amount = Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
  const whole = Math.abs(amount - Math.round(amount)) < 0.000001;
  return `$${amount.toLocaleString("en-US", {
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  })}`;
}

/** "0.5%", "1%", "0.25%". */
export function formatPercentForText(value: number): string {
  const p = Number.isFinite(value) ? Math.round(value * 100) / 100 : 0;
  return `${p.toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;
}

/**
 * Sales (USD) whose fee at `feePercent` reaches `feeLimitUsd`, rounded up to a
 * readable figure (to the dollar under $1,000, the hundred under $10,000, the
 * thousand above), so the fee on the figure always reaches the limit and "is
 * enough to reach" stays true. Null when the rate is not above 0: then no
 * amount of sales reaches the limit.
 */
export function feeLimitSalesUsd(values: Pick<SettingsTextValues, "feeLimitUsd" | "feePercent">): number | null {
  if (!(values.feePercent > 0)) return null;
  const raw = values.feeLimitUsd / (values.feePercent / 100);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const step = raw >= 10_000 ? 1_000 : raw >= 1_000 ? 100 : 1;
  // The tolerance keeps floating point noise (30000.000000000004) from adding a step.
  return Math.ceil(raw / step - 1e-9) * step;
}

/**
 * The figure {{fee_limit_sales}} shows. The sentences holding it state the
 * standard 0.5% rate beside it ("0.5% is added to your fee balance ... which
 * takes {{fee_limit_sales}} of such payments"), so with no rate to compute
 * from (a configured fee of 0) the figure is the one at the built-in rate:
 * the sentence stays whole and agrees with the rate it states.
 */
function feeLimitSalesForText(values: Pick<SettingsTextValues, "feeLimitUsd" | "feePercent">): number {
  return (
    feeLimitSalesUsd(values) ??
    feeLimitSalesUsd({ ...values, feePercent: WRITTEN_SETTINGS_TEXT_VALUES.feePercent }) ??
    0
  );
}

// ---------------------------------------------------------------------------
// Formatting

export type SettingsTokenFlag =
  | "dp2"
  | "dc"
  | "sp"
  | "num"
  | "short"
  | "adj"
  | "noun"
  | "word"
  | "cap"
  | "title"
  | "sec"
  | "cents"
  | "unit"
  | "a";

/** Every flag, in the order buildSettingsToken writes them. */
export const SETTINGS_TOKEN_FLAGS: readonly SettingsTokenFlag[] = [
  "dp2",
  "dc",
  "sp",
  "num",
  "short",
  "adj",
  "noun",
  "word",
  "cap",
  "title",
  "sec",
  "cents",
  "unit",
  "a",
];

type FlagSet = Partial<Record<SettingsTokenFlag, true>>;

const NUMBER_WORDS = [
  "zero",
  "one",
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
  "thirteen",
  "fourteen",
  "fifteen",
  "sixteen",
  "seventeen",
  "eighteen",
  "nineteen",
  "twenty",
] as const;

/** The English word for 0 to 20, else null. */
export function settingsNumberWord(n: number): string | null {
  return Number.isInteger(n) && n >= 0 && n <= 20 ? NUMBER_WORDS[n] : null;
}

/** Rounds away floating point noise (0.1 + 0.2) before formatting. */
function roundTo(value: number, decimals: number): number {
  if (!Number.isFinite(value)) return 0;
  const f = 10 ** decimals;
  // Fifteen significant digits drop the noise of the multiplication at any
  // size (1.005 * 100 is 100.49999999999999, 0.125 is stored as
  // 0.12499999999999999), so a half rounds away from zero the way people
  // round it, and large amounts stay exact (5,000,000.00, not ...00000001).
  const scaled = Number((value * f).toPrecision(15));
  const out = (Math.sign(scaled) * Math.round(Math.abs(scaled))) / f;
  return out === 0 ? 0 : out;
}

/**
 * A plain number: at most `maxDecimals` decimals, trailing zeros dropped down
 * to `minDecimals`, thousands grouped with "," (with "." and a decimal comma
 * when `dc`).
 */
function formatNumberText(
  value: number,
  opts: { minDecimals: number; maxDecimals: number; dc?: boolean; group?: boolean }
): string {
  const v = roundTo(value, opts.maxDecimals);
  const fixed = Math.abs(v).toFixed(opts.maxDecimals);
  const dot = fixed.indexOf(".");
  let int = dot < 0 ? fixed : fixed.slice(0, dot);
  let frac = dot < 0 ? "" : fixed.slice(dot + 1);
  while (frac.length > opts.minDecimals && frac.endsWith("0")) frac = frac.slice(0, -1);
  if (opts.group !== false) int = int.replace(/\B(?=(\d{3})+(?!\d))/g, opts.dc ? "." : ",");
  const sign = v < 0 ? "-" : "";
  return `${sign}${int}${frac ? `${opts.dc ? "," : "."}${frac}` : ""}`;
}

function caseFlags(text: string, flags: FlagSet): string {
  if (flags.title) return text.replace(/(^|[\s-])([a-z])/g, (_, pre: string, c: string) => pre + c.toUpperCase());
  if (flags.cap) return text.replace(/^[a-z]/, (c) => c.toUpperCase());
  return text;
}

function renderPercentValue(value: number, flags: FlagSet): string {
  const s = formatNumberText(value, { minDecimals: flags.dp2 ? 2 : 0, maxDecimals: 2, dc: flags.dc });
  if (flags.num) return s;
  return flags.sp ? `${s} %` : `${s}%`;
}

/** An amount under a dollar in cents: "half a cent", "2.5 cents", "1 cent", "nothing". */
function centsText(value: number): string | null {
  const v = roundTo(value, 6);
  if (Math.abs(v) >= 1) return null;
  const c = roundTo(v * 100, 2);
  if (c === 0) return "nothing";
  if (c === 0.5) return "half a cent";
  if (c === 1) return "1 cent";
  return `${formatNumberText(c, { minDecimals: 0, maxDecimals: 2 })} cents`;
}

function renderMoneyValue(value: number, flags: FlagSet): string {
  if (flags.cents) {
    const cents = centsText(value);
    if (cents !== null) return cents;
  }
  const v = roundTo(value, 2);
  let s: string;
  if (flags.short && Math.abs(v) >= 1000) {
    const big = Math.abs(v) >= 1_000_000;
    s = formatNumberText(v / (big ? 1_000_000 : 1000), { minDecimals: 0, maxDecimals: 2, dc: flags.dc }) + (big ? "M" : "k");
  } else {
    const whole = Math.abs(v - Math.round(v)) < 1e-9;
    s = formatNumberText(v, { minDecimals: flags.dp2 || !whole ? 2 : 0, maxDecimals: 2, dc: flags.dc });
  }
  if (flags.num) return s;
  const neg = s.startsWith("-");
  const abs = neg ? s.slice(1) : s;
  return flags.sp ? `${s} $` : `${neg ? "-" : ""}$${abs}`;
}

function renderUnitsValue(value: number, flags: FlagSet): string {
  return formatNumberText(value, { minDecimals: flags.dp2 ? 2 : 0, maxDecimals: flags.dp2 ? 2 : 8, dc: flags.dc });
}

function countText(n: number, flags: FlagSet): string {
  return (flags.word && settingsNumberWord(n)) || String(n);
}

function renderCountValue(value: number, flags: FlagSet): string {
  const n = Math.max(0, Math.round(Number.isFinite(value) ? value : 0));
  return caseFlags(countText(n, flags), flags);
}

function withNoun(n: number, noun: string, flags: FlagSet): string {
  const num = countText(n, flags);
  return flags.adj ? `${num}-${noun}` : `${num} ${n === 1 ? noun : `${noun}s`}`;
}

function renderBlocksValue(value: number, flags: FlagSet): string {
  const n = Math.max(0, Math.round(Number.isFinite(value) ? value : 0));
  if (flags.num) return String(n);
  if (flags.unit) return caseFlags(n === 1 ? "block" : "blocks", flags);
  return caseFlags(withNoun(n, "block", flags), flags);
}

function renderConfirmationsValue(value: number, flags: FlagSet): string {
  const n = Math.max(0, Math.round(Number.isFinite(value) ? value : 0));
  if (flags.unit) return caseFlags(n === 1 ? "confirmation" : "confirmations", flags);
  return caseFlags(flags.noun ? withNoun(n, "confirmation", flags) : countText(n, flags), flags);
}

/** Minutes (fractions kept to two decimals, so an offset of -1.5 shows "28.5"). */
function renderDurationValue(minutes: number, flags: FlagSet): string {
  const m = Math.max(0, roundTo(Number.isFinite(minutes) ? minutes : 0, 2));
  if (flags.sec) return formatNumberText(m * 60, { minDecimals: 0, maxDecimals: 0 });
  if (flags.num) return formatNumberText(m, { minDecimals: 0, maxDecimals: 2, group: false });
  const hours = Number.isInteger(m) && m >= 60 && m % 60 === 0;
  return caseFlags(withNoun(hours ? m / 60 : m, hours ? "hour" : "minute", flags), flags);
}

/** A wait in seconds: seconds under a minute, else whole minutes (whole hours as hours). */
function renderWaitValue(seconds: number, flags: FlagSet): string {
  const s = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  if (s < 60) return caseFlags(withNoun(Math.max(1, Math.round(s)), "second", flags), flags);
  const m = Math.max(1, Math.round(s / 60));
  const hours = m >= 60 && m % 60 === 0;
  return caseFlags(withNoun(hours ? m / 60 : m, hours ? "hour" : "minute", flags), flags);
}

/** "A, B and C". */
function joinList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * "a" or "an" for a text as it is read aloud: "an 8%", "an 11-minute", "an
 * $18", "an 80,000", "an eight-block", "an hour", but "a 1,100", "a 180",
 * "a 0.8%", "a one-minute".
 */
export function indefiniteArticle(text: string): "a" | "an" {
  const s = text.trim().replace(/^[-−]?[$€£]/, "");
  const digits = /^\d[\d,]*/.exec(s);
  if (digits) {
    const lead = digits[0].split(",")[0];
    return lead.startsWith("8") || lead === "11" || lead === "18" ? "an" : "a";
  }
  if (/^(?:one(?![a-z])|once|uni|use|usu|eu|ewe)/i.test(s)) return "a";
  if (/^(?:hour|honest|honou?r|heir)/i.test(s)) return "an";
  return /^[aeiou]/i.test(s) ? "an" : "a";
}

// ---------------------------------------------------------------------------
// Tokens

type TokenKind =
  | "percent"
  | "money"
  | "units"
  | "bps"
  | "count"
  | "confirmations"
  | "blocks"
  | "duration"
  | "wait"
  | "list";
/** "offset": an optional signed number of minutes ({{invoice_expiry:+2}}). */
type ArgKind = "none" | "amount" | "network" | "offset";

interface TokenDef {
  kind: TokenKind;
  arg: ArgKind;
  value: (v: ResolvedSettingsTextValues, arg: string) => number;
  /** The words of a list token (kind "list"). */
  items?: (v: ResolvedSettingsTextValues) => string[];
}

const KIND_FLAGS: Record<TokenKind, readonly SettingsTokenFlag[]> = {
  percent: ["dp2", "dc", "sp", "num", "cap", "a"],
  money: ["dp2", "dc", "sp", "num", "short", "cents", "cap", "a"],
  units: ["dp2", "dc", "cap", "a"],
  bps: ["cap", "a"],
  count: ["word", "cap", "title", "a"],
  confirmations: ["noun", "adj", "word", "cap", "title", "unit", "a"],
  blocks: ["adj", "num", "word", "cap", "title", "unit", "a"],
  duration: ["adj", "num", "word", "cap", "title", "sec", "a"],
  wait: ["adj", "word", "cap", "title", "a"],
  list: [],
};

const INCOMPATIBLE_FLAGS: ReadonlyArray<readonly [SettingsTokenFlag, SettingsTokenFlag]> = [
  ["dp2", "short"],
  ["num", "adj"],
  ["num", "word"],
  ["num", "sp"],
  ["num", "noun"],
  ["num", "short"],
  ["cents", "dp2"],
  ["cents", "dc"],
  ["cents", "sp"],
  ["cents", "num"],
  ["cents", "short"],
  ["sec", "adj"],
  ["sec", "num"],
  ["sec", "word"],
  ["sec", "title"],
  ["sec", "a"],
  ["sec", "cap"],
  ["unit", "num"],
  ["unit", "word"],
  ["unit", "adj"],
  ["unit", "noun"],
  ["unit", "a"],
];

/** The amount argument: a plain number, or "min", "max" or "threshold" (a setting). */
function amountOf(v: ResolvedSettingsTextValues, arg: string): number {
  if (arg === "min") return v.minInvoiceUsd;
  if (arg === "max") return v.maxInvoiceUsd;
  if (arg === "threshold") return v.whitelabelFreeThresholdUsd;
  return Number(arg);
}

const fee = (v: ResolvedSettingsTextValues, arg: string) => (amountOf(v, arg) * v.feePercent) / 100;

/** Distinct coins among the pairs on, in the order they first appear. */
function coinsOn(v: ResolvedSettingsTextValues): string[] {
  return [...new Set(v.enabledRails.map((key) => key.slice(key.indexOf(":") + 1)))];
}

/** Networks with a pair on, by name. */
function networksOn(v: ResolvedSettingsTextValues): string[] {
  const on = new Set(v.enabledRails.map((key) => key.slice(0, key.indexOf(":"))));
  return SETTINGS_TEXT_NETWORKS.filter((net) => on.has(net)).map((net) => SETTINGS_TEXT_NETWORK_NAMES[net]);
}

const TOKEN_DEFS: Record<string, TokenDef> = {
  fee_percent: { kind: "percent", arg: "none", value: (v) => v.feePercent },
  net_percent: { kind: "percent", arg: "none", value: (v) => 100 - v.feePercent },
  fee_bps: { kind: "bps", arg: "none", value: (v) => v.feePercent * 100 },
  net_bps: { kind: "bps", arg: "none", value: (v) => 10000 - v.feePercent * 100 },
  fee_limit: { kind: "money", arg: "none", value: (v) => v.feeLimitUsd },
  fee_limit_sales: { kind: "money", arg: "none", value: (v) => feeLimitSalesForText(v) },
  wl_surcharge: { kind: "percent", arg: "none", value: (v) => v.whitelabelSurchargePercent },
  wl_free_threshold: { kind: "money", arg: "none", value: (v) => v.whitelabelFreeThresholdUsd },
  wl_total_percent: { kind: "percent", arg: "none", value: (v) => v.feePercent + v.whitelabelSurchargePercent },
  invoice_expiry: {
    kind: "duration",
    arg: "offset",
    value: (v, offset) => v.invoiceExpiryMinutes + (offset ? Number(offset) : 0),
  },
  min_invoice: { kind: "money", arg: "none", value: (v) => v.minInvoiceUsd },
  max_invoice: { kind: "money", arg: "none", value: (v) => v.maxInvoiceUsd },
  affiliate_share: { kind: "percent", arg: "none", value: (v) => v.affiliateSharePercent },
  affiliate_min_payout: { kind: "money", arg: "none", value: (v) => v.affiliateMinPayoutUsd },
  network_count: { kind: "count", arg: "none", value: (v) => v.networkCount },
  coin_count: { kind: "count", arg: "none", value: (v) => v.coinCount },
  rail_count: { kind: "count", arg: "none", value: (v) => v.railCount },
  confirmations: {
    kind: "confirmations",
    arg: "network",
    value: (v, net) => v.confirmations[net as SettingsTextNetwork],
  },
  blocks: { kind: "blocks", arg: "network", value: (v, net) => v.confirmations[net as SettingsTextNetwork] },
  wait: {
    kind: "wait",
    arg: "network",
    value: (v, net) =>
      v.confirmations[net as SettingsTextNetwork] * SETTINGS_TEXT_BLOCK_SECONDS[net as SettingsTextNetwork],
  },
  fee_of: { kind: "money", arg: "amount", value: (v, a) => fee(v, a) },
  net_of: { kind: "money", arg: "amount", value: (v, a) => amountOf(v, a) - fee(v, a) },
  fee_units: { kind: "units", arg: "amount", value: (v, a) => fee(v, a) },
  net_units: { kind: "units", arg: "amount", value: (v, a) => amountOf(v, a) - fee(v, a) },
  wl_fee_of: { kind: "money", arg: "amount", value: (v, a) => (amountOf(v, a) * v.whitelabelSurchargePercent) / 100 },
  wl_total_of: {
    kind: "money",
    arg: "amount",
    value: (v, a) => (amountOf(v, a) * (v.feePercent + v.whitelabelSurchargePercent)) / 100,
  },
  wl_months: {
    kind: "count",
    arg: "amount",
    value: (v, a) => {
      const monthly = amountOf(v, a);
      if (!(monthly > 0) || !(v.whitelabelFreeThresholdUsd > 0)) return 0;
      // The tolerance keeps floating point noise from adding a month.
      return Math.ceil(v.whitelabelFreeThresholdUsd / monthly - 1e-9);
    },
  },
  affiliate_of: {
    kind: "money",
    arg: "amount",
    value: (v, a) => (fee(v, a) * v.affiliateSharePercent) / 100,
  },
  coin_list: { kind: "list", arg: "none", value: () => 0, items: coinsOn },
  network_list: { kind: "list", arg: "none", value: () => 0, items: networksOn },
};

/** Every token name, for documentation and leak tests. */
export const SETTINGS_TOKEN_NAMES: readonly string[] = Object.keys(TOKEN_DEFS);

const KNOWN_NAMES = new Set(SETTINGS_TOKEN_NAMES);
const NETWORK_SET = new Set<string>(SETTINGS_TEXT_NETWORKS);
const AMOUNT_ARG = /^\d+(?:\.\d+)?$/;
const NAMED_AMOUNTS = new Set(["min", "max", "threshold"]);
const OFFSET_ARG = /^[+-]\d+(?:\.\d+)?$/;

/** A token as written: `{{name:arg,flag}}`. Names and flags are lower case. */
const TOKEN_PATTERN = /\{\{([a-z][a-z0-9_]*)(?::([+-]?[a-z0-9_.]+))?((?:,[a-z0-9]+)*)\}\}/g;

/** Looser, for finding our names in tokens that are malformed. */
const OUR_NAME_PATTERN = /\{\{([a-z][a-z0-9_]*)(?=[:,}])[^{}\s]{0,80}?\}\}/g;

export interface ParsedSettingsToken {
  name: string;
  arg: string | null;
  flags: SettingsTokenFlag[];
}

function parseParts(name: string, arg: string | undefined, flagText: string): ParsedSettingsToken | null {
  const def = TOKEN_DEFS[name];
  if (!def) return null;
  if (def.arg === "none" && arg !== undefined) return null;
  if (def.arg === "offset" && arg !== undefined && !(OFFSET_ARG.test(arg) && Number.isFinite(Number(arg)))) return null;
  if (
    def.arg === "amount" &&
    (arg === undefined || !(NAMED_AMOUNTS.has(arg) || (AMOUNT_ARG.test(arg) && Number.isFinite(Number(arg)))))
  ) {
    return null;
  }
  if (def.arg === "network" && (arg === undefined || !NETWORK_SET.has(arg))) return null;
  const flags = flagText ? flagText.slice(1).split(",") : [];
  const allowed = KIND_FLAGS[def.kind];
  for (const f of flags) if (!(allowed as readonly string[]).includes(f)) return null;
  const set = new Set(flags);
  for (const [a, b] of INCOMPATIBLE_FLAGS) if (set.has(a) && set.has(b)) return null;
  // "adj" on confirmations needs the noun ("6-confirmation").
  if (def.kind === "confirmations" && set.has("adj") && !set.has("noun")) return null;
  return { name, arg: arg ?? null, flags: flags as SettingsTokenFlag[] };
}

/** The parts of one token, or null when it is not a valid token. */
export function parseSettingsToken(token: string): ParsedSettingsToken | null {
  const m = /^\{\{([a-z][a-z0-9_]*)(?::([+-]?[a-z0-9_.]+))?((?:,[a-z0-9]+)*)\}\}$/.exec(token);
  return m ? parseParts(m[1], m[2], m[3]) : null;
}

/** `{{name:arg,flags}}` with the flags in their usual order. */
export function buildSettingsToken(name: string, arg?: string | number | null, flags: readonly SettingsTokenFlag[] = []): string {
  const ordered = SETTINGS_TOKEN_FLAGS.filter((f) => flags.includes(f));
  return `{{${name}${arg !== undefined && arg !== null ? `:${arg}` : ""}${ordered.map((f) => `,${f}`).join("")}}}`;
}

function renderParsed(t: ParsedSettingsToken, v: ResolvedSettingsTextValues): string {
  const flags: FlagSet = {};
  for (const f of t.flags) flags[f] = true;
  if (!flags.a) return renderCore(t, v, flags);
  // With the article, "cap" capitalises the article ("A 30-minute"), and the
  // value keeps its own case.
  const core = renderCore(t, v, { ...flags, a: undefined, cap: undefined });
  const article = indefiniteArticle(core);
  return `${flags.cap ? "A" : "a"}${article === "an" ? "n" : ""} ${core}`;
}

function renderCore(t: ParsedSettingsToken, v: ResolvedSettingsTextValues, flags: FlagSet): string {
  const def = TOKEN_DEFS[t.name];
  if (def.kind === "list") return joinList(def.items ? def.items(v) : []);
  const value = def.value(v, t.arg ?? "");
  switch (def.kind) {
    case "percent":
      return renderPercentValue(value, flags);
    case "money":
      return renderMoneyValue(value, flags);
    case "units":
      return renderUnitsValue(value, flags);
    case "bps":
      return String(Math.round(Number.isFinite(value) ? value : 0));
    case "count":
      return renderCountValue(value, flags);
    case "confirmations":
      return renderConfirmationsValue(value, flags);
    case "blocks":
      return renderBlocksValue(value, flags);
    case "duration":
      return renderDurationValue(value, flags);
    case "wait":
      return renderWaitValue(value, flags);
  }
}

/** The text one token shows, or null when it is not a valid token. */
export function renderSettingsToken(token: string, values?: SettingsTextValues | null): string | null {
  const parsed = parseSettingsToken(token);
  return parsed ? renderParsed(parsed, resolveSettingsTextValues(values)) : null;
}

/** True when the text holds at least one valid settings token. */
export function hasSettingsTokens(text: string | null | undefined): boolean {
  if (!text || !text.includes("{{")) return false;
  for (const m of text.matchAll(TOKEN_PATTERN)) {
    if (parseParts(m[1], m[2], m[3])) return true;
  }
  return false;
}

/**
 * Every `{{...}}` in the text that uses one of our names, valid or not, for
 * tests that no token reaches a visitor raw. Liquid and Handlebars variables
 * ("{{ name }}") and other names are not ours and are not listed.
 */
export function findSettingsTokens(text: string | null | undefined): string[] {
  if (!text || !text.includes("{{")) return [];
  const out: string[] = [];
  for (const m of text.matchAll(OUR_NAME_PATTERN)) {
    if (KNOWN_NAMES.has(m[1])) out.push(m[0]);
  }
  return out;
}

function applyResolved(text: string, v: ResolvedSettingsTextValues): string {
  if (!text || !text.includes("{{")) return text;
  return text.replace(TOKEN_PATTERN, (whole: string, name: string, arg: string | undefined, flagText: string) => {
    const parsed = parseParts(name, arg, flagText);
    return parsed ? renderParsed(parsed, v) : whole;
  });
}

/** Replaces every settings token in `text` with the current value. */
export function applySettingsText(text: string, values: SettingsTextValues = WRITTEN_SETTINGS_TEXT_VALUES): string {
  return applyResolved(text, resolveSettingsTextValues(values));
}

function applyDeepResolved<T>(data: T, v: ResolvedSettingsTextValues): T {
  if (typeof data === "string") return applyResolved(data, v) as unknown as T;
  if (Array.isArray(data)) return data.map((item) => applyDeepResolved(item, v)) as unknown as T;
  if (data && typeof data === "object" && Object.getPrototypeOf(data) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      out[key] = applyDeepResolved(value, v);
    }
    return out as T;
  }
  return data;
}

/**
 * The same replacement through every string of a plain data object (arrays
 * and nested objects included), returning a copy. For typed page data such as
 * an integration guide or an FAQ list, applied once on the server before the
 * data reaches components and JSON-LD.
 */
export function applySettingsTextDeep<T>(data: T, values: SettingsTextValues = WRITTEN_SETTINGS_TEXT_VALUES): T {
  return applyDeepResolved(data, resolveSettingsTextValues(values));
}
