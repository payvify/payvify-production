import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { InvoiceRow } from "../src/lib/db";
import {
  WEBHOOK_EVENT_SQL_PATTERN,
  WEBHOOK_MAX_ATTEMPTS,
  buildInvoiceWebhookPayload,
  isWebhookRetryDue,
  webhookEventFromPayloadJson,
  webhookRetryBackoffMs,
  webhookRetryCutoffs,
} from "../src/lib/webhooks";
import { signWebhookPayload, verifyWebhookSignature } from "../src/lib/security";

const invoice = {
  id: "inv_0123456789abcdef0123",
  merchant_id: "mch_test",
  order_id: "ORDER-1001",
  base_amount: 25.4,
  pay_amount: "25.40",
  pay_amount_units: "25400000",
  fee_percent: 0.5,
  fee_amount: "0.13",
  merchant_amount: "25.27",
  currency: "USDC",
  network: "base",
  token_address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  token_decimals: 6,
  settlement_mode: "router_split",
  merchant_wallet: "0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  treasury_wallet: "0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
  router_address: "0x1111111111111111111111111111111111111111",
  invoice_bytes32: `0x${"1".repeat(64)}`,
  micro_offset: 0,
  kind: "payment",
  status: "paid",
  tx_hash: `0x${"a".repeat(64)}`,
  payer_wallet: "0xcccccccccccccccccccccccccccccccccccccccc",
  confirmations: 3,
  callback_url: "https://merchant.example/hook",
  success_url: null,
  metadata_json: JSON.stringify({ cart: 7, event: "birthday" }),
  allow_open_amount: 0,
  description: null,
  paid_at: "2026-11-30T10:00:00.000Z",
  expires_at: "2026-11-30T10:30:00.000Z",
  created_at: "2026-11-30T09:59:00.000Z",
  created_block: null,
  amount_currency: "EUR",
  requested_amount: 23.5,
} as InvoiceRow;

const SENT_AT = "2026-11-30T10:00:05.000Z";

test("the payload keeps its fields and order, with amount_currency and requested_amount after base_amount", () => {
  const payload = buildInvoiceWebhookPayload(invoice, SENT_AT);
  assert.deepEqual(Object.keys(payload), [
    "event",
    "invoice_id",
    "order_id",
    "merchant_id",
    "status",
    "base_amount",
    "amount_currency",
    "requested_amount",
    "pay_amount",
    "merchant_amount",
    "fee_amount",
    "fee_percent",
    "currency",
    "network",
    "settlement_mode",
    "merchant_wallet",
    "payer_wallet",
    "tx_hash",
    "confirmations",
    "metadata",
    "paid_at",
    "timestamp",
  ]);
  assert.equal(payload.event, "invoice.paid");
  assert.equal(payload.base_amount, 25.4);
  assert.equal(payload.amount_currency, "EUR");
  assert.equal(payload.requested_amount, 23.5);
  assert.equal(payload.fee_percent, 0.5);
  assert.equal(payload.confirmations, 3);
  assert.deepEqual(payload.metadata, { cart: 7, event: "birthday" });
  assert.equal(payload.timestamp, SENT_AT);
});

test("amount_currency is USD unless the invoice was stated in EUR; requested_amount is a number or null", () => {
  const usd = buildInvoiceWebhookPayload(
    { ...invoice, amount_currency: "USD", requested_amount: 25.4 } as InvoiceRow,
    SENT_AT
  );
  assert.equal(usd.amount_currency, "USD");
  assert.equal(usd.requested_amount, 25.4);

  for (const missing of [null, undefined]) {
    const older = buildInvoiceWebhookPayload(
      { ...invoice, amount_currency: missing, requested_amount: missing } as InvoiceRow,
      SENT_AT
    );
    assert.equal(older.amount_currency, "USD");
    assert.equal(older.requested_amount, null);
  }
  const lower = buildInvoiceWebhookPayload({ ...invoice, amount_currency: "eur" } as InvoiceRow, SENT_AT);
  assert.equal(lower.amount_currency, "EUR");
  const notANumber = buildInvoiceWebhookPayload(
    { ...invoice, requested_amount: Number.NaN } as InvoiceRow,
    SENT_AT
  );
  assert.equal(notANumber.requested_amount, null);
  // A numeric string (as some drivers return) becomes a number.
  const text = buildInvoiceWebhookPayload(
    { ...invoice, requested_amount: "19.99" as unknown as number } as InvoiceRow,
    SENT_AT
  );
  assert.equal(text.requested_amount, 19.99);
});

test("unreadable metadata is sent as an empty object, other statuses as their own event", () => {
  const payload = buildInvoiceWebhookPayload(
    { ...invoice, status: "pending", metadata_json: '{"cut off' } as InvoiceRow,
    SENT_AT
  );
  assert.deepEqual(payload.metadata, {});
  assert.equal(payload.event, "invoice.pending");
  assert.equal(payload.status, "pending");
});

