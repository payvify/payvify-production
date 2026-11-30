import type { IntegrationPageEntry } from "../types";

const entry: IntegrationPageEntry = {
  slug: "webflow",
  name: "Webflow",
  category: "website-builder",
  method: "payment-link",
  metaTitle: "Accept Crypto Payments on Webflow",
  metaDescription:
    "Add a Pay with crypto button to Webflow with a Code Embed or a linked Button. USDC, USDT, Bitcoin and more, paid straight to your own wallet.",
  heroTitle: "Accept crypto payments on Webflow",
  heroSubtitle:
    "Create a payment link in Payvify and place it on any Webflow page as a button. Customers pay from their own wallet straight into yours; no app or custom checkout needed.",
  summary:
    "You create a Payvify payment link for a price, then add it to Webflow: paste the button code into a Code Embed element, or link a Webflow Button to it. Customers choose a coin on the Payvify payment page and pay. Each payment shows in your Payvify dashboard with the note you set.",
  bestFor: [
    "Webflow sites selling services, licences, templates or digital goods",
    "Studios and freelancers taking deposits in crypto",
    "Landing pages that need a payment button without a full store",
  ],
  requirements: [
    "A Webflow site you can edit in the Designer",
    "For the Code Embed: a paid Webflow plan that allows custom code; a linked Button works on any plan",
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
        "Open Payment links in the dashboard and click Create payment link:\n\n- Amount and Currency: the price, in USD or EUR\n- Let the customer change the amount: leave it unticked for a fixed price\n- What is it for?: what the customer buys, for example `Brand template licence`\n- Coins: All coins on my store, or One coin\n\nA fixed price is locked: Payvify signs the amount, the currency and the note, and the page opened from the link shows them as set by you. Anyone who removes the signature can still pay another amount on your public page, so check the amount of each payment.",
      check: "Opening the new link shows the Payvify payment page with your price and note.",
    },
    {
      title: "Add the button with a Code Embed",
      body:
        "Below the form, under Your payment link, click Copy button code. Payvify keeps no list of your links, so copy it now; creating a link with the same values again gives the same link. In the Webflow Designer, open the Add panel (press `A`), drag a Code Embed element onto the page, paste the code and click Save and close.\n\nThe button shows on the published site; in the Designer canvas a Code Embed can look like a placeholder.",
      check: "The Code Embed sits where you want the button, and the code editor shows your payment link.",
    },
    {
      title: "Or link a Webflow Button",
      body:
        "Click Copy link next to the payment link. Add a Button from the Add panel, change its text to `Pay with crypto`, open the Element settings panel (press `D`), choose the URL link type, paste the payment link and tick Open in new tab.",
      check: "In Preview, the button opens the Payvify payment page in a new tab.",
    },
    {
      title: "Publish and make a $1 test payment",
      body:
        "Click Publish. Create a $1 payment link, open it from the live site and pay it with USDC on Base or Solana from your own wallet.\n\npayvify.io has no test network: this is a real payment of one dollar that lands in your own wallet. You need a little ETH on Base, or SOL on Solana, for the network fee.",
      check: "Payments in the Payvify dashboard shows the $1 payment as paid, with your note.",
    },
    {
      title: "Match each payment to the sale",
      body:
        "Payvify does not change anything in Webflow. Each payment shows in Payments in the Payvify dashboard with its amount, coin, time and note. Use one link per product or price so the note tells you what was bought, and turn on Telegram notifications in the dashboard to hear about each confirmed payment.",
      check: "You can tell from the note in Payments which product each payment is for.",
    },
  ],
  coinsNote:
    "With All coins on my store, the customer picks any coin your store has a payout address for, on the Payvify payment page. With One coin, the link always asks for that coin, for example USDC on Base.",
  troubleshooting: [
    {
      symptom: "The button does not show on the live site",
      cause: "The site was not published after adding the embed, or the plan does not allow custom code.",
      fix: "Publish again. If custom code is not available on your plan, use a Button linked to the payment link instead.",
    },
    {
      symptom: "The Code Embed shows the code as text",
      cause: "The code was pasted into a Text or Rich Text element instead of a Code Embed.",
      fix: "Delete the text element and paste the code into a Code Embed element.",
    },
    {
      symptom: "The amount can be changed by the customer",
      cause: "The link was created with Let the customer change the amount ticked.",
      fix: "Create a new link with the box unticked and replace the link or code on the page.",
    },
    {
      symptom: "A payment stays pending",
      cause: "The customer has not finished paying, or the invoice window ({{invoice_expiry}} by default) ended first.",
      fix: "Wait for the status to change. If the invoice expired, the customer can open the link again: each visit starts a new invoice.",
    },
    {
      symptom: "A coin is missing on the payment page",
      cause: "Your store has no payout address for that network, or the coin is paused.",
      fix: "Add the address in Payment methods. Coins whose fee goes on your fee balance, such as Bitcoin, Litecoin, Dogecoin, TRON and the native coins, also pause while the balance is {{fee_limit}} or more, until you pay it.",
    },
  ],
  faqs: [
    {
      question: "Does this work with Webflow Ecommerce orders?",
      answer:
        "Not automatically. The button opens a Payvify payment page outside Webflow, so Webflow orders are not changed. You see each payment in your Payvify dashboard and deliver from there. For automatic order updates, connect your own checkout through the API.",
    },
    {
      question: "Which Webflow plan do I need?",
      answer:
        "A Button linked to your payment link works on any plan. Custom code in a Code Embed needs a paid Webflow plan that allows custom code.",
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
    { label: "Add a button to an HTML website", href: "/integrations/html-website" },
    { label: "Payment links without a website", href: "/integrations/payment-links" },
    { label: "Receive your first crypto payment, no code", href: "/guides/receive-first-crypto-payment-no-code" },
    { label: "Base network", href: "/networks/base" },
    { label: "Solana network", href: "/networks/solana" },
  ],
  limitations: [
    "Webflow orders are not updated: you match payments by the note in your Payvify dashboard.",
    "Custom code in a Code Embed needs a paid Webflow plan; a linked Button works on any plan.",
    "Prices are set in USD or EUR.",
    "Refunds are sent by you from your own wallet.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
