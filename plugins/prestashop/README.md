# Payvify for PrestaShop (module `payvify`)

Maintainer notes. Merchants follow https://payvify.io/integrations/prestashop.

- Version 1.0.0, MIT, author Payvify. PrestaShop 1.7.8, 8.x and 9.x; PHP 7.2 or newer (no PHP 8-only syntax).
- `package/` holds the contents of the zip: one folder `payvify/`, as PrestaShop's
  "Upload a module" expects. `node scripts/build-plugins.mjs` writes
  `public/downloads/payvify-prestashop.zip` and the manifest entry.

## How it works

| Piece | File | What it does |
|---|---|---|
| Module | `payvify.php` | Install (tables, "Awaiting Payvify payment" status, hooks, defaults, cron token, signing key), settings page, hooks, service wiring, links and tokens |
| Payment step | `controllers/front/redirect.php` | From checkout: `validateOrder()` in "Awaiting Payvify payment", then creates (or reuses) the invoice and redirects to `payment_url`. With `id_order` + token: resumes the payment of an order. `payvify_switch=1` (POST): cancels an order whose payment could not start and gives the cart back |
| Webhook | `controllers/front/webhook.php` | POST only, signature first, JSON answers, no cookie, works in maintenance mode |
| Return | `controllers/front/return.php` | `success_url` target: asks Payvify for the status, then shows the order confirmation |
| Cron | `controllers/front/cron.php` | `/module/payvify/cron?token=...`: status check of up to 20 recent invoices |
| Rules | `classes/PayvifyPaymentProcessor.php` | Same rules for webhooks and status answers: invoice must belong to the order, amount check, paid exactly once, review notes |
| Checkout | `classes/PayvifyCheckout.php` | Invoice request body, reuse of an open invoice, status check before replacing an expired one |
| Orders | `classes/PayvifyShop.php` | Only class that changes PrestaShop orders: `setCurrentState(PS_OS_PAYMENT)`, transaction id on the payment, internal note |
| Storage | `classes/PayvifyOrderStore.php` | `ps_payvify_order` (one row per invoice) and `ps_payvify_note`; MySQL named locks per order |
| Pure helpers | `PayvifyRails`, `PayvifySettings`, `PayvifyWebhookVerifier`, `PayvifyAmount`, `PayvifyApiClient`, `PayvifyLogger` | 22 pairs, settings validation, HMAC and timestamp checks, currency conversion and amount check, HTTP client (no redirects, TLS verified), log masking |

Order flow: checkout -> order in "Awaiting Payvify payment" -> `POST /api/v1/invoices`
(amount, `amount_currency` USD or EUR, `order_id` = PrestaShop order id, description
"Order #REF at Shop", `callback_url` = webhook, `success_url` = return page with an HMAC
token, never the order secure key, metadata) -> Payvify payment page -> webhook or status
check -> "Payment accepted" (PrestaShop creates the invoice, payment and emails; the tx hash
is stored as the payment's transaction id) -> note
"Payvify payment confirmed: <amount> <coin> on <network>. Transaction: <hash>".

Rules applied to every `paid` report:
- the invoice id must be one this shop stored for that order (400 otherwise);
- amount: `requested_amount` in `amount_currency` must match the order total in the
  invoice currency (tolerance 0.01); for USD invoices `base_amount` must match too; without
  `requested_amount` only USD invoices can pass (with `base_amount`); converted orders use
  the rate stored when the invoice was made;
- mismatch, cancelled or refunded order, or a second paid invoice: review note, 200, order unchanged;
- already paid: 200, nothing changes. Each invoice reaches `paid`/`review` once (atomic UPDATE),
  orders are serialised with `GET_LOCK`;
- `expired`: note once, order stays awaiting; `pending`/`confirming`: status stored, no note.

Currencies: USD and EUR are sent as they are. Others are converted to USD with
PrestaShop's rates (`conversion_rate` of the cart currency and of USD); without a USD
rate the payment option is hidden and the settings page lists the currency.

Status checks (GET, no key) run on the return page, when the merchant opens the order
(at most once a minute per invoice), from the cron URL, and from PrestaShop's
"Cron tasks manager" module (hourly) when installed. They are trusted only when the
Payvify URL is https (or localhost, 127.0.0.1, host.docker.internal for tests).

Uninstall removes the settings; it keeps `ps_payvify_order`, `ps_payvify_note` and the
order status (orders refer to them). A reinstall reuses the status.

## Notes for PrestaShop versions

- Back-office notes: PrestaShop 8 and 9 orders have an internal note (`ps_orders.note`);
  the module appends to it. On 1.7.8 it adds a private `Message`. Every note is also in
  the module's own panel on the order page (`displayAdminOrderMainBottom`).
- Customer messages (`CustomerMessage` with no employee) are not used: the order page would
  show them as written by the customer.
- `Module::l()` output is already HTML-escaped; templates escape data with
  `|escape:'htmlall':'UTF-8'`, which PrestaShop turns into a no-op where Smarty auto-escapes.

## How to test

See `scripts/plugin-tests/prestashop/README.md`:
- `node scripts/check-plugins.mjs prestashop` (php -l on 8.3 and 7.2, pairs, guards)
- PHP unit harness (stubs, PHP 8.3 and 7.2)
- end-to-end run on PrestaShop 8.2 in Docker with the mock Payvify API