test("the stored payload starts with its event, which the retry query reads back", () => {
  const body = JSON.stringify(buildInvoiceWebhookPayload(invoice, SENT_AT));
  assert.ok(body.startsWith('{"event":"invoice.paid",'), body.slice(0, 40));
  assert.equal(webhookEventFromPayloadJson(body), "invoice.paid");
  // The same pattern works in JavaScript and in Postgres (POSIX): no
  // look-behind, no lazy quantifiers, no escapes.
  assert.equal(WEBHOOK_EVENT_SQL_PATTERN, '^[{]"event":"([A-Za-z0-9_.]+)"');
  // A key called "event" in the merchant's metadata is never read.
  const nested = JSON.stringify({ invoice_id: "x", metadata: { event: "invoice.paid" } });
  assert.equal(webhookEventFromPayloadJson(nested), null);
  assert.equal(webhookEventFromPayloadJson(""), null);
  assert.equal(webhookEventFromPayloadJson(null), null);
  assert.equal(webhookEventFromPayloadJson('{"event":"invoice.expired","x":1}'), "invoice.expired");
});

test("the signature is sha256=<hex> of HMAC-SHA256 over the raw body, keyed with the whole secret", () => {
  const secret = `whsec_${"0123456789abcdef".repeat(3)}`;
  const body = JSON.stringify(buildInvoiceWebhookPayload(invoice, SENT_AT));
  const signature = signWebhookPayload(body, secret);
  assert.match(signature, /^sha256=[0-9a-f]{64}$/);
  const expected = createHmac("sha256", secret).update(body, "utf8").digest("hex");
  assert.equal(signature, `sha256=${expected}`);
  assert.equal(verifyWebhookSignature(body, signature, secret), true);
  // Any change to the bytes breaks it, even one a JSON parser would ignore.
  assert.equal(verifyWebhookSignature(`${body} `, signature, secret), false);
  assert.equal(verifyWebhookSignature(JSON.stringify(JSON.parse(body), null, 2), signature, secret), false);
  assert.equal(verifyWebhookSignature(body, signature, `${secret}x`), false);
  assert.equal(verifyWebhookSignature(body, signature.toUpperCase(), secret), false);
});

test("five deliveries per event in total, with waits of 2, 10 and 30 minutes, then 2 hours", () => {
  assert.equal(WEBHOOK_MAX_ATTEMPTS, 5);
  assert.deepEqual(
    [1, 2, 3, 4, 5].map((n) => webhookRetryBackoffMs(n) / 60_000),
    [2, 10, 30, 120, 120]
  );
  const now = Date.parse("2026-11-30T12:00:00.000Z");
  const cutoffs = webhookRetryCutoffs(now);
  assert.equal(cutoffs.afterOne, "2026-11-30T11:58:00.000Z");
  assert.equal(cutoffs.afterTwo, "2026-11-30T11:50:00.000Z");
  assert.equal(cutoffs.afterThree, "2026-11-30T11:30:00.000Z");
  assert.equal(cutoffs.afterFourOrMore, "2026-11-30T10:00:00.000Z");
});

test("a retry is due only after its wait, and never after the fifth attempt", () => {
  const now = Date.parse("2026-11-30T12:00:00.000Z");
  const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  assert.equal(isWebhookRetryDue({ attempts: 1, lastAttemptAtIso: at(1), nowMs: now }), false);
  assert.equal(isWebhookRetryDue({ attempts: 1, lastAttemptAtIso: at(2), nowMs: now }), true);
  assert.equal(isWebhookRetryDue({ attempts: 2, lastAttemptAtIso: at(9), nowMs: now }), false);
  assert.equal(isWebhookRetryDue({ attempts: 3, lastAttemptAtIso: at(31), nowMs: now }), true);
  assert.equal(isWebhookRetryDue({ attempts: 4, lastAttemptAtIso: at(119), nowMs: now }), false);
  assert.equal(isWebhookRetryDue({ attempts: 4, lastAttemptAtIso: at(120), nowMs: now }), true);
  assert.equal(isWebhookRetryDue({ attempts: 5, lastAttemptAtIso: at(600), nowMs: now }), false);
  assert.equal(isWebhookRetryDue({ attempts: 0, lastAttemptAtIso: at(600), nowMs: now }), false);
  // The cutoffs and the rule agree for every attempt count.
  const cutoffs = webhookRetryCutoffs(now);
  const cutoffFor = [cutoffs.afterOne, cutoffs.afterTwo, cutoffs.afterThree, cutoffs.afterFourOrMore];
  for (let attempts = 1; attempts <= 4; attempts++) {
    const boundary = cutoffFor[attempts - 1];
    assert.equal(isWebhookRetryDue({ attempts, lastAttemptAtIso: boundary, nowMs: now }), true);
    const justAfter = new Date(Date.parse(boundary) + 1).toISOString();
    assert.equal(isWebhookRetryDue({ attempts, lastAttemptAtIso: justAfter, nowMs: now }), false);
  }
});
