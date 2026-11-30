import type { VerticalArticleBody } from "../types";

const article: VerticalArticleBody = {
  slug: "event-ticketing-crypto-payments",
  title: "Crypto payments for event tickets at conferences, festivals and workshops",
  excerpt:
    "Event organisers lose margin to card disputes after the show and to payouts held until the event is over. Here is how to sell tickets with crypto invoices, hold seats, issue tickets from webhooks and check payments at the door.",
  meta_title: "Crypto payments for event tickets and conferences",
  meta_description:
    "How event organisers can sell tickets for crypto with invoices, seat holds, webhook-issued tickets, refunds from their own wallet and checks at the door.",
  focus_keyword: "crypto payments for event tickets",
  category: "E-Commerce & SaaS",
  tags: [
    "Event ticketing",
    "Invoices",
    "Webhooks",
    "Stablecoins",
    "Refund policy",
    "Consumer law",
  ],
  key_takeaways: [
    "Card payments for events carry disputes that can arrive after the show and payouts that processors often hold until it is over, which strains cash flow when deposits are due.",
    "With Payvify, attendees pay from their own wallet straight to the organiser's payout address for a {{fee_percent}} fee, and the money is in that wallet once the payment confirms.",
    "Create one invoice per basket with the event, ticket type, quantity and an attendee reference in its metadata, hold the seats until the invoice expires, and issue tickets only from a verified invoice.paid webhook.",
    "Refunds are sent from the organiser's own wallet, and consumer rules on cancelled events, clear terms, total prices and resale still apply whatever the payment method.",
  ],
  faqs: [
    {
      question: "What happens to held seats if an attendee does not pay?",
      answer:
        "Every invoice expires after a set window, {{invoice_expiry}} by default, and the API response includes the exact expires_at time. Hold the seats until then and release them if the invoice is still unpaid. If a payment for a released basket arrives anyway, issue the tickets when capacity remains or refund it from your wallet.",
    },
    {
      question: "Can a buyer reverse a crypto ticket payment after the event?",
      answer:
        "No. On-chain payments cannot be reversed by the payer or by Payvify, so there are no card-style chargebacks. You still owe refunds where your terms or the law require them, such as for a cancelled event, and you send them from your own wallet.",
    },
    {
      question: "Which coins work best for ticket sales?",
      answer:
        "Stablecoins: USDC or USDT on Base, Polygon, Arbitrum One, BNB Smart Chain or Solana for prices in USD, and EURC on Base or Solana for prices in EUR. They track the ticket's currency and count within seconds. Bitcoin works for presales, but one block takes about 10 minutes, which is slow for a door queue.",
    },
    {
      question: "How do door staff know a ticket was paid?",
      answer:
        "Create ticket codes only after a verified invoice.paid webhook, so a valid, unused code in your database is the proof. For walk-up sales, admit the attendee when your system shows the invoice as paid, not when they show a wallet screenshot.",
    },
    {
      question: "Does Payvify need attendee names or email addresses?",
      answer:
        "No. The API needs an amount and your order id, and metadata is optional. Keep personal details in your own system and put only a reference, such as a basket or attendee id, in metadata.",
    },
    {
      question: "Do consumer rules still apply when attendees pay in crypto?",
      answer:
        "Yes. The payment method does not change your duties on cancelled events, clear terms, total prices or resale. Payvify checks the payments, while the event's legal obligations, tax and refunds stay with you.",
    },
  ],
  sources: [
    {
      label: "Stripe: published online card pricing",
      url: "https://stripe.com/pricing",
    },
    {
      label: "European Commission: Consumer Rights Directive",
      url: "https://commission.europa.eu/law/law-topic/consumer-protection-law/consumer-contract-law/consumer-rights-directive_en",
    },
    {
      label: "Federal Register (GovInfo): FTC Trade Regulation Rule on Unfair or Deceptive Fees",
      url: "https://www.govinfo.gov/content/pkg/FR-2025-01-10/html/2024-30293.htm",
    },
    {
      label: "UK Consumer Rights Act 2015, Part 3 Chapter 5: Secondary ticketing",
      url: "https://www.legislation.gov.uk/ukpga/2015/15/part/3/chapter/5",
    },
    {
      label: "Circle: EURC",
      url: "https://www.circle.com/eurc",
    },
  ],
  author_name: "Payvify Research",
  author_role: "Payments research team",
  author_bio:
    "The Payvify team that studies payment costs, settlement times and regulation for merchants who accept crypto.",
  reviewer_name: "Payvify Product Team",
  reviewer_role: "Product and checkout team",
  reading_time_min: 10,
  schema_type: "Article",
  content: `Live events collect money long before they deliver anything. A conference sells passes months ahead, a festival pays venue and supplier deposits up front, and a workshop has one date to fill the room. When the payment provider holds that revenue until the event is over, or a buyer can dispute a ticket after attending, the organiser carries the risk twice.

This guide is for organisers of conferences, festivals, workshops, meetups and other ticketed events who want to accept crypto next to cards. It covers ticket invoices, seat holds, issuing tickets from webhooks, refunds, the consumer rules that still apply, checks at the door and bookkeeping.

## Why card payments are hard for event organisers

A ticket is paid today for a service delivered later, and card rules are built around that gap:

- **Disputes after the event.** Buyers can dispute a ticket for an event that was cancelled, changed or not as described, and some dispute after attending. A dispute can arrive long after the purchase.
- **Stolen cards.** Fraudsters buy tickets with stolen cards to resell them, and the cardholder's dispute often arrives after the tickets have been used.
- **Payout holds.** If an event is cancelled, the processor may end up funding refunds the organiser cannot pay. To limit that exposure, processors often hold payouts until after the event, keep a rolling reserve or cap monthly volume.
- **Cost on every ticket.** The standard published online card rate is 2.9% + $0.30 per successful domestic transaction, and international cards and currency conversion often add more. On a $250 conference pass that is $7.55, against {{fee_of:250}} for a {{fee_percent}} fee.

Bank transfers avoid disputes, but they are slow to match to orders and do not suit a buyer who decides the night before. The [crypto vs cards and wires comparison](/compare/crypto-vs-cards-and-wires) sets out the trade-offs.

## How a non-custodial ticket payment works

With Payvify, the attendee pays from their own wallet straight to your payout address. Payvify never holds the money: there is no Payvify balance, no withdrawal and no payout schedule, so nothing can be held back until the event is over. Revenue is in your wallet once the payment confirms, which helps when deposits fall due before doors open.

A ticket purchase runs in five steps:

1. The attendee picks tickets on your site, and your system holds the seats.
2. Your server creates an invoice priced in USD or EUR, with the event, ticket type, quantity and an attendee reference in its metadata.
3. The attendee opens the hosted payment page, picks a coin and network if you have not fixed them, and pays.
4. Payvify checks the token contract, the exact amount, your address and the confirmations, refuses a transaction already used for another invoice, and screens the paying wallet against sanctions and known-exploit lists.
5. When the payment is final, a signed \`invoice.paid\` webhook tells your server to issue the tickets.

Ticketing works much like [selling digital products](/solutions/digital-products): a fixed price, delivery right after payment and nothing to ship.

## Card processor, custodial gateway and Payvify compared

| Area | Card processor | Custodial crypto gateway | Payvify |
|---|---|---|---|
| Fees | Percentage plus fixed fee per ticket | Percentage, sometimes plus conversion or withdrawal fees | {{fee_percent}} per payment, no monthly or setup fee |
| Who holds the money | Processor or bank, until payout | The gateway, as your balance | Nobody: attendees pay your wallet directly |
| Disputes after the event | Possible, often months later | No card disputes | None: on-chain payments cannot be reversed |
| When funds arrive | Often held until after the event | When you withdraw, or on a schedule | When the payment confirms |
| Reserves | Common for future-dated sales | The balance can be frozen during reviews | No balance, so nothing to hold back |
| Signup | Underwriting with business documents | Usually business verification | No identity documents |
| Refunds | Through the processor, fee often kept | Often from the gateway balance | A new payment from your own wallet |
| Branding | Varies by provider | Often the provider's own page | Optional white-label, +{{wl_surcharge}} until {{wl_free_threshold}} settled, then free |

## Integration blueprint from basket to ticket

The [docs](/docs) list every field, and the [invoice lifecycle guide](/guides/rest-api-invoice-lifecycle-idempotent-checkout) walks through a full checkout with idempotent order handling. For ticketing the flow is:

1. **Model the inventory.** Keep events, ticket types, prices in USD or EUR and capacity on your server, and give each checkout basket a unique id.
2. **Hold seats and create the invoice.** Mark the seats as held, then call \`POST https://payvify.io/api/v1/invoices\` with the basket id as \`order_id\` and the ticket details in \`metadata\`. Save the returned \`invoice_id\` and \`expires_at\`.
3. **Use expiry as the reservation window.** Invoices expire after a set window, {{invoice_expiry}} by default. Hold the seats until \`expires_at\` and release them if the invoice is still unpaid. \`GET https://payvify.io/api/v1/invoices/<invoice_id>\` returns pending, confirming, paid or expired.
4. **Issue tickets only from the webhook.** Verify \`X-Payvify-Signature\`, check that the event is \`invoice.paid\`, then create unique ticket codes for the basket. Payvify makes up to five delivery attempts, so issue once per \`invoice_id\`. The \`success_url\` redirect is for the attendee's screen, not for issuing tickets.
5. **Plan for late payments.** A buyer can send funds just as the window closes, and an on-chain transfer cannot be recalled. If a paid notice arrives for seats you already released, issue the tickets when capacity remains, or refund the payment from your wallet.
6. **Send tickets with the terms.** Email the ticket codes with the date, the venue, the refund policy and the resale rules.

Creating the invoice for two standard passes priced in euros:

\`\`\`bash
curl -X POST https://payvify.io/api/v1/invoices \\
  -H "X-Payvify-Key: pvf_live_your_key" \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 250,
    "amount_currency": "EUR",
    "order_id": "basket_8841",
    "description": "2 standard passes, Product Summit",
    "callback_url": "https://tickets.example.com/webhooks/payvify",
    "success_url": "https://tickets.example.com/orders/basket_8841",
    "metadata": {
      "event_id": "evt_summit",
      "ticket_type": "standard",
      "quantity": 2,
      "attendee_ref": "att_5521"
    }
  }'
\`\`\`

Leave out \`currency\` and \`network\` and the attendee chooses on the payment page. Keep names and emails in your own system and put only references in metadata, as above.

## Coins and networks for ticket sales

Stablecoins fit tickets best because their value tracks the currency of the price. Price in USD and accept [USDC](/accept/usdc) or USDT on Base, Polygon, Arbitrum One, BNB Smart Chain or Solana, where a $250 pass is paid as exactly 250 tokens, or price in EUR and accept [EURC](/accept/eurc) on Base or Solana. Either way there is no exchange rate between the price on the page and the coin the attendee sends, which also keeps your books simple.

Speed matters with {{invoice_expiry,adj,a}} window and a queue at the door. By default EVM networks count a payment after 2 to 3 blocks, which takes seconds, and [Solana](/networks/solana) after a confirmed transaction, about a second. [Base](/networks/base) is a sensible default for both dollar and euro stablecoins. USDT on TRON counts after a solidified block, about a minute.

BTC, LTC, DOGE, ETH, POL, BNB, SOL and TRX are converted at the live rate when the attendee picks them. [Bitcoin](/networks/bitcoin) suits presales but is slow at the door, at about 10 minutes for one block. Litecoin takes about 5 minutes and Dogecoin about 6.

Watch the fee balance before a big on-sale. On Bitcoin, Litecoin, Dogecoin and TRON, and for ETH, POL and BNB sent as native coins, the whole payment reaches you and the {{fee_percent}} fee is added to your fee balance. When it reaches {{fee_limit}}, those methods pause until you pay it in USDC or USDT from the dashboard, and they come back once that payment confirms. Selling {{fee_limit_sales}} of tickets for Bitcoin is enough to reach {{fee_limit}}. USDC and USDT on the router networks, and all Solana payments, take the fee in the same transaction and keep working.

## Refunds, cancellations and attendee support

No chargebacks does not mean no refunds. It means refunds follow your written policy, set before the first ticket is sold. A clear ticket policy covers at least:

- **Cancelled event.** A full refund of the ticket price, and how quickly you send it.
- **Postponed or moved event.** Whether tickets carry over, and how to ask for a refund instead.
- **Attendee cannot come.** Whether tickets can be transferred to another name, resold through you or refunded up to a cut-off date.
- **Removal from the event.** What happens to the ticket if someone breaks the code of conduct.

Refunds are never automatic. On-chain payments cannot be reversed by the payer or by Payvify, so each refund is a new payment you send from your own wallet, usually in the coin and network the attendee used. Void the ticket codes before you send the money, confirm the receiving address through a channel tied to the order, and record the transaction hash. If you cancel a large event, plan the refund run like a payroll: check the wallet balance, send in batches and tell attendees when to expect their money. The [refund policy guide](/guides/chargeback-free-digital-goods-refund-policy) has wording you can adapt.

Support also needs a fast answer to "did my payment go through". Look up the invoice behind the attendee's order and check its status instead of asking for a screenshot.

## Checking payments at the door and closing the books

### At the door

A ticket code should exist only after a verified \`invoice.paid\` webhook. At the door, scan the code and check it against your own database: valid, not used, right event and right day. Mark it used on the first scan.

For walk-up sales, create the invoice from the door app, show the payment link as a QR code your app generates, and admit the attendee when your system shows the invoice as paid. Do not accept a wallet screenshot as proof: a sent transaction is not yet a final payment, and a screenshot can be old or edited. Stablecoins on EVM networks or Solana keep the queue moving. Download the list of valid codes before doors open in case the venue's connection drops.

### After the event

Export the ledger as CSV and reconcile it against ticket orders, door sales and refunds. Keep the transaction hash of every refund next to the original order. The [bookkeeping guide](/guides/crypto-bookkeeping-csv-ledgers-tax-readiness) explains how to prepare crypto records for your accountant.

## Compliance and your responsibilities

Payvify handles the payment checks: token contract, amount, address and confirmations, refusal of reused transactions, sanctions and known-exploit screening of payout addresses and paying wallets, and signed webhooks. It does not sell your tickets, hold funds, send refunds or insure you against losses. Signup needs no identity documents because Payvify never holds funds, but you stay responsible for the laws that apply to your event.

Consumer rules still apply when the buyer pays in crypto:

- **Cancelled events.** If you do not run the event, attendees are generally entitled to their money back.
- **Clear terms.** In the EU, the Consumer Rights Directive requires key information before purchase and a confirmation afterwards. Its right to withdraw from online purchases generally does not cover leisure services booked for a specific date, but that does not remove your duty to refund an event you cancel. Show the terms before payment in plain language, make them easy to read on a phone and with a screen reader, and link them from the ticket email.
- **Total prices.** In the US, the FTC's rule on unfair or deceptive fees requires anyone who offers, displays or advertises live-event tickets to show the total price, including mandatory fees.
- **Resale.** Rules differ by country. In the UK, the Consumer Rights Act 2015 requires resale listings on secondary ticketing platforms to show details such as the seat, any restrictions and the face value, and it limits when organisers can cancel resold tickets.

Other duties stay with you as well: VAT or sales tax on tickets, which is often due where the event takes place, and invoices that meet local rules; licences and permits for the event; age checks for adult-only events; data protection for attendee records; and the sanctions rules that apply to your business.

This article is general information, not legal or tax advice. Check the rules with a qualified adviser in each country where you sell tickets or hold events.

## Next steps

1. [Create an account](/register) and add a payout address for each network you plan to accept.
2. Test with a real $1 invoice paid in USDC on Base or Solana: the network fee is usually under a cent and the {{fee_percent}} fee is {{fee_of:1,cents}}, and the payment page, checks and webhook behave exactly as they will for attendees. Leave a second invoice unpaid to check that its seats are released when it expires.
3. Build the webhook handler with the [signature verification guide](/guides/hmac-sha256-webhook-verification-security-guide).
4. Publish your ticket terms, refund policy and resale rules before tickets go on sale.`,
};

export default article;
