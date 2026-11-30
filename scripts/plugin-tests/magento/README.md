# Tests of the Payvify Magento 2 module

```
node scripts/plugin-tests/magento/run.mjs            # unit tests on php:8.3-cli and php:8.1-cli
node scripts/plugin-tests/magento/run.mjs --e2e      # plus the scenario against the mock API
node scripts/plugin-tests/magento/run.mjs --php 8.4-alpine   # one PHP version (php:8.4-cli-alpine)
```

`--php 8.3` uses `php:8.3-cli`; `--php 8.4-alpine` uses `php:8.4-cli-alpine` (the
Debian `php:8.4-cli` image pulled on the test machine had an empty libcurl file).
Each run also does `php -l` on every module file with that PHP version.

Needs Docker Desktop (or `DOCKER_BIN`). The module folder is mounted read-only.
Nothing here touches a database or the real Payvify API. Also run
`node scripts/check-plugins.mjs magento` (php -l, the 22 pairs, guards, wording).

## Unit tests (`unit/`)

- `stubs.php`, `stubs-extra.php`: stand-ins for the Magento 2.4 classes the
  module uses, with the signatures it calls and the behaviour it relies on:
  `Order::canInvoice()`, `Invoice::register()` with an offline capture, payment
  transactions, `DB\Transaction` and the order resource over a fake database
  that rolls back like a real transaction and always reloads fresh objects, the
  Magento curl client (same status-line handling), scope config, store manager,
  encryptor, senders, session, result objects.
- `bootstrap.php`: autoloads the module and wires its real classes together
  (`TestKit`), as Magento's object manager would. Any PHP notice or deprecation
  fails the test.
- `test-pure.php`: Rails (22 pairs, parsing), SettingsValidator (key and secret
  formats, Payvify URL, plain text), InvoiceAmount (USD/EUR, base currency,
  conversion with a Magento rate, rounding, expected total), InvoiceRecords,
  WebhookValidator (signature accept/reject, timestamps, payload, amount check,
  every status decision, note texts).
- `test-flow.php`: the module's classes end to end: settings and decryption,
  the invoice request body and headers, reuse of an open invoice, API errors,
  currency conversion, the webhook (signature, malformed JSON, stale timestamp,
  unknown order, invoice id mismatch, paid exactly once with a second webhook as
  a no-op, amount mismatch noted once, EUR, expired noted once, canceled order,
  late payment of an older invoice, second payment, store view secrets, same
  order number in two store views, rollback and 500 on a database error, large
  body), the status check, cron (20 per run, round-robin), the redirect and
  return controllers, the availability observer, the admin notice, the logger,
  the client, the order token, the admin Test connection, the configuration
  backend models, the initialize command, the blocks and the checkout config.
- `test-files.php`: every XML file is well formed; config.xml defaults; di.xml,
  system.xml, events, cron, routes and ACL point at classes and methods that
  exist; the layout, JS components and template point at each other; every PHP
  file has the namespace of its folder, one class named after the file, strict
  types, the license header, and no ObjectManager, superglobals, output, exit,
  eval, raw curl or PHP serialization; every Magento class the module names is
  on a reviewed list of Magento 2.4.6 to 2.4.8 classes; the translation file
  covers every literal phrase, label and comment.

## E2E scenario (`e2e/`, with `--e2e`)

`run.mjs` starts `scripts/plugin-mock-api/server.mjs` on port 4104 with a key and
secret made up for the run, and a container `pv-mg-php` (php:8.3-cli) that
serves `e2e/router.php` on port 4114: the module's real webhook controller over
a fake database shared through a file. `e2e/scenario.php` then, inside the
container, creates invoices through the module with real HTTP to the mock,
pays and expires them there, and checks the orders: invoice shape and
metadata, reuse, paid webhook and duplicate, tampered webhooks (signature,
stale timestamp, invoice id, amount), expiry then retry, a blocked webhook found
by the cron check, an EUR order, a converted GBP order, a single coin, a request
body over 1 KB (no 100 Continue), Test connection. The container is removed at
the end.

## What this does not prove

The stand-ins encode our reading of Magento's APIs; they cannot show that real
Magento behaves the same way (for example the order state handler, the email
templates, the checkout's Knockout rendering, `setup:di:compile`). Before a
release, install the zip on a Magento 2.4 store (`bin/magento module:enable
Payvify_Payment && bin/magento setup:upgrade && bin/magento setup:di:compile`),
then place an order and pay about $1 in USDC on Base or Solana. payvify.io has
no test network.
