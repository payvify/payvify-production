import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import type { InvoiceRow } from "../src/lib/db";
import { signWebhookPayload, verifyWebhookSignature } from "../src/lib/security";
import { buildInvoiceWebhookPayload } from "../src/lib/webhooks";
import { postToCallbackUrl } from "../src/lib/safe-outbound";
import {
  WEBHOOK_PAYLOAD_KEYS,
  WEBHOOK_USER_AGENT,
  expectedSignature,
  inspectWebhookDelivery,
  signaturesMatch,
  startWebhookReceiver,
  type ReceivedDelivery,
} from "../scripts/verify/lib/webhook-receiver";

// The webhook signature as documented to merchants: X-Payvify-Signature is
// "sha256=" + lowercase hex HMAC-SHA256 of the raw request body, keyed with the
// store's whole "whsec_..." secret. These tests pin that contract from the
// outside (known-answer vectors, an independent implementation, a real HTTP
// delivery), and the checks the verifier's webhook receiver makes.

const SECRET = `whsec_${"a1b2c3d4e5f60718".repeat(3)}`;

const invoice = {
  id: "inv_0123456789abcdef0123",
  merchant_id: "mrc_0123456789abcdef0123",
  order_id: "ORDER-77",
  base_amount: 49.9,
  pay_amount: "49.90",
  pay_amount_units: "49900000",
  fee_percent: 0.5,
  fee_amount: "0.2495",
  merchant_amount: "49.6505",
  currency: "USDC",
  network: "base",
  token_address: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
  token_decimals: 6,
  settlement_mode: "router_split",
  merchant_wallet: "0x1111111111111111111111111111111111111111",
  treasury_wallet: "0x2222222222222222222222222222222222222222",
  router_address: "0x3333333333333333333333333333333333333333",
  invoice_bytes32: `0x${"4".repeat(64)}`,
  micro_offset: 0,
  kind: "payment",
  status: "paid",
  tx_hash: `0x${"b".repeat(64)}`,
  payer_wallet: "0x5555555555555555555555555555555555555555",
  confirmations: 2,
  callback_url: "https://shop.example/payvify",
  success_url: null,
  // Non-ASCII on purpose: the signature covers UTF-8 bytes, not characters.
  metadata_json: JSON.stringify({ cart: "Cafe creme, 2 x 4.95 EUR", note: "Grüße aus München" }),
  allow_open_amount: 0,
  description: null,
  paid_at: "2026-11-30T12:00:00.000Z",
  expires_at: "2026-11-30T12:30:00.000Z",
  created_at: "2026-11-30T11:59:00.000Z",
  created_block: "123",
  amount_currency: "USD",
  requested_amount: 49.9,
} as InvoiceRow;

/** A delivery exactly as dispatchInvoiceWebhook sends it. */
function deliveryFor(rawBody: string, overrides: Partial<Record<string, string>> = {}, receivedAt = Date.parse("2026-11-30T12:00:06.000Z")): ReceivedDelivery {
  const payload = JSON.parse(rawBody) as { event: string };
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "user-agent": WEBHOOK_USER_AGENT,
    "x-payvify-signature": signWebhookPayload(rawBody, SECRET),
    "x-payvify-event": payload.event,
    "x-payvify-delivery": "whlog_00112233445566778899",
    "content-length": String(Buffer.byteLength(rawBody, "utf8")),
  };
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete headers[k];
    else headers[k] = v;
  }
  return { method: "POST", path: "/payvify-webhook", headers, rawBody, receivedAt };
}

test("known-answer vectors (RFC 4231): the signature is plain HMAC-SHA256 in lowercase hex after sha256=", () => {
  // RFC 4231 test case 1: key 0x0b x 20, data "Hi There".
  assert.equal(
    signWebhookPayload("Hi There", "\u000b".repeat(20)),
    "sha256=b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7"
  );
  // RFC 4231 test case 2: key "Jefe".
  assert.equal(
    signWebhookPayload("what do ya want for nothing?", "Jefe"),
    "sha256=5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
  );
  assert.match(signWebhookPayload("{}", SECRET), /^sha256=[0-9a-f]{64}$/);
});

