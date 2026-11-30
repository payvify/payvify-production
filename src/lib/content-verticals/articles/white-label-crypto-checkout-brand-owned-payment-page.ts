import type { VerticalArticleBody } from "../types";

const article: VerticalArticleBody = {
  slug: "white-label-crypto-checkout-brand-owned-payment-page",
  title: "White-label crypto checkout that puts your brand on the payment page",
  excerpt:
    "Payvify's white-label checkout puts your store name, logo and accent colour on the payment page and removes Payvify's branding and ads. Here is what changes, what it costs, what stays the same and how to turn it on.",
  meta_title: "White-Label Crypto Checkout: Your Brand on the Payment Page",
  meta_description:
    "Show your store name, logo and colour on the crypto payment page. White-label adds {{wl_surcharge}} until {{wl_free_threshold}} is settled, then it is free. Funds still go to you.",
  focus_keyword: "white-label crypto checkout",
  category: "Checkout UX & SXO",
  tags: ["White-label", "Checkout", "Branding", "Payment page", "Stablecoins"],
  key_takeaways: [
    "White-label puts your store name, logo and accent colour on the Payvify payment page and removes Payvify's branding and ads, so the last step of checkout looks like your store.",
    "It adds {{wl_surcharge}} per payment, recorded on your fee balance, on top of the standard {{fee_percent}} until your store has settled {{wl_free_threshold}}. After that it costs nothing extra.",
    "The money flow does not change: customers still pay from their own wallet straight to yours, with the same on-chain checks, the same API and the same signed invoice.paid webhook.",
    "Two limits matter: the page address stays on payvify.io, and branding pauses while the fee balance sits at its {{fee_limit}} limit, until you pay it in USDC or USDT from the dashboard.",
  ],
  faqs: [
    {
      question: "Does white-label change where my customers' money goes?",
      answer:
        "No. Customers still pay from their own wallet straight to your payout address, and Payvify never holds the funds. The same on-chain checks run and the same signed invoice.paid webhook reaches your server. White-label only changes how the payment page looks.",
    },
    {
      question: "How much does white-label checkout cost?",
      answer:
        "It adds {{wl_surcharge}} per payment on top of the standard {{fee_percent}} until your store has settled {{wl_free_threshold}}, and then it is free. On a $200 order in that period you pay {{fee_of:200}} in standard fee and {{wl_fee_of:200}} in surcharge. The surcharge is recorded on your fee balance, and the {{wl_free_threshold}} counts everything your store has settled.",
    },
    {
      question: "Can the payment page run on my own domain?",
      answer:
        "No. The payment page stays on payvify.io, at payvify.io/pay/ followed by the invoice id. Your store name, logo and accent colour appear on it, and Payvify's branding and ads are removed. Tell customers on your checkout that payment happens on a payvify.io page.",
    },
    {
      question: "What happens when my fee balance reaches its limit?",
      answer:
        "When the balance reaches {{fee_limit}}, the payment page shows Payvify's standard branding again and the payment methods that depend on the balance pause. Router and Solana payments keep working, so customers can still pay. Pay the balance in USDC or USDT from the dashboard and your branding returns once that payment confirms.",
    },
    {
      question: "Do I need to change my API integration to use white-label?",
      answer:
        "No. White-label is a store setting in the dashboard, not an API field. You create invoices with the same POST /api/v1/invoices call, and the payment_url you get back opens on your branded page.",
    },
    {
      question: "Which logo file should I upload?",
      answer:
        "Upload a clear image of your logo and Payvify converts it to WebP, a format designed for small files on the web. Use a simple version that stays readable at small sizes, including on a phone.",
    },
  ],
  sources: [
    {
      label: "Baymard Institute: cart abandonment rate and reasons shoppers abandon checkout",
      url: "https://baymard.com/blog/cart-abandonment-rate",
    },
    {
      label: "Google for Developers: WebP, an image format for the web",
      url: "https://developers.google.com/speed/webp",
    },
    {
      label: "European Commission: Consumer Rights Directive",
      url: "https://commission.europa.eu/law/law-topic/consumer-protection-law/consumer-contract-law/consumer-rights-directive_en",
    },
    {
      label: "WIPO: Trademarks",
      url: "https://www.wipo.int/en/web/trademarks",
    },
    {
      label: "16 CFR Part 461, Rule on Impersonation of Government and Businesses (Cornell LII)",
      url: "https://www.law.cornell.edu/cfr/text/16/part-461",
    },
  ],
  author_name: "Payvify Product Team",
  author_role: "Product and checkout team",
  author_bio: "The team that designs Payvify's checkout, dashboards and merchant onboarding.",
  reviewer_name: "Payvify Protocol Engineering",
  reviewer_role: "Protocol and integrations team",
  reading_time_min: 10,
  schema_type: "Article",
  content: `A customer fills a cart in your store, clicks pay and lands on a page with another company's name at the top. Some will not mind. Others will stop to check who they are paying, and some of those will leave.

The payment step is where a shopper commits money, and a crypto transfer cannot be pulled back. A page that looks like the store they just left removes one reason to hesitate.

This article is for merchants who accept crypto with Payvify, or plan to, and want the payment page to carry their own brand. It covers what white-label changes, what it costs, what stays the same, how to turn it on and where its limits are.

## Why the payment page should look like your store

Checkout research from the Baymard Institute lists distrust of a site with payment details among the reasons shoppers give for abandoning a purchase. A crypto payment raises the stakes: the transfer is final, so the customer wants to be sure the page belongs to the shop they chose.

White-label helps in three ways:

- **Trust at the moment of payment.** The customer sees your name and logo where they expect them, not an unfamiliar brand.
- **Fewer reasons to abandon.** A page that matches your store reads as the last step of your own checkout, not a hand-off. How much this helps depends on your audience, so compare paid and expired invoices before and after you turn it on.
- **Consistent records.** The name on the payment page matches your order confirmation, your receipt and your support replies, so a customer looking back at a purchase finds one name throughout.

## Why card and bank checkouts are hard to get right

Card processors let you brand a checkout, but the trade-offs sit elsewhere. Hosted card pages often follow the processor's layout, and taking card details on your own page brings card-security compliance duties. Card sales typically carry a percentage plus a fixed fee. A customer can dispute a payment with their bank after the goods have gone, and processors can hold reserves or freeze an account after a review. See [why payment processors freeze merchant accounts](/blog/why-payment-processors-freeze-merchant-accounts) and [how crypto compares with cards and wires](/compare/crypto-vs-cards-and-wires).

Bank transfers have no payment page. The customer copies your account details into a banking app, cross-border transfers can take days, and you match each one to an order by hand.

A branded crypto payment page carries your look, the customer pays your wallet directly, and no dispute process can reverse the sale later.

## What white-label changes, and what it leaves alone

### What changes

- **Your store name** appears on the payment page instead of Payvify's.
- **Your logo** appears next to it. Upload an image and Payvify converts it to WebP, an image format Google designed for smaller files on the web, which keeps the page light on phones.
- **Your accent colour** is used on the page.
- **Payvify's branding and ads** are removed.

### What stays the same

White-label changes how the page looks, not how the payment works:

1. Your store creates an invoice priced in USD or EUR.
2. The customer opens the invoice's hosted payment page, which now shows your brand.
3. They choose a coin and network, unless you fixed them. Coins with a market price, such as BTC or SOL, are converted at the live rate when the customer picks them.
4. They pay from their own wallet straight to your payout address. For USDC and USDT on Base, Polygon, Arbitrum One and BNB Smart Chain, the PayvifyRouter contract sends {{net_percent}} to you and {{fee_percent}} to Payvify in the same transaction. On Solana, the checkout builds one transaction with both transfers.
5. Payvify checks the token contract, the exact amount, your address and the confirmations. It refuses a transaction already used for another invoice and screens the paying wallet against sanctions and known-exploit lists.
6. When the payment is final, Payvify sends a signed \`invoice.paid\` webhook to your callback URL, and your store marks the order paid and sends its receipt.

Payvify never holds the money: there is no Payvify balance, no withdrawal and nothing to freeze. See [how non-custodial gateways work](/blog/how-non-custodial-crypto-payment-gateways-work) for more depth.

## What it costs, and how it compares

The standard fee is {{fee_percent}} per payment, with no monthly or setup fee. White-label adds another {{wl_surcharge}} per payment until your store has settled {{wl_free_threshold}}, and from then on it is free. The standard {{fee_percent}} is collected as before, and the white-label surcharge is recorded on your fee balance. Because the {{wl_free_threshold}} counts everything the store has settled, a store that is already past it pays no surcharge.

### A worked example

A new store sells about $5,000 a month, mostly in USDC on Base.

- Standard fee: {{fee_percent}} of $5,000 is {{fee_of:5000}} a month, taken inside each payment by the router.
- White-label surcharge: {{wl_surcharge}} of $5,000 is another {{wl_fee_of:5000}} a month, recorded on the fee balance.
- Total while the surcharge applies: {{wl_total_of:5000}} a month, or {{wl_total_percent}} of sales.
- It passes {{wl_free_threshold}} settled at the end of month {{wl_months:5000,word}}. From then on it pays only the standard {{fee_of:5000}} a month.

The surcharge comes to about {{wl_fee_of:threshold}} in total, which is {{wl_surcharge}} of {{wl_free_threshold}}. On a single $200 order in that period, the store pays {{fee_of:200}} in standard fee and {{wl_fee_of:200}} in surcharge.

### When branding pauses, and other limits

- **The fee balance has {{fee_limit,a}} limit.** It collects the white-label surcharge, plus the {{fee_percent}} on Bitcoin, Litecoin, Dogecoin and TRON payments and on ETH, POL and BNB sent as native coins. At {{wl_surcharge}}, every $1,000 of white-label payments adds {{wl_fee_of:1000}}.
- **Branding pauses at the limit.** When the balance reaches {{fee_limit}}, the payment page shows Payvify's standard branding again and the payment methods that depend on the balance pause. Router and Solana payments keep working, so customers can still pay. Pay the balance in USDC or USDT from the dashboard and branding returns once that payment confirms. Paying it as it builds up keeps your brand on the page.
- **The page address stays on payvify.io.** Each invoice opens at \`payvify.io/pay/<invoice_id>\`, and there is no custom domain. Mention on your checkout that payment happens on payvify.io, so the address bar is no surprise.
- **The chain stays public.** Router payments call the PayvifyRouter contract, which anyone can see in a block explorer.

### Standard, white-label or your own checkout

Some merchants weigh white-label against building their own crypto checkout.

| Feature | Standard checkout | White-label checkout | Your own checkout |
|---|---|---|---|
| Brand on the page | Payvify's | Your name, logo and colour | Entirely yours |
| Page address | payvify.io | payvify.io | Your own domain |
| Fee | {{fee_percent}} per payment | {{wl_total_percent}} until {{wl_free_threshold}} settled, then {{fee_percent}} | No gateway fee; build and running costs |
| Where the money goes | Your wallet | Your wallet | Your wallet |
| Payment checks | Done by Payvify | Done by Payvify | You build and maintain them |
| Signed webhooks | Included | Included | You build them |
| Sanctions screening | Included | Included | You source and run it |
| Setup | Create a store | One dashboard setting | A development project |

Building your own makes sense when the page must live on your domain and you have engineers to run nodes, price feeds, confirmation tracking and screening for as long as it exists.

## Integration blueprint

White-label is a store setting, not an API field. If you already create invoices, the dashboard is the only new step.

1. Add a payout address for each network you accept. Payvify checks the format and checksum of each address before saving it. Turn on [two-factor authentication](/security), so changing a payout wallet needs a one-time code.
2. In the dashboard, open the white-label settings, switch them on, accept the surcharge, upload your logo and pick your accent colour. Save.
3. Create an invoice from your server for each order, as below. Leave out \`currency\` and \`network\` to let the customer choose, or set them, for example to \`USDC\` and \`base\`, to fix the method.
4. Send the customer to the \`payment_url\` in the response. It opens on your branded page.
5. Verify the \`X-Payvify-Signature\` header on every webhook. It is \`sha256=\` followed by the HMAC-SHA256 of the raw body, keyed with your webhook secret. Mark the order paid on \`invoice.paid\`, as the [webhook verification guide](/guides/hmac-sha256-webhook-verification-security-guide) shows.
6. Before going live, pay a $1 invoice from a second wallet with USDC on Base or Solana. The network fee is under a cent, the {{fee_percent}} fee is {{fee_of:1,cents}} (plus {{wl_fee_of:1,cents}} of surcharge while it applies), and the payment page, checks and webhook behave exactly as they will for customers.

\`\`\`bash
curl -X POST https://payvify.io/api/v1/invoices \\
  -H "X-Payvify-Key: $PAYVIFY_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "amount": 120,
    "amount_currency": "EUR",
    "order_id": "order_10482",
    "description": "Order 10482",
    "callback_url": "https://shop.example.com/webhooks/payvify",
    "success_url": "https://shop.example.com/orders/10482",
    "metadata": { "customer_id": "cus_881" }
  }'
\`\`\`

The API returns HTTP 201 with \`invoice_id\`, \`order_id\`, \`status\` (\`pending\`), \`payment_url\` and \`expires_at\`. Invoices expire after {{invoice_expiry}} by default, and \`GET https://payvify.io/api/v1/invoices/<invoice_id>\` returns the current status: pending, confirming, paid or expired. The [API docs](/docs) list every field, and the [invoice lifecycle guide](/guides/rest-api-invoice-lifecycle-idempotent-checkout) shows how to avoid duplicate invoices. WooCommerce stores can use the [plugin](/docs/woocommerce) instead.

## Coins and networks for a branded checkout

- **Stablecoins through the router.** [USDC](/accept/usdc) and [USDT](/accept/usdt) on [Base](/networks/base), Polygon, Arbitrum One and BNB Smart Chain settle the standard fee inside the payment. They count after 2 to 3 blocks, which takes seconds, and suit most stores.
- **Solana.** USDC, USDT, EURC and SOL go in one transaction that carries both transfers, and a payment counts in about a second ([Solana](/networks/solana)).
- **Euro pricing.** [EURC](/accept/eurc) on Base and Solana suits customers who hold euros.
- **Bitcoin, Litecoin, Dogecoin, TRON and native coins.** The whole payment reaches you, and the {{fee_percent}} goes on your fee balance next to the white-label surcharge. Offer them if your customers ask, but expect to pay the balance more often. A payment counts after about 10 minutes on Bitcoin, 5 on Litecoin, 6 on Dogecoin and a minute on TRON.

## Refunds, disputes and support

On-chain payments cannot be reversed by the payer or by Payvify. A refund is a new payment you send from your own wallet. With white-label, customers see your name throughout, so they will come to you first: they paid you directly.

- **Publish a refund policy.** Say when you refund, in which coin and network, and how long it takes. The [refund policy guide](/guides/chargeback-free-digital-goods-refund-policy) covers the wording.
- **Refund to a confirmed address.** Send refunds to an address the customer confirms in writing. A payment sent from an exchange account may come from an address the customer does not control.
- **Keep the references.** Store the invoice id and transaction hash with each order. The ledger exports to CSV, as the [bookkeeping guide](/guides/crypto-bookkeeping-csv-ledgers-tax-readiness) explains.
- **Make support easy to find.** Show a contact on your store and in your order emails. With no chargeback process, a fast, fair answer is how disagreements get resolved.

## Compliance and your responsibilities

Payvify verifies each payment on-chain, screens payout addresses and paying wallets against sanctions and known-exploit lists, signs every webhook and encrypts API keys and webhook secrets at rest with AES-256-GCM. It never holds funds, which is why signup needs no identity documents, as the [compliance page](/no-kyc-compliance) explains.

White-label adds duties of its own, because your name is now on the page:

- **Use a truthful store name.** Show the business the customer is buying from, or a trading name you are entitled to use.
- **Do not impersonate other brands.** Do not use another company's name, logo or colours, or suggest a partnership or endorsement you do not have. Trademarks protect the signs that tell one business's goods and services apart from another's, as WIPO explains. In the US, the FTC's impersonation rule, 16 CFR Part 461, prohibits falsely posing as a business or misrepresenting an affiliation with one.
- **Meet consumer information duties.** Under the EU's Consumer Rights Directive, for example, traders selling at a distance must give their identity, address and contact details before the contract is made. A logo on the payment page does not replace that information on your store.

As with any checkout, the rest is also yours: consumer law and refunds, tax and invoicing, any licence your business needs, sanctions compliance for your own customers and markets, and age or identity checks where the law requires them.

This article is general information, not legal or tax advice. Ask a qualified adviser about your situation.

## Next steps

1. If you are new to Payvify, [create an account](/register) and a store.
2. Open the dashboard and turn on white-label for your store.
3. Upload your logo, pick your accent colour and pay a $1 invoice to see the branded page.
4. Connect your webhook using the [API docs](/docs), and estimate the standard fee for your volume with the [fee calculator](/#calculator).
`,
};

export default article;
