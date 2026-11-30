import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { WebhookDeliveriesTable } from "../src/components/dashboard/webhooks/WebhookDeliveriesTable";
import type { WebhookDeliveryRow } from "../src/app/dashboard/webhooks/deliveries-data";
import type { InvoiceRow } from "../src/lib/db";
import { WEBHOOK_MAX_ATTEMPTS, buildInvoiceWebhookPayload } from "../src/lib/webhooks";
import { verifyWebhookSignature } from "../src/lib/security";
import {
  TEST_WEBHOOK_EVENT,
  TEST_WEBHOOK_USER_AGENT,
  buildTestWebhookPayload,
  buildTestWebhookRequest,
  deliverTestWebhook,
  generateTestDeliveryId,
  isTestDeliveryId,
  isTestInvoiceId,
  urlHostForLog,
} from "../src/app/api/merchant/webhooks/test/test-webhook";
import {
  API_KEY_PLACEHOLDER,
  WEBHOOK_SECRET_PLACEHOLDER,
  buildQuickstartSnippets,
} from "../src/components/dashboard/developers/quickstart-snippets";
import {
  describeNextRetry,
  escapeLikePattern,
  paginationItems,
  parseWebhookFilters,
  utcDayBounds,
  webhookFiltersToQuery,
} from "../src/components/dashboard/webhooks/delivery-model";
import { describeWebhookAttempt } from "../src/components/dashboard/developers/format";

const NOW = "2026-11-30T14:05:09.000Z";
const SECRET = "whsec_0123456789abcdef0123456789abcdef0123456789abcdef";
const WALLET = "0x1111111111111111111111111111111111111111";

/** Deterministic "random" hex: 0123456789abcdef repeated. */
const fixedHex = (bytes: number) => "0123456789abcdef".repeat(Math.ceil((bytes * 2) / 16)).slice(0, bytes * 2);

const sample = (overrides: Partial<Parameters<typeof buildTestWebhookPayload>[0]> = {}) =>
  buildTestWebhookPayload({
    storeId: "mrc_0123456789abcdef0123",
    merchantWallet: WALLET,
    feePercent: 0.5,
    nowIso: NOW,
    random: fixedHex,
    ...overrides,
  });

test("test payload: a realistic invoice.paid body marked as a test", () => {
  const payload = sample();
  assert.equal(payload.event, "invoice.paid");
  assert.equal(TEST_WEBHOOK_EVENT, "invoice.paid");
  assert.equal(payload.status, "paid");
  assert.equal(payload.test, true);
  assert.equal(payload.invoice_id, "inv_test_0123456789abcd");
  assert.match(payload.invoice_id, /^inv_test_[0-9a-f]{14}$/);
  assert.equal(payload.order_id, "TEST-012345");
  assert.equal(payload.merchant_id, "mrc_0123456789abcdef0123");
  assert.equal(payload.merchant_wallet, WALLET);
  assert.equal(payload.base_amount, 25);
  assert.equal(payload.amount_currency, "USD");
  assert.equal(payload.requested_amount, 25);
  assert.equal(payload.pay_amount, "25.00");
  assert.equal(payload.fee_percent, 0.5);
  assert.equal(payload.fee_amount, "0.13");
  assert.equal(payload.merchant_amount, "24.87");
  assert.equal(payload.currency, "USDC");
  assert.equal(payload.network, "base");
  assert.equal(payload.settlement_mode, "router_split");
  assert.match(String(payload.payer_wallet), /^0x[0-9a-f]{40}$/);
  assert.match(String(payload.tx_hash), /^0x[0-9a-f]{64}$/);
  assert.equal(payload.confirmations, 2);
  assert.deepEqual(payload.metadata, {});
  assert.equal(payload.paid_at, NOW);
  assert.equal(payload.timestamp, NOW);
});

