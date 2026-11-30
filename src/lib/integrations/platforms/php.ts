import type { IntegrationPageEntry } from "../types";

const HELPERS_SAMPLE = `<?php
// payvify.php: the Payvify calls your site needs. PHP 7.4 or newer with the curl extension.
// Set PAYVIFY_API_KEY, PAYVIFY_WEBHOOK_SECRET and SITE_URL in the server environment.

const PAYVIFY_URL = 'https://payvify.io';

/** Calls the API and returns [HTTP status, decoded JSON]. Only POST sends the key. */
function payvify_request(string $method, string $path, ?array $body = null): array
{
    $headers = ['Accept: application/json'];
    $ch = curl_init(PAYVIFY_URL . $path);
    if ($body !== null) {
        $headers[] = 'Content-Type: application/json';
        $headers[] = 'X-Payvify-Key: ' . getenv('PAYVIFY_API_KEY');
        curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($body));
    }
    curl_setopt_array($ch, [
        CURLOPT_CUSTOMREQUEST => $method,
        CURLOPT_HTTPHEADER => $headers,
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_TIMEOUT => 20,
        CURLOPT_FOLLOWLOCATION => false,
    ]);
    $raw = curl_exec($ch);
    if ($raw === false) {
        throw new RuntimeException('Payvify could not be reached: ' . curl_error($ch));
    }
    $status = (int) curl_getinfo($ch, CURLINFO_RESPONSE_CODE);
    $data = json_decode((string) $raw, true);
    return [$status, is_array($data) ? $data : []];
}

/** Creates an invoice for one order; returns invoice_id, payment_url, expires_at, ... */
function payvify_create_invoice(array $order): array
{
    $site = rtrim((string) getenv('SITE_URL'), '/');
    [$status, $data] = payvify_request('POST', '/api/v1/invoices', [
        'amount' => round((float) $order['total'], 2), // a JSON number
        'amount_currency' => $order['currency'],       // 'USD' or 'EUR'
        'order_id' => (string) $order['id'],
        'description' => 'Order #' . $order['id'],
        'callback_url' => $site . '/payvify-webhook.php',
        'success_url' => $site . '/order.php?id=' . rawurlencode((string) $order['id']),
    ]);
    if ($status !== 200 && $status !== 201) {
        throw new RuntimeException('Payvify ' . $status . ': ' . ($data['error'] ?? 'no details'));
    }
    return $data;
}

/** The header must equal "sha256=" . HMAC-SHA256(raw body), keyed with the full whsec_ secret. */
function payvify_signature_ok(string $rawBody, string $header): bool
{
    $secret = (string) getenv('PAYVIFY_WEBHOOK_SECRET');
    if (strncmp($secret, 'whsec_', 6) !== 0) {
        // Never verify without the real secret: an HMAC keyed with '' can be forged by anyone.
        error_log('PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_');
        return false;
    }
    $expected = 'sha256=' . hash_hmac('sha256', $rawBody, $secret);
    return hash_equals($expected, $header);
}

/** Refuses deliveries signed more than 15 minutes ago (or dated in the future). */
function payvify_is_fresh($timestamp): bool
{
    $sentAt = is_string($timestamp) ? strtotime($timestamp) : false;
    return $sentAt !== false && abs(time() - $sentAt) <= 15 * 60;
}

/** requested_amount is in amount_currency; base_amount is always US dollars. */
function payvify_amount_matches(array $invoice, array $order): bool
{
    $currency = $invoice['amount_currency'] ?? 'USD';
    $amount = $invoice['requested_amount'] ?? ($currency === 'USD' ? ($invoice['base_amount'] ?? null) : null);
    return $currency === $order['currency']
        && $amount !== null
        && abs((float) $amount - (float) $order['total']) <= 0.01;
}

/** Marks an order paid once, after the amount check. Webhooks and polls can repeat. */
function payvify_settle(array $order, array $invoice): void
{
    if ($order['status'] === 'paid') {
        return;
    }
    if (!payvify_amount_matches($invoice, $order)) {
        flag_order_for_review($order['id'], 'Payvify amount differs from the order total: ' . ($invoice['invoice_id'] ?? ''));
        return;
    }
    mark_order_paid($order['id'], (string) ($invoice['tx_hash'] ?? ''));
}`;

