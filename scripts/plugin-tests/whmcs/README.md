# WHMCS module tests

WHMCS needs a licence, so it does not run here. Instead the real module code runs against small
stand-ins for WHMCS and Payvify. Docker Desktop must be running; images `php:8.3-cli` and
`php:7.4-cli`.

## 1. Static checks

    node scripts/check-plugins.mjs whmcs

`php -l` on every PHP file with PHP 8.3 and 7.4 (the module's minimum), all 22 network and coin pairs
present, the guard in every PHP file, no emoji, no testnet wording.

## 2. Unit harness (57 tests, PHP 8.3 and 7.4)

    node scripts/plugin-tests/whmcs/run-unit.mjs            # every test, both PHP versions
    node scripts/plugin-tests/whmcs/run-unit.mjs webhook    # only tests whose name contains "webhook"
    PHP_IMAGES=php:8.3-cli node scripts/plugin-tests/whmcs/run-unit.mjs

- `unit/stubs.php`: `getGatewayVariables`, `checkCbInvoiceID` and `checkCbTransID` (they throw
  `HarnessExit` where WHMCS stops the script), `logTransaction`, `logActivity`, `logModuleCall`,
  `addInvoicePayment`, `localAPI('GetInvoice')`, `add_hook`, `WHMCS\Config\Setting`,
  `WHMCS\Exception\Module\InvalidConfiguration` and an in-memory `WHMCS\Database\Capsule`
  (where, whereIn, orderBy, limit, first, get, value, count, sum, insert, insertGetId, update,
  delete, schema hasTable/create). Set `PAYVIFY_HARNESS_DB=<file>` to keep the store in a JSON file.
- `unit/fake-payvify.php`: a fake API on PHP's built-in server inside the container (create, status,
  401/403, errors, dropped fields, redirects), so the real curl client runs.
- `unit/stop-child.php`: a child process that stops inside `addInvoicePayment`, for the shutdown test.
- `unit/run.php` runs `unit/tests.php`. Any PHP notice, warning or deprecation fails a test, and after
  every test the harness checks that neither the API key nor the webhook secret reached a log or an
  outbound request body.

Covered: settings validation, the 22 pairs and pair parsing, signature accept and reject, stale and
future timestamps, invoice id mismatch, amount mismatch (note only), paid recorded exactly once (a
second webhook is a no-op), expired note, EUR and converted currencies (GBP to USD, EUR fallback, no
rate), the pay.php reuse rules (same balance, expired, changed balance, confirming, paid while the
webhook was blocked), API errors, the return page, the cron poll (limits, windows, failures,
redirects, invoices paid another way), Test connection, the admin panel, the checkout filter, debug
logging, the early webhook answer and the shutdown release.

## 3. End to end with the mock API (33 checks)

    node scripts/plugin-tests/whmcs/e2e/run-e2e.mjs         # KEEP=1 keeps the container and state

Starts `scripts/plugin-mock-api/server.mjs` on port 4105 and a `pv-wh-web` container
(`php:8.3-cli`, `127.0.0.1:8085`) serving the package plus a fake WHMCS root (`e2e/whmcs-root`:
`init.php`, `viewinvoice.php`, `crons/cron.php`) with the stubs on a JSON-file store. It drives the real
entry files: the invoice page form, `pay.php` (303 to the payment page, reuse), signed webhooks from
the mock (paid, repeated, tampered signature / timestamp / invoice id / amount, expired), the cron hook
with webhooks withheld, the return page, and a GET on the webhook (405). The container, the mock
process and the state folder are removed at the end.
