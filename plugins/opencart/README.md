# Payvify for OpenCart (extension `payvify`, version 1.0.0)

Maintainer notes. Merchants read https://payvify.io/integrations/opencart (content in
`src/lib/integrations/platforms/opencart.ts`). This file is not part of the zip.

## Supported versions

OpenCart 4.0.2.0 and later: 4.0.2.x and 4.1.x (tested end to end on 4.0.2.3 and 4.1.0.4).
PHP 8.0+ (OpenCart 4.1 itself needs 8.1+) with cURL. OpenCart 3.x and 4.0.0 to 4.0.1 use a
different extension API (`getMethod()`, the `|` route separator) and are not supported.

## Package and file name

`package/` is the zip root, the OpenCart 4 `ocmod.zip` layout:

```
install.json                                  name, description, code, version, author, link
admin/controller/payment/payvify.php          settings, Test connection, log, install/uninstall, order tab
admin/model/payment/payvify.php               table payvify_order
admin/language/en-gb/payment/payvify.php
admin/view/template/payment/payvify.twig      settings page
admin/view/template/payment/payvify_order.twig  "Payvify" tab on Sales > Orders > order
catalog/controller/payment/payvify.php        confirm button, confirm, callback (webhook), return, cron
catalog/model/payment/payvify.php             getMethods (4.0.2+ shape), invoices, the state machine
catalog/language/en-gb/payment/payvify.php    customer and order-note texts
catalog/view/template/payment/payvify.twig    confirm button
system/library/gateway.php                    plain PHP rules (no OpenCart calls), unit tested
```

The download MUST be named `payvify.ocmod.zip` (plugin.json `fileName`). OpenCart's installer
(`admin/controller/marketplace/installer.php`, 4.0.2.3 and 4.1.0.4) takes the extension code
and folder from the uploaded file name (`basename($filename, '.ocmod.zip')`), and the PHP
namespaces `Opencart\{Admin,Catalog}\{Controller,Model}\Extension\Payvify\...` only resolve when
the folder is `extension/payvify/`. A file named `payvify-opencart.ocmod.zip` would install
into `extension/payvify-opencart/` and fail to load.

## How it works

- Checkout: `getMethods()` offers "Pay with crypto" when the extension is enabled, the key,
  secret and URL are valid, the cart has no subscription, the address is in the geo zone, and
  the session currency is USD, EUR, or convertible (OpenCart has a USD rate).
- Confirm (`payvify.confirm`): validates the session order and payment method, refuses closed
  orders and a Pending order whose cart changed since (OpenCart 4.0.2 and 4.1 both keep such an
  order in the session without updating it), works out the amount
  (USD/EUR as they are; other currencies to USD with OpenCart's rates, rate kept on the row),
  then under a per-order `GET_LOCK` reuses the open invoice (confirming, or pending with more
  than 2 minutes left, same amount) or POSTs a new one. A pending invoice that is expired or
  about to expire here is first checked with Payvify (its status and `expires_at` count; a
  payment found sends the customer to the success page). A new request names the invoice it
  replaces (`metadata.replaces_invoice`) and its return key is derived from the order and that
  invoice (`Gateway::returnKey`), so a repeated confirm sends the same request and gets the same
  invoice back. Payvify answers 201 (new) or 200 (the invoice it holds open for that request):
  both are accepted once `Gateway::createdInvoiceMismatch` confirms the answer is for this order
  and shop; an invoice already stored keeps its row (no second insert, no note). Only after a
  usable answer is the order moved from "missing" to the pending status with a note ("created"
  for 201, "already open" for 200), so a failed call leaves nothing behind. The customer is sent
  to `payment_url`. OpenCart has no automatic cancellation of unpaid orders.
- Webhook (`payvify.callback`, POST): 401 unless `X-Payvify-Signature` equals
  `sha256=` + HMAC-SHA256(raw body, secret) (hash_equals), 400 for malformed JSON, 400 for a
  timestamp missing or more than 15 minutes off, 400 unless the invoice row belongs to
  `order_id`. Then `applyInvoiceState()`.
- `applyInvoiceState()` (shared by webhook, return page and checks): `paid` checks the amount
  (`requested_amount` + `amount_currency`, and `base_amount` for USD invoices, tolerance 0.01,
  against the current order total converted with the stored rate). A conditional UPDATE of the
  row is the claim, so a payment is applied exactly once. Mismatch: note only. EUR without the
  EUR amount: note only, row stays payable for a later signed webhook. Order awaiting: paid
  status, note "Payvify payment confirmed: ...", `transaction_id`. Already paid: no-op (a second
  paid invoice is flagged as a duplicate). Closed order: review note. `expired`: note once on the
  newest invoice. `pending`/`confirming`: no note.
- Return (`payvify.return`, success_url with a per-invoice random key): checks the invoice
  with GET, then sends the customer to checkout/success, back to the payment page, or to the
  cart with a message.
- Checks (`payvify.cron`): registered on install as an hourly OpenCart cron task (runs when the
  server calls `index.php?route=cron/cron`), and callable as
  `index.php?route=extension/payvify/payment/payvify.cron&token=<token>[&order_id=N]` (the
  token is in the settings; one full run per minute; `order_id` is used by the order tab's
  "Check payment status now"). At most 20 invoices per run, created in the last 48 hours,
  least recently checked first, only for orders still waiting. GET answers are trusted only
  from the configured https URL (or a local test host).
- Order notes: OpenCart prints them without escaping (and 4.0 shows them to the customer), so
  every value copied into a note is cleaned to ids, decimals, coin codes and hashes.
- Any PHP notice or deprecation in the catalog becomes a redirect to OpenCart's error page, so
  the code avoids `@`, casts every config value and wraps each entry point in `try/catch`.

## Data

Table `<prefix>payvify_order`, one row per invoice: order_id, invoice_id (unique), payment_url,
return_key, amount, amount_currency, order_amount, order_currency, rate (12 dp), network and
currency (when one coin is configured), status (pending, confirming, expired, paid, review,
unverified, replaced), tx_hash, paid_network, paid_currency, pay_amount, unix times. Uninstall
keeps the table (it records which invoice paid which order, and a reinstall picks open
invoices up again); OpenCart deletes the settings.

Settings `payment_payvify_*`: status, title, description, api_key, webhook_secret, url, rail
('' = customer chooses, or one of the 22 pairs), order_status_id, paid_status_id, geo_zone_id,
sort_order, debug, cron_token. The settings page never prints the key or secret (only the
last 4 characters); a blank field keeps the saved value.

Logs: `system/storage/logs/payvify.log` (debug lines when enabled, errors always; rotated at
5 MB), errors also in OpenCart's error log. Neither ever contains the key or secret.

## Testing

See `scripts/plugin-tests/opencart/README.md`: `node scripts/check-plugins.mjs opencart`, the
PHP unit harness (PHP 8.3 and 8.0) and the real OpenCart scenario in Docker (4.0.2.3, 4.1.0.4).

## Releasing

1. Change the code, bump `version` in `plugin.json`, `install.json` and `Gateway::VERSION`, add
   the changelog lines to `plugin.json`.
2. Run the three test layers above.
3. `node scripts/build-plugins.mjs` (writes `public/downloads/payvify.ocmod.zip` and the manifest).
