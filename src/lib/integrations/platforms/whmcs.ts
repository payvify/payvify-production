import type { IntegrationPageEntry } from "../types";

const FILES_SAMPLE = `WHMCS root folder (where configuration.php is)
  modules/gateways/payvify.php              the gateway module
  modules/gateways/callback/payvify.php     webhook (Payvify posts here)
  modules/gateways/payvify/pay.php          the Pay Now button posts here
  modules/gateways/payvify/return.php       the client comes back here after paying
  modules/gateways/payvify/lib/             module classes
  includes/hooks/payvify_poll.php           status check after each cron run
  includes/hooks/payvify_pages.php          checkout filter, admin invoice panel`;

const FIREWALL_SAMPLE = `Cloudflare: Security > WAF > Custom rules > Create rule
  Expression:
    (http.request.uri.path eq "/modules/gateways/callback/payvify.php" and http.request.method eq "POST")
  Action: Skip (all remaining custom rules, Super Bot Fight Mode, Browser Integrity Check)

If WHMCS lives in a subfolder, put the folder in the path, for example
  /billing/modules/gateways/callback/payvify.php`;

const entry: IntegrationPageEntry = {
  slug: "whmcs",
  name: "WHMCS",
  category: "billing",
  method: "gateway-module",
  metaTitle: "WHMCS Crypto Payment Gateway Module",
  metaDescription:
    "Free WHMCS gateway module: clients pay invoices in USDC, USDT, BTC, ETH, SOL and more, straight to your wallet, and invoices are marked paid for you.",
  heroTitle: "Crypto payments for WHMCS invoices",
  heroSubtitle:
    "A free gateway module for WHMCS 8. Clients pay their invoices in crypto on the Payvify payment page, and the payment is recorded on the invoice for you.",
  summary:
    "Install the Payvify gateway module and every unpaid WHMCS invoice gets a Pay Now button for crypto. Clients pay in USDC, USDT, Bitcoin, Ethereum, Solana or another supported coin, straight to your own wallet, and WHMCS marks the invoice paid with the transaction hash as the transaction ID. Renewals, provisioning and receipts then run as they do for any other payment.",
  bestFor: [
    "Hosting companies and resellers that bill with WHMCS 8",
    "Software and SaaS sellers with recurring WHMCS invoices",
    "Businesses whose clients prefer to pay in stablecoins or Bitcoin",
    "Teams that want payments in their own wallet, not held by a processor",
  ],
  requirements: [
    "WHMCS 8.0 or newer, on PHP 7.4 to 8.3 with the cURL extension",
    "HTTPS on your WHMCS System URL, so Payvify can reach the webhook",
    "The WHMCS cron running every 5 minutes (it also checks payments when a webhook is blocked)",
    "A Payvify account with a store and a payout address for each coin you want to accept",
    "Invoices in USD or EUR, or in another currency that has an exchange rate to USD or EUR in WHMCS",
  ],
  timeMinutes: 20,
  difficulty: "Beginner",
  pluginSlug: "whmcs",
  steps: [
    {
      title: "Create your Payvify account and store",
      body: "Sign up at payvify.io. Sign-up creates your first store: name it after your WHMCS site in Initial Store Name (Optional). The store holds your payout addresses, your API key and your webhook secret.\n\n- One store is enough for one WHMCS installation. Give any other site its own store, added under Developer & Stores on the dashboard home page.\n- Payvify does not email you about payments. To get a message for each confirmed payment, and security alerts, connect Telegram in Dashboard > Security.",
      check: "You should see your new store in the Payvify dashboard.",
    },
    {
      title: "Add payout addresses for the coins you want",
      body: "On the dashboard home page, find Payment methods. Click Add a payout address next to each network you want to accept, for example Solana for USDC on Solana, paste an address from a wallet you control and save. The `0x` address you gave at sign-up already covers USDC on Base. Payments go straight to these addresses; Payvify never holds the money.\n\n- Clients are only offered coins that have an address.\n- Check each address twice: a crypto payment cannot be pulled back.",
      check: "You should see each network you added marked Active in Payment methods on the dashboard home page.",
    },
    {
      title: "Copy the API key and webhook secret",
      body: "Open Dashboard > Developers, click Reveal key and Reveal webhook secret, and copy two values: the API key, which starts with `pvf_live_`, and the webhook secret, which starts with `whsec_`. You paste both into WHMCS in a later step.\n\n- Keep them private: do not send them by email or paste them into a support ticket.",
      check: "You should have one value starting with pvf_live_ and one starting with whsec_.",
    },
    {
      title: "Download the module",
      body: "Download `payvify-whmcs.zip` from this page. If you want to check the file, compare its SHA-256 with the value shown next to the download button.\n\n- The zip holds the gateway module, its webhook file, a folder of helpers and two small hook files.",
      check: "You should have payvify-whmcs.zip on your computer.",
    },
    {
      title: "Upload it into the WHMCS root folder",
      body: "Unzip the file and upload what is inside into your WHMCS root folder (the folder that holds `configuration.php`), keeping the folders as they are. It adds these files and changes nothing else:\n\n- `modules/gateways/payvify.php`\n- `modules/gateways/callback/payvify.php`\n- `modules/gateways/payvify/` (the pay and return pages and the helpers)\n- `includes/hooks/payvify_poll.php` and `includes/hooks/payvify_pages.php`",
      check: "You should see payvify.php inside modules/gateways on your server.",
    },
    {
      title: "Activate Payvify Crypto Payments",
      body: "In the WHMCS admin area open Configuration > System Settings > Payment Gateways (Setup > Payments > Payment Gateways in older versions). On the All Payment Gateways tab, click Payvify Crypto Payments.\n\n- The Display Name is the title clients see at checkout. It starts as Pay with crypto, and you can change it.\n- Keep Show on Order Form ticked so new orders can be paid in crypto.",
      check: "You should see Payvify under Manage Existing Gateways, with its settings below.",
    },
    {
      title: "Paste the settings and choose the coins",
      body: "Paste the API key and the webhook secret. Leave Payvify URL as `https://payvify.io`. Under Coins offered, keep Customer chooses on the Payvify payment page, or pick one network and coin. Click Save Changes.\n\n- The notes at the top of the settings show the webhook address the module sends with every invoice. There is nothing to paste in Payvify.\n- If your site is behind Cloudflare or a firewall, allow POST requests to that address.",
      check: "You should see the settings saved, with nothing listed under To fix in the notes.",
    },
    {
      title: "Click Test connection",
      body: "Click Test connection in the notes at the top of the Payvify settings. The module sends an empty request with your API key: Payvify refuses the empty invoice but confirms that the key works.",
      check: "You should see Connected. Payvify accepted the API key.",
    },
    {
      title: "Make a $1 payment in USDC on Base or Solana",
      body: "payvify.io has no testnet, so the honest check is a small real payment. Create a $1 invoice for your own client account, open it in the client area and click Pay Now. On the Payvify page choose USDC on Base or USDC on Solana and pay from your own wallet.\n\n- The money goes to your own payout address, less the platform fee.",
      check: "You should see the Payvify payment page confirm the payment within a minute or two.",
    },
    {
      title: "Confirm the invoice turned paid",
      body: "Back in WHMCS, the invoice shows Paid and its Transactions list the payment with the blockchain transaction hash as the transaction ID. Utilities > Logs > Activity Log shows Payvify payment confirmed with the coin, the network and the hash, and the admin invoice page shows a Payvify crypto payments panel.\n\n- If the invoice stays unpaid, see Troubleshooting below: the cron check records the payment even when the webhook is blocked.",
      check: "You should see the invoice marked Paid, with the transaction hash in its Transactions.",
    },
  ],
  codeSamples: [
    { label: "Files the zip adds to your WHMCS root", language: "text", code: FILES_SAMPLE },
    { label: "Let Payvify webhooks through Cloudflare", language: "text", code: FIREWALL_SAMPLE },
  ],
  coinsNote:
    "By default the module sends no coin with the invoice: the client chooses on the Payvify payment page from every coin that has a payout address on your store (USDC, USDT and EURC on several networks, ETH, POL, BNB, SOL, BTC, LTC, DOGE and TRX). To offer only one, pick a single network and coin under Coins offered in the gateway settings, for example USDC on Base.",
  troubleshooting: [
    {
      symptom: "Pay with crypto is not shown at checkout",
      cause: "The gateway is not activated or not shown on the order form, the API key or webhook secret is missing, or the cart currency has no exchange rate to USD or EUR.",
      fix: "Activate it in Configuration > System Settings > Payment Gateways, tick Show on Order Form, fix anything listed under To fix in its settings, and add USD or EUR with a rate under Currencies.",
    },
    {
      symptom: "Test connection says the API key was not accepted (401)",
      cause: "The key was copied with a missing or extra character, or a new key was created in Dashboard > Developers.",
      fix: "Copy the key again from Dashboard > Developers, paste it into the API key field, save and test again.",
    },
    {
      symptom: "The invoice stays unpaid after the client paid",
      cause: "The webhook did not reach WHMCS, or the payment is still waiting for network confirmations.",
      fix: "Make sure the WHMCS cron runs every 5 minutes: after each run the module asks Payvify for the status. You can also open the invoice in the admin area and click Check payment status now.",
    },
    {
      symptom: "Webhooks are blocked by a firewall or Cloudflare",
      cause: "A security rule challenges or blocks POST requests to modules/gateways/callback/payvify.php.",
      fix: "Add an allow rule (in Cloudflare, a Skip rule) for that path so POST requests reach it without a challenge. Until then, the cron check still records payments.",
    },
    {
      symptom: "Invoices in my currency cannot be paid in crypto",
      cause: "Payvify invoices are in USD or EUR. Other currencies need an exchange rate to USD or EUR in WHMCS.",
      fix: "Add USD (or EUR) under Configuration > System Settings > Currencies and keep its rate up to date. The module converts with that rate and records the payment in the invoice currency.",
    },
    {
      symptom: "The Activity Log says a payment needs a manual review",
      cause: "Payvify reported a paid amount that does not match what was asked for, or the invoice was already paid or cancelled when the payment arrived.",
      fix: "Compare the amounts in the note with the invoice. If the payment is right, record it with Add Payment on the invoice; otherwise refund the client from your wallet.",
    },
    {
      symptom: "The module does not load, or WHMCS shows a PHP error",
      cause: "The server runs PHP older than 7.4, or the cURL extension is missing.",
      fix: "Switch the site to PHP 7.4 or newer (WHMCS 8 supports up to 8.3) with cURL enabled, then reload the gateway settings.",
    },
    {
      symptom: "Webhook deliveries show a timeout in the Payvify dashboard",
      cause: "Recording a payment runs the WHMCS automation, such as account provisioning, which can take longer than the 8 seconds Payvify waits.",
      fix: "Nothing is lost: the payment is recorded once and later deliveries are answered as already recorded. On PHP-FPM or LiteSpeed the module answers Payvify before the automation starts.",
    },
  ],
  faqs: [
    {
      question: "What does it cost?",
      answer: "The module is free. Payvify charges a platform fee per payment ({{fee_percent}} by default). USDC and USDT through the Payvify router, and payments on Solana, split the fee off in the same transaction. On Bitcoin, Litecoin, Dogecoin, TRON and native coins such as ETH the fee goes on your fee balance, which pauses those coins at {{fee_limit}} owed until you settle it.",
    },
    {
      question: "How do refunds work?",
      answer: "Payvify never holds the money, so you send refunds yourself from the wallet that received the payment, then record the refund in WHMCS as usual. The module does not send refunds.",
    },
    {
      question: "Which coins can my clients use?",
      answer: "USDC on Base, Polygon, Arbitrum One, BNB Smart Chain and Solana; USDT on the same five networks and on TRON; EURC on Base and Solana; ETH on Base and Arbitrum One; POL, BNB, SOL, BTC, LTC, DOGE and TRX. That is 22 network and coin pairs, limited to the ones you add a payout address for.",
    },
    {
      question: "Is it non-custodial?",
      answer: "Yes. Each payment goes straight from the client's wallet to your payout address. Payvify watches the blockchain and tells WHMCS when the invoice is paid, but never holds client funds.",
    },
    {
      question: "Does it work with the latest version of WHMCS?",
      answer: "It is built for WHMCS 8.0 and newer, on PHP 7.4 to 8.3, and uses only the documented gateway module functions, hooks and database layer. After installing, the $1 payment in the steps above shows that it works on your installation.",
    },
    {
      question: "What happens if a client pays too little?",
      answer: "The Payvify invoice stays open and then expires, and nothing is marked paid. The client can click Pay Now again to get a new invoice; send any partial amount back from your wallet.",
    },
    {
      question: "Does it work with renewals and automatic provisioning?",
      answer: "Yes. Every invoice WHMCS generates, renewals included, gets the Pay Now button, and a recorded payment runs the usual WHMCS automation, such as provisioning or unsuspending the service. Crypto is not charged automatically: the client pays each invoice.",
    },
    {
      question: "What if a webhook never arrives?",
      answer: "The module also asks Payvify for the status when the client returns from the payment page, after each WHMCS cron run and when you click Check payment status now on the admin invoice page. Each status answer goes through the same amount check as the webhook.",
    },
  ],
  related: [
    { label: "All integrations", href: "/integrations" },
    { label: "Recurring crypto billing for SaaS and hosting", href: "/guides/saas-recurring-crypto-billing-renewal-invoices" },
    { label: "How webhook signatures are checked", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Accept USDC", href: "/accept/usdc" },
    { label: "Accept Bitcoin", href: "/accept/btc" },
    { label: "Base network", href: "/networks/base" },
    { label: "Solana network", href: "/networks/solana" },
    { label: "API documentation", href: "/docs" },
    { label: "Security at Payvify", href: "/security" },
  ],
  limitations: [
    "Each shop needs its own Payvify store and API key. Two shops sharing one key can be refused an invoice that belongs to the other shop, so create one store per site in Dashboard > Developers.",
    "Refunds are sent by you from your wallet; the module does not send refunds.",
    "Payvify invoices are in USD or EUR. Other WHMCS currencies are converted with your WHMCS exchange rate when the client clicks Pay Now, and the payment is recorded in the invoice currency.",
    "One Payvify invoice per invoice balance: a new one is made only when the previous one expires or the balance changes.",
    "Clients pay each invoice themselves; saved wallets are not charged automatically for renewals.",
    "The module was checked with a test harness that stands in for WHMCS (PHP 7.4 and 8.3, with a mock Payvify API), not on a licensed WHMCS installation, so make the $1 payment after installing.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
