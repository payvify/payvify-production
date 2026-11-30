# Payvify crypto payments for Magento 2

Payvify_Payment adds "Pay with crypto" to the Magento Open Source and Adobe
Commerce checkout (2.4.6 and newer, PHP 8.1 and newer). Customers pay in USDC,
USDT, EURC, Bitcoin, Litecoin, Dogecoin, Ethereum, POL, BNB, SOL or TRX, and
the payment goes straight to your own wallet. Payvify never holds the money.

Full guide: https://payvify.io/integrations/magento

## Install

Unzip payvify-magento2.zip in the Magento root folder (it creates
`app/code/Payvify/Payment`), then run:

```
bin/magento module:enable Payvify_Payment
bin/magento setup:upgrade
bin/magento setup:di:compile
bin/magento setup:static-content:deploy -f
bin/magento cache:flush
```

`setup:di:compile` and `setup:static-content:deploy` are needed in production
mode only. Magento's cron must run (`bin/magento cron:run` every minute): the
module checks waiting orders every 5 minutes.

## Configure

Stores > Configuration > Sales > Payment Methods > Payvify crypto payments:

- Enabled: Yes
- API key and Webhook secret: from your Payvify dashboard, Developers
- Coins offered: leave "Customer chooses" unless every order must use one coin
- Test connection: "Connected. Payvify accepted the API key."

The webhook address is shown on the same page and sent with every invoice, so
there is nothing to paste into Payvify.

## How an order is paid

1. The customer chooses Pay with crypto and places the order (Pending Payment).
2. The module creates a Payvify invoice in USD or EUR and opens the Payvify
   payment page, where the customer picks the coin and pays.
3. Payvify sends a signed webhook. The module checks the signature, the
   timestamp, the invoice and the amount, then invoices the order and moves it
   to Processing. A status check on return and from cron covers blocked webhooks.

Refunds are sent by you from your wallet; the module does not refund.

## Uninstall

```
bin/magento module:disable Payvify_Payment
bin/magento setup:upgrade
```

then delete `app/code/Payvify/Payment`. Orders keep their Payvify details.

License: MIT, Copyright (c) 2026 Payvify.
