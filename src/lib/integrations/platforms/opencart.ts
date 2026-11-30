import type { IntegrationPageEntry } from "../types";

/**
 * /integrations/opencart: the Payvify extension for OpenCart 4.0.2.x and 4.1.x.
 * The download card reads version, size and SHA-256 from the plugin manifest
 * (plugins/opencart/plugin.json, built by scripts/build-plugins.mjs). The file
 * is named payvify.ocmod.zip because OpenCart's installer names the extension
 * folder after the uploaded file.
 */
const entry: IntegrationPageEntry = {
  slug: "opencart",
  name: "OpenCart",
  category: "ecommerce",
  method: "extension",
  metaTitle: "Accept Crypto Payments on OpenCart",
  metaDescription:
    "Free OpenCart 4 extension for USDC, USDT, Bitcoin, Ethereum, Solana and more, paid straight into your own wallet. Orders update when paid.",
  heroTitle: "Crypto payments for OpenCart",
  heroSubtitle:
    "Upload one file in Extensions > Installer, paste two keys, and your customers can pay with USDC, USDT, Bitcoin, Ethereum, Solana and more, across {{rail_count}} network and coin pairs. Every payment goes straight to your own wallet.",
  summary:
    "You add a \"Pay with crypto\" option to your OpenCart checkout. When a customer confirms the order, it is saved as Pending and the customer pays on the Payvify payment page. Once the payment is confirmed on the network, the order moves to Processing by itself, with the transaction on the order page.",
  bestFor: [
    "Shops running OpenCart 4.0.2 or 4.1",
    "Merchants who want stablecoin payments (USDC, USDT, EURC) without a card processor",
    "Shops selling abroad to customers who already hold crypto",
    "Owners who want payouts straight to their own wallet, with no balance held by a payment company",
  ],
  requirements: [
    "OpenCart 4.0.2.0 or newer (4.0.2.x and 4.1.x). OpenCart 3 and 4.0.0 to 4.0.1 are not supported.",
    "PHP 8.0 or newer with the cURL extension (OpenCart 4.1 itself needs PHP 8.1 or newer)",
    "HTTPS on your shop, so Payvify can send payment confirmations to it",
    "A Payvify account with a store and a payout address for each coin you want to accept",
    "An OpenCart admin login that may install extensions",
  ],
  timeMinutes: 15,
  difficulty: "Beginner",
  pluginSlug: "opencart",
  steps: [
    {
      title: "Create your Payvify account and store",
      body:
        "Go to payvify.io and create a free account. Sign-up creates your first store: name it after your OpenCart shop in Initial Store Name (Optional).\n\nThe store is what your shop connects to. Each store has its own API key and its own payout addresses, so give every shop its own store: add more under Developer & Stores on the dashboard home page.",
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
        "Open Dashboard > Developers, click Reveal key and Reveal webhook secret, and copy two values for the next steps:\n\n- the API key, which starts with `pvf_live_`\n- the webhook secret, which starts with `whsec_`\n\nTreat both like passwords: anyone who has them can create invoices for your store or fake payment confirmations.",
      check: "You should have two values: one starting with pvf_live_ and one starting with whsec_.",
    },
    {
      title: "Download the extension",
      body:
        "Download `payvify.ocmod.zip` from this page and do not unzip it.\n\nKeep the file name exactly as it is: OpenCart names the extension folder after the file. If your browser saved it as `payvify.ocmod (1).zip`, rename it back to `payvify.ocmod.zip`.",
      check: "You should have the file payvify.ocmod.zip on your computer.",
    },
    {
      title: "Upload it in Extensions > Installer",
      body:
        "In your OpenCart admin open Extensions > Installer and click the Upload button. Choose `payvify.ocmod.zip`.\n\nWhen \"Payvify Crypto Payments\" appears in the list on the same page, click its green Install button.",
      check: "You should see \"Payvify Crypto Payments\" in the Installer list with an Uninstall button next to it.",
    },
    {
      title: "Install the payment method",
      body:
        "Open Extensions > Extensions and choose Payments from the type list. Find \"Payvify Crypto Payments\" and click its green Install button, then the blue Edit (pencil) button.\n\nInstalling creates the table that links Payvify invoices to orders and adds an hourly payment check to Extensions > Cron Jobs.",
      check: "You should see the Payvify settings page with the sections Connection, Checkout, Order statuses and Payment notifications and checks.",
    },
    {
      title: "Paste your settings and choose the coins",
      body:
        "Fill in:\n\n- API key: the `pvf_live_` value\n- Webhook secret: the `whsec_` value\n- Payvify URL: keep `https://payvify.io`\n- Status: on\n- Coins offered: keep \"Customer chooses on the Payvify payment page\", or pick one coin such as \"USDC on Base\"\n- Order status while waiting for payment: Pending\n- Order status after payment: Processing\n\nClick Save (the blue button at the top). You do not paste any address into Payvify: the extension sends its webhook address with every invoice.",
      check: "You should see \"Payvify settings saved.\" and, under API key, \"Saved (ends in ...)\" after you reload the page.",
    },
    {
      title: "Click Test connection",
      body:
        "Under the Payvify URL field click Test connection. The extension sends a request to Payvify with the API key in the form (or the saved one) and shows what Payvify answered.\n\n- \"Connected. Payvify accepted the API key.\": all good\n- \"Payvify rejected the API key\": copy the key again from Dashboard > Developers\n- \"Payvify could not be reached\": ask your host to allow outgoing HTTPS requests",
      check: "You should see \"Connected. Payvify accepted the API key.\"",
    },
    {
      title: "Turn on the payment checks (recommended)",
      body:
        "If a firewall ever blocks Payvify's confirmations, the extension still finds the payment: when the customer comes back from the payment page, and from an hourly check. The hourly check runs through OpenCart's own cron, which only runs if your server calls it. Two options:\n\n- Ask your host to call the CRON URL shown in Extensions > Cron Jobs every hour\n- For quicker checks, have your server call the Check URL from the Payvify settings every 10 minutes (see the examples below). Keep it private: it contains a token.",
      check: "You should see \"Last hourly check\" with a recent time in the Payvify settings, or a JSON answer like {\"checked\":0,...} when you open the Check URL.",
    },
    {
      title: "Make a real $1 payment and check the order",
      body:
        "There is no test network on payvify.io, so the honest test is a small real payment. Put a cheap product in your cart (or create a $1 product), choose \"Pay with crypto\" at checkout, click Confirm Order and pay about $1 in USDC on Base or Solana from your own wallet.\n\nAfter the payment is confirmed, open Sales > Orders and open the order.",
      check: "You should see the order in Processing, the note \"Payvify payment confirmed\" in its history, and a Payvify tab with the invoice marked Paid and a link to the transaction.",
    },
  ],
  codeSamples: [
    {
      label: "Server cron: Payvify check every 10 minutes (use the full Check URL from the extension settings)",
      language: "bash",
      code: '*/10 * * * * curl -fsS "https://your-shop.example/index.php?route=extension/payvify/payment/payvify.cron&token=TOKEN_FROM_THE_SETTINGS" > /dev/null',
    },
    {
      label: "Server cron: OpenCart's own cron every hour (runs the hourly Payvify check and OpenCart's other tasks)",
      language: "bash",
      code: '0 * * * * curl -fsS "https://your-shop.example/index.php?route=cron/cron" > /dev/null',
    },
    {
      label: "If the upload is refused (file size limit): copy the file to OpenCart's storage, then open Extensions > Installer",
      language: "bash",
      code: "cp payvify.ocmod.zip /path/to/opencart/system/storage/marketplace/",
    },
  ],
  coinsNote:
    "By default the extension lets the customer choose: the invoice is created without a coin, and the Payvify payment page offers every network and coin that has a payout address in your store, such as USDC on Base or Solana, USDT on TRON, Bitcoin or Dogecoin. If you pick one pair under Coins offered, for example \"USDC on Base\", every invoice is made for that coin only. On USDC and USDT paid through the Payvify router on the EVM networks, and on Solana, the fee is split off on-chain in the same transaction; for Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL or BNB and direct transfers the fee is added to your Payvify fee balance, and those payments pause at {{fee_limit}} owed until you pay it.",
  troubleshooting: [
    {
      symptom: "\"Pay with crypto\" is not shown at checkout",
      cause:
        "The extension is switched off, the API key or webhook secret is not saved, the cart contains a subscription product, the customer is outside the selected geo zone, or the shop currency has no US Dollar exchange rate.",
      fix:
        "Open Extensions > Extensions > Payments > Payvify Crypto Payments: the boxes at the top say what is missing. Set the geo zone to All zones while testing.",
    },
    {
      symptom: "The Installer says the file type is wrong, or the extension does not appear after uploading",
      cause: "The file was renamed (for example payvify.ocmod (1).zip) or unzipped. OpenCart only installs files ending in .ocmod.zip and names the extension after the file.",
      fix: "Rename the file back to payvify.ocmod.zip, delete any half-installed copy in Extensions > Installer, and upload it again.",
    },
    {
      symptom: "Test connection says Payvify rejected the API key",
      cause: "The key was copied with a missing character, or a new key was generated in Payvify since.",
      fix: "Copy the key again from Dashboard > Developers (it starts with pvf_live_), paste it into the API key field, click Save, then Test connection.",
    },
    {
      symptom: "Test connection says Payvify could not be reached",
      cause: "Your server cannot make outgoing HTTPS requests, PHP has no cURL extension, or the Payvify URL was changed.",
      fix: "Set the Payvify URL back to https://payvify.io and ask your host to allow outgoing HTTPS (port 443) and to enable the PHP cURL extension.",
    },
    {
      symptom: "The order stays Pending after the customer paid",
      cause:
        "The payment is still being confirmed on the network, or Payvify's confirmation could not reach your shop (firewall, Cloudflare, maintenance mode, no HTTPS).",
      fix:
        "Open the order and click Check payment status now on the Payvify tab. Then turn on the payment checks (step 9) so this happens without you, and look at the webhook delivery log in your Payvify dashboard.",
    },
    {
      symptom: "Webhooks are blocked by a firewall or Cloudflare",
      cause: "A security rule challenges or blocks POST requests from outside, so Payvify's confirmation never reaches OpenCart.",
      fix:
        "Allow POST requests to the Webhook URL shown in the Payvify settings (it contains route=extension/payvify/payment/payvify.callback) and turn off bot challenges for it. Payvify makes up to 5 delivery attempts in total; the return page and the checks still update orders meanwhile.",
    },
    {
      symptom: "Your shop sells in a currency other than USD or EUR",
      cause: "Payvify invoices are in USD or EUR, so the extension converts other currencies to USD with OpenCart's own exchange rates.",
      fix:
        "Add the US Dollar under System > Localisation > Currencies with an up-to-date rate (it can stay disabled for customers). Without a USD rate the extension hides Pay with crypto for that currency and says so on its settings page.",
    },
    {
      symptom: "An order note says a Payvify payment needs a manual check",
      cause:
        "Payvify confirmed a payment that does not match the order total (for example the order was edited after the invoice was made), the order was cancelled before the payment arrived, or the customer paid twice.",
      fix:
        "Compare the note with the payment in your Payvify dashboard and the transaction on the Payvify tab. Then set the order status by hand, or refund the customer from your wallet.",
    },
    {
      symptom: "The settings page or the checkout shows a PHP error",
      cause: "The server runs PHP older than 8.0 (8.1 for OpenCart 4.1), or PHP without cURL, or OpenCart is older than 4.0.2.0.",
      fix: "Ask your host for PHP 8.1 or newer with the cURL extension, and update OpenCart to 4.0.2.3 or 4.1.",
    },
  ],
  faqs: [
    {
      question: "What does it cost?",
      answer:
        "The extension is free. Payvify charges a fee per payment, {{fee_percent}} by default. On USDC and USDT paid through the Payvify router on Base, Polygon, Arbitrum One and BNB Smart Chain, and on Solana payments, the fee is split off in the same transaction. On Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL or BNB and direct transfers, the whole payment reaches you and the fee goes on your fee balance; those payments pause at {{fee_limit}} owed until you pay it.",
    },
    {
      question: "How do refunds work?",
      answer:
        "You send refunds yourself, from your own wallet, because the money is already there. OpenCart's order screens do not send crypto. Send the refund, then set the order to Refunded in OpenCart so your records match.",
    },
    {
      question: "Which coins can my customers pay with?",
      answer:
        "Up to 22 network and coin pairs: USDC and USDT on Base, Polygon, Arbitrum One, BNB Smart Chain and Solana, USDT on TRON, EURC on Base and Solana, ETH, POL, BNB, SOL, Bitcoin, Litecoin, Dogecoin and TRX. Customers only see the coins that have a payout address in your Payvify store.",
    },
    {
      question: "Is it non-custodial?",
      answer:
        "Yes. Customers pay straight into the addresses you added in Payvify. Payvify never holds customer funds; it creates the invoice, watches the network for the payment and tells your shop when it is confirmed.",
    },
    {
      question: "Does it work with the latest OpenCart version?",
      answer:
        "It is built for OpenCart 4.0.2.x and 4.1.x. This release was tested end to end on OpenCart 4.0.2.3 and 4.1.0.4: installing through Extensions > Installer, the checkout, webhooks, the return page, the hourly check through OpenCart's cron and the order page. OpenCart 3 uses a different extension format and is not supported.",
    },
    {
      question: "What happens if a customer pays too little?",
      answer:
        "Nothing is marked paid. The invoice stays open until it expires, and the order stays Pending. When it expires the extension adds a note to the order; the customer can confirm the order again to get a new payment page.",
    },
    {
      question: "Can I try it without spending money?",
      answer:
        "There is no test network on payvify.io. The honest test is a real payment of about $1 in USDC on Base or Solana from your own wallet, which goes to your own payout address minus the fee.",
    },
    {
      question: "My shop sells in GBP (or another currency). Will it work?",
      answer:
        "Yes, as long as the US Dollar is set up in OpenCart with an exchange rate. The extension converts the order total to USD with OpenCart's rates when the invoice is made, writes the rate in the order history and shows it on the Payvify tab. USD and EUR orders are sent as they are.",
    },
    {
      question: "Do I have to paste a webhook address into Payvify?",
      answer:
        "No. The extension sends its webhook address with every invoice, so confirmations always come back to the right shop, including each store of a multi-store OpenCart. The address is shown in the settings only so you can allow it in a firewall.",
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
    "Refunds are manual: you send them from your own wallet, then set the order to Refunded in OpenCart.",
    "One open invoice per order. A new one is made only after the previous one expires, or when the order total was changed.",
    "Invoices are in USD or EUR. Other shop currencies are converted to USD with OpenCart's exchange rates, and the payment is checked in USD.",
    "A payment that does not match the order total, or that arrives for a cancelled order, is not applied automatically: it is noted on the order for your review.",
    "For EUR orders the amount is checked from Payvify's signed notification. If only the scheduled check sees a EUR payment, the order gets a note asking you to confirm it in your Payvify dashboard.",
    "Subscription products are not offered Payvify, because each invoice is a one-off payment.",
    "OpenCart 4.0 shows order history notes to the customer on their order page, so the Payvify notes are written to be read by customers too.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
