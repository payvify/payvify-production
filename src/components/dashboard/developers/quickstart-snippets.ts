/**
 * Code for the API quickstart on /dashboard/developers. Placeholders only:
 * the real key and secret are never written into a page.
 *
 * Two rules every sample follows:
 * - Creating an invoice answers 201, or 200 when the store already has an open
 *   invoice for the same order, amount and coin (a repeated request, see
 *   /docs "Repeating a request"). Both are success.
 * - A webhook is never checked without the real secret: an empty key would make
 *   forged webhooks pass. Each sample refuses unless the secret starts with
 *   whsec_ (PHP-FPM, for one, clears the environment by default).
 */

export interface QuickstartSnippet {
  id: "curl" | "node" | "php";
  label: string;
  create: { title: string; code: string };
  verify: { title: string; code: string };
}

export const API_KEY_PLACEHOLDER = "pvf_live_your_store_api_key";
export const WEBHOOK_SECRET_PLACEHOLDER = "whsec_your_webhook_secret";

export function buildQuickstartSnippets(baseUrl: string): QuickstartSnippet[] {
  const base = (baseUrl || "https://payvify.io").replace(/\/+$/, "");
  return [
    {
      id: "curl",
      label: "curl",
      create: {
        title: "Create an invoice",
        code: `curl -X POST ${base}/api/v1/invoices \\
  -H "Content-Type: application/json" \\
  -H "X-Payvify-Key: ${API_KEY_PLACEHOLDER}" \\
  -d '{
    "amount": 25.00,
    "order_id": "ORDER-1001",
    "description": "Order 1001",
    "success_url": "https://yourstore.example/thank-you"
  }'

# HTTP 201 is a new invoice. HTTP 200 is the open invoice the store already has for the
# same order_id, amount and coin (a repeated request); use it the same way.
# Both answers have invoice_id and payment_url: send the customer to payment_url.
# Without "network" and "currency" the customer picks the coin on the payment page.

# Read the status at any time (no key needed):
curl ${base}/api/v1/invoices/INVOICE_ID`,
      },
      verify: {
        title: "Check a webhook signature",
        code: `# X-Payvify-Signature is "sha256=" followed by the HMAC-SHA256 of the raw body,
# keyed with the store's webhook secret. To check one by hand, first set the secret:
#   export PAYVIFY_WEBHOOK_SECRET='${WEBHOOK_SECRET_PLACEHOLDER}'
case "$PAYVIFY_WEBHOOK_SECRET" in
  whsec_?*) printf '%s' "$RAW_BODY" | openssl dgst -sha256 -hmac "$PAYVIFY_WEBHOOK_SECRET" ;;
  *) echo "PAYVIFY_WEBHOOK_SECRET is not set to the store's webhook secret (whsec_...)" >&2 ;;
esac
# Compare the hex digest with the header value after "sha256=".`,
      },
    },
    {
      id: "node",
      label: "Node.js",
      create: {
        title: "Create an invoice",
        code: `// Node.js 18 or later (built-in fetch). Keep the key in an environment variable.
const response = await fetch("${base}/api/v1/invoices", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Payvify-Key": process.env.PAYVIFY_API_KEY, // ${API_KEY_PLACEHOLDER}
  },
  body: JSON.stringify({
    amount: 25.0, // a JSON number, in USD unless amount_currency is "EUR"
    order_id: "ORDER-1001", // your own order reference
    success_url: "https://yourstore.example/thank-you",
  }),
});
// 201: a new invoice. 200: the open invoice already made for the same order, amount
// and coin (a repeated request). Both are ok and carry invoice_id and payment_url.
if (!response.ok) throw new Error(\`Payvify answered HTTP \${response.status}\`);
const invoice = await response.json();
// Save invoice.invoice_id on the order, then send the customer to invoice.payment_url.`,
      },
      verify: {
        title: "Verify a webhook",
        code: `import crypto from "node:crypto";

// rawBody: the request body exactly as received (string or Buffer), before any JSON parsing.
export function readPayvifyWebhook(rawBody, signatureHeader, secret = process.env.PAYVIFY_WEBHOOK_SECRET) {
  // Never check a signature without the real secret: an empty key would let forged webhooks pass.
  if (typeof secret !== "string" || !secret.startsWith("whsec_") || secret.length <= 6) {
    throw new Error("PAYVIFY_WEBHOOK_SECRET is not set to the store's webhook secret (whsec_...)");
  }
  const expected = "sha256=" + crypto.createHmac("sha256", secret).update(rawBody).digest("hex");
  const a = Buffer.from(expected);
  const b = Buffer.from(String(signatureHeader || ""));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null; // not from Payvify

  const event = JSON.parse(rawBody.toString());
  // The timestamp is inside the signed body: refuse old copies.
  if (Math.abs(Date.now() - Date.parse(event.timestamp)) > 5 * 60 * 1000) return null;
  return event;
}

// const event = readPayvifyWebhook(raw, req.headers["x-payvify-signature"]);
// It throws while the secret is missing: answer 500, and Payvify retries the delivery.
// No event: answer 401. event.test is true: answer 200 and fulfil nothing.
// event.event === "invoice.paid" and event.status === "paid": fulfil the order of
// event.invoice_id once (ignore repeats), and answer 2xx within 8 seconds.`,
      },
    },
    {
      id: "php",
      label: "PHP",
      create: {
        title: "Create an invoice",
        code: `<?php
$ch = curl_init('${base}/api/v1/invoices');
curl_setopt_array($ch, [
    CURLOPT_POST => true,
    CURLOPT_RETURNTRANSFER => true,
    CURLOPT_TIMEOUT => 15,
    CURLOPT_HTTPHEADER => [
        'Content-Type: application/json',
        'X-Payvify-Key: ' . getenv('PAYVIFY_API_KEY'), // ${API_KEY_PLACEHOLDER}
    ],
    CURLOPT_POSTFIELDS => json_encode([
        'amount' => 25.00,
        'order_id' => 'ORDER-1001',
        'success_url' => 'https://yourstore.example/thank-you',
    ]),
]);
$invoice = json_decode(curl_exec($ch), true);
$status = curl_getinfo($ch, CURLINFO_HTTP_CODE);
curl_close($ch);
// 201: a new invoice. 200: the open invoice already made for the same order,
// amount and coin (a repeated request). Use both the same way.
if ($status !== 200 && $status !== 201) {
    exit('Payvify error: ' . ($invoice['error'] ?? $status));
}
// Save $invoice['invoice_id'] on the order, then send the customer to pay.
header('Location: ' . $invoice['payment_url']);`,
      },
      verify: {
        title: "Verify a webhook",
        code: `<?php
// The store's webhook secret (whsec_...). PHP-FPM clears the environment by
// default: pass it with env[PAYVIFY_WEBHOOK_SECRET] = ... in the pool file.
$secret = (string) getenv('PAYVIFY_WEBHOOK_SECRET');
if (strpos($secret, 'whsec_') !== 0 || strlen($secret) <= 6) {
    http_response_code(500); // never check a signature with an empty key
    exit('Webhook secret not configured');
}
$raw = file_get_contents('php://input');
$signature = $_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ?? '';
$expected = 'sha256=' . hash_hmac('sha256', $raw, $secret);
if (!hash_equals($expected, $signature)) {
    http_response_code(401); // not from Payvify
    exit;
}
$event = json_decode($raw, true);
if (abs(time() - strtotime($event['timestamp'])) > 300) {
    http_response_code(400); // an old copy
    exit;
}
if (!empty($event['test'])) {
    http_response_code(200); // a test from the dashboard: fulfil nothing
    exit;
}
if ($event['event'] === 'invoice.paid' && $event['status'] === 'paid') {
    // Fulfil the order of $event['invoice_id'] once (ignore repeats).
}
http_response_code(200);`,
      },
    },
  ];
}
