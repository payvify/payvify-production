import type { IntegrationPageEntry } from "../types";

const entry: IntegrationPageEntry = {
  slug: "wordpress",
  name: "WordPress",
  category: "website-builder",
  method: "payment-link",
  metaTitle: "Crypto Payment Button for WordPress",
  metaDescription:
    "Add a Pay with crypto button to any WordPress page or post with a Custom HTML block, no plugin needed. Paid straight to your own wallet.",
  heroTitle: "A crypto payment button for WordPress",
  heroSubtitle:
    "For WordPress sites without a shop: create a payment link in Payvify and paste its button into a page, a post or a widget. If you sell with WooCommerce or Easy Digital Downloads, use their plugins instead.",
  summary:
    "You create a Payvify payment link for a price and paste its button code into a Custom HTML block, or link a Buttons block to it. Customers choose a coin on the Payvify payment page and pay from their own wallet into yours. Each payment shows in your Payvify dashboard with the note you set.",
  bestFor: [
    "Blogs, portfolios and brochure sites that sell a few services or products",
    "Donations, memberships paid by hand and tips",
    "Sites on WordPress.com or self-hosted WordPress without a shop plugin",
  ],
  requirements: [
    "A WordPress site where you can edit pages (block editor or classic editor)",
    "A free Payvify account with a store and at least one payout address",
    "About 10 minutes",
  ],
  timeMinutes: 10,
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
        "On the dashboard home page, find Payment methods and click Add a payout address next to each network you want to accept: Solana, Bitcoin, Litecoin, Dogecoin or TRON. Use addresses from a wallet you control.",
      check: "Each coin you want shows as active in Payment methods.",
    },
    {
      title: "Create a payment link",
      body:
        "Open Payment links in the dashboard and click Create payment link:\n\n- Amount and Currency: the price, in USD or EUR\n- Let the customer change the amount: leave it unticked for a fixed price; tick it for donations\n- What is it for?: what the customer buys, for example `Consulting call, 30 minutes`\n- Coins: All coins on my store, or One coin\n\nA fixed price is locked: Payvify signs the amount, the currency and the note, and the page opened from the link shows them as set by you. Anyone who removes the signature can still pay another amount on your public page, so check the amount of each payment.",
      check: "Opening the new link shows the Payvify payment page with your price and note.",
    },
    {
      title: "Paste the button into a Custom HTML block",
      body:
        "Below the form, under Your payment link, click Copy button code. Payvify keeps no list of your links, so copy it now; creating a link with the same values again gives the same link. In WordPress, edit the page or post, click the + block inserter, search for `Custom HTML`, add the block and paste the code. Click Preview inside the block to see the button, then Update or Publish.\n\n- Classic editor: switch to the Text tab and paste the code where the button should be.\n- Page builders: use the HTML widget in Elementor or the Code module in Divi.",
      check: "On the published page the button appears where you placed the block.",
    },
    {
      title: "Or link a Buttons block",
      body:
        "Click Copy link next to the payment link. Add a Buttons block, type `Pay with crypto`, select the text, click the link icon, paste the payment link and turn on Open in new tab. Update the page.",
      check: "Clicking the button opens the Payvify payment page in a new tab.",
    },
    {
      title: "Make a $1 test payment",
      body:
        "Create a $1 payment link, open it from the live page and pay it with USDC on Base or Solana from your own wallet.\n\npayvify.io has no test network: this is a real payment of one dollar that lands in your own wallet. You need a little ETH on Base, or SOL on Solana, for the network fee.",
      check: "Payments in the Payvify dashboard shows the $1 payment as paid, with your note.",
    },
    {
      title: "Match each payment to the sale",
      body:
        "Payvify does not change anything in WordPress. Each payment shows in Payments in the Payvify dashboard with its amount, coin, time and note. Use one link per product or price, and turn on Telegram notifications in the dashboard to hear about each confirmed payment.",
      check: "You can tell from the note in Payments which product each payment is for.",
    },
  ],
  coinsNote:
    "With All coins on my store, the customer picks any coin your store has a payout address for, on the Payvify payment page. With One coin, the link always asks for that coin, for example Bitcoin.",
  troubleshooting: [
    {
      symptom: "The page shows the HTML code as text",
      cause: "The code went into a Paragraph or Code block, or the classic editor's Visual tab.",
      fix: "Delete it and paste the code into a Custom HTML block, or into the classic editor's Text tab.",
    },
    {
      symptom: "WordPress removes part of the code when you save",
      cause: "Your user role cannot save unfiltered HTML. On a single site only administrators and editors can; on a multisite network only super admins can.",
      fix: "Ask someone with that permission to add the block, or use a Buttons block linked to the payment link instead.",
    },
    {
      symptom: "The amount can be changed by the customer",
      cause: "The link was created with Let the customer change the amount ticked.",
      fix: "Create a new link with the box unticked and replace the code on the page.",
    },
    {
      symptom: "A caching plugin still shows the old button",
      cause: "The page is served from a cache made before your change.",
      fix: "Clear the page cache in your caching plugin or your host's control panel.",
    },
    {
      symptom: "A payment stays pending",
      cause: "The customer has not finished paying, or the invoice window ({{invoice_expiry}} by default) ended first.",
      fix: "Wait for the status to change. If the invoice expired, the customer can open the link again: each visit starts a new invoice.",
    },
  ],
  faqs: [
    {
      question: "Do I need a WordPress plugin?",
      answer:
        "No. A payment link and a Custom HTML or Buttons block are enough. If you sell products with WooCommerce or Easy Digital Downloads, install the Payvify plugin for that shop instead: it marks orders paid automatically.",
    },
    {
      question: "Does it work on WordPress.com?",
      answer:
        "Yes. The Custom HTML and Buttons blocks are available on WordPress.com as well as on self-hosted WordPress.",
    },
    {
      question: "What is the difference between a locked and an editable link?",
      answer:
        "A locked link fixes the amount, the currency, the note and the coin choice: Payvify signs them, and the page opened from the link shows them as set by you. If anyone edits the link or removes its signature, the values become a suggestion the customer can change, so check the amount of each payment. An editable link only suggests an amount the customer can change. Your public profile at payvify.io/@yourname always lets the customer type any amount.",
    },
    {
      question: "What does it cost?",
      answer:
        "{{fee_percent}} per payment and no monthly fee. On USDC and USDT on Base, Polygon, Arbitrum and BNB Smart Chain, and on every Solana coin, the fee is split off inside the payment. On Bitcoin, Litecoin, Dogecoin, TRON and the native coins ETH, POL and BNB you receive the full amount and the fee is added to your fee balance. EURC on Base is split inside the payment only when the Payvify router contract lists EURC; otherwise its fee goes on your fee balance too.",
    },
    {
      question: "Does a payment link expire?",
      answer:
        "No. The link keeps working. Each time someone opens it and pays, Payvify creates a new invoice that stays open for the invoice window, {{invoice_expiry}} by default.",
    },
    {
      question: "How do refunds work?",
      answer:
        "Payvify never holds the money, so it cannot reverse a payment. Send the refund from your own wallet to an address the customer gives you.",
    },
  ],
  related: [
    { label: "All integrations", href: "/integrations" },
    { label: "WooCommerce plugin", href: "/docs/woocommerce" },
    { label: "Easy Digital Downloads plugin", href: "/integrations/easy-digital-downloads" },
    { label: "Payment links without a website", href: "/integrations/payment-links" },
    { label: "Receive your first crypto payment, no code", href: "/guides/receive-first-crypto-payment-no-code" },
    { label: "Accept USDC", href: "/accept/usdc" },
  ],
  limitations: [
    "Nothing in WordPress is updated: you match payments by the note in your Payvify dashboard.",
    "Prices are set in USD or EUR.",
    "Authors and contributors cannot save custom HTML; an administrator or editor may need to add the block.",
    "Refunds are sent by you from your own wallet.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
