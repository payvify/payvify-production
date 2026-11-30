import crypto from "node:crypto";
import type { InvoiceWebhookPayload } from "@/lib/webhooks";
import { signWebhookPayload } from "@/lib/security";
import { UnsafeOutboundUrlError, postToCallbackUrl } from "@/lib/safe-outbound";

/**
 * "Send test webhook" on /dashboard/developers: a sample `invoice.paid` body,
 * shaped and signed exactly like a real delivery (webhooks.ts), sent to the
 * store's saved webhook URL under the same rules (public hosts only, no
 * redirects, 8 seconds).
 *
 * What tells it apart, inside the signed body so a receiver can trust it:
 * `"test": true` (the last key) and an invoice id of the form
 * `inv_test_<14 hex>`, which no real invoice has (real ids are `inv_<20 hex>`).
 * No invoice row exists for it, so nothing is written to webhook_logs.
 */

export const TEST_WEBHOOK_EVENT = "invoice.paid";
export const TEST_WEBHOOK_TIMEOUT_MS = 8000;
export const TEST_WEBHOOK_MAX_RESPONSE_BYTES = 1000;
export const TEST_WEBHOOK_USER_AGENT = "Payvify-Webhook-Dispatcher/1.0";
/** The sample amount, in US dollars. */
export const TEST_WEBHOOK_AMOUNT_USD = 25;

export type TestWebhookPayload = InvoiceWebhookPayload & { test: true };

export type RandomHex = (bytes: number) => string;

const defaultRandomHex: RandomHex = (bytes) => crypto.randomBytes(bytes).toString("hex");

const TEST_INVOICE_ID = /^inv_test_[0-9a-f]{14}$/;
const TEST_DELIVERY_ID = /^whlog_test_[0-9a-f]{14}$/;

/** True for the invoice ids test webhooks carry, never for a real invoice. */
export function isTestInvoiceId(id: unknown): boolean {
  return typeof id === "string" && TEST_INVOICE_ID.test(id);
}

export function isTestDeliveryId(id: unknown): boolean {
  return typeof id === "string" && TEST_DELIVERY_ID.test(id);
}

/** The X-Payvify-Delivery value of a test: `whlog_test_<14 hex>`. */
export function generateTestDeliveryId(random: RandomHex = defaultRandomHex): string {
  return `whlog_test_${hexOfLength(random, 14)}`;
}

function hexOfLength(random: RandomHex, length: number): string {
  const raw = String(random(Math.ceil(length / 2)) || "").toLowerCase();
  if (!/^[0-9a-f]+$/.test(raw) || raw.length < length) {
    throw new Error("random hex source returned too few hex characters");
  }
  return raw.slice(0, length);
}

function cents(value: number): string {
  return (Math.round(value) / 100).toFixed(2);
}

/**
 * The sample body. Keys are in the order of a real `invoice.paid` webhook
 * (buildInvoiceWebhookPayload), with `test: true` added last. The amounts are
 * those of a $25.00 USDC payment on Base split on-chain at `feePercent`.
 */
export function buildTestWebhookPayload(params: {
  storeId: string;
  /** The store's Base payout wallet: a real delivery carries the wallet that was paid. */
  merchantWallet: string;
  /** The platform fee in percent (runtime effectiveFeePercent), e.g. 0.5. */
  feePercent: number;
  /** Confirmations shown for the sample transaction; defaults to Base's 2. */
  confirmations?: number;
  nowIso: string;
  random?: RandomHex;
}): TestWebhookPayload {
  const random = params.random ?? defaultRandomHex;
  const pct = Number.isFinite(params.feePercent)
    ? Math.min(100, Math.max(0, Math.round(params.feePercent * 10_000) / 10_000))
    : 0;
  const amountCents = Math.round(TEST_WEBHOOK_AMOUNT_USD * 100);
  const feeCents = Math.round((amountCents * pct) / 100);
  const confirmations =
    Number.isInteger(params.confirmations) && Number(params.confirmations) >= 1
      ? Number(params.confirmations)
      : 2;

  return {
    event: TEST_WEBHOOK_EVENT,
    invoice_id: `inv_test_${hexOfLength(random, 14)}`,
    order_id: `TEST-${hexOfLength(random, 6).toUpperCase()}`,
    merchant_id: params.storeId,
    status: "paid",
    base_amount: amountCents / 100,
    amount_currency: "USD",
    requested_amount: amountCents / 100,
    pay_amount: cents(amountCents),
    merchant_amount: cents(amountCents - feeCents),
    fee_amount: cents(feeCents),
    fee_percent: pct,
    currency: "USDC",
    network: "base",
    settlement_mode: "router_split",
    merchant_wallet: params.merchantWallet,
    payer_wallet: `0x${hexOfLength(random, 40)}`,
    tx_hash: `0x${hexOfLength(random, 64)}`,
    confirmations,
    metadata: {},
    paid_at: params.nowIso,
    timestamp: params.nowIso,
    test: true,
  };
}

