import type { VerticalArticleBody } from "../types";

const article: VerticalArticleBody = {
  slug: "online-courses-coaching-crypto-payments",
  title: "How to accept crypto payments for coaching, courses and cohort programmes",
  excerpt:
    "Card processors often treat high-ticket coaching as high risk. This guide shows how to sell a $2,000 to $10,000 programme with stablecoin invoices, deliver access from a webhook, and handle refunds and consumer law properly.",
  meta_title: "Accept crypto payments for coaching and online courses",
  meta_description:
    "How coaches and course creators can sell $2,000 to $10,000 programmes with stablecoin invoices, instalments, webhook access and a clear refund policy.",
  focus_keyword: "accept crypto payments for coaching",
  category: "Global Freelancing",
  tags: ["Coaching", "Online courses", "Stablecoins", "Instalments", "Refund policy", "Webhooks"],
  key_takeaways: [
    "Card processors often treat high-ticket coaching as high risk because clients pay upfront for months of delivery, and disputes claiming the service was not delivered are hard to answer.",
    "A stablecoin invoice fixes the price in USD or EUR and is paid straight into your own wallet at a {{fee_percent}} fee. Instalments are separate invoices, because there are no automatic debits.",
    "A signed invoice.paid webhook can open course access automatically, while refunds are new payments you send from your own wallet under a written policy.",
    "Irreversible payments do not switch off consumer law: cancellation rights, honest marketing, tax and record-keeping still apply, and the CSV ledger supports the bookkeeping.",
  ],
  faqs: [
    {
      question: "Can clients pay a coaching programme in instalments with stablecoins?",
      answer:
        "Yes, as a series of separate invoices. Payvify has no automatic recurring debits, so you send each instalment on its due date or let your system create it when the client clicks to pay. Give each instalment its own order ID so your records show exactly what was paid.",
    },
    {
      question: "Why did a client's payment link stop working?",
      answer:
        "Invoices expire after a set window, {{invoice_expiry}} by default. A link sent days before the client is ready may have expired by the time they open it. Create a new invoice when they are ready, and ask them not to send funds to an expired one.",
    },
    {
      question: "Can a client reverse a stablecoin payment like a card chargeback?",
      answer:
        "No. On-chain payments cannot be reversed by the payer or by Payvify, and there is no chargeback process. Refunds are new payments you send from your own wallet, and your refund policy and consumer law decide when one is due.",
    },
    {
      question: "Do cancellation rights apply to online courses and coaching?",
      answer:
        "Often, when the client is a consumer buying at a distance. In the EU and UK the usual period is 14 days; for digital content the right can end once access starts with the client's express consent and acknowledgement, and for services started early at the client's request you can usually charge for what you delivered. Check the rules in each market you sell into.",
    },
    {
      question: "Which coin should I ask for on a $5,000 programme?",
      answer:
        "A stablecoin, such as USDC or USDT on Base, Polygon, Arbitrum One, BNB Smart Chain or Solana, or EURC if you price in euros. Coins with a market price are converted at the live rate when the client chooses them, so you then carry the price movement until you spend or convert them.",
    },
    {
      question: "Does Payvify check who my clients are?",
      answer:
        "No. Payvify screens paying wallets and payout addresses against sanctions and known-exploit lists, but it does not verify the identity of your clients. If your programme or market requires identity or age checks, run them in your own enrolment process.",
    },
  ],
  sources: [
    {
      label: "Published US pricing for online card payments",
      url: "https://stripe.com/us/pricing",
    },
    {
      label: "Your Europe: returns and the right of withdrawal",
      url: "https://europa.eu/youreurope/citizens/consumers/shopping/returns/index_en.htm",
    },
    {
      label: "UK Consumer Contracts (Information, Cancellation and Additional Charges) Regulations 2013",
      url: "https://www.legislation.gov.uk/uksi/2013/3134/contents",
    },
    {
      label: "US Federal Trade Commission: the Cooling-Off Rule",
      url: "https://consumer.ftc.gov/articles/buyers-remorse-ftcs-cooling-rule-may-help",
    },
    {
      label: "US Federal Trade Commission: advertising and marketing guidance for businesses",
      url: "https://www.ftc.gov/business-guidance/advertising-marketing",
    },
  ],
  author_name: "Payvify Research",
  author_role: "Payments research team",
  author_bio:
    "The Payvify team that studies payment costs, settlement times and regulation for merchants who accept crypto.",
  reviewer_name: "Payvify Product Team",
  reviewer_role: "Product and checkout team",
  reading_time_min: 11,
  schema_type: "Article",
  content: `A $6,000 coaching programme is awkward to sell by card. The client pays on day one, the value arrives over twelve weeks of calls and modules, and a client who later tells their bank the service never happened can pull the money back months later. Many processors respond with reserves, delayed payouts or a closed account.

This article is for course creators, cohort operators and coaches who want to accept crypto payments for coaching and courses priced from $2,000 to $10,000. It covers invoices, automatic access, refunds and the legal duties that stay with you.

## Why card processors treat high-ticket coaching as high risk

Processors ask how much they might have to pay back if customers dispute or the merchant disappears. High-ticket coaching scores badly on three counts.

- **The delivery gap is long.** The client pays upfront for weeks or months of service, so the processor is exposed until the last session.
- **Disputes are hard to answer.** Typical claims are that the service was not provided or not as described, and a coaching call is harder to prove than a parcel delivery.
- **Results-based marketing draws complaints.** Programmes that promise income or investment returns attract disputes when results differ.

The [article on why processors freeze merchant accounts](/blog/why-payment-processors-freeze-merchant-accounts) explains the reserves, delays and reviews that follow.

Cost adds up too. At a published US online card rate of 2.9% + $0.30, collecting $5,000 costs $145.30 before international card, conversion or dispute fees. At Payvify's {{fee_percent}}, it costs {{fee_of:5000}}. Cards still suit many clients; stablecoins add a second route for clients who hold digital dollars or euros.

## How a stablecoin invoice works for a $2,000 to $10,000 programme

A Payvify invoice is priced in USD or EUR, whatever coin the client pays with. The client pays from their own wallet straight to your payout address. Payvify never holds the money: there is no Payvify balance, withdrawal or payout schedule, so there is nothing to freeze. The fee is {{fee_percent}} per payment, with no monthly or setup fee.

Before a payment counts, Payvify checks the token contract, exact amount, your address and confirmations, and refuses a transaction already used for another invoice. That takes seconds on Base, Polygon, Arbitrum One and BNB Smart Chain, and about a second on Solana.

Send it in whichever way fits your sales process:

- **A payment link** to the hosted payment page, sent at the end of an enrolment call.
- **A PDF invoice with a QR code**, for clients whose company pays.
- **Your public payment page** at payvify.io/@yourname, a permanent link for your site. The [guide to public payment profiles and open-amount links](/guides/public-payment-profile-and-open-amount-links) explains when an open amount makes sense.
- **The REST API**, if your enrolment system should create invoices itself.

Invoices expire after a set window, {{invoice_expiry}} by default. Create the invoice when the client is ready to pay, and issue a fresh one if the window passes.

### Instalments are separate invoices

There are no pull payments or automatic debits, so a payment plan is a series of invoices. A $6,000 programme in three parts becomes three $2,000 invoices with their own order IDs, such as \`COHORT-0412-1\` to \`COHORT-0412-3\`, and descriptions like "Instalment 2 of 3". Send each on its due date, or create it when the client clicks "Pay next instalment". The [guide to renewal invoices](/guides/saas-recurring-crypto-billing-renewal-invoices) uses the same pattern. Put the dates in your enrolment terms, with what happens when a payment is late or a client leaves early.

## Cards, custodial gateways and Payvify compared

| | Card processor | Custodial crypto gateway | Payvify |
|---|---|---|---|
| Fees | Percentage plus fixed fee, often with cross-border extras | Percentage fee, often plus conversion or withdrawal costs | {{fee_percent}} per payment, no monthly or setup fee |
| Custody | Holds funds until payout | Holds funds until you withdraw | None: the client pays your wallet |
| Chargebacks | Clients can dispute for months | No card chargebacks, but balances can be frozen | None: payments cannot be reversed |
| When you have the money | Days later, on the processor's schedule | After a withdrawal request | On confirmation: seconds on most networks, about 10 minutes on Bitcoin |
| Reserves | Common for high-ticket, long-delivery sales | Possible under the gateway's terms | None: there is no balance to hold |
| Signup | Underwriting and business documents | Usually identity checks | No identity documents; your legal duties stay with you |
| Refunds | The processor reverses the charge | Often paid from the gateway balance | A new payment from your own wallet |

## Integration blueprint: from enrolment to course access

1. **Add payout wallets** you control for each network you accept; Payvify checks each address's format and checksum before saving it. Turn on two-factor authentication so a payout-wallet change needs a one-time code.
2. **Keep secrets server-side.** The API key (\`pvf_live_...\`) and webhook secret never go in browser code.
3. **Create the invoice at enrolment** with \`POST https://payvify.io/api/v1/invoices\`, the \`X-Payvify-Key\` and \`Content-Type: application/json\` headers, and a body with \`amount\`, \`order_id\`, \`amount_currency\` and, optionally, \`currency\`, \`network\`, \`description\`, \`callback_url\`, \`success_url\` and \`metadata\`. The HTTP 201 reply includes \`invoice_id\`, \`status\` "pending", \`payment_url\` and \`expires_at\`. Send the client to the \`payment_url\`.
4. **Open access from the webhook.** When the payment is final, Payvify POSTs JSON to your \`callback_url\` with \`X-Payvify-Event: invoice.paid\` and \`X-Payvify-Signature: sha256=<hex>\`, an HMAC-SHA256 of the raw body keyed with your webhook secret. Verify it, match \`order_id\` and \`invoice_id\` to the enrolment, then open the course.
5. **Make fulfilment idempotent.** Payvify makes up to five delivery attempts and the dashboard log can resend an event, so a repeat must change nothing.
6. **Keep a backstop.** \`GET https://payvify.io/api/v1/invoices/<invoice_id>\` returns pending, confirming, paid or expired; check it when a client returns to your \`success_url\`, but let the webhook trigger access.

A minimal Node.js handler for step 4:

\`\`\`js
import crypto from "node:crypto";
import express from "express";

const app = express();

// Keep the raw body: the signature covers the exact bytes that were sent.
app.post("/webhooks/payvify", express.raw({ type: "application/json" }), async (req, res) => {
  const expected = Buffer.from("sha256=" + crypto
    .createHmac("sha256", process.env.PAYVIFY_WEBHOOK_SECRET)
    .update(req.body)
    .digest("hex"));
  const received = Buffer.from(req.get("X-Payvify-Signature") || "");
  if (received.length !== expected.length || !crypto.timingSafeEqual(received, expected)) {
    return res.status(401).end();
  }

  const event = JSON.parse(req.body.toString("utf8"));
  if (event.event === "invoice.paid") {
    // Find the enrolment by order_id, check invoice_id, open access once.
    await grantAccess(event.order_id, event.invoice_id, event.tx_hash);
  }
  res.status(200).end();
});
\`\`\`

The handler reads the event from the signed body, not a header. The [API documentation](/docs) has the full reference; the guides to [webhook verification](/guides/hmac-sha256-webhook-verification-security-guide) and the [invoice lifecycle](/guides/rest-api-invoice-lifecycle-idempotent-checkout) go deeper. Without a developer, create invoices in the dashboard and open access by hand when a Telegram payment notification arrives; see the [no-code guide](/guides/receive-first-crypto-payment-no-code).

## Which coins and networks suit programme payments

For a fixed dollar or euro price, stablecoins fit best: you receive a known value.

- **USDC or USDT on Base, Polygon, Arbitrum One or BNB Smart Chain.** The PayvifyRouter contract sends {{net_percent}} to you and {{fee_percent}} to Payvify in the same transaction, and caps its own fee at 5%. See [accepting USDC](/accept/usdc).
- **USDC, USDT or EURC on Solana.** One transaction carries both transfers, and a payment counts in about a second. See [Solana](/networks/solana).
- **EURC on Base or Solana** for programmes priced in euros. See [accepting EURC](/accept/eurc).
- **USDT on TRON**, if your clients hold it there. The whole payment reaches you and the {{fee_percent}} goes to your fee balance. Once it reaches {{fee_limit}}, TRON, Bitcoin, Litecoin, Dogecoin and native ETH, POL and BNB payments pause until you pay it in USDC or USDT from the dashboard. One $2,000 sale adds {{fee_of:2000}}, and {{fee_limit_sales}} of such payments is enough to reach {{fee_limit}}, so pay the fee balance as it builds up; router and Solana payments keep working. See [TRON](/networks/tron).
- **BTC, ETH, SOL and other coins with a market price** are converted at the live rate when the client chooses them, and from then on you hold an asset whose value moves. To stay in dollars or euros, fix a stablecoin with \`currency\` and \`network\`; if you leave both out, the client chooses on the hosted page.

Clients paying from an exchange should make sure the exact amount arrives, since some exchanges deduct their withdrawal fee from the amount sent. The [stablecoin guide](/guides/understanding-stablecoins-usdc-usdt-eurc) compares USDC, USDT and EURC.

## Refunds, disputes and support when payments cannot be reversed

On-chain payments cannot be reversed by the client or by Payvify. That ends chargebacks, not the need to refund fairly. A refund is a new payment from your own wallet, and with no escrow or chargeback insurance in between, your written policy and support process do the job of a card dispute process.

Show the policy before payment: who qualifies and until when, how partial refunds are worked out (for example, in proportion to sessions delivered), what is non-refundable where the law allows, and how long refunds take.

To send a refund:

1. Agree the amount in writing and ask for a refund address on the same network. The paying address may belong to an exchange and not credit the client.
2. For a large refund, send a small test amount first and wait for the client to confirm it.
3. Send the rest from your payout wallet and record the transaction hash with the enrolment.

Complaints now come straight to you, so name a contact, state a response time and keep records of what was delivered. The [refund policy guide](/guides/chargeback-free-digital-goods-refund-policy) covers writing and applying one.

## Final payments do not switch off consumer law

Irreversible settlement changes how money moves, not what you owe clients. Where clients are consumers, distance-selling rules may give them a right to cancel.

- **EU and UK.** Consumers buying online usually have 14 days to cancel without giving a reason, counted from the contract date for services. If a client asks you to start within that period and then cancels, you can generally charge a proportionate amount for what you delivered, provided you gave the required information and had their express request. For digital content such as a recorded course, the right can end once access begins, but only if the client expressly agreed to immediate access and acknowledged losing the right; confirm both in writing.
- **Refunds after a valid cancellation** are generally due within 14 days under the EU and UK rules, by the same means of payment unless the client agrees otherwise, at no cost to the client. For a stablecoin payment, that usually means the same coin.
- **United States.** There is no general federal cooling-off right for online purchases, but the FTC's Cooling-Off Rule can give buyers three business days to cancel sales of $130 or more made at temporary locations, such as a hotel seminar. State laws can add more.
- **Marketing.** Regulators expect advertising, including income and results claims, to be truthful and backed by evidence. If refunds come with conditions, state them before payment and honour them.

Collect consents on your own enrolment form before creating the invoice, such as an unticked box for immediate access. Whether a client counts as a consumer depends on the facts and the country, so take advice for your markets.

## Compliance and your responsibilities

Payvify verifies payments, screens payout addresses and paying wallets against sanctions and known-exploit lists, signs webhooks, and encrypts API keys and webhook secrets at rest with AES-256-GCM; see the [security page](/security). Signup needs no identity documents because Payvify never holds funds, and the [no-KYC compliance page](/no-kyc-compliance) explains why your legal duties stay with you.

Payvify does not hold your money, send refunds for you or check who your clients are. These remain yours:

- **Consumer and marketing law:** pre-contract information, cancellation rights, your refund policy and honest claims.
- **Tax and invoicing:** VAT or sales tax where it applies, and income tax on what you earn.
- **Licensing:** subjects such as financial, legal or health advice can need a licence.
- **Sanctions:** do not sell to people or places your laws restrict; wallet screening does not tell you who your client is.
- **Age or identity checks** where the law requires them, for example for programmes aimed at minors.

This article is general information, not legal or tax advice.

### Bookkeeping with the CSV ledger

Export the ledger as CSV each month and reconcile it with enrolments by order ID. Store each webhook's \`base_amount\`, \`merchant_amount\`, \`fee_amount\`, \`currency\`, \`network\`, \`tx_hash\` and \`paid_at\` with the enrolment, so each sale traces to its transaction. Refunds leave your wallet outside the checkout, so record them yourself with their transaction hashes. For coins with a market price, record the value at payment time as your tax rules require. The [bookkeeping guide](/guides/crypto-bookkeeping-csv-ledgers-tax-readiness) sets out a monthly routine.

## Next steps

1. Write your refund and cancellation terms and show them on the sales page.
2. [Create an account](/register), add payout wallets and turn on two-factor authentication.
3. Test with a small real payment: create a $1 invoice and pay it with USDC on Base or Solana, where the network fee is under a cent and the {{fee_percent}} fee is {{fee_of:1,cents}}. The payment page, checks and webhook behave exactly as they will for clients.
4. Send your first real invoice at the end of an enrolment call.

See [Payvify for creators](/solutions/creators) for more ideas.`,
};

export default article;
