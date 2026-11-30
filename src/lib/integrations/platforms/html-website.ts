import type { IntegrationPageEntry } from "../types";

const entry: IntegrationPageEntry = {
  slug: "html-website",
  name: "HTML website",
  category: "no-code",
  method: "payment-link",
  metaTitle: "Add a Crypto Payment Button to Any Website",
  metaDescription:
    "Paste a Pay with crypto button into any HTML page, static site or template. USDC, USDT, Bitcoin and more, paid straight to your own wallet.",
  heroTitle: "Add a crypto payment button to any website",
  heroSubtitle:
    "For hand-written HTML, static site generators and site templates: copy the button code from your Payvify dashboard and paste it where the button should appear.",
  summary:
    "You create a Payvify payment link for a price and paste its button code into your HTML. The button opens the Payvify payment page, where the customer chooses a coin and pays from their own wallet into yours. Each payment shows in your Payvify dashboard with the note you set.",
  bestFor: [
    "Hand-made sites, static sites (Hugo, Jekyll, Eleventy, Astro) and templates",
    "Freelancers and small studios that list a few prices",
    "Anyone who can edit an HTML file but does not want to write server code",
  ],
  requirements: [
    "Access to your site's HTML files or templates, and a way to upload them",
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
        "Open Payment links in the dashboard and click Create payment link:\n\n- Amount and Currency: the price, in USD or EUR\n- Let the customer change the amount: leave it unticked for a fixed price\n- What is it for?: what the customer buys, for example `Logo design`\n- Coins: All coins on my store, or One coin\n\nA fixed price is locked: Payvify signs the amount, the currency and the note, and the page opened from the link shows them as set by you. Anyone who removes the signature can still pay another amount on your public page, so check the amount of each payment.",
      check: "Your payment link appears below the form, and opening the link shows the Payvify payment page with your price and note.",
    },
    {
      title: "Copy the button code",
      body:
        "Below the form, under Your payment link, click Copy button code. Payvify keeps no list of your links, so copy it now; creating a link with the same values again gives the same link. The code is one HTML link with its styles written inline, so it looks the same on any site and needs no stylesheet or script.",
      check: "Your clipboard holds HTML that starts with `<a` and contains `payvify.io/@` followed by your username.",
    },
    {
      title: "Paste it into your page and upload",
      body:
        "Open the HTML file or template in your editor, paste the code where the button should appear (see the first sample below) and save. Upload the file the way you usually do: FTP, your host's file manager, or a deploy from Git.\n\n- Static site generators: paste the code into the template or the Markdown file if your generator allows raw HTML there.\n- You can also write your own link and style it with your CSS (second and third samples).",
      check: "The live page shows the button, and clicking it opens the Payvify payment page.",
    },
    {
      title: "Make a $1 test payment",
      body:
        "Create a $1 payment link, open it from your live page and pay it with USDC on Base or Solana from your own wallet.\n\npayvify.io has no test network: this is a real payment of one dollar that lands in your own wallet. You need a little ETH on Base, or SOL on Solana, for the network fee.",
      check: "Payments in the Payvify dashboard shows the $1 payment as paid, with your note.",
    },
    {
      title: "Match each payment to the sale",
      body:
        "Each payment shows in Payments in the Payvify dashboard with its amount, coin, time and note. Use one link per product or price so the note tells you what was bought, and turn on Telegram notifications in the dashboard to hear about each confirmed payment. If you need orders to update on their own, a developer can use the API instead.",
      check: "You can tell from the note in Payments which product each payment is for.",
    },
  ],
  codeSamples: [
    {
      label: "Where the copied button code goes",
      language: "html",
      code: `<section class="price">
  <h2>Logo design</h2>
  <p>49.00 USD, paid in crypto from any wallet.</p>

  <!-- Paste the code from Payment links > Copy button code here. -->
</section>`,
    },
    {
      label: "Your own link to your public profile (the customer types any amount)",
      language: "html",
      code: `<a href="https://payvify.io/@yourname" target="_blank" rel="noopener">
  Pay with crypto
</a>`,
    },
    {
      label: "A prefilled link the customer can still change",
      language: "html",
      code: `<!-- Without a signature these values are only a suggestion: the customer can change them.
     For a fixed price, use a link created in the dashboard with the amount locked. -->
<a href="https://payvify.io/@yourname?amount=49&amp;cur=USD&amp;note=Logo%20design"
   target="_blank" rel="noopener">
  Pay 49 USD in crypto
</a>`,
    },
  ],
  coinsNote:
    "With All coins on my store, the customer picks any coin your store has a payout address for, on the Payvify payment page. With One coin, the link always asks for that coin, for example USDC on Solana.",
  troubleshooting: [
    {
      symptom: "The page shows the code instead of a button",
      cause: "The code was pasted into a place that escapes HTML, such as a Markdown file whose generator does not allow raw HTML.",
      fix: "Paste it into the HTML template, or turn on raw HTML for that file in your generator's settings.",
    },
    {
      symptom: "The button looks different from your site",
      cause: "The copied code carries its own inline styles.",
      fix: "Keep the link address and write your own `<a>` with your site's classes, as in the second and third samples.",
    },
    {
      symptom: "The customer can change the price",
      cause: "The link has no `sig=` part: it was typed by hand or created with Let the customer change the amount ticked.",
      fix: "Create the link in the dashboard with the amount locked and use the copied link exactly as it is.",
    },
    {
      symptom: "The payment page does not open inside your page",
      cause: "Payvify payment pages refuse to load inside frames and iframes, for security.",
      fix: "Link to the payment page instead of framing it, ideally with `target=\"_blank\"` so it opens in a new tab.",
    },
    {
      symptom: "A payment stays pending",
      cause: "The customer has not finished paying, or the invoice window ({{invoice_expiry}} by default) ended first.",
      fix: "Wait for the status to change. If the invoice expired, the customer can open the link again: each visit starts a new invoice.",
    },
  ],
  faqs: [
    {
      question: "Do I need a server or any code besides the button?",
      answer:
        "No. The button is a link to a Payvify page, so a static site is enough. You only need server code if you want orders to update automatically; the developer guides show how.",
    },
    {
      question: "What is the difference between a locked and an editable link?",
      answer:
        "A link made in the dashboard with the amount locked carries a signature (the sig= part), so the payment page keeps the amount, the currency, the note and the coin as you set them. Without a signature the values in the link are only a suggestion the customer can change. Your public profile at payvify.io/@yourname always lets the customer type any amount.",
    },
    {
      question: "Can I change the button's look?",
      answer:
        "Yes. The copied code uses inline styles you can edit, or you can write your own link with the same address and style it with your CSS.",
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
    { label: "PHP integration with order updates", href: "/integrations/php" },
    { label: "Public payment profile and open-amount links", href: "/guides/public-payment-profile-and-open-amount-links" },
    { label: "Accept USDC", href: "/accept/usdc" },
    { label: "Security", href: "/security" },
  ],
  limitations: [
    "Orders on your site are not updated: you match payments by the note in your Payvify dashboard.",
    "Prices are set in USD or EUR.",
    "Payment pages cannot be shown inside a frame on your site.",
    "Refunds are sent by you from your own wallet.",
  ],
  updatedAt: "2026-11-30",
};

export default entry;
