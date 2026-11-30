import type { IntegrationPageEntry } from "../types";

const entry: IntegrationPageEntry = {
  slug: "squarespace",
  name: "Squarespace",
  category: "website-builder",
  method: "payment-link",
  metaTitle: "Accept Crypto Payments on Squarespace",
  metaDescription:
    "Add a Pay with crypto button to Squarespace with a Code Block or a Button block. USDC, USDT, Bitcoin and more, paid straight to your own wallet.",
  heroTitle: "Accept crypto payments on Squarespace",
  heroSubtitle:
    "Create a payment link in Payvify and add it to any Squarespace page as a button. Customers pay from their own wallet straight into yours, with no extension to install.",
  summary:
    "You create a Payvify payment link for a price, then add it to a Squarespace page: paste the button code into a Code Block, or link a Button block to it. Customers choose a coin on the Payvify payment page and pay. Each payment shows in your Payvify dashboard with the note you set.",
  bestFor: [
    "Squarespace sites selling services, classes, sessions or digital goods",
    "Deposits, retainers and donations paid in crypto",
    "Owners who want crypto next to their usual Squarespace checkout",
  ],
  requirements: [
    "A Squarespace site you can edit",
    "For the Code Block: a plan that allows custom code (Business or higher); the Button block works on every plan",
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
        "Open Payment links in the dashboard and click Create payment link:\n\n- Amount and Currency: the price, in USD or EUR\n- Let the customer change the amount: leave it unticked for a fixed price; tick it for donations or deposits\n- What is it for?: what the customer buys, for example `Yoga class pack, 10 sessions`\n- Coins: All coins on my store, or One coin\n\nA fixed price is locked: Payvify signs the amount, the currency and the note, and the page opened from the link shows them as set by you. Anyone who removes the signature can still pay another amount on your public page, so check the amount of each payment.",
      check: "Opening the new link shows the Payvify payment page with your price and note.",
    },
    {
      title: "Add the button with a Code Block",
      body:
        "Below the form, under Your payment link, click Copy button code. Payvify keeps no list of your links, so copy it now; creating a link with the same values again gives the same link. In Squarespace, edit the page, click an insert point or Add Block, choose Code, and paste the code. Leave Display Source off, so the button shows instead of the code. Click outside the block, then Save.\n\nCode Blocks that run custom code need a Business plan or higher. On other plans, use the Button block in the next step.",
      check: "In the page preview the button appears where you placed the block.",
    },
    {
      title: "Or add a Button block",
      body:
        "Click Copy link next to the payment link. In Squarespace, click Add Block > Button, type a label such as `Pay with crypto`, then click the link field, paste the payment link and turn on Open link in new tab. Save the page.",
      check: "Clicking the button opens the Payvify payment page in a new tab.",
    },
    {
      title: "Publish and make a $1 test payment",
      body:
        "Save and publish the page. Create a $1 payment link, open it from the live site and pay it with USDC on Base or Solana from your own wallet.\n\npayvify.io has no test network: this is a real payment of one dollar that lands in your own wallet. You need a little ETH on Base, or SOL on Solana, for the network fee.",
      check: "Payments in the Payvify dashboard shows the $1 payment as paid, with your note.",
    },
    {
      title: "Match each payment to the sale",
      body:
        "Payvify does not change anything in Squarespace. Each payment shows in Payments in the Payvify dashboard with its amount, coin, time and note. Use one link per product or price so the note tells you what was bought, and turn on Telegram notifications in the dashboard to hear about each confirmed payment.",
      check: "You can tell from the note in Payments which product each payment is for.",
    },
  ],
  coinsNote:
    "With All coins on my store, the customer picks any coin your store has a payout address for, on the Payvify payment page. With One coin, the link always asks for that coin, for example USDT on TRON.",
  troubleshooting: [
    {
      symptom: "The Code Block shows the code as text",
      cause: "Display Source is turned on, or the block is a Markdown block rather than a Code block.",
      fix: "Edit the block, turn Display Source off and make sure it is a Code block set to HTML.",
    },
    {
      symptom: "Squarespace says custom code is not available on your plan",
      cause: "Code Blocks with custom code need a Business plan or higher.",
      fix: "Use a Button block linked to the payment link instead: it needs no custom code.",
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
      question: "Does this work with Squarespace Commerce orders?",
      answer:
        "Not automatically. The button opens a Payvify payment page outside Squarespace, so Squarespace orders and bookings are not changed. You see each payment in your Payvify dashboard and deliver from there.",
    },
    {
      question: "Which Squarespace plan do I need?",
      answer:
        "Any plan works with a Button block linked to your payment link. Pasting the button code into a Code Block needs a plan that allows custom code, Business or higher.",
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
    { label: "Payment links without a website", href: "/integrations/payment-links" },
    { label: "Wix", href: "/integrations/wix" },
    { label: "Receive your first crypto payment, no code", href: "/guides/receive-first-crypto-payment-no-code" },
    { label: "Accept EURC", href: "/accept/eurc" },
    { label: "Accept USDT", href: "/accept/usdt" },
  ],
  limitations: [
    "Squarespace orders are not updated: you match payments by the note in your Payvify dashboard.",
    "Code Blocks with custom code need a Business plan or higher; Button blocks work on every plan.",
    "Prices are set in USD or EUR.",
    "Refunds are sent by you from your own wallet.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
