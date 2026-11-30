import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Code2, Webhook, Terminal, Layers, ArrowRight } from "lucide-react";
import { buildPageMetadata } from "@/lib/schema";
import { CopyCodeButton } from "@/components/CopyCodeButton";
import { FaqAccordion } from "@/components/FaqAccordion";
import { JsonLd } from "@/components/JsonLd";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title: "REST API v1, Verify-Payment & HMAC-SHA256 Webhook Documentation",
    description:
      "Complete developer reference for Payvify REST API v1: create non-custodial USDC/USDT invoices, verify transaction hashes via Multi-RPC failover, and validate HMAC-SHA256 webhooks.",
    path: "/docs",
    keywords: [
      "Payvify API documentation",
      "crypto payment REST API",
      "HMAC-SHA256 webhook verification",
      "USDC invoice API",
    ],
  });
}

const DOCS_FAQS = [
  {
    question: "How do I authenticate server-to-server calls to POST /api/v1/invoices?",
    answer:
      "Include your Merchant Store API Key in the X-Payvify-Key HTTP header (pvf_live_<48_hex_chars>). Never expose pvf_live_ keys in client-side browser bundles.",
  },
  {
    question: "What happens if an RPC node is rate-limited during payment verification?",
    answer:
      "Both GET /api/v1/invoices/[invoice_id] and POST /api/verify-payment execute through Payvify's Multi-RPC Failover Pool with a 4,500 ms per-attempt timeout, automatically failing over to secondary providers and public nodes without dropping customer verifications.",
  },
  {
    question: "How do I prevent duplicate order fulfillment on webhook retries?",
    answer:
      "Verify X-Payvify-Signature over the raw UTF-8 request body using constant-time HMAC comparison, then check your database idempotently by event.invoice_id or event.order_id before marking the order fulfilled.",
  },
];

const CURL_EXAMPLE = `curl -X POST https://payvify.io/api/v1/invoices \\
  -H "Content-Type: application/json" \\
  -H "X-Payvify-Key: pvf_live_your_store_api_key" \\
  -d '{
    "amount": 49.95,
    "currency": "USDC",
    "network": "base",
    "order_id": "ORD-2026-9041",
    "callback_url": "https://yourstore.example/api/webhooks/payvify",
    "success_url": "https://yourstore.example/thank-you",
    "metadata": {
      "customer_id": "cust_8821",
      "plan": "pro_annual"
    }
  }'`;

const NODE_WEBHOOK_EXAMPLE = `import crypto from "node:crypto";
import express from "express";

const app = express();

// Parse raw body buffer BEFORE JSON parsing to preserve exact HMAC byte stream
app.post(
  "/api/webhooks/payvify",
  express.raw({ type: "application/json" }),
  (req, res) => {
    const signature = req.header("x-payvify-signature") || "";
    const webhookSecret = process.env.PAYVIFY_WEBHOOK_SECRET!; // whsec_...
    const rawBody = req.body.toString("utf8");

    const expected =
      "sha256=" +
      crypto.createHmac("sha256", webhookSecret).update(rawBody, "utf8").digest("hex");

    const sigBuf = Buffer.from(signature, "utf8");
    const expBuf = Buffer.from(expected, "utf8");

    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return res.status(401).send("Invalid HMAC signature");
    }

    const event = JSON.parse(rawBody);
    if (event.event === "invoice.paid" && event.status === "paid") {
      // Fulfill order idempotently using event.order_id and event.tx_hash
      console.log("Settled Order:", event.order_id, "TxHash:", event.tx_hash);
    }

    return res.status(200).json({ received: true });
  }
);`;

const PHP_WEBHOOK_EXAMPLE = `<?php
$raw_body  = file_get_contents('php://input');
$signature = $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ?? '';
$secret    = getenv('PAYVIFY_WEBHOOK_SECRET'); // whsec_...

$expected = 'sha256=' . hash_hmac('sha256', $raw_body, $secret);

if (!hash_equals($expected, $signature)) {
    http_response_code(401);
    exit('Invalid signature');
}

$event = json_decode($raw_body, true);
if (($event['status'] ?? '') === 'paid') {
    // Fulfill order $event['order_id'] idempotently
}
http_response_code(200);
echo 'OK';`;

