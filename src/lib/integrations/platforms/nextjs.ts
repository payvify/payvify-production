import type { IntegrationPageEntry } from "../types";

const ENV_SAMPLE = `# .env.local (never commit it). Values from Dashboard > Developers.
PAYVIFY_API_KEY=paste-your-store-api-key-here
PAYVIFY_WEBHOOK_SECRET=paste-your-webhook-secret-here
SITE_URL=https://shop.example.com
# A random string of at least 16 characters; Vercel sends it to your scheduled poll route.
CRON_SECRET=paste-a-long-random-string-here`;

const LIB_SAMPLE = `// lib/payvify.ts: server-only helpers for the App Router.
import "server-only";
import crypto from "node:crypto";
// Your database code. Order is { id, total, currency: "USD" | "EUR", status,
// payvifyInvoiceId, payvifyPaymentUrl, payvifyExpiresAt }.
import { flagForReview, markOrderPaid, type Order } from "@/lib/orders";

const PAYVIFY_URL = "https://payvify.io";
const MAX_AGE_MS = 15 * 60 * 1000;

/** The fields this code reads from a Payvify response or webhook body. */
export interface PayvifyInvoice {
  invoice_id: string;
  order_id: string;
  status: "pending" | "confirming" | "paid" | "expired";
  payment_url?: string;
  expires_at?: string;
  base_amount?: number; // always US dollars
  amount_currency?: "USD" | "EUR";
  requested_amount?: number | null; // in amount_currency
  tx_hash?: string | null;
  timestamp?: string; // when the webhook was signed
  test?: boolean; // true for Send test webhook
}

export async function createInvoice(order: Order): Promise<PayvifyInvoice> {
  const site = process.env.SITE_URL ?? "";
  const response = await fetch(PAYVIFY_URL + "/api/v1/invoices", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Payvify-Key": process.env.PAYVIFY_API_KEY ?? "" },
    body: JSON.stringify({
      amount: Math.round(order.total * 100) / 100, // a JSON number
      amount_currency: order.currency,
      order_id: order.id,
      description: "Order #" + order.id,
      callback_url: site + "/payvify/webhook",
      success_url: site + "/orders/" + encodeURIComponent(order.id),
    }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error("Payvify " + response.status + ": " + (data.error ?? "no details"));
  return data as PayvifyInvoice;
}

/** Constant-time comparison of the UTF-8 bytes; false, never an exception, when the lengths differ. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

/** "sha256=" + HMAC-SHA256 of the raw body, keyed with the full whsec_ secret. */
export function isValidSignature(rawBody: string, header: string | null): boolean {
  const secret = process.env.PAYVIFY_WEBHOOK_SECRET ?? "";
  // Never verify without the real secret: an HMAC keyed with "" can be forged by anyone.
  if (!secret.startsWith("whsec_")) {
    console.error("PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_");
    return false;
  }
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return safeEqual(header ?? "", expected);
}

export function isFresh(timestamp: string | undefined): boolean {
  const sentAt = Date.parse(timestamp ?? "");
  return Number.isFinite(sentAt) && Math.abs(Date.now() - sentAt) <= MAX_AGE_MS;
}

export function amountMatches(invoice: PayvifyInvoice, order: Order): boolean {
  const currency = invoice.amount_currency ?? "USD";
  const amount = invoice.requested_amount ?? (currency === "USD" ? invoice.base_amount : undefined);
  return currency === order.currency && amount !== undefined && Math.abs(amount - order.total) <= 0.01;
}

export async function fetchInvoice(invoiceId: string): Promise<PayvifyInvoice> {
  const response = await fetch(PAYVIFY_URL + "/api/v1/invoices/" + encodeURIComponent(invoiceId), {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw new Error("Payvify " + response.status);
  return (await response.json()) as PayvifyInvoice;
}

/** Marks the order paid once, after the amount check. Webhooks and polls can repeat. */
export async function settle(order: Order, invoice: PayvifyInvoice): Promise<void> {
  if (order.status === "paid") return;
  if (!amountMatches(invoice, order)) {
    await flagForReview(order.id, "Payvify amount differs from the order total: " + invoice.invoice_id);
    return;
  }
  // markOrderPaid must only change an order still awaiting payment, for example
  // UPDATE orders SET status = 'paid', tx_hash = $2 WHERE id = $1 AND status = 'awaiting_payment'
  await markOrderPaid(order.id, invoice.tx_hash ?? null);
}

/** Reads the invoice once and settles the order when it is paid. */
export async function checkOrderPayment(order: Order): Promise<void> {
  if (order.status !== "awaiting_payment" || !order.payvifyInvoiceId) return;
  const invoice = await fetchInvoice(order.payvifyInvoiceId);
  if (invoice.invoice_id === order.payvifyInvoiceId && invoice.status === "paid") await settle(order, invoice);
}`;

