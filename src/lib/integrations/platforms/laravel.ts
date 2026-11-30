import type { IntegrationPageEntry } from "../types";

const CONFIG_SAMPLE = `<?php
// config/services.php: add this entry to the returned array.
'payvify' => [
    'url' => env('PAYVIFY_URL', 'https://payvify.io'),
    'key' => env('PAYVIFY_API_KEY'),            // pvf_live_... from Dashboard > Developers
    'webhook_secret' => env('PAYVIFY_WEBHOOK_SECRET'), // whsec_...
],

// .env (never commit it):
// PAYVIFY_API_KEY=paste-your-store-api-key-here
// PAYVIFY_WEBHOOK_SECRET=paste-your-webhook-secret-here`;

const SERVICE_SAMPLE = `<?php
// app/Services/Payvify.php

namespace App\\Services;

use App\\Models\\Order;
use Illuminate\\Http\\Client\\PendingRequest;
use Illuminate\\Support\\Facades\\Http;
use Illuminate\\Support\\Facades\\Log;
use RuntimeException;

class Payvify
{
    private function http(): PendingRequest
    {
        return Http::baseUrl(config('services.payvify.url'))->acceptJson()->timeout(20);
    }

    /** Creates an invoice for one order; returns invoice_id, payment_url, expires_at, ... */
    public function createInvoice(Order $order): array
    {
        $response = $this->http()
            ->withHeaders(['X-Payvify-Key' => config('services.payvify.key')])
            ->post('/api/v1/invoices', [
                'amount' => round((float) $order->total, 2), // a JSON number
                'amount_currency' => $order->currency,       // USD or EUR
                'order_id' => (string) $order->getKey(),
                'description' => 'Order #'.$order->getKey(),
                'callback_url' => route('payvify.webhook'),
                'success_url' => route('orders.show', $order),
            ]);

        if (! $response->successful()) {
            throw new RuntimeException('Payvify '.$response->status().': '.($response->json('error') ?? 'no details'));
        }

        return $response->json();
    }

    /** Reads an invoice; no key needed. */
    public function invoice(string $invoiceId): array
    {
        return $this->http()->get('/api/v1/invoices/'.rawurlencode($invoiceId))->throw()->json();
    }

    /** "sha256=" . HMAC-SHA256 of the raw body, keyed with the full whsec_ secret. */
    public function signatureIsValid(string $rawBody, ?string $header): bool
    {
        $secret = (string) config('services.payvify.webhook_secret');
        if (! str_starts_with($secret, 'whsec_')) {
            // Never verify without the real secret: an HMAC keyed with '' can be forged by anyone.
            Log::error('PAYVIFY_WEBHOOK_SECRET is missing or does not start with whsec_');

            return false;
        }
        $expected = 'sha256='.hash_hmac('sha256', $rawBody, $secret);

        return hash_equals($expected, (string) $header);
    }

    public function isFresh(mixed $timestamp): bool
    {
        $sentAt = is_string($timestamp) ? strtotime($timestamp) : false;

        return $sentAt !== false && abs(time() - $sentAt) <= 15 * 60;
    }

    /** requested_amount is in amount_currency; base_amount is always US dollars. */
    public function amountMatches(array $invoice, Order $order): bool
    {
        $currency = $invoice['amount_currency'] ?? 'USD';
        $amount = $invoice['requested_amount'] ?? ($currency === 'USD' ? ($invoice['base_amount'] ?? null) : null);

        return $currency === $order->currency
            && $amount !== null
            && abs((float) $amount - (float) $order->total) <= 0.01;
    }

    /** Marks the order paid once, after the amount check. Webhooks and polls can repeat. */
    public function settle(Order $order, array $invoice): void
    {
        if ($order->status === 'paid') {
            return;
        }
        if (! $this->amountMatches($invoice, $order)) {
            Log::warning('Payvify amount differs from the order total', [
                'order' => $order->getKey(),
                'invoice' => $invoice['invoice_id'] ?? null,
            ]);

            return;
        }

        // Only an order still awaiting payment changes, so two deliveries cannot fulfil it twice.
        $updated = Order::whereKey($order->getKey())
            ->where('status', 'awaiting_payment')
            ->update(['status' => 'paid', 'payvify_tx_hash' => $invoice['tx_hash'] ?? null, 'paid_at' => now()]);

        if ($updated === 1) {
            // Dispatch your confirmation and fulfilment jobs here.
        }
    }
}`;

