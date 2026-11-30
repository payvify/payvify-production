import type { IntegrationPageEntry } from "../types";

/**
 * /integrations/magento: the Payvify module (Payvify_Payment) for Magento Open
 * Source and Adobe Commerce 2.4.6 and newer. The download card reads version,
 * size and SHA-256 from the plugin manifest (plugins/magento/plugin.json, built
 * by scripts/build-plugins.mjs). The zip unpacks into app/code/Payvify/Payment
 * from the Magento root.
 */
const entry: IntegrationPageEntry = {
  slug: "magento",
  name: "Magento",
  category: "ecommerce",
  method: "module",
  metaTitle: "Accept Crypto Payments on Magento 2",
  metaDescription:
    "Free Magento 2 module for USDC, USDT, Bitcoin, Ethereum, Solana and more, paid straight into your own wallet. Orders are invoiced once paid.",
  heroTitle: "Crypto payments for Magento 2",
  heroSubtitle:
    "Install one module with a few bin/magento commands, paste two keys under Stores > Configuration, and your customers can pay with USDC, USDT, Bitcoin, Ethereum, Solana and more, across {{rail_count}} network and coin pairs. Every payment goes straight to your own wallet.",
  summary:
    "You add a \"Pay with crypto\" payment method to your Magento checkout. When a customer places the order, it is saved as Pending Payment and the customer pays on the Payvify payment page. Once the payment is confirmed on the network, Magento creates the invoice, moves the order to Processing and sends the order and invoice emails by itself.",
  bestFor: [
    "Stores running Magento Open Source or Adobe Commerce 2.4.6 to 2.4.8",
    "Merchants who want stablecoin payments (USDC, USDT, EURC) next to their card payments",
    "Multi-store setups: each store view can use its own Payvify store and keys",
    "Teams with a developer or agency who can run bin/magento commands",
  ],
  requirements: [
    "Magento Open Source or Adobe Commerce 2.4.6 or newer (2.4.6, 2.4.7 and 2.4.8)",
    "PHP 8.1 or newer with the cURL extension",
    "SSH or SFTP access to the Magento root folder, and someone who can run `bin/magento` commands",
    "HTTPS on your store, so Payvify can send payment confirmations to it",
    "Magento cron running, for the status check of waiting orders every 5 minutes",
    "A Payvify account with a store and a payout address for each coin you want to accept",
  ],
  timeMinutes: 30,
  difficulty: "Intermediate",
  pluginSlug: "magento",
  steps: [
    {
      title: "Create your Payvify account and store",
      body:
        "Go to payvify.io and create a free account. Sign-up creates your first store: name it after your Magento shop in Initial Store Name (Optional).\n\nThe store is what Magento connects to. Each store has its own API key and its own payout addresses, so a Magento installation with several store views can use one Payvify store per view: add more under Developer & Stores on the dashboard home page.",
      check: "You should see your new store in the Payvify dashboard.",
    },
    {
      title: "Add payout addresses for the coins you want",
      body:
        "On the dashboard home page, find Payment methods. Click Add a payout address next to each network you want to accept, paste an address from a wallet you control and save. For example:\n\n- a Solana address for USDC on Solana (the `0x` address you gave at sign-up already covers USDC on Base)\n- a Bitcoin address for BTC\n- a TRON address for USDT on TRON\n\nPayments go straight to these addresses. Only coins with an address are offered to your customers.",
      check: "You should see each network you added marked Active in Payment methods on the dashboard home page.",
    },
    {
      title: "Copy your API key and webhook secret",
      body:
        "Open Dashboard > Developers, click Reveal key and Reveal webhook secret, and copy two values for the next steps:\n\n- the API key, which starts with `pvf_live_`\n- the webhook secret, which starts with `whsec_`\n\nTreat both like passwords: anyone who has them can create invoices for your store or send fake payment confirmations.",
      check: "You should have two values: one starting with pvf_live_ and one starting with whsec_.",
    },
    {
      title: "Download the module",
      body:
        "Download `payvify-magento2.zip` from this page. It contains the folder `app/code/Payvify/Payment`, laid out so it can be unzipped straight into the Magento root folder (the folder that holds `bin/magento` and `app/etc/env.php`).",
      check: "You should have the file payvify-magento2.zip, and its SHA-256 should match the one shown above.",
    },
    {
      title: "Copy it into the Magento root",
      body:
        "Upload the zip to your server by SFTP or SSH and unzip it in the Magento root, so the files land in `app/code/Payvify/Payment`. With SSH:\n\n- `cd` to the Magento root\n- run `unzip payvify-magento2.zip`\n\nIf you upload without SSH, unzip on your computer first and upload the `app` folder into the Magento root, merging it with the existing one.",
      check: "You should see the file app/code/Payvify/Payment/registration.php in the Magento root.",
    },
    {
      title: "Enable the module with bin/magento",
      body:
        "In the Magento root run these commands, one after the other (they are also below, ready to copy):\n\n- `bin/magento module:enable Payvify_Payment`\n- `bin/magento setup:upgrade`\n- `bin/magento setup:di:compile`\n- `bin/magento setup:static-content:deploy -f`\n- `bin/magento cache:flush`\n\nThe compile and deploy commands are needed when the store runs in production mode; in developer mode they are optional. The store may show a maintenance page for a minute while setup:upgrade runs, so choose a quiet moment.",
      check: "You should see \"Module is enabled\" when you run bin/magento module:status Payvify_Payment.",
    },
    {
      title: "Paste your settings and choose the coins",
      body:
        "In the Magento admin open Stores > Configuration > Sales > Payment Methods and expand \"Payvify crypto payments\". Fill in:\n\n- Enabled: Yes\n- API key: the `pvf_live_` value\n- Webhook secret: the `whsec_` value\n- Payvify URL: keep `https://payvify.io`\n- Coins offered: keep \"Customer chooses on the Payvify payment page\", or pick one coin such as \"USDC on Base\"\n\nClick Save Config. You do not paste any address into Payvify: the module sends its webhook address with every invoice, and shows it on this page.",
      check:
        "You should see \"You saved the configuration.\" and a Webhook URL line ending in /payvify/webhook that starts with https://.",
    },
    {
      title: "Click Test connection",
      body:
        "On the same page click Test connection. The module sends an empty request to Payvify with the API key in the form (or the saved one) and shows what Payvify answered. Nothing is created.\n\n- \"Connected. Payvify accepted the API key.\": all good\n- \"Payvify did not accept this API key\": copy the key again from Dashboard > Developers\n- \"Payvify could not be reached\": ask your host to allow outgoing HTTPS requests",
      check: "You should see \"Connected. Payvify accepted the API key.\" under the button.",
    },
    {
      title: "Make sure Magento cron runs",
      body:
        "If a firewall ever blocks Payvify's confirmations, the module still finds the payment: when the customer comes back from the payment page, and every 5 minutes from Magento cron. Most stores already run cron; if yours does not, run `bin/magento cron:install` once as the user that owns the Magento files.",
      check: "You should see the Magento lines (between \"#~ MAGENTO START\" and \"#~ MAGENTO END\") when you run crontab -l.",
    },
    {
      title: "Make a real $1 payment and check the order",
      body:
        "There is no test network on payvify.io, so the honest test is a small real payment. Put a cheap product in your cart (or create a $1 product), choose \"Pay with crypto\" at checkout, click Place Order and pay about $1 in USDC on Base or Solana from your own wallet.\n\nAfter the payment is confirmed, open Sales > Orders in the admin and open the order.",
      check:
        "You should see the order in Processing with an invoice, the comment \"Payvify payment confirmed\" with the transaction in its history, and the Payvify invoice and coin in the payment block.",
    },
  ],
  codeSamples: [
    {
      label: "Install from the Magento root (SSH)",
      language: "bash",
      code: [
        "cd /path/to/magento",
        "unzip /path/to/payvify-magento2.zip",
        "bin/magento module:enable Payvify_Payment",
        "bin/magento setup:upgrade",
        "bin/magento setup:di:compile",
        "bin/magento setup:static-content:deploy -f",
        "bin/magento cache:flush",
      ].join("\n"),
    },
    {
      label: "Check that the module is enabled and that cron is installed",
      language: "bash",
      code: ["bin/magento module:status Payvify_Payment", "crontab -l | grep -i magento", "bin/magento cron:install   # only if the line above printed nothing"].join("\n"),
    },
    {
      label: "Remove the module",
      language: "bash",
      code: [
        "bin/magento module:disable Payvify_Payment",
        "bin/magento setup:upgrade",
        "rm -rf app/code/Payvify/Payment",
        "bin/magento cache:flush",
      ].join("\n"),
    },
  ],
  coinsNote:
    "By default the module lets the customer choose: the invoice is created without a coin, and the Payvify payment page offers every network and coin that has a payout address in your store, such as USDC on Base or Solana, USDT on TRON, Bitcoin or Dogecoin. If you pick one pair under Coins offered, for example \"USDC on Base\", every invoice is made for that coin only. On USDC and USDT paid through the Payvify router on the EVM networks, and on Solana, the fee is split off on-chain in the same transaction; for Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL or BNB and direct transfers the fee is added to your Payvify fee balance, and those payments pause at {{fee_limit}} owed until you pay it.",
  troubleshooting: [
    {
      symptom: "\"Pay with crypto\" is not shown at checkout",
      cause:
        "Enabled is set to No, the API key or webhook secret is missing, the base currency has no rate to USD or EUR, the customer's country or the order total is outside the limits you set, or the cache still holds the old configuration.",
      fix:
        "Read the notice at the top of the admin: it says what is missing for which store view. Check the Payvify settings, add a USD rate under Stores > Currency Rates if needed, then run bin/magento cache:flush.",
    },
    {
      symptom: "After installing, the admin or the store shows an error page",
      cause:
        "In production mode Magento needs the compiled code and the static files for every new module, or setup:upgrade was not run after enabling it.",
      fix:
        "Run bin/magento setup:upgrade, bin/magento setup:di:compile, bin/magento setup:static-content:deploy -f and bin/magento cache:flush from the Magento root, then reload. var/log/exception.log names the exact problem.",
    },
    {
      symptom: "Test connection says Payvify did not accept the API key",
      cause: "The key was copied with a missing character, the field still holds an older key, or a new key was generated in Payvify since.",
      fix: "Copy the key again from Dashboard > Developers (it starts with pvf_live_), paste it into the API key field, click Save Config, then Test connection.",
    },
    {
      symptom: "Test connection says Payvify could not be reached",
      cause: "Your server cannot make outgoing HTTPS requests, PHP has no cURL extension, or the Payvify URL was changed.",
      fix: "Set the Payvify URL back to https://payvify.io and ask your host to allow outgoing HTTPS (port 443) and to enable the PHP cURL extension.",
    },
    {
      symptom: "The order stays in Pending Payment after the customer paid",
      cause:
        "The payment is still being confirmed on the network, or Payvify's confirmation could not reach your store (firewall, Cloudflare, maintenance mode, no HTTPS) and Magento cron is not running.",
      fix:
        "Wait for the confirmations, then check that cron runs (step 9): the module asks Payvify every 5 minutes. var/log/payvify.log and the webhook delivery log in your Payvify dashboard show what happened.",
    },
    {
      symptom: "Webhooks are blocked by a firewall or Cloudflare",
      cause: "A security rule challenges or blocks POST requests from outside, so Payvify's confirmation never reaches Magento.",
      fix:
        "Allow POST requests to the Webhook URL shown in the Payvify settings (it ends in /payvify/webhook) and turn off bot challenges for that path. Payvify makes up to 5 delivery attempts in total; the return page and the cron check still update orders meanwhile.",
    },
    {
      symptom: "Your store sells in a currency other than USD or EUR",
      cause:
        "Payvify invoices are in USD or EUR. The module sends the base currency total when the base currency is USD or EUR, and otherwise converts it with Magento's exchange rate.",
      fix:
        "Allow the US Dollar under Stores > Configuration > General > Currency Setup and add a rate under Stores > Currency Rates (it does not have to be shown to customers). Without a rate the module hides Pay with crypto and the admin shows a notice.",
    },
    {
      symptom: "An order comment says the Payvify payment does not match the order",
      cause:
        "Payvify confirmed a payment whose amount differs from the order total, the order was canceled before the payment arrived, or the customer paid twice.",
      fix:
        "Compare the comment with the payment in your Payvify dashboard. Then invoice the order by hand (Invoice, Capture Offline) or refund the customer from your wallet.",
    },
    {
      symptom: "A paid order was canceled by Magento",
      cause:
        "The module keeps an order in Pending Payment while its Payvify invoice is open or confirming, so Magento's Pending Payment Order Lifetime cleanup skips it. Only a payment sent after the invoice expired can meet an order Magento already canceled; it then gets a review comment.",
      fix: "For an order already canceled, compare the review comment with the payment in your Payvify dashboard, then create a new order for the customer or refund them. Raising the Pending Payment Order Lifetime (Stores > Configuration > Sales > Sales > Orders Cron Settings) to 1440 minutes gives late payers more time.",
    },
    {
      symptom: "Nothing happens after Place Order on a custom checkout",
      cause:
        "The module plugs into Magento's standard checkout (Luma, Blank and themes built on them). Hyvä Checkout, PWA Studio and other headless storefronts render payment methods their own way.",
      fix: "Use the standard checkout, or have your developer send the customer to /payvify/redirect right after the order is placed; that page creates the invoice and opens the Payvify payment page.",
    },
    {
      symptom: "setup:upgrade or the admin reports a PHP version error",
      cause: "The server runs PHP older than 8.1, or PHP without the cURL extension.",
      fix: "Magento 2.4.6 and newer need PHP 8.1 or newer anyway: ask your host for PHP 8.2 or 8.3 with cURL, then run the install commands again.",
    },
  ],
  faqs: [
    {
      question: "What does it cost?",
      answer:
        "The module is free. Payvify charges a fee per payment, {{fee_percent}} by default. On USDC and USDT paid through the Payvify router on Base, Polygon, Arbitrum One and BNB Smart Chain, and on Solana payments, the fee is split off in the same transaction. On Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL or BNB and direct transfers, the whole payment reaches you and the fee goes on your fee balance; those payments pause at {{fee_limit}} owed until you pay it.",
    },
    {
      question: "How do refunds work?",
      answer:
        "You send refunds yourself, from your own wallet, because the money is already there. Magento's online refund is not available for this payment method: send the refund, then create an offline credit memo on the invoice so your records match.",
    },
    {
      question: "Which coins can my customers pay with?",
      answer:
        "Up to 22 network and coin pairs: USDC and USDT on Base, Polygon, Arbitrum One, BNB Smart Chain and Solana, USDT on TRON, EURC on Base and Solana, ETH, POL, BNB, SOL, Bitcoin, Litecoin, Dogecoin and TRX. Customers only see the coins that have a payout address in your Payvify store.",
    },
    {
      question: "Is it non-custodial?",
      answer:
        "Yes. Customers pay straight into the addresses you added in Payvify. Payvify never holds customer funds; it creates the invoice, watches the network for the payment and tells your store when it is confirmed.",
    },
    {
      question: "Does it work with the latest Magento version?",
      answer:
        "It is built for Magento Open Source and Adobe Commerce 2.4.6, 2.4.7 and 2.4.8 on Magento's standard payment framework, and it adds no database tables or columns. This first release was checked against the Magento 2.4.8 code and tested on PHP 8.1, 8.3 and 8.4, including complete payments against a simulated Payvify API; make a $1 payment on your own store after installing.",
    },
    {
      question: "What happens if a customer pays too little?",
      answer:
        "Nothing is marked paid. The invoice stays open until it expires, and the order stays in Pending Payment. When it expires the module adds a comment to the order; if the customer starts the payment again, a new invoice is created for the same order.",
    },
    {
      question: "When does the customer get the order email?",
      answer:
        "When the payment is confirmed. Magento holds the order email back for payment methods that send the customer to a payment page, so the module sends the order email and the invoice email as soon as Payvify confirms the payment.",
    },
    {
      question: "Can I try it without spending money?",
      answer:
        "There is no test network on payvify.io. The honest test is a real payment of about $1 in USDC on Base or Solana from your own wallet, which goes to your own payout address minus the fee.",
    },
    {
      question: "My store sells in GBP (or another currency). Will it work?",
      answer:
        "Yes. If your base currency is USD or EUR, the module sends the base currency total. Otherwise it converts the base total to USD with the rate under Stores > Currency Rates (or to EUR when only that rate exists) and writes the rate in the order comments, so the payment is later checked with exactly the same rate.",
    },
    {
      question: "Do I have to paste a webhook address into Payvify?",
      answer:
        "No. The module sends its webhook address with every invoice, so confirmations always come back to the right store view. The address is shown in the settings only so you can allow it in a firewall.",
    },
  ],
  related: [
    { label: "All integrations", href: "/integrations" },
    { label: "API documentation", href: "/docs" },
    { label: "How webhook signatures are checked", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Accept your first crypto payment", href: "/guides/receive-first-crypto-payment-no-code" },
    { label: "Accept USDC", href: "/accept/usdc" },
    { label: "Accept Bitcoin", href: "/accept/btc" },
    { label: "Payments on Base", href: "/networks/base" },
    { label: "Payments on Solana", href: "/networks/solana" },
    { label: "Security at Payvify", href: "/security" },
  ],
  limitations: [
    "Each shop needs its own Payvify store and API key. Two shops sharing one key can be refused an invoice that belongs to the other shop, so create one store per site in Dashboard > Developers.",
    "Refunds are manual: you send them from your own wallet, then create an offline credit memo in Magento.",
    "One open invoice per order. A new one is made only after the previous one expired.",
    "Invoices are in USD or EUR. Other currencies use the base currency total, or Magento's exchange rate to USD (or EUR), and the rate is saved with the invoice.",
    "A payment that does not match the order total, or that arrives for a canceled order, is not applied automatically: it is noted on the order for your review.",
    "It works with Magento's standard checkout. Hyvä Checkout, PWA Studio and other headless storefronts need a small change by your developer.",
    "Not offered when an admin creates an order in the back office, or for checkout with multiple shipping addresses.",
    "The automatic status check needs Magento cron. Without it, an order whose webhook was blocked is updated only when the customer returns from the payment page.",
    "This first release was checked against the Magento 2.4.8 code and tested outside a live store: make a $1 payment on your own store before you rely on it.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
