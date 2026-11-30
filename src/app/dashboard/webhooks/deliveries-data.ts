import { query, queryOne } from "@/lib/db";
import { WEBHOOK_EVENT_SQL_PATTERN, WEBHOOK_MAX_ATTEMPTS } from "@/lib/webhooks";
import {
  WEBHOOK_PAGE_SIZE,
  WEBHOOK_RETRY_LOOKBACK_MS,
  escapeLikePattern,
  utcDayBounds,
  type WebhookFilters,
} from "@/components/dashboard/webhooks/delivery-model";

/**
 * Queries behind /dashboard/webhooks. Every query is limited to the store ids
 * the caller passes (the merchant's own, from getMerchantContext) and leaves
 * out test-network invoices. `signature` is never selected.
 *
 * The statements are static (optional filters are NULL when unused), so
 * scripts/validate-sql.cjs checks them against the schema. Parameters of the
 * delivery queries:
 *   $1 event pattern (WEBHOOK_EVENT_SQL_PATTERN), $2 store ids (text[]),
 *   $3 success 1/0 or NULL, $4 event or NULL, $5 sent from (ISO) or NULL,
 *   $6 sent before (ISO) or NULL, $7 ILIKE pattern or NULL,
 *   then $8 limit and $9 offset for a page.
 * A search uses LIKE's default escape character, the backslash
 * (escapeLikePattern).
 */

export interface WebhookDeliveryRow {
  id: string;
  invoice_id: string;
  merchant_id: string;
  target_url: string;
  http_status: number | null;
  response_body: string;
  payload_json: string;
  success: number;
  created_at: string;
  /** invoice.<status>, read from the stored payload; null for another shape. */
  event: string | null;
  order_id: string;
  invoice_status: string;
  invoice_kind: string | null;
  /** Position of this delivery among the deliveries of its event, from 1. */
  event_attempt: number;
  event_attempts: number;
  event_any_success: number;
  event_last_at: string;
}

function filterParams(scope: readonly string[], f: WebhookFilters): unknown[] {
  const from = f.from ? utcDayBounds(f.from) : null;
  const to = f.to ? utcDayBounds(f.to) : null;
  return [
    WEBHOOK_EVENT_SQL_PATTERN,
    [...scope],
    f.result === "success" ? 1 : f.result === "failure" ? 0 : null,
    f.event || null,
    from ? from.start : null,
    to ? to.nextStart : null,
    f.q ? `%${escapeLikePattern(f.q)}%` : null,
  ];
}

const COUNT_DELIVERIES_SQL = `SELECT COUNT(*)::int AS total
     FROM webhook_logs w
     JOIN invoices i ON i.id = w.invoice_id
     WHERE w.merchant_id = ANY($2::text[])
       AND COALESCE(i.network, '') <> 'base_sepolia'
       AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
       AND ($3::int IS NULL OR w.success = $3::int)
       AND ($4::text IS NULL OR substring(w.payload_json from $1::text) = $4::text)
       AND ($5::text IS NULL OR w.created_at >= $5::text)
       AND ($6::text IS NULL OR w.created_at < $6::text)
       AND ($7::text IS NULL OR w.invoice_id ILIKE $7::text OR i.order_id ILIKE $7::text)`;

const PAGE_DELIVERIES_SQL = `WITH page AS (
       SELECT w.id, w.invoice_id, w.merchant_id, w.target_url, w.http_status,
              LEFT(COALESCE(w.response_body, ''), 1000) AS response_body,
              w.payload_json, w.success, w.created_at,
              substring(w.payload_json from $1::text) AS event,
              i.order_id, i.status AS invoice_status, i.kind AS invoice_kind
       FROM webhook_logs w
       JOIN invoices i ON i.id = w.invoice_id
       WHERE w.merchant_id = ANY($2::text[])
         AND COALESCE(i.network, '') <> 'base_sepolia'
         AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
         AND ($3::int IS NULL OR w.success = $3::int)
         AND ($4::text IS NULL OR substring(w.payload_json from $1::text) = $4::text)
         AND ($5::text IS NULL OR w.created_at >= $5::text)
         AND ($6::text IS NULL OR w.created_at < $6::text)
         AND ($7::text IS NULL OR w.invoice_id ILIKE $7::text OR i.order_id ILIKE $7::text)
       ORDER BY w.created_at DESC, w.id DESC
       LIMIT $8 OFFSET $9
     )
     SELECT page.*, ev.event_attempt, ev.event_attempts, ev.event_any_success, ev.event_last_at
     FROM page
     LEFT JOIN LATERAL (
       SELECT COUNT(*) FILTER (
                WHERE w2.created_at < page.created_at
                   OR (w2.created_at = page.created_at AND w2.id <= page.id)
              )::int AS event_attempt,
              COUNT(*)::int AS event_attempts,
              COALESCE(MAX(w2.success), 0)::int AS event_any_success,
              MAX(w2.created_at) AS event_last_at
       FROM webhook_logs w2
       WHERE w2.invoice_id = page.invoice_id
         AND substring(w2.payload_json from $1::text) IS NOT DISTINCT FROM page.event
     ) ev ON true
     ORDER BY page.created_at DESC, page.id DESC`;

export async function countWebhookDeliveries(scope: readonly string[], f: WebhookFilters): Promise<number> {
  if (scope.length === 0) return 0;
  const row = await queryOne<{ total: number }>(COUNT_DELIVERIES_SQL, filterParams(scope, f));
  return Number(row?.total ?? 0);
}

