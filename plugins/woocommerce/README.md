# Payvify for WooCommerce (maintainers)

Version 2.0.0. One PHP file: `package/payvify-woocommerce/payvify-woocommerce.php`, plus `readme.txt` in the WordPress readme format. The contents of `package/` are the zip root, so the zip holds one folder `payvify-woocommerce/` as the WordPress uploader expects.

`plugin.json` has a `phpModule` entry, so `node scripts/build-plugins.mjs` also writes `src/lib/woocommerce-plugin.ts` (`WOOCOMMERCE_PLUGIN_PHP`) from the PHP file. `/api/docs/woocommerce-plugin` serves that string as `payvify-woocommerce.php` and `/docs/woocommerce` shows it. Never edit the TypeScript module by hand.

## Compatibility promises (do not break)

- Gateway id `payvify_crypto`: settings live in the option `woocommerce_payvify_crypto_settings` and carry over from 1.x.
- Webhook endpoint `?wc-api=wc_payvify_gateway` (or `/wc-api/wc_payvify_gateway/` with pretty permalinks), from `WC()->api_request_url('wc_payvify_gateway')`, so firewall rules written for 1.x keep matching.
- Order meta `_payvify_invoice_id` (1.x invoices are still recognised; their amount is taken as USD).
- The class name `WC_Gateway_Payvify`.

## How it works

1. `process_payment()` builds `POST /api/v1/invoices` with `amount` (order total, 2 decimals), `amount_currency` (USD or EUR), `order_id` (the WooCommerce order id as a string), `description` ("Order #<number> at <store>"), `callback_url` (the webhook URL), `success_url` (order received page), `metadata` {platform, platform_version, plugin_version, order_ref, store_url} and, when one coin is chosen in the settings, `network` and `currency`. Header `X-Payvify-Key`, user agent `Payvify-WooCommerce/2.0.0`, 20 s timeout, no redirects followed. It stores `_payvify_invoice_id`, `_payvify_payment_url`, `_payvify_expires_at`, `_payvify_amount_currency`, `_payvify_amount` and redirects to the payment page. 201 (a new invoice) and 200 (the API hands back the invoice it holds open for exactly the same request) are both accepted, but only after `Payvify_WC_Rules::created_invoice_mismatch()` confirms the answer is for this order (`order_id`) and this shop (`metadata.store_url`, `order_ref`, `platform` when the answer carries metadata); otherwise nothing is stored and the order gets a note saying each shop needs its own Payvify store and API key. A 201 adds the note "Payvify invoice ... created"; a 200 for an invoice the order did not have yet adds "... was already open for this order and is used again"; a 200 with the invoice already stored changes nothing.
2. If the order already has an invoice for the same amount and currency, the plugin asks Payvify for its status first. A `confirming` invoice, or a `pending` one with more than 2 minutes left by Payvify's own `expires_at`, is reused. A paid one completes the order. Otherwise a new invoice is created and the old id is kept in `_payvify_previous_invoices`, so a late payment of the old invoice is still recognised. The new request carries `metadata.replaces_invoice` = the old id, so it differs from the request that created the old invoice and the API cannot hand that one back; a repeated request for the same state is identical and gets the same invoice (200).
3. The webhook checks, in this order: POST only (405), body size, `X-Payvify-Signature` = `sha256=` + HMAC-SHA256 of the raw body with the full `whsec_` secret via `hash_equals` (401), JSON (400), `timestamp` within 15 minutes (400), order found (404), invoice belongs to the order (400). Then the shared rules in `apply_invoice_state()`:
   - `paid`: the same transaction again is a no-op; an amount that does not match (`requested_amount` + `amount_currency` when present, else `base_amount` in USD, tolerance 0.01) gets a note only; an order that is already paid by another payment, or is cancelled, refunded or in any status other than pending, on-hold or failed, gets a note only; otherwise the order is marked paid with `payment_complete(<tx_hash>)` and the note "Payvify payment confirmed: <pay_amount> <currency> on <network>. Transaction: <tx_hash>". An options-table lock stops two requests from completing the same order.
   - `expired`: a note "Payvify invoice expired without payment" (once), order unchanged.
   - `confirming` (current invoice): a pending order moves to on-hold with a note (`_payvify_on_hold`); if that invoice then expires, the order goes back to pending. `pending`: only the stored status changes.
   Every answer is a short JSON body with a 2xx, 4xx or 503 status; nothing redirects.
4. Status checks use `GET /api/v1/invoices/{id}` (no key) with the same rules: on the order received page (`template_redirect`, order key required, at most once per 15 s per order) and from WP-Cron every 10 minutes (`payvify_wc_poll_invoices`, scheduled on activation, cleared on deactivation, re-created on `init` if missing) for up to 20 orders from the last 48 hours, least recently checked first. Answers count only from the configured Payvify URL over HTTPS (plain http is accepted only for localhost and host.docker.internal).
5. Hold stock: WooCommerce's unpaid-order cleanup (`wc_cancel_unpaid_orders`, after the hold-stock minutes) asks the `woocommerce_cancel_unpaid_order` filter. `filter_cancel_unpaid_order()` keeps a Payvify order while its invoice is pending and not expired or is confirming, or a payment of another amount waits for review. Before letting an order go it asks Payvify once more (at most 5 orders per cleanup run). An order cancelled there is marked `_payvify_auto_cancelled`; the poll and the return page keep checking it within the 26-hour late-payment window, and a correct payment that still arrives moves it back to pending and then paid, with a note asking the merchant to check stock. Orders cancelled by a person only get a review note.
6. Blocks: `Payvify_WC_Blocks_Payment_Method` (registered on `woocommerce_blocks_payment_method_type_registration`) registers an inline script handle `payvify-blocks` that calls `wc.wcBlocksRegistry.registerPaymentMethod`. `FeaturesUtil::declare_compatibility` is called for `custom_order_tables` and `cart_checkout_blocks`.

The saved API key and webhook secret are never printed: the password fields render empty and an empty submission keeps the saved value. Logs (WooCommerce > Status > Logs, source `payvify`) pass through `Payvify_WC_Rules::redact()`.

## Testing

- Static checks: `node scripts/check-plugins.mjs woocommerce` (php -l with PHP 8.3 and 7.4 in Docker, the 22 pairs, the ABSPATH guard, no emoji or test-network wording).
- Unit harness (Docker, no WordPress needed): `node scripts/plugin-tests/wordpress/run-unit.mjs`.
- Real WordPress + WooCommerce + Easy Digital Downloads in Docker with the mock Payvify API: `node scripts/plugin-tests/wordpress/e2e.mjs` (see `scripts/plugin-tests/wordpress/README.md`).
- Node static checks of the generated module: `node --import tsx --test tests/plugin-woocommerce.test.ts tests/amount-correctness.test.ts`.

After changing the PHP file, run `node scripts/build-plugins.mjs` to refresh the zip, the manifest and `src/lib/woocommerce-plugin.ts`.