test("test payload: fees follow the platform fee and always add up", () => {
  for (const [pct, fee, net] of [
    [0, "0.00", "25.00"],
    [0.5, "0.13", "24.87"],
    [1, "0.25", "24.75"],
    [2.5, "0.63", "24.37"],
  ] as const) {
    const p = sample({ feePercent: pct });
    assert.equal(p.fee_amount, fee, `fee at ${pct}%`);
    assert.equal(p.merchant_amount, net, `net at ${pct}%`);
    assert.equal(Math.round(Number(p.fee_amount) * 100) + Math.round(Number(p.merchant_amount) * 100), 2500);
  }
  assert.equal(sample({ feePercent: Number.NaN }).fee_amount, "0.00");
  assert.equal(sample({ feePercent: -3 }).fee_amount, "0.00");
  assert.equal(sample({ confirmations: 5 }).confirmations, 5);
  assert.equal(sample({ confirmations: 0 }).confirmations, 2);
});

test("test payload: same keys in the same order as a real webhook, then test", () => {
  const invoice = {
    id: "inv_0123456789abcdef0123",
    merchant_id: "mrc_x",
    order_id: "ORDER-1",
    base_amount: 25,
    pay_amount: "25.00",
    pay_amount_units: "25000000",
    fee_percent: 0.5,
    fee_amount: "0.13",
    merchant_amount: "24.87",
    currency: "USDC",
    network: "base",
    settlement_mode: "router_split",
    merchant_wallet: WALLET,
    status: "paid",
    tx_hash: `0x${"a".repeat(64)}`,
    payer_wallet: "0x2222222222222222222222222222222222222222",
    confirmations: 2,
    metadata_json: null,
    paid_at: NOW,
    amount_currency: "USD",
    requested_amount: 25,
  } as unknown as InvoiceRow;
  const real = Object.keys(buildInvoiceWebhookPayload(invoice, NOW));
  assert.deepEqual(Object.keys(sample()), [...real, "test"]);
  // Stored payloads are recognised by their first key (WEBHOOK_EVENT_SQL_PATTERN).
  assert.ok(JSON.stringify(sample()).startsWith('{"event":"invoice.paid"'));
});

test("test ids never look like real ones", () => {
  assert.equal(isTestInvoiceId("inv_test_0123456789abcd"), true);
  assert.equal(isTestInvoiceId("inv_0123456789abcdef0123"), false);
  assert.equal(isTestInvoiceId("inv_test_0123456789ABCD"), false);
  assert.equal(isTestInvoiceId(undefined), false);
  const delivery = generateTestDeliveryId(fixedHex);
  assert.equal(delivery, "whlog_test_0123456789abcd");
  assert.equal(isTestDeliveryId(delivery), true);
  assert.equal(isTestDeliveryId(generateTestDeliveryId()), true);
  // Random ids differ from one test to the next.
  assert.notEqual(sample({ random: undefined }).invoice_id, sample({ random: undefined }).invoice_id);
  assert.throws(() => sample({ random: () => "xyz" }), /hex/);
});

test("test request: signed with the store secret exactly like a real delivery", () => {
  const payload = sample();
  const { body, headers } = buildTestWebhookRequest({ payload, secret: SECRET, deliveryId: "whlog_test_0123456789abcd" });
  assert.equal(body, JSON.stringify(payload));
  assert.deepEqual(Object.keys(headers), [
    "Content-Type",
    "User-Agent",
    "X-Payvify-Signature",
    "X-Payvify-Event",
    "X-Payvify-Delivery",
  ]);
  assert.equal(headers["Content-Type"], "application/json");
  assert.equal(headers["User-Agent"], TEST_WEBHOOK_USER_AGENT);
  assert.equal(headers["User-Agent"], "Payvify-Webhook-Dispatcher/1.0");
  assert.equal(headers["X-Payvify-Event"], "invoice.paid");
  assert.equal(headers["X-Payvify-Delivery"], "whlog_test_0123456789abcd");
  const expected = `sha256=${createHmac("sha256", SECRET).update(body, "utf8").digest("hex")}`;
  assert.equal(headers["X-Payvify-Signature"], expected);
  assert.match(headers["X-Payvify-Signature"], /^sha256=[0-9a-f]{64}$/);
  assert.equal(verifyWebhookSignature(body, headers["X-Payvify-Signature"], SECRET), true);
  assert.equal(verifyWebhookSignature(body, headers["X-Payvify-Signature"], `${SECRET}x`), false);
  assert.equal(verifyWebhookSignature(body.replace("25.00", "26.00"), headers["X-Payvify-Signature"], SECRET), false);
});