export async function loadWebhookDeliveries(
  scope: readonly string[],
  f: WebhookFilters,
  page: number
): Promise<WebhookDeliveryRow[]> {
  if (scope.length === 0) return [];
  const offset = (Math.max(1, Math.floor(page)) - 1) * WEBHOOK_PAGE_SIZE;
  const rows = await query<WebhookDeliveryRow>(PAGE_DELIVERIES_SQL, [
    ...filterParams(scope, f),
    WEBHOOK_PAGE_SIZE,
    offset,
  ]);
  return rows.map((r) => ({
    ...r,
    http_status: r.http_status === null || r.http_status === undefined ? null : Number(r.http_status),
    success: Number(r.success),
    event_attempt: Number(r.event_attempt ?? 1),
    event_attempts: Number(r.event_attempts ?? 1),
    event_any_success: Number(r.event_any_success ?? 0),
    event_last_at: r.event_last_at || r.created_at,
  }));
}

export interface WebhookHealth {
  total7d: number;
  ok7d: number;
  total30d: number;
  ok30d: number;
  /** Current events with failed deliveries that automatic retries will try again. */
  retrying: number;
  /** Current events that failed all WEBHOOK_MAX_ATTEMPTS deliveries (last 7 days). */
  gaveUp: number;
}

/** $1 store ids, $2 seven days ago (ISO), $3 thirty days ago (ISO). */
const DELIVERY_RATES_SQL = `SELECT
       COUNT(*) FILTER (WHERE w.created_at >= $2::text)::int AS total_7d,
       COUNT(*) FILTER (WHERE w.created_at >= $2::text AND w.success = 1)::int AS ok_7d,
       COUNT(*)::int AS total_30d,
       COUNT(*) FILTER (WHERE w.success = 1)::int AS ok_30d
     FROM webhook_logs w
     JOIN invoices i ON i.id = w.invoice_id
     WHERE w.merchant_id = ANY($1::text[])
       AND w.created_at >= $3::text
       AND COALESCE(i.network, '') <> 'base_sepolia'`;

/**
 * The selection of listWebhookRetryCandidates (webhooks.ts), limited to these
 * stores and counted instead of listed. $1 event pattern, $2 store ids,
 * $3 start of the retry window (ISO), $4 WEBHOOK_MAX_ATTEMPTS.
 */
const PENDING_RETRIES_SQL = `WITH recent AS (
       SELECT DISTINCT invoice_id
       FROM webhook_logs
       WHERE merchant_id = ANY($2::text[]) AND created_at > $3::text AND success = 0
     ),
     per_event AS (
       SELECT w.invoice_id,
              substring(w.payload_json from $1::text) AS event,
              COUNT(*)::int AS attempts,
              MAX(w.success)::int AS any_success
       FROM webhook_logs w
       JOIN recent r ON r.invoice_id = w.invoice_id
       GROUP BY w.invoice_id, substring(w.payload_json from $1::text)
     )
     SELECT COUNT(*) FILTER (WHERE pe.attempts < $4::int)::int AS retrying,
            COUNT(*) FILTER (WHERE pe.attempts >= $4::int)::int AS gave_up
     FROM per_event pe
     JOIN invoices i ON i.id = pe.invoice_id
     WHERE pe.event = 'invoice.' || i.status
       AND pe.any_success = 0
       AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
       AND COALESCE(i.network, '') <> 'base_sepolia'`;

export async function loadWebhookHealth(scope: readonly string[], nowMs: number): Promise<WebhookHealth> {
  if (scope.length === 0) return { total7d: 0, ok7d: 0, total30d: 0, ok30d: 0, retrying: 0, gaveUp: 0 };
  const ids = [...scope];
  const since7 = new Date(nowMs - 7 * 24 * 60 * 60_000).toISOString();
  const since30 = new Date(nowMs - 30 * 24 * 60 * 60_000).toISOString();
  const windowStart = new Date(nowMs - WEBHOOK_RETRY_LOOKBACK_MS).toISOString();

  const [r, q] = await Promise.all([
    queryOne<{ total_7d: number; ok_7d: number; total_30d: number; ok_30d: number }>(DELIVERY_RATES_SQL, [
      ids,
      since7,
      since30,
    ]),
    queryOne<{ retrying: number; gave_up: number }>(PENDING_RETRIES_SQL, [
      WEBHOOK_EVENT_SQL_PATTERN,
      ids,
      windowStart,
      WEBHOOK_MAX_ATTEMPTS,
    ]),
  ]);
  return {
    total7d: Number(r?.total_7d ?? 0),
    ok7d: Number(r?.ok_7d ?? 0),
    total30d: Number(r?.total_30d ?? 0),
    ok30d: Number(r?.ok_30d ?? 0),
    retrying: Number(q?.retrying ?? 0),
    gaveUp: Number(q?.gave_up ?? 0),
  };
}

/** The latest delivery of each store, for the endpoint lists. $1 store ids. */
const LAST_DELIVERY_SQL = `SELECT DISTINCT ON (merchant_id) merchant_id, success, http_status, created_at
     FROM webhook_logs
     WHERE merchant_id = ANY($1::text[])
     ORDER BY merchant_id, created_at DESC`;

export async function loadLastDeliveryByStore(
  scope: readonly string[]
): Promise<Record<string, { success: boolean; httpStatus: number | null; createdAt: string }>> {
  if (scope.length === 0) return {};
  const rows = await query<{ merchant_id: string; success: number; http_status: number | null; created_at: string }>(
    LAST_DELIVERY_SQL,
    [[...scope]]
  );
  const out: Record<string, { success: boolean; httpStatus: number | null; createdAt: string }> = {};
  for (const row of rows) {
    out[row.merchant_id] = {
      success: Number(row.success) === 1,
      httpStatus: row.http_status === null || row.http_status === undefined ? null : Number(row.http_status),
      createdAt: row.created_at,
    };
  }
  return out;
}
