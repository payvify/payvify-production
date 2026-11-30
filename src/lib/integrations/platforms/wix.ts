import type { IntegrationPageEntry } from "../types";

const entry: IntegrationPageEntry = {
  slug: "wix",
  name: "Wix",
  category: "website-builder",
  method: "payment-link",
  metaTitle: "Accept Crypto Payments on Wix",
  metaDescription:
    "Add a Pay with crypto button to any Wix page with Embed HTML or a Wix button. USDC, USDT, Bitcoin and more, paid straight to your own wallet.",
  heroTitle: "Accept crypto payments on Wix",
  heroSubtitle:
    "Create a payment link in Payvify, then add it to your Wix site as a button. No app to install and no code to write: customers pay from their own wallet straight into yours.",
  summary:
    "You create a Payvify payment link for a price, then paste its button code into a Wix Embed HTML element, or link a normal Wix button to it. Customers open the Payvify payment page, choose a coin and pay. Each payment shows in your Payvify dashboard with the note you set, so you can match it to the sale.",
  bestFor: [
    "Wix sites that sell services, sessions, commissions or digital goods",
    "Accepting deposits and donations in crypto",
    "Owners who want crypto without changing their Wix store setup",
  ],
  requirements: [
    "A Wix site you can edit in the Wix Editor or Wix Studio",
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
        "Open Payment links in the dashboard and click Create payment link:\n\n- Amount and Currency: the price, in USD or EUR\n- Let the customer change the amount: leave it unticked for a fixed price; tick it for donations or deposits, where the customer types the amount\n- What is it for?: what the customer buys, for example `Portrait session, 1 hour`\n- Coins: All coins on my store, or One coin if you want a single coin\n\nA fixed price is locked: Payvify signs the amount, the currency and the note, and the page opened from the link shows them as set by you. Anyone who removes the signature can still pay another amount on your public page, so check the amount of each payment.",
      check: "Your payment link appears below the form, and opening the link shows the Payvify payment page with your price and note.",
    },
    {
      title: "Copy the button code",
      body:
        "Below the form, under Your payment link, click Copy button code. Payvify keeps no list of your links, so copy it now; creating a link with the same values again gives the same link. The code is a small piece of HTML: a styled link to your payment page, with nothing else to install.\n\nIf you prefer a native Wix button, click Copy link instead and use it in the alternative step below.",
      check: "Your clipboard holds HTML that starts with `<a` and contains `payvify.io/@` followed by your username.",
    },
    {
      title: "Paste it into Wix with Embed HTML",
      body:
        "In the Wix Editor, open the page and click Add Elements, then Embed Code > Embed HTML. Click Enter Code, choose Code, paste the button code and click Update. Drag the box where the button should appear and resize it so the whole button shows.\n\nWix shows embedded code inside a frame. Payvify payment pages refuse to load inside frames, for security, so the link must open a new tab: check that the code contains `target=\"_blank\"` and add it inside the `<a` tag if it does not.",
      check: "In Preview, clicking the button opens the Payvify payment page in a new tab.",
    },
    {
      title: "Alternative: link a Wix button",
      body:
        "Click Add Elements > Button and pick a style. Click the button, choose the link icon, select Web Address, paste the payment link and set it to open in a new window. Change the button text to something clear, such as `Pay with crypto`.",
      check: "In Preview, the button opens the Payvify payment page in a new tab.",
    },
    {
      title: "Publish and make a $1 test payment",
      body:
        "Click Publish. Create a $1 payment link, open it on the live site and pay it with USDC on Base or Solana from your own wallet.\n\npayvify.io has no test network: this is a real payment of one dollar that lands in your own wallet. You need a little ETH on Base, or SOL on Solana, for the network fee.",
      check: "Payments in the Payvify dashboard shows the $1 payment as paid, with your note.",
    },
    {
      title: "Match each payment to the sale",
      body:
        "Payvify does not change anything in Wix. Each payment shows in Payments in the Payvify dashboard with its amount, coin, time and note. Use one link per product or price so the note tells you what was bought, and turn on Telegram notifications in the dashboard to hear about each confirmed payment.",
      check: "You can tell from the note in Payments which product each payment is for.",
    },
  ],
  coinsNote:
    "With All coins on my store, the customer picks any coin your store has a payout address for, on the Payvify payment page. With One coin, the link always asks for that coin, for example USDC on Solana.",
  troubleshooting: [
    {
      symptom: "Clicking the button shows an empty box or nothing happens",
      cause: "The link opens inside Wix's frame, and the Payvify payment page refuses to load inside frames.",
      fix: "Add `target=\"_blank\"` inside the `<a` tag of the embedded code, or use a Wix button set to open in a new window.",
    },
    {
      symptom: "The button is cut off",
      cause: "The Embed HTML box is smaller than the button.",
      fix: "Select the box in the editor and drag its handles until the whole button shows, on desktop and on the mobile view.",
    },
    {
      symptom: "The amount can be changed by the customer",
      cause: "The link was created with Let the customer change the amount ticked.",
      fix: "Create a new link with the box unticked and replace the code on the page.",
    },
    {
      symptom: "A payment stays pending",
      cause: "The customer has not finished paying, or the invoice window ({{invoice_expiry}} by default) ended first.",
      fix: "Wait for the status to change. If the invoice expired, the customer can open the link again: each visit starts a new invoice.",
    },
    {
      symptom: "A coin is missing on the payment page",
      cause: "Your store has no payout address for that network, or the coin is paused.",
      fix: "Add the address in Payment methods. Coins whose fee goes on your fee balance, such as Bitcoin, Litecoin, Dogecoin, TRON and the native coins ETH, POL and BNB, also pause while the balance is {{fee_limit}} or more, until you pay it from the dashboard.",
    },
  ],
  faqs: [
    {
      question: "Do I need a Wix app or a premium plan?",
      answer:
        "No app is needed. Embed HTML and buttons with a web address work in the Wix Editor; a published site on your own domain needs a premium Wix plan, as for anything else on Wix.",
    },
    {
      question: "Does this update my Wix Stores orders?",
      answer:
        "No. The button opens a Payvify payment page outside Wix, so Wix Stores orders and bookings are not changed. You see each payment in your Payvify dashboard and deliver from there.",
    },
    {
      question: "What is the difference between a locked and an editable link?",
      answer:
        "A locked link fixes the amount, the currency, the note and the coin choice: Payvify signs them, and the page opened from the link shows them as set by you. If anyone edits the link or removes its signature, the values become a suggestion the customer can change, so check the amount of each payment. An editable link, made with Let the customer change the amount ticked, only fills in a suggestion the customer can change. Your public profile at payvify.io/@yourname always lets the customer type any amount.",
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
    {
      question: "Can customers pay in euros?",
      answer:
        "Yes. Choose EUR as the currency of the link. A customer paying with EURC pays exactly that many euros; other coins are converted at the live rate when the customer picks the coin.",
    },
  ],
  related: [
    { label: "All integrations", href: "/integrations" },
    { label: "Payment links without a website", href: "/integrations/payment-links" },
    { label: "Squarespace", href: "/integrations/squarespace" },
    { label: "Receive your first crypto payment, no code", href: "/guides/receive-first-crypto-payment-no-code" },
    { label: "Accept USDC", href: "/accept/usdc" },
    { label: "Accept Bitcoin", href: "/accept/btc" },
  ],
  limitations: [
    "Wix orders and bookings are not updated: you match payments by the note in your Payvify dashboard.",
    "Prices are set in USD or EUR.",
    "Embedded code runs inside a frame, so the payment page always opens in a new tab.",
    "Refunds are sent by you from your own wallet.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