const CONTROLLER_SAMPLE = `<?php
// app/Http/Controllers/PayvifyController.php

namespace App\\Http\\Controllers;

use App\\Models\\Order;
use App\\Services\\Payvify;
use Illuminate\\Http\\Request;
use Illuminate\\Support\\Facades\\Log;
use Throwable;

class PayvifyController extends Controller
{
    public function __construct(private Payvify $payvify) {}

    // POST /orders/{order}/pay: the customer chose "Pay with crypto".
    public function pay(Order $order)
    {
        // Check here that the order belongs to the signed-in customer (a policy works well).
        abort_unless($order->status === 'awaiting_payment', 404);

        // Reuse an invoice that is still open instead of creating a second one.
        if ($order->payvify_payment_url && $order->payvify_expires_at?->isFuture()) {
            return redirect()->away($order->payvify_payment_url);
        }

        try {
            $invoice = $this->payvify->createInvoice($order);
        } catch (Throwable $e) {
            Log::error('Payvify invoice failed', ['order' => $order->getKey(), 'error' => $e->getMessage()]);

            return back()->withErrors(['payment' => 'We could not start the crypto payment. Please try again or choose another payment method.']);
        }

        $order->update([
            'payvify_invoice_id' => $invoice['invoice_id'],
            'payvify_payment_url' => $invoice['payment_url'],
            'payvify_expires_at' => $invoice['expires_at'],
        ]);

        return redirect()->away($invoice['payment_url']);
    }

    // POST /payvify/webhook: Payvify's signed notification.
    public function webhook(Request $request)
    {
        $raw = $request->getContent(); // the exact bytes Payvify signed
        if (! $this->payvify->signatureIsValid($raw, $request->header('X-Payvify-Signature'))) {
            return response('bad signature', 401);
        }

        $event = json_decode($raw, true);
        if (! is_array($event)) {
            return response('bad json', 400);
        }
        if (! $this->payvify->isFresh($event['timestamp'] ?? null)) {
            return response('stale', 400);
        }
        if (($event['test'] ?? false) === true) {
            return response('test received', 200); // Send test webhook
        }
        if (($event['status'] ?? null) !== 'paid') {
            return response('ignored', 200); // pending, confirming or expired
        }

        $order = Order::find($event['order_id'] ?? null);
        if (! $order || $order->payvify_invoice_id !== ($event['invoice_id'] ?? null)) {
            return response('unknown invoice', 400);
        }

        $this->payvify->settle($order, $event);

        return response('ok', 200); // within 8 seconds, no redirect
    }
}`;

const ROUTES_SAMPLE = `<?php
// routes/web.php
use App\\Http\\Controllers\\PayvifyController;
use Illuminate\\Support\\Facades\\Route;

Route::post('/orders/{order}/pay', [PayvifyController::class, 'pay'])->name('orders.pay');
Route::post('/payvify/webhook', [PayvifyController::class, 'webhook'])->name('payvify.webhook');`;

const CSRF_SAMPLE = `<?php
// bootstrap/app.php (Laravel 11 and newer), inside Application::configure(...):
// Payvify cannot send a CSRF token; the HMAC signature protects the route instead.
->withMiddleware(function (Middleware $middleware) {
    $middleware->validateCsrfTokens(except: ['payvify/webhook']);
})

// Laravel 10 and older: app/Http/Middleware/VerifyCsrfToken.php
protected $except = [
    'payvify/webhook',
];`;

const SCHEDULE_SAMPLE = `<?php
// routes/console.php (Laravel 11 and newer): the fallback when a webhook is blocked.
// The server runs "php artisan schedule:run" every minute from cron.
use App\\Models\\Order;
use App\\Services\\Payvify;
use Illuminate\\Support\\Facades\\Log;
use Illuminate\\Support\\Facades\\Schedule;

Schedule::call(function (Payvify $payvify) {
    Order::where('status', 'awaiting_payment')
        ->whereNotNull('payvify_invoice_id')
        ->where('created_at', '>', now()->subHours(48))
        ->latest()
        ->limit(20)
        ->get()
        ->each(function (Order $order) use ($payvify) {
            try {
                $invoice = $payvify->invoice($order->payvify_invoice_id);
                if (($invoice['invoice_id'] ?? null) === $order->payvify_invoice_id && ($invoice['status'] ?? null) === 'paid') {
                    $payvify->settle($order, $invoice);
                }
            } catch (Throwable $e) {
                Log::warning('Payvify poll failed', ['order' => $order->getKey(), 'error' => $e->getMessage()]);
            }
        });
})->name('payvify-poll')->everyMinute()->withoutOverlapping();

// The Order model casts payvify_expires_at and paid_at to datetime and lists
// the payvify_* columns in $fillable.`;