/** A local endpoint that records what it receives. */
async function withReceiver(
  respond: (req: http.IncomingMessage, res: http.ServerResponse) => void,
  run: (url: string, received: Array<{ headers: http.IncomingHttpHeaders; body: string }>) => Promise<void>
): Promise<void> {
  const received: Array<{ headers: http.IncomingHttpHeaders; body: string }> = [];
  const server = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      received.push({ headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
      respond(req, res);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}/webhooks/payvify?token=abc`, received);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("delivery: the endpoint receives a body it can verify, and a 2xx is a success", async () => {
  await withReceiver(
    (_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end('{"received":true}');
    },
    async (url, received) => {
      const payload = sample();
      const result = await deliverTestWebhook({ url, secret: SECRET, payload, deliveryId: "whlog_test_0123456789abcd" });
      assert.equal(result.success, true);
      assert.equal(result.httpStatus, 200);
      assert.equal(result.responseExcerpt, '{"received":true}');
      assert.ok(result.durationMs >= 0);
      assert.equal(received.length, 1);
      const got = received[0];
      assert.equal(got.body, result.body);
      assert.equal(got.headers["x-payvify-event"], "invoice.paid");
      assert.equal(got.headers["x-payvify-delivery"], "whlog_test_0123456789abcd");
      assert.equal(got.headers["user-agent"], "Payvify-Webhook-Dispatcher/1.0");
      assert.equal(got.headers["content-type"], "application/json");
      assert.equal(verifyWebhookSignature(got.body, String(got.headers["x-payvify-signature"]), SECRET), true);
      const parsed = JSON.parse(got.body);
      assert.equal(parsed.test, true);
      assert.equal(parsed.invoice_id, payload.invoice_id);
    }
  );
});

test("delivery: errors, redirects and long answers are reported, not thrown", async () => {
  await withReceiver(
    (_req, res) => {
      res.writeHead(500);
      res.end("x".repeat(5000));
    },
    async (url) => {
      const result = await deliverTestWebhook({ url, secret: SECRET, payload: sample(), deliveryId: "whlog_test_0123456789abcd" });
      assert.equal(result.success, false);
      assert.equal(result.httpStatus, 500);
      assert.equal(result.responseExcerpt.length, 1000);
    }
  );

  await withReceiver(
    (_req, res) => {
      res.writeHead(302, { Location: "https://example.com/elsewhere" });
      res.end();
    },
    async (url, received) => {
      const result = await deliverTestWebhook({ url, secret: SECRET, payload: sample(), deliveryId: "whlog_test_0123456789abcd" });
      assert.equal(result.success, false);
      assert.equal(result.httpStatus, 302);
      assert.match(result.responseExcerpt, /^Redirects are not followed \(HTTP 302\)/);
      assert.equal(received.length, 1); // the redirect was not followed
    }
  );

  const blocked = await deliverTestWebhook({
    url: "ftp://example.com/hook",
    secret: SECRET,
    payload: sample(),
    deliveryId: "whlog_test_0123456789abcd",
  });
  assert.equal(blocked.success, false);
  assert.equal(blocked.httpStatus, null);
  assert.match(blocked.responseExcerpt, /^Blocked: /);

  // A port nothing listens on: the connection is refused.
  const closed = await new Promise<number>((resolve) => {
    const s = http.createServer();
    s.listen(0, "127.0.0.1", () => {
      const port = (s.address() as AddressInfo).port;
      s.close(() => resolve(port));
    });
  });
  const refused = await deliverTestWebhook({
    url: `http://127.0.0.1:${closed}/hook`,
    secret: SECRET,
    payload: sample(),
    deliveryId: "whlog_test_0123456789abcd",
  });
  assert.equal(refused.success, false);
  assert.equal(refused.httpStatus, null);
  assert.match(refused.responseExcerpt, /^Connection failed: /);
});