test("the whole whsec_ string is the key, and the HMAC covers the body's UTF-8 bytes", () => {
  const body = JSON.stringify(buildInvoiceWebhookPayload(invoice, "2026-11-30T12:00:05.000Z"));
  assert.ok(body.includes("Grüße"), "the fixture must carry non-ASCII text");
  const independent = `sha256=${createHmac("sha256", Buffer.from(SECRET, "utf8")).update(Buffer.from(body, "utf8")).digest("hex")}`;
  assert.equal(signWebhookPayload(body, SECRET), independent);
  assert.equal(expectedSignature(body, SECRET), independent);
  // Keyed with the hex part alone (a common merchant mistake) it does not match.
  const withoutPrefix = `sha256=${createHmac("sha256", SECRET.slice("whsec_".length)).update(body, "utf8").digest("hex")}`;
  assert.notEqual(signWebhookPayload(body, SECRET), withoutPrefix);
});

test("verifyWebhookSignature accepts only the exact header for the exact bytes", () => {
  const body = JSON.stringify(buildInvoiceWebhookPayload(invoice, "2026-11-30T12:00:05.000Z"));
  const header = signWebhookPayload(body, SECRET);
  assert.equal(verifyWebhookSignature(body, header, SECRET), true);
  const hex = header.slice("sha256=".length);
  for (const bad of ["", hex, `sha256=${hex.toUpperCase()}`, `${header} `, ` ${header}`, header.slice(0, -1), `sha1=${hex}`, `sha256=${"0".repeat(64)}`]) {
    assert.equal(verifyWebhookSignature(body, bad, SECRET), false, `accepted ${JSON.stringify(bad.slice(0, 20))}`);
  }
  assert.equal(verifyWebhookSignature(body, header, `${SECRET}0`), false);
  assert.equal(verifyWebhookSignature(body.replace("49.9", "4.99"), header, SECRET), false);
  // Compact re-serialisation happens to give the same bytes here, but any other
  // formatting does not, so receivers must hash the raw body as received.
  assert.equal(verifyWebhookSignature(JSON.stringify(JSON.parse(body)), header, SECRET), true);
  assert.equal(verifyWebhookSignature(JSON.stringify(JSON.parse(body), null, 1), header, SECRET), false);
  assert.equal(signaturesMatch(header, header), true);
  assert.equal(signaturesMatch(header, `${header}x`), false);
});

test("the receiver's field list is the dispatcher's payload contract, in order", () => {
  const payload = buildInvoiceWebhookPayload(invoice, "2026-11-30T12:00:05.000Z");
  assert.deepEqual(Object.keys(payload), [...WEBHOOK_PAYLOAD_KEYS]);
  const body = JSON.stringify(payload);
  assert.ok(body.startsWith('{"event":"invoice.paid","invoice_id":"inv_'), body.slice(0, 50));
});

test("a delivery made as the dispatcher makes it passes every receiver check", () => {
  const body = JSON.stringify(buildInvoiceWebhookPayload(invoice, "2026-11-30T12:00:05.000Z"));
  const result = inspectWebhookDelivery(deliveryFor(body), { secret: SECRET, event: "invoice.paid", invoiceId: invoice.id });
  assert.deepEqual(result.problems, []);
  assert.equal(result.ok, true);
  assert.equal(result.payload?.invoice_id, invoice.id);
});

