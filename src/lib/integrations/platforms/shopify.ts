import type { IntegrationPageEntry } from "../types";

/**
 * Shopify only admits payment apps it has approved into its checkout, and
 * Payvify is not one of them. This page describes the two honest routes: a
 * custom manual payment method plus a Payvify payment link per order, and
 * payment buttons for services and digital goods. Orders are not updated
 * automatically, and the page says so.
 */
const entry: IntegrationPageEntry = {
  slug: "shopify",
  name: "Shopify",
  category: "website-builder",
  method: "payment-link",
  metaTitle: "Accept Crypto Payments on Shopify",
  metaDescription:
    "Take USDC, USDT, Bitcoin and more on Shopify with a manual payment method and Payvify payment links. Paid straight to your own wallet.",
  heroTitle: "Accept crypto payments on Shopify",
  heroSubtitle:
    "Shopify only lets payment providers it has approved into its checkout, so Payvify works alongside it: customers choose Crypto (Payvify) at checkout and you send them a payment link for the exact total.",
  summary:
    "You add a custom manual payment method called Crypto (Payvify) to your Shopify checkout. When an order arrives with it, you create a Payvify payment link for the order total and send it to the customer, then mark the order paid in Shopify once Payvify shows the payment as paid. Shopify orders are not updated automatically.",
  bestFor: [
    "Shopify stores whose customers ask to pay in crypto",
    "Shops with a manageable number of crypto orders handled by hand",
    "Services, commissions and digital goods sold with a payment button",
  ],
  requirements: [
    "A Shopify store on any plan, and permission to change Settings > Payments",
    "A free Payvify account with a store and at least one payout address",
    "A way to send each customer their link: email or chat",
    "About 20 minutes for the first setup, then about 2 minutes per crypto order",
  ],
  timeMinutes: 20,
  difficulty: "Beginner",
  steps: [
    {
      title: "Create your Payvify account",
      body:
        "Open `payvify.io/register`, choose a username and a password, paste a wallet address that starts with `0x` and name your store.\n\n- The `0x` address receives payments on Base, Polygon, Arbitrum One and BNB Smart Chain.\n- Payvify then shows a personal access key that starts with `pvf_user_`, once. Save it in your password manager: you need it with your username and password every time you sign in.",
      check: "You can sign in and your store appears on the dashboard home page.",
    },
    {
      title: "Add a payout address for every coin you want",
      body:
        "On the dashboard home page, find Payment methods and click Add a payout address next to each network you want to accept: Solana, Bitcoin, Litecoin, Dogecoin or TRON.\n\nUse addresses from a wallet you control, such as a hardware wallet or a self-custody wallet app. Payvify never holds the money: each payment goes straight to these addresses.",
      check: "Each coin you want shows as active in Payment methods.",
    },
    {
      title: "Add Crypto (Payvify) as a manual payment method in Shopify",
      body:
        "In Shopify admin open Settings > Payments. Under Manual payment methods choose Create custom payment method and fill in:\n\n- Custom payment method name: `Crypto (Payvify)`\n- Additional details: `After you place the order we send you a secure Payvify link to pay in USDC, USDT, Bitcoin or another coin from your own wallet.`\n- Payment instructions: `Watch your inbox for your payment link. We prepare your order as soon as the payment is confirmed.`\n\nClick Activate.",
      check: "On your store's checkout page, Crypto (Payvify) appears as a payment option.",
    },
    {
      title: "Create a payment link for each crypto order",
      body:
        "When an order arrives with Crypto (Payvify), open Payment links in your Payvify dashboard and click Create payment link:\n\n- Amount: the order total, for example `84.50`\n- Currency: your Shopify store currency, USD or EUR\n- Let the customer change the amount: leave it unticked, so the amount is locked\n- What is it for?: the order number, for example `Shopify order #1042`\n- Coins: All coins on my store, so the customer picks the coin\n\nClick Copy link.",
      check:
        "The copied link starts with `https://payvify.io/@` and your username and ends with a `sig=` value. Opening it shows the amount and the note as fixed.",
    },
    {
      title: "Send the link to the customer",
      body:
        "Email the link to the customer (the order page shows their address) or send it in the chat you use with them. For example:\n\n`Thank you for order #1042. Pay 84.50 USD in crypto here: <your link>. You choose the coin on the next page and the payment goes straight to our wallet.`",
      check: "The customer can open the link on a phone or a computer and sees the Payvify payment page with the right amount.",
    },
    {
      title: "Wait until Payvify shows the payment as paid",
      body:
        "Open Payments in the Payvify dashboard. A payment shows as pending until the customer pays, confirming while the network confirms it, and paid when it is final. Open it to see the note with the Shopify order number, the coin and the transaction.\n\n- Stablecoin payments usually confirm within a minute; Bitcoin needs at least one block, often about 10 minutes.\n- Turn on Telegram notifications in the dashboard to get a message for each confirmed payment.",
      check: "The payment shows as paid in Payments, with your note for order #1042.",
    },
    {
      title: "Mark the Shopify order as paid",
      body:
        "In Shopify admin open the order and click Mark as paid (in newer versions of the admin it sits under Collect payment). Then fulfil the order as usual.\n\nNever mark an order paid while the Payvify payment is still pending or confirming: a pending payment can still expire without money arriving.",
      check: "The order's payment status in Shopify changes from Payment pending to Paid.",
    },
    {
      title: "Run a $1 test order",
      body:
        "Create a $1 product (or a discount code that brings an order to $1), place an order with Crypto (Payvify), send yourself the payment link and pay it with USDC on Base or Solana from your own wallet.\n\npayvify.io has no test network: this is a real payment of one dollar that lands in your own wallet. You need a little ETH on Base, or SOL on Solana, for the network fee.",
      check: "You see the $1 payment as paid in Payvify and can mark the test order paid in Shopify.",
    },
    {
      title: "Optional: sell services and digital goods with a payment button",
      body:
        "For a service or a download you can skip the Shopify checkout. Create a payment link with the price and the product name in What is it for?, click Copy button code, then in Shopify open the product, click the Show HTML button in the description editor and paste the code.\n\nCustomers who pay this way do not create a Shopify order: you deliver from the Payments list in Payvify.",
      check: "The product page shows the button, and clicking it opens the Payvify payment page with the price.",
    },
  ],
  coinsNote:
    "With All coins on my store, the customer picks any coin your Payvify store has a payout address for, on the Payvify payment page. Choose One coin when you want every payment for that link in a single coin, for example USDC on Base.",
  troubleshooting: [
    {
      symptom: "Crypto (Payvify) does not appear at checkout",
      cause: "The custom payment method was not activated, or it was created and later turned off.",
      fix: "Open Settings > Payments and check that Crypto (Payvify) is listed and active under Manual payment methods.",
    },
    {
      symptom: "The customer sees a different amount from the order total",
      cause: "The link was created with Let the customer change the amount ticked, or the total was typed wrong.",
      fix: "Create a new link with the box unticked and the exact total, and send it again. Old links keep working, so tell the customer which one to use.",
    },
    {
      symptom: "The payment has been pending for a long time",
      cause: "The customer has not paid yet, or the invoice window ({{invoice_expiry}} by default) ended before a payment arrived.",
      fix: "Ask the customer to open the link again: each visit starts a new invoice for the same amount. An expired invoice never turns paid by itself.",
    },
    {
      symptom: "The customer paid less than the total",
      cause: "An invoice is only marked paid when the full amount arrives. A smaller payment leaves it pending until it expires.",
      fix: "Do not mark the Shopify order paid. The coins that were sent are already in your wallet: refund them from your wallet or agree the difference with the customer.",
    },
    {
      symptom: "The Shopify order still says Payment pending",
      cause: "Manual payment methods never update Shopify orders on their own.",
      fix: "Mark the order as paid yourself once Payvify shows the payment as paid.",
    },
    {
      symptom: "Your Shopify store sells in a currency other than USD or EUR",
      cause: "Payvify payment links are stated in US dollars or euros.",
      fix: "Convert the order total to USD or EUR at the day's rate and put the original amount in What is it for?, for example `Order #1042, 120.00 CAD`.",
    },
  ],
  faqs: [
    {
      question: "Can Payvify appear as an automatic payment option in Shopify checkout?",
      answer:
        "No. Shopify only admits payment apps it has approved into its checkout, and Payvify is not one of them. A custom manual payment method lets customers choose crypto at checkout; you then send the Payvify payment link and mark the order paid yourself.",
    },
    {
      question: "Are Shopify orders marked paid automatically?",
      answer:
        "No. You mark each order paid in Shopify after Payvify shows the payment as paid. If you need orders to update on their own, use a platform with a Payvify plugin, such as WooCommerce or PrestaShop, or connect your own checkout through the API.",
    },
    {
      question: "What does it cost?",
      answer:
        "Payvify charges {{fee_percent}} per payment and no monthly fee. On USDC and USDT on Base, Polygon, Arbitrum and BNB Smart Chain, and on every Solana coin, the fee is split off inside the payment. On Bitcoin, Litecoin, Dogecoin, TRON and the native coins ETH, POL and BNB you receive the full amount and the fee is added to your fee balance, which you pay from the dashboard. EURC on Base is split inside the payment only when the Payvify router contract lists EURC; otherwise its fee goes on your fee balance too. Check your Shopify plan for any fee Shopify charges on orders paid outside Shopify Payments.",
    },
    {
      question: "Do customers need a Payvify account or a special wallet?",
      answer:
        "They need no account. USDC and USDT on Base, Polygon, Arbitrum and BNB Smart Chain are paid from a wallet app such as MetaMask or Coinbase Wallet. Bitcoin, Litecoin, Dogecoin and TRON can also be sent from an exchange account.",
    },
    {
      question: "How do I refund a crypto order?",
      answer:
        "Payvify never holds the money, so it cannot reverse a payment. Send the refund from your own wallet to an address the customer gives you, then refund or cancel the order in Shopify.",
    },
    {
      question: "Does a payment link expire?",
      answer:
        "No. A payment link keeps working. Each time someone opens it and pays, Payvify creates a new invoice that stays open for the invoice window, {{invoice_expiry}} by default.",
    },
    {
      question: "Is Payvify custodial?",
      answer:
        "No. Customers pay from their wallet straight into yours. Payvify checks the payment on the blockchain and shows it in your dashboard; it never holds, pools or moves your funds.",
    },
  ],
  related: [
    { label: "All integrations", href: "/integrations" },
    { label: "Payment links without a website", href: "/integrations/payment-links" },
    { label: "Accept USDC", href: "/accept/usdc" },
    { label: "Receive your first crypto payment, no code", href: "/guides/receive-first-crypto-payment-no-code" },
    { label: "Public payment profile and open-amount links", href: "/guides/public-payment-profile-and-open-amount-links" },
    { label: "WooCommerce plugin with automatic order updates", href: "/docs/woocommerce" },
  ],
  limitations: [
    "Shopify orders are not updated automatically: you mark each one paid by hand.",
    "Payvify cannot be added to Shopify's checkout as an automatic payment provider.",
    "Payment links are stated in USD or EUR; other store currencies have to be converted by you.",
    "Customers who pay through a product page button do not create a Shopify order.",
    "Refunds are sent by you from your own wallet.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
