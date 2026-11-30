import {
  execute,
  query,
  queryOne,
  type InvoiceRow,
  type MerchantRow,
  type WebhookLogRow,
} from "./db";
import { decryptAesGcm, generateId, signWebhookPayload } from "./security";
import { UnsafeOutboundUrlError, postToCallbackUrl } from "./safe-outbound";
import { deferTask } from "./defer";
import { notifyWebhookFailure } from "./telegram-notify";

/**
 * Deliveries of one webhook event (an invoice's `invoice.<status>`) in total:
 * the first attempt and up to four automatic retries. Manual resends of the
 * same event count towards it.
 */
export const WEBHOOK_MAX_ATTEMPTS = 5;

/**
 * Reads the event name from a stored payload, in Postgres (POSIX) and in
 * JavaScript alike. Payloads are written with `event` as their first key (see
 * `buildInvoiceWebhookPayload`), so the stored text always starts with
 * {"event":"invoice.<status>"; a key named `event` inside `metadata` comes
 * later and is never read.
 */
export const WEBHOOK_EVENT_SQL_PATTERN = '^[{]"event":"([A-Za-z0-9_.]+)"';

/** The event a stored payload was sent for, or null for a payload of another shape. */
export function webhookEventFromPayloadJson(payloadJson: string | null | undefined): string | null {
  const match = new RegExp(WEBHOOK_EVENT_SQL_PATTERN).exec(payloadJson || "");
  return match ? match[1] : null;
}

export interface WebhookDispatchResult {
  dispatched: boolean;
  success: boolean;
  httpStatus: number | null;
  logId?: string;
  error?: string;
  /** The event sent, `invoice.<status>`. */
  event?: string;
  /** Which delivery of this event this was, counting earlier ones (1 = first). */
  eventAttempt?: number;
}

/** The signed body of an invoice webhook. The key order is part of the contract. */
export interface InvoiceWebhookPayload {
  event: string;
  invoice_id: string;
  order_id: string;
  merchant_id: string;
  status: InvoiceRow["status"];
  base_amount: number;
  /** The currency the merchant stated the amount in. */
  amount_currency: "USD" | "EUR";
  /** The amount as the merchant stated it, in `amount_currency`; null when not recorded. */
  requested_amount: number | null;
  pay_amount: string;
  merchant_amount: string;
  fee_amount: string;
  fee_percent: number;
  currency: InvoiceRow["currency"];
  network: InvoiceRow["network"];
  settlement_mode: InvoiceRow["settlement_mode"];
  merchant_wallet: string;
  payer_wallet: string | null;
  tx_hash: string | null;
  confirmations: number;
  metadata: Record<string, unknown>;
  paid_at: string | null;
  timestamp: string;
}

/**
 * The webhook body for an invoice as it is now. `timestampIso` is the time of
 * sending; it is inside the signed body so a receiver can refuse old replays.
 */
export function buildInvoiceWebhookPayload(
  invoice: InvoiceRow,
  timestampIso: string
): InvoiceWebhookPayload {
  let parsedMetadata: Record<string, unknown> = {};
  if (invoice.metadata_json) {
    try {
      parsedMetadata = JSON.parse(invoice.metadata_json) as Record<string, unknown>;
    } catch {
      parsedMetadata = {};
    }
  }
  const requested =
    invoice.requested_amount === null || invoice.requested_amount === undefined
      ? null
      : Number(invoice.requested_amount);

  return {
    event: `invoice.${invoice.status}`,
    invoice_id: invoice.id,
    order_id: invoice.order_id,
    merchant_id: invoice.merchant_id,
    status: invoice.status,
    base_amount: Number(invoice.base_amount),
    amount_currency:
      String(invoice.amount_currency || "").toUpperCase() === "EUR" ? "EUR" : "USD",
    requested_amount: requested !== null && Number.isFinite(requested) ? requested : null,
    pay_amount: invoice.pay_amount,
    merchant_amount: invoice.merchant_amount,
    fee_amount: invoice.fee_amount,
    fee_percent: Number(invoice.fee_percent),
    currency: invoice.currency,
    network: invoice.network,
    settlement_mode: invoice.settlement_mode,
    merchant_wallet: invoice.merchant_wallet,
    payer_wallet: invoice.payer_wallet,
    tx_hash: invoice.tx_hash,
    confirmations: Number(invoice.confirmations),
    metadata: parsedMetadata,
    paid_at: invoice.paid_at,
    timestamp: timestampIso,
  };
}

/**
 * Dispatches an HMAC-SHA256 signed JSON webhook payload to the invoice's callback_url
 * (or merchant's fallback callback_url) and records the HTTP response in `webhook_logs`.
 */
