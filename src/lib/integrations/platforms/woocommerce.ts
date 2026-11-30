import type { IntegrationPageEntry } from "../types";

/**
 * The Payvify plugin for WooCommerce (2.0.0). The page lives at /docs/woocommerce
 * (canonicalPath), which existing guides and search results already point to.
 * The download card reads version, size and SHA-256 from the plugin manifest
 * (plugins/woocommerce/plugin.json, built by scripts/build-plugins.mjs).
 */
const entry: IntegrationPageEntry = {
  slug: "woocommerce",
  name: "WooCommerce",
  category: "ecommerce",
  method: "plugin",
  metaTitle: "WooCommerce Crypto Payment Plugin",
  metaDescription:
    "Free WooCommerce plugin for USDC, USDT, Bitcoin, Ethereum, Solana and more, paid into your own wallet. Works with block checkout and marks orders paid.",
  heroTitle: "Crypto payments for WooCommerce",
  heroSubtitle:
    "Install the free Payvify plugin, paste two keys, and your customers can pay with USDC, USDT, EURC, Bitcoin, Ethereum, Solana, Litecoin, Dogecoin, TRON, POL or BNB. Every payment goes straight to your own wallet.",
  summary:
    "You add a \"Pay with crypto\" payment method to your WooCommerce checkout, both the classic checkout and the Checkout block. When a customer chooses it, the order waits as \"Pending payment\" while the customer pays on the Payvify payment page. As soon as the payment is confirmed on the network, the order moves to \"Processing\" (or \"Completed\") by itself, with the transaction hash on the order.",
  bestFor: [
    "Shops already running WooCommerce, with the classic checkout or the Cart and Checkout blocks",
    "Stores priced in US dollars or euros that want stablecoin payments (USDC, USDT, EURC) without a card processor",
    "Shops selling abroad to customers who already hold crypto",
    "Owners who want payouts straight to their own wallet, with no balance held by a payment company",
  ],
  requirements: [
    "WordPress 6.0 or newer and WooCommerce 7.0 or newer (checked with WordPress 7.1 and WooCommerce 11.3)",
    "PHP 7.4 or newer (PHP 8.x works)",
    "Store currency set to US dollar (USD) or euro (EUR) under WooCommerce > Settings > General",
    "HTTPS on your shop, so Payvify can send payment confirmations to it",
    "A Payvify account with a store and a payout address for each coin you want to accept",
  ],
  timeMinutes: 15,
  difficulty: "Beginner",
  pluginSlug: "woocommerce",
  steps: [
    {
      title: "Create your Payvify account and store",
      body:
        "Go to payvify.io and create a free account. Sign-up creates your first store: name it after your shop in Initial Store Name (Optional).\n\nThe store is what your WooCommerce shop connects to. Each store has its own API key, webhook secret and payout addresses, so give every shop its own store: add more under Developer & Stores on the dashboard home page.",
      check: "You should see your new store in the Payvify dashboard.",
    },
    {
      title: "Add payout addresses for the coins you want",
      body:
        "On the dashboard home page, find Payment methods. Click Add a payout address next to each network you want to accept, paste an address from a wallet you control and save. For example:\n\n- a Solana address for USDC on Solana (the `0x` address you gave at sign-up already covers USDC on Base)\n- a Bitcoin address for BTC\n- a TRON address for USDT on TRON\n\nPayments go straight to these addresses. Only coins that have an address are offered to your customers.",
      check: "You should see each network you added marked Active in Payment methods on the dashboard home page.",
    },
    {
      title: "Copy your API key and webhook secret",
      body:
        "Open Dashboard > Developers. Click Reveal key and copy the API key, which starts with `pvf_live_`. Then click Reveal webhook secret and copy it; it starts with `whsec_`.\n\nTreat both like passwords: with the key anyone can create invoices for your store, and with the secret anyone could fake a payment confirmation.",
      check: "You should have two values: one starting with pvf_live_ and one starting with whsec_.",
    },
    {
      title: "Download the plugin",
      body:
        "Download `payvify-woocommerce.zip` from this page. Do not unzip it: WordPress installs the zip file as it is.\n\nThe SHA-256 shown next to the download lets you check that the file was not changed on the way. The single file `payvify-woocommerce.php` is also offered for developers who deploy plugins by hand.",
      check: "You should have the file payvify-woocommerce.zip on your computer.",
    },
    {
      title: "Install it in WordPress",
      body:
        "In your WordPress admin go to Plugins > Add New Plugin and click Upload Plugin at the top. Choose `payvify-woocommerce.zip`, click Install Now, then Activate Plugin.\n\nUpdating from version 1.x: upload the new zip the same way and click \"Replace current with uploaded\". Your saved settings and the webhook address stay the same. If you had copied the 1.x file into a folder other than `wp-content/plugins/payvify-woocommerce/`, deactivate and delete that copy first; the settings are kept.",
      check: "You should see \"Payvify for WooCommerce\" in Plugins > Installed Plugins, active, with a Settings link under its name.",
    },
    {
      title: "Paste your settings",
      body:
        "Click Settings under the plugin name, or go to WooCommerce > Settings > Payments and open Payvify (crypto). Fill in:\n\n- Enabled: ticked\n- API key: the `pvf_live_` value\n- Webhook secret: the `whsec_` value\n- Payvify URL: keep `https://payvify.io`\n- Title shown at checkout: keep \"Pay with crypto\" or write your own\n\nClick Save changes. You do not paste any address into Payvify: the plugin sends its webhook address with every invoice. The address is shown on the settings page in case your firewall needs to allow it.",
      check: "You should see \"Your settings have been saved.\" and the API key and webhook secret fields saying \"Saved\".",
    },
    {
      title: "Choose which coins to offer",
      body:
        "Leave Coins offered on \"Customer chooses on the Payvify payment page\" so customers can pick any coin that has a payout address in your store. This is the best choice for most shops.\n\nIf every order must be paid with one coin, pick it from the same list, for example \"USDC on Base\". Then every invoice is made for that coin only.",
      check: "You should see your choice in Coins offered after saving.",
    },
    {
      title: "Click Test connection",
      body:
        "On the same settings page click Test connection. The plugin asks Payvify whether it accepts the API key typed in the form, saved or not, without creating an invoice.\n\n- \"Connected. Payvify accepted the API key.\": all good\n- \"Payvify refused the API key\": copy the key again from Dashboard > Developers\n- \"The Payvify account is suspended\": contact Payvify support\n- \"Payvify could not be reached\": ask your host to allow outgoing HTTPS requests",
      check: "You should see \"Connected. Payvify accepted the API key.\" next to the button.",
    },
    {
      title: "Make a real $1 payment",
      body:
        "There is no test network on payvify.io, so the honest test is a small real payment. Create a $1 product (or use a cheap one), add it to your cart, choose \"Pay with crypto\" at checkout and click Continue to payment.\n\nOn the Payvify payment page choose USDC on Base or USDC on Solana and pay from your own wallet.",
      check: "You should see the Payvify payment page with the amount of your order, then a confirmation once the payment is detected.",
    },
    {
      title: "Check that the order turned paid",
      body:
        "Open WooCommerce > Orders and open the order. A paid order shows the transaction hash as its transaction id and a note \"Payvify payment confirmed\" with the coin, network and transaction.\n\nIf the order is still \"Pending payment\" a few minutes after the payment, see the troubleshooting table below: usually a firewall blocked the webhook. The plugin also checks open orders every 10 minutes, so it will still update.",
      check: "You should see the order as Processing (or Completed for virtual products) with the note \"Payvify payment confirmed\".",
    },
  ],
  codeSamples: [
    {
      label: "Optional: install with WP-CLI (SSH access to the shop server)",
      language: "bash",
      code: "wp plugin install payvify-woocommerce.zip --activate\nwp plugin list --name=payvify-woocommerce",
    },
    {
      label: "Optional: Cloudflare custom rule that lets Payvify's webhook through (action: Skip)",
      language: "text",
      code: '(http.request.uri.path eq "/wc-api/wc_payvify_gateway/") or (http.request.uri.query contains "wc-api=wc_payvify_gateway")',
    },
  ],
  coinsNote:
    "By default the plugin lets the customer choose: the invoice is created without a coin, and the Payvify payment page offers every network and coin that has a payout address in your store, from USDC on Base or Solana to Bitcoin, Litecoin, Dogecoin or USDT on TRON (22 network and coin pairs in all). If you pick one pair under Coins offered, for example \"USDC on Base\", every invoice is made for that coin only. On USDC and USDT paid through the Payvify router on the EVM networks, and on Solana, the platform fee is split off in the same transaction; for Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL or BNB and direct transfers the fee is added to your Payvify fee balance, and those coins pause at {{fee_limit}} owed until you pay it.",
  troubleshooting: [
    {
      symptom: "\"Pay with crypto\" is not shown at checkout",
      cause:
        "The plugin is not enabled, the API key or webhook secret is not saved, or the store currency is not USD or EUR.",
      fix:
        "Open WooCommerce > Settings > Payments > Payvify (crypto): a red box at the top explains a currency problem, and an admin notice says when the key or secret is missing. Tick Enabled, save the key and secret, and set the currency to USD or EUR.",
    },
    {
      symptom: "Test connection says Payvify refused the API key",
      cause:
        "The key was copied with a missing or extra character, comes from another store, or was rotated in the dashboard since.",
      fix:
        "Open Dashboard > Developers, click Reveal key, copy the whole value starting with pvf_live_ and paste it again. Each store has its own key.",
    },
    {
      symptom: "Test connection says Payvify could not be reached",
      cause:
        "Your hosting blocks outgoing HTTPS requests, or the Payvify URL field was changed.",
      fix:
        "Set the Payvify URL back to https://payvify.io and ask your host to allow outgoing HTTPS (port 443) from the web server.",
    },
    {
      symptom: "The customer paid but the order stays \"Pending payment\"",
      cause:
        "Payvify could not deliver the signed webhook to your shop, or the webhook secret in the plugin does not match the store's secret.",
      fix:
        "Paste the webhook secret again from Dashboard > Developers. Check the delivery log under Dashboard > Webhooks: a 401 answer means the secret differs, a 403 or a challenge page means a firewall. The plugin also checks open orders when the customer returns and every 10 minutes through WP-Cron, so the order updates even then, as long as WP-Cron runs on your site.",
    },
    {
      symptom: "Webhooks are blocked by a firewall, a security plugin or Cloudflare",
      cause:
        "Bot protection or a challenge page answers Payvify's POST request instead of WordPress.",
      fix:
        "Allow POST requests to the webhook URL shown in the plugin settings (it contains wc-api=wc_payvify_gateway, or /wc-api/wc_payvify_gateway/ with pretty permalinks). In Cloudflare, add a custom rule with the action Skip, like the example above. The address must answer without a redirect.",
    },
    {
      symptom: "Admin notice: Payvify is hidden because your store currency is not USD or EUR",
      cause:
        "Payvify invoices are in US dollars or euros, and WooCommerce has no exchange rates of its own, so the plugin cannot convert other currencies safely.",
      fix:
        "Set WooCommerce > Settings > General > Currency to USD or EUR, or turn Payvify off for this store.",
    },
    {
      symptom: "Order note: \"Payvify payment needs manual review\"",
      cause:
        "The paid invoice was for a different amount than the order total, usually because the order was edited after the customer started paying. The order is not changed automatically.",
      fix:
        "Compare the amounts in the note with the transaction on the block explorer. If the payment is right, mark the order as Processing yourself; if not, contact the customer. Refunds are sent from your own wallet.",
    },
    {
      symptom: "The plugin does not activate or WordPress shows a PHP error",
      cause: "The server runs a PHP version older than 7.4, or WooCommerce is not active.",
      fix:
        "Ask your host to switch the site to PHP 8.1 or newer (7.4 is the minimum) and activate WooCommerce first; the plugin needs it.",
    },
  ],
  faqs: [
    {
      question: "What does it cost?",
      answer:
        "The plugin is free. Payvify charges a platform fee on each payment, {{fee_percent}} by default, and there is no monthly fee. On USDC and USDT through the Payvify router and on Solana the fee is split off in the same transaction; on Bitcoin, Litecoin, Dogecoin, TRON and native coins it is added to your fee balance, which you pay from the dashboard. Customers also pay the network's own transaction fee.",
    },
    {
      question: "How do I refund a customer?",
      answer:
        "You send the refund yourself from the wallet that received the payment, in the same coin and network, then record it in WooCommerce. Payvify never holds the money, so it cannot send refunds for you.",
    },
    {
      question: "Which coins can my customers pay with?",
      answer:
        "22 network and coin pairs: USDC, USDT, EURC and ETH on Base; USDC, USDT and POL on Polygon; USDC, USDT and ETH on Arbitrum One; USDC, USDT and BNB on BNB Smart Chain; USDC, USDT, EURC and SOL on Solana; Bitcoin; Litecoin; Dogecoin; USDT and TRX on TRON. Customers see only the coins you added a payout address for.",
    },
    {
      question: "Is it non-custodial?",
      answer:
        "Yes. The customer pays straight into the payout address you set in Payvify. Payvify never holds your money or your customers' money, and it never sees your wallet's private keys.",
    },
    {
      question: "Does it work with the latest WooCommerce and the block checkout?",
      answer:
        "Yes. Version 2.0.0 was checked with WordPress 7.1 and WooCommerce 11.3. It works with the classic checkout and with the Cart and Checkout blocks, and it supports High-Performance Order Storage.",
    },
    {
      question: "What happens if the customer pays too little?",
      answer:
        "Nothing is marked paid. An underpayment does not match the invoice, so the invoice stays open until it expires and the order stays \"Pending payment\". You can ask the customer to pay the order again, which creates a new invoice.",
    },
    {
      question: "Can my store be priced in euros?",
      answer:
        "Yes. Stores priced in US dollars or euros both work. A euro invoice is converted to the coin at the current rate when it is priced, and EURC is charged exactly. Other currencies are not offered, because WooCommerce has no exchange rates to convert them safely.",
    },
    {
      question: "Can I try it without spending money?",
      answer:
        "Payvify has no test network. The honest test is a real payment of about $1 in USDC on Base or Solana from your own wallet; the money goes to your own payout address, minus the platform fee.",
    },
  ],
  related: [
    { label: "All integrations", href: "/integrations" },
    { label: "API documentation", href: "/docs" },
    { label: "WooCommerce setup guide", href: "/guides/woocommerce-non-custodial-crypto-checkout-setup" },
    { label: "Webhook signature verification", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Accept USDC", href: "/accept/usdc" },
    { label: "Accept Bitcoin", href: "/accept/btc" },
    { label: "Base network", href: "/networks/base" },
    { label: "Solana network", href: "/networks/solana" },
    { label: "Security at Payvify", href: "/security" },
  ],
  limitations: [
    "WooCommerce's Hold stock timer no longer cancels an order whose Payvify invoice is still open or confirming. A confirming payment moves the order to On hold (WooCommerce sends its usual on-hold email) and it becomes Processing once paid.",
    "Each shop needs its own Payvify store and API key. Two shops sharing one key can be refused an invoice that belongs to the other shop, so create one store per site in Dashboard > Developers.",
    "Refunds are manual: you send them from your own wallet.",
    "One open invoice per order. Paying again reuses it while it can still be paid; after it expires ({{invoice_expiry}} by default) a new one is created.",
    "Prices must be in US dollars or euros; other store currencies hide the payment method.",
    "Subscription renewals (WooCommerce Subscriptions) are not supported; each order is paid by the customer.",
    "The 10-minute status check relies on WP-Cron, which runs when the site has visitors unless your host runs it from a real cron job.",
  ],
  updatedAt: "2026-11-30",
  canonicalPath: "/docs/woocommerce",
};

export default entry;