const ACTION_SAMPLE = `// app/orders/[id]/actions.ts: the "Pay with crypto" button.
"use server";

import { redirect } from "next/navigation";
import { createInvoice } from "@/lib/payvify";
import { findOrder, saveInvoice } from "@/lib/orders";

export async function payWithCrypto(orderId: string) {
  // Check here that the order belongs to the signed-in customer.
  const order = await findOrder(orderId);
  if (!order || order.status !== "awaiting_payment") redirect("/orders");

  // Reuse an invoice that is still open instead of creating a second one.
  if (order.payvifyPaymentUrl && Date.parse(order.payvifyExpiresAt ?? "") > Date.now()) {
    redirect(order.payvifyPaymentUrl);
  }

  let paymentUrl: string;
  try {
    const invoice = await createInvoice(order);
    await saveInvoice(order.id, invoice.invoice_id, invoice.payment_url ?? "", invoice.expires_at ?? "");
    paymentUrl = invoice.payment_url ?? "";
  } catch (error) {
    console.error("Payvify invoice failed", order.id, error);
    redirect("/orders/" + encodeURIComponent(order.id) + "?payment=failed");
  }
  redirect(paymentUrl); // outside the try: redirect() works by throwing
}

// In app/orders/[id]/page.tsx:
// <form action={payWithCrypto.bind(null, order.id)}>
//   <button type="submit">Pay with crypto</button>
// </form>`;

const WEBHOOK_SAMPLE = `// app/payvify/webhook/route.ts: POST https://shop.example.com/payvify/webhook
import { isFresh, isValidSignature, settle, type PayvifyInvoice } from "@/lib/payvify";
import { findOrder } from "@/lib/orders";

export async function POST(request: Request) {
  const raw = await request.text(); // the exact body Payvify signed; never request.json() first
  if (!isValidSignature(raw, request.headers.get("x-payvify-signature"))) {
    return new Response("bad signature", { status: 401 });
  }

  let event: PayvifyInvoice;
  try {
    event = JSON.parse(raw) as PayvifyInvoice;
  } catch {
    return new Response("bad json", { status: 400 });
  }
  if (!isFresh(event.timestamp)) return new Response("stale", { status: 400 });
  if (event.test === true) return new Response("test received");
  if (event.status !== "paid") return new Response("ignored"); // pending, confirming, expired

  const order = await findOrder(event.order_id);
  if (!order || order.payvifyInvoiceId !== event.invoice_id) {
    return new Response("unknown invoice", { status: 400 });
  }
  await settle(order, event);
  return new Response("ok"); // 200 within 8 seconds, no redirect
}`;

const POLL_SAMPLE = `// app/api/payvify/poll/route.ts: the fallback when a webhook is blocked.
import { checkOrderPayment, safeEqual } from "@/lib/payvify";
import { ordersAwaitingPayment } from "@/lib/orders";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || !safeEqual(request.headers.get("authorization") ?? "", "Bearer " + secret)) {
    return new Response("unauthorized", { status: 401 });
  }
  // Orders awaiting payment from the last 48 hours, 20 per run.
  const orders = await ordersAwaitingPayment({ hours: 48, limit: 20 });
  for (const order of orders) {
    try {
      await checkOrderPayment(order);
    } catch (error) {
      console.error("Payvify poll", order.id, error);
    }
  }
  return Response.json({ checked: orders.length });
}

// vercel.json, on every plan (Hobby runs a schedule at most every 15 minutes):
// { "schedules": { "payvify-poll": { "schedule": "*/15 * * * *", "path": "/api/payvify/poll", "requestMethod": "GET" } } }
// Not the legacy "crons" key: on Hobby it allows one run a day and refuses */15 at deploy time.
// Also call checkOrderPayment(order) on the order page when the customer returns.`;

