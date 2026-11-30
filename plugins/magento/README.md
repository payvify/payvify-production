# Payvify for Magento 2 (Payvify_Payment) - maintainer notes

Not shipped in the zip. The zip (`public/downloads/payvify-magento2.zip`) is
built from `package/` by `node scripts/build-plugins.mjs`; its root holds
`app/code/Payvify/Payment/...`, so a merchant unzips it in the Magento root.

Supported: Magento Open Source and Adobe Commerce 2.4.6 to 2.4.8, PHP 8.1+.
Public guide: https://payvify.io/integrations/magento
(`src/lib/integrations/platforms/magento.ts`).

## How it works

| Step | Code |
|---|---|
| Customer places the order with "Pay with crypto" | Gateway facade `PayvifyPaymentFacade` (`Magento\Payment\Model\Method\Adapter`, etc/di.xml). Payment action "initialize" only: `Gateway/Command/InitializeCommand` leaves the order in Pending Payment and holds the order email back (`order_place_redirect_url` + `can_send_new_email_flag`). |
| Checkout sends the customer on | `view/frontend/web/js/view/payment/method-renderer/payvify-method.js`: `redirectAfterPlaceOrder: false`, `afterPlaceOrder` goes to `/payvify/redirect`. |
| Invoice created (or the open one reused) | `Controller/Redirect/Index` -> `Model/InvoiceCreator`: POST `/api/v1/invoices` (20 s, `X-Payvify-Key`, `User-Agent: Payvify-Magento/1.0.0`, no redirects followed). Body: amount, amount_currency, order_id (increment id), description, callback_url (`/payvify/webhook` of the order's store view), success_url (`/payvify/return?order=&token=`), metadata, and network/currency when one pair is configured. One request per order at a time (`OrderLock::runExclusive`, a MySQL named lock, no transaction around the call). An open invoice is reused while confirming or pending with more than 2 minutes left; before replacing a pending one the redirect asks Payvify (`PaymentUpdater::checkOrder`). A replacement request names the old invoice (`metadata.replaces_invoice`). 201 and 200 (Payvify hands back the invoice it holds open for the same request) are both accepted after `InvoiceRecords::answerMismatch` confirms the answer is for this order and shop; an invoice the order already has is not recorded again and gets no comment. A failed first attempt cancels the order and restores the cart only if the order still has no invoice when read again. |
| Pending Payment Order Lifetime | Magento's cron `sales_clean_orders` (`CleanExpiredOrders`) cancels orders left in Pending Payment. `Plugin/CleanExpiredOrdersPlugin` and `Plugin/OrderCancelPlugin` (etc/di.xml) let `Model/PendingOrderGuard` keep a Payvify order open while an invoice is confirming or the latest one is pending and not expired; every other cancellation is unchanged. |
| Amount and currency | `Model/InvoiceAmount` (pure): order currency USD/EUR as is; else base currency USD/EUR (base total); else base total x Magento rate to USD (or EUR). Source and rate are stored with the invoice; the paid amount is checked the same way. No rate: hidden at checkout (`Observer/PaymentMethodAvailability`) and an admin notice (`Model/System/Message/ConfigurationNotice`). |
| Webhook | `Controller/Webhook/Index` (POST, CSRF-aware) -> `Model/WebhookProcessor`: signature first against every configured secret (store views can have their own Payvify store), then JSON, 15-minute timestamp window, order by increment id, the invoice must be one stored on that order (400 otherwise), and the order's store view must own the secret that signed it. |
| Status rules | `Model/WebhookValidator` (pure): paid -> amount check (requested_amount + amount_currency, else base_amount in USD, 1 cent tolerance) -> mark paid once / note mismatch / note review (canceled, closed, on hold) / paid elsewhere (second payment). Expired -> one note, order keeps waiting. Pending/confirming -> recorded. Each note is added once per invoice. |
| Mark paid | `Model/PaymentUpdater` under `Model/OrderLock` (transaction + `SELECT ... FOR UPDATE` on the order row, fresh reload): InvoiceService invoice, offline capture, closed capture transaction with the tx hash, state Processing, history comment "Payvify payment confirmed: ...", then order and invoice emails after the commit. |
| Return and polling | `Controller/Return/Index` checks the status (GET, no key) then goes to the success page, back to the payment page, or a new invoice after expiry. `Cron/PollPending` every 5 minutes: orders in Pending Payment/New with a Payvify invoice from the last 48 hours, 20 per run, round-robin cursor in the flag table. GET answers are used only from the configured https Payvify URL (plain http only for localhost, 127.0.0.1 or host.docker.internal). |
| Storage | Order payment `additional_information`: `payvify_invoices` (one JSON string: every invoice of the order with amount, currency, source, rate, status, tx), `payvify_invoice_id`, `payvify_status`, `payvify_tx_hash`, `payvify_network`, `payvify_currency`, `payvify_pay_amount`. Values stay scalar so Magento's REST API keeps working. No tables or columns are added. |
| Settings | `etc/adminhtml/system.xml`, read through `Model/Config`. Key and secret: obscure fields, format-checked, stored encrypted (`Model/Config/Backend/ApiKey` and `WebhookSecret` extend Magento's Encrypted backend; config.xml declares them encrypted so ScopeConfig decrypts) and marked sensitive (kept out of `app:config:dump`). Test connection: `Controller/Adminhtml/System/TestConnection` (ACL `Payvify_Payment::config`, form key). |
| Logs | `var/log/payvify.log` (`Model/Logger`): warnings and errors always, debug only with Debug log on; anything that looks like a key, secret or signature is replaced before writing. |

A row lock is used instead of Magento's lock manager on purpose: cron holds a
lock-manager lock while a job runs, and the database lock backend allows one
lock per connection.

## Tests

```
node scripts/check-plugins.mjs magento                  # php -l on 8.3 and 8.1, the 22 pairs, guards, wording
node scripts/plugin-tests/magento/run.mjs               # unit tests on PHP 8.3 and 8.1 (Docker)
node scripts/plugin-tests/magento/run.mjs --e2e         # plus the scenario against the mock API (ports 4104, 4114)
node scripts/plugin-tests/magento/run.mjs --php 8.4-alpine   # PHP 8.4 (php:8.4-cli-alpine)
```

There is no runtime Magento in these tests (a Magento container is too heavy
for the test machine). The unit tests run the module's real classes over small
stand-ins for the Magento classes they use; `scripts/plugin-tests/magento/README.md`
lists what that does and does not prove. Before a release, install the zip on a
Magento 2.4 store and make a $1 USDC payment on Base or Solana (payvify.io has
no test network).

## Releasing a change

1. Edit `package/app/code/Payvify/Payment`, bump the version in
   `plugin.json`, `package/.../composer.json` and `Model/Config::MODULE_VERSION`
   (a unit test checks they agree), and add a changelog line to `plugin.json`.
2. Run the three test commands above.
3. Run `node scripts/build-plugins.mjs` (writes the zip and the manifest).