export default function ApiDocsPage() {
  return (
    <>
      <JsonLd
        docsArticle={{
          headline:
            "Payvify REST API v1 & HMAC-SHA256 Webhook Developer Specification",
          description:
            "Reference documentation for non-custodial USDC/USDT invoice creation, Multi-RPC on-chain verification, and cryptographic webhook validation.",
          path: "/docs",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "API Documentation", path: "/docs" },
        ]}
        faqs={DOCS_FAQS}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-12">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-white/[0.08]">
          <div className="space-y-3 max-w-3xl">
            <div className="eyebrow-pill">
              <Code2 className="w-3.5 h-3.5 text-emerald-400" />
              <span>Payvify Merchant API v1</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
              REST API &amp; HMAC-SHA256 Webhook Specification
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              Integrate non-custodial USDC and USDT payments into any SaaS backend, mobile app, or custom storefront with clean REST endpoints and constant-time HMAC-SHA256 webhooks.
            </p>
          </div>

          <Link
            href="/docs/woocommerce"
            className="btn-secondary-fintech !min-h-0 px-4 py-2.5 rounded-xl text-xs whitespace-nowrap"
          >
            <Layers className="w-4 h-4 text-emerald-400" />
            <span>WooCommerce Plugin</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {/* Endpoint 1: POST /api/v1/invoices */}
        <section className="space-y-5">
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 rounded-md text-xs font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
              POST
            </span>
            <code className="text-lg font-mono font-bold text-white">
              /api/v1/invoices
            </code>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Creates a new 30-minute payment invoice authenticated via your Merchant Store API Key (<code className="font-mono text-emerald-300">X-Payvify-Key: pvf_live_...</code>). Automatically resolves <code className="font-mono">router_split</code> when a <code className="font-mono">PayvifyRouter</code> contract is configured on that network, or falls back seamlessly to collision-free 4-decimal <code className="font-mono">direct_p2p</code> mode.
          </p>

          <div className="rounded-xl overflow-hidden border border-slate-800 bg-carbon-950">
            <div className="px-4 py-2.5 bg-carbon-900 border-b border-slate-800 flex items-center justify-between">
              <span className="text-xs font-mono text-slate-400 flex items-center gap-2">
                <Terminal className="w-3.5 h-3.5 text-emerald-400" />
                cURL Request Example
              </span>
              <CopyCodeButton code={CURL_EXAMPLE} />
            </div>
            <pre className="p-4 overflow-x-auto text-xs sm:text-sm font-mono text-slate-200 leading-relaxed">
              <code>{CURL_EXAMPLE}</code>
            </pre>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-label="Create Invoice Parameters"
            className="table-wrapper"
          >
            <table>
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Type</th>
                  <th>Required</th>
                  <th>Specification</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row" className="font-mono text-xs text-emerald-300">
                    amount
                  </th>
                  <td className="font-mono text-xs">number</td>
                  <td>Yes</td>
                  <td>
                    Order amount, in US dollars unless{" "}
                    <code className="font-mono">amount_currency</code> says
                    otherwise. Worth between 0.50 and 1,000,000.00 USD.
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="font-mono text-xs text-emerald-300">
                    amount_currency
                  </th>
                  <td className="font-mono text-xs">
                    &quot;USD&quot; | &quot;EUR&quot;
                  </td>
                  <td>No</td>
                  <td>
                    Currency of <code className="font-mono">amount</code>.
                    Defaults to USD. With EUR and EURC the customer pays
                    exactly that many EURC; any other combination is
                    converted at the live EUR/USD rate when the invoice is
                    created.
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="font-mono text-xs text-emerald-300">
                    currency
                  </th>
                  <td className="font-mono text-xs">
                    &quot;USDC&quot; | &quot;USDT&quot; | &quot;EURC&quot; |
                    &quot;SOL&quot; | &quot;BTC&quot; | &quot;ETH&quot; |
                    &quot;POL&quot; | &quot;BNB&quot; | &quot;LTC&quot; |
                    &quot;DOGE&quot; | &quot;TRX&quot;
                  </td>
                  <td>No</td>
                  <td>
                    Asset the customer pays in. USDC and USDT on every EVM
                    network and Solana, and USDT on TRON; EURC on Base and
                    Solana; SOL on Solana; BTC on Bitcoin; LTC on Litecoin;
                    DOGE on Dogecoin; TRX on TRON; ETH on Base and Arbitrum;
                    POL on Polygon; BNB on BNB Smart Chain. Native coins (SOL
                    excepted) and every payment on Bitcoin, Litecoin, Dogecoin
                    and TRON go straight to your wallet in full; their 0.5% fee
                    goes on your fee balance.
                    Leave it out to let the customer
                    choose (see Universal checkout below).
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="font-mono text-xs text-emerald-300">
                    network
                  </th>
                  <td className="font-mono text-xs">string</td>
                  <td>No</td>
                  <td>
                    One of: base, polygon, arbitrum, bsc, solana, bitcoin,
                    litecoin, dogecoin, tron, or base_sepolia for test
                    payments. Leave it out to let the customer choose (see
                    Universal checkout below).
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="font-mono text-xs text-emerald-300">
                    order_id
                  </th>
                  <td className="font-mono text-xs">string</td>
                  <td>Yes</td>
                  <td>
                    Your internal order or subscription reference ID (max 128 chars).
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="font-mono text-xs text-emerald-300">
                    callback_url
                  </th>
                  <td className="font-mono text-xs">string (URL)</td>
                  <td>Optional</td>
                  <td>
                    HTTPS/HTTP endpoint receiving signed HMAC-SHA256 webhook POSTs.
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="font-mono text-xs text-emerald-300">
                    success_url
                  </th>
                  <td className="font-mono text-xs">string (URL)</td>
                  <td>Optional</td>
                  <td>
                    Customer redirect URL after on-chain payment confirmation.
                  </td>
                </tr>
                <tr>
                  <th scope="row" className="font-mono text-xs text-emerald-300">
                    metadata
                  </th>
                  <td className="font-mono text-xs">object</td>
                  <td>Optional</td>
                  <td>
                    Arbitrary key-value JSON echoed verbatim inside signed webhooks.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="p-4 rounded-xl bg-carbon-900 border border-slate-800 space-y-2 text-sm text-slate-300 leading-relaxed">
            <h2 className="text-base font-bold text-white">Universal checkout</h2>
            <p>
              Leave out <code className="font-mono text-emerald-300">network</code>,
              <code className="font-mono text-emerald-300"> currency</code>, or both, and the customer
              chooses on the payment page among the networks your store has a payout address for. Give
              <code className="font-mono text-emerald-300"> currency</code> alone (for example USDC) to let them
              choose only the network.
            </p>
            <p>
              Such an invoice is returned with{" "}
              <code className="font-mono text-emerald-300">checkout_mode: &quot;customer_selects_rail&quot;</code>{" "}
              and <code className="font-mono text-emerald-300">payment_instructions: null</code>. Until the
              customer chooses, the invoice status endpoint returns{" "}
              <code className="font-mono text-emerald-300">network: null</code>. Once they choose, it is priced
              like any other invoice and the webhook you receive is the same. The customer can change the
              choice until a payment is detected.
            </p>
          </div>
        </section>

        {/* Endpoint 2 & 3 */}
        <section className="space-y-4 pt-6 border-t border-slate-800">
          <div className="flex items-center gap-3">
            <span className="px-2.5 py-1 rounded-md text-xs font-mono font-bold bg-sky-500/20 text-sky-300 border border-sky-500/40">
              GET
            </span>
            <code className="text-lg font-mono font-bold text-white">
              /api/v1/invoices/[invoice_id]
            </code>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Polls live invoice state (<code className="font-mono">pending</code> | <code className="font-mono">confirming</code> | <code className="font-mono">paid</code> | <code className="font-mono">expired</code>) and queries Payvify&apos;s Multi-RPC Failover Pool via <code className="font-mono">viem</code> to verify block confirmations on-chain.
          </p>

          <div className="flex items-center gap-3 pt-2">
            <span className="px-2.5 py-1 rounded-md text-xs font-mono font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
              POST
            </span>
            <code className="text-lg font-mono font-bold text-white">
              /api/verify-payment
            </code>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            Verifies an explicit <code className="font-mono">&#123; invoice_id, tx_hash, network &#125;</code> submission on-chain while enforcing strict anti-replay guards (<code className="font-mono">MALFORMED_TX_HASH</code>, <code className="font-mono">WRONG_NETWORK</code>, <code className="font-mono">TX_REPLAY_REJECTED</code>, <code className="font-mono">INVOICE_ALREADY_PAID</code>).
          </p>
        </section>

        {/* Webhooks Section */}
        <section className="space-y-6 pt-6 border-t border-slate-800">
          <div className="flex items-center gap-2.5">
            <Webhook className="w-5 h-5 text-emerald-400" />
            <h2 className="text-2xl font-bold text-white">
              Verifying HMAC-SHA256 Webhooks (X-Payvify-Signature)
            </h2>
          </div>
          <p className="text-sm text-slate-300 leading-relaxed">
            When an invoice transitions to <code className="font-mono text-emerald-300">paid</code>, Payvify sends a JSON <code className="font-mono">POST</code> payload to your <code className="font-mono">callback_url</code> signed with your store&apos;s <code className="font-mono">whsec_...</code> Webhook Secret. Always verify the <code className="font-mono">X-Payvify-Signature</code> header over the raw request bytes using constant-time digest comparison:
          </p>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl overflow-hidden border border-slate-800 bg-carbon-950">
              <div className="px-4 py-2.5 bg-carbon-900 border-b border-slate-800 flex items-center justify-between">
                <span className="text-xs font-mono text-slate-400">
                  Node.js / TypeScript Verification
                </span>
                <CopyCodeButton code={NODE_WEBHOOK_EXAMPLE} />
              </div>
              <pre className="p-4 overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed">
                <code>{NODE_WEBHOOK_EXAMPLE}</code>
              </pre>
            </div>

            <div className="rounded-xl overflow-hidden border border-slate-800 bg-carbon-950">
              <div className="px-4 py-2.5 bg-carbon-900 border-b border-slate-800 flex items-center justify-between">
                <span className="text-xs font-mono text-slate-400">
                  PHP / WordPress Verification
                </span>
                <CopyCodeButton code={PHP_WEBHOOK_EXAMPLE} />
              </div>
              <pre className="p-4 overflow-x-auto text-xs font-mono text-slate-200 leading-relaxed">
                <code>{PHP_WEBHOOK_EXAMPLE}</code>
              </pre>
            </div>
          </div>
        </section>

        <FaqAccordion
          title="Developer Integration & Webhook FAQs"
          items={DOCS_FAQS}
        />
      </div>
    </>
  );
}