const ORDERS_SAMPLE = `<?php
// orders.php: an example with PDO and MySQL. Adapt the table and column names.

function db(): PDO
{
    static $pdo = null;
    return $pdo ??= new PDO((string) getenv('DB_DSN'), (string) getenv('DB_USER'), (string) getenv('DB_PASSWORD'), [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
    ]);
}

function find_order(string $id): ?array
{
    $stmt = db()->prepare('SELECT * FROM orders WHERE id = ?');
    $stmt->execute([$id]);
    $row = $stmt->fetch();
    return $row ?: null;
}

function save_invoice(string $id, array $invoice): void
{
    db()->prepare('UPDATE orders SET payvify_invoice_id = ?, payvify_payment_url = ?, payvify_expires_at = ? WHERE id = ?')
        ->execute([$invoice['invoice_id'], $invoice['payment_url'], $invoice['expires_at'], $id]);
}

// Only an order still awaiting payment changes, so two deliveries cannot fulfil it twice.
function mark_order_paid(string $id, string $txHash): void
{
    $stmt = db()->prepare("UPDATE orders SET status = 'paid', payvify_tx_hash = ?, paid_at = NOW() WHERE id = ? AND status = 'awaiting_payment'");
    $stmt->execute([$txHash, $id]);
    if ($stmt->rowCount() === 1) {
        // Send the confirmation email and start fulfilment here.
    }
}

function flag_order_for_review(string $id, string $note): void
{
    db()->prepare('UPDATE orders SET review_note = ? WHERE id = ?')->execute([$note, $id]);
}

function orders_awaiting_payment(): array
{
    return db()->query("SELECT * FROM orders WHERE status = 'awaiting_payment' AND payvify_invoice_id IS NOT NULL
        AND created_at > NOW() - INTERVAL 48 HOUR ORDER BY created_at DESC LIMIT 20")->fetchAll();
}`;

const PAY_SAMPLE = `<?php
// pay.php: the form behind "Pay with crypto" posts order_id here (with your CSRF token).
require __DIR__ . '/payvify.php';
require __DIR__ . '/orders.php';

// Check here that the order belongs to the visitor's session.
$order = find_order((string) ($_POST['order_id'] ?? ''));
if (!$order || $order['status'] !== 'awaiting_payment') {
    http_response_code(404);
    exit('Order not found');
}

// Reuse an invoice that is still open instead of creating a second one.
if (!empty($order['payvify_payment_url']) && strtotime((string) $order['payvify_expires_at']) > time()) {
    header('Location: ' . $order['payvify_payment_url'], true, 303);
    exit;
}

try {
    $invoice = payvify_create_invoice($order);
    save_invoice((string) $order['id'], $invoice);
    header('Location: ' . $invoice['payment_url'], true, 303);
} catch (RuntimeException $e) {
    error_log($e->getMessage());
    http_response_code(502);
    echo 'We could not start the crypto payment. Please try again or choose another payment method.';
}`;

const WEBHOOK_SAMPLE = `<?php
// payvify-webhook.php: Payvify POSTs signed JSON here.
require __DIR__ . '/payvify.php';
require __DIR__ . '/orders.php';

$raw = (string) file_get_contents('php://input'); // the exact bytes Payvify signed
$signature = (string) ($_SERVER['HTTP_X_PAYVIFY_SIGNATURE'] ?? '');

if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !payvify_signature_ok($raw, $signature)) {
    http_response_code(401);
    exit('bad signature');
}
$event = json_decode($raw, true);
if (!is_array($event)) {
    http_response_code(400);
    exit('bad json');
}
if (!payvify_is_fresh($event['timestamp'] ?? null)) {
    http_response_code(400);
    exit('stale');
}
if (($event['test'] ?? false) === true) {
    exit('test received'); // Send test webhook in Dashboard > Developers
}
if (($event['status'] ?? '') !== 'paid') {
    exit('ignored'); // pending, confirming or expired
}

$order = find_order((string) ($event['order_id'] ?? ''));
if (!$order || $order['payvify_invoice_id'] !== ($event['invoice_id'] ?? null)) {
    http_response_code(400);
    exit('unknown invoice');
}
payvify_settle($order, $event);
echo 'ok'; // 200 within 8 seconds, no redirect`;

const POLL_SAMPLE = `<?php
// poll.php: the fallback when a webhook is blocked. Run it every minute from cron:
// * * * * * php /var/www/shop/poll.php
require __DIR__ . '/payvify.php';
require __DIR__ . '/orders.php';

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit;
}

foreach (orders_awaiting_payment() as $order) {
    try {
        [$status, $invoice] = payvify_request('GET', '/api/v1/invoices/' . rawurlencode($order['payvify_invoice_id']));
        if ($status === 200
            && ($invoice['invoice_id'] ?? null) === $order['payvify_invoice_id']
            && ($invoice['status'] ?? '') === 'paid') {
            payvify_settle($order, $invoice);
        }
    } catch (RuntimeException $e) {
        error_log('Payvify poll ' . $order['id'] . ': ' . $e->getMessage());
    }
}`;

