import type { IntegrationPageEntry } from "../types";

/**
 * /integrations/prestashop: the Payvify module for PrestaShop 1.7.8, 8 and 9.
 * The download card reads version, size and SHA-256 from the plugin manifest
 * (plugins/prestashop/plugin.json, built by scripts/build-plugins.mjs).
 */
const entry: IntegrationPageEntry = {
  slug: "prestashop",
  name: "PrestaShop",
  category: "ecommerce",
  method: "module",
  metaTitle: "Accept Crypto Payments on PrestaShop",
  metaDescription:
    "Free PrestaShop module for USDC, USDT, Bitcoin, Ethereum, Solana and more, paid straight into your own wallet. Orders update automatically when paid.",
  heroTitle: "Crypto payments for PrestaShop",
  heroSubtitle:
    "Install the free Payvify module, paste two keys, and your customers can pay with USDC, USDT, Bitcoin, Ethereum, Solana and more, across {{rail_count}} network and coin pairs. Every payment goes straight to your own wallet.",
  summary:
    "You add a \"Pay with crypto\" option to your PrestaShop checkout. When a customer chooses it, the order is saved as \"Awaiting Payvify payment\" and the customer pays on the Payvify payment page. As soon as the payment is confirmed on the network, the order moves to \"Payment accepted\" by itself, with the transaction link on the order page.",
  bestFor: [
    "Shops already running PrestaShop 1.7.8, 8 or 9",
    "Merchants who want stablecoin payments (USDC, USDT, EURC) without a card processor",
    "Shops selling to customers abroad who already hold crypto",
    "Owners who prefer payouts straight to their own wallet, with no balance held by a payment company",
  ],
  requirements: [
    "PrestaShop 1.7.8 or newer (8.x and 9.x work too)",
    "PHP 7.2 or newer with the cURL extension (PrestaShop 9 itself needs PHP 8.1 or newer)",
    "HTTPS on your shop, so Payvify can send payment confirmations to it",
    "A Payvify account with a store and a payout address for each coin you want to accept",
    "Access to your PrestaShop back office as an administrator",
  ],
  timeMinutes: 15,
  difficulty: "Beginner",
  pluginSlug: "prestashop",
  steps: [
    {
      title: "Create your Payvify account and store",
      body:
        "Go to payvify.io and create a free account. Sign-up creates your first store: name it after your PrestaShop shop in Initial Store Name (Optional).\n\nThe store is what your shop connects to. Each store has its own API key and its own payout addresses, so give every shop its own store: add more under Developer & Stores on the dashboard home page.",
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
        "Open Dashboard > Developers and click Reveal key and Reveal webhook secret. Copy two values and keep them somewhere safe for the next steps:\n\n- the API key, which starts with `pvf_live_`\n- the webhook secret, which starts with `whsec_`\n\nTreat both like passwords: anyone who has them can create invoices for your store or fake payment confirmations.",
      check: "You should have two values: one starting with pvf_live_ and one starting with whsec_.",
    },
    {
      title: "Download the module",
      body:
        "Download `payvify-prestashop.zip` from this page. Do not unzip it: PrestaShop installs the zip file as it is.\n\nThe SHA-256 shown next to the download lets you check that the file was not changed on the way.",
      check: "You should have the file payvify-prestashop.zip on your computer.",
    },
    {
      title: "Install it in PrestaShop",
      body:
        "In your PrestaShop back office open Modules > Module Manager and click Upload a module (top right). Drop `payvify-prestashop.zip` into the window, or click to select it.\n\nPrestaShop installs the module and creates a new order status called \"Awaiting Payvify payment\".",
      check: "You should see \"Payvify crypto payments\" in Modules > Module Manager with a Configure button.",
    },
    {
      title: "Paste your settings",
      body:
        "Click Configure on the Payvify module and fill in:\n\n- Enabled: Yes\n- API key: the `pvf_live_` value\n- Webhook secret: the `whsec_` value\n- Payvify URL: keep `https://payvify.io`\n- Title shown at checkout: keep \"Pay with crypto\" or write your own\n\nClick Save. You do not paste any address into Payvify: the module sends its webhook address with every invoice. The address is shown on the settings page in case your firewall needs to allow it.",
      check: "You should see \"Settings saved.\" and a green box saying Payvify is ready.",
    },
    {
      title: "Choose which coins to offer",
      body:
        "Leave Coins offered on \"Customer chooses on the Payvify payment page\" to let customers pick any coin that has a payout address in your store. This is the best choice for most shops.\n\nIf you only want one coin, pick it from the same list, for example \"Only USDC on Base\". Then every invoice is made for that coin.",
      check: "You should see your choice in Coins offered after saving.",
    },
    {
      title: "Click Test connection",
      body:
        "On the same settings page click Test connection. The module sends a request to Payvify with your saved API key and tells you what Payvify answered.\n\n- \"Connection works\": the key is valid\n- \"Payvify refused the API key\": copy the key again from Dashboard > Developers\n- \"Payvify could not be reached\": ask your host to allow outgoing HTTPS requests",
      check: "You should see \"Connection works: Payvify accepted the API key.\"",
    },
    {
      title: "Set up the status check (recommended)",
      body:
        "If a firewall ever blocks Payvify's confirmations, the module still finds the payment: it checks when the customer comes back from the payment page and when you open the order. For orders where neither happens, add a cron job.\n\nCopy the Status check address from the module settings and ask your hosting control panel to call it every 10 minutes (see the cron example below). Keep the address private: it contains a token.",
      check: "You should see \"Last run\" with a recent time under Status check address on the settings page.",
    },
    {
      title: "Make a real $1 payment and check the order",
      body:
        "There is no test network on payvify.io, so the honest test is a small real payment. Put a cheap product in your cart (or create a $1 product), choose \"Pay with crypto\" at checkout and pay about $1 in USDC on Base or Solana from your own wallet.\n\nAfter the payment is confirmed, open Orders > Orders in the back office and open the order.",
      check: "You should see the order in \"Payment accepted\" and, at the bottom of the order page, the Payvify panel with the invoice marked Paid and a link to the transaction.",
    },
  ],
  codeSamples: [
    {
      label: "Cron job: status check every 10 minutes (use the full address from the module settings)",
      language: "bash",
      code: '*/10 * * * * curl -fsS "https://your-shop.example/module/payvify/cron?token=TOKEN_FROM_THE_MODULE_SETTINGS" > /dev/null',
    },
    {
      label: "Optional: install from the command line (SSH access to the shop server)",
      language: "bash",
      code: "cd /path/to/your/prestashop\nunzip payvify-prestashop.zip -d modules/\nphp bin/console prestashop:module install payvify",
    },
  ],
  coinsNote:
    "By default the module lets the customer choose: the invoice is created without a coin, and the Payvify payment page offers every network and coin that has a payout address in your store, such as USDC on Base or Solana, USDT on TRON, Bitcoin or Dogecoin. If you pick one pair under Coins offered, for example \"Only USDC on Base\", every invoice is made for that coin only. On USDC and USDT paid through the Payvify router on the EVM networks, and on Solana, the fee is split off on-chain in the same transaction; for Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL or BNB and direct transfers the fee is added to your Payvify fee balance, and those payments pause at {{fee_limit}} owed until you pay it.",
  troubleshooting: [
    {
      symptom: "\"Pay with crypto\" is not shown at checkout",
      cause:
        "The module is switched off, the API key or webhook secret is not saved, the cart currency has no USD exchange rate, or Payment > Preferences excludes the currency, country or carrier.",
      fix:
        "Open the module settings: the box at the top lists what is missing. Then check Payment > Preferences and tick Payvify for your currencies, countries and carriers.",
    },
    {
      symptom: "Test connection says Payvify refused the API key",
      cause: "The key was copied with a missing character, or a new key was generated in Payvify since.",
      fix:
        "Copy the key again from Dashboard > Developers (it starts with pvf_live_), paste it into the API key field, click Save, then Test connection.",
    },
    {
      symptom: "Test connection says Payvify could not be reached",
      cause: "Your server cannot make outgoing HTTPS requests, cURL is missing, or the Payvify URL was changed.",
      fix: "Set the Payvify URL back to https://payvify.io and ask your host to allow outgoing HTTPS (port 443) and the PHP cURL extension.",
    },
    {
      symptom: "The order stays \"Awaiting Payvify payment\" after the customer paid",
      cause:
        "The payment is still being confirmed on the network, or Payvify's confirmation could not reach your shop (firewall, maintenance proxy, no HTTPS).",
      fix:
        "Open the order: the module asks Payvify for the invoice status. Set up the status check cron so this also happens without you. Check the webhook delivery log in your Payvify dashboard.",
    },
    {
      symptom: "Webhooks are blocked by a firewall or Cloudflare",
      cause: "A security rule challenges or blocks POST requests from outside, so Payvify's confirmation never reaches PrestaShop.",
      fix:
        "Allow POST requests to the webhook address shown in the module settings (it ends in /module/payvify/webhook) and turn off bot challenges for it. Payvify makes up to 5 delivery attempts in total; the status checks still update orders meanwhile.",
    },
    {
      symptom: "Your shop sells in a currency other than USD or EUR",
      cause: "Payvify invoices are in USD or EUR, so the module converts other currencies to USD with your shop's own exchange rates.",
      fix:
        "Make sure USD exists under International > Localization > Currencies with an up-to-date exchange rate. Without a USD rate the module hides Pay with crypto for that currency and says so on its settings page.",
    },
    {
      symptom: "The Payvify panel says a payment needs your review",
      cause:
        "Payvify confirmed a payment that does not match the order total (for example the order was edited after the invoice was made), the order was cancelled first, or the customer paid twice.",
      fix:
        "Read the note in the Payvify panel on the order page and compare it with the payment in your Payvify dashboard. Then mark the order paid by hand, or refund the customer from your wallet.",
    },
    {
      symptom: "The module does not install, or the page shows a PHP error",
      cause: "The server runs a PHP version older than 7.2 (the module's minimum), PrestaShop 9 on PHP older than 8.1, or PHP without cURL.",
      fix: "Ask your host for PHP 8.1 or newer with the cURL extension, then upload the module again.",
    },
    {
      symptom: "The settings page warns that the webhook address is not https",
      cause: "SSL is off in PrestaShop, so the webhook address starts with http://. Payvify only delivers to public https addresses.",
      fix: "Turn on SSL in Shop Parameters > General once your shop has a certificate. Until then, orders are updated by the status checks.",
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
        "You send refunds yourself, from your own wallet, because the money is already there. PrestaShop's refund buttons do not send crypto. Send the refund, then mark the order as refunded in PrestaShop so your records match.",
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
      question: "Does it work with the latest PrestaShop version?",
      answer:
        "The module is built for PrestaShop 1.7.8, 8.x and 9.x and only uses PrestaShop features present in all of them. This release was tested end to end on PrestaShop 8.2: checkout, webhooks, the return page, the status checks and the back office.",
    },
    {
      question: "What happens if a customer pays too little?",
      answer:
        "Nothing is marked paid. The invoice stays open until it expires, and the order stays in \"Awaiting Payvify payment\". The customer can start a new payment from the order confirmation page or their order history; you can also send them the payment link shown on the order page.",
    },
    {
      question: "Can I try it without spending money?",
      answer:
        "There is no test network on payvify.io. The honest test is a real payment of about $1 in USDC on Base or Solana from your own wallet, which goes straight back to your own payout address minus the fee.",
    },
    {
      question: "My shop sells in GBP (or another currency). Will it work?",
      answer:
        "Yes, as long as USD is set up in your shop with an exchange rate. The module converts the order total to USD with your shop's own rates, stores the rate on the order and shows it in the Payvify panel on the order page.",
    },
    {
      question: "Do I have to paste a webhook address into Payvify?",
      answer:
        "No. The module sends its webhook address with every invoice, so payment confirmations always come back to the right shop. The address is only shown in the settings so you can allow it in a firewall if needed.",
    },
  ],
  related: [
    { label: "All integrations", href: "/integrations" },
    { label: "API documentation", href: "/docs" },
    { label: "How webhook signatures are checked", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Accept USDC", href: "/accept/usdc" },
    { label: "Accept Bitcoin", href: "/accept/btc" },
    { label: "Payments on Base", href: "/networks/base" },
    { label: "Payments on Solana", href: "/networks/solana" },
    { label: "Security at Payvify", href: "/security" },
  ],
  limitations: [
    "Each shop needs its own Payvify store and API key. Two shops sharing one key can be refused an invoice that belongs to the other shop, so create one store per site in Dashboard > Developers.",
    "Refunds are manual: you send them from your own wallet, then mark the order refunded in PrestaShop.",
    "An order has one open invoice at a time; a new one is created only after the previous one expires.",
    "Invoices are in USD or EUR. Other shop currencies are converted to USD with your shop's exchange rates, and the payment is checked in USD.",
    "A payment that does not match the order total, for example after the order was edited, is not applied automatically: it is flagged for your review.",
    "Payvify sends webhooks only to public https addresses. A shop without https relies on the status checks (return page, order page and the cron address).",
    "Tested end to end on PrestaShop 8.2. PrestaShop 1.7.8 and 9.x are supported by the same code but were not run in this release's tests.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