const entry: IntegrationPageEntry = {
  slug: "nextjs",
  name: "Next.js",
  category: "developer",
  method: "api",
  metaTitle: "Accept Crypto Payments in Next.js",
  metaDescription:
    "Next.js App Router integration: a Server Action that creates the invoice, a route handler that verifies signed webhooks, and a cron fallback.",
  heroTitle: "Accept crypto payments in Next.js",
  heroSubtitle:
    "For the App Router: a Server Action creates the Payvify invoice and redirects, a route handler verifies the signed webhook from the raw body, and a cron route checks open orders.",
  summary:
    "A Server Action creates an invoice for the order with your store's API key and redirects the customer to the Payvify payment page. When the invoice is paid, Payvify sends a signed webhook to a route handler that reads the raw body with `await request.text()`, checks the signature, the timestamp, the invoice id and the amount, and marks the order paid once. A cron route and the order page read the invoice status as a fallback.",
  bestFor: [
    "Next.js 14, 15 and 16 apps on the App Router",
    "Shops and SaaS checkouts hosted on Vercel or any Node.js host",
    "Teams that prefer Server Actions and route handlers over a separate API server",
  ],
  requirements: [
    "Next.js 14 or newer with the App Router, on the Node.js runtime",
    "A public HTTPS address for the webhook; use a tunnel while developing",
    "A Payvify store with payout addresses, its API key and its webhook secret",
    "An orders table with columns for the Payvify invoice id, payment URL, expiry and transaction hash",
  ],
  timeMinutes: 120,
  difficulty: "Developer",
  steps: [
    {
      title: "Store the keys in the environment",
      body:
        "Create a store at `payvify.io/register` and add payout addresses in Payment methods on the dashboard home page. Open Dashboard > Developers, click Reveal key and Reveal webhook secret, and put them in `.env.local` locally and in your host's environment variables in production (first sample).\n\n- Never prefix them with `NEXT_PUBLIC_`: that would ship them to the browser.\n- The API key starts with `pvf_live_`; the webhook secret starts with `whsec_`.",
      check:
        "This request answers 400 with `Validation failed`, which proves the key works without creating an invoice: `curl -s -X POST https://payvify.io/api/v1/invoices -H \"Content-Type: application/json\" -H \"X-Payvify-Key: $PAYVIFY_API_KEY\" -d '{}'`.",
    },
    {
      title: "Add lib/payvify.ts",
      body:
        "Save the second sample as `lib/payvify.ts`. `import \"server-only\"` makes the build fail if a Client Component imports it, so the keys stay on the server. The file creates invoices, checks signatures, timestamps and amounts, reads invoices and settles orders.",
      check: "`next build` succeeds, and importing `@/lib/payvify` from a file with `\"use client\"` makes the build fail.",
    },
    {
      title: "Create the invoice in a Server Action",
      body:
        "Add the Server Action (third sample) and call it from a form on the order page. It reuses an open invoice, otherwise creates one, saves `invoice_id`, `payment_url` and `expires_at` on the order and redirects to `payment_url`.\n\nKeep `redirect()` outside `try`: it works by throwing, and a `catch` would swallow it.",
      check: "Submitting the form on a test order opens the Payvify payment page showing the order total.",
    },
    {
      title: "Verify the webhook in a route handler",
      body:
        "Add `app/payvify/webhook/route.ts` (fourth sample). It reads the body once with `await request.text()`, because the signature covers those exact bytes, then checks the signature, the JSON, the 15-minute `timestamp` window, `status == \"paid\"`, the stored invoice id and the amount, and answers 200.\n\n- Exclude this path from any `proxy.ts` (formerly `middleware.ts`) that redirects or requires sign-in.\n- The route uses `node:crypto`, so keep it on the Node.js runtime, which is the default.\n\nTo test it, open Dashboard > Developers, enter `https://your-site/payvify/webhook` as the Webhook URL and click Save URL: Send test webhook posts to that saved address. Invoices still use the `callback_url` they were created with.",
      check:
        "After you save the Webhook URL, Send test webhook in Dashboard > Developers reports HTTP 200, and `curl -i -X POST https://your-site/payvify/webhook` gets 401.",
    },
    {
      title: "Add the cron fallback",
      body:
        "Add the poll route (fifth sample) and schedule it. On Vercel, add the `schedules` entry from the end of the sample to `vercel.json` and set `CRON_SECRET` in the project's environment variables: Vercel sends it to the route as a bearer token.\n\n- On the Hobby plan a schedule runs at most every 15 minutes, so keep `*/15 * * * *` there. On Pro you can use `*/5 * * * *`.\n- Do not use the older `crons` key on Hobby: it allows one run a day, and a deployment with a more frequent cron expression fails.\n- Also call `checkOrderPayment(order)` on the order page when the customer comes back from Payvify, so the order updates without waiting for the schedule.",
      check: "With the webhook route disabled, a paid test order turns paid at the next scheduled run, or when you reload its order page.",
    },
    {
      title: "Make a $1 test payment",
      body:
        "payvify.io has no test network. Create a $1 order on your deployed site and pay it with USDC on Base or Solana from your own wallet; the money lands in your own payout wallet. Open Dashboard > Webhooks to see the delivery and your response.",
      check: "The order turns paid, and Dashboard > Webhooks shows the delivery answered with HTTP 200.",
    },
  ],
  codeSamples: [
    { label: "Environment variables", language: "bash", code: ENV_SAMPLE },
    { label: "lib/payvify.ts: invoices, signatures, amounts and settlement", language: "typescript", code: LIB_SAMPLE },
    { label: "app/orders/[id]/actions.ts: Server Action for the pay button", language: "typescript", code: ACTION_SAMPLE },
    { label: "app/payvify/webhook/route.ts: the signed webhook", language: "typescript", code: WEBHOOK_SAMPLE },
    { label: "app/api/payvify/poll/route.ts: the cron fallback", language: "typescript", code: POLL_SAMPLE },
  ],
  coinsNote:
    "Leave `network` and `currency` out of the request and the customer chooses among the coins your store has payout addresses for. To fix the coin, send both, for example `\"network\": \"solana\", \"currency\": \"USDC\"`; an invalid pair is refused with a 400 on `currency`.",
  troubleshooting: [
    {
      symptom: "Every webhook fails the signature check",
      cause: "The body was read with request.json() or changed before hashing, or the secret is incomplete.",
      fix: "Read it once with await request.text(), hash that string, then JSON.parse it. Use the full secret including `whsec_`.",
    },
    {
      symptom: "Webhooks get a 307 or 308 redirect",
      cause: "A proxy.ts or middleware.ts redirect, a trailing slash setting, or a www redirect sits in front of the route.",
      fix: "Use the exact final URL as callback_url and exclude the path from proxy.ts. Payvify counts a redirect as a failed delivery.",
    },
    {
      symptom: "The Server Action shows an error page instead of redirecting",
      cause: "redirect() was called inside try, and the catch block treated it as an error.",
      fix: "Call redirect() after the try and catch, as in the sample.",
    },
    {
      symptom: "POST /api/v1/invoices answers 401",
      cause: "PAYVIFY_API_KEY is missing in the deployed environment, or the key was rotated.",
      fix: "Set the variable in your host's settings for the right environment, redeploy, and reveal the key again in Dashboard > Developers if needed.",
    },
    {
      symptom: "The cron route answers 401",
      cause: "CRON_SECRET is not set, or differs from the value the scheduler sends.",
      fix: "Set CRON_SECRET in the environment; Vercel sends it automatically as Authorization: Bearer.",
    },
    {
      symptom: "503 with code CHECKOUT_PAUSED, CHAIN_PAUSED, COIN_PAUSED or PRICE_UNAVAILABLE",
      cause: "Payments are paused for the platform, a network or a coin, or a price is temporarily unavailable.",
      fix: "Show the customer a retry message, or leave network and currency out so the customer can pick another coin.",
    },
  ],
  faqs: [
    {
      question: "Can I use a route handler instead of a Server Action?",
      answer:
        "Yes. A POST route handler can create the invoice and return Response.redirect(invoice.payment_url, 303). Server Actions add Next.js's built-in origin check to the form, which is why the sample uses one.",
    },
    {
      question: "Does the webhook route work on the Edge runtime?",
      answer:
        "The sample uses node:crypto, so it needs the Node.js runtime, which is the default for route handlers. On the Edge runtime you would compute the HMAC with Web Crypto instead.",
    },
    {
      question: "Is there a sandbox or a test mode?",
      answer:
        "No. payvify.io has no testnet. Test with a real $1 invoice paid in USDC on Base or Solana, and use Send test webhook in Dashboard > Developers to exercise the webhook route without paying. The test goes to the webhook URL saved on that page.",
    },
    {
      question: "How many times does Payvify send a webhook?",
      answer:
        "Up to 5 delivery attempts in total for an invoice, including resends from Dashboard > Webhooks. Answer with HTTP 200 within 8 seconds and without a redirect, and keep the cron fallback for deliveries that never arrive.",
    },
    {
      question: "Which statuses can an invoice have?",
      answer:
        "pending, confirming, paid and expired. There is no underpaid status: a payment below the amount never matches, so the invoice stays pending and then expires.",
    },
    {
      question: "How do I charge in euros?",
      answer:
        "Set the order currency to EUR. The webhook then carries amount_currency and requested_amount in euros and base_amount in dollars, which the amount check in the sample already handles.",
    },
  ],
  related: [
    { label: "API reference", href: "/docs" },
    { label: "All integrations", href: "/integrations" },
    { label: "Node.js and Express", href: "/integrations/nodejs" },
    { label: "HMAC-SHA256 webhook verification guide", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Invoice lifecycle and idempotent checkout", href: "/guides/rest-api-invoice-lifecycle-idempotent-checkout" },
    { label: "Solutions for SaaS", href: "/solutions/saas" },
  ],
  limitations: [
    "Invoices are stated in USD or EUR; convert other currencies before creating them.",
    "Refunds are not an API call: send them from your own wallet.",
    "On Vercel's Hobby plan a schedule runs at most every 15 minutes (legacy cron jobs once a day), so the order page check matters.",
    "There is no test network; tests use real payments of a dollar or more.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
