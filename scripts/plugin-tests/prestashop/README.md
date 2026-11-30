# Tests for the Payvify PrestaShop module

Nothing here touches payvify.io or the project database. Docker Desktop must be running.

## 1. Static checks

```
node scripts/check-plugins.mjs prestashop
```

`php -l` on every PHP file with PHP 8.3 and PHP 7.2 (the module's minimum), the 22
network/coin pairs, the direct-access guard in every PHP file (`_PS_VERSION_` check, or the
PrestaShop `index.php` redirect), no emoji and no test-network wording.

## 2. Unit harness (plain PHP, no PrestaShop)

```
node scripts/plugin-tests/prestashop/unit/run-unit.mjs
```

Runs `unit/run.php` in `php:8.3-cli` and `php:7.2-cli`. `unit/stubs.php` replaces the few
PrestaShop classes the module classes use (Configuration, Order, OrderState, Currency,
Message, Db, Validate) and `PayvifyMemoryStore` replaces the database table with the same
contract as `PayvifyOrderStore`. The API is a scripted transport.

Covered: signature accepted and refused (wrong secret, tampered body, missing header, no
prefix), stale and missing timestamps, wrong method, malformed JSON, invoice id of another
order, unknown order, amount mismatch (note only, order unchanged, no duplicate notes),
tampered `base_amount`, 0.01 tolerance, EUR and converted (GBP) invoices, edited orders,
paid exactly once (second webhook and later status checks are no-ops), split orders,
failed status change rolled back for a retry, cancelled orders, orders paid by hand, double
payments, expired and pending/confirming, late settlement after expiry, currency
conversion and rates, rounding, the 22 pairs, settings validation (key, secret, URL,
coins, titles), the invoice request body and headers, reuse of an open invoice, status
check before replacing an expired invoice, API failures logged with status and error,
unsafe payment URLs, polling (authoritative only over https or a local test host, 48 hour
window, minimum interval), test connection mapping, log masking, internal notes.

## 3. End to end on PrestaShop 8.2 (Docker)

Containers `pv-ps-web` (http://localhost:8082, back office `/admin-pv`) and `pv-ps-db`,
network `pv-ps-net`. The mock Payvify API (`scripts/plugin-mock-api/server.mjs`) runs on
the host on port 4102; the shop reaches it as `http://host.docker.internal:4102`, and the
mock sends webhooks to the shop's own callback URL (`http://localhost:8082/...`).

```
node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs --up                 # once: create and install PrestaShop (about 5 minutes)
node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs                      # module from plugins/prestashop/package
node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs --zip public/downloads/payvify-prestashop.zip
node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs --reinstall --zip public/downloads/payvify-prestashop.zip
node scripts/plugin-tests/prestashop/e2e/run-e2e.mjs --down               # remove containers, network and volumes
```

Order I covers the API's 200 answer: the module's row is deleted (a lost answer), the pay link sends the same request and stores the invoice Payvify hands back once, noted as already open; then an invoice with under two minutes left is replaced by a new one whose request names it (`metadata.replaces_invoice`). Last run (2026-11-30, `--zip public/downloads/payvify-prestashop.zip`, `PV_PS_DB_IMAGE=mariadb:11-ubi9`): PrestaShop 8.2.9, 77/77.

`--reinstall` first uninstalls the module with the console and checks that the settings
(key and secret included) are removed while the tables and the order status are kept,
then installs again from the given source and checks the status is reused and the fresh
defaults apply. Other versions: set `PV_PS_WEB`, `PV_PS_PORT`, `PV_PS_IMAGE` and
`PV_PS_DB_NAME` (for example `pv-ps-web9`, `8092`, `prestashop/prestashop:9.0-apache`,
`prestashop9`) for both `--up` and the run.

If the local `mariadb:11` image is damaged (on the machine this was written on, its base
layer had empty binaries and every start failed with "exec format error"), use another
MariaDB 11 build: `PV_PS_DB_IMAGE=mariadb:11-ubi9 node .../run-e2e.mjs --up`.

The run installs the module with `php bin/console prestashop:module install payvify`,
configures it with random test keys, then drives the real shop over HTTP: customer login,
add to cart, the Payvify payment step, the webhook, the return page, the cron URL and the
back-office settings page. `e2e/driver.php` (copied into the container) prepares carts,
reads orders and renders hooks from the command line.

Scenario (77 checks with `--reinstall`, 72 without): uninstall and reinstall; install state
(status, hooks, tables, defaults); test connection (valid, refused key); the real checkout
(address and delivery steps, then "Pay with crypto" on the payment step, posting to the
module); USD order with the documented invoice request, reuse of the open
invoice, paid by webhook (status, transaction id, note, internal note), second webhook a
no-op, return page and confirmation; tampered webhooks (signature 401, stale timestamp 400,
foreign invoice 400, wrong amount 200 with a review note), GET 405, missing signature 401,
malformed JSON 400, missing timestamp 400, no cookie and no redirect; EUR order, expiry note
once, a new invoice after expiry, paid; GBP order converted to USD with the shop's rates and
found by the cron URL without any webhook; wrong cron token 403; webhook during
maintenance mode; payment for a cancelled order; a fixed coin; Payvify refusing the
invoice (customer error page, admin log, "Choose another payment method" cancels the order
and restores the cart); back office (settings page content, secrets never printed, format
errors, empty password fields keep the saved key, token required, Test connection button);
order page panel; no secret in any log line.
