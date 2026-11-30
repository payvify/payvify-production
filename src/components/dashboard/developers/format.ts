/**
 * Display helpers shared by the Developers, Webhooks and Security pages. No
 * imports, so server pages, client components and unit tests can use them.
 * Dates are shown in UTC with a "UTC" suffix, in the format the other
 * dashboard pages use ("30 Nov 2026, 14:05 UTC").
 */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** "30 Nov 2026, 14:05 UTC" (with seconds when asked); "" for a missing or invalid date. */
export function formatUtcDateTime(iso: string | null | undefined, opts: { seconds?: boolean } = {}): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  const time = `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}${opts.seconds ? `:${pad2(d.getUTCSeconds())}` : ""}`;
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${time} UTC`;
}

/** "30 Nov 2026"; "" for a missing or invalid date. */
export function formatUtcDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const d = new Date(ms);
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}

/** "just now", "5 minutes ago", "3 hours ago", "2 days ago"; "" when unknown. */
export function formatAge(iso: string | null | undefined, nowMs: number): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  const seconds = Math.max(0, Math.round((nowMs - ms) / 1000));
  if (seconds < 60) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.round(hours / 24);
  return `${days} days ago`;
}

/** The host of a URL ("shop.example.com"), or the text itself when it is not a URL. */
export function urlHost(url: string | null | undefined): string {
  const text = (url || "").trim();
  if (!text) return "";
  try {
    return new URL(text).host || text;
  } catch {
    return text;
  }
}

/** "0x1234ab...cdef" for long values; short values unchanged. */
export function shortenMiddle(value: string | null | undefined, head = 6, tail = 4): string {
  const text = (value || "").trim();
  if (text.length <= head + tail + 3) return text;
  return `${text.slice(0, head)}...${text.slice(-tail)}`;
}

/** Pretty JSON for display; the text as stored when it is not valid JSON. */
export function prettyJson(raw: string | null | undefined): string {
  const text = raw || "";
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}

export interface WebhookAttemptText {
  /** For a table cell: "3 of 5", or "Manual resend" past the last attempt Payvify makes. */
  label: string;
  /** For a sentence: "attempt 3 of 5", or "a manual resend after 5 attempts". */
  phrase: string;
  /** A line under the label, "After 5 attempts"; "" when not past the maximum. */
  detail: string;
  /** True for a delivery after `max` deliveries of its event. */
  beyondMax: boolean;
}

/**
 * How to show a webhook delivery's place among the deliveries of its event
 * (invoice.paid, or the status a resend sent). Payvify makes at most `max`
 * attempts per event, resends included; a resend by hand after that is still
 * sent, and it reads "Manual resend", never "6 of 5".
 */
export function describeWebhookAttempt(attempt: number, max: number): WebhookAttemptText {
  const cap = Number.isFinite(max) && max >= 1 ? Math.floor(max) : 1;
  const n = Number.isFinite(attempt) && attempt >= 1 ? Math.floor(attempt) : 1;
  if (n <= cap) {
    return { label: `${n} of ${cap}`, phrase: `attempt ${n} of ${cap}`, detail: "", beyondMax: false };
  }
  return {
    label: "Manual resend",
    phrase: `a manual resend after ${cap} attempts`,
    detail: `After ${cap} attempts`,
    beyondMax: true,
  };
}

/** 0.923 -> "92.3%"; "No deliveries" when nothing was sent. */
export function formatRate(ok: number, total: number): string {
  if (!total) return "No deliveries";
  const pct = (ok / total) * 100;
  return `${pct >= 99.95 || pct === 0 ? pct.toFixed(0) : pct.toFixed(1)}%`;
}
