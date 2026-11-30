import type { IntegrationPageEntry } from "../types";

const entry: IntegrationPageEntry = {
  slug: "payment-links",
  name: "Payment links",
  category: "no-code",
  method: "payment-link",
  metaTitle: "Crypto Payment Links and QR Codes",
  metaDescription:
    "Get paid in crypto without a website: share a Payvify payment link or QR code by email, chat, social bio or invoice. Paid to your own wallet.",
  heroTitle: "Crypto payment links and QR codes, no website needed",
  heroSubtitle:
    "Create a link for a price, or share your public profile for any amount. Send it by email or chat, put it in your bio or on an invoice, or print its QR code.",
  summary:
    "A payment link opens a Payvify payment page where the customer chooses a coin and pays from their own wallet into yours. Links can fix the amount and the note, or let the customer type them. Your public profile at payvify.io/@yourname takes any amount at any time.",
  bestFor: [
    "Freelancers, consultants and creators who invoice by email or chat",
    "Selling on social media, in communities and in messaging apps",
    "In-person sales and events, with a printed QR code",
    "Sending a payment request with a PDF invoice",
  ],
  requirements: [
    "A free Payvify account with a store and at least one payout address",
    "Nothing else: no website, plugin or code",
    "About 5 minutes",
  ],
  timeMinutes: 5,
  difficulty: "Beginner",
  steps: [
    {
      title: "Create your Payvify account",
      body:
        "Open `payvify.io/register`, choose a username and a password, paste a wallet address that starts with `0x` and name your store. Your username becomes your public profile address, `payvify.io/@yourname`.\n\n- The `0x` address receives payments on Base, Polygon, Arbitrum One and BNB Smart Chain.\n- Payvify then shows a personal access key that starts with `pvf_user_`, once. Save it in your password manager: you need it with your username and password every time you sign in.",
      check: "You can sign in, and `payvify.io/@yourname` opens your public payment page.",
    },
    {
      title: "Add a payout address for every coin you want",
      body:
        "On the dashboard home page, find Payment methods and click Add a payout address next to each network you want to accept: Solana, Bitcoin, Litecoin, Dogecoin or TRON. Use addresses from a wallet you control.",
      check: "Each coin you want shows as active in Payment methods.",
    },
    {
      title: "Decide between a locked link and your profile",
      body:
        "- A locked link fixes the price, the currency and the note, for example `Logo design, 49 USD`. Payvify signs them, so the page opened from the link shows them as set by you. Use it for set prices and for invoices, and check the amount of each payment: anyone who removes the signature can pay another amount.\n- An editable link suggests an amount the customer can change: tick Let the customer change the amount. Use it for tips, deposits and donations.\n- Your public profile `payvify.io/@yourname` always works for any amount: the customer types the amount and a note.",
      check: "You know which kind of link each product or request needs.",
    },
    {
      title: "Create the payment link",
      body:
        "Open Payment links in the dashboard and click Create payment link:\n\n- Amount and Currency: the price, in USD or EUR\n- Let the customer change the amount: unticked for a locked price\n- What is it for?: what the payment is for, for example `Invoice 2026-118, brand identity`\n- Coins: All coins on my store, or One coin if you want a single coin\n\nPayment links do not expire. Payvify keeps no list of them: the link is shown once, under Your payment link below the form, and creating a link with the same values again gives the same link.",
      check: "Your payment link appears below the form, and opening the link shows the Payvify payment page with your price and note.",
    },
    {
      title: "Share the link",
      body:
        "Under Your payment link, click Copy link and paste it wherever your customers are:\n\n- Email and email signatures\n- WhatsApp, Telegram, Signal, Discord or Slack messages\n- Your bio on Instagram, TikTok, X, LinkedIn or YouTube\n- Invoices and quotes: add the link next to the total in your PDF\n\nFor websites, Copy button code gives a ready-made button; see the guides for Wix, Squarespace, Webflow, WordPress and HTML.",
      check: "The link opens the payment page when you tap it from your phone.",
    },
    {
      title: "Print or attach the QR code",
      body:
        "Click Download QR code to save the link as a PNG image. Put it on a printed invoice, a flyer, a market stall sign or a counter card, or attach it to a PDF. Customers scan it with their phone camera or wallet app.\n\nPrint it at least 3 cm wide and test the scan before printing many copies.",
      check: "Scanning the printed code with your phone opens the payment page.",
    },
    {
      title: "Make a $1 test payment",
      body:
        "Create a $1 link and pay it yourself with USDC on Base or Solana from your own wallet.\n\npayvify.io has no test network: this is a real payment of one dollar that lands in your own wallet. You need a little ETH on Base, or SOL on Solana, for the network fee.",
      check: "Payments in the Payvify dashboard shows the $1 payment as paid, with your note.",
    },
    {
      title: "Follow your payments",
      body:
        "Each payment shows in Payments in the Payvify dashboard with its amount, coin, time, note and transaction. Turn on Telegram notifications in the dashboard to get a message for each confirmed payment, and use Reports for monthly statements and CSV files for your accounts.",
      check: "You can find each payment and its note in Payments.",
    },
  ],
  coinsNote:
    "With All coins on my store, the customer picks any coin your store has a payout address for, on the payment page. With One coin, the link always asks for that coin. Your public profile offers every coin your store can accept.",
  troubleshooting: [
    {
      symptom: "The customer can change the amount of a link that should be fixed",
      cause: "The link was created with Let the customer change the amount ticked, or someone removed its `sig=` part.",
      fix: "Create a new link with the box unticked and send it exactly as copied. If anyone edits a locked link, its signature no longer matches and the values stop being locked.",
    },
    {
      symptom: "The link was shortened and now fails",
      cause: "Some link shorteners or chat apps cut long addresses or change their characters.",
      fix: "Send the full copied link, or share the QR code instead.",
    },
    {
      symptom: "The QR code does not scan",
      cause: "It was printed too small, on a glossy surface, or cropped.",
      fix: "Print it larger with a white margin around it, and test with two different phones.",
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
      question: "Do payment links expire?",
      answer:
        "No. A link keeps working until you stop using it. Each time someone opens it and pays, Payvify creates a new invoice that stays open for the invoice window, {{invoice_expiry}} by default.",
    },
    {
      question: "Can someone change the price in my link?",
      answer:
        "Not without it showing. Payvify signs the amount, the currency, the note and the coin of a locked link; if anyone edits them, the signature no longer matches and the page stops presenting the values as set by you. Editable links and your public profile let the customer choose the amount on purpose, so always check the amount of each payment in your dashboard.",
    },
    {
      question: "How do I know who paid?",
      answer:
        "Payvify shows each payment with its amount, coin, time and note, but not the customer's name: blockchains only show wallet addresses. Use one link per customer or invoice, with the invoice number in What is it for?, or ask the customer to type their name in the note of an editable link.",
    },
    {
      question: "What does it cost?",
      answer:
        "{{fee_percent}} per payment and no monthly fee. On USDC and USDT on Base, Polygon, Arbitrum and BNB Smart Chain, and on every Solana coin, the fee is split off inside the payment. On Bitcoin, Litecoin, Dogecoin, TRON and the native coins ETH, POL and BNB you receive the full amount and the fee is added to your fee balance. EURC on Base is split inside the payment only when the Payvify router contract lists EURC; otherwise its fee goes on your fee balance too.",
    },
    {
      question: "Can I bill in euros?",
      answer:
        "Yes. Choose EUR as the currency. A customer paying with EURC pays exactly that many euros; other coins are converted at the live rate when the customer picks the coin.",
    },
    {
      question: "How do refunds work?",
      answer:
        "Payvify never holds the money, so it cannot reverse a payment. Send the refund from your own wallet to an address the customer gives you.",
    },
    {
      question: "What happens if the customer sends too little?",
      answer:
        "The invoice is only marked paid when the full amount arrives. A smaller payment leaves it pending until it expires; the coins sent are already in your wallet, so you can refund them or agree the difference with the customer.",
    },
  ],
  related: [
    { label: "All integrations", href: "/integrations" },
    { label: "Public payment profile and open-amount links", href: "/guides/public-payment-profile-and-open-amount-links" },
    { label: "Receive your first crypto payment, no code", href: "/guides/receive-first-crypto-payment-no-code" },
    { label: "Solutions for freelancers", href: "/solutions/freelancers" },
    { label: "Solutions for creators", href: "/solutions/creators" },
    { label: "Add a button to a website", href: "/integrations/html-website" },
  ],
  limitations: [
    "Payments are not linked to an order system: you match them by the note in your dashboard.",
    "Amounts are set in USD or EUR.",
    "Payvify does not know the customer's name or email unless the customer writes it in the note.",
    "Refunds are sent by you from your own wallet.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
