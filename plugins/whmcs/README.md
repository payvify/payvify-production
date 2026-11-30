# Payvify for WHMCS (maintainer notes)

A WHMCS 8 payment gateway module (`payvify`, API version 1.1, PHP 7.4 to 8.3). Clients pay an
invoice in crypto on the Payvify payment page; the payment goes to the merchant's own wallet and
the module records it on the WHMCS invoice with the transaction hash as the transaction id.

This folder is not shipped. `package/` is the zip root: merchants unzip it into the WHMCS root.
Build the zip with `node scripts/build-plugins.mjs` (writes `public/downloads/payvify-whmcs.zip`
and the manifest); lint with `node scripts/check-plugins.mjs whmcs`.

## Files

| Path in the zip | What it does |
|---|---|
| `modules/gateways/payvify.php` | `payvify_MetaData`, `payvify_config`, `payvify_config_validate`, `payvify_link`. No refund function (refunds are sent from the merchant's wallet). |
| `modules/gateways/callback/payvify.php` | Webhook entry. Boots WHMCS, calls `Entry::serveWebhook()`. |
| `modules/gateways/payvify/pay.php` | The Pay Now form posts here (invoice id + signed token). Creates or reuses the Payvify invoice, redirects (303) to `payment_url`. |
| `modules/gateways/payvify/return.php` | `success_url`. Checks the status with Payvify, records the payment, redirects to `viewinvoice.php?id=N` (`&paymentsuccess=true` when paid). |
| `modules/gateways/payvify/lib/*.php` | The classes (namespace `Payvify\Whmcs`), loaded by `lib/bootstrap.php`. |
| `includes/hooks/payvify_poll.php` | `AfterCronJob`: the status check for blocked webhooks. |
| `includes/hooks/payvify_pages.php` | `ClientAreaPageCart` (hide at checkout when the currency cannot be converted or settings are incomplete), `AdminInvoicesControlsOutput` (panel + "Check payment status now"), `AdminAreaHeaderOutput` (Test connection result on `configgateways.php`). |

Classes: `Rails` (the 22 pairs), `Settings` (validation, pure), `Money` (rounding, conversion, amount
check, pure), `Security` (signature, timestamp window, link and admin tokens, pure), `ApiClient`
(curl), `Store` (the `mod_payvify_invoices` table through Capsule), `Platform` (every WHMCS call:
invoices, currencies, `addInvoicePayment`, logs), `Payments` (start, reuse, apply a report),
`Webhook`, `Poller`, `Module`, `Entry`, `AdminUi`, `Html`.

## Flow

1. `payvify_link()` prints a form posting `invoiceid` and `token = HMAC(purpose|invoice id)` (key
   derived from the webhook secret) to `pay.php`. Nothing is created on a page view; WHMCS submits
   the form itself on the page shown after checkout.
2. `pay.php` (POST only, token checked) loads the invoice (`localAPI('GetInvoice')` for the balance,
   `tblclients.currency` for the currency), refuses anything but Unpaid / Payment Pending, converts
   when needed, then for each open row asks Payvify for the status first: paid is recorded, a
   confirming payment is never replaced, a pending invoice for the same balance with 2+ minutes left
   is reused. Otherwise it creates a new invoice (`POST /api/v1/invoices`, 20 s timeout, no
   redirects) and marks older pending rows `superseded` (still accepted if paid). The request names
   the invoice it replaces (`metadata.replaces_invoice`), so Payvify does not hand that one back.
   201 and 200 (the invoice Payvify holds open for the same request) are both accepted once
   `Payments::answerMismatch` confirms the answer is for this WHMCS invoice and installation; an
   invoice already stored keeps its row.
3. Body sent: `amount` (JSON number, 2 dp), `amount_currency` USD/EUR, `order_id` (invoice id as a
   string), `description` "Invoice #<invoicenum or id> at <company>", `callback_url`
   (`modules/gateways/callback/payvify.php`), `success_url` (`return.php` with a signed token),
   `metadata` {platform, platform_version, plugin_version, order_ref, store_url, and for converted
   invoices invoice_currency, invoice_amount, exchange_rate}, plus `network`/`currency` only when one
   pair is chosen.
4. Webhook: 405 not POST, 503 gateway inactive, 413 over 64 KB, 401 missing/wrong signature
   (`hash_equals("sha256=" . HMAC-SHA256(raw body, whsec_...))`), 400 malformed JSON, 400 timestamp
   missing or more than 15 minutes away, 400 `invoice_id` not a row of this module for `order_id`.
   Nothing touches the database before the signature check. Then `checkCbInvoiceID` (answers 400 if
   the invoice was deleted), the shared rules below, `checkCbTransID`, an atomic claim of the row,
   `addInvoicePayment($id, $txHash, $invoiceAmount, 0, 'payvify')`. 200 for everything handled
   (including review notes), 500 only when WHMCS did not record the payment (the claim is released).
   `ignore_user_abort(true)`; on PHP-FPM / LiteSpeed the 200 is sent before recording, because
   provisioning inside `addInvoicePayment` can take longer than Payvify's 8 seconds.
5. Fallbacks: `return.php`, the `AfterCronJob` hook (up to 20 rows per run: pending/confirming every
   4 minutes for 48 h, expired/superseded hourly for 27 h, stops after 3 network failures or 50 s)
   and the admin "Check payment status now". GET answers are applied only from the configured
   Payvify URL (https, or http on localhost / 127.0.0.1 / host.docker.internal for testing), never
   after a redirect, and only when `invoice_id` and `order_id` match the row.

Shared rules (`Payments::applyReport`): `paid` needs a usable tx hash and the amount check
(`requested_amount` in `amount_currency` when present, and for USD also `base_amount`; otherwise
`base_amount` in USD; 0.01 tolerance against what was sent). Mismatch, or an invoice already paid
another way / cancelled / refunded: row `review`, Gateway Log "Review needed" and an Activity Log
note, nothing changed on the invoice. Already recorded (row paid or the hash in `tblaccounts`): no-op.
`expired`: Activity Log "Payvify invoice expired without payment", invoice stays unpaid. `pending`,
`confirming`: nothing recorded.

If PHP stops inside `addInvoicePayment` (exit in a provisioning module, a time limit), a shutdown
handler releases the claimed row; the next check records it once (the `tblaccounts` lookup tells
whether WHMCS already had it).

## Table `mod_payvify_invoices`

Created with Capsule on first use. Columns: `id`, `whmcs_invoice_id`, `payvify_invoice_id` (unique),
`payment_url`, `expires_at`, `amount`, `amount_currency`, `rate` (units of `amount_currency` per unit
of the invoice currency), `invoice_amount`, `invoice_currency`, `status`
(pending, confirming, paid, expired, superseded, review), `tx_hash`, `network`, `coin`, `pay_amount`,
`note`, `last_checked_at`, `created_at`, `updated_at`. All dates UTC `Y-m-d H:i:s`. The table is kept on
deactivation (it is the payment record).

## Currencies

USD and EUR invoices are sent as they are. Other currencies are converted with `tblcurrencies.rate`
(units per one unit of the default currency): to USD, or to EUR when USD is not set up. The payment is
always recorded in the invoice currency for the balance that was quoted. With neither USD nor EUR the
gateway is hidden at checkout, `payvify_link` shows a message, and the settings notes list the
currency. WHMCS's own "Convert To For Processing" option is not used.

## Admin

- Settings notes (`UsageNotes`): webhook address, how detection works, "To fix" list, currency notes,
  Test connection link. `configgateways.php?payvify_test=1&payvify_token=...`; the token is an HMAC of
  the admin id and session id keyed with the saved settings; the page itself is protected by WHMCS
  (Configure Payment Gateways).
- Logs: Billing > Gateway Log (every handled report), Utilities > Logs > Activity Log (the order-note
  equivalent), Utilities > Logs > Module Log when Debug log is on (requests and answers, never the
  key or secret; both are also passed to `logModuleCall` for masking).

## Tests

No licensed WHMCS runs in Docker. See `scripts/plugin-tests/whmcs/README.md`:

- `node scripts/check-plugins.mjs whmcs` (php -l on 8.3 and 7.4, the 22 pairs, guards, wording)
- `node scripts/plugin-tests/whmcs/run-unit.mjs` (57 tests on PHP 8.3 and 7.4, WHMCS stubs, fake API)
- `node scripts/plugin-tests/whmcs/e2e/run-e2e.mjs` (33 checks: the real entry files behind PHP's
  built-in server with a fake WHMCS root, against `scripts/plugin-mock-api/server.mjs`)

Not verifiable without a licensed install, written from the WHMCS developer documentation: that
`AdminInvoicesControlsOutput` and `AdminAreaHeaderOutput` print returned HTML, that
`payvify_config_validate` is called on save (harmless where it is not), that `UsageNotes` renders
HTML, and the exact balance `localAPI('GetInvoice')` returns (with a `tblaccounts` fallback).