test("the receiver names each thing that is wrong with a delivery", () => {
  const sentAt = "2026-11-30T12:00:05.000Z";
  const body = JSON.stringify(buildInvoiceWebhookPayload(invoice, sentAt));
  const expectProblem = (delivery: ReceivedDelivery, pattern: RegExp, extra: Partial<{ event: string; invoiceId: string }> = {}) => {
    const r = inspectWebhookDelivery(delivery, { secret: SECRET, ...extra });
    assert.equal(r.ok, false, `expected a problem matching ${pattern}`);
    assert.ok(r.problems.some((p) => pattern.test(p)), `${pattern} not in ${JSON.stringify(r.problems)}`);
  };
  expectProblem(deliveryFor(body, { "x-payvify-signature": signWebhookPayload(body, "whsec_other") }), /does not match HMAC/);
  expectProblem(deliveryFor(body, { "x-payvify-signature": undefined }), /X-Payvify-Signature/);
  expectProblem(deliveryFor(body, { "x-payvify-event": "invoice.expired" }), /differs from X-Payvify-Event/);
  expectProblem(deliveryFor(body), /expected invoice\.pending/, { event: "invoice.pending" });
  expectProblem(deliveryFor(body, { "x-payvify-delivery": "whlog_123" }), /X-Payvify-Delivery/);
  expectProblem(deliveryFor(body, { "user-agent": "curl/8" }), /User-Agent/);
  expectProblem(deliveryFor(body, { "content-type": "text/plain" }), /Content-Type/);
  expectProblem(deliveryFor(body, { "content-length": "1" }), /Content-Length/);
  expectProblem(deliveryFor(body), /expected inv_other/, { invoiceId: "inv_other" });
  // An old timestamp: a replay.
  expectProblem(deliveryFor(body, {}, Date.parse(sentAt) + 60 * 60_000), /timestamp is \d+ s away/);
  // A body that drops, adds or reorders a field breaks the contract.
  const reordered = JSON.stringify({ invoice_id: invoice.id, ...JSON.parse(body) });
  expectProblem(deliveryFor(reordered), /order differs/);
  const { metadata: _drop, ...withoutMetadata } = JSON.parse(body) as Record<string, unknown>;
  expectProblem(deliveryFor(JSON.stringify(withoutMetadata)), /missing metadata/);
  expectProblem(deliveryFor(JSON.stringify({ ...JSON.parse(body), extra: 1 })), /extra extra/);
  // A paid event without its transaction.
  const unpaid = JSON.stringify({ ...JSON.parse(body), tx_hash: null });
  expectProblem(deliveryFor(unpaid), /no tx_hash/);
  expectProblem({ ...deliveryFor(body), method: "GET" }, /not POST/);
  expectProblem({ ...deliveryFor(body), rawBody: "not json", headers: { ...deliveryFor(body).headers, "x-payvify-signature": signWebhookPayload("not json", SECRET), "content-length": "8" } }, /not JSON/);
});

test("a delivery over HTTP to a local endpoint arrives byte for byte and verifies; redirects are not followed", { skip: process.env.NODE_ENV === "production" ? "private hosts are refused in production" : false }, async () => {
  const receiver = await startWebhookReceiver();
  try {
    const body = JSON.stringify(buildInvoiceWebhookPayload(invoice, new Date().toISOString()));
    const headers = {
      "Content-Type": "application/json",
      "User-Agent": WEBHOOK_USER_AGENT,
      "X-Payvify-Signature": signWebhookPayload(body, SECRET),
      "X-Payvify-Event": "invoice.paid",
      "X-Payvify-Delivery": "whlog_aabbccddeeff00112233",
    };
    const sent = await postToCallbackUrl({ url: receiver.url, headers, body, timeoutMs: 5000, maxResponseBytes: 1000 });
    assert.equal(sent.status, 200);
    assert.equal(receiver.deliveries.length, 1);
    const got = receiver.deliveries[0];
    assert.equal(got.rawBody, body);
    const inspection = inspectWebhookDelivery(got, { secret: SECRET, event: "invoice.paid", invoiceId: invoice.id });
    assert.deepEqual(inspection.problems, []);

    // A 3xx comes back as it is: the dispatcher logs it as a failure, it never follows it.
    receiver.setResponder(() => ({ status: 302, body: "" }));
    const redirected = await postToCallbackUrl({ url: receiver.url, headers, body, timeoutMs: 5000, maxResponseBytes: 1000 });
    assert.equal(redirected.status, 302);
    assert.equal(receiver.deliveries.length, 2);

    // At most maxResponseBytes of the answer are kept.
    receiver.setResponder(() => ({ status: 200, body: "x".repeat(5000) }));
    const long = await postToCallbackUrl({ url: receiver.url, headers, body, timeoutMs: 5000, maxResponseBytes: 1000 });
    assert.ok(long.body.length <= 1000, `kept ${long.body.length} bytes`);
  } finally {
    await receiver.close();
  }
});
