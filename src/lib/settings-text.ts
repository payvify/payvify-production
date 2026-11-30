/**
 * Values from the super admin settings that public text quotes, written as
 * tokens in the text and replaced when the page is rendered, so a change in
 * the admin shows everywhere at once (guides, docs, blog posts, FAQs, llms.txt).
 *
 *   {{fee_limit}}        the platform fee balance limit, e.g. "$150"
 *   {{fee_limit_sales}}  sales whose platform fee adds up to that limit at the
 *                        configured fee rate, rounded up, e.g. "$30,000"
 *                        (150 / 0.5%); never a phrase, so it always fits the
 *                        sentence around it
 *   {{fee_percent}}      the configured platform fee rate, e.g. "0.5%"
 *
 * Text stored in the database (blog posts, guides) and text in the code
 * (integration guides, /docs, commercial pages) use the same tokens. Pure:
 * safe to import from client components; the values come from the server
 * (getSettingsTextValues in settings-text-server.ts).
 */

export interface SettingsTextValues {
  /** Platform fee balance limit in USD (the default; accounts may have their own). */
  feeLimitUsd: number;
  /**
   * The configured platform fee rate in percent, e.g. 0.5: the standard rate
   * the text describes, which a zero-fee promotion does not change.
   */
  feePercent: number;
}

export const SETTINGS_TOKENS = {
  feeLimit: "{{fee_limit}}",
  feeLimitSales: "{{fee_limit_sales}}",
  feePercent: "{{fee_percent}}",
} as const;

/** The values used when no settings are available (the built-in defaults). */
export const DEFAULT_SETTINGS_TEXT_VALUES: SettingsTextValues = {
  feeLimitUsd: 5,
  feePercent: 0.5,
};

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
export function feeLimitSalesUsd(values: SettingsTextValues): number | null {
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
function feeLimitSalesForText(values: SettingsTextValues): number {
  return (
    feeLimitSalesUsd(values) ??
    feeLimitSalesUsd({ ...values, feePercent: DEFAULT_SETTINGS_TEXT_VALUES.feePercent }) ??
    0
  );
}

const TOKEN_PATTERN = /\{\{(fee_limit_sales|fee_limit|fee_percent)\}\}/g;

/** True when the text holds at least one settings token. */
export function hasSettingsTokens(text: string | null | undefined): boolean {
  if (!text) return false;
  TOKEN_PATTERN.lastIndex = 0;
  return TOKEN_PATTERN.test(text);
}

/** Replaces every settings token in `text` with the current value. */
export function applySettingsText(text: string, values: SettingsTextValues = DEFAULT_SETTINGS_TEXT_VALUES): string {
  if (!text || !text.includes("{{")) return text;
  return text.replace(TOKEN_PATTERN, (_, token: string) => {
    if (token === "fee_limit") return formatUsdForText(values.feeLimitUsd);
    if (token === "fee_percent") return formatPercentForText(values.feePercent);
    return formatUsdForText(feeLimitSalesForText(values));
  });
}

/**
 * The same replacement through every string of a plain data object (arrays
 * and nested objects included), returning a copy. For typed page data such as
 * an integration guide or an FAQ list, applied once on the server before the
 * data reaches components and JSON-LD.
 */
export function applySettingsTextDeep<T>(data: T, values: SettingsTextValues = DEFAULT_SETTINGS_TEXT_VALUES): T {
  if (typeof data === "string") return applySettingsText(data, values) as unknown as T;
  if (Array.isArray(data)) return data.map((item) => applySettingsTextDeep(item, values)) as unknown as T;
  if (data && typeof data === "object" && Object.getPrototypeOf(data) === Object.prototype) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      out[key] = applySettingsTextDeep(value, values);
    }
    return out as T;
  }
  return data;
}
