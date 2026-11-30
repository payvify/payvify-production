import { WEBHOOK_MAX_ATTEMPTS, webhookRetryBackoffMs } from "@/lib/webhooks";

/**
 * The rules behind /dashboard/webhooks: its filters (kept in the URL), and
 * when the next automatic retry of a delivery happens. The retry rules mirror
 * listWebhookRetryCandidates in webhooks.ts, which the payment sweep runs
 * every 15 minutes. Server-side only (webhooks.ts reads the database), but
 * pure: nothing here runs a query.
 */

export const WEBHOOK_PAGE_SIZE = 25;

/** How often the payment sweep runs; a due retry is sent by the next run. */
export const WEBHOOK_SWEEP_INTERVAL_MINUTES = 15;

/** A failed delivery older than this is not retried any more (RETRY_LOOKBACK_MS in webhooks.ts). */
export const WEBHOOK_RETRY_LOOKBACK_MS = 7 * 24 * 60 * 60_000;

export const WEBHOOK_EVENTS = ["invoice.paid", "invoice.confirming", "invoice.pending", "invoice.expired"] as const;
export type WebhookEventName = (typeof WEBHOOK_EVENTS)[number];

export const WEBHOOK_EVENT_LABELS: Record<WebhookEventName, string> = {
  "invoice.paid": "invoice.paid",
  "invoice.confirming": "invoice.confirming (resend)",
  "invoice.pending": "invoice.pending (resend)",
  "invoice.expired": "invoice.expired (resend)",
};

export type WebhookResultFilter = "" | "success" | "failure";

export interface WebhookFilters {
  /** One of the merchant's store ids, or "" for all stores. */
  store: string;
  result: WebhookResultFilter;
  event: "" | WebhookEventName;
  /** UTC days, YYYY-MM-DD, or "". */
  from: string;
  to: string;
  /** Part of an invoice id or order id. */
  q: string;
  page: number;
}

export type SearchParamsInput = Record<string, string | string[] | undefined>;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value) ?? "";
}

/** A real calendar day "YYYY-MM-DD" (2020 to 2100), otherwise "". */
export function parseUtcDay(raw: string): string {
  const text = (raw || "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!m) return "";
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (y < 2020 || y > 2100 || mo < 1 || mo > 12 || d < 1) return "";
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? text : "";
}

/** The filters from the URL. A store id counts only when it is one of `storeIds`. */
export function parseWebhookFilters(params: SearchParamsInput, storeIds: readonly string[]): WebhookFilters {
  const store = first(params.store).trim();
  const result = first(params.result).trim();
  const event = first(params.event).trim();
  let from = parseUtcDay(first(params.from));
  let to = parseUtcDay(first(params.to));
  if (from && to && from > to) [from, to] = [to, from];
  const page = Number.parseInt(first(params.page), 10);
  return {
    store: storeIds.includes(store) ? store : "",
    result: result === "success" || result === "failure" ? result : "",
    event: (WEBHOOK_EVENTS as readonly string[]).includes(event) ? (event as WebhookEventName) : "",
    from,
    to,
    q: first(params.q).replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 128),
    page: Number.isFinite(page) && page >= 1 ? Math.min(page, 10_000) : 1,
  };
}

export function hasActiveWebhookFilters(f: WebhookFilters): boolean {
  return Boolean(f.store || f.result || f.event || f.from || f.to || f.q);
}

/** "?store=...&page=2" for links that keep the filters; "" when there is nothing to keep. */
export function webhookFiltersToQuery(f: WebhookFilters, overrides: Partial<WebhookFilters> = {}): string {
  const merged = { ...f, ...overrides };
  const qs = new URLSearchParams();
  if (merged.q) qs.set("q", merged.q);
  if (merged.store) qs.set("store", merged.store);
  if (merged.result) qs.set("result", merged.result);
  if (merged.event) qs.set("event", merged.event);
  if (merged.from) qs.set("from", merged.from);
  if (merged.to) qs.set("to", merged.to);
  if (merged.page && merged.page > 1) qs.set("page", String(merged.page));
  const text = qs.toString();
  return text ? `?${text}` : "";
}

