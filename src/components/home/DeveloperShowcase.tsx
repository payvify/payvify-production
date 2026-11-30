import React from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";

const CREATE_INVOICE = `curl https://payvify.io/api/v1/invoices \\
  -H "X-Payvify-Key: pvf_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 1250,
    "order_id": "A-1042",
    "callback_url": "https://shop.example/payvify/webhook",
    "success_url": "https://shop.example/thanks"
  }'`;

const CREATE_RESPONSE = `HTTP/1.1 201 Created

{
  "invoice_id": "inv_3f9c2a71d04e8b6a5c17",
  "order_id": "A-1042",
  "status": "pending",
  "payment_url": "https://payvify.io/pay/inv_3f9c2a71d04e8b6a5c17",
  "expires_at": "2026-11-30T15:02:00.000Z",
  "checkout_mode": "customer_selects_rail"
}`;

/**
 * The webhook check shown on the homepage. Exported so the tests can run it:
 * it must refuse to verify without a whsec_ secret and answer 401, never
 * throw, on a signature header of the wrong length or with odd characters.
 */
export const VERIFY_WEBHOOK = `import crypto from "node:crypto";

export async function POST(request) {
  // Never verify without the real secret: an empty key can be forged.
  const secret = process.env.PAYVIFY_WEBHOOK_SECRET ?? "";
  if (!secret.startsWith("whsec_")) {
    return new Response("Webhook secret not set", { status: 500 });
  }

  const body = await request.text();
  const expected = Buffer.from("sha256=" + crypto
    .createHmac("sha256", secret)
    .update(body)
    .digest("hex"));
  const received = Buffer.from(
    request.headers.get("x-payvify-signature") ?? ""
  );

  // Compare bytes: timingSafeEqual throws on different lengths.
  const valid =
    received.length === expected.length &&
    crypto.timingSafeEqual(received, expected);
  if (!valid) return new Response("Invalid signature", { status: 401 });

  const event = JSON.parse(body);
  const age = Math.abs(Date.now() - Date.parse(event.timestamp));
  if (!(age <= 15 * 60 * 1000)) return new Response("Stale", { status: 400 });

  if (event.status === "paid" && !event.test) {
    // Check event.invoice_id and the amount, then mark
    // order event.order_id as paid (once) and ship it.
  }
  return new Response("ok");
}`;

/** Comments and strings in a lighter colour; everything else as is. */
function CodeLines({ code }: { code: string }) {
  return (
    <>
      {code.split("\n").map((line, i) => {
        const trimmed = line.trimStart();
        const isComment = trimmed.startsWith("//") || trimmed.startsWith("#");
        return (
          <span key={i} className={isComment ? "text-slate-400" : undefined}>
            {line}
            {"\n"}
          </span>
        );
      })}
    </>
  );
}

function CodePanel({ title, code, label }: { title: string; code: string; label: string }) {
  return (
    <div className="pv-code">
      <div className="pv-code-title">{title}</div>
      <pre tabIndex={0} aria-label={label}>
        <code>
          <CodeLines code={code} />
        </code>
      </pre>
    </div>
  );
}

const FACTS = [
  "Invoices in USD or EUR. Let the customer choose the coin, or fix it with currency and network.",
  "A signed invoice.paid webhook once the payment is final, with up to five delivery attempts and a delivery log you can resend from.",
  "Free plugins for WooCommerce and other shop software, and hosted payment links that need no code at all.",
  "Test the whole flow with a $1 invoice paid in USDC on Base or Solana, where the network fee is under a cent.",
];

/** What an integration looks like: one request to create, one check to trust. */
export function DeveloperShowcase() {
  return (
    <section aria-labelledby="developers-heading" className="cv-auto scroll-mt-24">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12">
        <div className="lg:col-span-5 space-y-6">
          <h2 id="developers-heading" className="pv-h2">
            One request to charge, one check to trust it
          </h2>
          <p className="pv-lead">
            Create an invoice with a single HTTP call and send your customer to the payment page it
            returns. When the payment is final, Payvify signs a webhook with your secret so your server
            can act on it without polling.
          </p>
          <ul className="space-y-3">
            {FACTS.map((fact) => (
              <li key={fact} className="flex gap-3 text-sm text-slate-300 leading-relaxed">
                <CheckCircle2 className="w-4 h-4 mt-0.5 text-emerald-400 shrink-0" aria-hidden="true" />
                <span>{fact}</span>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/docs" className="btn-primary-fintech px-5 py-3 rounded-xl text-sm">
              Read the API reference
            </Link>
            <Link href="/docs/woocommerce" className="btn-secondary-fintech px-5 py-3 rounded-xl text-sm">
              Set up WooCommerce
            </Link>
            <Link href="/integrations" className="btn-secondary-fintech px-5 py-3 rounded-xl text-sm">
              All integrations
            </Link>
          </div>
        </div>
        <div className="lg:col-span-7 space-y-4 min-w-0">
          <CodePanel title="Create an invoice" code={CREATE_INVOICE} label="Example request that creates an invoice" />
          <CodePanel title="Response (main fields)" code={CREATE_RESPONSE} label="Example response with the payment page URL" />
          <CodePanel title="Verify the webhook (Node.js)" code={VERIFY_WEBHOOK} label="Example webhook signature check in Node.js" />
        </div>
      </div>
    </section>
  );
}
