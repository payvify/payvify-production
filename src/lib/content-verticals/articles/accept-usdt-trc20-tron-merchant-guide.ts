import type { VerticalArticleBody } from "../types";

const article: VerticalArticleBody = {
  slug: "accept-usdt-trc20-tron-merchant-guide",
  title: "How to accept USDT on TRON (TRC-20) and TRX as a merchant",
  excerpt:
    "A practical guide to accepting USDT (TRC-20) and TRX on TRON: what customers pay in energy and bandwidth, how each payment is verified, how the {{fee_percent}} fee works and how to prevent wrong-network mistakes.",
  meta_title: "Accept USDT TRC-20 and TRX on TRON: Merchant Guide",
  meta_description:
    "Accept USDT TRC-20 and TRX on TRON straight to your wallet. Energy costs, payment checks, TRON addresses, the fee balance and common customer mistakes.",
  focus_keyword: "accept USDT TRC-20",
  category: "Multi-Chain Payments",
  tags: ["TRON", "USDT TRC-20", "TRX", "Stablecoin payments", "Payment verification"],
  key_takeaways: [
    "Many customers already hold USDT on TRON because exchanges commonly offer it as a withdrawal network, so accepting TRC-20 lets them pay from a wallet or an exchange without moving funds to another network first.",
    "A USDT transfer costs the sender energy, roughly $1 to $4 worth of TRX unless they have staked or rented energy, while plain TRX transfers are often free thanks to a daily bandwidth allowance; both costs vary.",
    "Payvify credits a TRC-20 payment only from the Transfer event in the receipt of the official USDT contract, and only once its block is solidified, about a minute after sending, so a failed transfer is never counted.",
    "The whole TRON payment lands in your own address and {{fee_percent}} is added to your fee balance; at {{fee_limit}}, TRON payments pause until you pay the balance in USDC or USDT, while router and Solana payments keep working.",
  ],
  faqs: [
    {
      question: "Do my customers need TRX to pay a USDT invoice on TRON?",
      answer:
        "If they pay from their own wallet, yes. A USDT transfer uses energy, and a wallet without staked or rented energy burns TRX to cover it. Customers who withdraw from an exchange usually do not, because the exchange pays the network cost and charges its own withdrawal fee.",
    },
    {
      question: "How long does a TRON payment take to count?",
      answer:
        "Payvify credits a TRON payment once its block is solidified, about a minute after the transaction is included. A solidified block cannot be reorganised, so a payment marked paid stays paid. Your webhook is sent at that point.",
    },
    {
      question: "What happens if a customer picks BEP-20 instead of TRC-20 at their exchange?",
      answer:
        "Usually the exchange refuses the withdrawal, because a TRON address starts with T and is not a valid BNB Smart Chain or Ethereum address. The customer should choose the network labelled TRC20 or TRON, as the payment page says. A payment sent on another network cannot be credited to a TRON invoice.",
    },
    {
      question: "Which TRON address can I use for payouts?",
      answer:
        "Any TRON account address you control: 34 characters, starting with T. Payvify checks its checksum when you save it, so a mistyped address is refused. With two-factor authentication on, changing it later needs a one-time code, and it helps to keep some TRX on it for refunds.",
    },
    {
      question: "How is the {{fee_percent}} fee collected on TRON?",
      answer:
        "The payment goes in full to your address and {{fee_percent}} of it is added to your Payvify fee balance. When the balance reaches {{fee_limit}}, TRON payments and the other fee-balance methods pause until you pay it in USDC or USDT from the dashboard. They turn back on when that payment confirms.",
    },
    {
      question: "Can a customer reverse a TRON payment?",
      answer:
        "No. Once a TRON transaction is in a solidified block, neither the customer nor Payvify can reverse it. If a refund is due, you send it as a new payment from your own wallet to an address the customer gives you in writing.",
    },
  ],
  sources: [
    {
      label: "TRON Developer Hub: Resource model (bandwidth and energy)",
      url: "https://developers.tron.network/docs/resource-model",
    },
    {
      label: "TRON Developer Hub: Accounts and keys",
      url: "https://developers.tron.network/docs/account",
    },
    {
      label: "TRON protocol documentation: DPoS consensus and block solidification",
      url: "https://tronprotocol.github.io/documentation-en/mechanism-algorithm/dpos/",
    },
    {
      label: "Tether: Supported protocols and official USDT contract addresses",
      url: "https://tether.to/en/supported-protocols/",
    },
  ],
  author_name: "Payvify Protocol Engineering",
  author_role: "Protocol and integrations team",
  author_bio:
    "The team that builds Payvify's checkout, the payment router contract and the multi-chain payment verification.",
  reviewer_name: "Payvify Security Engineering",
  reviewer_role: "Security engineering team",
  reading_time_min: 10,
  schema_type: "TechArticle",
  content: `Many customers who pay in stablecoins hold their USDT on TRON. Exchanges commonly offer TRC-20 as a USDT withdrawal network, often with a low fee, so many balances end up there. If your checkout only takes cards, or only USDT on another network, those customers must move their money before they can pay, and some will give up.

This guide is for store owners, freelancers and developers who want to accept USDT TRC-20 payments and TRX with Payvify. It covers network costs, how a payment is verified, how the {{fee_percent}} fee works on TRON and the mistakes customers make most often.

## Why merchants add USDT on TRON

### Where cards and bank transfers fall short

Cards are hard for the merchants who tend to meet USDT holders: shops with buyers in many countries, digital product sellers and freelancers with clients abroad. A card payment can be disputed weeks after delivery, and the processor usually takes back the amount plus a dispute fee while the case runs. Processors often hold part of your volume as a reserve or delay payouts, as [why payment processors freeze merchant accounts](/blog/why-payment-processors-freeze-merchant-accounts) explains. Foreign cards cost more to accept and are declined more often, and international bank transfers take days and are hard to match to an order.

### Why so much USDT moves on TRON

USDT is a dollar stablecoin that Tether issues on several networks, and TRON is one of the most used. Tether lists the official TRC-20 contract as \`TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t\`. TRON produces a block about every three seconds, wallets and exchanges support it widely, and once many people held USDT there, more payments followed. A customer holding USDT on TRON can pay without bridging or swapping first. See [TRON](/networks/tron) and [USDT](/accept/usdt) for the basics.

## What your customer pays in network costs

Every TRON transaction uses *bandwidth*, roughly its size in bytes, and every smart contract call, including any TRC-20 transfer, also uses *energy*. An account covers both with resources it has staked or received by delegation; whatever it cannot cover is paid by burning TRX.

- **USDT (TRC-20).** A token transfer is a contract call, so it needs energy. A sender without staked or rented energy burns roughly $1 to $4 worth of TRX. The cost varies with the TRX price, the network's energy price and the recipient: sending to an address with a zero USDT balance takes more energy than sending to one that already holds USDT.
- **TRX.** A plain TRX transfer uses bandwidth only. Each activated account gets 600 free bandwidth points that refill over 24 hours, enough for one or two simple transfers a day, so many TRX payments cost the sender nothing.

Customers who withdraw from an exchange never see this: the exchange pays the network cost and charges its own withdrawal fee. Wallet users need TRX or energy in the sending wallet, and the payment page reminds them.

Two habits help. Leave a small USDT balance on your receiving address rather than sweeping it to zero, so customers avoid the higher cost of creating a first balance. And send a little TRX to a new address before your first sale: the first TRX sent to an unused address activates it, and that sender pays a one-time account creation fee, currently 1 TRX.

## How a TRON payment works with Payvify

Payvify never holds the money: the customer pays straight to your TRON address, and Payvify checks the payment and tells your store.

1. Your store creates an invoice in USD or EUR, with USDT on TRON fixed or left for the customer to choose.
2. The payment page shows your address, the exact amount and the network, labelled TRON Mainnet (TRC-20). TRX is converted at the live rate when the customer chooses it.
3. The customer sends the payment. If it is not found on its own, for example after an exchange withdrawal, they can paste the transaction ID on the page.
4. Payvify matches the transfer to your address by its exact amount, waits for a solidified block, runs its checks and marks the invoice paid.
5. Your server receives a signed \`invoice.paid\` webhook and releases the order.

All open invoices pay the same address, so each asks for its own exact amount, which can include a few extra decimal places. Customers should copy it exactly.

### Why Payvify reads the receipt, not the call data

A TRC-20 transfer is a call to the token contract: send this amount to this address. The call data stays on-chain even when the call fails, so a transfer that ran out of energy sits in a block showing the full amount while moving nothing. Payvify ignores call data. It reads the transaction receipt and counts only a \`Transfer\` event emitted by the official USDT contract to your address. A failed transfer has no such event, so it is never credited, and a look-alike token from another contract does not count either.

### Why it waits for a solidified block

TRON blocks are produced by 27 elected Super Representatives. A block is solidified, meaning irreversible, once 19 of them have built on it, which takes about a minute. Payvify only counts payments in solidified blocks, so a payment marked paid stays paid. It also checks the amount and your address, and refuses a transaction already used for another invoice.

### Your TRON address and the fee balance

A TRON address has 34 characters and starts with \`T\`. Its checksum is verified when you save it, so a typo is refused instead of receiving your customers' money.

A plain TRON transfer pays one recipient, so the whole payment goes to you and {{fee_percent}} is added to your fee balance: a $200 order adds {{fee_of:200}}. When the balance reaches {{fee_limit}}, which takes {{fee_limit_sales}} of such payments, TRON payments pause, together with Bitcoin, Litecoin, Dogecoin and native ETH, POL and BNB, until you pay the balance in USDC or USDT from the dashboard. They turn back on when that payment confirms. Router and Solana payments keep working, so check the balance before a busy period.

## Card processor, custodial gateway and Payvify

| Item | Card processor | Custodial crypto gateway | Payvify |
|---|---|---|---|
| Fees | Typically a percentage plus a fixed fee | Often a percentage, sometimes plus conversion or withdrawal fees | {{fee_percent}} per payment, no monthly or setup fee |
| Who holds the money | The processor, until payout | The gateway, until you withdraw | Nobody: it lands in your wallet |
| Chargebacks | Yes, often weeks after the sale | No card chargebacks | None: payments cannot be reversed |
| Payout timing | On a schedule, often days | When you withdraw | No payout step |
| Reserves and holds | Common for new or higher-risk merchants | Balances can be held during reviews | No Payvify balance to freeze |
| Signup | Business checks and underwriting | Identity checks are usual | No identity documents |
| Refunds | Back to the card through the processor | Often from your gateway balance | A new payment from your wallet |
| Branding | Your checkout, within the processor's rules | Varies | Optional white-label: +{{wl_surcharge}} until {{wl_free_threshold}} settled, then free |

The flip side: nobody in the middle can reverse a payment for you. [Non-custodial vs custodial](/compare/non-custodial-vs-custodial) goes deeper.

## Integration blueprint

No-code options are payment links, your public page at payvify.io/@username and PDF invoices with a QR code. For a store or app, use the REST API:

1. Create a store and add your TRON payout address in the dashboard.
2. Keep the API key (\`pvf_live_...\`) and webhook secret on your server.
3. At checkout, create an invoice. Set \`currency\` to \`USDT\` and \`network\` to \`tron\` to fix the method, or leave both out and let the customer choose.
4. Redirect the customer to \`payment_url\`.
5. On the webhook, compute the HMAC-SHA256 of the raw body with your webhook secret and compare it with \`X-Payvify-Signature\`.
6. Fulfil the order on \`invoice.paid\` and store \`tx_hash\` with it.

\`\`\`bash
curl -X POST https://payvify.io/api/v1/invoices \\
  -H "X-Payvify-Key: pvf_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 120,
    "amount_currency": "USD",
    "order_id": "ORD-1042",
    "currency": "USDT",
    "network": "tron",
    "callback_url": "https://shop.example.com/webhooks/payvify",
    "success_url": "https://shop.example.com/thanks"
  }'
\`\`\`

The response is HTTP 201 with \`invoice_id\`, \`order_id\`, \`status\` (\`pending\`), \`payment_url\` and \`expires_at\`; invoices expire after {{invoice_expiry}} by default. \`GET https://payvify.io/api/v1/invoices/<invoice_id>\` returns pending, confirming, paid or expired. Payvify makes up to five delivery attempts, and the dashboard keeps a delivery log with a resend button. See the [API docs](/docs), the [invoice lifecycle guide](/guides/rest-api-invoice-lifecycle-idempotent-checkout) and [webhook verification](/guides/hmac-sha256-webhook-verification-security-guide).

## When to offer TRON, Solana or an EVM network

Offer the networks your customers already use, ideally more than one.

- **USDT on TRON** suits customers holding USDT on an exchange or in a TRON wallet, and accepts a plain transfer from either. The sender pays for energy; the fee goes to your fee balance.
- **USDC, USDT or EURC on Solana** suits customers with a Solana wallet: very low network fees, about a second to count, and a single transaction, built by the checkout, that pays both you and the {{fee_percent}} fee. See [Solana](/networks/solana).
- **USDC or USDT on Base, Polygon, Arbitrum One or BNB Smart Chain** goes through the PayvifyRouter contract, which sends you {{net_percent}} and Payvify {{fee_percent}} in one transaction and counts in seconds. Because it is a contract call, the customer pays from a wallet they control, not by exchange withdrawal. See [Base](/networks/base) or [BNB Smart Chain](/networks/bnb-chain).
- **TRX** suits customers who hold TRON's own coin. It is converted at the live rate, so its value moves with the market once you hold it. See [accept TRX](/accept/trx).

Fix the coin but leave the network open, and customers pick the network their USDT is already on; a TRON pause then does not stop you getting paid. [Understanding USDC, USDT and EURC](/guides/understanding-stablecoins-usdc-usdt-eurc) compares the stablecoins.

## Customer mistakes, refunds and support

### Common mistakes

- **The wrong network.** Exchanges list USDT on several networks. A customer paying a TRON invoice who picks BEP-20 usually gets an error, because a \`T\` address is not a valid BNB Smart Chain or Ethereum address. That is why the payment page names the network, TRON Mainnet (TRC-20), notes that exchanges label it TRC20 or TRON, and warns that a payment on another network cannot be credited.
- **No TRX for energy.** With too little TRX or energy, a transfer can run out of energy and fail: it appears on-chain, moves no USDT and is not credited. Adding TRX and sending again fixes it.
- **A short or rounded amount.** Some exchanges deduct their withdrawal fee from the amount sent, and some customers round 120.0042 down to 120. The payment page asks exchange users to add the fee so the exact amount arrives. A short payment does not complete the invoice; the money is in your wallet, so support can refund it or settle the difference with the customer.

### Refunds and disputes

Neither the customer nor Payvify can reverse an on-chain payment. A refund is a new payment from your own wallet:

1. Ask for the refund address in writing. Do not send to the address the payment came from: an exchange withdrawal comes from the exchange's wallet, not the customer's.
2. Confirm the network and token: USDT on TRON, to a \`T\` address.
3. Keep TRX on your address, since sending USDT costs you energy too.

Record the refund's transaction ID with the order. Without chargebacks, disputes come to you directly, and the transaction ID, invoice and webhook log answer most payment questions. The [refund policy guide](/guides/chargeback-free-digital-goods-refund-policy) helps you set the rules in advance.

## Compliance and your responsibilities

Payvify verifies payments, screens payout addresses and paying wallets against sanctions and known-exploit lists, and never holds funds, which is why signup needs no identity documents. The duties of running your business stay with you:

- consumer law where you sell, including cancellation and refund rights, and your own refund policy;
- tax, accounting and invoicing, including the value of each payment when received;
- any licence or registration your business needs, and local rules on accepting crypto-assets;
- sanctions rules on who you sell to;
- age or identity checks where the law requires them.

One point is specific to stablecoins: Payvify cannot freeze a payment, but Tether can freeze USDT held at an address under its terms, for example at the request of law enforcement. See [how Payvify approaches compliance](/no-kyc-compliance) and [security](/security). This article is general information, not legal or tax advice.

## Next steps

1. [Create an account](/register), add your TRON address and send a little TRX to it, to activate it and cover future refunds.
2. Test with a small real payment: create a $1 invoice and pay it with USDC on Base or Solana, where the network fee is under a cent and the {{fee_percent}} fee is {{fee_of:1,cents}}. The payment page, checks and webhook behave exactly as they do for customers.
3. Estimate the fee on your volume with the [fee calculator](/#calculator).`,
};

export default article;
