# WordPress plugin tests (WooCommerce and Easy Digital Downloads)

Two layers, both in Docker (Docker Desktop must be running). Neither touches the Payvify database or payvify.io: the API is the mock in `scripts/plugin-mock-api/server.mjs`, and every key and secret is random test data.

## 1. Unit harness (fast, no WordPress)

```bash
node scripts/plugin-tests/wordpress/run-unit.mjs          # both plugins, PHP 8.3 and PHP 7.4
node scripts/plugin-tests/wordpress/run-unit.mjs wc       # WooCommerce only
PHP_IMAGES=php:8.3-cli node scripts/plugin-tests/wordpress/run-unit.mjs edd
```

`unit/lib.php` holds small stand-ins for WordPress (hooks, options, transients, cron, HTTP with queued fake answers, an options-table `$wpdb` for the order lock); `unit/wc-stubs.php` and `unit/edd-stubs.php` add WooCommerce and Easy Digital Downloads. The plugin files are loaded unchanged from `plugins/*/package/`.

Covered for both plugins: signature accepted and refused (missing, wrong, other secret, changed body, no work before the check), malformed JSON, stale and missing timestamps, invoice id mismatch and unknown orders, amount mismatch (note only, once), paid exactly once (the second webhook is a no-op), expired (note once), cancelled or refunded orders, orders already paid by another payment, USD and EUR (no other currency is converted: the gateway is hidden and checkout is refused), pair parsing, settings validation (bad values keep the saved ones, the saved key and secret never appear in the page HTML), the invoice request body and headers, reuse of an open invoice, replacement after expiry with the late payment still recognised, polling (at most 20 orders, 48 hours, only a trusted URL), the return-page check, Test connection, cron scheduling, the 1.x upgrade (WooCommerce) and the blocks registration (WooCommerce). Create answers: 201 and 200 alike, an answer for another order or shop refused, no "created" note for a handed-back invoice, a replacement request naming the old invoice (`metadata.replaces_invoice`), Payvify's expiry used for the two-minute reuse margin. WooCommerce only: the `woocommerce_cancel_unpaid_order` filter (open or confirming invoices kept, a last status check for at most 5 orders, the automatic cancellation marked), confirming puts the order on hold, and a late payment completes an order WooCommerce cancelled as unpaid.

## 2. Real WordPress (slow, about 5 minutes)

```bash
node scripts/plugin-tests/wordpress/e2e.mjs            # zips built from plugins/*/package inside the container
node scripts/plugin-tests/wordpress/e2e.mjs --zips     # install public/downloads/*.zip (run node scripts/build-plugins.mjs first)
node scripts/plugin-tests/wordpress/e2e.mjs --keep     # leave the site up: http://localhost:8081 (admin / admin-pass-123)
```

It starts the mock API on port 4101 and three containers on the network `pv-wp-net`: `pv-wp-db` (mariadb:11, or mysql:8.4 when mariadb cannot start; override with `PV_WP_DB_IMAGE`), `pv-wp-web` (wordpress:php8.3-apache on port 8081) and `pv-wp-cli` (wordpress:cli-php8.3 running as uid 33, the repository mounted read-only at /repo). WordPress, the latest WooCommerce and Easy Digital Downloads come from wordpress.org; the Payvify plugins are installed from their zips. WP-Cron is disabled in wp-config so the polling check runs only when the test asks for it. Everything is removed at the end (`docker rm -f`, `docker volume rm`, `docker network rm`) unless `--keep` is given.

The scenario (`e2e/cmd.php` runs inside WordPress through `wp eval-file`):

- WooCommerce: blocks registry and HPOS / blocks compatibility, the cron event, the Checkout block page source contains the `payvify-blocks` script, a real Store API checkout (add to cart, cart nonce, `POST /wc/store/v1/checkout`) redirects to the mock payment page, the invoice body (amount, USD, order id, webhook, return URL, metadata, customer choice), the mock pays and sends a signed webhook, the order is paid with the transaction hash and the note, the same webhook again changes nothing, tampered webhooks (signature 401, stale timestamp 400, invoice id 400, amount: note only), reuse of the open invoice, expiry note and a new invoice afterwards, polling with the webhook withheld (`deliver:false` + `wp cron event run`), the return-page check, a repeated request after a lost answer gets the same invoice back with 200 and an "already open" note, an invoice with under two minutes left is replaced (the new request names it), WooCommerce's own Hold stock cleanup (`wc_cancel_unpaid_orders` with the orders aged two hours) keeps an order whose invoice is open and cancels one whose invoice expired, a payment after that cancellation completes the order again, a confirming payment puts an order on hold, a EUR store, a GBP store hides the gateway, and with pretty permalinks both webhook addresses answer 200 without a redirect (401 unsigned, 405 for GET).
- Easy Digital Downloads: the first wp-admin visit (it creates the sessions table), a real checkout (add to cart, the block checkout form with the Payvify description, POST purchase, 302 to the mock payment page), the invoice body, paid once with the transaction id and note, the duplicate is a no-op, tampered webhooks, expiry note, polling and the return-page check.
- Admin screens (logged in over HTTP): both settings pages render the form, the webhook URL and Test connection without the saved key or secret; Test connection through admin-ajax answers Connected, refuses a forged nonce and is not available to visitors; saving an invalid WooCommerce API key shows the error and keeps the saved key and secret.
- The WooCommerce debug log has entries and never contains the key or the secret.

On a busy machine the Docker VM can restart and stop every container. The script notices (failed Docker calls or connections), throws that attempt away and starts again on fresh containers, up to 4 times (`PV_WP_ATTEMPTS`); only an uninterrupted attempt counts. The mock's output is written to `payvify-wp-e2e-mock.log` in the system temp folder.

Last run (2026-11-30, `--zips`, the published zips, `PV_WP_DB_IMAGE=mysql:8.4` because the local mariadb:11 image was corrupt): WordPress 7.1.5, WooCommerce 11.3.1, Easy Digital Downloads 3.7.3, PHP 8.3: 79 checks passed, 0 failed. Unit harness: WooCommerce 43 and Easy Digital Downloads 18 tests, all passing on PHP 8.3 and 7.4.