test("delivery: slow endpoints time out", async () => {
  await withReceiver(
    () => {
      // Never answers.
    },
    async (url) => {
      const result = await deliverTestWebhook({
        url,
        secret: SECRET,
        payload: sample(),
        deliveryId: "whlog_test_0123456789abcd",
        timeoutMs: 300,
      });
      assert.equal(result.success, false);
      assert.equal(result.httpStatus, null);
      assert.match(result.responseExcerpt, /Timed out after 300 ms/);
    }
  );
});

test("log host: no path or query string (they can hold a token)", () => {
  assert.equal(urlHostForLog("https://shop.example.com/wc-api/payvify?token=secret"), "shop.example.com");
  assert.equal(urlHostForLog("http://127.0.0.1:8080/x"), "127.0.0.1:8080");
  assert.equal(urlHostForLog("not a url"), "invalid URL");
});

test("quickstart: placeholders only, the right base URL and the real signing recipe", () => {
  const snippets = buildQuickstartSnippets("https://payvify.io/");
  assert.deepEqual(
    snippets.map((s) => s.id),
    ["curl", "node", "php"]
  );
  for (const s of snippets) {
    const all = `${s.create.code}\n${s.verify.code}`;
    // Never a real key or secret: only the documented placeholders.
    assert.ok(!/pvf_live_[0-9a-f]{48}/.test(all), `${s.id}: no real API key`);
    assert.ok(!/whsec_[0-9a-f]{48}/.test(all), `${s.id}: no real webhook secret`);
    assert.ok(!all.includes("https://payvify.io//"), `${s.id}: no double slash`);
    assert.ok(!/sepolia|testnet/i.test(all), `${s.id}: no testnet`);
  }
  const curl = snippets[0];
  assert.ok(curl.create.code.includes(`X-Payvify-Key: ${API_KEY_PLACEHOLDER}`));
  assert.ok(curl.create.code.includes("https://payvify.io/api/v1/invoices"));
  assert.ok(curl.verify.code.includes(WEBHOOK_SECRET_PLACEHOLDER));
  const node = snippets[1];
  assert.ok(node.verify.code.includes('"sha256=" + crypto.createHmac("sha256", secret)'));
  assert.ok(node.verify.code.includes("timingSafeEqual"));
  assert.ok(node.verify.code.includes("event.test"));
  const php = snippets[2];
  assert.ok(php.verify.code.includes("'sha256=' . hash_hmac('sha256', $raw"));
  assert.ok(php.verify.code.includes("hash_equals"));
  assert.equal(buildQuickstartSnippets("")[0].create.code.includes("https://payvify.io/api/v1/invoices"), true);
});

test("quickstart: HTTP 200 (the open invoice of a repeated request) is a success too (F14)", () => {
  const [curl, node, php] = buildQuickstartSnippets("https://payvify.io");
  // The API answers 200 with the open invoice for the same order, amount and coin (/docs "Repeating a request").
  assert.ok(php.create.code.includes("if ($status !== 200 && $status !== 201) {"), "PHP accepts 200 and 201");
  assert.ok(!/if \(\$status !== 201\)/.test(php.create.code), "PHP no longer treats 200 as an error");
  assert.match(curl.create.code, /HTTP 201 is a new invoice\. HTTP 200 is the open invoice/);
  assert.ok(!curl.create.code.includes("The answer (HTTP 201)"));
  // Node checks response.ok, which covers both.
  assert.ok(node.create.code.includes("if (!response.ok)"));
  assert.match(node.create.code, /201: a new invoice\. 200: the open invoice/);
});

