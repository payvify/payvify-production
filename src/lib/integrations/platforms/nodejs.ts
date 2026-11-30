import type { IntegrationPageEntry } from "../types";

const ENV_SAMPLE = `# .env (keep it out of Git). Values from Dashboard > Developers.
PAYVIFY_API_KEY=paste-your-store-api-key-here
PAYVIFY_WEBHOOK_SECRET=paste-your-webhook-secret-here
SITE_URL=https://shop.example.com`;

const HELPERS_SAMPLE = `// payvify.mjs: the Payvify calls your server needs. Node.js 18 or newer, no packages.
import crypto from "node:crypto";

const PAYVIFY_URL = "https://payvify.io";
const API_KEY = process.env.PAYVIFY_API_KEY; // pvf_live_...
const WEBHOOK_SECRET = process.env.PAYVIFY_WEBHOOK_SECRET ?? ""; // whsec_...
const MAX_AGE_MS = 15 * 60 * 1000;

// Creates an invoice for one order. Returns { invoice_id, payment_url, expires_at, ... }.
export async function createInvoice(order, siteUrl) {
  const response = await fetch(PAYVIFY_URL + "/api/v1/invoices", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Payvify-Key": API_KEY },
    body: JSON.stringify({
      amount: Math.round(order.total * 100) / 100, // a JSON number, not a string
      amount_currency: order.currency, // "USD" or "EUR"
      order_id: String(order.id),
      description: "Order #" + order.id,
      callback_url: siteUrl + "/payvify/webhook",
      success_url: siteUrl + "/orders/" + encodeURIComponent(order.id),
    }),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error("Payvify " + response.status + ": " + (data.error || "no details"));
  }
  return data;
}

// The header must equal "sha256=" + HMAC-SHA256(raw body), keyed with the full whsec_ secret.
export function isValidSignature(rawBody, header) {
  // Never verify without the real secret: an HMAC keyed with "" can be forged by anyone.
  if (!WEBHOOK_SECRET.startsWith("whsec_")) {
    console.error("PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_");
    return false;
  }
  // Bytes, not strings: timingSafeEqual throws when the lengths differ.
  const expected = Buffer.from(
    "sha256=" + crypto.createHmac("sha256", WEBHOOK_SECRET).update(rawBody).digest("hex")
  );
  const given = Buffer.from(String(header || ""));
  return given.length === expected.length && crypto.timingSafeEqual(given, expected);
}

// Refuses deliveries signed more than 15 minutes ago (or dated in the future).
export function isFresh(timestamp) {
  const sentAt = Date.parse(timestamp);
  return Number.isFinite(sentAt) && Math.abs(Date.now() - sentAt) <= MAX_AGE_MS;
}

// The invoice must be for the order total, in the order currency.
// requested_amount is in amount_currency; base_amount is always US dollars.
export function amountMatches(invoice, order) {
  const currency = invoice.amount_currency || "USD";
  const amount = invoice.requested_amount ?? (currency === "USD" ? invoice.base_amount : null);
  return currency === order.currency && amount !== null && Math.abs(Number(amount) - order.total) <= 0.01;
}

// The fallback when a webhook is blocked: read the invoice (no key needed).
export async function fetchInvoice(invoiceId) {
  const response = await fetch(PAYVIFY_URL + "/api/v1/invoices/" + encodeURIComponent(invoiceId), {
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error("Payvify " + response.status);
  return response.json();
}`;

