import { test } from "node:test";
import assert from "node:assert/strict";
import { CreateInvoiceSchema } from "../src/lib/invoices";

/**
 * The request schemas are the contract with merchants' integrations. These
 * tests pin the behaviour that integrations rely on, so a validation-library
 * upgrade cannot silently change what is accepted or what message comes back.
 */

// Callback URL rules differ outside production (private hosts are allowed for
// local development); pin the production behaviour.
(process.env as Record<string, string>).NODE_ENV = "production";

const valid = {
  amount: 25,
  currency: "USDC",
  network: "base",
  order_id: "ORDER-1001",
};

const firstMessage = (input: unknown): string => {
  const parsed = CreateInvoiceSchema.safeParse(input);
  assert.equal(parsed.success, false);
  if (parsed.success) return "";
  return Object.values(parsed.error.flatten().fieldErrors).flat()[0] as string;
};

test("a minimal valid invoice request is accepted", () => {
  const parsed = CreateInvoiceSchema.safeParse(valid);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.amount, 25);
    assert.equal(parsed.data.network, "base");
  }
});

test("optional fields may be omitted or sent as empty strings", () => {
  assert.equal(
    CreateInvoiceSchema.safeParse({
      ...valid,
      callback_url: "",
      success_url: "",
      description: "",
    }).success,
    true
  );
});

test("amount defaults to zero only for open-amount invoices", () => {
  const open = CreateInvoiceSchema.safeParse({
    currency: "USDC",
    network: "base",
    order_id: "OPEN-1",
    allow_open_amount: true,
  });
  assert.equal(open.success, true);
  if (open.success) assert.equal(open.data.amount, 0);

  assert.equal(
    CreateInvoiceSchema.safeParse({
      currency: "USDC",
      network: "base",
      order_id: "FIXED-1",
    }).success,
    false
  );
});

test("a non-numeric amount is rejected with the custom message", () => {
  assert.equal(firstMessage({ ...valid, amount: "25" }), "amount must be a number");
});

test("out-of-range amounts are rejected with their messages", () => {
  assert.equal(firstMessage({ ...valid, amount: -1 }), "Amount cannot be negative");
  assert.equal(
    firstMessage({ ...valid, amount: 10_000_001 }),
    "Maximum single invoice amount exceeded"
  );
});

test("a currency the network does not support is rejected", () => {
  assert.match(
    firstMessage({ ...valid, currency: "BTC", network: "base" }),
    /BTC is not supported on Base/
  );
  assert.equal(
    CreateInvoiceSchema.safeParse({ ...valid, currency: "BTC", network: "bitcoin" }).success,
    true
  );
});

test("unknown networks and currencies are rejected", () => {
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, network: "ethereum" }).success, false);
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, currency: "XMR" }).success, false);
  // Native coins are accepted on their own networks only.
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, currency: "ETH" }).success, true);
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, network: "solana", currency: "ETH" }).success, false);
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, network: "polygon", currency: "BNB" }).success, false);
  // EURC is a supported currency; the networks it exists on are checked at creation.
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, currency: "EURC" }).success, true);
});

test("metadata accepts an arbitrary object and rejects non-objects", () => {
  const parsed = CreateInvoiceSchema.safeParse({
    ...valid,
    metadata: { wc_order_key: "wc_order_abc", nested: { a: 1 }, list: [1, 2] },
  });
  assert.equal(parsed.success, true);
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, metadata: "x" }).success, false);
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, metadata: [1, 2] }).success, false);
});

test("metadata larger than 4000 characters of JSON is refused, never cut", () => {
  // {"note":"xxx..."} is 11 characters of JSON around the text.
  const atLimit = { note: "x".repeat(4000 - 11) };
  assert.equal(JSON.stringify(atLimit).length, 4000);
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, metadata: atLimit }).success, true);

  const tooLarge = { note: "x".repeat(4000 - 10) };
  assert.equal(JSON.stringify(tooLarge).length, 4001);
  const parsed = CreateInvoiceSchema.safeParse({ ...valid, metadata: tooLarge });
  assert.equal(parsed.success, false);
  if (!parsed.success) {
    assert.deepEqual(parsed.error.flatten().fieldErrors.metadata, [
      "metadata is larger than 4000 characters",
    ]);
  }
});

test("an internal callback URL is rejected with a reason", () => {
  assert.match(
    firstMessage({ ...valid, callback_url: "http://169.254.169.254/latest/meta-data/" }),
    /private or reserved address/
  );
  assert.equal(
    CreateInvoiceSchema.safeParse({
      ...valid,
      callback_url: "https://shop.example.com/wc-api/wc_payvify_gateway",
    }).success,
    true
  );
});

test("unknown fields are dropped rather than rejected", () => {
  const parsed = CreateInvoiceSchema.safeParse({ ...valid, surprise: true });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal("surprise" in parsed.data, false);
});

test("order_id is required and bounded", () => {
  assert.equal(CreateInvoiceSchema.safeParse({ ...valid, order_id: "" }).success, false);
  assert.equal(
    CreateInvoiceSchema.safeParse({ ...valid, order_id: "x".repeat(129) }).success,
    false
  );
});