export async function dispatchInvoiceWebhook(
  invoiceId: string
): Promise<WebhookDispatchResult> {
  const invoice = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoiceId]
  );

  if (!invoice) {
    return {
      dispatched: false,
      success: false,
      httpStatus: null,
      error: "Invoice not found",
    };
  }

  // A payment of the merchant's own fee balance is between the merchant and
  // the platform: the store's order webhook is never told about it, whether
  // after settlement, on a manual resend or on an admin retry.
  if (invoice.kind === "fee_settlement") {
    return {
      dispatched: false,
      success: false,
      httpStatus: null,
      error: "Fee balance payments are not sent to store webhooks.",
    };
  }

  const merchant = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );

  if (!merchant) {
    return {
      dispatched: false,
      success: false,
      httpStatus: null,
      error: "Merchant store not found",
    };
  }

  // The invoice's own URL, else the store's (a blank one counts as none, as
  // in the retry query).
  const targetUrl =
    (invoice.callback_url || "").trim() || (merchant.callback_url || "").trim();
  if (!targetUrl) {
    return {
      dispatched: false,
      success: false,
      httpStatus: null,
      error: "No callback_url configured on invoice or merchant store",
    };
  }

  let webhookSecret: string;
  try {
    webhookSecret = decryptAesGcm(merchant.webhook_secret_encrypted);
  } catch {
    return {
      dispatched: false,
      success: false,
      httpStatus: null,
      error: "Failed to decrypt merchant webhook secret",
    };
  }

  const payloadObject = buildInvoiceWebhookPayload(invoice, new Date().toISOString());

  // `attempt_number` keeps counting every delivery of the invoice; the retry
  // policy and the merchant's alerts count deliveries of this event only.
  const countRow = await queryOne<{ total: number; same_event: number }>(
    `SELECT COUNT(*)::int AS total,
            COUNT(*) FILTER (WHERE substring(payload_json from $2::text) = $3::text)::int AS same_event
     FROM webhook_logs WHERE invoice_id = $1`,
    [invoice.id, WEBHOOK_EVENT_SQL_PATTERN, payloadObject.event]
  );
  const previousAttempts = Number(countRow?.total ?? 0);
  const eventAttempt = Number(countRow?.same_event ?? 0) + 1;

  const payloadJson = JSON.stringify(payloadObject);
  const signature = signWebhookPayload(payloadJson, webhookSecret);
  const logId = generateId("whlog");

  let httpStatus: number | null = null;
  let responseBody = "";
  let success = false;

  try {
    // The destination is merchant-supplied: public hosts only, no redirects.
    const response = await postToCallbackUrl({
      url: targetUrl,
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Payvify-Webhook-Dispatcher/1.0",
        "X-Payvify-Signature": signature,
        "X-Payvify-Event": payloadObject.event,
        "X-Payvify-Delivery": logId,
      },
      body: payloadJson,
      timeoutMs: 8000,
      maxResponseBytes: 1000,
    });

    httpStatus = response.status;
    responseBody = response.body.slice(0, 1000);
    success = response.status >= 200 && response.status < 300;
    if (response.status >= 300 && response.status < 400) {
      responseBody =
        `Redirects are not followed (HTTP ${response.status}). Point callback_url at the final endpoint. ${responseBody}`.slice(
          0,
          1000
        );
    }
  } catch (err) {
    httpStatus = 0;
    responseBody =
      err instanceof UnsafeOutboundUrlError
        ? `Blocked: ${err.message}`.slice(0, 1000)
        : err instanceof Error
          ? `Network/Connection Error: ${err.message}`.slice(0, 1000)
          : "Webhook connection failed";
    success = false;
  }

  await execute(
    `INSERT INTO webhook_logs (
      id, invoice_id, merchant_id, target_url, payload_json, signature,
      http_status, response_body, attempt_number, success, created_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      logId,
      invoice.id,
      merchant.id,
      targetUrl,
      payloadJson,
      signature,
      httpStatus,
      responseBody,
      previousAttempts + 1,
      success ? 1 : 0,
      new Date().toISOString(),
    ]
  );

  // The merchant hears about the first failure of an event and about giving
  // up on it, not about every retry.
  if (!success && (eventAttempt === 1 || eventAttempt === WEBHOOK_MAX_ATTEMPTS)) {
    deferTask("notify-webhook-failure", () =>
      notifyWebhookFailure({
        invoiceId: invoice.id,
        attempt: eventAttempt,
        maxAttempts: WEBHOOK_MAX_ATTEMPTS,
        httpStatus,
        targetUrl,
      })
    );
  }

  return {
    dispatched: true,
    success,
    httpStatus,
    logId,
    event: payloadObject.event,
    eventAttempt,
  };
}

export async function getMerchantWebhookLogs(
  merchantIds: string[],
  limit = 50
): Promise<WebhookLogRow[]> {
  if (merchantIds.length === 0) return [];
  const placeholders = merchantIds.map((_, idx) => `$${idx + 1}`).join(",");
  return await query<WebhookLogRow>(
    `SELECT * FROM webhook_logs
     WHERE merchant_id IN (${placeholders})
     ORDER BY created_at DESC
     LIMIT $${merchantIds.length + 1}`,
    [...merchantIds, limit]
  );
}

// ---------------------------------------------------------------------------
// Automatic retries (run by the payment sweep every 15 minutes)
// ---------------------------------------------------------------------------

/**
 * Minimum wait before the next delivery of an event that has failed, by the
 * attempts it has had: 2 min, 10 min, 30 min, then 2 h. A retry is made by the
 * first sweep run after the wait. Runs come once in every 15-minute window
 * (Vercel Hobby places each run anywhere in its window), so the first two
 * waits become 15 to 30 minutes in practice; the later ones apply as written,
 * give or take one run.
 */
export function webhookRetryBackoffMs(completedAttempts: number): number {
  if (completedAttempts <= 1) return 2 * 60_000;
  if (completedAttempts === 2) return 10 * 60_000;
  if (completedAttempts === 3) return 30 * 60_000;
  return 120 * 60_000;
}

/**
 * For each number of completed attempts, the latest time (ISO) the last
 * attempt may have been made for a retry to be due now.
 */
export function webhookRetryCutoffs(nowMs: number): {
  afterOne: string;
  afterTwo: string;
  afterThree: string;
  afterFourOrMore: string;
} {
  const at = (attempts: number) =>
    new Date(nowMs - webhookRetryBackoffMs(attempts)).toISOString();
  return {
    afterOne: at(1),
    afterTwo: at(2),
    afterThree: at(3),
    afterFourOrMore: at(4),
  };
}

/** Whether an event with `attempts` deliveries, the last at `lastAttemptAtIso`, is due for another. */
export function isWebhookRetryDue(params: {
  attempts: number;
  lastAttemptAtIso: string;
  nowMs: number;
  maxAttempts?: number;
}): boolean {
  const max = params.maxAttempts ?? WEBHOOK_MAX_ATTEMPTS;
  if (params.attempts < 1 || params.attempts >= max) return false;
  const last = Date.parse(params.lastAttemptAtIso);
  if (!Number.isFinite(last)) return true;
  return params.nowMs - last >= webhookRetryBackoffMs(params.attempts);
}

/** Failed deliveries older than this are not looked at again by the retries. */
const RETRY_LOOKBACK_MS = 7 * 24 * 60 * 60_000;
/** A paid invoice whose webhook was never attempted is sent within this window. */
const NEVER_SENT_LOOKBACK_MS = 24 * 60 * 60_000;
/**
 * ...but not before this long after payment: the delivery that settlement
 * starts in the background may still be under way.
 */
const NEVER_SENT_GRACE_MS = 3 * 60_000;

export interface WebhookRetryCandidate {
  invoiceId: string;
  /** `retry`: the current event failed before; `never_sent`: a paid invoice with no delivery of `invoice.paid`. */
  reason: "retry" | "never_sent";
  /** Deliveries of the current event so far. */
  attempts: number;
}

/**
 * The deliveries due now, at most `limit`:
 *
 * - invoices whose current event (`invoice.<status>`) has no successful
 *   delivery, fewer than WEBHOOK_MAX_ATTEMPTS attempts and a last attempt
 *   older than its backoff; a success for another event (a manual resend
 *   while the invoice was pending, say) does not stop the retries;
 * - paid invoices of the last 24 hours with a webhook URL but no attempt of
 *   `invoice.paid` at all, in case the delivery started at settlement was cut
 *   off before it could be recorded.
 *
 * Fee balance payments are never sent.
 */
export async function listWebhookRetryCandidates(params: {
  nowMs: number;
  limit: number;
}): Promise<WebhookRetryCandidate[]> {
  const limit = Math.max(1, Math.min(200, Math.floor(params.limit)));
  const cutoffs = webhookRetryCutoffs(params.nowMs);

  const neverSent = await query<{ invoice_id: string }>(
    `SELECT i.id AS invoice_id
     FROM invoices i
     JOIN merchants m ON m.id = i.merchant_id
     WHERE i.status = 'paid'
       AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
       AND i.paid_at > $1
       AND i.paid_at <= $2
       AND COALESCE(NULLIF(TRIM(i.callback_url), ''), NULLIF(TRIM(m.callback_url), '')) IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM webhook_logs w
         WHERE w.invoice_id = i.id
           AND substring(w.payload_json from $3::text) = 'invoice.paid'
       )
     ORDER BY i.paid_at ASC
     LIMIT $4`,
    [
      new Date(params.nowMs - NEVER_SENT_LOOKBACK_MS).toISOString(),
      new Date(params.nowMs - NEVER_SENT_GRACE_MS).toISOString(),
      WEBHOOK_EVENT_SQL_PATTERN,
      limit,
    ]
  );

  const retries = await query<{ invoice_id: string; attempts: number }>(
    `WITH recent AS (
       SELECT DISTINCT invoice_id
       FROM webhook_logs
       WHERE created_at > $1 AND success = 0
     ),
     per_event AS (
       SELECT e.invoice_id,
              e.event,
              COUNT(*)::int AS attempts,
              MAX(e.success)::int AS any_success,
              MAX(e.created_at) AS last_attempt_at
       FROM (
         SELECT w.invoice_id,
                substring(w.payload_json from $2::text) AS event,
                w.success,
                w.created_at
         FROM webhook_logs w
         JOIN recent r ON r.invoice_id = w.invoice_id
       ) e
       GROUP BY e.invoice_id, e.event
     )
     SELECT p.invoice_id, p.attempts
     FROM per_event p
     JOIN invoices i ON i.id = p.invoice_id
     WHERE p.event = 'invoice.' || i.status
       AND p.any_success = 0
       AND p.attempts < $3
       AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
       AND (
            (p.attempts <= 1 AND p.last_attempt_at <= $4)
         OR (p.attempts = 2 AND p.last_attempt_at <= $5)
         OR (p.attempts = 3 AND p.last_attempt_at <= $6)
         OR (p.attempts >= 4 AND p.last_attempt_at <= $7)
       )
     ORDER BY p.last_attempt_at ASC
     LIMIT $8`,
    [
      new Date(params.nowMs - RETRY_LOOKBACK_MS).toISOString(),
      WEBHOOK_EVENT_SQL_PATTERN,
      WEBHOOK_MAX_ATTEMPTS,
      cutoffs.afterOne,
      cutoffs.afterTwo,
      cutoffs.afterThree,
      cutoffs.afterFourOrMore,
      limit,
    ]
  );

  const out: WebhookRetryCandidate[] = [];
  const seen = new Set<string>();
  for (const row of neverSent) {
    if (seen.has(row.invoice_id)) continue;
    seen.add(row.invoice_id);
    out.push({ invoiceId: row.invoice_id, reason: "never_sent", attempts: 0 });
  }
  for (const row of retries) {
    if (seen.has(row.invoice_id)) continue;
    seen.add(row.invoice_id);
    out.push({ invoiceId: row.invoice_id, reason: "retry", attempts: Number(row.attempts) });
  }
  return out.slice(0, limit);
}

export interface WebhookRetryRunResult {
  /** Deliveries found due. */
  due: number;
  attempted: number;
  succeeded: number;
  failed: number;
  /** Attempts that could not be sent at all (no URL, unreadable secret, invoice gone). */
  notSent: number;
  /** Due but left for the next run: the per-run cap or the time budget was reached. */
  deferred: number;
}

/**
 * Runs the deliveries that are due, a few at a time (one slow endpoint does
 * not hold up the others), and starts no new one after `deadlineMs`. Each
 * delivery waits at most 8 seconds for the merchant's endpoint.
 */
export async function retryDueWebhooks(options: {
  maxPerRun: number;
  deadlineMs: number;
  concurrency?: number;
  nowMs?: number;
}): Promise<WebhookRetryRunResult> {
  const result: WebhookRetryRunResult = {
    due: 0,
    attempted: 0,
    succeeded: 0,
    failed: 0,
    notSent: 0,
    deferred: 0,
  };
  const maxPerRun = Math.max(0, Math.floor(options.maxPerRun));
  if (maxPerRun === 0 || Date.now() > options.deadlineMs) return result;

  const candidates = await listWebhookRetryCandidates({
    nowMs: options.nowMs ?? Date.now(),
    // One more than the cap, to tell whether anything was left over.
    limit: maxPerRun + 1,
  });
  result.due = candidates.length;
  const queue = candidates.slice(0, maxPerRun);
  result.deferred = candidates.length - queue.length;

  const concurrency = Math.max(1, Math.min(8, options.concurrency ?? 4));
  let next = 0;
  const worker = async () => {
    while (next < queue.length) {
      if (Date.now() > options.deadlineMs) return;
      const candidate = queue[next++];
      result.attempted++;
      try {
        const res = await dispatchInvoiceWebhook(candidate.invoiceId);
        if (!res.dispatched) result.notSent++;
        else if (res.success) result.succeeded++;
        else result.failed++;
      } catch (err) {
        result.failed++;
        console.error(
          `[Payvify Webhooks] Retry of ${candidate.invoiceId} failed:`,
          err instanceof Error ? err.message : err
        );
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
  result.deferred += queue.length - result.attempted;
  return result;
}