const SERVER_SAMPLE = `// server.mjs: npm install express, then node --env-file=.env server.mjs
import express from "express";
import { createInvoice, isValidSignature, isFresh, amountMatches, fetchInvoice } from "./payvify.mjs";
// Your database code. markOrderPaid must only change an order that is still awaiting
// payment, for example: UPDATE orders SET status = 'paid', tx_hash = $2
//                       WHERE id = $1 AND status = 'awaiting_payment'
import { findOrder, saveInvoice, markOrderPaid, flagForReview, ordersAwaitingPayment } from "./orders.mjs";

const SITE_URL = process.env.SITE_URL;
const app = express();

// 1. The webhook reads the raw body, so it is declared before express.json().
app.post("/payvify/webhook", express.raw({ type: "application/json", limit: "1mb" }), async (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!isValidSignature(raw, req.get("X-Payvify-Signature"))) return res.status(401).send("bad signature");

  let event;
  try {
    event = JSON.parse(raw.toString("utf8"));
  } catch {
    return res.status(400).send("bad json");
  }
  if (!isFresh(event.timestamp)) return res.status(400).send("stale");
  if (event.test === true) return res.status(200).send("test received"); // Send test webhook
  if (event.status !== "paid") return res.status(200).send("ignored"); // pending, confirming, expired

  try {
    const order = await findOrder(event.order_id);
    if (!order || order.payvify_invoice_id !== event.invoice_id) return res.status(400).send("unknown invoice");
    await settle(order, event);
  } catch (error) {
    console.error("Payvify webhook", event.invoice_id, error.message);
    return res.status(500).send("try again"); // Payvify retries the delivery
  }
  res.status(200).send("ok"); // answer fast: Payvify waits 8 seconds at most
});

app.use(express.json());

// 2. "Pay with crypto": reuse the open invoice or create one, then send the customer to it.
//    Check that the order belongs to the signed-in customer before this runs.
app.post("/orders/:id/pay", async (req, res) => {
  const order = await findOrder(req.params.id);
  if (!order || order.status !== "awaiting_payment") return res.status(404).send("order not found");
  if (order.payvify_payment_url && Date.parse(order.payvify_expires_at) > Date.now()) {
    return res.redirect(303, order.payvify_payment_url);
  }
  try {
    const invoice = await createInvoice(order, SITE_URL);
    await saveInvoice(order.id, invoice.invoice_id, invoice.payment_url, invoice.expires_at);
    res.redirect(303, invoice.payment_url);
  } catch (error) {
    console.error("Payvify invoice failed", order.id, error.message);
    res.status(502).send("We could not start the crypto payment. Please try again or choose another payment method.");
  }
});

// Marks an order paid once, after the amount check. Deliveries can repeat.
async function settle(order, invoice) {
  if (order.status === "paid") return;
  if (!amountMatches(invoice, order)) {
    await flagForReview(order.id, "Payvify amount differs from the order total: " + invoice.invoice_id);
    return;
  }
  await markOrderPaid(order.id, invoice.tx_hash);
}

// 3. Every minute, ask Payvify about orders still waiting (last 48 hours, 20 at a time).
let polling = false;
setInterval(async () => {
  if (polling) return;
  polling = true;
  try {
    for (const order of await ordersAwaitingPayment({ hours: 48, limit: 20 })) {
      try {
        const invoice = await fetchInvoice(order.payvify_invoice_id);
        if (invoice.invoice_id === order.payvify_invoice_id && invoice.status === "paid") await settle(order, invoice);
      } catch (error) {
        console.error("Payvify poll", order.id, error.message);
      }
    }
  } finally {
    polling = false;
  }
}, 60 * 1000);

app.listen(3000, () => console.log("listening on :3000"));`;