/** Start of a UTC day and start of the day after it, as ISO strings (created_at is ISO text). */
export function utcDayBounds(day: string): { start: string; nextStart: string } | null {
  if (!parseUtcDay(day)) return null;
  const [y, m, d] = day.split("-").map(Number);
  return {
    start: new Date(Date.UTC(y, m - 1, d)).toISOString(),
    nextStart: new Date(Date.UTC(y, m - 1, d + 1)).toISOString(),
  };
}

/** For an ILIKE '%...%' search: the text with %, _ and \ escaped. */
export function escapeLikePattern(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function pageCount(total: number, pageSize = WEBHOOK_PAGE_SIZE): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / pageSize));
}

/** Page numbers to link, with "gap" where some are left out: 1 ... 4 5 6 ... 20. */
export function paginationItems(page: number, pages: number): Array<number | "gap"> {
  if (pages <= 7) return Array.from({ length: pages }, (_, i) => i + 1);
  const items: Array<number | "gap"> = [1];
  const start = Math.max(2, page - 1);
  const end = Math.min(pages - 1, page + 1);
  if (start > 2) items.push("gap");
  for (let p = start; p <= end; p++) items.push(p);
  if (end < pages - 1) items.push("gap");
  items.push(pages);
  return items;
}

/** What one delivery row says about automatic retries. */
export type NextRetry =
  /** This delivery got a 2xx answer. */
  | { kind: "delivered" }
  /** A later delivery of the same event exists; look there. */
  | { kind: "superseded" }
  /** Another delivery of this event got a 2xx answer, so there are no automatic retries. */
  | { kind: "event_delivered" }
  /** The invoice has a different status now; only its current event is retried. */
  | { kind: "event_changed"; status: string }
  /** WEBHOOK_MAX_ATTEMPTS deliveries of the event failed: no more automatic retries. */
  | { kind: "exhausted"; attempts: number }
  /** The last failure is older than the retry window (7 days). */
  | { kind: "expired_window" }
  /** Fee balance payments and payloads of another shape are never retried. */
  | { kind: "not_retried" }
  /** The next attempt, `attempt` of the maximum, is sent by the first sweep at or after `at`. */
  | { kind: "scheduled"; at: string; due: boolean; attempt: number };

export function describeNextRetry(input: {
  success: boolean;
  /** The delivery's event (invoice.<status>), or null when the payload has another shape. */
  event: string | null;
  invoiceStatus: string;
  invoiceKind?: string | null;
  /** Position of this delivery among the deliveries of its event, from 1. */
  eventAttempt: number;
  /** Deliveries of this event so far, manual resends included. */
  eventAttempts: number;
  /** Whether any delivery of this event got a 2xx answer. */
  eventAnySuccess: boolean;
  /** When the latest delivery of this event was made (ISO). */
  lastAttemptAt: string;
  nowMs: number;
  maxAttempts?: number;
}): NextRetry {
  const max = input.maxAttempts ?? WEBHOOK_MAX_ATTEMPTS;
  if (input.success) return { kind: "delivered" };
  if (input.eventAttempt < input.eventAttempts) return { kind: "superseded" };
  if (!input.event || input.invoiceKind === "fee_settlement") return { kind: "not_retried" };
  if (input.eventAnySuccess) return { kind: "event_delivered" };
  if (input.event !== `invoice.${input.invoiceStatus}`) {
    return { kind: "event_changed", status: input.invoiceStatus };
  }
  if (input.eventAttempts >= max) return { kind: "exhausted", attempts: input.eventAttempts };
  const last = Date.parse(input.lastAttemptAt);
  if (!Number.isFinite(last)) return { kind: "not_retried" };
  if (input.nowMs - last > WEBHOOK_RETRY_LOOKBACK_MS) return { kind: "expired_window" };
  const atMs = last + webhookRetryBackoffMs(input.eventAttempts);
  return {
    kind: "scheduled",
    at: new Date(atMs).toISOString(),
    due: input.nowMs >= atMs,
    attempt: input.eventAttempts + 1,
  };
}
