=== Payvify for WooCommerce ===
Contributors: payvify
Tags: crypto, payments, usdc, bitcoin, payment gateway
Requires at least: 6.0
Tested up to: 7.1
Requires PHP: 7.4
WC requires at least: 7.0
WC tested up to: 11.3
Stable tag: 2.0.0
License: MIT
License URI: https://opensource.org/licenses/MIT

Accept crypto payments in WooCommerce. Customers pay straight into your own wallet; orders are marked paid automatically.

== Description ==

Payvify for WooCommerce adds a "Pay with crypto" payment method to your checkout. When a customer places an order, the plugin creates a Payvify invoice for the order total and sends the customer to the Payvify payment page. The customer pays from their own wallet, the money goes straight to the payout address you set in Payvify, and the order is marked paid as soon as Payvify confirms the payment.

Payvify is non-custodial: it never holds your money or your customers' money.

What you get:

* Every network and coin pair Payvify supports: USDC, USDT and EURC on Base; ETH on Base; USDC, USDT and POL on Polygon; USDC, USDT and ETH on Arbitrum One; USDC, USDT and BNB on BNB Smart Chain; USDC, USDT, EURC and SOL on Solana; Bitcoin; Litecoin; Dogecoin; USDT and TRX on TRON.
* By default the customer picks the coin on the Payvify payment page, among the coins you have a payout address for that are not paused. You can also require one coin for every order.
* Stores priced in US dollars (USD) or euros (EUR).
* Works with the classic checkout and with the Cart and Checkout blocks, and with High-Performance Order Storage.
* Payment messages (webhooks) are checked for their signature, their timestamp, the invoice and the amount before an order changes.
* If a firewall blocks the webhook, orders are still confirmed: the plugin asks Payvify for the status when the customer returns to your store and every 10 minutes for orders from the last 48 hours.
* Orders paid with the wrong amount, or paid after you cancelled or refunded them, are never marked paid automatically; they get an order note for you to review.
* WooCommerce does not cancel an unpaid order (Hold stock) while its crypto payment can still arrive: while the Payvify invoice is open, and while a payment waits for network confirmations (the order is then On hold). If a payment still arrives after WooCommerce cancelled the order as unpaid, the order is marked paid again with a note to check your stock.

Fees: Payvify charges the platform fee shown in your Payvify dashboard on each payment. There is no monthly fee for the plugin.

== Installation ==

1. Create a Payvify account at https://payvify.io and add a store.
2. In the Payvify dashboard, open Payment methods and add a payout address for each coin you want to accept.
3. In the Payvify dashboard, open Developers. Click Reveal key and copy the API key (it starts with pvf_live_). Click Reveal webhook secret and copy it (it starts with whsec_).
4. In WordPress, go to Plugins > Add New Plugin > Upload Plugin, choose payvify-woocommerce.zip, click Install Now, then Activate.
5. Go to WooCommerce > Settings > Payments and open Payvify (or click Settings under the plugin on the Plugins screen).
6. Tick Enabled, paste the API key and the webhook secret, choose the coins to offer and click Save changes.
7. Click Test connection. You should see "Connected. Payvify accepted the API key."
8. Place a real order of $1 and pay it with USDC on Base or Solana from your own wallet. Within a minute or two the order should change to Processing (or Completed for virtual products).

Payvify has no test network: the honest way to try the whole flow is a small real payment.

== Frequently Asked Questions ==

= Where do I find the API key and the webhook secret? =

In your Payvify dashboard under Developers. Each store has its own key and secret.

= Do I have to paste a webhook URL into Payvify? =

No. The plugin sends its own webhook URL with every invoice. The URL is shown in the settings so you can allow it in a firewall or Cloudflare rule.

= My store is priced in pounds (or another currency). Can I use Payvify? =

Not with this plugin. Payvify invoices are in US dollars or euros, and WooCommerce has no exchange rates of its own, so the payment method is hidden at checkout when the store currency is anything else.

= How do refunds work? =

You send refunds yourself from your own wallet. Payvify does not hold the money, so it cannot refund for you.

= What if a customer pays too little? =

An underpaid invoice is never marked paid: it stays open and then expires, and the order stays awaiting payment.

= The order stays "Pending payment" after the customer paid. =

Check that your firewall or Cloudflare allows POST requests from Payvify to the webhook URL shown in the settings, and that WP-Cron runs on your site (the plugin checks open orders every 10 minutes). Turn on the debug log and look under WooCommerce > Status > Logs, source "payvify".

== Changelog ==

= 2.0.0 =
* Every network and coin pair Payvify supports; by default the customer chooses the coin on the Payvify payment page.
* Stores priced in euros now work as well as stores priced in US dollars.
* Cart and Checkout blocks support; High-Performance Order Storage support.
* Orders are also confirmed when the customer returns and by a check every 10 minutes.
* An invoice that can still be paid is reused instead of creating a second one; one with less than two minutes left is replaced so the customer gets a full payment window.
* WooCommerce's Hold stock timer no longer cancels an order whose crypto payment can still arrive; a payment confirming puts the order On hold.
* Stricter webhook checks (signature, timestamp, invoice, amount) and review notes instead of automatic changes for wrong amounts or cancelled orders.
* Test connection button and debug log. The saved API key and webhook secret are no longer printed in the settings page.
* Settings, the gateway id and the webhook address of version 1.x carry over.

= 1.2.0 =
* USD stores only; webhook timestamp, amount and order status checks.

== Upgrade Notice ==

= 2.0.0 =
Adds every Payvify coin, euro stores, block checkout support and automatic status checks. Your settings carry over.