test("quickstart: no webhook sample verifies without a whsec_ secret (F24)", async () => {
  const [curl, node, php] = buildQuickstartSnippets("https://payvify.io");

  // Run the Node sample itself.
  const sample = (await import(`data:text/javascript,${encodeURIComponent(node.verify.code)}`)) as {
    readPayvifyWebhook: (raw: string, signature: string, secret?: string) => Record<string, unknown> | null;
  };
  const body = JSON.stringify({ event: "invoice.paid", invoice_id: "inv_1", status: "paid", timestamp: new Date().toISOString() });
  const sign = (key: string) => `sha256=${createHmac("sha256", key).update(body, "utf8").digest("hex")}`;
  const forged = sign(""); // what an empty key would accept
  const saved = process.env.PAYVIFY_WEBHOOK_SECRET;
  delete process.env.PAYVIFY_WEBHOOK_SECRET;
  try {
    for (const secret of [undefined, "", "   ", "whsec_", "not-a-whsec-secret", "WHSEC_abc"]) {
      assert.throws(() => sample.readPayvifyWebhook(body, forged, secret), /PAYVIFY_WEBHOOK_SECRET is not set/, String(secret));
    }
  } finally {
    if (saved === undefined) delete process.env.PAYVIFY_WEBHOOK_SECRET;
    else process.env.PAYVIFY_WEBHOOK_SECRET = saved;
  }
  assert.equal(sample.readPayvifyWebhook(body, forged, SECRET), null, "an empty-key signature is refused");
  assert.equal(sample.readPayvifyWebhook(body, `${sign(SECRET)}0`, SECRET), null, "a longer header is refused");
  assert.equal(sample.readPayvifyWebhook(body, "sha256=é".padEnd(71, "0"), SECRET), null, "non-ASCII does not throw");
  assert.equal(sample.readPayvifyWebhook(body, sign(SECRET), SECRET)?.invoice_id, "inv_1", "a real webhook passes");

  // PHP: refuses (HTTP 500) before any hashing unless the secret starts with whsec_.
  const phpGuard = php.verify.code.indexOf("if (strpos($secret, 'whsec_') !== 0 || strlen($secret) <= 6) {");
  assert.ok(phpGuard > 0, "PHP guard");
  assert.ok(phpGuard < php.verify.code.indexOf("hash_hmac("), "PHP checks the secret before hashing");
  assert.ok(php.verify.code.includes("hash_hmac('sha256', $raw, $secret)"));
  assert.ok(!php.verify.code.includes("getenv('PAYVIFY_WEBHOOK_SECRET'))"), "never hashes with getenv() directly");
  assert.ok(php.verify.code.includes("http_response_code(500)"));
  assert.ok(php.verify.code.includes("env[PAYVIFY_WEBHOOK_SECRET]"), "the PHP-FPM note");

  // Shell: computes the digest only for a whsec_ secret.
  assert.ok(curl.verify.code.includes(`case "$PAYVIFY_WEBHOOK_SECRET" in`));
  assert.ok(curl.verify.code.includes(`whsec_?*) printf '%s' "$RAW_BODY" | openssl dgst -sha256 -hmac "$PAYVIFY_WEBHOOK_SECRET" ;;`));
  assert.ok(!/-hmac "whsec_/.test(curl.verify.code), "no hard-coded key in the command");
});

test("attempt labels: n of 5, and a manual resend past the last attempt (F18)", () => {
  assert.deepEqual(describeWebhookAttempt(1, 5), { label: "1 of 5", phrase: "attempt 1 of 5", detail: "", beyondMax: false });
  assert.equal(describeWebhookAttempt(5, 5).label, "5 of 5");
  assert.deepEqual(describeWebhookAttempt(6, 5), {
    label: "Manual resend",
    phrase: "a manual resend after 5 attempts",
    detail: "After 5 attempts",
    beyondMax: true,
  });
  assert.equal(describeWebhookAttempt(12, 5).label, "Manual resend");
  // Nonsense input never shows "0 of 5" or "NaN of 5".
  assert.equal(describeWebhookAttempt(0, 5).label, "1 of 5");
  assert.equal(describeWebhookAttempt(Number.NaN, 5).label, "1 of 5");
  assert.equal(describeWebhookAttempt(2.7, 5).label, "2 of 5");
});

const NOW_MS = Date.parse(NOW);
const minutesAgo = (m: number) => new Date(NOW_MS - m * 60_000).toISOString();
const retry = (overrides: Partial<Parameters<typeof describeNextRetry>[0]> = {}) =>
  describeNextRetry({
    success: false,
    event: "invoice.paid",
    invoiceStatus: "paid",
    eventAttempt: 1,
    eventAttempts: 1,
    eventAnySuccess: false,
    lastAttemptAt: minutesAgo(1),
    nowMs: NOW_MS,
    ...overrides,
  });

test("next retry: 2 min, 10 min, 30 min, then 2 h after the previous attempt", () => {
  assert.deepEqual(retry(), { kind: "scheduled", at: minutesAgo(-1), due: false, attempt: 2 });
  assert.deepEqual(retry({ lastAttemptAt: minutesAgo(3) }), { kind: "scheduled", at: minutesAgo(1), due: true, attempt: 2 });
  assert.deepEqual(retry({ eventAttempt: 2, eventAttempts: 2, lastAttemptAt: minutesAgo(4) }), {
    kind: "scheduled",
    at: minutesAgo(-6),
    due: false,
    attempt: 3,
  });
  assert.deepEqual(retry({ eventAttempt: 3, eventAttempts: 3, lastAttemptAt: minutesAgo(30) }), {
    kind: "scheduled",
    at: NOW,
    due: true,
    attempt: 4,
  });
  assert.deepEqual(retry({ eventAttempt: 4, eventAttempts: 4, lastAttemptAt: minutesAgo(60) }), {
    kind: "scheduled",
    at: minutesAgo(-60),
    due: false,
    attempt: 5,
  });
});

test("next retry: none after a success, after attempt 5, or for an old or replaced event", () => {
  assert.equal(WEBHOOK_MAX_ATTEMPTS, 5);
  assert.deepEqual(retry({ success: true }), { kind: "delivered" });
  assert.deepEqual(retry({ eventAttempt: 5, eventAttempts: 5 }), { kind: "exhausted", attempts: 5 });
  assert.deepEqual(retry({ eventAttempt: 2, eventAttempts: 3 }), { kind: "superseded" });
  assert.deepEqual(retry({ eventAnySuccess: true }), { kind: "event_delivered" });
  assert.deepEqual(retry({ event: "invoice.pending", invoiceStatus: "paid" }), { kind: "event_changed", status: "paid" });
  assert.deepEqual(retry({ lastAttemptAt: minutesAgo(8 * 24 * 60) }), { kind: "expired_window" });
  assert.deepEqual(retry({ event: null }), { kind: "not_retried" });
  assert.deepEqual(retry({ invoiceKind: "fee_settlement" }), { kind: "not_retried" });
  assert.deepEqual(retry({ lastAttemptAt: "not a date" }), { kind: "not_retried" });
});

test("deliveries table: attempt n of 5, the next retry, and response bodies escaped", () => {
  const base: WebhookDeliveryRow = {
    id: "whlog_00000000000000000001",
    invoice_id: "inv_0123456789abcdef0123",
    merchant_id: "mrc_a",
    target_url: "https://shop.example.com/hooks/payvify?token=abc",
    http_status: 500,
    response_body: '<script>alert("x")</script> internal error',
    payload_json: '{"event":"invoice.paid","invoice_id":"inv_0123456789abcdef0123"}',
    success: 0,
    created_at: minutesAgo(5),
    event: "invoice.paid",
    order_id: "ORDER-<b>7</b>",
    invoice_status: "paid",
    invoice_kind: "payment",
    event_attempt: 2,
    event_attempts: 2,
    event_any_success: 0,
    event_last_at: minutesAgo(5),
  };
  const rows: WebhookDeliveryRow[] = [
    base,
    { ...base, id: "whlog_00000000000000000002", success: 1, http_status: 200, response_body: "ok", event_attempt: 1, event_attempts: 1 },
    // A resend by hand after the five attempts of the event: never "6 of 5".
    {
      ...base,
      id: "whlog_00000000000000000003",
      invoice_id: "inv_00000000000000000003",
      event_attempt: 6,
      event_attempts: 6,
      event_last_at: minutesAgo(1),
    },
  ];
  const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
  const html = renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      createElement(WebhookDeliveriesTable, { rows, storeNames: { mrc_a: "Coffee" }, showStore: true, nowMs: NOW_MS })
    )
  );
  assert.ok(!html.includes("<script>alert"), "response body must be escaped");
  assert.ok(html.includes("&lt;script&gt;alert"));
  assert.ok(!html.includes("<b>7</b>"), "order id must be escaped");
  assert.ok(html.includes('href="/dashboard/payments/inv_0123456789abcdef0123"'));
  assert.match(html, /2 of 5/);
  assert.match(html, /Manual resend<span[^>]*>After 5 attempts<\/span>/);
  assert.doesNotMatch(html, /[6-9] of 5/);
  assert.match(html, /None: all 6 attempts failed\. Fix your endpoint, then resend\./);
  // Two failed attempts, the last 5 minutes ago: the third is due 10 minutes after it.
  assert.match(html, /Attempt 3 of 5 at the first sweep after 30 Nov 2026, 14:10 UTC/);
  assert.match(html, /None needed: delivered/);
  assert.match(html, /HTTP 500/);
  assert.match(html, /to shop\.example\.com</);
  assert.match(html, /Coffee/);
  assert.match(html, /30 Nov 2026, 14:00:09 UTC/);
  assert.ok(!html.includes("signature"), "never the signature");
});