/** The exact body and headers of the request, as a real delivery sends them. */
export function buildTestWebhookRequest(params: {
  payload: TestWebhookPayload;
  secret: string;
  deliveryId: string;
}): { body: string; headers: Record<string, string> } {
  const body = JSON.stringify(params.payload);
  return {
    body,
    headers: {
      "Content-Type": "application/json",
      "User-Agent": TEST_WEBHOOK_USER_AGENT,
      "X-Payvify-Signature": signWebhookPayload(body, params.secret),
      "X-Payvify-Event": params.payload.event,
      "X-Payvify-Delivery": params.deliveryId,
    },
  };
}

export interface TestWebhookResult {
  /** HTTP status of the answer, or null when none came (blocked, refused, timed out). */
  httpStatus: number | null;
  /** 2xx only, as for real deliveries. */
  success: boolean;
  /** The first 1000 bytes of the answer, or why there was none. */
  responseExcerpt: string;
  durationMs: number;
  /** The raw body that was signed and sent. */
  body: string;
}

/** Sends the test and reports the outcome; it never throws for a delivery problem. */
export async function deliverTestWebhook(params: {
  url: string;
  secret: string;
  payload: TestWebhookPayload;
  deliveryId: string;
  timeoutMs?: number;
  now?: () => number;
}): Promise<TestWebhookResult> {
  const now = params.now ?? Date.now;
  const request = buildTestWebhookRequest(params);
  const started = now();
  let httpStatus: number | null = null;
  let responseExcerpt = "";
  let success = false;

  try {
    const response = await postToCallbackUrl({
      url: params.url,
      headers: request.headers,
      body: request.body,
      timeoutMs: params.timeoutMs ?? TEST_WEBHOOK_TIMEOUT_MS,
      maxResponseBytes: TEST_WEBHOOK_MAX_RESPONSE_BYTES,
    });
    httpStatus = response.status;
    responseExcerpt = response.body.slice(0, TEST_WEBHOOK_MAX_RESPONSE_BYTES);
    success = response.status >= 200 && response.status < 300;
    if (response.status >= 300 && response.status < 400) {
      responseExcerpt = `Redirects are not followed (HTTP ${response.status}). Point the webhook URL at the final endpoint. ${responseExcerpt}`.slice(
        0,
        TEST_WEBHOOK_MAX_RESPONSE_BYTES
      );
    }
  } catch (err) {
    httpStatus = null;
    success = false;
    responseExcerpt = (
      err instanceof UnsafeOutboundUrlError
        ? `Blocked: ${err.message}`
        : err instanceof Error
          ? `Connection failed: ${err.message}`
          : "Connection failed."
    ).slice(0, TEST_WEBHOOK_MAX_RESPONSE_BYTES);
  }

  return {
    httpStatus,
    success,
    responseExcerpt,
    durationMs: Math.max(0, Math.round(now() - started)),
    body: request.body,
  };
}

/** Host of a URL for logs and messages (a query string can hold a token). */
export function urlHostForLog(url: string): string {
  try {
    return new URL(url).host || "unknown host";
  } catch {
    return "invalid URL";
  }
}
