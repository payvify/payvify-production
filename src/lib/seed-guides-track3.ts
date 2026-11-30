import type { SeedGuideDefinition } from "./seed-guides-track1";

export const SEED_GUIDES_TRACK_3: SeedGuideDefinition[] = [
  {
    id: "gde_t3_01_rest_idempotent",
    slug: "rest-api-invoice-lifecycle-idempotent-checkout",
    title:
      "Building an Idempotent Crypto Checkout With the Payvify REST API and Next.js",
    subtitle:
      "Architect a production Next.js App Router checkout using server-side pvf_live_ authentication, deterministic order-to-invoice idempotency locks, lifecycle state transitions, and hybrid polling plus webhook reconciliation.",
    meta_title:
      "Idempotent Crypto Checkout With Payvify REST API & Next.js | Developer Guide",
    meta_description:
      "Advanced engineering playbook for building an idempotent non-custodial crypto checkout in Next.js using pvf_live_ keys, invoice state machines, and hybrid verification.",
    difficulty_level: "advanced",
    learning_track: "developers",
    track_order: 1,
    estimated_minutes: 16,
    prerequisites: [
      "A Payvify account switched to Developer & Stores Mode with a Store API Key (pvf_live_...)",
      "A Next.js 14/15 App Router project (TypeScript) with a server-side relational database (PostgreSQL, MySQL, or SQLite)",
      "Configured 0x payout wallets on Base, Polygon, Arbitrum, BNB Smart Chain, or Base Sepolia Testnet",
    ],
    key_takeaways: [
      "Store API Keys (pvf_live_...) authenticate server-to-server requests via the X-Payvify-Key header (or an internal Bearer proxy) and must never be exposed in NEXT_PUBLIC_* environment variables or browser bundles.",
      "True checkout idempotency requires binding your internal order_id to the active Payvify invoice_id in your database before redirecting—preventing double-click race conditions from spawning duplicate invoices.",
      "Every Payvify invoice progresses deterministically from pending to paid or expired, while flag_only AML mode enriches metadata.aml_flagged without blocking valid on-chain settlement.",
      "Combining lightweight client status polling on GET /api/v1/invoices/[invoice_id] with asynchronous HMAC-SHA256 webhooks guarantees instant UI confirmation even if the buyer closes their browser tab.",
    ],
    intro_markdown: `Building a **production-grade programmatic crypto checkout** requires two strict engineering guarantees: your Merchant Store API Key (\`pvf_live_...\`) must remain 100% server-side, and repeated user clicks on "Pay With Crypto" must reuse an active unexpired invoice rather than generating orphan payment intents. When you integrate the [Payvify REST API v1](/docs) inside a Next.js App Router backend, Payvify orchestrates deterministic token unit pricing, [atomic \`PayvifyRouter\` splitting](/security), and multi-chain RPC verification while Customer funds flow directly into your self-custody \`0x\` wallet.

Unlike custodial processors that force you to manage multi-stage OAuth tokens, hosted SDK iframes, and rolling settlement holds, Payvify exposes two clean stateless JSON endpoints—\`POST /api/v1/invoices\` and \`GET /api/v1/invoices/[invoice_id]\`—authenticated via SHA-256 hashed constant-time key verification. Whether your buyers settle in [USDC](/accept/usdc) on [Base](/networks/base) or [USDT](/accept/usdt) on [Arbitrum One](/networks/arbitrum), the lifecycle state machine behaves identically across mainnet and Base Sepolia Testnet.

Follow the 6 sequential engineering steps below to wire a leak-proof Next.js checkout route handler, enforce database-level idempotency, handle every invoice status transition, and reconcile orders cleanly.`,
    steps: [
      {
        step_number: 1,
        title: "Provision Your Store Profile and Isolate pvf_live_ in Server Environment Variables",
        body_markdown: `Open \`/dashboard\`, switch the top workspace toggle to **Developer & Stores**, and create a dedicated Merchant Store profile. Payvify generates two cryptographic secrets for that store:
1. **Store API Key (\`pvf_live_...\`):** Stored in Payvify as an irreversible SHA-256 hex digest and verified in constant time via \`timingSafeEqualStrings\`.
2. **Webhook Signing Secret (\`whsec_...\`):** Stored encrypted at rest using 256-bit \`AES-256-GCM\` for outbound HMAC-SHA256 webhook signatures.

Place both credentials strictly inside server-only environment variables in your storefront's \`.env.local\` (never prefixed with \`NEXT_PUBLIC_\`):

\`\`\`bash
PAYVIFY_API_BASE_URL="http://localhost:3000"
PAYVIFY_STORE_API_KEY="pvf_live_9f8a7b6c5d4e3f2a1b0c9d8e7f6a5b4c"
PAYVIFY_WEBHOOK_SECRET="whsec_4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a"
NEXT_PUBLIC_APP_URL="https://store.example.com"
\`\`\``,
        verification:
          "Run grep or search across your Next.js src/ directory to confirm PAYVIFY_STORE_API_KEY is referenced exclusively inside server modules or app/api/**/route.ts handlers and never imported into 'use client' components.",
      },
      {
        step_number: 2,
        title: "Create an Idempotent Order-to-Invoice Lock Table in Your Application Database",
        body_markdown: `Before calling \`POST /api/v1/invoices\`, your application backend must look up the canonical price of the order on the server and check whether an unexpired Payvify invoice is already bound to that \`order_id\`. Relying solely on client-side button disabling fails whenever a buyer refreshes the page, switches devices, or retries over a flaky mobile connection.

Add an idempotency mapping column (plus an expiration timestamp) to your internal \`checkout_orders\` table:

\`\`\`sql
CREATE TABLE IF NOT EXISTS checkout_orders (
  order_id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL,
  subtotal_usd NUMERIC(12, 2) NOT NULL,
  selected_currency TEXT NOT NULL DEFAULT 'USDC',
  selected_network TEXT NOT NULL DEFAULT 'base',
  payvify_invoice_id TEXT UNIQUE,
  payvify_checkout_url TEXT,
  invoice_expires_at TEXT,
  order_status TEXT NOT NULL DEFAULT 'pending_payment',
  tx_hash TEXT UNIQUE,
  updated_at TEXT NOT NULL
);
\`\`\`

Whenever a checkout request arrives for \`order_id\` (or an \`Idempotency-Key\` header matching \`ord_2026_8841\`) and \`order_status = 'pending_payment'\`, check if \`payvify_invoice_id\` is non-null and \`invoice_expires_at > CURRENT_TIMESTAMP\` (with a 90-second safety buffer) using the same selected \`currency\` and \`network\`. If valid, return the existing \`payvify_checkout_url\` immediately with zero upstream API calls.`,
        verification:
          "Execute two rapid concurrent POST requests for the same internal order_id and verify your database keeps a single payvify_invoice_id rather than creating duplicate Payvify invoices.",
      },
      {
        step_number: 3,
        title: "Implement the Next.js Server Route Handler Calling POST /api/v1/invoices",
        body_markdown: `Build \`app/api/checkout/crypto/route.ts\` in your Next.js App Router application. Validate the user's chosen network (\`base\`, \`polygon\`, \`arbitrum\`, \`bsc\`, or \`base_sepolia\`) and stablecoin (\`USDC\` or \`USDT\`) with Zod, compute the USD total strictly from server-side catalog pricing, and call Payvify using \`X-Payvify-Key\`:

\`\`\`ts
import { NextResponse } from "next/server";
import { z } from "zod";

const CheckoutReqSchema = z.object({
  orderId: z.string().min(3).max(128),
  currency: z.enum(["USDC", "USDT"]).default("USDC"),
  network: z.enum(["base", "polygon", "arbitrum", "bsc", "base_sepolia"]).default("base"),
});

export async function POST(req: Request) {
  const parsed = CheckoutReqSchema.safeParse(await req.json());
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid checkout parameters" }, { status: 400 });
  }

  const { orderId, currency, network } = parsed.data;
  // 1. Load canonical server-side order & verify idempotency lock
  const order = await loadOrderFromDatabase(orderId);
  if (!order || order.order_status === "paid") {
    return NextResponse.json({ error: "Order unavailable or already paid" }, { status: 409 });
  }

  if (
    order.payvify_invoice_id &&
    order.selected_currency === currency &&
    order.selected_network === network &&
    Date.parse(order.invoice_expires_at) > Date.now() + 90_000
  ) {
    return NextResponse.json({
      invoiceId: order.payvify_invoice_id,
      checkoutUrl: order.payvify_checkout_url,
      reused: true,
    });
  }

  // 2. Create fresh non-custodial Payvify invoice
  const upstream = await fetch(\`\${process.env.PAYVIFY_API_BASE_URL}/api/v1/invoices\`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Payvify-Key": process.env.PAYVIFY_STORE_API_KEY!,
    },
    body: JSON.stringify({
      amount: Number(order.subtotal_usd),
      currency,
      network,
      order_id: orderId,
      description: \`Order #\${orderId}\`,
      callback_url: \`\${process.env.NEXT_PUBLIC_APP_URL}/api/webhooks/payvify\`,
      success_url: \`\${process.env.NEXT_PUBLIC_APP_URL}/orders/\${orderId}/confirmation\`,
      settlement_mode: "auto",
      metadata: {
        customer_id: order.customer_id,
        idempotency_scope: \`\${orderId}:\${network}:\${currency}\`,
      },
    }),
    cache: "no-store",
  });

  const data = await upstream.json();
  if (!upstream.ok) {
    return NextResponse.json({ error: data.error || "Upstream gateway error" }, { status: 502 });
  }

  await saveInvoiceLockToOrder(orderId, {
    invoiceId: data.invoice.id,
    checkoutUrl: data.checkout_url,
    expiresAt: data.invoice.expires_at,
    currency,
    network,
  });

  return NextResponse.json({
    invoiceId: data.invoice.id,
    checkoutUrl: data.checkout_url,
    reused: false,
  });
}
\`\`\``,
        verification:
          "Invoke POST /api/checkout/crypto with network='base_sepolia' and confirm HTTP 200 returns an inv_... identifier and a hosted /pay/inv_... checkoutUrl.",
      },
      {
        step_number: 4,
        title: "Model Deterministic Lifecycle State Transitions (pending, paid, expired, aml_flagged)",
        body_markdown: `Payvify invoices follow a strict monotonic state machine. Your fulfillment logic must never treat a browser redirect to \`success_url\` alone as proof of payment—any user can type a confirmation URL into their address bar. Instead, map Payvify's canonical server states explicitly:

- **\`pending\`:** Invoice is live inside its {{invoice_expiry,adj}} window (\`expires_at > now\`), awaiting on-chain \`PayvifyRouter.processPayment\` or exact \`direct_p2p\` transfer verification.
- **\`paid\`:** On-chain transaction receipt is confirmed on the target EVM network, \`tx_hash\` is cryptographically bound (anti-replay locked), and funds are settled in your \`0x\` wallet.
- **\`expired\`:** The {{invoice_expiry,adj}} quote window elapsed without verified settlement. If the customer still wants to check out, generate a fresh invoice lock for \`order_id\`.
- **\`metadata.aml_flagged === true\` (Compliance Review):** When platform AML enforcement is set to \`flag_only\` (see [No-KYC & AML Compliance Architecture](/no-kyc-compliance)), an on-chain payment from a flagged wallet settles non-custodially on-chain (\`status: "paid"\`) while attaching \`aml_flagged: true\` and \`aml_risk_category\` inside \`metadata\`. Route flagged high-value orders to manual compliance review before shipping physical or enterprise licenses.`,
        verification:
          "Test your order state reducer against mock payloads for pending, expired, clean paid, and paid + metadata.aml_flagged=true to verify entitlements unlock only on clean paid states.",
      },
      {
        step_number: 5,
        title: "Build a Server-Proxied Status Poller With GET /api/v1/invoices/[invoice_id]",
        body_markdown: `When a buyer lands on your \`success_url\` (or if you render an inline order-status screen), poll your own lightweight Next.js status endpoint every 3 seconds for up to 30 seconds as a fast fallback in case webhook delivery is still in flight. Inside your server endpoint, query \`GET /api/v1/invoices/[invoice_id]\` using \`X-Payvify-Key\`:

\`\`\`ts
export async function syncInvoiceFromPayvify(invoiceId: string) {
  const res = await fetch(
    \`\${process.env.PAYVIFY_API_BASE_URL}/api/v1/invoices/\${encodeURIComponent(invoiceId)}\`,
    {
      method: "GET",
      headers: { "X-Payvify-Key": process.env.PAYVIFY_STORE_API_KEY! },
      cache: "no-store",
    }
  );
  if (!res.ok) throw new Error(\`Status check failed with HTTP \${res.status}\`);
  const payload = await res.json();
  return payload.invoice as {
    id: string;
    order_id: string;
    status: "pending" | "paid" | "expired";
    pay_amount: string;
    currency: "USDC" | "USDT";
    network: string;
    tx_hash: string | null;
    metadata: Record<string, unknown>;
  };
}
\`\`\`

Make both your webhook handler (detailed in [Guide #12 on HMAC-SHA256 Webhooks](/guides/hmac-sha256-webhook-verification-security-guide)) and \`syncInvoiceFromPayvify\` call the **exact same idempotent database fulfillment transaction** (\`WHERE order_status != 'paid'\`), ensuring whichever path finishes first marks the order paid once and only once.`,
        verification:
          "Simulate both the confirmation page poller and the webhook arriving simultaneously and confirm your fulfillment function executes downstream license/email provisioning exactly once.",
      },
      {
        step_number: 6,
        title: "Execute an End-to-End Smoke Test on Base Sepolia Testnet",
        body_markdown: `Before switching default checkout defaults to Base Mainnet or Arbitrum One, run a full rehearsal on \`base_sepolia\`:
1. Trigger \`POST /api/checkout/crypto\` with \`network: "base_sepolia"\` and \`amount: 12.50\`.
2. Open the returned \`/pay/inv_...\` URL, connect a testnet wallet funded with Base Sepolia ETH and test USDC, and complete settlement.
3. Inspect \`/dashboard\` -> **Developer & Stores** -> **Webhook Delivery Logs** to verify HTTP \`200\` on your \`callback_url\`, and verify your \`checkout_orders\` row recorded \`order_status = 'paid'\` plus the 66-character \`0x\` \`tx_hash\`.`,
        verification:
          "Confirm your application database stores the exact Base Sepolia tx_hash, invoice_id, and settled timestamp, and that re-submitting POST /api/checkout/crypto returns HTTP 409 Order already paid.",
      },
    ],
    deep_dive_markdown: `## Reference Matrix: Payvify REST API v1 Invoice Lifecycle & HTTP Semantics

Designing resilient [SaaS](/solutions/saas) and e-commerce integrations is straightforward when your backend maps every HTTP status code and invoice state deterministically.

| Lifecycle Event / Condition | Endpoint / Source | HTTP / Status Code | Recommended Merchant Backend Action |
| :--- | :--- | :--- | :--- |
| **New Invoice Created** | \`POST /api/v1/invoices\` | \`201 Created\` (\`status: "pending"\`) | Persist \`invoice.id\`, \`checkout_url\`, and \`expires_at\` against \`order_id\`; redirect buyer |
| **Duplicate Click (<{{invoice_expiry:-1.5,num}}m old)** | Merchant DB Idempotency Layer | \`200 OK\` (\`reused: true\`) | Return cached \`checkout_url\` immediately without calling upstream API |
| **Invalid Store API Key** | \`POST /api/v1/invoices\` | \`401 Unauthorized\` | Alert DevOps; rotate or verify \`PAYVIFY_STORE_API_KEY\` in server secrets |
| **Rate Limit Exceeded (>120/min/IP)** | \`POST /api/v1/invoices\` | \`429 Too Many Requests\` | Apply jittered exponential backoff (\`500ms\`, \`1500ms\`) and verify server caching |
| **Verified Clean Settlement** | Webhook / \`GET /api/v1/invoices/[id]\` | \`status: "paid"\` | Atomically transition \`order_status -> 'paid'\`, persist \`tx_hash\`, unlock goods |
| **Flagged Wallet in flag_only Mode** | Webhook / \`GET /api/v1/invoices/[id]\` | \`status: "paid"\` + \`metadata.aml_flagged\` | Hold automated high-value fulfillment for compliance review; log \`aml_risk_category\` |
| **Strict AML Sanctions Hit** | \`POST /api/verify-payment\` | \`403 Forbidden\` (\`AML_ADDRESS_BLOCKED\`) | Invoice remains \`pending\`; Payvify refuses platform receipt & webhook dispatch |
| **Quote Window Elapsed ({{invoice_expiry,num}} min)** | Webhook / \`GET /api/v1/invoices/[id]\` | \`status: "expired"\` | Clear stale \`payvify_invoice_id\` lock so buyer can mint a fresh quote on retry |

### Why Server-to-Server Proxy Architecture Outperforms Client API Keys
Some legacy gateways encourage embedding "publishable" keys directly in client JavaScript, allowing attackers to inspect DevTools, tamper with line-item amounts, or spam thousands of bogus \$0.50 invoices to exhaust rate limits. By keeping \`pvf_live_...\` strictly inside your Next.js Route Handler (or Server Action), your backend enforces user authentication, inventory checks, promo-code math, and per-session rate limiting before Payvify ever mints an invoice.

### Handling Currency or Network Switching Mid-Checkout
What if a customer initially selects \`USDC\` on \`Polygon\`, lands on checkout, then goes back to your cart and switches to \`USDC\` on \`Base\`? Notice in Step 3 that our idempotency check scopes reuse to \`(orderId, selected_currency, selected_network)\`. When the buyer changes chain or token, your backend cleanly creates a new invoice bound to the new network's token contract and updates \`payvify_invoice_id\` on \`checkout_orders\`, while the previous unused \`pending\` invoice expires harmlessly after {{invoice_expiry}} with zero gas cost.`,
    faqs: [
      {
        question: "Should I pass pvf_live_ in an Authorization: Bearer header or X-Payvify-Key?",
        answer:
          "Payvify REST API v1 authenticates Merchant Store API Keys via the X-Payvify-Key: pvf_live_... HTTP header. Inside your own Next.js frontend-to-backend calls, authenticate your logged-in customer using your standard session cookie or internal Bearer JWT, and have your server Route Handler attach X-Payvify-Key when calling Payvify.",
      },
      {
        question: "What is the minimum and maximum USD invoice amount supported by POST /api/v1/invoices?",
        answer:
          "Fixed-amount invoices support any value from {{min_invoice}} USD up to {{max_invoice,dp2}} USD per single transaction. If you set allow_open_amount: true (for client-entered retainers, donations, or wallet top-ups), initial creation accepts amount: 0 and locks the exact token amount once the payer submits their chosen value.",
      },
      {
        question: "What happens if settlement_mode is set to 'auto' when creating an invoice?",
        answer:
          "When settlement_mode is 'auto' (recommended), Payvify automatically resolves to 'router_split' whenever an audited PayvifyRouter smart contract is configured on that chain—executing an atomic {{net_percent}} merchant / {{fee_percent}} fee split in one transaction—and gracefully falls back to 'direct_p2p' with deterministic 4-decimal micro-amount matching if no router contract is set.",
      },
      {
        question: "How long does a Payvify invoice stay valid before expiring?",
        answer:
          "Every Payvify invoice has a deterministic {{invoice_expiry,adj}} validity window (expires_at). Because USDC and USDT are USD-pegged stablecoins, there is zero 60-second exchange-rate volatility stress for buyers, while {{invoice_expiry}} cleanly bounds Direct P2P micro-offset reservations and cart inventory holds.",
      },
      {
        question: "Can one Payvify account issue separate pvf_live_ keys for staging and production stores?",
        answer:
          "Yes. Inside /dashboard in Developer & Stores Mode, a single merchant account can create multiple isolated Store profiles—for example, 'SaaS Staging (Base Sepolia)' and 'SaaS Production (Mainnet)'—each with its own independent pvf_live_ API key, whsec_ webhook secret, callback_url, and per-chain payout wallets.",
      },
    ],
    sources: [
      {
        label: "IETF RFC 9110 — HTTP Semantics: Idempotent Methods & Safe Retries",
        url: "https://datatracker.ietf.org/doc/html/rfc9110#section-9.2.2",
      },
      {
        label: "IETF HTTPAPI Working Group — The Idempotency-Key HTTP Header Field",
        url: "https://datatracker.ietf.org/doc/draft-ietf-httpapi-idempotency-key-header/",
      },
      {
        label: "Next.js Official Documentation — App Router Route Handlers & Server Security",
        url: "https://nextjs.org/docs/app/building-your-application/routing/route-handlers",
      },
      {
        label: "OWASP API Security Top 10 — Broken Authentication & Server-Side Secret Isolation",
        url: "https://owasp.org/API-Security/",
      },
    ],
    related_links: [
      { label: "Payvify REST API v1 Reference", href: "/docs" },
      {
        label: "Guide #12: HMAC-SHA256 Webhook Verification",
        href: "/guides/hmac-sha256-webhook-verification-security-guide",
      },
      { label: "SaaS Crypto Billing Solutions", href: "/solutions/saas" },
      { label: "Accept USDC Payments", href: "/accept/usdc" },
    ],
    author_name: "Payvify Protocol Engineering",
    author_role: "Principal Distributed Systems Architect",
    reviewer_name: "Payvify Security Engineering",
    reviewer_role: "Lead API & Cryptography Auditor",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
  {
    id: "gde_t3_02_hmac_webhooks",
    slug: "hmac-sha256-webhook-verification-security-guide",
    title:
      "Implementing HMAC-SHA256 Webhook Verification for Tamper-Proof Order Fulfillment",
    subtitle:
      "Prevent forged payment callbacks, timing side-channel leaks, and replay attacks using raw-byte HMAC-SHA256 verification, 5-minute timestamp windows, and idempotent SQL deduplication in Node.js/Next.js and PHP.",
    meta_title:
      "HMAC-SHA256 Crypto Webhook Verification Guide (Next.js & PHP) | Payvify",
    meta_description:
      "Learn how to verify Payvify X-Payvify-Signature HMAC-SHA256 webhooks using raw request bytes, crypto.timingSafeEqual, replay windows, and idempotent retries.",
    difficulty_level: "advanced",
    learning_track: "developers",
    track_order: 2,
    estimated_minutes: 15,
    prerequisites: [
      "Your Store's Webhook Signing Secret (whsec_...) copied from /dashboard -> Developer & Stores",
      "A publicly reachable HTTPS webhook endpoint (or local tunnel during Base Sepolia testing)",
      "Familiarity with Guide #11 on the Payvify REST API v1 invoice lifecycle",
    ],
    key_takeaways: [
      "Always compute HMAC-SHA256 over the exact unparsed raw UTF-8 request body string (request.text() in Next.js or php://input in PHP)—never re-serialize parsed JSON objects before hashing.",
      "Compare X-Payvify-Signature against your computed hex digest strictly via constant-time primitives (crypto.timingSafeEqual in Node.js or hash_equals in PHP) after verifying matching byte lengths.",
      "Enforce a 300-second (5-minute) freshness tolerance against payload.timestamp AND deduplicate invoice_id / tx_hash inside an atomic database transaction to neutralize replay attacks and network retries.",
      "Return HTTP 200 within 8 seconds by committing fulfillment state first and offloading slow tasks (PDF generation, SMTP emails) to background queues.",
    ],
    intro_markdown: `An unauthenticated or improperly verified **payment webhook endpoint** is equivalent to leaving an open vault door on your backend: because your \`callback_url\` must accept incoming HTTP \`POST\` requests from the public internet, any attacker who discovers the URL can send a fake \`{"event":"invoice.paid","order_id":"ord_999"}\` JSON body in hopes of unlocking free digital goods, SaaS credits, or gift cards.

Payvify eliminates spoofed callbacks using **RFC 2104 HMAC-SHA256 cryptographic message authentication**. Whenever an invoice transitions to \`paid\` on-chain (validated by [Multi-RPC consensus](/status) and [anti-replay verification](/security)), Payvify's \`dispatchInvoiceWebhook\` engine signs the exact raw JSON byte stream with your store's unique \`whsec_...\` secret—decrypted momentarily in server RAM from \`AES-256-GCM\` storage—and transmits the hex digest inside the \`X-Payvify-Signature\` HTTP header.

Follow the 6 operational steps below to implement zero-trust webhook verification in both Next.js (TypeScript/Node.js) and PHP (WooCommerce / Laravel), enforce timestamp replay windows, and test live retries from \`/dashboard\`.`,
    steps: [
      {
        step_number: 1,
        title: "Inspect Payvify's Exact Outbound HTTP Headers and JSON Envelope",
        body_markdown: `Every outbound Payvify webhook \`POST\` request carries an 8-second connection timeout (\`AbortSignal.timeout(8000)\`) and sets five deterministic HTTP headers:

\`\`\`http
POST /api/webhooks/payvify HTTP/1.1
Content-Type: application/json
User-Agent: Payvify-Webhook-Dispatcher/1.0
X-Payvify-Signature: 8c4f1e2a9b0d3c7e6f5a4b3c2d1e0f9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e
X-Payvify-Event: invoice.paid
X-Payvify-Delivery: whlog_019361a9c4b27d00912a
\`\`\`

And the raw UTF-8 JSON body follows this exact schema:

\`\`\`json
{
  "event": "invoice.paid",
  "invoice_id": "inv_019361a811f07b82a401",
  "order_id": "ord_2026_8841",
  "merchant_id": "merch_01935f9022a1",
  "status": "paid",
  "base_amount": 250,
  "pay_amount": "250",
  "merchant_amount": "248.75",
  "fee_amount": "1.25",
  "fee_percent": 0.5,
  "currency": "USDC",
  "network": "base",
  "settlement_mode": "router_split",
  "merchant_wallet": "0x71c7656ec7ab88b098defb751b7401b5f6d8976f",
  "payer_wallet": "0x3f5ce5fbfe3e9af3971dd833d26ba9b5c936f0be",
  "tx_hash": "0x94a8f1c02b7d4e6f8a9012b34c56d78e90f12a34b56c78d90e12f34a56b78c90",
  "confirmations": 2,
  "metadata": { "customer_id": "cus_402" },
  "paid_at": "2026-11-25T10:15:02.114Z",
  "timestamp": "2026-11-25T10:15:02.419Z"
}
\`\`\``,
        verification:
          "Confirm your reverse proxy, Cloudflare Worker, or framework middleware does not strip custom X-Payvify-* headers or mutate JSON whitespace before your route handler executes.",
      },
      {
        step_number: 2,
        title: "Read Raw Unparsed Request Bytes Before Any JSON Deserialization",
        body_markdown: `The #1 mistake developers make when implementing HMAC webhooks is calling \`const body = await request.json()\` and then computing \`hmac(JSON.stringify(body))\`. If an intermediary formatter alters floating-point formatting (e.g., \`250.0\` vs. \`250\`), Unicode escaping, or key order by even a single byte, the SHA-256 avalanche effect produces a completely different 64-character hex digest and breaks valid signatures.

Always read the **raw UTF-8 text buffer** first, verify the HMAC signature against that exact string, and call \`JSON.parse(rawBody)\` **only after** cryptographic verification succeeds:
- **Next.js App Router (Web Fetch API):** \`const rawBody = await request.text();\`
- **Express / Fastify:** Use \`express.raw({ type: "application/json" })\` on the webhook route before global \`express.json()\` middleware.
- **PHP (WooCommerce / Custom):** \`$rawBody = file_get_contents('php://input');\``,
        verification:
          "Log Buffer.byteLength(rawBody, 'utf8') in development to confirm you capture the exact raw string prior to JSON.parse.",
      },
      {
        step_number: 3,
        title: "Verify X-Payvify-Signature in Constant Time Using Node.js crypto.timingSafeEqual",
        body_markdown: `Never compare cryptographic signatures using \`===\`, \`==\`, or \`String.localeCompare\`. Standard string equality short-circuits on the first mismatched byte, leaking microsecond timing differences over thousands of requests. Implement a dedicated Next.js App Router webhook handler at \`app/api/webhooks/payvify/route.ts\` using \`crypto.timingSafeEqual\`:

\`\`\`ts
import crypto from "node:crypto";
import { NextResponse } from "next/server";

function verifyPayvifyHmac(rawBody: string, signatureHeader: string, secret: string): boolean {
  if (!signatureHeader || !/^[0-9a-f]{64}$/i.test(signatureHeader)) {
    return false;
  }
  const expectedHex = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");

  const sigBuf = Buffer.from(signatureHeader.toLowerCase(), "hex");
  const expBuf = Buffer.from(expectedHex.toLowerCase(), "hex");
  if (sigBuf.length !== expBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export async function POST(request: Request) {
  const sig = request.headers.get("x-payvify-signature")?.trim() || "";
  const deliveryId = request.headers.get("x-payvify-delivery")?.trim() || "";
  const secret = process.env.PAYVIFY_WEBHOOK_SECRET || "";

  const rawBody = await request.text();
  if (!secret || !verifyPayvifyHmac(rawBody, sig, secret)) {
    return NextResponse.json({ error: "Invalid HMAC signature" }, { status: 401 });
  }

  const payload = JSON.parse(rawBody);

  // Enforce 5-minute replay tolerance on dispatch timestamp
  const sentMs = Date.parse(payload.timestamp);
  if (!Number.isFinite(sentMs) || Math.abs(Date.now() - sentMs) > 300_000) {
    return NextResponse.json({ error: "Stale webhook timestamp" }, { status: 400 });
  }

  if (payload.event === "invoice.paid" && payload.status === "paid") {
    await fulfillOrderIdempotently({
      orderId: payload.order_id,
      invoiceId: payload.invoice_id,
      txHash: payload.tx_hash,
      payAmount: payload.pay_amount,
      currency: payload.currency,
      network: payload.network,
      amlFlagged: Boolean(payload.metadata?.aml_flagged),
      deliveryId,
    });
  }

  return NextResponse.json({ received: true }, { status: 200 });
}
\`\`\``,
        verification:
          "Send a cURL POST to /api/webhooks/payvify with a single altered character in X-Payvify-Signature (and with a 62-char truncated signature) and confirm both return HTTP 401 without throwing a Buffer length exception.",
      },
      {
        step_number: 4,
        title: "Reference Pattern: Constant-Time Verification in PHP (Laravel / Custom Stores)",
        body_markdown: `If your backend runs PHP (outside our pre-built [WooCommerce Gateway Plugin](/docs/woocommerce), which already implements this exact check), use \`hash_hmac\` paired with \`hash_equals\`:

\`\`\`php
<?php
declare(strict_types=1);

$rawBody = file_get_contents('php://input') ?: '';
$signature = strtolower(trim($_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ?? ''));
$secret = getenv('PAYVIFY_WEBHOOK_SECRET') ?: '';

if ($rawBody === '' || $secret === '' || !preg_match('/^[0-9a-f]{64}$/', $signature)) {
    http_response_code(401);
    exit(json_encode(['error' => 'Malformed or missing signature']));
}

$expected = hash_hmac('sha256', $rawBody, $secret);
if (!hash_equals($expected, $signature)) {
    http_response_code(401);
    exit(json_encode(['error' => 'Signature mismatch']));
}

$payload = json_decode($rawBody, true, 512, JSON_THROW_ON_ERROR);
$sentTs = strtotime((string)($payload['timestamp'] ?? ''));
if ($sentTs === false || abs(time() - $sentTs) > 300) {
    http_response_code(400);
    exit(json_encode(['error' => 'Webhook timestamp outside 5-minute window']));
}

// Execute idempotent SQL UPDATE ... WHERE order_id = ? AND status != 'paid'
http_response_code(200);
echo json_encode(['received' => true]);
\`\`\``,
        verification:
          "Confirm your PHP server exposes HTTP_X_PAYVIFY_SIGNATURE via $_SERVER (Apache/Nginx fastcgi pass custom headers automatically with HTTP_ prefix and underscores).",
      },
      {
        step_number: 5,
        title: "Guarantee At-Most-Once Fulfillment Across Manual & Automated Webhook Retries",
        body_markdown: `Distributed networks provide **at-least-once** delivery semantics: if your server returns HTTP \`200\` right as a TCP socket drops, Payvify records a timeout (\`http_status = 0\`), and the merchant (or automated retry job) may click **Resend Webhook** in \`/dashboard\`. Notice that clicking **Resend Webhook** generates a fresh \`timestamp\` and a fresh valid \`X-Payvify-Signature\` for the same \`invoice_id\`!

Therefore, timestamp checks alone do **not** stop duplicate fulfillment on legitimate retries. Guard fulfillment inside an atomic SQL conditional update plus a \`UNIQUE\` constraint on \`tx_hash\`:

\`\`\`sql
UPDATE checkout_orders
SET order_status = CASE WHEN :aml_flagged = 1 THEN 'compliance_hold' ELSE 'paid' END,
    tx_hash = :tx_hash,
    updated_at = CURRENT_TIMESTAMP
WHERE order_id = :order_id
  AND payvify_invoice_id = :invoice_id
  AND order_status = 'pending_payment';
\`\`\`

Inspect \`changes / rowCount\` returned by the \`UPDATE\`: if \`rowCount === 0\` because the order was already marked \`paid\`, skip sending duplicate confirmation emails or minting duplicate license keys and still return \`HTTP 200 {"received": true}\` so Payvify marks the retry green.`,
        verification:
          "Click 'Resend Webhook' three times in /dashboard -> Developer & Stores on a paid test invoice and confirm all three log HTTP 200 while your backend triggers downstream fulfillment exactly once.",
      },
      {
        step_number: 6,
        title: "Verify Amount, Currency, and AML Metadata Before Provisioning High-Value Entitlements",
        body_markdown: `As a final defense-in-depth invariant inside \`fulfillOrderIdempotently\`, cross-check the webhook payload against your stored order record:
1. Assert \`payload.invoice_id === order.payvify_invoice_id\`.
2. Assert \`Number(payload.base_amount) >= Number(order.subtotal_usd)\` and \`payload.currency === order.selected_currency\`.
3. Inspect \`payload.metadata?.aml_flagged\`: if \`true\`, route the order to your internal review queue rather than auto-delivering irreversible API credits.`,
        verification:
          "Inspect Webhook Logs inside /dashboard -> Developer & Stores to confirm 200 OK status, sub-500ms response latency, and clean audit trails.",
      },
    ],
    deep_dive_markdown: `## Webhook Threat Model & Cryptographic Defense Matrix

Every security check in Steps 2–6 neutralizes a specific real-world attack vector observed against Web3 e-commerce gateways.

| Attack Vector / Failure Mode | Naive Implementation Vulnerability | Payvify Defense-in-Depth Control |
| :--- | :--- | :--- |
| **Forged Unauthenticated POST** | Endpoint checks only \`payload.status === "paid"\`; attacker unlocks orders for \$0 | Rejects any request lacking a valid \`whsec_\` HMAC-SHA256 hex digest (\`HTTP 401\`) |
| **Timing Side-Channel Oracle** | \`expected === signature\` leaks byte-by-byte match duration | \`Buffer\` length pre-check + \`crypto.timingSafeEqual\` / \`hash_equals\` runs in constant time |
| **JSON Re-Serialization Drift** | \`JSON.stringify(req.body)\` alters key order/decimals, breaking valid callbacks | Signature computed strictly over raw UTF-8 request stream (\`req.text()\`) |
| **Captured Packet Replay** | Attacker replays a captured valid request hours later | \`Math.abs(Date.now() - Date.parse(payload.timestamp)) <= 300_000\` rejects stale packets |
| **Retry Double-Fulfillment** | Legitimate **Resend Webhook** mints a second gift card or SaaS credit pack | Conditional SQL \`WHERE order_status = 'pending_payment'\` + \`UNIQUE(tx_hash)\` |
| **Worker Timeout Cascade** | Synchronous PDF rendering + SMTP takes >8s; Payvify aborts & logs failure | Persist DB state in <30ms, return \`HTTP 200\`, enqueue heavy side effects asynchronously |

### Rotating Compromised \`whsec_\` Secrets Safely
If a developer accidentally commits a \`.env\` file or leaves your team, create a fresh Store profile inside \`/dashboard\` -> **Developer & Stores** (or rotate your store configuration) so future invoices bind to the new \`AES-256-GCM\` encrypted \`whsec_\` secret. During a zero-downtime rotation window, your \`verifyPayvifyHmac\` helper can accept \`[process.env.PAYVIFY_WEBHOOK_SECRET_CURRENT, process.env.PAYVIFY_WEBHOOK_SECRET_PREVIOUS]\` for {{invoice_expiry}} until all in-flight \`pending\` invoices complete or expire, then purge the retired secret.`,
    faqs: [
      {
        question: "Why does crypto.timingSafeEqual throw a RangeError if I do not check Buffer lengths first?",
        answer:
          "Node.js crypto.timingSafeEqual requires both input Buffers (or TypedArrays) to have the exact same byte length; otherwise it throws ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH. Always validate /^[0-9a-f]{64}$/i and verify sigBuf.length === expBuf.length (32 bytes) before calling timingSafeEqual.",
      },
      {
        question: "How long does Payvify wait for my webhook endpoint to respond before timing out?",
        answer:
          "Payvify's webhook dispatcher enforces a strict 8,000ms (8-second) timeout via AbortSignal.timeout(8000) and records the first 1,000 characters of your response body in webhook_logs for debugging. Commit your SQL state update immediately, return HTTP 200, and run slow emails or third-party CRM syncs asynchronously.",
      },
      {
        question: "How can I test Payvify webhooks locally on localhost before deploying to production?",
        answer:
          "When both Payvify and your test storefront run locally on your machine, you can pass an explicit http://localhost:4000/api/webhooks/payvify URL in callback_url! If testing against a remote staging app, use Cloudflare Tunnel (cloudflared) or ngrok with HTTPS and inspect every attempt live in /dashboard -> Webhook Logs.",
      },
      {
        question: "Does clicking 'Resend Webhook' in /dashboard reuse the old signature or sign a fresh timestamp?",
        answer:
          "Clicking Resend Webhook constructs a current payload snapshot with a fresh ISO-8601 timestamp, signs it freshly with your store's whsec_ secret, increments attempt_number in webhook_logs, and dispatches a new X-Payvify-Delivery ID—ensuring legitimate retries pass your 5-minute timestamp freshness check cleanly.",
      },
      {
        question: "Should I return HTTP 200 or HTTP 409 when my endpoint receives a duplicate retry for an already-paid order?",
        answer:
          "Always return HTTP 200 OK (for example, {\"received\": true, \"already_processed\": true}) when a cryptographically valid webhook arrives for an order you have already fulfilled. Returning 2xx confirms delivery succeeded so webhook monitoring dashboards show healthy green status instead of false error alerts.",
      },
    ],
    sources: [
      {
        label: "IETF RFC 2104 — HMAC: Keyed-Hashing for Message Authentication",
        url: "https://datatracker.ietf.org/doc/html/rfc2104",
      },
      {
        label: "NIST FIPS 198-1 — The Keyed-Hash Message Authentication Code (HMAC)",
        url: "https://csrc.nist.gov/pubs/fips/198-1/final",
      },
      {
        label: "Node.js v22 Crypto Documentation — crypto.timingSafeEqual(a, b)",
        url: "https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b",
      },
      {
        label: "OWASP Cheat Sheet Series — Webhook Security & Replay Prevention",
        url: "https://cheatsheetseries.owasp.org/",
      },
    ],
    related_links: [
      {
        label: "Guide #11: Idempotent REST API Checkout",
        href: "/guides/rest-api-invoice-lifecycle-idempotent-checkout",
      },
      {
        label: "WooCommerce Webhook Setup Guide",
        href: "/guides/woocommerce-non-custodial-crypto-checkout-setup",
      },
      { label: "Cryptographic Security Architecture", href: "/security" },
      { label: "REST API v1 Documentation", href: "/docs" },
    ],
    author_name: "Payvify Security Engineering",
    author_role: "Lead Cryptography & API Security Engineer",
    reviewer_name: "Payvify Protocol Engineering",
    reviewer_role: "Principal Distributed Systems Architect",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
  {
    id: "gde_t3_03_viem_custom_checkout",
    slug: "viem-wagmi-custom-web3-checkout-integration",
    title:
      "Custom Embedded EVM Checkout With Viem, ERC-20 Approvals, and PayvifyRouter Calls",
    subtitle:
      "Build a white-label embedded Web3 checkout UI using Viem: preserve strict client/server boundaries, eliminate floating-point precision drift with BigInt decimals, execute exact ERC-20 approvals + PayvifyRouter.processPayment, and verify receipts.",
    meta_title:
      "Custom Web3 Checkout With Viem, ERC-20 Approve & PayvifyRouter | Guide",
    meta_description:
      "Step-by-step developer guide to building an embedded EVM crypto checkout with Viem, 6 vs 18 decimal BigInt math, exact ERC-20 approvals, and PayvifyRouter.",
    difficulty_level: "advanced",
    learning_track: "developers",
    track_order: 3,
    estimated_minutes: 18,
    prerequisites: [
      "TypeScript + React 18/19 + Viem v2 installed in your frontend project",
      "An active Payvify invoice payload created server-side via POST /api/v1/invoices",
      "A browser EVM wallet (Rabby, MetaMask, or Coinbase Wallet) connected to Base Sepolia for testing",
    ],
    key_takeaways: [
      "Never use JavaScript Number multiplication (amount * 1e6) for token units—always use Viem's parseUnits(String(amount), decimals) or Payvify's precomputed pay_amount_units BigInt string to avoid IEEE-754 floating-point exploits.",
      "USDC, USDT (on Base/Polygon/Arbitrum), and EURC use 6 decimals, whereas BNB Smart Chain USDT, ETH, and BNB use 18 decimals—reading exact token_decimals from the invoice payload prevents 10^12x scaling bugs.",
      "When settling via PayvifyRouter.processPayment, check ERC-20 allowance(payer, routerAddress) first and request an exact-amount approve(routerAddress, totalUnits)—never request MaxUint256 infinite approvals.",
      "Keep browser-safe chain metadata and ABIs in a dedicated client module (never importing server SQLite/RPC modules into 'use client' components) and submit the resulting tx_hash to POST /api/verify-payment.",
    ],
    intro_markdown: `While Payvify's hosted \`/pay/[invoice_id]\` page gives you a turnkey checkout out of the box, enterprise marketplaces, Web3 games, and [headless SaaS platforms](/solutions/saas) often want a **100% white-label embedded checkout modal** rendered directly inside their own React application. Because Payvify invoices return every deterministic on-chain parameter—\`token_address\`, \`token_decimals\`, \`pay_amount_units\`, \`merchant_wallet\`, \`router_address\`, and \`invoice_bytes32\`—you can drive the entire wallet transaction flow directly with **Viem**.

Engineering a custom EVM checkout requires discipline around four subtle pitfalls: keeping Node-only server packages out of client webpack bundles, using arbitrary-precision \`bigint\` arithmetic across **6-decimal** vs. **18-decimal** tokens, switching chains cleanly via EIP-3326 / EIP-3085, and handling two-step ERC-20 \`approve\` + \`PayvifyRouter.processPayment\` calls without leaving infinite token allowances behind.

Follow the 6 engineering steps below to build a production-grade Viem checkout component compatible with [Base](/networks/base), [Polygon](/networks/polygon), [Arbitrum One](/networks/arbitrum), [BNB Smart Chain](/networks/bnb-chain), and Base Sepolia.`,
    steps: [
      {
        step_number: 1,
        title: "Isolate Browser-Safe Chain Constants and Minimal ABIs From Server Modules",
        body_markdown: `In Next.js App Router applications, importing a module that transitively imports \`better-sqlite3\`, \`node:fs\`, or decrypted server RPC secrets inside a \`"use client"\` component will crash client compilation (or leak server architecture). Mirror Payvify's own \`chain-constants.ts\` pattern by placing pure ABIs and EIP-3085 chain parameters in a standalone browser-safe module:

\`\`\`ts
// src/lib/web3-checkout-abi.ts (Browser-safe: zero server imports)
import { parseAbi } from "viem";

export const ERC20_CHECKOUT_ABI = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function approve(address spender, uint256 value) returns (bool)",
  "function transfer(address to, uint256 value) returns (bool)",
]);

export const PAYVIFY_ROUTER_ABI = parseAbi([
  "function processPayment(bytes32 invoiceId, address merchant, address token, uint256 totalAmount) external",
  "function quoteSplit(uint256 totalAmount) external view returns (uint256 merchantAmount, uint256 feeAmount)",
]);

export const CHAIN_HEX_BY_NETWORK: Record<string, \`0x\${string}\`> = {
  base: "0x2105",         // 8453
  polygon: "0x89",        // 137
  arbitrum: "0xa4b1",     // 42161
  bsc: "0x38",            // 56
  base_sepolia: "0x14a34" // 84532
};
\`\`\``,
        verification:
          "Run next build and confirm your 'use client' checkout bundle compiles cleanly with zero node:crypto or database import warnings.",
      },
      {
        step_number: 2,
        title: "Enforce Lossless BigInt Token Math Across 6-Decimal and 18-Decimal Assets",
        body_markdown: `In IEEE-754 double-precision floating point, \`19.99 * 1e6\` evaluates to \`19989999.999999996\`—off by 1 micro-unit, which causes Payvify's strict on-chain unit verifier to reject an underpaid Direct P2P transfer! Even worse, assuming every stablecoin uses 6 decimals fails catastrophically on **BNB Smart Chain**, where Binance-Pegged USDT (\`0x55d398326f99059fF775485246999027B3197955\`) uses **18 decimals** rather than 6.

Always consume \`invoice.pay_amount_units\` directly as a \`BigInt\` (or compute via Viem's string-based \`parseUnits\`):

\`\`\`ts
import { parseUnits, formatUnits } from "viem";

// Preferred: consume exact integer string precomputed by Payvify server
const exactUnits: bigint = BigInt(invoice.pay_amount_units);

// Equivalent deterministic Viem helper when formatting UI previews:
const verifiedUnits: bigint = parseUnits(invoice.pay_amount, invoice.token_decimals);
if (exactUnits !== verifiedUnits) {
  throw new Error("Invoice unit integrity mismatch");
}

const humanDisplay = formatUnits(exactUnits, invoice.token_decimals);
\`\`\``,
        verification:
          "Test parseUnits('19.99', 6) === 19990000n (Base USDC) and parseUnits('19.99', 18) === 19990000000000000000n (BSC USDT) with zero floating-point rounding.",
      },
      {
        step_number: 3,
        title: "Implement Deterministic Chain Switching (EIP-3326 + EIP-3085 Fallback)",
        body_markdown: `Before checking balances or broadcasting a transaction, verify the connected wallet's active \`eth_chainId\`. If the buyer's wallet is currently on Ethereum Mainnet (\`0x1\`) while your invoice targets Base (\`0x2105\`), sending an ERC-20 transaction without switching chains first risks burning \$5+ of L1 gas or failing outright.

Request \`wallet_switchEthereumChain\` first, and catch EIP-1193 error code \`4902\` (unrecognized chain) to automatically register the Layer-2 network via \`wallet_addEthereumChain\`:

\`\`\`ts
export async function ensureWalletOnInvoiceChain(
  ethereum: { request: (args: { method: string; params?: unknown[] }) => Promise<unknown> },
  networkKey: string,
  chainConfig: { chainName: string; rpcUrl: string; explorerUrl: string; nativeSymbol: string }
) {
  const targetHex = CHAIN_HEX_BY_NETWORK[networkKey];
  const currentHex = (await ethereum.request({ method: "eth_chainId" })) as string;
  if (currentHex.toLowerCase() === targetHex.toLowerCase()) return;

  try {
    await ethereum.request({
      method: "wallet_switchEthereumChain",
      params: [{ chainId: targetHex }],
    });
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 4902) {
      await ethereum.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: targetHex,
            chainName: chainConfig.chainName,
            nativeCurrency: {
              name: chainConfig.nativeSymbol,
              symbol: chainConfig.nativeSymbol,
              decimals: 18,
            },
            rpcUrls: [chainConfig.rpcUrl],
            blockExplorerUrls: [chainConfig.explorerUrl],
          },
        ],
      });
      return;
    }
    throw err;
  }
}
\`\`\``,
        verification:
          "Connect your wallet set to Polygon, initiate a Base Sepolia test checkout, and confirm the wallet prompts to switch networks before requesting any token signature.",
      },
      {
        step_number: 4,
        title: "Execute Bounded ERC-20 Allowance + Atomic PayvifyRouter.processPayment",
        body_markdown: `When \`invoice.settlement_mode === "router_split"\` and \`invoice.router_address\` is present, the \`PayvifyRouter\` contract pulls \`exactUnits\` from \`msg.sender\` and splits \`{{net_percent}}\` straight to \`merchant_wallet\` and \`{{fee_percent}}\` to \`treasury_wallet\` in one atomic call. Security-conscious users using Rabby Wallet or hardware signers rightly distrust \`MaxUint256\` infinite approvals—always approve **only** \`exactUnits\`:

\`\`\`ts
import { createPublicClient, createWalletClient, custom, http, type Address, type Hex } from "viem";
import { baseSepolia } from "viem/chains";
import { ERC20_CHECKOUT_ABI, PAYVIFY_ROUTER_ABI } from "./web3-checkout-abi";

export async function payInvoiceViaRouter(params: {
  ethereum: any;
  payer: Address;
  tokenAddress: Address;
  routerAddress: Address;
  merchantWallet: Address;
  invoiceBytes32: Hex;
  exactUnits: bigint;
}) {
  const publicClient = createPublicClient({ chain: baseSepolia, transport: http() });
  const walletClient = createWalletClient({ chain: baseSepolia, transport: custom(params.ethereum) });

  // 1. Pre-check token balance so the user gets a clear message instead of an opaque gas estimation error
  const balance = await publicClient.readContract({
    address: params.tokenAddress,
    abi: ERC20_CHECKOUT_ABI,
    functionName: "balanceOf",
    args: [params.payer],
  });
  if (balance < params.exactUnits) {
    throw new Error("Insufficient stablecoin balance on selected network.");
  }

  // 2. Check existing allowance; approve exact invoice amount only if needed
  const currentAllowance = await publicClient.readContract({
    address: params.tokenAddress,
    abi: ERC20_CHECKOUT_ABI,
    functionName: "allowance",
    args: [params.payer, params.routerAddress],
  });

  if (currentAllowance < params.exactUnits) {
    const approveHash = await walletClient.writeContract({
      account: params.payer,
      address: params.tokenAddress,
      abi: ERC20_CHECKOUT_ABI,
      functionName: "approve",
      args: [params.routerAddress, params.exactUnits],
    });
    await publicClient.waitForTransactionReceipt({ hash: approveHash, confirmations: 1 });
  }

  // 3. Execute atomic 99.5% / 0.5% split via PayvifyRouter
  const paymentHash = await walletClient.writeContract({
    account: params.payer,
    address: params.routerAddress,
    abi: PAYVIFY_ROUTER_ABI,
    functionName: "processPayment",
    args: [params.invoiceBytes32, params.merchantWallet, params.tokenAddress, params.exactUnits],
  });

  await publicClient.waitForTransactionReceipt({ hash: paymentHash, confirmations: 1 });
  return paymentHash;
}
\`\`\``,
        verification:
          "Inspect the post-payment ERC-20 allowance(payer, routerAddress) on BaseScan and confirm it drops back to 0 immediately after processPayment completes.",
      },
      {
        step_number: 5,
        title: "Handle User Rejection (Code 4001) Gracefully Without Corrupting Checkout State",
        body_markdown: `Buyers frequently click **Reject / Cancel** inside MetaMask or Rabby to double-check their ledger balance or adjust gas settings. EIP-1193 standardizes user rejection as error code \`4001\` (exposed in Viem as \`UserRejectedRequestError\`). Catch rejections cleanly, keep the invoice open in its \`pending\` state, and allow instant 1-click retry—especially if Step 1 (\`approve\`) already mined so the second click skips straight to \`processPayment\`!`,
        verification:
          "Approve the ERC-20 allowance, click Reject on the processPayment prompt, then click Pay again and confirm currentAllowance >= exactUnits skips the duplicate approve transaction.",
      },
      {
        step_number: 6,
        title: "Submit tx_hash to POST /api/verify-payment for Multi-RPC Confirmation & Webhook Dispatch",
        body_markdown: `Never trust a client-side \`waitForTransactionReceipt\` call by itself to unlock merchant orders. Once \`paymentHash\` is obtained, POST it to Payvify's \`/api/verify-payment\` endpoint so Payvify's server-side [Multi-RPC Failover Engine](/status) verifies the receipt, checks anti-replay locks, runs [AML payer screening](/no-kyc-compliance), marks the invoice \`paid\`, and dispatches your signed \`whsec_\` webhook:

\`\`\`ts
const verifyRes = await fetch("/api/verify-payment", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    invoice_id: invoice.id,
    tx_hash: paymentHash,
    network: invoice.network,
    payer_wallet: payerAddress,
  }),
});
\`\`\``,
        verification:
          "Confirm POST /api/verify-payment returns HTTP 200 with verified: true and status: 'paid', and transitions your embedded checkout UI to the receipt screen.",
      },
    ],
    deep_dive_markdown: `## Multi-Chain EVM Token Decimals & Chain ID Reference Table

Hardcoding \`6\` decimals across every EVM network is one of the most expensive bugs in Web3 payment engineering. Reference this verified Payvify chain matrix whenever building custom wallet integrations:

| Network Key | Chain ID (Dec / Hex) | Native Gas Asset | USDC Decimals | USDT Decimals | EURC / Native Notes |
| :--- | :--- | :--- | :---: | :---: | :--- |
| **\`base\`** ([Base Mainnet](/networks/base)) | \`8453\` / \`0x2105\` | ETH (\`18\`) | \`6\` | \`6\` | Native Circle USDC & [EURC](/accept/eurc) (\`6\`); ~\$0.004 gas |
| **\`polygon\`** ([Polygon PoS](/networks/polygon)) | \`137\` / \`0x89\` | POL (\`18\`) | \`6\` | \`6\` | Native Circle USDC (\`0x3c49...3359\`); ~\$0.008 gas |
| **\`arbitrum\`** ([Arbitrum One](/networks/arbitrum)) | \`42161\` / \`0xa4b1\` | ETH (\`18\`) | \`6\` | \`6\` | Native USDC + USDT0 (\`6\`); ~250ms soft finality |
| **\`bsc\`** ([BNB Smart Chain](/networks/bnb-chain)) | \`56\` / \`0x38\` | BNB (\`18\`) | \`18\` | \`18\` | **Critical:** BSC bridged USDC & USDT both use **18 decimals**! |
| **\`base_sepolia\`** (Testnet) | \`84532\` / \`0x14a34\` | Sepolia ETH (\`18\`) | \`6\` | \`6\` | Free sandbox testing for \`router_split\` & \`direct_p2p\` |

### Supporting Direct P2P Fallback Mode Alongside \`PayvifyRouter\`
If an invoice returns \`settlement_mode === "direct_p2p"\` (for example, on a chain where you configured direct peer-to-peer transfers), no \`approve\` step is required! Simply invoke \`ERC20_CHECKOUT_ABI\`'s \`transfer(invoice.merchant_wallet, BigInt(invoice.pay_amount_units))\` in a single signature and submit the resulting \`tx_hash\` to \`POST /api/verify-payment\`. Because \`invoice.pay_amount_units\` already encodes any 4-decimal micro-offset assigned by Payvify, your \`BigInt(invoice.pay_amount_units)\` call handles both modes seamlessly.`,
    faqs: [
      {
        question: "Why should my checkout approve only exactUnits instead of MaxUint256?",
        answer:
          "Approving exactUnits ensures that once PayvifyRouter.processPayment pulls the exact invoice total in the immediately following transaction, the remaining ERC-20 allowance drops back to zero. Modern security wallets like Rabby flag MaxUint256 approvals with yellow/red risk warnings that hurt checkout conversion, whereas exact-amount approvals pass wallet security simulations cleanly.",
      },
      {
        question: "How is invoice_bytes32 derived from a Payvify invoice_id like inv_019361a8?",
        answer:
          "Payvify deterministically computes invoice_bytes32 on the server via keccak256(toBytes(invoiceId)) and returns it directly in the invoice API response. Pass invoice.invoice_bytes32 straight into processPayment rather than inventing a custom hashing scheme so Payvify's on-chain PaymentRouted event verifier matches 100%.",
      },
      {
        question: "What happens if a buyer uses a Safe multisig or EIP-4337 smart account wallet?",
        answer:
          "Smart accounts supporting EIP-5792 (wallet_sendCalls) can batch approve and PayvifyRouter.processPayment into a single atomic user operation! Even with sequential calls, once the final transaction containing the PaymentRouted log mines on-chain, POST /api/verify-payment inspects the transaction receipt logs rather than assuming EOA-only signatures, so Safe multisig payments verify seamlessly.",
      },
      {
        question: "Why did USDT on BNB Smart Chain fail when I hardcoded 6 decimals?",
        answer:
          "Unlike Ethereum, Base, Polygon, and Arbitrum where USDT and USDC use 6 decimals, BEP-20 Binance-Pegged USDC and USDT on BNB Smart Chain use 18 decimals. Passing parseUnits('100', 6) on BSC transfers 0.0000000001 USDT instead of $100! Always pass invoice.token_decimals or BigInt(invoice.pay_amount_units).",
      },
      {
        question: "What if the user closes the browser right after signing processPayment but before /api/verify-payment runs?",
        answer:
          "Because PayvifyRouter is non-custodial, your {{net_percent}} net USDC payout is already safely inside your 0x merchant wallet the instant the block confirms! If the browser tab closed before calling /api/verify-payment, either the buyer or your support team can paste the public tx_hash onto /pay/[invoice_id] (or POST /api/verify-payment) at any time to bind the receipt and trigger order fulfillment.",
      },
    ],
    sources: [
      {
        label: "Ethereum EIP-20 — Token Standard (transfer, approve, allowance, transferFrom)",
        url: "https://eips.ethereum.org/EIPS/eip-20",
      },
      {
        label: "Ethereum EIP-1193 — Ethereum Provider JavaScript API & Error Codes",
        url: "https://eips.ethereum.org/EIPS/eip-1193",
      },
      {
        label: "Ethereum EIP-3326 — wallet_switchEthereumChain RPC Specification",
        url: "https://eips.ethereum.org/EIPS/eip-3326",
      },
      {
        label: "Viem v2 Official TypeScript Documentation — Contract Interactions & parseUnits",
        url: "https://viem.sh/docs/contract/writeContract",
      },
    ],
    related_links: [
      {
        label: "Guide #16: Inside PayvifyRouter Smart Contract",
        href: "/guides/payvify-router-atomic-split-smart-contract-architecture",
      },
      { label: "Base Layer-2 Settlement Hub", href: "/networks/base" },
      { label: "Crypto Payments Glossary", href: "/glossary" },
      { label: "REST API & Checkout Docs", href: "/docs" },
    ],
    author_name: "Payvify Protocol Engineering",
    author_role: "Staff Web3 & EVM Integration Engineer",
    reviewer_name: "Payvify Security Engineering",
    reviewer_role: "Principal Smart Contract Auditor",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
  {
    id: "gde_t3_04_saas_subscriptions",
    slug: "saas-recurring-crypto-billing-renewal-invoices",
    title:
      "Architecting SaaS Subscriptions and Automated Renewal Invoicing With Non-Custodial Crypto",
    subtitle:
      "Replace dangerous unlimited ERC-20 pull allowances with an enterprise push-based SaaS billing engine: scheduled renewal invoices, pre-expiry notifications, 72-hour grace periods, annual prepaid discounts, and webhook entitlement state machines.",
    meta_title:
      "SaaS Recurring Crypto Billing & Subscription Architecture Guide | Payvify",
    meta_description:
      "How to build non-custodial SaaS crypto subscriptions without risky infinite ERC-20 pull allowances using automated renewal invoices, webhooks, and dunning.",
    difficulty_level: "advanced",
    learning_track: "developers",
    track_order: 4,
    estimated_minutes: 15,
    prerequisites: [
      "Working REST API v1 invoice creation (Guide #11) and verified HMAC-SHA256 webhooks (Guide #12)",
      "A scheduled cron runner (system cron, GitHub Actions, or Next.js cron endpoint) executing hourly or daily",
      "A relational subscriptions table tracking user plan tiers and period timestamps",
    ],
    key_takeaways: [
      "Pull-based crypto subscriptions that demand unlimited ERC-20 approve(spender, MaxUint256) create severe smart-contract honeypot risk and cause up to 65% wallet-warning abandonment among security-aware B2B buyers.",
      "Push-based automated renewal invoicing—paired with 1-click L2 settlement (<$0.01 gas) and annual prepaid plans—achieves institutional SaaS retention with zero allowance exposure and zero involuntary card-decline churn.",
      "Model every subscription as a 5-state deterministic machine (trialing, active, renewal_pending, past_due, paused) driven exclusively by UTC period timestamps and verified invoice.paid webhooks.",
      "Offering a 15%–20% discount on annual USDC plans converts monthly micro-renewals into 12-month upfront cash flow settled at a single {{fee_percent}} non-custodial fee with zero chargeback risk.",
    ],
    intro_markdown: `Software founders adding [crypto billing for SaaS](/solutions/saas) often ask: *"Can we automatically pull \$49 USDC from a customer's wallet every 30 days like a credit card token?"* Technically, ERC-20 \`transferFrom\` allows a contract to pull tokens if the user signs a massive upfront \`approve\` allowance—yet in production Web3 commerce, **pull-allowance subscriptions are an architectural anti-pattern**. Corporate treasuries using Safe multisigs, hardware wallets, or Rabby Wallet refuse to grant third-party billing contracts standing permission to drain their USDC balances, and any bug in a pull-billing executor exposes every subscriber's wallet simultaneously.

High-performing Web3 SaaS, AI API, and developer-tool companies solve recurring revenue cleanly using **Push-Based Automated Renewal Invoicing** combined with **Prepaid Credit / Annual Vaults**. Because [Base](/networks/base) and [Arbitrum](/networks/arbitrum) settle [USDC](/accept/usdc) in 2 seconds for under \$0.01 in gas—and never suffer from the 6%–9% involuntary "expired/false-fraud card decline" churn endemic to traditional card rails—automated renewal links plus 72-hour grace windows deliver frictionless B2B retention.

Follow the 5 engineering steps below to implement a complete non-custodial SaaS subscription state machine, renewal cron scheduler, and webhook entitlement updater.`,
    steps: [
      {
        step_number: 1,
        title: "Design the Deterministic SaaS Subscription & Billing Cycle SQL Schema",
        body_markdown: `Separate **plan entitlement state** (\`saas_subscriptions\`) from **individual billing cycle invoices** (\`subscription_cycles\`). Storing \`cycle_number\` inside a \`UNIQUE(subscription_id, cycle_number)\` constraint guarantees your cron job can run multiple times per hour without ever issuing duplicate renewal emails or double invoices for the same month:

\`\`\`sql
CREATE TABLE IF NOT EXISTS saas_subscriptions (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL UNIQUE,
  plan_code TEXT NOT NULL,                 -- 'pro_monthly' | 'pro_annual'
  price_usd NUMERIC(10, 2) NOT NULL,
  preferred_currency TEXT NOT NULL DEFAULT 'USDC',
  preferred_network TEXT NOT NULL DEFAULT 'base',
  status TEXT NOT NULL DEFAULT 'active',   -- 'trialing'|'active'|'renewal_pending'|'past_due'|'paused'
  current_period_start TEXT NOT NULL,
  current_period_end TEXT NOT NULL,
  grace_until TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_cycles (
  id TEXT PRIMARY KEY,
  subscription_id TEXT NOT NULL REFERENCES saas_subscriptions(id),
  cycle_number INTEGER NOT NULL,
  payvify_invoice_id TEXT UNIQUE,
  checkout_url TEXT,
  reminder_stage INTEGER NOT NULL DEFAULT 0, -- 0=none, 1=T-7d, 2=T-3d, 3=T-24h, 4=grace
  cycle_status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'paid' | 'void'
  paid_tx_hash TEXT UNIQUE,
  created_at TEXT NOT NULL,
  UNIQUE(subscription_id, cycle_number)
);
\`\`\``,
        verification:
          "Insert a test subscription row and attempt to insert two subscription_cycles rows with cycle_number = 2 to verify the database UNIQUE constraint rejects duplicates.",
      },
      {
        step_number: 2,
        title: "Build the Idempotent Renewal Cron Job (T-7d, T-3d, and T-24h Windows)",
        body_markdown: `Run an hourly server cron job that queries active subscriptions whose \`current_period_end\` is within 7 days. Notice a critical timing detail: Payvify checkout invoices lock {{invoice_expiry,adj,a}} on-chain payment window once minted, whereas a renewal email sent at \`T-7 days\` might be clicked 2 days later!

Solve this cleanly with a **Just-in-Time Renewal Portal URL** (\`https://app.example.com/billing/renew/[cycle_id]\`):
1. At \`T-7 days\`, your cron inserts \`subscription_cycles\` (\`cycle_status = 'open'\`), transitions the subscription to \`renewal_pending\` (keeping all Pro features 100% active!), and emails/dispatches the \`/billing/renew/[cycle_id]\` link (via Resend or in-app banner).
2. Only when the customer clicks \`/billing/renew/[cycle_id]\` does your server mint (or reuse an unexpired <28m) Payvify invoice via \`POST /api/v1/invoices\` with \`order_id: cycle.id\` and \`metadata: { subscription_id, cycle_number }\`, redirecting straight to \`/pay/inv_...\`!`,
        verification:
          "Open /billing/renew/[cycle_id] 48 hours after the T-7d email is generated and confirm it dynamically mints a fresh {{invoice_expiry,adj}} Payvify invoice with zero 'Invoice Expired' friction.",
      },
      {
        step_number: 3,
        title: "Extend current_period_end Atomically on Verified invoice.paid Webhooks",
        body_markdown: `When your verified HMAC-SHA256 webhook handler (from [Guide #12](/guides/hmac-sha256-webhook-verification-security-guide)) receives \`event === "invoice.paid"\` containing \`metadata.subscription_id\`, extend the entitlement window from \`MAX(current_period_end, now)\` rather than \`now\` alone:
- **Early Renewal (\`now < current_period_end\`):** Adding 30 days (or 365 days for annual) to \`current_period_end\` preserves every remaining paid day—rewarding proactive customers who pay at \`T-7d\` instead of penalizing them!
- **Late Recovery During Grace/Paused (\`now > current_period_end\`):** Adding 30 days to \`now\` starts the fresh paid period from the actual settlement moment without gifting unpaid gap weeks.

\`\`\`ts
const anchorMs = Math.max(Date.parse(sub.current_period_end), Date.now());
const durationDays = sub.plan_code.endsWith("_annual") ? 365 : 30;
const nextPeriodEndIso = new Date(anchorMs + durationDays * 86_400_000).toISOString();
\`\`\``,
        verification:
          "Simulate an early renewal payment 5 days before current_period_end and verify the updated current_period_end equals 35 days from today rather than 30.",
      },
      {
        step_number: 4,
        title: "Configure a 72-Hour B2B Grace Window (past_due) Before Feature Downgrade",
        body_markdown: `International founders and agency finance leads frequently batch treasury payouts twice a week or travel across time zones without their hardware wallet. Cutting off production API keys at the exact second \`current_period_end\` elapses creates unnecessary support tickets.

Configure your dunning state transitions gracefully:
1. When \`now > current_period_end\` and \`cycle_status !== 'paid'\`, set \`status = 'past_due'\` and \`grace_until = current_period_end + 72 hours\`. Display a persistent amber banner inside your SaaS dashboard with a **1-Click Renew With USDC** button while keeping production workloads running.
2. Only if \`now > grace_until\` without payment, transition \`status = 'paused'\` (preserving customer data read-only while gating paid API/compute quotas) until the renewal link is settled.`,
        verification:
          "Advance a test subscription's current_period_end to 2 hours in the past, run the dunning cron, and confirm status becomes 'past_due' with active API access preserved.",
      },
      {
        step_number: 5,
        title: "Add Prepaid Usage Top-Ups & Annual Plans to Maximize LTV and Minimize Fees",
        body_markdown: `Pair monthly push renewals with two high-conversion SaaS monetization options:
- **Annual Upfront USDC Plan (15%–20% Discount):** Converts 12 separate monthly reminders into a single annual settlement—saving the buyer ~2 months of cost while giving your SaaS 12 months of instant non-custodial cash flow at Payvify's flat \`{{fee_percent}}\` fee (paying {{fee_of:480}} total on a \$480 annual seat vs. \$17.50+ on international corporate cards).
- **Open-Amount Compute Credit Vault (\`allow_open_amount: true\`):** For AI, RPC, or usage-metered SaaS products, let workspaces pre-fund \$50 to \$10,000 in account credits anytime and deduct metered usage internally.`,
        verification:
          "Verify both pro_monthly (+30d) and pro_annual (+365d) webhooks update saas_subscriptions and generate downloadable paid receipts with explorer tx_hash links.",
      },
    ],
    deep_dive_markdown: `## Architecture Comparison: Crypto SaaS Recurring Billing Models

Choosing the right billing architecture directly impacts enterprise security posture, checkout conversion, and engineering maintenance cost.

| Architecture Pattern | Wallet Security Posture | Buyer UX & Conversion | Chargeback / Drain Risk | Best Fit SaaS Segment |
| :--- | :--- | :--- | :--- | :--- |
| **Unlimited ERC-20 Pull Allowance** | Poor — standing \`MaxUint256\` drain vector | Low — wallet red security alerts scare B2B buyers | High smart-contract risk if billing key leaks | Rarely recommended for B2B |
| **Push Renewal + JIT Portal (Recommended)** | Optimal — zero standing token allowance | High — 1-click L2 checkout (<\$0.01 gas, 2s) | **0% chargebacks**; zero contract custody | Monthly B2B SaaS (\$29–\$999/mo) |
| **Annual Prepaid USDC / EURC Plan** | Optimal — single atomic transaction/year | Highest LTV; matches corporate procurement | **0% chargebacks**; {{net_percent}} instant net cash | Pro & Enterprise seats (\$300–\$25k/yr) |
| **Prepaid Metered Credit Balance** | Optimal — user tops up via \`allow_open_amount\` | Zero monthly friction; optional low-balance alert | **0% chargebacks**; zero bad-debt exposure | AI tokens, API calls, cloud compute |

### Why Crypto SaaS Eliminates "Involuntary Churn"
On legacy card processors, roughly **30% to 40% of total SaaS churn is involuntary**: expired plastic cards, reissued travel cards, overzealous cross-border bank fraud blocks on developer tools, and insufficient card currency limits. With non-custodial [USDC](/accept/usdc) or [EURC](/accept/eurc) push renewals, a developer in Lagos, Sao Paulo, Berlin, or Tokyo never gets blocked by a domestic issuing bank—and once settled on-chain, you retain **{{net_percent}}** with zero \$15 dispute fees.`,
    faqs: [
      {
        question: "Why shouldn't I mint the Payvify renewal invoice 7 days early inside my email cron?",
        answer:
          "Payvify invoices intentionally enforce a clean {{invoice_expiry,adj}} expiration window (expires_at) for cart inventory hygiene and Direct P2P micro-offset recycling. Sending a Just-in-Time /billing/renew/[cycle_id] link in your T-7d email ensures that whether the customer clicks the email 5 minutes or 5 days later, your backend mints a fresh {{invoice_expiry,adj}} Payvify invoice on click with zero expired-link friction.",
      },
      {
        question: "Can a SaaS customer switch from Polygon USDT to Base USDC on their next renewal cycle?",
        answer:
          "Yes! Because each billing cycle generates an independent non-custodial invoice when the user opens your renewal portal, the subscriber can freely pick Base, Arbitrum, Polygon, or BNB Smart Chain and switch between USDC and USDT on any month without breaking their subscription history.",
      },
      {
        question: "How do we handle mid-cycle SaaS plan upgrades (proration) with non-custodial crypto?",
        answer:
          "Compute the unused pro-rata USD credit remaining in the current billing period—(days_remaining / total_days) * current_plan_price—subtract that credit from the new tier's price on your server, and create a one-time Payvify upgrade invoice for the exact net difference. Upon invoice.paid webhook verification, upgrade plan_code immediately.",
      },
      {
        question: "What if a customer accidentally pays a renewal twice from two browser tabs?",
        answer:
          "First, your JIT renewal endpoint reuses the same active payvify_invoice_id for cycle_id, and PayvifyRouter.sol rejects duplicate settlement of the same invoiceId on-chain via processedInvoices[invoiceId] revert! Even if two separate cycles were paid, extending from MAX(current_period_end, now) cleanly credits an extra 30 days to the customer's subscription rather than losing their payment.",
      },
    ],
    sources: [
      {
        label: "SWC-114 / ERC-20 Allowance Security Advisory — Risks of Unlimited Token Approvals",
        url: "https://eips.ethereum.org/EIPS/eip-20#approve",
      },
      {
        label: "Ethereum EIP-5792 — Wallet Call API for Batched Approve + Execute Flows",
        url: "https://eips.ethereum.org/EIPS/eip-5792",
      },
      {
        label: "OWASP Automated Threat Handbook — Idempotent State Machines in Financial Workflows",
        url: "https://owasp.org/www-project-automated-threats-to-web-applications/",
      },
    ],
    related_links: [
      { label: "Crypto Billing for SaaS Platforms", href: "/solutions/saas" },
      {
        label: "Guide #11: REST API Invoice Lifecycle",
        href: "/guides/rest-api-invoice-lifecycle-idempotent-checkout",
      },
      {
        label: "Guide #12: HMAC-SHA256 Webhook Security",
        href: "/guides/hmac-sha256-webhook-verification-security-guide",
      },
      {
        label: "Compare Crypto vs. Cards & Wires",
        href: "/compare/crypto-vs-cards-and-wires",
      },
    ],
    author_name: "Payvify Protocol Engineering",
    author_role: "Principal SaaS & Billing Systems Architect",
    reviewer_name: "Payvify Security Engineering",
    reviewer_role: "Lead API & Smart Contract Reviewer",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
  {
    id: "gde_t3_05_headless_ecommerce",
    slug: "headless-ecommerce-custom-cart-crypto-checkout",
    title:
      "Integrating Non-Custodial Crypto Payments Into Headless Storefronts and Custom Carts",
    subtitle:
      "Connect Medusa, Saleor, Shopify Headless, or custom carts to Payvify: enforce server-side price locking, align {{invoice_expiry,adj}} inventory holds, reconcile external_order_id metadata, and gate digital license delivery on verified finality.",
    meta_title:
      "Headless E-Commerce & Custom Cart Crypto Checkout Guide | Payvify",
    meta_description:
      "Complete architectural guide to integrating non-custodial USDC/USDT checkout into headless storefronts: price locking, inventory holds, and license fulfillment.",
    difficulty_level: "advanced",
    learning_track: "developers",
    track_order: 5,
    estimated_minutes: 16,
    prerequisites: [
      "A headless storefront or custom shopping cart backend (Next.js, Node.js, Go, or Python)",
      "Payvify Store API Key (pvf_live_...) and Webhook Secret (whsec_...) configured in server secrets",
      "Familiarity with Guide #10 (Refund SOPs) and Guide #12 (HMAC-SHA256 Webhooks)",
    ],
    key_takeaways: [
      "Recompute SKU prices, tax, shipping, and promo discounts strictly inside your backend cart service and seal a SHA-256 cart_hash inside Payvify's invoice metadata so cart tampering after invoice creation is detected instantly.",
      "Align your soft inventory reservation TTL (e.g., {{invoice_expiry:+2}}) slightly beyond Payvify's {{invoice_expiry,adj}} invoice expiration window to eliminate overselling on limited-stock drops without stranding abandoned stock.",
      "Gate irreversible digital product fulfillment (software license keys, game items, signed S3/R2 download URLs) strictly on verified invoice.paid webhooks matching external_order_id, base_amount, and clean AML status.",
      "Establish deterministic SOPs for the two real-world edge cases in Direct P2P transfers: late payment after the {{invoice_expiry,adj}} hold window and manual buyer rounding.",
    ],
    intro_markdown: `Headless commerce architectures—whether built on Medusa, Saleor, Payload CMS, custom Go/Rust microservices, or bespoke Next.js storefronts—decouple the presentation layer from cart pricing, inventory management, and fulfillment pipelines. Integrating [non-custodial crypto payments](/compare/non-custodial-vs-custodial) into a headless storefront unlocks global buyers across 190+ countries with **zero 3.9% cross-border card fees** and **zero friendly-fraud chargebacks** on [digital products](/solutions/digital-products), software licenses, and luxury physical goods.

Unlike monolithic plugins where cart state is locked automatically during checkout, a headless cart integration must explicitly coordinate **four distributed invariants**: freezing cart line items via a cryptographic \`cart_hash\`, synchronizing soft inventory reservation timers with Payvify's {{invoice_expiry,adj}} invoice window, passing structured \`external_order_id\` metadata, and gating digital or warehouse fulfillment strictly on verified on-chain settlement.

Follow the 6 sequential steps below to wire a bulletproof headless e-commerce checkout from cart freeze to fulfillment and edge-case recovery.`,
    steps: [
      {
        step_number: 1,
        title: "Freeze Cart Line Items Server-Side and Compute a Deterministic cart_hash",
        body_markdown: `Never accept \`totalAmount\` from a client GraphQL mutation or REST payload. In a headless storefront, a shopper can keep Tab A open on Payvify checkout while mutating quantities or removing items in Tab B! Prevent split-brain cart mutations by transitioning the cart state to \`checkout_locked\` on your backend and computing a canonical SHA-256 \`cart_hash\` over sorted SKU IDs, quantities, and net total cents:

\`\`\`ts
import crypto from "node:crypto";

export function computeCanonicalCartHash(cart: {
  id: string;
  currencyIso: "USD";
  totalCents: number;
  items: Array<{ sku: string; qty: number; unitPriceCents: number }>;
}): string {
  const normalizedItems = [...cart.items]
    .sort((a, b) => a.sku.localeCompare(b.sku))
    .map((i) => \`\${i.sku}:\${i.qty}@\${i.unitPriceCents}\`)
    .join("|");

  return crypto
    .createHash("sha256")
    .update(\`\${cart.id}|\${cart.currencyIso}|\${cart.totalCents}|\${normalizedItems}\`)
    .digest("hex");
}
\`\`\`

If the buyer edits their cart in Tab B before paying, invalidate the old cart lock and require a fresh checkout click so the paid amount always matches the exact SKU manifest.`,
        verification:
          "Add an item in a second browser tab after generating a checkout quote and verify your cart hash check blocks fulfilling the mutated SKU list against the old lower-priced invoice.",
      },
      {
        step_number: 2,
        title: "Synchronize Soft Inventory Reservation Holds With Payvify's {{invoice_expiry,adj,title}} Window",
        body_markdown: `For limited-edition hardware drops, event tickets, or serialized license pools, decrement \`available_stock\` into a temporary \`reserved_stock\` hold at the exact moment \`POST /api/v1/invoices\` succeeds:
- **Payvify Invoice TTL:** \`{{invoice_expiry}}\` (\`{{invoice_expiry,sec}} seconds\`).
- **Recommended Inventory Hold TTL:** \`{{invoice_expiry:+2}}\` (\`{{invoice_expiry:+2,sec}} seconds\`).

Adding a **120-second grace buffer** beyond \`expires_at\` guarantees that if a buyer signs their [Polygon](/networks/polygon) or [BNB Smart Chain](/networks/bnb-chain) transaction at minute \`{{invoice_expiry:-1,num}}:50\`, block confirmation and webhook delivery complete cleanly before your background reaper releases \`reserved_stock\` back to the public pool.`,
        verification:
          "Verify your inventory cleanup cron only releases unpaid holds where hold_expires_at < NOW() ({{invoice_expiry:+2,num}}m), never racing an invoice at minute {{invoice_expiry:-1,num}}.",
      },
      {
        step_number: 3,
        title: "Pass external_order_id and Structured Fulfillment Metadata on Invoice Creation",
        body_markdown: `Populate \`order_id\` with your headless platform's immutable external order identifier (e.g., \`medusa_ord_01J9X...\`) and embed \`cart_hash\`, \`fulfillment_type\` (\`"digital_instant" | "physical_warehouse"\`), and \`customer_locale\` inside \`metadata\`:

\`\`\`bash
curl -X POST "http://localhost:3000/api/v1/invoices" \\
  -H "Content-Type: application/json" \\
  -H "X-Payvify-Key: pvf_live_your_store_api_key" \\
  -d '{
    "amount": 149.00,
    "currency": "USDC",
    "network": "arbitrum",
    "order_id": "ord_headless_90412",
    "description": "Studio Synth Pro v4 Perpetual License",
    "callback_url": "https://api.store.example.com/webhooks/payvify",
    "success_url": "https://store.example.com/checkout/complete?order=ord_headless_90412",
    "settlement_mode": "auto",
    "metadata": {
      "external_order_id": "ord_headless_90412",
      "cart_hash": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
      "fulfillment_type": "digital_instant"
    }
  }'
\`\`\`

Payvify echoes the entire \`metadata\` object verbatim inside signed \`invoice.paid\` webhooks and CSV accounting exports.`,
        verification:
          "Inspect GET /api/v1/invoices/[invoice_id] and confirm order_id, cart_hash, and fulfillment_type round-trip intact.",
      },
      {
        step_number: 4,
        title: "Gate Digital License & Signed Download Provisioning on On-Chain Finality",
        body_markdown: `Digital goods—Steam/game keys, VST audio plugins, software activation tokens, e-books, and SaaS seats—are prime targets for stolen credit cards on legacy gateways. With Payvify, once your HMAC-verified webhook confirms:
1. \`payload.event === "invoice.paid"\` and \`payload.status === "paid"\`
2. \`payload.metadata.cart_hash === order.locked_cart_hash\`
3. \`Number(payload.base_amount) === Number(order.total_usd)\`
4. \`!payload.metadata?.aml_flagged\`

Your fulfillment service can **immediately** allocate a license key from your pool and generate a short-lived signed download URL (e.g., 15-minute Cloudflare R2 / AWS S3 presigned URL tied to the customer's authenticated session) with **0.00% chargeback reversal risk**.`,
        verification:
          "Complete a Base Sepolia test purchase for a digital SKU and confirm license allocation occurs exclusively inside the verified webhook/sync transaction, never on unverified success_url page loads.",
      },
      {
        step_number: 5,
        title: "Handle Late or Out-of-Window Direct P2P Payments With Deterministic SOPs",
        body_markdown: `Notice an important distinction between Payvify's two settlement modes:
- **\`router_split\` (\`PayvifyRouter\`):** Smart contract calls are bound to \`invoiceBytes32\` via your checkout UI; if an invoice is already \`expired\` on Payvify, the UI blocks transaction submission before the buyer spends gas.
- **\`direct_p2p\` (Manual QR / Exchange Withdrawal):** A shopper who initiates a slow centralized exchange withdrawal at minute \`25\` might have their withdrawal broadcast on-chain at minute \`38\`, after \`expires_at\` has passed and your 32-minute inventory hold released!

Build a clean \`late_payment_review\` state for expired invoices: if support or reconciliation detects a late Direct P2P receipt in your \`0x\` wallet, check current live stock—if \`available_stock > 0\`, fulfill the order manually; if sold out, issue an instant on-chain USDC refund or store credit voucher following [Guide #10's Refund Policy SOP](/guides/chargeback-free-digital-goods-refund-policy).`,
        verification:
          "Document your store's {{invoice_expiry,adj}} checkout timer clearly beneath the QR code ('Send from a self-custody wallet within {{invoice_expiry,num}}:00; avoid slow CEX withdrawal queues on time-limited drops').",
      },
      {
        step_number: 6,
        title: "Reconcile Daily Ledger Totals Against ERP / Warehouse Shipments",
        body_markdown: `Export your Payvify accounting CSV (from \`/dashboard\` -> **Net Income & Accounting Ledger**) or sync \`invoice_id\`, \`pay_amount\`, \`fee_amount\` (\`{{fee_percent}}\`), \`merchant_amount\` (\`{{net_percent}}\`), \`network\`, and \`tx_hash\` straight into NetSuite, Xero, or your warehouse WMS so finance teams match every shipped parcel and digital license to an immutable block explorer receipt.`,
        verification:
          "Cross-check 3 test headless orders against your /dashboard CSV export to confirm 1:1 matching across order_id, gross USD, {{fee_percent}} fee, {{net_percent}} net wallet receipt, and tx_hash.",
      },
    ],
    deep_dive_markdown: `## Headless Cart Edge-Case & Reconciliation Matrix

Production e-commerce engineering comes down to handling non-happy-path buyer behaviors predictably without manual database surgery.

| Buyer Scenario | Settlement Mode | On-Chain Reality | Automated Headless Storefront Response |
| :--- | :--- | :--- | :--- |
| **Exact Payment Within {{invoice_expiry,num}}m** | \`router_split\` or \`direct_p2p\` | {{net_percent}} in merchant \`0x\` wallet | Webhook marks \`paid\`, commits reserved stock, delivers license/WMS ticket |
| **Cart Edited in Tab B Pre-Payment** | Either | No payment sent yet | Invalidate stale \`payvify_invoice_id\`; mint new invoice with updated \`cart_hash\` |
| **Abandoned Checkout (>{{invoice_expiry:+2,num}}m)** | Either | \$0 sent; zero gas spent | Invoice transitions to \`expired\`; cron releases \`reserved_stock\` cleanly |
| **Slow CEX Withdrawal Arrives at Min {{invoice_expiry:+12,num}}** | \`direct_p2p\` | Funds arrived in merchant \`0x\` wallet | Flag order \`late_settlement\`; auto-fulfill if stock remains or trigger [Guide #10](/guides/chargeback-free-digital-goods-refund-policy) refund |
| **Manual Buyer Underpayment (CEX Fee Deducted)** | \`direct_p2p\` | Partial USDC arrived in \`0x\` wallet | Hold fulfillment; notify buyer to send exact shortfall or refund net received minus \$0.01 L2 gas |

### Multi-Currency Display With Deterministic Stablecoin Settlement
If your global headless storefront displays localized catalog prices in **EUR**, **GBP**, or **JPY**, convert the cart subtotal on your backend using your canonical FX rate feed **once** at checkout lock time (or settle directly in Euro-pegged [EURC](/accept/eurc) for European carts!), persist both \`display_currency_total\` and \`locked_usdc_total\` on the order record, and pass \`locked_usdc_total\` to \`POST /api/v1/invoices\`. That way, both the customer's invoice PDF and your accounting ledger agree to the cent with zero post-purchase FX drift.

Completing Guides #11 through #15 equips your engineering team to ship any REST, webhook, Viem, SaaS subscription, or headless commerce integration. Next, continue into **Track 4: Enterprise Security, Multi-RPC & Protocol Architecture** to audit the smart contract, RPC circuit breaker, anti-replay, AML, and cloud hardening layers underneath Payvify.`,
    faqs: [
      {
        question: "Why do centralized exchange withdrawals sometimes cause Direct P2P underpayments?",
        answer:
          "When a buyer withdraws USDC from a centralized exchange directly to a merchant address instead of paying from their own Rabby/MetaMask wallet, the exchange sometimes deducts a $1 withdrawal fee from the principal (sending 148.00 USDC instead of 149.00 USDC). Using PayvifyRouter (1-Click Web3 Wallet) eliminates this completely because the smart contract enforces exact totalAmount on-chain.",
      },
      {
        question: "Can I use Payvify alongside Stripe or PayPal on the same headless checkout page?",
        answer:
          "Yes—running Payvify as a parallel payment option ('Pay with USDC / USDT — Instant, No Card Limits') alongside legacy rails is our most popular headless setup. Many merchants pass 1%–2% of their 3.5% card fee savings back to buyers as an automatic '2% Instant Crypto Discount', boosting checkout margin while eliminating chargebacks.",
      },
      {
        question: "How many block confirmations should we wait before releasing $5,000+ physical electronics shipments?",
        answer:
          "Payvify verifies receipt inclusion and status === 'success' across its Multi-RPC pool immediately for instant digital UX. For high-ticket physical shipments ($5,000+ laptops, luxury watches, or bullion), your warehouse job can optionally re-query block depth 3 to 5 minutes later (roughly 90+ blocks on Base/Polygon or L1 batch posting) before printing the courier label.",
      },
      {
        question: "Does Payvify store customer shipping addresses or PII when we use headless checkout?",
        answer:
          "No—and you should never pass customer street addresses, phone numbers, or plaintext emails inside invoice metadata! Keep PII strictly inside your own GDPR-compliant storefront database and pass only opaque pseudonymous identifiers (order_id and cart_hash) to Payvify.",
      },
      {
        question: "How does headless integration differ from the Payvify WooCommerce plugin?",
        answer:
          "Our turnkey WooCommerce plugin (/docs/woocommerce) packages order locking, HMAC webhook verification, and WooCommerce HPOS status transitions automatically for WordPress stores, whereas headless integration gives custom Next.js, Medusa, Saleor, and microservice teams direct programmatic control over POST /api/v1/invoices and Viem.",
      },
    ],
    sources: [
      {
        label: "OWASP E-Commerce Security — Server-Side Price Integrity & Cart Tampering Prevention",
        url: "https://cheatsheetseries.owasp.org/cheatsheets/Transaction_Authorization_Cheat_Sheet.html",
      },
      {
        label: "AWS S3 / Cloudflare R2 Architecture — Presigned URLs for Verified Digital Fulfillment",
        url: "https://developers.cloudflare.com/r2/api/s3/presigned-urls/",
      },
      {
        label: "GDPR Article 25 — Data Protection by Design and Pseudonymous Order Metadata",
        url: "https://gdpr-info.eu/art-25-gdpr/",
      },
    ],
    related_links: [
      {
        label: "Digital Products & Software Checkout",
        href: "/solutions/digital-products",
      },
      { label: "WooCommerce Plugin Documentation", href: "/docs/woocommerce" },
      {
        label: "Guide #10: Digital Goods Refund Policy SOP",
        href: "/guides/chargeback-free-digital-goods-refund-policy",
      },
      {
        label: "Guide #16: PayvifyRouter Contract Architecture",
        href: "/guides/payvify-router-atomic-split-smart-contract-architecture",
      },
    ],
    author_name: "Payvify Protocol Engineering",
    author_role: "Staff Commerce & Distributed Systems Engineer",
    reviewer_name: "Payvify Security Engineering",
    reviewer_role: "Principal Application Security Architect",
    last_reviewed_at: "2026-11-25T00:00:00.000Z",
  },
];
