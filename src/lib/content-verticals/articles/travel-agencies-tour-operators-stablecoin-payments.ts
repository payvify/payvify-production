import type { VerticalArticleBody } from "../types";

const article: VerticalArticleBody = {
  slug: "travel-agencies-tour-operators-stablecoin-payments",
  title: "Stablecoin payments for travel agencies, tour operators and charter brokers",
  excerpt:
    "Long gaps between booking and departure lead card processors to hold reserves on travel businesses. Here is how agencies, tour operators and charter brokers can take deposits and balances in stablecoins without changing their duties to travellers.",
  meta_title: "Stablecoin payments for travel agencies and tour operators",
  meta_description:
    "How travel agencies and tour operators can take deposits and balances in USDC, USDT or EURC, handle expiry and refunds, and meet package travel duties.",
  focus_keyword: "stablecoin payments for travel agencies",
  category: "Payment Economics",
  tags: ["Travel", "Tour operators", "Deposits", "EURC", "Package travel", "Sanctions"],
  key_takeaways: [
    "Card processors often hold reserves or delay settlement for travel businesses, because money is taken months before departure and the processor carries refund risk until the trip happens.",
    "A stablecoin invoice is priced in USD or EUR and paid straight into the agency's own wallet, so a booking becomes a deposit invoice plus a balance invoice, each issued when the client is ready to pay.",
    "EURC fits euro-priced trips and USDC or USDT fit dollar trips. Volatile coins add price risk that matters on large bookings with fixed supplier costs.",
    "Package travel rules, insolvency protection, refund deadlines and sanctions duties apply whatever the payment method, and refunds are sent from the agency's own wallet.",
  ],
  faqs: [
    {
      question: "Can a client pay a deposit now and the balance later?",
      answer:
        "Yes. Create a deposit invoice at booking and a separate balance invoice when the balance falls due. Payvify does not take automatic debits, so the client pays each invoice from their own wallet.",
    },
    {
      question: "What happens if a client misses the payment window?",
      answer:
        "Invoices expire after a set window, {{invoice_expiry}} by default. Issue a new invoice with a new order ID and keep the booking reference in metadata, so both attempts tie to the same booking. Ask the client not to send funds to an expired invoice.",
    },
    {
      question: "Should a euro-priced tour be paid in EURC or USDC?",
      answer:
        "If the contract and your supplier costs are in euros, a euro invoice paid in EURC keeps the money in euros from price to payment. Accepting USDC on a euro price puts a EUR/USD exchange rate between the two, and you carry that currency risk.",
    },
    {
      question: "Does paying in stablecoins change a traveller's refund rights?",
      answer:
        "No. Package travel rules, your booking terms and other consumer law apply whatever the payment method. The difference is mechanical: you send refunds from your own wallet, because neither the traveller nor Payvify can reverse an on-chain payment.",
    },
    {
      question: "Does Payvify screen travellers for sanctions?",
      answer:
        "Payvify screens payout addresses and paying wallets against sanctions and known-exploit lists. It does not screen traveller names, suppliers or destinations, so those checks remain part of your own compliance process.",
    },
    {
      question: "Can we pay suppliers with the stablecoins we receive?",
      answer:
        "The funds are in your own wallet, so you can pay suppliers who accept stablecoins directly from it. Payvify does not convert to bank money or split payouts between parties, so a supplier who needs a bank transfer requires a separate service. Either way, the payment stays subject to your accounting and legal obligations.",
    },
  ],
  sources: [
    {
      label: "Your Europe: package travel and linked travel arrangements",
      url: "https://europa.eu/youreurope/citizens/travel/holidays/package-travel/index_en.htm",
    },
    {
      label: "UK Package Travel and Linked Travel Arrangements Regulations 2018",
      url: "https://www.legislation.gov.uk/uksi/2018/634/contents",
    },
    {
      label: "UK Civil Aviation Authority: ATOL protection",
      url: "https://www.caa.co.uk/atol-protection/",
    },
    {
      label: "US Treasury: Office of Foreign Assets Control (OFAC)",
      url: "https://ofac.treasury.gov/",
    },
    {
      label: "Published US pricing for online card payments",
      url: "https://stripe.com/us/pricing",
    },
  ],
  author_name: "Payvify Research",
  author_role: "Payments research team",
  author_bio:
    "The Payvify team that studies payment costs, settlement times and regulation for merchants who accept crypto.",
  reviewer_name: "Payvify Security Engineering",
  reviewer_role: "Security engineering team",
  reading_time_min: 11,
  schema_type: "Article",
  content: `A tour operator takes a deposit in March for a trip in September. A charter broker collects a five-figure balance six weeks before the client steps aboard. To a card processor, each payment is a promise that could become a refund claim long after the money has gone to hotels, guides and boat owners, which is why travel businesses so often meet reserves and delayed payouts.

This article covers stablecoin payments for travel agencies, tour operators and private charter brokers: deposit and balance invoices, coin choice, expiry, refunds, and the customer-protection duties that stay exactly where they were.

## Why card payments are hard for travel businesses

Three features of travel make card processors cautious.

- **The service comes much later.** Money is taken weeks or months before departure. If the business or a key supplier fails before the trip, travellers can dispute the charges and the processor may have to refund them. To cover that exposure, processors often hold a rolling reserve, delay settlement until after travel, or ask for collateral.
- **Clients and suppliers are international.** Clients abroad pay with foreign cards, and many card price lists add charges for international cards and currency conversion. The agency then pays hotels, ground handlers or yacht owners in USD or EUR, often by wire, and converts again. The comparison of [stablecoin settlement and SWIFT wires](/blog/b2b-stablecoin-settlement-vs-swift-wire-transfers) covers that supplier leg.
- **Tickets are large.** At a published US online card rate of 2.9% + $0.30, collecting a $12,000 charter balance costs $348.30 before any international or conversion surcharge. Payvify's {{fee_percent}} on the same amount is {{fee_of:12000}}.

For many operators the reserve hurts more than the fee: money held back on deposits cannot pay the supplier deposits for the same trips.

## How a stablecoin deposit and balance work

A Payvify invoice is priced in USD or EUR. The client pays from their own wallet straight to your payout address. Payvify never holds the money: there is no Payvify balance, no withdrawal and no payout schedule, so nothing can be frozen or held in reserve. The fee is {{fee_percent}} per payment, with no monthly or setup fee.

Before a payment counts, Payvify checks the token contract, exact amount, your address and confirmations, and refuses a transaction already used for another invoice. That takes seconds on Base, Polygon, Arbitrum One and BNB Smart Chain, about a second on Solana and about a minute on TRON.

There are no automatic debits, so a booking needs two invoices:

1. **A deposit invoice at booking.** For a €10,000 tour with a 30% deposit, that is €3,000, with a Payvify fee of €15.
2. **A balance invoice when the balance falls due.** The remaining €7,000 carries a €35 fee.

Send either one as a link to the hosted payment page, as a PDF invoice with a QR code for corporate clients, or from your booking system through the REST API. The public payment page at payvify.io/@yourname suits small extras, such as an added excursion.

### Invoice expiry and re-issuing

Invoices expire after a set window, {{invoice_expiry}} by default, so a balance invoice should not go out weeks before the due date. Two approaches work:

- Email a reminder linking to the client's booking page, where a "Pay balance" button creates the invoice at that moment.
- Create the invoice in the dashboard when the client confirms they are ready, for example during a call.

If an invoice expires unpaid, issue a new one with a new order ID, such as \`BK-2291-BAL-2\`, and keep the booking reference in \`metadata\`. Tell clients never to send funds to an expired invoice. What happens when a balance is late is a matter for your booking terms, not the payment method.

## Cards, custodial gateways and Payvify for travel payments

| | Card processor | Custodial crypto gateway | Payvify |
|---|---|---|---|
| Fees | Percentage plus fixed fee, often with international and conversion extras | Percentage fee, often plus conversion or withdrawal costs | {{fee_percent}} per payment, no monthly or setup fee |
| Custody | Holds funds until payout | Holds funds until you withdraw | None: the client pays your wallet |
| Reserves | Common when travel is months away | Possible under the gateway's terms | None: there is no balance to hold |
| When you have the money | Days later, or after travel if settlement is delayed | After a withdrawal request | On confirmation: seconds on most networks, about 10 minutes on Bitcoin |
| Chargebacks | Travellers can dispute through their bank | No card chargebacks, but balances can be frozen | None: payments cannot be reversed |
| Currency | Converted to your settlement currency, often with a markup | Varies by gateway | Priced in USD or EUR; paid in coins such as EURC or USDC |
| Signup | Underwriting and business documents | Usually identity checks | No identity documents; your legal duties stay with you |
| Refunds | The processor reverses the charge | Often paid from the gateway balance | A new payment from your own wallet |

Agencies that also invoice business clients can see [Payvify for agencies](/solutions/agencies).

## Integration blueprint: deposit now, balance later

1. **Add payout wallets** you control for each network you accept; Payvify checks each address's format and checksum before saving it. Turn on two-factor authentication so a payout-wallet change needs a one-time code, and follow the [treasury wallet security handbook](/guides/treasury-wallet-security-anti-phishing-handbook). A separate wallet for client prepayments helps tracking, but it is not a trust account or a bond.
2. **Keep the API key and webhook secret on your server.** Payvify encrypts both at rest with AES-256-GCM.
3. **Create the deposit invoice at booking** with \`POST https://payvify.io/api/v1/invoices\`, using the \`X-Payvify-Key\` and \`Content-Type: application/json\` headers. The HTTP 201 reply carries \`invoice_id\`, \`order_id\`, \`status\` "pending", \`payment_url\` and \`expires_at\`. Send the client to the \`payment_url\`.
4. **Confirm the booking from the webhook.** When the payment is final, Payvify POSTs JSON to your \`callback_url\` with \`X-Payvify-Event: invoice.paid\` and \`X-Payvify-Signature: sha256=<hex>\`, an HMAC-SHA256 of the raw body keyed with your webhook secret. Verify it, match \`order_id\` and \`metadata\` to the booking, then mark the deposit paid. Payvify makes up to five delivery attempts and the dashboard log can resend an event, so handle repeats safely.
5. **Create the balance invoice when the client is ready to pay**, with the balance amount and a new \`order_id\`.
6. **Use the status call as a backstop.** \`GET https://payvify.io/api/v1/invoices/<invoice_id>\` returns pending, confirming, paid or expired.

The balance invoice for a euro-priced tour, paid in EURC on Base:

\`\`\`bash
curl -X POST https://payvify.io/api/v1/invoices \\
  -H "X-Payvify-Key: pvf_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 7000,
    "amount_currency": "EUR",
    "currency": "EURC",
    "network": "base",
    "order_id": "BK-2291-BAL",
    "description": "Balance for booking BK-2291",
    "callback_url": "https://agency.example/webhooks/payvify",
    "success_url": "https://agency.example/bookings/BK-2291",
    "metadata": { "booking_ref": "BK-2291", "part": "balance" }
  }'
\`\`\`

The [API documentation](/docs) has the full reference, and the guides to the [invoice lifecycle](/guides/rest-api-invoice-lifecycle-idempotent-checkout) and [webhook verification](/guides/hmac-sha256-webhook-verification-security-guide) cover idempotency and signature checks.

## Choosing coins: EURC for euro trips, USDC or USDT for dollar trips

Match the coin to the currency of the price and, where you can, of your supplier costs.

- **EURC on Base or Solana** for euro-priced trips. A euro invoice paid in a euro stablecoin stays in euros from price to payment. See [accepting EURC](/accept/eurc).
- **USDC or USDT on Base, Polygon, Arbitrum One, BNB Smart Chain or Solana** for dollar trips. On the first four, the PayvifyRouter contract sends {{net_percent}} to you and {{fee_percent}} to Payvify in the same transaction; on Solana, the checkout builds one transaction with both transfers. See [accepting USDC](/accept/usdc) and the [Base network page](/networks/base).
- **USDT on TRON** if clients already hold it there. The whole payment reaches you and the {{fee_percent}} goes to your fee balance. Once it reaches {{fee_limit}}, TRON, Bitcoin, Litecoin, Dogecoin and native ETH, POL and BNB payments pause until you pay it in USDC or USDT from the dashboard. A $9,000 balance adds {{fee_of:9000}}, and {{fee_limit_sales}} of such payments is enough to reach {{fee_limit}}, so pay the fee balance as it builds up; router and Solana payments keep working. See [TRON](/networks/tron).

BTC, ETH, SOL and other coins with a market price are converted from the invoice price at the live rate when the client chooses them. After that, the value you hold moves with the market: if a coin fell 5% before you paid the supplier, a €20,000 booking would be worth €19,000. For large bookings with fixed supplier costs, fix the invoice to a stablecoin with \`currency\` and \`network\`.

Stablecoins are designed to track their currency, but they are not bank deposits, and their market price can differ slightly from the peg. Payvify does not convert to bank money, so plan how you will pay suppliers: in stablecoins where they accept them, or through a separate service that converts. The [stablecoin guide](/guides/understanding-stablecoins-usdc-usdt-eurc) compares USDC, USDT and EURC.

## Cancellations and refunds from your own wallet

On-chain payments cannot be reversed by the client or by Payvify. A refund is a new payment you send from your own wallet; nothing is automatic, and there is no escrow in between. What you owe travellers does not change.

Under the EU and UK package travel rules, a traveller can end the contract before departure, subject to an appropriate and justifiable termination fee, and can cancel free of charge when unavoidable and extraordinary circumstances at or near the destination significantly affect the trip. Refunds after termination are due without undue delay and no later than 14 days after the contract ends. If you cancel the package, the traveller is generally entitled to a full refund.

Write the mechanics into your booking terms:

- Termination fees by date, stated in the invoice currency.
- Stablecoin payments refunded in the same coin, on the same network.
- For volatile coins, whether refunds follow the invoice price or the coins received; the invoice price keeps refunds in line with the contract.
- A refund address confirmed in writing, a small test transfer before large refunds, and the transaction hash kept with the booking.

Complaints come straight to you, so name a contact, state a response time and keep supplier confirmations that show what was booked.

## Customer protection rules still apply

A stablecoin payment changes how money moves, not what the business owes its clients.

- **Package travel.** If you combine two or more types of travel service for the same trip, such as transport and accommodation, EU and UK rules may make you the organiser of a package, with duties on information, performance and the termination rights above.
- **Insolvency protection.** Organisers must provide security so that, if they become insolvent, travellers get their payments back and are repatriated when transport is included. In the UK that can be a bond, insurance or money held in trust, and businesses selling holidays that include flights generally need an ATOL from the Civil Aviation Authority.
- **United States.** Several states, for example California and Florida, have seller-of-travel laws that require registration and, in some cases, a trust account or a bond.
- **Dated travel services.** The general 14-day right to cancel online purchases usually does not cover dated services such as flights or hotel bookings, but your terms and the rules above still apply.

Assume a deposit paid in EURC or USDC is a customer prepayment like any other. Charter brokers whose contracts require client funds to sit in a stakeholder or escrow account must arrange that separately, because Payvify does not offer escrow.

## Compliance and your responsibilities

Payvify verifies each payment, screens payout addresses and paying wallets against sanctions and known-exploit lists, signs webhooks, and encrypts API keys and webhook secrets at rest. The PayvifyRouter contract caps its own fee at 5% and has not had a third-party audit. The [security page](/security) has more detail.

Payvify does not hold funds, convert to bank money, offer escrow, send refunds for you or check who your travellers are. Signup needs no identity documents because Payvify never holds funds, which leaves these duties with you:

- **Package travel and insolvency protection**, including any ATOL, bond or state registration your business needs.
- **Cancellation and refund terms** that meet the rules above.
- **Tax and invoicing**, including any special VAT scheme for travel services where you operate.
- **Licences** your business needs in the countries where you sell.
- **Sanctions.** Wallet screening covers addresses, not people or places. Screen client names, suppliers and destinations under the rules that apply to you, such as OFAC rules for US persons and the EU and UK lists; tourist travel to Cuba, for example, is restricted for US persons.
- **Identity or age checks** where the law or a supplier requires them.

This article is general information, not legal or tax advice.

## Next steps

1. Review your booking terms: deposit, balance date, termination fees and refund method.
2. Ask your bond provider, insurer or trustee how stablecoin prepayments are treated.
3. [Create an account](/register), add payout wallets and turn on two-factor authentication.
4. Test with a small real payment: create a $1 invoice and pay it with USDC on Base or Solana, where the network fee is under a cent and the {{fee_percent}} fee is {{fee_of:1,cents}}. The payment page, checks and webhook behave exactly as they will for travellers.

The [fee calculator](/#calculator) shows what {{fee_percent}} means on your own booking values.`,
};

export default article;
