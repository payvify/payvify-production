/**
 * Labels and formatting for payment links, invoice links and the public
 * payment page. Pure: safe to import from client components and tests.
 */

/** What a payer is told when a locked link's values were edited (API 400 and page text). */
export const PAYMENT_LINK_CHANGED_MESSAGE =
  "This payment link was changed. Ask the seller for a new link.";

/**
 * The create button of the one-off invoice link generator. An invoice link is
 * for one payment and expires, so it is never called a payment link: payment
 * links are the ones that never expire (/dashboard/links).
 */
export const INVOICE_LINK_SUBMIT_LABEL = "Create invoice link";

/** Where a payment on the public page (/@username) came from, as its invoice records it. */
export type PaymentPageOrigin = "locked_link" | "payment_page";

/**
 * Reads the metadata the public pay API stores (source
 * "public_freelancer_profile", amount_locked): "locked_link" when the payer
 * came through a payment link whose signature was valid, "payment_page" for
 * any other payment started on the public page (the amount was not locked),
 * null for every other invoice or unreadable metadata. Pure.
 */
export function paymentPageOrigin(metadataJson: string | null | undefined): PaymentPageOrigin | null {
  if (!metadataJson) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(metadataJson);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const meta = parsed as Record<string, unknown>;
  if (meta.source !== "public_freelancer_profile") return null;
  return meta.amount_locked === true ? "locked_link" : "payment_page";
}

/** Every mainnet network/coin pair, named as the store plugins name them. */
export const RAIL_LABELS: Readonly<Record<string, string>> = {
  "base:USDC": "USDC on Base",
  "base:USDT": "USDT on Base",
  "base:EURC": "EURC on Base",
  "base:ETH": "ETH on Base",
  "polygon:USDC": "USDC on Polygon",
  "polygon:USDT": "USDT on Polygon",
  "polygon:POL": "POL on Polygon",
  "arbitrum:USDC": "USDC on Arbitrum One",
  "arbitrum:USDT": "USDT on Arbitrum One",
  "arbitrum:ETH": "ETH on Arbitrum One",
  "bsc:USDC": "USDC on BNB Smart Chain",
  "bsc:USDT": "USDT on BNB Smart Chain",
  "bsc:BNB": "BNB on BNB Smart Chain",
  "solana:USDC": "USDC on Solana",
  "solana:USDT": "USDT on Solana",
  "solana:EURC": "EURC on Solana",
  "solana:SOL": "SOL on Solana",
  "bitcoin:BTC": "Bitcoin (BTC)",
  "litecoin:LTC": "Litecoin (LTC)",
  "dogecoin:DOGE": "Dogecoin (DOGE)",
  "tron:USDT": "USDT on TRON (TRC-20)",
  "tron:TRX": "TRON (TRX)",
};

/** Network names used in coin lists. */
export const NETWORK_LABELS: Readonly<Record<string, string>> = {
  base: "Base",
  polygon: "Polygon",
  arbitrum: "Arbitrum One",
  bsc: "BNB Smart Chain",
  solana: "Solana",
  bitcoin: "Bitcoin",
  litecoin: "Litecoin",
  dogecoin: "Dogecoin",
  tron: "TRON",
};

/** Every coin Payvify accepts, with its full name. */
export const COIN_LABELS: Readonly<Record<string, string>> = {
  USDC: "USDC (USD Coin)",
  USDT: "USDT (Tether USD)",
  EURC: "EURC (Euro Coin)",
  ETH: "ETH (Ether)",
  POL: "POL (Polygon)",
  BNB: "BNB (BNB Chain)",
  SOL: "SOL (Solana)",
  BTC: "BTC (Bitcoin)",
  LTC: "LTC (Litecoin)",
  DOGE: "DOGE (Dogecoin)",
  TRX: "TRX (TRON)",
};

export function railLabel(key: string): string {
  if (!key) return "Any coin";
  if (RAIL_LABELS[key]) return RAIL_LABELS[key];
  const [network, currency] = key.split(":");
  return `${currency || key} on ${NETWORK_LABELS[network] || network}`;
}

export function coinLabel(currency: string): string {
  return COIN_LABELS[currency] || currency;
}

export type LinkCurrency = "USD" | "EUR";

/** "$1,234.50" or "€1,234.50". */
export function formatLinkAmount(amount: number, currency: LinkCurrency | string): string {
  const symbol = currency === "EUR" ? "€" : "$";
  const sign = amount < 0 ? "-" : "";
  const text = Math.abs(amount).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${sign}${symbol}${text}`;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** The visible text of a pay button. */
export function payButtonLabel(params: {
  amount?: number | null;
  currency?: LinkCurrency | string;
}): string {
  if (params.amount && params.amount > 0) {
    return `Pay ${formatLinkAmount(params.amount, params.currency || "USD")} with crypto`;
  }
  return "Pay with crypto";
}

/** Inline styles of the pay button; also used for its preview in the dashboard. */
export const PAY_BUTTON_STYLE = {
  display: "inline-block",
  boxSizing: "border-box",
  padding: "12px 24px",
  borderRadius: "10px",
  border: "2px solid #047857",
  backgroundColor: "#047857",
  color: "#ffffff",
  // Unquoted family names are valid CSS and keep the pasted HTML free of quotes.
  fontFamily: "-apple-system, BlinkMacSystemFont, Segoe UI, Roboto, Helvetica, Arial, sans-serif",
  fontSize: "16px",
  fontWeight: 600,
  lineHeight: 1.25,
  textAlign: "center",
  textDecoration: "none",
} as const;

function toCssText(style: Readonly<Record<string, string | number>>): string {
  return Object.entries(style)
    .map(([key, value]) => `${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}:${value}`)
    .join(";");
}

/**
 * A self-contained HTML link styled as a button, to paste into Wix,
 * Squarespace, Webflow, WordPress or any page. Inline styles only (no
 * script, no external CSS), so it looks the same everywhere. It opens in a
 * new tab because Wix and some builders show pasted HTML inside a frame.
 * White on #047857 has a contrast ratio above 5:1.
 */
export function buildPayButtonHtml(params: { url: string; label: string }): string {
  const href = escapeHtml(params.url);
  const text = params.label.trim() || "Pay with crypto";
  const label = escapeHtml(text);
  // The accessible name keeps the visible text and says where the link opens.
  const ariaLabel = escapeHtml(`${text} (opens in a new tab)`);
  const style = escapeHtml(toCssText(PAY_BUTTON_STYLE));
  return `<a href="${href}" target="_blank" rel="noopener" aria-label="${ariaLabel}" style="${style}">${label}</a>`;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "30 Nov 2026, 14:05 UTC"; the input as given when it is not a date. */
export function formatUtcDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return String(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}, ${pad(
    date.getUTCHours()
  )}:${pad(date.getUTCMinutes())} UTC`;
}

/** "30 minutes", "1 hour", "1 hour 30 minutes", "24 hours". */
export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  const h = hours === 1 ? "1 hour" : `${hours} hours`;
  const m = rest === 1 ? "1 minute" : `${rest} minutes`;
  if (hours === 0) return m;
  if (rest === 0) return h;
  return `${h} ${m}`;
}