test("webhook filters: only known values, only the merchant's stores", () => {
  const stores = ["mrc_a", "mrc_b"];
  assert.deepEqual(parseWebhookFilters({}, stores), {
    store: "",
    result: "",
    event: "",
    from: "",
    to: "",
    q: "",
    page: 1,
  });
  const f = parseWebhookFilters(
    {
      store: "mrc_b",
      result: "failure",
      event: "invoice.paid",
      from: "2026-11-30",
      to: "2026-11-01",
      q: "  ORDER-7\u0000 ",
      page: "3",
    },
    stores
  );
  assert.deepEqual(f, {
    store: "mrc_b",
    result: "failure",
    event: "invoice.paid",
    from: "2026-11-01",
    to: "2026-11-30",
    q: "ORDER-7",
    page: 3,
  });
  const hostile = parseWebhookFilters(
    { store: "mrc_other", result: "all", event: "invoice.refunded", from: "2026-02-30", page: "-4" },
    stores
  );
  assert.equal(hostile.store, "");
  assert.equal(hostile.result, "");
  assert.equal(hostile.event, "");
  assert.equal(hostile.from, "");
  assert.equal(hostile.page, 1);
  assert.equal(parseWebhookFilters({ store: ["mrc_a", "mrc_b"] }, stores).store, "mrc_a");

  assert.equal(webhookFiltersToQuery(f), "?q=ORDER-7&store=mrc_b&result=failure&event=invoice.paid&from=2026-11-01&to=2026-11-30&page=3");
  assert.equal(webhookFiltersToQuery(f, { page: 1 }).includes("page="), false);
  assert.equal(webhookFiltersToQuery(parseWebhookFilters({}, stores)), "");
});

test("webhook filters: day bounds, search escaping and page links", () => {
  assert.deepEqual(utcDayBounds("2026-11-30"), {
    start: "2026-11-30T00:00:00.000Z",
    nextStart: "2026-12-01T00:00:00.000Z",
  });
  assert.equal(utcDayBounds("2026-13-01"), null);
  assert.equal(escapeLikePattern("50%_off\\now"), "50\\%\\_off\\\\now");
  assert.deepEqual(paginationItems(1, 3), [1, 2, 3]);
  assert.deepEqual(paginationItems(10, 20), [1, "gap", 9, 10, 11, "gap", 20]);
  assert.deepEqual(paginationItems(1, 20), [1, 2, "gap", 20]);
  assert.deepEqual(paginationItems(20, 20), [1, "gap", 19, 20]);
});
