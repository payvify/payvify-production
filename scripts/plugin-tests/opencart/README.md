# Tests for the Payvify OpenCart extension

Three layers, all safe to run on a developer machine: nothing here touches the Payvify
database, payvify.io or any external service except GitHub (the OpenCart release zip,
downloaded while building the Docker image). Docker Desktop must be running.

## 1. Static checks (php -l on PHP 8.3 and 8.0, the 22 pairs, guards, no emoji)

```
node scripts/check-plugins.mjs opencart
```

## 2. PHP unit harness (about 10 seconds)

```
node scripts/plugin-tests/opencart/run-unit.mjs              # php:8.3-cli and php:8.0-cli
node scripts/plugin-tests/opencart/run-unit.mjs php:8.4-cli  # any other image
```

`unit/run.php` loads the real extension files from `plugins/opencart/package` with small
stand-ins for the OpenCart classes they use (`unit/stubs.php`, SQLite in memory for the
database) and a fake Payvify API (`unit/fake-payvify.php` on PHP's built-in server, so the real
cURL code runs). Any PHP notice, warning or deprecation fails the run, because OpenCart turns
them into a redirect to its error page. It covers: signature accept and reject, stale and
missing timestamps, invoice id mismatch, amount mismatch (note only, once), paid exactly once,
expired (note once), EUR with and without the EUR amount, cancelled orders, duplicate payments,
a database failure during a webhook (500, retried), currency conversion and the stored rate,
the 22 pairs, settings validation, invoice reuse and replacement, the return page, the checks
(token, 20 per run, 48 hours, throttle, OpenCart cron call), Test connection, install and
uninstall, the order tab, and that no secret reaches a page or a log.

## 3. Real OpenCart in Docker (about 2 minutes per version, plus the first image build)

```
node scripts/plugin-tests/opencart/e2e/run.mjs --version 4.0.2.3
node scripts/plugin-tests/opencart/e2e/run.mjs --version 4.1.0.4
node scripts/plugin-tests/opencart/e2e/run.mjs --version 4.0.2.3 --zip public/downloads/payvify.ocmod.zip   # the shipped file
```

Options: `--keep` leaves the containers running and prints the throwaway admin login
(http://localhost:8083/admin/, user `admin`), `--rebuild` rebuilds
the image, `--db-image` picks the database image (default `mariadb:11-ubi9`, MariaDB 11.8; the
plain `mariadb:11` tag was a broken pull on the machine this was written on).

What it does: builds `pv-oc-web:<version>` (php:8.2-apache, gd, zip, mysqli, pdo_mysql, the
official release zip), starts `pv-oc-db` and `pv-oc-web` on network `pv-oc-net` (web port
8083), installs OpenCart with `install/cli_install.php`, and starts the mock Payvify API from
`scripts/plugin-mock-api/server.mjs` on port 4103 with a random key and secret. Then, over
HTTP like a browser:

- admin: log in, upload `payvify.ocmod.zip` in Extensions > Installer, install it, install
  the payment method, refuse invalid settings, save valid ones, Test connection (valid and
  wrong key), check the page never prints the key or secret;
- order 1: guest checkout (iPhone, flat shipping), Payvify offered, confirm, invoice amount,
  currency, callback and metadata checked in the mock, second click reuses the invoice,
  `/__mock/pay` delivers the webhook, order Processing with the transaction id and note,
  repeated webhook is a no-op, tampered webhooks (signature 401, stale timestamp 400,
  invoice id 400), return page goes to checkout/success;
- order 2: signed webhook with a wrong amount is only noted;
- order 3: paid without a webhook, the check URL finds it (and refuses a wrong token);
- order 4: paid without a webhook, OpenCart's own `cron/cron` runs the hourly check;
- order 5: expired webhook adds a note, return page goes to the cart, the customer pays again,
  and a cart changed afterwards is never charged on the old order;
- order 6 in EUR (sent as EUR, paid) and order 7 in GBP (converted to USD with OpenCart's
  rate, rate in the history, paid);
- the Payvify tab on the admin order page, no PHP notices from the extension in any log,
  no secret in any log, and uninstall keeps the invoice records.

The containers and the network are removed at the end (unless `--keep`). The images stay for
quicker re-runs; remove them with `docker rmi pv-oc-web:4.0.2.3 pv-oc-web:4.1.0.4`.

## Create answers (200 and 201)

The unit fake API and the mock answer like Payvify: 201 for a new invoice, 200 with the same invoice when the whole request is repeated for an order whose invoice is open. The unit tests cover a repeated confirm after a lost answer, a 200 for an invoice the order already has (no second row, no note), an answer for another order or shop (refused), the two-minute reuse margin with Payvify's expiry, the status check before a replacement, and the derived return key. The e2e order 8 covers the lost answer and the replacement on real OpenCart. Last run (2026-11-30, `--zip public/downloads/payvify.ocmod.zip`): 54/54 on 4.0.2.3 and on 4.1.0.4; unit 46/46 on PHP 8.3 and 8.0.
