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

/** Deliveries of one webhook before the maintenance run stops retrying it. */
export const WEBHOOK_MAX_ATTEMPTS = 5;

export interface WebhookDispatchResult {
  dispatched: boolean;
  success: boolean;
  httpStatus: number | null;
  logId?: string;
  error?: string;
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

  const targetUrl = (invoice.callback_url || merchant.callback_url || "").trim();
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

  const countRow = await queryOne<{ c: number }>(
    "SELECT COUNT(*)::int AS c FROM webhook_logs WHERE invoice_id = $1",
    [invoice.id]
  );
  const previousAttempts = Number(countRow?.c ?? 0);

  let parsedMetadata: Record<string, unknown> = {};
  if (invoice.metadata_json) {
    try {
      parsedMetadata = JSON.parse(invoice.metadata_json) as Record<
        string,
        unknown
      >;
    } catch {
      parsedMetadata = {};
    }
  }

  const payloadObject = {
    event: `invoice.${invoice.status}`,
    invoice_id: invoice.id,
    order_id: invoice.order_id,
    merchant_id: invoice.merchant_id,
    status: invoice.status,
    base_amount: Number(invoice.base_amount),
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
    timestamp: new Date().toISOString(),
  };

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

  // The merchant hears about the first failure and about giving up, not every retry.
  const attempt = previousAttempts + 1;
  if (!success && (attempt === 1 || attempt === WEBHOOK_MAX_ATTEMPTS)) {
    deferTask("notify-webhook-failure", () =>
      notifyWebhookFailure({
        invoiceId: invoice.id,
        attempt,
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