const entry: IntegrationPageEntry = {
  slug: "nodejs",
  name: "Node.js",
  category: "developer",
  method: "api",
  metaTitle: "Accept Crypto Payments in Node.js and Express",
  metaDescription:
    "Create Payvify invoices, verify HMAC-signed webhooks and poll invoice status from Node.js and Express. Complete code, no SDK or extra package needed.",
  heroTitle: "Accept crypto payments in Node.js",
  heroSubtitle:
    "A complete Express integration: create an invoice at checkout, send the customer to the Payvify payment page, mark the order paid from a signed webhook, and check the status as a fallback.",
  summary:
    "Your server creates a Payvify invoice for each order with your store's API key and redirects the customer to its payment page. Payvify sends a signed webhook when the invoice is paid; your code checks the signature, the timestamp, the invoice id and the amount, then marks the order paid once. A small poller reads the invoice status in case a webhook is blocked.",
  bestFor: [
    "Express, Fastify, Koa or plain Node.js servers",
    "Custom shops, SaaS checkouts and order systems",
    "Teams that want full control without an SDK",
  ],
  requirements: [
    "Node.js 20.6 or newer (built-in fetch and the --env-file flag); the helper module alone runs on 18",
    "A public HTTPS address for the webhook; use a tunnel while developing",
    "A Payvify store with payout addresses, its API key and its webhook secret",
    "A database table for orders with columns for the Payvify invoice id, payment URL, expiry and transaction hash",
  ],
  timeMinutes: 120,
  difficulty: "Developer",
  steps: [
    {
      title: "Get the API key and webhook secret",
      body:
        "Create a store at `payvify.io/register` and add payout addresses in Payment methods on the dashboard home page. Then open Dashboard > Developers, click Reveal key and Reveal webhook secret, and put both in your server's environment (first sample).\n\n- The API key starts with `pvf_live_`; the webhook secret starts with `whsec_`.\n- Keep both out of your code and out of Git. Rotating a value in Dashboard > Developers stops the old one immediately.",
      check:
        "This request answers 400 with `Validation failed`, which proves the key works without creating an invoice: `curl -s -X POST https://payvify.io/api/v1/invoices -H \"Content-Type: application/json\" -H \"X-Payvify-Key: $PAYVIFY_API_KEY\" -d '{}'`. A 401 means the key is wrong.",
    },
    {
      title: "Add the helper module",
      body:
        "Save the second sample as `payvify.mjs`. It holds the five functions every integration needs: create an invoice, check the signature, check the timestamp, check the amount and read an invoice.\n\n- `amount` must be a JSON number and `order_id` a string of up to 128 characters.\n- Leave out `network` and `currency` and the customer chooses the coin on the payment page, among the coins your store accepts.",
      check:
        "Calling `createInvoice({ id: \"test-1\", total: 1, currency: \"USD\" }, process.env.SITE_URL)` returns an object whose `invoice_id` starts with `inv_` and whose `payment_url` starts with `https://payvify.io/pay/`.",
    },
    {
      title: "Create the invoice at checkout",
      body:
        "In the route that runs when the customer chooses Pay with crypto, create the invoice, store `invoice_id`, `payment_url` and `expires_at` on the order and redirect to `payment_url` (third sample, part 2).\n\n- If the order already has an open invoice, send the customer back to it instead of creating another one.\n- A failed call returns a JSON `error` message; log it and show the customer a short message.",
      check: "Clicking Pay with crypto on a test order opens the Payvify payment page showing the order total.",
    },
    {
      title: "Receive the webhook",
      body:
        "Add the webhook route (third sample, part 1). It must read the raw body, because the signature covers those exact bytes, so it is declared with `express.raw()` before `app.use(express.json())`.\n\nThe route checks, in this order: the `X-Payvify-Signature` header, the JSON, the `timestamp` (15 minutes at most), `status == \"paid\"`, that the order's stored invoice id equals `invoice_id`, and the amount. It then marks the order paid once and answers 200 within 8 seconds, without a redirect.\n\nTo test it, open Dashboard > Developers, enter `https://your-site/payvify/webhook` as the Webhook URL and click Save URL: Send test webhook posts to that saved address. Invoices still use the `callback_url` they were created with.",
      check:
        "After you save the Webhook URL, Send test webhook in Dashboard > Developers reports HTTP 200, and an unsigned request (`curl -i -X POST https://your-site/payvify/webhook`) gets 401.",
    },
    {
      title: "Add the status check fallback",
      body:
        "Firewalls and outages can stop a webhook. The poller (third sample, part 3) reads `GET /api/v1/invoices/{id}` every minute for orders awaiting payment from the last 48 hours, 20 at a time, and applies the same amount check. Also call it when the customer lands on your success page.\n\nThe GET needs no key, and reading it also makes Payvify look for the payment on-chain.",
      check: "With the webhook route switched off, a paid test order still turns paid within about a minute.",
    },
    {
      title: "Make a $1 test payment",
      body:
        "payvify.io has no test network. Create a $1 order on your live site and pay it with USDC on Base or Solana from your own wallet; the money lands in your own payout wallet.\n\nThen open Dashboard > Webhooks to see the delivery, its HTTP status and your response.",
      check: "The order turns paid, and Dashboard > Webhooks shows the delivery answered with HTTP 200.",
    },
  ],
  codeSamples: [
    { label: "Environment variables", language: "bash", code: ENV_SAMPLE },
    { label: "payvify.mjs: invoices, signatures, amounts and status", language: "javascript", code: HELPERS_SAMPLE },
    { label: "server.mjs: checkout, webhook and polling with Express", language: "javascript", code: SERVER_SAMPLE },
  ],
  coinsNote:
    "Leave `network` and `currency` out of the request and the customer chooses among the coins your store has payout addresses for. To fix the coin, send both, for example `\"network\": \"base\", \"currency\": \"USDC\"`; an invalid pair is refused with a 400 on `currency`.",
  troubleshooting: [
    {
      symptom: "POST /api/v1/invoices answers 401",
      cause: "The X-Payvify-Key header is missing, mistyped, or the key was rotated.",
      fix: "Reveal the key again in Dashboard > Developers and check the environment variable on the server, with no quotes or spaces.",
    },
    {
      symptom: "POST /api/v1/invoices answers 400 with Validation failed",
      cause: "A field has the wrong type: amount sent as a string, order_id as a number, or an invalid URL.",
      fix: "Read the `issues` object in the response: it lists the problem for each field.",
    },
    {
      symptom: "Every webhook fails the signature check",
      cause: "The body was parsed before the check, because express.json() runs first, or the secret is incomplete.",
      fix: "Declare the webhook route with express.raw() before app.use(express.json()), and use the full secret including the `whsec_` prefix.",
    },
    {
      symptom: "Webhooks never arrive",
      cause: "The callback URL is not public HTTPS, a firewall blocks Payvify, or the URL redirects (a redirect counts as a failure).",
      fix: "Use a public HTTPS URL that answers HTTP 200 directly, check Dashboard > Webhooks for the error, and keep the poller running.",
    },
    {
      symptom: "Webhooks are refused as stale",
      cause: "The server clock is wrong, or an old delivery was replayed.",
      fix: "Sync the clock with NTP. A resend from Dashboard > Webhooks carries a fresh timestamp.",
    },
    {
      symptom: "503 with code CHECKOUT_PAUSED, CHAIN_PAUSED, COIN_PAUSED or PRICE_UNAVAILABLE",
      cause: "Payments are paused for the platform, a network or a coin, or a price is temporarily unavailable.",
      fix: "Show the customer a retry message, or leave network and currency out so the customer can pick another coin.",
    },
    {
      symptom: "400 saying a coin is not available or the fee balance is due",
      cause: "The store has no payout address for that network, or the fee balance reached {{fee_limit}}, which pauses every coin whose fee goes on the balance: Bitcoin, Litecoin, Dogecoin, TRON, the native coins, and EURC on Base unless the router lists it.",
      fix: "Add the address in Payment methods, or pay the fee balance from the dashboard.",
    },
  ],
  faqs: [
    {
      question: "Is there a sandbox or a test mode?",
      answer:
        "No. payvify.io has no testnet. Test with a real $1 invoice paid in USDC on Base or Solana, and use Send test webhook in Dashboard > Developers to exercise your webhook code without paying. The test goes to the webhook URL saved on that page.",
    },
    {
      question: "How many times does Payvify send a webhook?",
      answer:
        "Up to 5 delivery attempts in total for an invoice, including resends from Dashboard > Webhooks. Answer with HTTP 200 within 8 seconds and without a redirect. Because a delivery can still be lost, keep the status check fallback.",
    },
    {
      question: "Can I use X-Payvify-Delivery to detect duplicates?",
      answer:
        "No: it changes on every attempt. Use the invoice id and your order's own status, and make the update conditional on the order still awaiting payment.",
    },
    {
      question: "Which statuses can an invoice have?",
      answer:
        "pending, confirming, paid and expired. There is no underpaid status: a payment below the amount never matches, so the invoice stays pending and then expires.",
    },
    {
      question: "What happens if I create two invoices for the same order?",
      answer:
        "Store the invoice id and reuse the payment URL while the invoice is open, as the sample does. Payvify also returns the open invoice again, with HTTP 200, but only when the whole request is the same: order_id, amount, amount_currency, network and currency, callback_url, success_url, description and metadata. Any difference creates a new invoice.",
    },
    {
      question: "How do I charge in euros?",
      answer:
        "Send `amount_currency: \"EUR\"`. The webhook then carries `amount_currency` and `requested_amount` in euros, and `base_amount` in dollars. A customer paying with EURC pays exactly that many euros.",
    },
    {
      question: "Do I need an SDK?",
      answer:
        "No. The API is two HTTPS endpoints and one signed webhook, so the built-in fetch and node:crypto are enough.",
    },
  ],
  related: [
    { label: "API reference", href: "/docs" },
    { label: "All integrations", href: "/integrations" },
    { label: "Next.js App Router", href: "/integrations/nextjs" },
    { label: "HMAC-SHA256 webhook verification guide", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Invoice lifecycle and idempotent checkout", href: "/guides/rest-api-invoice-lifecycle-idempotent-checkout" },
    { label: "Security", href: "/security" },
  ],
  limitations: [
    "Invoices are stated in USD or EUR; convert other currencies before creating them.",
    "Refunds are not an API call: send them from your own wallet.",
    "There is no test network; tests use real payments of a dollar or more.",
    "The callback URL must be public HTTPS in production, so local development needs a tunnel.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