const entry: IntegrationPageEntry = {
  slug: "laravel",
  name: "Laravel",
  category: "developer",
  method: "api",
  metaTitle: "Accept Crypto Payments in Laravel",
  metaDescription:
    "Laravel integration with the Http client: create Payvify invoices, verify signed webhooks with a CSRF exception, and poll from the scheduler.",
  heroTitle: "Accept crypto payments in Laravel",
  heroSubtitle:
    "A service class on Laravel's Http client, a controller for the pay button and the webhook, the CSRF exception for Laravel 11 and older versions, and a scheduled fallback.",
  summary:
    "The Payvify service creates an invoice for the order with your store's API key, and the controller redirects the customer to its payment page. The webhook action reads the raw body with `$request->getContent()`, checks the signature with hash_equals, the timestamp, the invoice id and the amount, and marks the order paid once. A scheduled closure reads the status of open orders in case a webhook is blocked.",
  bestFor: [
    "Laravel 10, 11 and 12 applications",
    "Custom shops, booking systems and SaaS billing built on Laravel",
    "Teams that use the scheduler and queues already",
  ],
  requirements: [
    "Laravel 10 or newer on PHP 8.1 or newer",
    "A public HTTPS address for the webhook route",
    "The scheduler running: `php artisan schedule:run` every minute from cron",
    "An orders table with status, total, currency and payvify_invoice_id, payvify_payment_url, payvify_expires_at and payvify_tx_hash columns",
  ],
  timeMinutes: 120,
  difficulty: "Developer",
  steps: [
    {
      title: "Add the keys to config and .env",
      body:
        "Create a store at `payvify.io/register` and add payout addresses in Payment methods on the dashboard home page. Open Dashboard > Developers, click Reveal key and Reveal webhook secret, put them in `.env` and add the `payvify` entry to `config/services.php` (first sample).\n\nRun `php artisan config:clear` after changing `.env` on a server that caches its configuration.",
      check:
        "`php artisan tinker` then `config('services.payvify.key')` prints a value that starts with `pvf_live_`.",
    },
    {
      title: "Add the Payvify service",
      body:
        "Save the second sample as `app/Services/Payvify.php`. It creates invoices with the Http facade, reads invoices, checks signatures, timestamps and amounts, and settles orders with a conditional update so an order is never fulfilled twice.",
      check:
        "In tinker, `app(App\\Services\\Payvify::class)->createInvoice($order)` for a $1 test order returns an array whose `invoice_id` starts with `inv_`.",
    },
    {
      title: "Add the controller and the routes",
      body:
        "Save the controller (third sample) and add the two routes from the fourth sample to `routes/web.php`. The pay action reuses an open invoice or creates one, stores it on the order and redirects with `redirect()->away()`.\n\nThe success URL uses a route named `orders.show`; change it to your own order page.",
      check: "Submitting the Pay with crypto form on a test order opens the Payvify payment page showing the order total.",
    },
    {
      title: "Exempt the webhook from CSRF",
      body:
        "Payvify cannot send a CSRF token, so Laravel would answer 419. Add the exception from the fifth sample: in `bootstrap/app.php` on Laravel 11 and newer, or in `VerifyCsrfToken::$except` on Laravel 10 and older. The HMAC signature check protects the route instead.\n\nTo test it, open Dashboard > Developers, enter `https://your-site/payvify/webhook` as the Webhook URL and click Save URL: Send test webhook posts to that saved address. Invoices still use the `callback_url` they were created with.",
      check:
        "After you save the Webhook URL, Send test webhook in Dashboard > Developers reports HTTP 200 (not 419), and `curl -i -X POST https://your-site/payvify/webhook` gets 401.",
    },
    {
      title: "Schedule the fallback",
      body:
        "Add the closure from the sixth sample to `routes/console.php`. Every minute it reads up to 20 orders awaiting payment from the last 48 hours and asks Payvify for their status, which needs no key, then settles the paid ones with the same checks.",
      check: "`php artisan schedule:list` shows payvify-poll, and with the webhook disabled a paid test order turns paid within about a minute.",
    },
    {
      title: "Make a $1 test payment",
      body:
        "payvify.io has no test network. Create a $1 order on your live site and pay it with USDC on Base or Solana from your own wallet; the money lands in your own payout wallet. Open Dashboard > Webhooks to see the delivery and your response.",
      check: "The order turns paid, and Dashboard > Webhooks shows the delivery answered with HTTP 200.",
    },
  ],
  codeSamples: [
    { label: "config/services.php and .env", language: "php", code: CONFIG_SAMPLE },
    { label: "app/Services/Payvify.php: the service class", language: "php", code: SERVICE_SAMPLE },
    { label: "app/Http/Controllers/PayvifyController.php", language: "php", code: CONTROLLER_SAMPLE },
    { label: "routes/web.php: the two routes", language: "php", code: ROUTES_SAMPLE },
    { label: "The CSRF exception for the webhook", language: "php", code: CSRF_SAMPLE },
    { label: "routes/console.php: the scheduled fallback", language: "php", code: SCHEDULE_SAMPLE },
  ],
  coinsNote:
    "Leave `network` and `currency` out of the request and the customer chooses among the coins your store has payout addresses for. To fix the coin, add both, for example `'network' => 'base', 'currency' => 'USDC'`; an invalid pair is refused with a 400 on `currency`.",
  troubleshooting: [
    {
      symptom: "Webhooks get HTTP 419",
      cause: "The route is in the web middleware group and still requires a CSRF token.",
      fix: "Add `payvify/webhook` to the CSRF exceptions, as in the fifth sample, and clear the route cache with `php artisan route:clear`.",
    },
    {
      symptom: "Every webhook fails the signature check",
      cause: "The body was read with $request->all() or json(), or the secret is missing because the configuration is cached.",
      fix: "Hash $request->getContent(), and run `php artisan config:clear` after changing `.env`.",
    },
    {
      symptom: "Webhooks get a redirect to the login page",
      cause: "The route sits inside a group with the auth middleware.",
      fix: "Move the webhook route out of authenticated groups. Payvify counts a redirect as a failed delivery.",
    },
    {
      symptom: "POST /api/v1/invoices answers 401",
      cause: "PAYVIFY_API_KEY is empty in production, or the key was rotated.",
      fix: "Set the variable on the server, clear the configuration cache, and reveal the key again in Dashboard > Developers if needed.",
    },
    {
      symptom: "The scheduled poll never runs",
      cause: "Cron does not call `php artisan schedule:run`, or another run still holds the overlap lock.",
      fix: "Add the cron line, check `php artisan schedule:list`, and make sure your cache driver supports locks.",
    },
    {
      symptom: "503 with code CHECKOUT_PAUSED, CHAIN_PAUSED, COIN_PAUSED or PRICE_UNAVAILABLE",
      cause: "Payments are paused for the platform, a network or a coin, or a price is temporarily unavailable.",
      fix: "Show the customer a retry message, or leave network and currency out so the customer can pick another coin.",
    },
  ],
  faqs: [
    {
      question: "Can I put the webhook in routes/api.php instead?",
      answer:
        "Yes. Routes in the api group have no CSRF check, so no exception is needed; use the final URL, including the /api prefix, as callback_url. On Laravel 11, run `php artisan install:api` first if the file does not exist.",
    },
    {
      question: "Should the webhook do the fulfilment work itself?",
      answer:
        "Keep the response fast: Payvify waits 8 seconds at most. Mark the order paid in the request and dispatch emails and fulfilment to a queued job.",
    },
    {
      question: "Is there a sandbox or a test mode?",
      answer:
        "No. payvify.io has no testnet. Test with a real $1 invoice paid in USDC on Base or Solana, and use Send test webhook in Dashboard > Developers to exercise the webhook route without paying. The test goes to the webhook URL saved on that page.",
    },
    {
      question: "How many times does Payvify send a webhook?",
      answer:
        "Up to 5 delivery attempts in total for an invoice, including resends from Dashboard > Webhooks. Answer with HTTP 200 within 8 seconds and without a redirect, and keep the scheduled poll for deliveries that never arrive.",
    },
    {
      question: "Which statuses can an invoice have?",
      answer:
        "pending, confirming, paid and expired. There is no underpaid status: a payment below the amount never matches, so the invoice stays pending and then expires.",
    },
    {
      question: "How do I charge in euros?",
      answer:
        "Set the order currency to EUR. The webhook then carries amount_currency and requested_amount in euros and base_amount in dollars, which amountMatches already handles.",
    },
  ],
  related: [
    { label: "API reference", href: "/docs" },
    { label: "All integrations", href: "/integrations" },
    { label: "Plain PHP", href: "/integrations/php" },
    { label: "HMAC-SHA256 webhook verification guide", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Recurring SaaS billing with renewal invoices", href: "/guides/saas-recurring-crypto-billing-renewal-invoices" },
    { label: "Security", href: "/security" },
  ],
  limitations: [
    "Invoices are stated in USD or EUR; convert other currencies before creating them.",
    "Refunds are not an API call: send them from your own wallet.",
    "There is no test network; tests use real payments of a dollar or more.",
    "The webhook route must be reachable over public HTTPS without authentication.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
