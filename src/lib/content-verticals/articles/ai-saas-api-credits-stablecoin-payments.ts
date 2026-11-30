import type { VerticalArticleBody } from "../types";

const article: VerticalArticleBody = {
  slug: "ai-saas-api-credits-stablecoin-payments",
  title: "Selling AI API credits and usage-based SaaS plans for stablecoins",
  excerpt:
    "How AI API and usage-based SaaS teams can sell prepaid credits for USDC and USDT: push payments instead of auto-debits, crediting on a signed webhook, refunds for unused credits, sanctions, export rules and VAT.",
  meta_title: "Stablecoin Payments for AI API Credits and SaaS Usage",
  meta_description:
    "Sell AI API credits and usage-based SaaS plans for USDC or USDT: prepaid packs, webhook crediting, refunds for unused credits, sanctions checks and VAT.",
  focus_keyword: "stablecoin payments for AI API credits",
  category: "E-Commerce & SaaS",
  tags: ["AI APIs", "SaaS billing", "Prepaid credits", "Stablecoins", "Webhooks", "USDC"],
  key_takeaways: [
    "Payvify has no pull payments or automatic debits, so sell prepaid credit packs and send renewal invoices for plans. The customer pushes every payment from their own wallet.",
    "Credit an account only after a verified invoice.paid webhook, with the account id in metadata and the invoice id stored under a unique constraint, so a repeated delivery changes nothing.",
    "USDC and USDT on Base, Arbitrum One, Polygon or Solana suit developers: the {{fee_percent}} fee is settled inside the payment, and payments count within seconds.",
    "Refunds of unused credits are new payments from your wallet, and customer sanctions screening, export rules, VAT and tax invoices remain your responsibility.",
  ],
  faqs: [
    {
      question: "Can Payvify charge my customers automatically each month?",
      answer:
        "No. Payvify has no pull payments or automatic recurring debits, so every payment is sent by the customer from their own wallet. Sell prepaid credit packs, and for plans send a renewal invoice before each period ends.",
    },
    {
      question: "When should my app add the credits?",
      answer:
        "Only after your server receives an invoice.paid webhook and verifies its X-Payvify-Signature header against the raw body. Look up the top-up by invoice_id and add the credits once, because Payvify makes up to five delivery attempts and the dashboard can resend a webhook. If a webhook seems late, check the invoice with GET /api/v1/invoices/ followed by the invoice id.",
    },
    {
      question: "Which network should I suggest to developers?",
      answer:
        "USDC or USDT on Base, Arbitrum One or Polygon, or on Solana. On the EVM networks a payment counts after 2 to 3 blocks, which takes seconds, and on Solana in about a second. On all of these the {{fee_percent}} fee is settled inside the payment, so nothing goes on your fee balance.",
    },
    {
      question: "How do I refund unused credits?",
      answer:
        "Deduct the refunded credits, then send a new payment from your own wallet in the coin and network the customer paid with, to an address they confirm in writing. On-chain payments cannot be reversed by the payer or by Payvify. Record the refund's transaction hash against the original invoice.",
    },
    {
      question: "Does Payvify's wallet screening cover my sanctions duties?",
      answer:
        "No. Payvify screens payout addresses and paying wallets against sanctions and known-exploit lists, but it does not check who your customers are. You still screen accounts against the lists that apply to you and follow any export rules for your AI services.",
    },
    {
      question: "Can I price credit packs in euros?",
      answer:
        "Yes. Invoices can be priced in USD or EUR, and EURC on Base and Solana suits customers who hold euros. Coins with a market price, such as SOL or BTC, are converted at the live rate when the customer chooses them.",
    },
  ],
  sources: [
    {
      label: "Stripe: published pricing for online card payments",
      url: "https://stripe.com/pricing",
    },
    {
      label: "U.S. Department of the Treasury: Office of Foreign Assets Control (OFAC)",
      url: "https://ofac.treasury.gov/",
    },
    {
      label: "European Commission: sanctions (restrictive measures)",
      url: "https://finance.ec.europa.eu/eu-and-world/sanctions-restrictive-measures_en",
    },
    {
      label: "U.S. Bureau of Industry and Security: export controls",
      url: "https://www.bis.gov/",
    },
    {
      label: "European Commission: VAT One Stop Shop",
      url: "https://vat-one-stop-shop.ec.europa.eu/",
    },
  ],
  author_name: "Payvify Research",
  author_role: "Payments research team",
  author_bio:
    "The Payvify team that studies payment costs, settlement times and regulation for merchants who accept crypto.",
  reviewer_name: "Payvify Protocol Engineering",
  reviewer_role: "Protocol and integrations team",
  reading_time_min: 10,
  schema_type: "TechArticle",
  content: `An AI API or usage-based SaaS product sells to developers everywhere, often in small amounts: a $10 pack to try a model, a $50 top-up when a batch job runs dry. Card checkouts handle that poorly: fixed fees eat into small top-ups, some foreign cards get declined, and prepaid credits attract fraud and disputes.

Stablecoins fit this model better. A developer pays from their own wallet, the payment counts within seconds on the right network, and your server adds credits when it receives a signed confirmation.

This article is for founders and engineers who run billing for an AI API, a model-hosting service, a developer tool or any product sold by usage. It covers selling credits and plans with Payvify, crediting accounts safely, choosing networks, refunding unused credits and what stays your legal job.

## Why cards and bank transfers are hard for usage-based AI products

- **Fixed fees on small top-ups.** One widely published US price list charges 2.9% + $0.30 per domestic card payment, plus 1.5% for international cards and another 1% when currency conversion is needed (see the sources below). On a $10 pack paid with a foreign card that needs conversion, that is 5.4% + $0.30, or $0.84: 8.4% of the sale. At Payvify's {{fee_percent}}, the same pack costs {{fee_of:10}}, and the customer's wallet pays the network fee.
- **Cards that fail abroad.** Some banks decline or limit online payments to foreign merchants, so a willing developer still cannot pay.
- **Card testing.** Fraudsters run stolen card numbers through cheap purchases to find the ones that work. A low-priced credit pack is an easy target, and each fraudulent charge can return as a dispute.
- **Disputes after the credits are spent.** A customer can buy credits, use them and then dispute the charge. The compute is gone, and proving delivery of a digital service is often hard.
- **Reviews, reserves and freezes.** Processors may hold reserves or freeze accounts for business models they class as higher risk. See [why payment processors freeze merchant accounts](/blog/why-payment-processors-freeze-merchant-accounts).
- **Slow bank transfers.** Wires suit annual enterprise contracts but are slow and costly for small cross-border amounts, and each one needs matching by hand ([stablecoins vs SWIFT wires](/blog/b2b-stablecoin-settlement-vs-swift-wire-transfers)).

## Why prepaid credits fit push payments

Payvify has no pull payments and no automatic recurring debits. The customer pushes every payment from their own wallet, against an invoice you created. That rules out automatic monthly charges, but it suits prepaid credits.

- **Credit packs.** The customer buys a pack, usage draws it down, and they buy another when it runs low. You never extend credit, so there is no unpaid usage to chase.
- **Plans.** For monthly or annual plans, send a renewal invoice before the period ends. The [renewal invoice guide](/guides/saas-recurring-crypto-billing-renewal-invoices) walks through reminders, grace periods and plan states.
- **Low-balance prompts.** When credits run low, email a link to your billing page and create the invoice when the customer clicks, because invoices expire after {{invoice_expiry}} by default.
- **Usage billed in arrears.** Billing usage after the fact means carrying the risk of an unpaid bill. A prepaid minimum or a deposit keeps it small.

Because nothing is pulled, the customer approves every payment in their wallet, and there is no card number to test on your top-up page. See [Payvify for SaaS](/solutions/saas) for the wider setup.

## How a credit top-up works, end to end

1. The customer picks a pack on your billing page.
2. Your server creates an invoice with the price, your top-up id as \`order_id\` and the account id in \`metadata\`.
3. Your app sends the customer to the \`payment_url\`. If you did not fix the coin and network, the customer chooses there.
4. The customer pays from their own wallet straight to your payout address. For USDC and USDT on Base, Polygon, Arbitrum One and BNB Smart Chain, the PayvifyRouter contract sends {{net_percent}} to you and {{fee_percent}} to Payvify in the same transaction. On Solana, the checkout builds one transaction with both transfers.
5. Payvify checks the token contract, the exact amount, your address and the confirmations. It refuses a transaction already used for another invoice and screens the paying wallet against sanctions and known-exploit lists.
6. When the payment is final, Payvify posts a signed \`invoice.paid\` webhook to your callback URL. Your server verifies it, credits the account once and shows the new balance.

The money is in your wallet from step 4: there is no Payvify balance, nothing to withdraw and nothing to freeze ([non-custodial vs custodial](/compare/non-custodial-vs-custodial)).

### Pricing in USD or EUR

Set \`amount_currency\` to \`USD\` or \`EUR\` and price each pack in the currency your customers think in. Keep credits in your own unit, such as tokens or requests, with a fixed number per pack. Coins with a market price, such as SOL or BTC, are converted at the live rate when the customer chooses them.

## Card processor, custodial gateway or Payvify

| Feature | Card processor | Custodial crypto gateway | Payvify |
|---|---|---|---|
| Fees | Percentage plus fixed fee, more for foreign cards | Typically a percentage, sometimes withdrawal fees | {{fee_percent}} per payment, no monthly or setup fee |
| Custody | Holds funds until payout | Holds funds in your account with it | Never holds funds |
| Chargebacks | Customers can dispute through their bank | No card chargebacks; terms vary | None; payments cannot be reversed |
| Payout timing | Typically days, on a schedule | When you withdraw | Arrives with the payment |
| Reserves and freezes | Reserves and holds are possible | Balances can be frozen in a review | No balance to freeze |
| Signup | Business checks and underwriting | Identity documents usually required | No identity documents |
| Refunds | Reversed through the processor | Often paid from your balance | A new payment from your wallet |
| Recurring billing | Stored cards charged automatically | Varies by provider | Renewal invoices, no automatic debits |

Cards can charge a customer automatically; Payvify cannot. If some revenue depends on that, keep a card option alongside stablecoins.

## Integration blueprint

1. Create a store and add a payout address for each network you will offer. Payvify checks each address's format and checksum before saving it. Turn on two-factor authentication, so changing a payout wallet needs a one-time code.
2. Keep your \`pvf_live_\` API key and your webhook secret on the server. Never ship them in a browser bundle or a mobile app.
3. Create a top-ups table keyed by your \`order_id\`, holding the account, the pack and the \`invoice_id\` the API returns, with a unique constraint on \`invoice_id\`.
4. When a customer picks a pack, create the invoice, save the \`invoice_id\` and send the customer to the \`payment_url\`.
5. On every webhook, verify \`X-Payvify-Signature\` against the raw body. On \`invoice.paid\`, find the top-up by \`invoice_id\` and add the recorded credits in the same database transaction that marks it paid. Payvify makes up to five delivery attempts and the dashboard can resend a webhook, so a repeat must change nothing.
6. If a webhook seems late, call \`GET https://payvify.io/api/v1/invoices/<invoice_id>\` or open the delivery log in the dashboard.
7. Before going live, pay a $1 invoice from a second wallet with USDC on Base or Solana. The network fee is under a cent, the {{fee_percent}} fee is {{fee_of:1,cents}}, and the payment page, checks and webhook behave exactly as they will for customers.

\`\`\`js
import crypto from "node:crypto";

// 1. Create the invoice for a $25 pack
const res = await fetch("https://payvify.io/api/v1/invoices", {
  method: "POST",
  headers: {
    "X-Payvify-Key": process.env.PAYVIFY_API_KEY,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    amount: 25,
    amount_currency: "USD",
    order_id: "topup_8f2c41",
    callback_url: "https://api.example.com/webhooks/payvify",
    metadata: { account_id: "acct_1029", pack: "credits_25" },
  }),
});
const invoice = await res.json(); // HTTP 201: invoice_id, payment_url, expires_at

// 2. Webhook handler: verify, then credit once
export async function onPayvifyWebhook(rawBody, signature, creditOnce) {
  const expected = "sha256=" + crypto
    .createHmac("sha256", process.env.PAYVIFY_WEBHOOK_SECRET)
    .update(rawBody)
    .digest("hex");
  const a = Buffer.from(signature || "");
  const b = Buffer.from(expected);
  if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
    const evt = JSON.parse(rawBody);
    if (evt.event === "invoice.paid") await creditOnce(evt.invoice_id, evt.metadata.account_id);
    return 200;
  }
  return 401;
}
\`\`\`

\`creditOnce\` is your own function: it finds the top-up by \`invoice_id\`, checks the account and adds the credits only once. If it throws, return an error status so the delivery fails and Payvify tries again. The [API docs](/docs) list every field, and the guides on [webhook verification](/guides/hmac-sha256-webhook-verification-security-guide) and the [invoice lifecycle](/guides/rest-api-invoice-lifecycle-idempotent-checkout) cover raw bodies and duplicate invoices.

## Coins and networks that suit developers

- **USDC and USDT on Base, Arbitrum One or Polygon.** These go through the router, so the fee is settled inside the payment and nothing goes on your fee balance. A payment counts after 2 to 3 blocks, which takes seconds, so credits can appear while the customer is still on the page. BNB Smart Chain works the same way. See [Base](/networks/base), [Arbitrum](/networks/arbitrum) and [Polygon](/networks/polygon).
- **USDC and USDT on Solana.** The checkout builds one transaction with both transfers, and a payment counts in about a second ([Solana](/networks/solana)).
- **EURC on Base or Solana.** It suits customers who hold euros and packs priced in EUR ([EURC](/accept/eurc)).
- **TRON, Bitcoin, Litecoin, Dogecoin and native ETH, POL or BNB.** The whole payment reaches you and the {{fee_percent}} goes on your fee balance. At {{fee_limit}}, these methods pause until you pay that balance in USDC or USDT from the dashboard; router and Solana payments keep working. Bitcoin also takes about 10 minutes to count, so it suits large packs better than quick top-ups.

The [stablecoin guide](/guides/understanding-stablecoins-usdc-usdt-eurc) explains how [USDC](/accept/usdc), [USDT](/accept/usdt) and EURC differ.

## Refunds for unused credits, disputes and support

On-chain payments cannot be reversed by the payer or by Payvify. A refund is a new payment you send from your own wallet.

- **Write the policy before the first sale.** Say whether unused credits can be refunded, within what period, how you value a partly used pack and whether promotional credits count. Consumer law in some markets gives buyers a right to withdraw from online purchases, with specific rules for digital services that start right away, so check how those rules apply to credit packs.
- **Refund to a confirmed address.** Refund in the coin and network the customer paid with, to an address they confirm in writing. A payment sent from an exchange account may come from an address the customer does not control. You pay the network fee on the refund.
- **Remove the credits first.** Deduct the refunded credits before you send the money, and record the refund's transaction hash against the original invoice.
- **Handle disputes directly.** There is no chargeback process, so you and the customer settle disagreements under your terms and the law. Publish a support contact and answer quickly. The [refund policy guide](/guides/chargeback-free-digital-goods-refund-policy) covers the wording.

## Compliance and your responsibilities

Payvify verifies each payment on-chain, screens payout addresses and paying wallets against sanctions and known-exploit lists, signs webhooks and encrypts API keys and webhook secrets at rest with AES-256-GCM. It never holds funds, which is why signup needs no identity documents. The rest is your job.

- **Sanctions screening.** Wallet screening does not cover who your customers are. Screen accounts at signup against the lists that apply to you, such as OFAC's lists in the US and the EU's sanctions lists, and refuse customers or regions that your sanctions rules prohibit.
- **Export rules.** Export controls can apply to some AI technology, software and the advanced computing behind it, and the rules differ by country and change often. In the US, the Bureau of Industry and Security administers them. Check whether anything you offer is controlled before you sell it abroad.
- **VAT and sales tax.** Digital services sold to consumers are usually taxed where the customer lives. The EU's VAT One Stop Shop lets sellers, including those outside the EU, declare VAT on services to EU consumers in one place. Sales to VAT-registered businesses often fall under the reverse charge. Keep evidence of each customer's location.
- **Invoices and records.** Payvify can issue PDF invoices with a QR code and exports the ledger as CSV ([bookkeeping guide](/guides/crypto-bookkeeping-csv-ledgers-tax-readiness)). Check whether those documents carry every detail your tax rules require, such as VAT numbers, and if not, issue your tax invoice from your billing system. Your accountant may also treat unused credits as a liability until they are used.
- **The rest of the law.** Consumer law and refunds, any licence your business needs, and age or identity checks where the law requires them stay with you.

This article is general information, not legal or tax advice. Ask a qualified adviser about your products and markets.

## Next steps

1. [Create an account](/register) and a store, and add payout addresses on Base and Solana.
2. Pick two or three credit packs and price them in USD or EUR.
3. Build the top-up flow from the [API docs](/docs) and test it with a $1 invoice paid in USDC on Base or Solana.
4. Add renewal invoices for plans, using the [renewal invoice guide](/guides/saas-recurring-crypto-billing-renewal-invoices).
`,
};

export default article;
