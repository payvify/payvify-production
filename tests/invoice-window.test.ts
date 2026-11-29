import { test } from "node:test";
import assert from "node:assert/strict";
import {
  LATE_PAYMENT_GRACE_MS,
  getInvoiceVerificationWindow,
} from "../src/lib/invoice-settlement";

const NOW = Date.parse("2026-11-29T12:00:00.000Z");
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

const invoice = (
  status: "pending" | "confirming" | "paid" | "expired",
  expiresOffsetMs: number,
  allowOpenAmount = 0
) => ({
  status,
  expires_at: iso(expiresOffsetMs),
  allow_open_amount: allowOpenAmount,
});

test("pending and confirming invoices are open for every detection method", () => {
  assert.equal(getInvoiceVerificationWindow(invoice("pending", 60_000), NOW), "open");
  assert.equal(getInvoiceVerificationWindow(invoice("confirming", -60_000), NOW), "open");
});

test("a recently expired invoice can still be settled by evidence tied to it", () => {
  assert.equal(getInvoiceVerificationWindow(invoice("expired", -60_000), NOW), "late");
  assert.equal(
    getInvoiceVerificationWindow(invoice("expired", -LATE_PAYMENT_GRACE_MS), NOW),
    "late"
  );
});

test("an invoice expired beyond the grace period is closed", () => {
  assert.equal(
    getInvoiceVerificationWindow(invoice("expired", -LATE_PAYMENT_GRACE_MS - 1), NOW),
    "closed"
  );
});

test("the grace period covers a once-daily maintenance run", () => {
  assert.ok(LATE_PAYMENT_GRACE_MS > 24 * 60 * 60 * 1000);
});

test("paid invoices and invoices without a locked amount are closed", () => {
  assert.equal(getInvoiceVerificationWindow(invoice("paid", 60_000), NOW), "closed");
  assert.equal(getInvoiceVerificationWindow(invoice("pending", 60_000, 1), NOW), "closed");
});

test("an unparseable expiry never opens the late window", () => {
  assert.equal(
    getInvoiceVerificationWindow(
      { status: "expired", expires_at: "not-a-date", allow_open_amount: 0 },
      NOW
    ),
    "closed"
  );
});
