import type { VerticalArticleBody } from "../types";

const article: VerticalArticleBody = {
  slug: "dating-membership-platforms-crypto-payments",
  title: "Crypto payments for dating sites and paid membership communities",
  excerpt:
    "Card processors often treat dating, matchmaking and paid membership platforms as high risk. This guide shows how to sell periods and credit packs with crypto invoices, grant access from webhooks and keep members safe.",
  meta_title: "Crypto payments for dating sites and memberships",
  meta_description:
    "How dating and membership platforms can sell plans and credit packs for crypto, with renewal invoices, webhook access control and clear member protections.",
  focus_keyword: "crypto payments for dating sites",
  category: "E-Commerce & SaaS",
  tags: [
    "Dating platforms",
    "Memberships",
    "Renewal invoices",
    "Webhooks",
    "Stablecoins",
    "Scam prevention",
  ],
  key_takeaways: [
    "Card processors often class dating, matchmaking and membership platforms as high risk because recurring charges attract disputes, which brings higher fees, reserves, payout delays and account reviews.",
    "With Payvify, members pay from their own wallet straight to the platform's payout address for a {{fee_percent}} fee, and there is no Payvify balance that could be frozen.",
    "There are no automatic debits: each period is a new invoice with the member id in its metadata, and a verified invoice.paid webhook extends access until a stored end date.",
    "Age checks, moderation, data protection, subscription rules, honest marketing and refunds stay with the platform, and members should know that staff never ask for crypto outside the platform's own invoices.",
  ],
  faqs: [
    {
      question: "Can members set up automatic monthly crypto payments?",
      answer:
        "No. Payvify does not offer pull payments or automatic recurring debits. Each period is a new invoice that the member pays from their own wallet, usually after a reminder that links to their billing page. Nothing is charged without the member's action.",
    },
    {
      question: "How do we refund a member for an unused period?",
      answer:
        "On-chain payments cannot be reversed by the payer or by Payvify, so a refund is a new payment you send from your own wallet. Set the rule in advance, for example pro rata for unused full days, confirm the address through the member's logged-in account and record the transaction hash.",
    },
    {
      question: "Does Payvify verify our members' age or identity?",
      answer:
        "No. Payvify checks payments, not people: the token, amount, address and confirmations, plus sanctions and known-exploit screening of wallets. Age verification, identity checks and moderation remain the platform's job wherever the law requires them.",
    },
    {
      question: "Which coin should a membership platform offer first?",
      answer:
        "Start with USDC or USDT on Base, Polygon, Arbitrum One, BNB Smart Chain or Solana, where a $29.99 plan is paid as 29.99 tokens and the payment counts within seconds. Add EURC for euro prices, and coins such as BTC for members who already hold them.",
    },
    {
      question: "How can we stop scammers from using our name to ask members for crypto?",
      answer:
        "Publish one rule: staff never ask members to send crypto outside the platform's own invoices, and every real payment starts from the member's logged-in account. Warn members when a message contains a wallet address or a payment request, make reporting easy, and point victims to law enforcement.",
    },
    {
      question: "What does it cost besides the {{fee_percent}} fee?",
      answer:
        "There is no monthly or setup fee. White-label checkout adds {{wl_surcharge}} per payment until the store has settled {{wl_free_threshold}}, then it is free. Members pay the network fee for their own transaction, and you pay the network fee on any refund you send.",
    },
  ],
  sources: [
    {
      label: "Stripe: published online card pricing",
      url: "https://stripe.com/pricing",
    },
    {
      label: "Restore Online Shoppers' Confidence Act, 15 U.S.C. 8403 (Cornell Legal Information Institute)",
      url: "https://www.law.cornell.edu/uscode/text/15/8403",
    },
    {
      label: "European Commission: EU data protection rules (GDPR)",
      url: "https://commission.europa.eu/law/law-topic/data-protection_en",
    },
    {
      label: "FBI Internet Crime Complaint Center (IC3)",
      url: "https://www.ic3.gov/",
    },
    {
      label: "Circle: USDC",
      url: "https://www.circle.com/usdc",
    },
  ],
  author_name: "Payvify Research",
  author_role: "Payments research team",
  author_bio:
    "The Payvify team that studies payment costs, settlement times and regulation for merchants who accept crypto.",
  reviewer_name: "Payvify Security Engineering",
  reviewer_role: "Security engineering team",
  reading_time_min: 10,
  schema_type: "Article",
  content: `Dating apps, matchmaking services and paid membership communities sell access over time: a month of premium features, a year in a private club, a pack of credits for messages or boosts. Card processors often file these businesses under high risk, and the platform pays for that label in fees, reserves and sudden account reviews.

This guide is for founders, product leads and finance teams at legal dating, matchmaking and membership platforms that want to offer crypto next to cards. It covers selling periods and credit packs with invoices, granting and ending access from webhooks, protecting members, and the obligations that stay with you however members pay.

## Why card processors treat dating and memberships as high risk

Card processors and their banks price merchants by expected losses. Online subscriptions score badly because refund requests and disputes run high, and dating adds problems of its own:

- **Forgotten renewals.** Members who forget that a plan renews often dispute the charge instead of asking for a refund.
- **Unrecognised charges.** A discreet billing name that a member does not recognise on a statement can be reported as fraud.
- **Friendly fraud.** Some members dispute purchases they did make, for example after a partner sees the statement.
- **Stolen cards.** Fraudsters pay for fake profiles with stolen cards, and the cardholder's dispute arrives weeks later.

Each dispute costs a fee and, if you lose it, the sale. Card networks watch dispute ratios, and an acquirer that sees yours rise can raise your rates, add a rolling reserve, delay payouts or close the account. A terminated merchant can also land on a shared list that makes the next account hard to open. [Why payment processors freeze merchant accounts](/blog/why-payment-processors-freeze-merchant-accounts) covers the pattern.

Even the standard published online card rate of 2.9% + $0.30 per successful domestic transaction weighs heavily on small amounts, and high-risk accounts typically pay more. On a $29.99 monthly plan the standard rate comes to about $1.17, while a {{fee_percent}} fee comes to about {{fee_of:29.99}}. Bank transfers avoid card disputes, but they are slow to match to members and awkward for small monthly payments.

## How a crypto membership payment works with Payvify

Payvify is non-custodial. The member pays from their own wallet straight to your payout address, and Payvify never holds the funds. There is no Payvify balance, no withdrawal step and no payout schedule, so there is nothing to freeze.

A typical purchase:

1. The member picks a plan, such as 30 days of premium for $29.99.
2. Your server creates an invoice with the member id and the plan in its metadata.
3. The member opens the hosted payment page, picks a coin and network if you have not fixed them, and pays.
4. Payvify checks the token contract, exact amount, your address and confirmations, and screens the paying wallet against sanctions and known-exploit lists.
5. When the payment is final, a signed \`invoice.paid\` webhook tells your server to extend access.

Payvify does not offer automatic recurring debits, so each new period is a new invoice that the member chooses to pay. Nothing is charged without the member's action, so nobody pays for a forgotten renewal. Matchmaking agencies that sell larger packages can also send PDF invoices with a QR code.

## Card processor, custodial gateway and Payvify compared

| Area | Card processor | Custodial crypto gateway | Payvify |
|---|---|---|---|
| Fees | Percentage plus fixed fee, often higher for high risk | Percentage, sometimes plus conversion or withdrawal fees | {{fee_percent}} per payment, no monthly or setup fee |
| Who holds the money | Processor or bank, until payout | The gateway, as your balance | Nobody: members pay your wallet directly |
| Chargebacks | Members can dispute, often weeks or months later | No card disputes | None: on-chain payments cannot be reversed |
| When funds arrive | Batched payouts, typically days later | When you withdraw, or on a schedule | When the payment confirms |
| Reserves and freezes | Rolling reserves are common in high risk | The balance can be frozen during reviews | No balance, so nothing to freeze |
| Signup | Underwriting with business documents | Usually business verification | No identity documents |
| Renewals | Automatic card-on-file charges | Varies by provider | A new invoice each period, no debits |
| Refunds | Through the processor, fee often kept | Often from the gateway balance | A new payment from your own wallet |

The [non-custodial vs custodial comparison](/compare/non-custodial-vs-custodial) goes deeper.

## Integration blueprint for periods and credit packs

The [docs](/docs) list every field. The membership flow has seven steps:

1. **Define plans on the server.** Store each plan's code, price in USD or EUR, and length in days or credits. Never take a price from the browser.
2. **Create the invoice.** Call \`POST https://payvify.io/api/v1/invoices\` with your \`X-Payvify-Key\` header, the \`amount\`, a unique \`order_id\` and \`metadata\` such as \`member_id\`, \`plan\` and \`period_days\`. Use an opaque member id, never a name or profile data.
3. **Send the member to the payment page.** The API answers with HTTP 201 and returns \`invoice_id\`, \`status\` ("pending"), \`payment_url\` and \`expires_at\`. Save the \`invoice_id\` with the order and redirect to \`payment_url\`.
4. **Verify the webhook.** Compute the HMAC-SHA256 of the raw body with your webhook secret and compare it with \`X-Payvify-Signature\` in constant time. The [webhook verification guide](/guides/hmac-sha256-webhook-verification-security-guide) covers the details.
5. **Grant access once.** Find the order by \`order_id\`, confirm the \`invoice_id\` matches, and extend \`access_until\` from the later of now and the current end date. Payvify makes up to five delivery attempts, so make this step safe to run twice.
6. **Renew with a fresh invoice.** Invoices expire after a set window, {{invoice_expiry}} by default, so do not email a raw invoice link days ahead. Send a reminder that opens the member's billing page, and create the invoice when they click pay.
7. **End access on your side.** A scheduled job switches off premium features when \`access_until\` passes without a paid renewal. Credit packs add to a balance that purchases draw down.

Steps 4 and 5 in Node.js with Express:

\`\`\`js
import crypto from "node:crypto";
import express from "express";

const app = express();
const secret = process.env.PAYVIFY_WEBHOOK_SECRET;

app.post("/webhooks/payvify", express.raw({ type: "application/json" }), async (req, res) => {
  const expected = "sha256=" +
    crypto.createHmac("sha256", secret).update(req.body).digest("hex");
  const got = Buffer.from(req.get("X-Payvify-Signature") || "");
  const want = Buffer.from(expected);
  const valid = got.length === want.length && crypto.timingSafeEqual(got, want);
  if (valid === false) return res.status(401).end();

  const evt = JSON.parse(req.body.toString("utf8"));
  if (evt.event === "invoice.paid") {
    // Your code: find the order, check the invoice_id, extend access once.
    await grantPeriod(evt.order_id, evt.invoice_id, evt.metadata.member_id);
  }
  res.status(200).end();
});
\`\`\`

For a community on Telegram or Discord, your own bot adds and removes the member's role from the same webhook; Payvify has no built-in bot for that. The [renewal invoices guide](/guides/saas-recurring-crypto-billing-renewal-invoices) covers reminders and grace periods, and the [SaaS solution page](/solutions/saas) shows the wider setup.

## Which coins and networks suit memberships

Stablecoins are the natural default. A $29.99 plan paid in [USDC](/accept/usdc) or [USDT](/accept/usdt) on Base, Polygon, Arbitrum One, BNB Smart Chain or Solana is 29.99 tokens, so the price on your plan page is the amount the member sends. By default a payment counts after 2 to 3 blocks on the EVM networks, which takes seconds, and after a confirmed transaction on Solana, about a second. [Base](/networks/base) and [Solana](/networks/solana) are sensible first choices for low network costs.

For euro prices, [EURC](/accept/eurc) on Base and Solana keeps the amount in euros. USDT on TRON counts after a solidified block, about a minute.

BTC, LTC, DOGE, ETH, POL, BNB, SOL and TRX are converted at the live rate when the member picks them. They suit members who already hold them, but some take longer to count: about 10 minutes for one Bitcoin block, 5 minutes on Litecoin and 6 on Dogecoin.

Watch the fee balance. On Bitcoin, Litecoin, Dogecoin and TRON, and for ETH, POL and BNB sent as native coins, the whole payment reaches you and the {{fee_percent}} fee is added to your fee balance. When that balance reaches {{fee_limit}}, those methods pause until you pay it in USDC or USDT from the dashboard. {{fee_limit}} is the fee on {{fee_limit_sales}} of such payments, so a busy platform should settle it on a routine. USDC and USDT on the router networks, and all Solana payments, take the fee in the same transaction and keep working.

White-label checkout shows your name, logo and colour instead of Payvify's branding, for an extra {{wl_surcharge}} per payment until the store has settled {{wl_free_threshold}}.

## Refunds, disputes and member support

Crypto payments have no chargebacks, but you still need a fair refund policy: members who feel cheated complain elsewhere, and consumer law in many countries gives them rights whatever the payment method. A clear membership policy covers three cases:

- **Unused periods.** For example, refund unused full days pro rata: a member who paid $29.99 for 30 days and cancels after 10 days gets 20/30 of the price, about $19.99.
- **Unused credits.** Say whether credits expire and whether unused ones can be refunded.
- **Removed accounts.** Say what happens to paid time if you remove a member for breaking the rules.

Refunds are never automatic. On-chain payments cannot be reversed by the payer or by Payvify, so a refund is a new payment you send from your own wallet, usually in the same coin and network. Confirm the refund address through the member's logged-in account, not from a chat message or an email reply, and record the transaction hash with the order. The [refund policy guide](/guides/chargeback-free-digital-goods-refund-policy) has wording you can adapt.

Cancelling should be as easy as joining. With nothing renewing by itself, it means switching off reminders while access runs to the paid end date. Put that switch in account settings and confirm it by email.

## Member safety and romance-scam awareness

Romance scammers build trust over weeks, then ask for money, and crypto is a common request because transfers are hard to recover. They often push the conversation to another app first. Some pose as platform staff and ask for a "verification fee" or an "upgrade payment" sent to a wallet address.

Set one rule and repeat it everywhere: **staff never ask members to send crypto outside the platform's own invoices.** Every payment to the platform starts from the member's logged-in account and opens a payment page at payvify.io/pay/ followed by an invoice id. Nobody on your team sends wallet addresses by chat, email, phone or social media.

On the member side:

- Show a warning when a message contains a wallet address, a payment request or a link to an investment site.
- Make reporting a profile one tap away.
- Slow down new accounts that message many members at once or ask for money.
- Remove scam accounts, keep the evidence, and point victims to law enforcement, such as the FBI's Internet Crime Complaint Center in the US.

Tell members that blockchain payments are public: anyone who knows their wallet address can see a transfer to your payout address.

## Compliance and your responsibilities

Payvify checks payments, not people. It verifies the token, amount, address and confirmations, refuses reused transactions, screens payout addresses and paying wallets against sanctions and known-exploit lists, and signs every webhook. Signup needs no identity documents because Payvify never holds funds, as the [compliance page](/no-kyc-compliance) explains. Payvify does not verify members, moderate content, send refunds or provide chargeback insurance.

These duties stay with the platform, as do refunds:

- **Age checks.** Dating services are usually for adults only, and some countries require age verification. A wallet payment says nothing about a member's age or identity.
- **Safety and moderation.** Profile review, reporting tools, and removal of fake or abusive accounts.
- **Data protection.** Dating data can reveal sexual orientation or sex life, which the GDPR treats as special category data. Keep it out of invoice descriptions and metadata.
- **Subscription rules.** In the US, the Restore Online Shoppers' Confidence Act requires clear terms, express informed consent and a simple way to stop recurring charges for negative option sales online. Other countries have similar rules, which matter most on your card side, where renewals are automatic.
- **Honest marketing.** No fake profiles, no invented "someone likes you" messages to sell upgrades, and prices that show the full cost and the renewal terms.
- **Tax, licensing and sanctions.** VAT or sales tax on digital services, invoices that meet local rules, any licence your business needs, and the sanctions rules that apply to you.

This article is general information, not legal or tax advice. Ask a qualified adviser in each country where you operate.

## Next steps

1. [Create an account](/register) and add your payout addresses.
2. Test with a real $1 invoice paid in USDC on Base or Solana: the network fee is usually under a cent and the {{fee_percent}} fee is {{fee_of:1,cents}}, and the payment page, checks and webhook behave exactly as they will for members.
3. Build the webhook handler and the renewal reminders from the [docs](/docs).
4. Publish your refund, payment-safety and cancellation rules before the first live payment.`,
};

export default article;
