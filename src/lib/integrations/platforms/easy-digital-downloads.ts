import type { IntegrationPageEntry } from "../types";

/**
 * /integrations/easy-digital-downloads: the Payvify gateway for Easy Digital
 * Downloads 3 (1.0.0). The download card reads version, size and SHA-256 from
 * the plugin manifest (plugins/easy-digital-downloads/plugin.json, built by
 * scripts/build-plugins.mjs).
 */
const entry: IntegrationPageEntry = {
  slug: "easy-digital-downloads",
  name: "Easy Digital Downloads",
  category: "ecommerce",
  method: "plugin",
  metaTitle: "Easy Digital Downloads Crypto Payments",
  metaDescription:
    "Free Easy Digital Downloads gateway for USDC, USDT, Bitcoin, Ethereum, Solana and more, paid into your own wallet. Files go out once the payment is in.",
  heroTitle: "Crypto payments for Easy Digital Downloads",
  heroSubtitle:
    "Install the free Payvify gateway, paste two keys, and buyers of your ebooks, software or courses can pay with USDC, USDT, EURC, Bitcoin, Ethereum, Solana and more. Every payment goes straight to your own wallet.",
  summary:
    "You add a \"Pay with crypto\" gateway to your Easy Digital Downloads checkout. When a buyer chooses it, the order is saved as Pending and the buyer pays on the Payvify payment page. As soon as the payment is confirmed on the network, the order changes to Completed by itself, the files are delivered and the receipt is sent, with the transaction hash on the order.",
  bestFor: [
    "Sellers of ebooks, software, music, templates or courses running Easy Digital Downloads 3",
    "Stores priced in US dollars or euros that want stablecoin payments without a card processor",
    "Digital sellers whose buyers abroad already hold crypto",
    "Owners who want payouts straight to their own wallet, with no balance held by a payment company",
  ],
  requirements: [
    "WordPress 6.0 or newer and Easy Digital Downloads 3.0 or newer (checked with WordPress 7.1 and Easy Digital Downloads 3.7)",
    "PHP 7.4 or newer (PHP 8.x works)",
    "Store currency set to US dollar (USD) or euro (EUR) under Downloads > Settings > General > Currency",
    "HTTPS on your site, so Payvify can send payment confirmations to it",
    "A Payvify account with a store and a payout address for each coin you want to accept",
  ],
  timeMinutes: 15,
  difficulty: "Beginner",
  pluginSlug: "easy-digital-downloads",
  steps: [
    {
      title: "Create your Payvify account and store",
      body:
        "Go to payvify.io and create a free account. Sign-up creates your first store: name it after your site in Initial Store Name (Optional).\n\nEach store has its own API key, webhook secret and payout addresses, so give every site its own store: add more under Developer & Stores on the dashboard home page.",
      check: "You should see your new store in the Payvify dashboard.",
    },
    {
      title: "Add payout addresses for the coins you want",
      body:
        "On the dashboard home page, find Payment methods. Click Add a payout address next to each network you want to accept, paste an address from a wallet you control and save. For example:\n\n- a Solana address for USDC on Solana (the `0x` address you gave at sign-up already covers USDC on Base)\n- a Bitcoin address for BTC\n- a TRON address for USDT on TRON\n\nPayments go straight to these addresses. Only coins that have an address are offered to your buyers.",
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
        "Download `payvify-easy-digital-downloads.zip` from this page. Do not unzip it: WordPress installs the zip file as it is.\n\nThe SHA-256 shown next to the download lets you check that the file was not changed on the way.",
      check: "You should have the file payvify-easy-digital-downloads.zip on your computer.",
    },
    {
      title: "Install it in WordPress",
      body:
        "In your WordPress admin go to Plugins > Add New Plugin and click Upload Plugin at the top. Choose `payvify-easy-digital-downloads.zip`, click Install Now, then Activate Plugin.",
      check: "You should see \"Payvify for Easy Digital Downloads\" in Plugins > Installed Plugins, active, with a Settings link under its name.",
    },
    {
      title: "Paste your settings",
      body:
        "Go to Downloads > Settings > Payments and open the Payvify section (or click Settings under the plugin name). Fill in:\n\n- API key: the `pvf_live_` value\n- Webhook secret: the `whsec_` value\n- Payvify URL: keep `https://payvify.io`\n- Title shown at checkout: keep \"Pay with crypto\" or write your own\n\nClick Save Changes. You do not paste any address into Payvify: the plugin sends its webhook address with every invoice. The address is shown in the section in case your firewall needs to allow it.",
      check: "You should see \"Settings updated.\" and the API key and webhook secret fields saying \"Saved\".",
    },
    {
      title: "Choose coins and click Test connection",
      body:
        "Leave Coins offered on \"Customer chooses on the Payvify payment page\" so buyers can pick any coin that has a payout address in your store, or pick one coin, for example \"USDC on Base\", if every order must be paid with it.\n\nThen click Test connection. The plugin asks Payvify whether it accepts the API key typed in the form, without creating an invoice.",
      check: "You should see \"Connected. Payvify accepted the API key.\" next to the button.",
    },
    {
      title: "Turn Payvify on",
      body:
        "Go to Downloads > Settings > Payments > General. Under Active Gateways tick Payvify (crypto), and choose it as the Default Gateway if it should be selected first. Click Save Changes.\n\nThe Status line at the top of the Payvify section tells you whether it is on and whether your currency works.",
      check: "You should see \"Payvify is turned on in Active Gateways.\" in the Payvify section.",
    },
    {
      title: "Make a real $1 purchase",
      body:
        "There is no test network on payvify.io, and the Easy Digital Downloads test mode does not change that: every Payvify payment is real. Create a $1 download (or use a cheap one), add it to the cart, choose \"Pay with crypto\" and click Purchase.\n\nOn the Payvify payment page choose USDC on Base or USDC on Solana and pay from your own wallet.",
      check: "You should land on the Payvify payment page showing the amount of your order.",
    },
    {
      title: "Check that the order completed",
      body:
        "Open Downloads > Orders and open the order. A paid order is Completed, shows the transaction hash as its transaction id, and has a note \"Payvify payment confirmed\" with the coin, network and transaction. The buyer gets the usual receipt and download links.\n\nIf the order is still Pending a few minutes after the payment, see the troubleshooting table below. The plugin also checks pending orders every 10 minutes.",
      check: "You should see the order as Completed with the note \"Payvify payment confirmed\".",
    },
  ],
  codeSamples: [
    {
      label: "Optional: install with WP-CLI (SSH access to the server)",
      language: "bash",
      code: "wp plugin install payvify-easy-digital-downloads.zip --activate\nwp plugin list --name=payvify-edd",
    },
    {
      label: "Optional: Cloudflare custom rule that lets Payvify's webhook through (action: Skip)",
      language: "text",
      code: '(http.request.uri.query contains "edd-listener=payvify")',
    },
  ],
  coinsNote:
    "By default the gateway lets the buyer choose: the invoice is created without a coin, and the Payvify payment page offers every network and coin that has a payout address in your store, from USDC on Base or Solana to Bitcoin, Litecoin, Dogecoin or USDT on TRON (22 network and coin pairs in all). If you pick one pair under Coins offered, for example \"USDC on Base\", every invoice is made for that coin only. On USDC and USDT paid through the Payvify router on the EVM networks, and on Solana, the platform fee is split off in the same transaction; for Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL or BNB and direct transfers the fee is added to your Payvify fee balance, and those coins pause at {{fee_limit}} owed until you pay it.",
  troubleshooting: [
    {
      symptom: "\"Pay with crypto\" is not shown at checkout",
      cause:
        "Payvify is not ticked under Active Gateways, the API key or webhook secret is not saved, or the store currency is not USD or EUR.",
      fix:
        "Read the Status line in Downloads > Settings > Payments > Payvify: it says whether the gateway is on and whether the currency works. Tick Payvify under Payments > General > Active Gateways and save the key and secret.",
    },
    {
      symptom: "Test connection says Payvify refused the API key",
      cause:
        "The key was copied with a missing or extra character, comes from another store, or was rotated in the dashboard since.",
      fix:
        "Open Dashboard > Developers, click Reveal key, copy the whole value starting with pvf_live_ and paste it again.",
    },
    {
      symptom: "The buyer paid but the order stays Pending",
      cause:
        "Payvify could not deliver the signed webhook to your site, or the webhook secret in the plugin does not match the store's secret.",
      fix:
        "Paste the webhook secret again from Dashboard > Developers and check the delivery log under Dashboard > Webhooks. The plugin also checks when the buyer returns and every 10 minutes through WP-Cron, so the order still completes as long as WP-Cron runs on your site.",
    },
    {
      symptom: "Webhooks are blocked by a firewall, a security plugin or Cloudflare",
      cause:
        "Bot protection or a challenge page answers Payvify's POST request instead of WordPress.",
      fix:
        "Allow POST requests to the webhook URL shown in the Payvify section (it ends with ?edd-listener=payvify). In Cloudflare, add a custom rule with the action Skip, like the example above. The address must answer without a redirect.",
    },
    {
      symptom: "Admin notice: Payvify is hidden because your store currency is not USD or EUR",
      cause:
        "Payvify invoices are in US dollars or euros, and Easy Digital Downloads has no exchange rates of its own, so the plugin cannot convert other currencies safely.",
      fix:
        "Set Downloads > Settings > General > Currency to USD or EUR, or turn Payvify off.",
    },
    {
      symptom: "Order note: \"Payvify payment needs manual review\"",
      cause:
        "The paid invoice was for a different amount than the order total, so the order was not completed automatically.",
      fix:
        "Compare the amounts in the note with the transaction on the block explorer. If the payment is right, set the order to Completed yourself; if not, contact the buyer. Refunds are sent from your own wallet.",
    },
    {
      symptom: "The plugin shows \"needs Easy Digital Downloads 3.0 or later\" or does not activate",
      cause: "Easy Digital Downloads is missing or older than 3.0, or the server runs PHP older than 7.4.",
      fix:
        "Update Easy Digital Downloads to the latest 3.x version and ask your host for PHP 8.1 or newer (7.4 is the minimum).",
    },
  ],
  faqs: [
    {
      question: "What does it cost?",
      answer:
        "The plugin is free. Payvify charges a platform fee on each payment, {{fee_percent}} by default, and there is no monthly fee. On USDC and USDT through the Payvify router and on Solana the fee is split off in the same transaction; on Bitcoin, Litecoin, Dogecoin, TRON and native coins it is added to your fee balance, which you pay from the dashboard.",
    },
    {
      question: "How do I refund a buyer?",
      answer:
        "You send the refund yourself from the wallet that received the payment, in the same coin and network, then mark the order refunded in Easy Digital Downloads. Payvify never holds the money, so it cannot send refunds for you.",
    },
    {
      question: "Which coins can buyers pay with?",
      answer:
        "22 network and coin pairs: USDC, USDT, EURC and ETH on Base; USDC, USDT and POL on Polygon; USDC, USDT and ETH on Arbitrum One; USDC, USDT and BNB on BNB Smart Chain; USDC, USDT, EURC and SOL on Solana; Bitcoin; Litecoin; Dogecoin; USDT and TRX on TRON. Buyers see only the coins you added a payout address for.",
    },
    {
      question: "Is it non-custodial?",
      answer:
        "Yes. The buyer pays straight into the payout address you set in Payvify. Payvify never holds your money or your buyers' money, and it never sees your wallet's private keys.",
    },
    {
      question: "Does it work with the latest Easy Digital Downloads?",
      answer:
        "Yes. Version 1.0.0 was checked with Easy Digital Downloads 3.7 on WordPress 7.1, including the block checkout. It needs Easy Digital Downloads 3.0 or newer; the 2.x versions are not supported.",
    },
    {
      question: "What happens if the buyer pays too little?",
      answer:
        "Nothing is completed and no files are delivered. An underpayment does not match the invoice, so the invoice stays open until it expires and the order stays Pending.",
    },
    {
      question: "When does the buyer get the download?",
      answer:
        "As soon as the payment is confirmed and the order turns Completed: Easy Digital Downloads then sends its usual purchase receipt with the download links, and the confirmation page shows them.",
    },
  ],
  related: [
    { label: "All integrations", href: "/integrations" },
    { label: "WooCommerce plugin", href: "/docs/woocommerce" },
    { label: "API documentation", href: "/docs" },
    { label: "Webhook signature verification", href: "/guides/hmac-sha256-webhook-verification-security-guide" },
    { label: "Refund policy for digital goods", href: "/guides/chargeback-free-digital-goods-refund-policy" },
    { label: "Selling digital products", href: "/solutions/digital-products" },
    { label: "Accept USDC", href: "/accept/usdc" },
    { label: "Solana network", href: "/networks/solana" },
    { label: "Security at Payvify", href: "/security" },
  ],
  limitations: [
    "Each shop needs its own Payvify store and API key. Two shops sharing one key can be refused an invoice that belongs to the other shop, so create one store per site in Dashboard > Developers.",
    "Refunds are manual: you send them from your own wallet.",
    "One open invoice per order. Paying again reuses it while it can still be paid; after it expires ({{invoice_expiry}} by default) a new one is created.",
    "Prices must be in US dollars or euros; other store currencies hide the gateway.",
    "Recurring payments (the Recurring Payments extension) are not supported; each order is paid by the buyer.",
    "The Easy Digital Downloads test mode has no effect on Payvify: payments are always real.",
    "The 10-minute status check relies on WP-Cron, which runs when the site has visitors unless your host runs it from a real cron job.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
