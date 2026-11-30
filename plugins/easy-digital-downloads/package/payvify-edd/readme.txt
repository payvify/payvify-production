=== Payvify for Easy Digital Downloads ===
Contributors: payvify
Tags: crypto, payments, usdc, bitcoin, easy digital downloads
Requires at least: 6.0
Tested up to: 7.1
Requires PHP: 7.4
Stable tag: 1.0.0
License: MIT
License URI: https://opensource.org/licenses/MIT

Accept crypto payments in Easy Digital Downloads. Customers pay straight into your own wallet; orders are completed automatically.

== Description ==

Payvify for Easy Digital Downloads adds a "Pay with crypto" gateway. When a customer clicks Purchase, the plugin records a pending order, creates a Payvify invoice for its total and sends the customer to the Payvify payment page. The customer pays from their own wallet, the money goes straight to the payout address you set in Payvify, and the order is completed (and the download delivered) as soon as Payvify confirms the payment.

Payvify is non-custodial: it never holds your money or your customers' money.

What you get:

* Every network and coin pair Payvify supports: USDC, USDT, EURC and ETH on Base; USDC, USDT and POL on Polygon; USDC, USDT and ETH on Arbitrum One; USDC, USDT and BNB on BNB Smart Chain; USDC, USDT, EURC and SOL on Solana; Bitcoin; Litecoin; Dogecoin; USDT and TRX on TRON.
* By default the customer picks the coin on the Payvify payment page, among the coins you have a payout address for that are not paused. You can also require one coin for every order.
* Stores priced in US dollars (USD) or euros (EUR).
* Payment messages (webhooks) are checked for their signature, their timestamp, the invoice and the amount before an order changes.
* If a firewall blocks the webhook, orders are still completed: the plugin asks Payvify for the status when the customer returns and every 10 minutes for orders from the last 48 hours.
* Orders paid with the wrong amount, or paid after they were refunded or revoked, are never completed automatically; they get a note for you to review.

Fees: Payvify charges the platform fee shown in your Payvify dashboard on each payment. There is no monthly fee for the plugin.

== Installation ==

1. Create a Payvify account at https://payvify.io and add a store.
2. In the Payvify dashboard, open Payment methods and add a payout address for each coin you want to accept.
3. In the Payvify dashboard, open Developers. Click Reveal key and copy the API key (it starts with pvf_live_). Click Reveal webhook secret and copy it (it starts with whsec_).
4. In WordPress, go to Plugins > Add New Plugin > Upload Plugin, choose payvify-easy-digital-downloads.zip, click Install Now, then Activate.
5. Go to Downloads > Settings > Payments > Payvify. Paste the API key and the webhook secret, choose the coins to offer and click Save Changes.
6. Click Test connection. You should see "Connected. Payvify accepted the API key."
7. Go to Downloads > Settings > Payments > General, tick Payvify under Active Gateways and click Save Changes.
8. Buy one of your own downloads for $1 and pay it with USDC on Base or Solana from your own wallet. The order should change to Completed within a minute or two.

Payvify has no test network, and the Easy Digital Downloads test mode does not change that: every Payvify payment is a real payment.

== Frequently Asked Questions ==

= Where do I find the API key and the webhook secret? =

In your Payvify dashboard under Developers. Each store has its own key and secret.

= Do I have to paste a webhook URL into Payvify? =

No. The plugin sends its own webhook URL with every invoice. The URL is shown in the settings so you can allow it in a firewall or Cloudflare rule.

= My store is priced in another currency. Can I use Payvify? =

Not with this plugin. Payvify invoices are in US dollars or euros, and Easy Digital Downloads has no exchange rates of its own, so the gateway is hidden at checkout when the store currency is anything else.

= How do refunds work? =

You send refunds yourself from your own wallet. Payvify does not hold the money, so it cannot refund for you.

= What if a customer pays too little? =

An underpaid invoice is never marked paid: it stays open and then expires, and the order stays pending.

= The order stays "Pending" after the customer paid. =

Check that your firewall or Cloudflare allows POST requests from Payvify to the webhook URL shown in the settings, and that WP-Cron runs on your site. Turn on the debug log and look under Downloads > Tools > Debug Log; errors are listed under Downloads > Tools > Logs > Payment Errors.

== Changelog ==

= 1.0.0 =
* First release: Payvify gateway for Easy Digital Downloads 3 with every network and coin pair Payvify supports and the customer-choice default.
* USD and EUR stores.
* Signed webhooks, a return-page check and a status check every 10 minutes.
* Review notes instead of automatic changes for wrong amounts and orders that are no longer pending.
* Test connection button and debug log.