const entry: IntegrationPageEntry = {
  slug: "php",
  name: "PHP",
  category: "developer",
  method: "api",
  metaTitle: "Accept Crypto Payments in PHP",
  metaDescription:
    "Plain PHP integration with cURL: create Payvify invoices, verify HMAC-signed webhooks with hash_equals and poll invoice status from cron.",
  heroTitle: "Accept crypto payments in PHP",
  heroSubtitle:
    "Plain PHP with cURL and PDO, no framework and no Composer package: create the invoice, redirect to the payment page, verify the signed webhook and poll as a fallback.",
  summary:
    "pay.php creates a Payvify invoice for the order with your store's API key and redirects the customer to its payment page. payvify-webhook.php reads the raw body from php://input, checks the signature with hash_equals, the timestamp, the invoice id and the amount, and marks the order paid once. poll.php runs from cron and reads the status of open orders in case a webhook is blocked.",
  bestFor: [
    "Custom PHP shops and order forms without a framework",
    "Older sites that cannot add Composer packages",
    "Developers who want to see every step of the integration",
  ],
  requirements: [
    "PHP 7.4 or newer with the curl and json extensions (PDO for the database example)",
    "A public HTTPS address for the webhook file",
    "Cron, or your host's scheduled tasks, for the fallback",
    "A Payvify store with payout addresses, its API key and its webhook secret",
  ],
  timeMinutes: 120,
  difficulty: "Developer",
  steps: [
    {
      title: "Put the keys in the server environment",
      body:
        "Create a store at `payvify.io/register` and add payout addresses in Payment methods on the dashboard home page. Open Dashboard > Developers, click Reveal key and Reveal webhook secret, and set `PAYVIFY_API_KEY`, `PAYVIFY_WEBHOOK_SECRET` and `SITE_URL` in the server environment.\n\n- Apache: `SetEnv` in the virtual host. PHP-FPM: `env[PAYVIFY_API_KEY] = ...` in the pool file.\n- Keep the values out of files inside the web root and out of Git.",
      check:
        "This request answers 400 with `Validation failed`, which proves the key works without creating an invoice: `curl -s -X POST https://payvify.io/api/v1/invoices -H \"Content-Type: application/json\" -H \"X-Payvify-Key: $PAYVIFY_API_KEY\" -d '{}'`.",
    },
    {
      title: "Add payvify.php and your order functions",
      body:
        "Save the first sample as `payvify.php` and adapt the second (`orders.php`) to your database. The important part is `mark_order_paid`: its `UPDATE` only changes an order whose status is still `awaiting_payment`, so a repeated delivery cannot fulfil an order twice.",
      check: "`php -l payvify.php` and `php -l orders.php` report no syntax errors.",
    },
    {
      title: "Create the invoice when the customer pays",
      body:
        "Point the Pay with crypto form at `pay.php` (third sample). It reuses an open invoice or creates one, stores `invoice_id`, `payment_url` and `expires_at` on the order and redirects with HTTP 303.\n\n- `amount` must be a JSON number: the sample casts it with `(float)`.\n- Leave `network` and `currency` out and the customer chooses the coin on the payment page.",
      check: "Submitting the form on a test order opens the Payvify payment page showing the order total.",
    },
    {
      title: "Verify the webhook",
      body:
        "Upload `payvify-webhook.php` (fourth sample) to the address you send as `callback_url`. It hashes the raw body from `php://input` before anything else, compares with `hash_equals`, refuses timestamps older than 15 minutes, ignores statuses other than `paid`, checks the stored invoice id and the amount, and answers 200.\n\nDo not echo anything before the checks and do not redirect: Payvify counts a redirect as a failure.\n\nTo test it, open Dashboard > Developers, enter `https://your-site/payvify-webhook.php` as the Webhook URL and click Save URL: Send test webhook posts to that saved address. Invoices still use the `callback_url` they were created with.",
      check:
        "After you save the Webhook URL, Send test webhook in Dashboard > Developers reports HTTP 200, and `curl -i -X POST https://your-site/payvify-webhook.php` gets 401.",
    },
    {
      title: "Schedule the fallback",
      body:
        "Add `poll.php` (fifth sample) to cron to run every minute. It reads up to 20 orders awaiting payment from the last 48 hours and asks `GET /api/v1/invoices/{id}`, which needs no key, then applies the same checks. Run the same check when the customer lands on `order.php`.",
      check: "With the webhook file renamed, a paid test order still turns paid within about a minute.",
    },
    {
      title: "Make a $1 test payment",
      body:
        "payvify.io has no test network. Create a $1 order on your live site and pay it with USDC on Base or Solana from your own wallet; the money lands in your own payout wallet. Open Dashboard > Webhooks to see the delivery and your response.",
      check: "The order turns paid, and Dashboard > Webhooks shows the delivery answered with HTTP 200.",
    },
  ],
  codeSamples: [
    { label: "payvify.php: invoices, signatures, amounts and settlement", language: "php", code: HELPERS_SAMPLE },
    { label: "orders.php: example database functions with PDO", language: "php", code: ORDERS_SAMPLE },
    { label: "pay.php: create the invoice and redirect", language: "php", code: PAY_SAMPLE },
    { label: "payvify-webhook.php: verify the signed webhook", language: "php", code: WEBHOOK_SAMPLE },
    { label: "poll.php: the cron fallback", language: "php", code: POLL_SAMPLE },
  ],
  coinsNote:
    "Leave `network` and `currency` out of the request and the customer chooses among the coins your store has payout addresses for. To fix the coin, add both, for example `'network' => 'tron', 'currency' => 'USDT'`; an invalid pair is refused with a 400 on `currency`.",
  troubleshooting: [
    {
      symptom: "Every webhook fails the signature check",
      cause: "The body was read from $_POST, a framework changed it, or the secret is incomplete.",
      fix: "Hash file_get_contents('php://input') exactly as received, and use the full secret including `whsec_`.",
    },
    {
      symptom: "getenv() returns an empty string",
      cause: "The variables are set for the shell but not for the web server or PHP-FPM pool.",
      fix: "Set them in the virtual host or pool configuration and reload the server; cron jobs need them too.",
    },
    {
      symptom: "POST /api/v1/invoices answers 400 with Validation failed",
      cause: "amount was sent as a string, order_id as a number, or a URL is invalid.",
      fix: "Cast amount with (float) and order_id with (string); the `issues` object in the response names each field.",
    },
    {
      symptom: "Webhooks never arrive",
      cause: "The callback URL is not public HTTPS, a firewall or a security plugin blocks it, or the URL redirects.",
      fix: "Use a public HTTPS URL that answers HTTP 200 directly, allow it in your firewall, and keep poll.php running.",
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
  ],
  faqs: [
    {
      question: "Do I need Composer or an SDK?",
      answer:
        "No. The API is two HTTPS endpoints and one signed webhook, so the curl extension and hash_hmac are enough.",
    },
    {
      question: "Is there a sandbox or a test mode?",
      answer:
        "No. payvify.io has no testnet. Test with a real $1 invoice paid in USDC on Base or Solana, and use Send test webhook in Dashboard > Developers to exercise payvify-webhook.php without paying. The test goes to the webhook URL saved on that page.",
    },
    {
      question: "How many times does Payvify send a webhook?",
      answer:
        "Up to 5 delivery attempts in total for an invoice, including resends from Dashboard > Webhooks. Answer with HTTP 200 within 8 seconds and without a redirect, and keep poll.php for deliveries that never arrive.",
    },
    {
      question: "Why compare with hash_equals?",
      answer:
        "A normal comparison stops at the first different character, which leaks timing information an attacker can measure. hash_equals takes the same time whatever the input.",
    },
    {
      question: "Which statuses can an invoice have?",
      answer:
        "pending, confirming, paid and expired. There is no underpaid status: a payment below the amount never matches, so the invoice stays pending and then expires.",
    },
    {
      question: "How do I charge in euros?",
      answer:
        "Set the order currency to EUR. The webhook then carries amount_currency and requested_amount in euros and base_amount in dollars, which payvify_amount_matches already handles.",
    },
  ],
  related: [
    { label: "API reference", href: "/docs" },
    { label: "All integrations", href: "/integrations" },
    { label: "Laravel", href: "/integrations/laravel" },
    { label: "WooCommerce plugin", href: "/docs/woocommerce" },
    { label: "HMAC-SHA256 webhook verification guide", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Invoice lifecycle and idempotent checkout", href: "/guides/rest-api-invoice-lifecycle-idempotent-checkout" },
  ],
  limitations: [
    "Invoices are stated in USD or EUR; convert other currencies before creating them.",
    "Refunds are not an API call: send them from your own wallet.",
    "There is no test network; tests use real payments of a dollar or more.",
    "The webhook file must be reachable over public HTTPS.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
