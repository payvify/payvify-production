import type { VerticalArticleBody } from "../types";

const article: VerticalArticleBody = {
  slug: "litecoin-dogecoin-payments-for-merchants",
  title: "Accepting Litecoin and Dogecoin as low-fee options next to Bitcoin",
  excerpt:
    "Litecoin and Dogecoin confirm in minutes for network fees of about a cent. This guide explains how Payvify prices, matches and confirms LTC and DOGE payments, which addresses it accepts and who these coins suit.",
  meta_title: "Litecoin and Dogecoin Payments for Merchants",
  meta_description:
    "Accept Litecoin and Dogecoin straight to your wallet: block times, network fees, confirmations, address formats, volatility and the {{fee_percent}} fee explained.",
  focus_keyword: "Litecoin and Dogecoin payments",
  category: "Multi-Chain Payments",
  tags: ["Litecoin", "Dogecoin", "LTC and DOGE", "Small payments", "Bitcoin alternatives"],
  key_takeaways: [
    "Litecoin produces a block about every 2.5 minutes and Dogecoin about every minute, and network fees on both are usually around a cent, so they suit small orders where Bitcoin's fee and wait can be out of proportion.",
    "Payvify prices each invoice in USD or EUR, converts it at the live rate when the customer picks LTC or DOGE, and matches the payment by that exact amount at your address or by a transaction ID the customer pastes.",
    "Payments count after 2 confirmations on Litecoin, about 5 minutes, and 6 on Dogecoin, about 6 minutes; the full amount goes to your wallet and {{fee_percent}} is added to a fee balance that pauses these methods at {{fee_limit}} until you pay it in USDC or USDT.",
    "Both coins are volatile and Payvify does not convert them, so decide before you start whether to hold what you receive or move it into a stablecoin yourself, and state in your refund policy whether refunds are made in coins or in dollars.",
  ],
  faqs: [
    {
      question: "How long does a Litecoin or Dogecoin payment take to count?",
      answer:
        "By default Payvify counts a Litecoin payment after 2 blocks, about five minutes, and a Dogecoin payment after 6 blocks, about six minutes. Mined blocks arrive at irregular intervals, so a single payment can take a little more or less. Your webhook is sent once the confirmations are in.",
    },
    {
      question: "Why does Payvify refuse a Litecoin address that starts with 3?",
      answer:
        "Litecoin once used 3-addresses for scripts, and that format is also a valid Bitcoin address. Accepting it would let a Bitcoin address pasted into the Litecoin field by mistake be saved, and Litecoin payments would then go to an address your Litecoin wallet does not watch. Use an address that starts with ltc1, L or M instead.",
    },
    {
      question: "Does Payvify convert LTC or DOGE into dollars or stablecoins?",
      answer:
        "No. The coins arrive in your wallet as LTC or DOGE and stay there until you move them. If you prefer to hold dollars, you can exchange them for a stablecoin yourself, or offer USDC and USDT at checkout next to Litecoin and Dogecoin.",
    },
    {
      question: "What happens if a customer sends the wrong amount?",
      answer:
        "Payments are matched by the exact amount, so a short payment does not complete the invoice. The coins are still in your wallet, so you can refund them or settle the difference with the customer. Customers paying from an exchange should add the withdrawal fee so the exact amount arrives.",
    },
    {
      question: "How is the {{fee_percent}} fee collected on Litecoin and Dogecoin?",
      answer:
        "The whole payment goes to your address and {{fee_percent}} of its value is added to your Payvify fee balance. When the balance reaches {{fee_limit}}, Litecoin, Dogecoin and the other fee-balance methods pause until you pay it in USDC or USDT from the dashboard. They turn back on when that payment confirms.",
    },
    {
      question: "Which Dogecoin addresses can I use?",
      answer:
        "Dogecoin addresses start with D, or with A or 9 for script addresses. Payvify checks the format and checksum when you save the address, so a typo is refused before any customer pays to it.",
    },
  ],
  sources: [
    {
      label: "Litecoin project website",
      url: "https://litecoin.org/",
    },
    {
      label: "Litecoin Core source code repository",
      url: "https://github.com/litecoin-project/litecoin",
    },
    {
      label: "Dogecoin Foundation and Dogecoin project",
      url: "https://dogecoin.com/",
    },
    {
      label: "Dogecoin Core fee recommendation",
      url: "https://github.com/dogecoin/dogecoin/blob/master/doc/fee-recommendation.md",
    },
    {
      label: "Standard online card processing rates (published price list)",
      url: "https://stripe.com/pricing",
    },
  ],
  author_name: "Payvify Protocol Engineering",
  author_role: "Protocol and integrations team",
  author_bio:
    "The team that builds Payvify's checkout, the payment router contract and the multi-chain payment verification.",
  reviewer_name: "Payvify Research",
  reviewer_role: "Payments research team",
  reading_time_min: 10,
  schema_type: "Article",
  content: `Bitcoin is the coin many customers ask for first, but it is not always practical for a small order. When the Bitcoin network is busy, the fee to send can be a noticeable share of a $10 purchase, and a block takes about ten minutes on average. Litecoin and Dogecoin follow Bitcoin's design with faster blocks and network fees that are usually around a cent.

This guide is for merchants who accept Bitcoin, or plan to, and want cheaper options next to it: small online shops, creators, community projects and sellers of digital goods. It explains how Litecoin and Dogecoin payments work with Payvify, what can go wrong, and when a stablecoin is the better choice.

## Why small orders struggle on cards and bank transfers

Card pricing combines a percentage with a fixed fee per transaction, and the fixed part weighs most on small orders. At the standard US online rate of 2.9% plus $0.30, a $5 order loses about $0.45, close to 9%, before any extra for a foreign card or currency conversion. Chargebacks are a second problem for sellers of digital goods: a dispute can arrive weeks after the download, and its fee can exceed the order itself. Bank transfers are slow across borders, carry fixed fees and are impractical for a $5 purchase or a tip.

With Payvify the fee is {{fee_percent}} per payment, so a $5 order costs {{fee_of:5,cents}}, plus a network fee of about a cent that the customer pays. [The true cost of card processing](/blog/true-cost-of-card-processing-hidden-fees-2026) and [crypto vs cards and wires](/compare/crypto-vs-cards-and-wires) go through the numbers.

## Litecoin and Dogecoin next to Bitcoin

Both coins work like Bitcoin: proof-of-work mining, balances held as unspent outputs, and payments that become harder to reverse with every block added on top. The differences that matter at checkout:

- **Block time.** Bitcoin aims for a block about every 10 minutes, Litecoin about every 2.5 minutes and Dogecoin about every minute.
- **Network fees.** Usually around a cent or less on Litecoin and Dogecoin. Dogecoin Core recommends 0.01 DOGE per kilobyte, and a simple payment is well under a kilobyte. Fees still move with demand and with each coin's price.
- **Confirmations Payvify waits for.** 1 block on Bitcoin (about 10 minutes), 2 on Litecoin (about 5 minutes) and 6 on Dogecoin (about 6 minutes). These are defaults, and the platform can raise them.
- **Mining.** Dogecoin is merge-mined with Litecoin, so much of the same mining power secures both chains.

Dogecoin's six blocks do not make it slower: each block covers less time, so both coins land at five to six minutes. For digital goods and small orders that is a short wait. The [Bitcoin](/networks/bitcoin), [Litecoin](/networks/litecoin) and [Dogecoin](/networks/dogecoin) network pages have the details.

## How a Litecoin or Dogecoin payment works with Payvify

Payvify never holds the coins. The customer pays from their own wallet or exchange straight to your address, and Payvify watches the chain:

1. You create an invoice in USD or EUR, with the coin fixed or left to the customer.
2. When the customer picks LTC or DOGE, the price is converted at the live rate into an exact coin amount. The invoice stays open for a set window, {{invoice_expiry}} by default.
3. The payment page shows your address and the exact amount. The customer's wallet adds the network fee on top, so the full amount arrives.
4. Payvify finds the transaction that pays exactly that amount to your address. If the customer pastes a transaction ID instead, Payvify checks that transaction.
5. After 2 confirmations on Litecoin or 6 on Dogecoin, and once the checks pass, the invoice is marked paid and your webhook is sent.

The checks are the same as on every network: the right coin, the exact amount, your address and enough confirmations. A transaction already used for another invoice is refused, and your payout address and the paying wallet are screened against sanctions and known-exploit lists. See [accept LTC](/accept/ltc) and [accept DOGE](/accept/doge) for each coin.

### Why the exact amount matters

Every invoice for your store pays the same address, so the amount is what tells payments apart. Customers should copy it rather than round it. Someone paying from an exchange should check whether the exchange takes its withdrawal fee out of the amount sent; if so, they need to add it. A short payment does not complete the invoice, but the coins are already in your wallet, so it becomes a support question rather than a lost payment.

### Addresses Payvify accepts

Payout addresses are checked for format and checksum before they are saved.

- **Litecoin:** addresses starting with \`ltc1\`, \`L\` or \`M\`. Payvify refuses Litecoin addresses that start with \`3\`: that older format is also a valid Bitcoin address, so a Bitcoin address pasted into the Litecoin field by mistake would pass, and Litecoin payments would go to an address your Litecoin wallet does not watch. If your wallet shows a \`3\` address, switch to an \`ltc1\` or \`M\` address instead.
- **Dogecoin:** addresses starting with \`D\`, \`A\` or \`9\`.

Use wallets where you hold the keys. With two-factor authentication on, changing a payout address needs a one-time code.

### How the {{fee_percent}} fee is collected

The whole payment goes to your address and {{fee_percent}} of its value is added to your fee balance: a $20 order adds {{fee_of:20}}. When the balance reaches {{fee_limit}}, which takes {{fee_limit_sales}} of such payments, Bitcoin, Litecoin, Dogecoin, TRON and native ETH, POL and BNB payments pause until you pay the balance in USDC or USDT from the dashboard. They turn back on when that payment confirms, and router and Solana payments keep working in the meantime.

## Card processor, custodial gateway and Payvify

| Item | Card processor | Custodial crypto gateway | Payvify |
|---|---|---|---|
| Fees | Typically a percentage plus a fixed fee | Often a percentage, sometimes plus conversion or withdrawal fees | {{fee_percent}} per payment, no monthly or setup fee |
| Who holds the money | The processor, until payout | The gateway, until you withdraw | Nobody: coins land in your wallet |
| Chargebacks | Yes, often weeks after the sale | No card chargebacks | None: payments cannot be reversed |
| Payout timing | On a schedule, often days | When you withdraw | No payout step |
| Reserves and holds | Common for new or higher-risk merchants | Balances can be held during reviews | No Payvify balance to freeze |
| Signup | Business checks and underwriting | Identity checks are usual | No identity documents |
| Refunds | Back to the card through the processor | Often from your gateway balance | A new payment from your wallet |
| Conversion | Pays out in your currency | Often converts for you | None: you keep the LTC or DOGE |

No chargebacks also means no one in the middle can reverse a payment for you, so refunds are yours to send; [non-custodial vs custodial](/compare/non-custodial-vs-custodial) explains the trade-off.

## Integration blueprint

You can start without code: a payment link, a public page at payvify.io/@username for tips and open amounts, or a PDF invoice with a QR code. See [your first payment without code](/guides/receive-first-crypto-payment-no-code) and [public payment profiles](/guides/public-payment-profile-and-open-amount-links). For a store or app:

1. Create a store and add your Litecoin and Dogecoin payout addresses.
2. Keep the API key (\`pvf_live_...\`) and webhook secret on your server.
3. At checkout, create an invoice. Set \`currency\` and \`network\` to \`LTC\` and \`litecoin\`, or \`DOGE\` and \`dogecoin\`, to fix the coin, or leave both out so the customer chooses.
4. Send the customer to \`payment_url\`.
5. Verify \`X-Payvify-Signature\`, the HMAC-SHA256 of the raw body with your webhook secret, then fulfil on \`invoice.paid\`.

\`\`\`bash
curl -X POST https://payvify.io/api/v1/invoices \\
  -H "X-Payvify-Key: pvf_live_..." \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 12.5,
    "amount_currency": "USD",
    "order_id": "ORD-2077",
    "currency": "LTC",
    "network": "litecoin",
    "description": "Sticker pack",
    "callback_url": "https://shop.example.com/webhooks/payvify"
  }'
\`\`\`

The response (HTTP 201) includes \`invoice_id\`, \`order_id\`, \`status\` (\`pending\`), \`payment_url\` and \`expires_at\`. While confirmations build up, \`GET https://payvify.io/api/v1/invoices/<invoice_id>\` reports \`confirming\`. The webhook carries \`network\`, \`tx_hash\` and \`confirmations\`; Payvify makes up to five delivery attempts, and the dashboard log can resend one. The [API docs](/docs) cover every field.

## When Litecoin and Dogecoin make sense

### Who they suit

- **Small online orders.** Fees of about a cent and a five-to-six-minute wait fit orders of a few dollars, and [digital product stores](/solutions/digital-products) can deliver as soon as the webhook arrives.
- **Communities.** Both coins have long-standing communities of people who hold and spend them, and Dogecoin is known for tipping. Customers who already hold LTC or DOGE can pay without converting first.
- **Tips and creator sales.** A public payment page and open-amount links let supporters pay what they like; see [crypto payments for creators](/solutions/creators).
- **Digital goods.** A confirmed payment cannot be reversed, so there is no chargeback after delivery.

They fit less well for large invoices, where a price move between payment and sale matters more, and for business customers who want invoices in stable money. Offer [USDC](/accept/usdc) or USDT for those, and keep [Bitcoin](/accept/btc) for customers who ask for it.

### Price moves and stablecoins

LTC and DOGE are volatile. The checkout itself is protected: the coin amount is fixed at the live rate when the customer chooses the coin, and the invoice expires after its window. Once the coins arrive, the price risk is yours, and Payvify does not convert them. Decide in advance:

- hold them, if you accept the risk and want to keep the coin;
- move some or all of each payment into a stablecoin yourself, through an exchange or swap service you choose, at your own cost;
- or offer USDC and USDT next to LTC and DOGE, so customers who do not mind can pay in a stablecoin.

Whatever you choose, record the USD or EUR value of each payment when it arrives, and remember that selling or swapping coins can have tax consequences. The CSV export of your ledger helps; see [crypto bookkeeping and tax readiness](/guides/crypto-bookkeeping-csv-ledgers-tax-readiness).

## Refunds, disputes and support

Neither the customer nor Payvify can reverse a confirmed Litecoin or Dogecoin payment. A refund is a new payment from your own wallet:

1. Ask for a refund address in writing. A payment from an exchange comes from the exchange's wallet, so coins sent back to that address may never reach the customer.
2. Check the address type. A Litecoin address that starts with \`3\` looks exactly like a Bitcoin address, so confirm that it belongs to the customer's Litecoin wallet.
3. Decide, and say in your policy, whether a refund returns the same number of coins or the same USD or EUR value. With volatile coins the two drift apart.
4. Keep a little extra LTC or DOGE for the network fee, then record the refund's transaction ID with the order.

Without chargebacks, complaints come to you directly. The transaction ID, invoice and webhook log answer most questions, and anyone can look up a Litecoin or Dogecoin transaction on a public block explorer. The [refund policy guide](/guides/chargeback-free-digital-goods-refund-policy) helps you set the rules in advance.

## Compliance and your responsibilities

Payvify verifies payments, screens payout addresses and paying wallets against sanctions and known-exploit lists, and never holds funds, which is why signup needs no identity documents. The duties of running your business stay with you:

- consumer law where you sell, including cancellation and refund rights, and your own refund policy;
- tax, accounting and invoicing, including the value of each payment when received and any gain or loss when you sell coins;
- any licence or registration your business needs, and local rules on accepting crypto-assets;
- sanctions rules on who you sell to;
- age or identity checks where the law requires them.

See [how Payvify approaches compliance](/no-kyc-compliance). This article is general information, not legal or tax advice.

## Next steps

1. [Create an account](/register) and add your Litecoin and Dogecoin addresses.
2. Test with a small real payment: create a $1 invoice and pay it with USDC on Base or Solana, where the network fee is under a cent and the {{fee_percent}} fee is {{fee_of:1,cents}}. The payment page, checks and webhook behave exactly as they do for customers.
3. Pay a small LTC or DOGE invoice yourself to see the confirmation wait.
4. Offer LTC and DOGE next to Bitcoin and a stablecoin, and see which your customers choose.
5. Estimate your costs with the [fee calculator](/#calculator).`,
};

export default article;
