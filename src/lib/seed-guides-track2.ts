import type { SeedGuideDefinition } from "./seed-guides-track1";

export const SEED_GUIDES_TRACK_2: SeedGuideDefinition[] = [
  {
    id: "gde_t2_06_woocommerce_setup",
    slug: "woocommerce-non-custodial-crypto-checkout-setup",
    title:
      "Complete WooCommerce Crypto Payment Setup: 1-Click Plugin, API Keys, and HMAC Webhooks",
    subtitle:
      "Install Payvify's single-file WordPress gateway plugin, bind encrypted Merchant API & HMAC-SHA256 secrets, automate WooCommerce order completion, and bypass CDN/WAF callback blocks.",
    meta_title:
      "WooCommerce Crypto Payment Setup (USDC & USDT) | Plugin & HMAC Webhooks",
    meta_description:
      "Complete operational guide to installing payvify-woocommerce.php on WordPress/WooCommerce, configuring pvf_live_ and whsec_ keys, and verifying HMAC-SHA256 order fulfillment.",
    difficulty_level: "intermediate",
    learning_track: "merchants",
    track_order: 1,
    estimated_minutes: 12,
    prerequisites: [
      "A WordPress 6.2+ site running an active WooCommerce 8.0+ storefront over HTTPS (or localhost for testing)",
      "A Payvify account switched to 'Developer & Stores' mode inside /dashboard",
      "Administrator access to WordPress Plugins and WooCommerce -> Settings -> Payments",
    ],
    key_takeaways: [
      "Payvify's official WooCommerce gateway (payvify-woocommerce.php) is a single-file, zero-dependency PHP integration that never injects slow third-party JavaScript onto your product or cart pages.",
      "Merchant Store API Keys (pvf_live_...) remain strictly server-side inside WordPress options, while order-paid notifications verify constant-time HMAC-SHA256 signatures (hash_equals) over raw php://input bytes.",
      "Each order stores its Payvify invoice_id, and a webhook is accepted only when its signed invoice_id, timestamp and amount match that order, which stops spoofed or replayed order completions.",
      "Testing end-to-end with a $1 order first lets you confirm firewall/CDN webhook reachability (?wc-api=wc_payvify_gateway) before enabling live USDC and USDT checkout.",
    ],
    intro_markdown: `WordPress and [WooCommerce](/solutions/woocommerce) power millions of independent digital download shops, hardware brands, supplement stores, and international B2B catalogs—exactly the verticals most frequently hit by **sudden 10% credit-card rolling reserves**, **cross-border false declines**, and **\$25 friendly-fraud chargebacks**. Adding a non-custodial [USDC](/accept/usdc) and [USDT](/accept/usdt) payment option alongside your existing card gateway lets global and crypto-preferred shoppers check out at a **{{fee_percent,dp2}} flat fee** while settling {{net_percent}} of every order straight into your own EVM wallet before a single package leaves your warehouse.

Most WordPress crypto plugins suffer from two architectural flaws: either they act as custodial middlemen requiring weeks of KYB paperwork, or they ship bloated 15-megabyte React bundles that degrade Core Web Vitals (LCP and INP) across your entire storefront. Payvify takes the opposite engineering approach: our downloadable gateway at [\`/docs/woocommerce\`](/docs/woocommerce) is a **clean, self-contained, single-file PHP plugin** built directly on native WordPress HTTP and \`WC_Payment_Gateway\` APIs.

This guide walks store owners and WordPress engineers through downloading the plugin, provisioning store-scoped API and webhook secrets, testing live HMAC-SHA256 order transitions on Base Sepolia, and configuring Cloudflare or Wordfence rules so automated callbacks never drop.`,
    steps: [
      {
        step_number: 1,
        title: "Switch to Developer & Stores Mode and Provision Your Store Credentials",
        body_markdown: `Sign in to \`/dashboard\` and toggle the top workspace switcher to **Developer & Stores**. Either select your provisioned default store or click **Create New Store** to isolate your WooCommerce storefront's accounting from freelance links:
- **Store Name:** Enter your public brand name (displayed on the hosted \`/pay/[invoice_id]\` header).
- **Per-Network Payout Wallets:** Verify your \`0x\` payout destination across Base, Polygon, Arbitrum One, BNB Smart Chain, and Base Sepolia (protected by 2FA Wallet-Lock if enabled).
- **Reveal Secrets:** Click **Reveal Secrets** on your store card to copy your **Merchant Store API Key** (\`pvf_live_...\`) and **Webhook HMAC Secret** (\`whsec_...\`). Keep both values confidential—they authenticate server-to-server invoice creation and webhook verification.`,
        verification:
          "Confirm your copied API key starts with pvf_live_ and your webhook secret starts with whsec_.",
      },
      {
        step_number: 2,
        title: "Download and Install the Payvify for WooCommerce Plugin",
        body_markdown: `Visit [\`/docs/woocommerce\`](/docs/woocommerce) and click **Download the plugin (.zip)**. You have two clean installation options on WordPress:
1. **ZIP Upload via WP-Admin:** Open **WordPress Admin -> Plugins -> Add New Plugin -> Upload Plugin**, upload the archive, and click **Activate Plugin**.
2. **Direct SFTP / SSH Placement:** Download the single file \`payvify-woocommerce.php\` from the same page, create folder \`wp-content/plugins/payvify-woocommerce/\` and place the file there with standard \`0644\` file permissions, and activate **Payvify for WooCommerce** in your Plugins list.`,
        verification:
          "Open WooCommerce -> Settings -> Payments and verify that Payvify appears as an available payment method.",
      },
      {
        step_number: 3,
        title: "Configure the API Key, Webhook Secret, and Coins Offered",
        body_markdown: `Click **Manage** beside Payvify inside **WooCommerce -> Settings -> Payments** and populate the configuration fields:
- **Enabled:** Tick the box to offer Payvify at checkout.
- **Title shown at checkout:** Keep \`Pay with crypto\` or write your own.
- **Payvify URL:** Keep \`https://payvify.io\`.
- **API key:** Paste your \`pvf_live_...\` key.
- **Webhook secret:** Paste your \`whsec_...\` secret.
- **Coins offered:** Keep **Customer chooses on the Payvify payment page** to offer every coin your store has a payout address for, or choose a single network and coin such as USDC on Base.

The read-only **Webhook URL** on that screen (\`https://yourstore.com/?wc-api=wc_payvify_gateway\`) is sent with every invoice, so there is nothing to paste into Payvify; allow it in your firewall. Then click **Test connection**: it should report that the API key is valid.`,
        verification:
          "Save the settings, then open your WooCommerce checkout page as a guest shopper to confirm the Payvify payment radio option renders cleanly.",
      },
      {
        step_number: 4,
        title: "Place a $1 Test Order and Pay It From Your Wallet",
        body_markdown: `Add a test product to your WooCommerce cart, proceed to Checkout, choose **Pay with crypto**, and click **Place Order**. Behind the scenes, WordPress sends an authenticated \`POST /api/v1/invoices\` request containing the order total and its currency (USD or EUR), \`order_id\`, \`callback_url\`, and \`success_url\` (your WooCommerce order-received page), sets the order to \`Pending payment\`, and redirects the browser to \`/pay/[invoice_id]\`.

On the hosted checkout page, pay the \$1 order from your own wallet with USDC on Base. Once it confirms, Payvify marks the invoice \`paid\`, computes \`X-Payvify-Signature: sha256=<hmac>\` over the raw JSON body, and dispatches the webhook \`POST\` to \`?wc-api=wc_payvify_gateway\`.`,
        verification:
          "Open WooCommerce -> Orders: confirm your test order automatically transitioned from 'Pending payment' to 'Processing' (or 'Completed' for virtual/downloadable products) with an order note recording the verified 0x transaction hash.",
      },
      {
        step_number: 5,
        title: "Allowlist the WC-API Endpoint Against Caching and Bot Firewalls",
        body_markdown: `In production WordPress environments, aggressive page-caching plugins (WP Rocket, LiteSpeed Cache) or Web Application Firewalls (Cloudflare Bot Fight Mode, Wordfence) sometimes challenge or cache automated \`POST\` requests to \`/?wc-api=wc_payvify_gateway\`.

Configure two explicit exclusions before going live:
1. **Page Cache Exclusion:** Exclude any URI containing \`wc-api=\` from HTML/query caching.
2. **WAF / Cloudflare Rule:** Allowlist incoming \`POST\` requests to URI path/query \`*wc-api=wc_payvify_gateway*\` without JavaScript Managed Challenges or CAPTCHA interstitials—security is already enforced cryptographically via constant-time \`hash_equals()\` HMAC-SHA256 verification inside the PHP handler!`,
        verification:
          "Inspect the Webhook Delivery Logs table in Payvify /dashboard (Developer Mode) and confirm HTTP Status 200 OK on your test order callback.",
      },
      {
        step_number: 6,
        title: "Check the Coins You Offer and Go Live",
        body_markdown: `Once your \$1 test order shows \`HTTP 200\` webhook delivery and automatic WooCommerce status completion, return to **WooCommerce -> Settings -> Payments -> Payvify**, check that **Coins offered** is set the way you want (the customer chooses by default), and save. Your store is now live globally with zero custody risk.`,
        verification:
          "Place a $1.00 live mainnet test order to verify real wallet settlement into your hardware or Safe multisig address.",
      },
    ],
    deep_dive_markdown: `## WooCommerce Webhook Security & Order State Mapping Reference

Understanding how Payvify's callback lifecycle maps to native WooCommerce statuses prevents double-fulfillment bugs and simplifies custom fulfillment hooks:

| Payvify Event / Invoice State | Signature Verification Check | WooCommerce Order Status Transition | WooCommerce Order Note Recorded |
| :--- | :--- | :--- | :--- |
| **Checkout Created (\`pending\`)** | Server-side \`X-Payvify-Key\` auth | \`pending\` (Awaiting Payment) | Stores \`_payvify_invoice_id\` meta on order |
| **Block Confirming (\`confirming\`)** | Polled on hosted \`/pay/[id]\` | Remains \`pending\` / \`on-hold\` | Waits for chain finality threshold (2–3 blocks) |
| **Webhook \`invoice.paid\`** | \`hash_equals()\` HMAC + invoice id, timestamp and amount match | \`processing\` (Physical) or \`completed\` (Virtual) | Records network, token amount, and explorer \`tx_hash\` |
| **Duplicate / Replayed Webhook** | \`$order->is_paid()\` idempotency guard | No duplicate mutation (returns \`HTTP 200\`) | Safely ignored to prevent duplicate license emails |
| **Window Elapsed (\`expired\`)** | {{invoice_expiry,adj}} quote timer elapsed | WooCommerce stock hold released | Shopper can generate a fresh checkout attempt |

### Economic Impact on a \$50,000/Month WooCommerce Store
Consider an international WordPress store selling \$100 average carts (\$50,000/month across 500 orders):
- **Legacy Card Gateway (2.9% + \$0.30 + 1.5% cross-border fee + 3 monthly chargebacks):** Costs **\$2,350/month** in processing fees plus **\$375/month** in lost merchandise and \$25 dispute penalties = **\$32,700/year** lost.
- **Payvify WooCommerce Plugin (0.50% flat, \$0.00 fixed, 0 chargebacks):** Costs **\$250/month** (\$3,000/year), adding **+\$29,700/year** directly back to net store profit—while keeping 100% of funds out of rolling reserves. Explore full API payload schemas in our [REST API v1 Reference](/docs).`,
    faqs: [
      {
        question: "Does the Payvify WooCommerce plugin work with WooCommerce High-Performance Order Storage (HPOS)?",
        answer:
          "Yes. Because the plugin interacts with orders exclusively through WooCommerce's CRUD methods (wc_get_order(), $order->update_meta_data(), $order->payment_complete(), and $order->save()) rather than legacy wp_postmeta SQL queries, it is compatible with both HPOS custom tables and classic WordPress post storage.",
      },
      {
        question: "What happens if my WordPress server goes down for 2 minutes right when a customer pays?",
        answer:
          "First, your money ({{net_percent}}) is already safely settled on-chain inside your own 0x wallet—server downtime never risks funds. Second, Payvify logs the failed webhook HTTP status inside /dashboard (and /admin), allowing you to click 'Resend Webhook' in one click as soon as WordPress is back online.",
      },
      {
        question: "Can I keep Stripe and PayPal enabled alongside Payvify on WooCommerce?",
        answer:
          "Absolutely. Payvify registers as an independent WC_Payment_Gateway option at checkout so domestic credit-card buyers use Stripe while international, privacy-conscious, and crypto-holding buyers select USDC/USDT.",
      },
      {
        question: "Can a malicious user fake a POST request to /?wc-api=wc_payvify_gateway to mark their order paid?",
        answer:
          "No. Without your AES-256-GCM encrypted whsec_... secret, an attacker cannot forge a valid X-Payvify-Signature HMAC-SHA256 digest over the raw request body. Any request with a missing or mismatched signature is rejected immediately with HTTP 401 before touching the order.",
      },
      {
        question: "How are virtual/downloadable WooCommerce products handled upon payment?",
        answer:
          "Calling $order->payment_complete($txHash) triggers WooCommerce's native fulfillment logic: orders containing only items marked both 'Virtual' and 'Downloadable' transition straight to 'Completed' and email download links immediately, while physical shipments move to 'Processing'.",
      },
    ],
    sources: [
      {
        label: "WooCommerce Official Developer Docs — Payment Gateway API",
        url: "https://developer.woocommerce.com/docs/features/payments/payment-gateway-api/",
      },
      {
        label: "PHP Manual — hash_equals Timing-Safe HMAC String Comparison",
        url: "https://www.php.net/manual/en/function.hash-equals.php",
      },
      {
        label: "IETF RFC 2104 — HMAC: Keyed-Hashing for Message Authentication",
        url: "https://datatracker.ietf.org/doc/html/rfc2104",
      },
    ],
    related_links: [
      { label: "Download WooCommerce Plugin", href: "/docs/woocommerce" },
      { label: "WooCommerce Industry Solution", href: "/solutions/woocommerce" },
      { label: "REST API v1 & Webhooks Docs", href: "/docs" },
      { label: "Accept USDT Globally", href: "/accept/usdt" },
    ],
    author_name: "Devon Lindqvist",
    author_role: "Senior Protocol Integration Engineer at Payvify",
    reviewer_name: "Marcus Vance",
    reviewer_role: "Principal Web3 Security Architect at Payvify",
    last_reviewed_at: "2026-11-24T16:00:00.000Z",
  },
  {
    id: "gde_t2_07_freelance_usdc_invoicing",
    slug: "cross-border-freelance-invoicing-usdc-workflow",
    title:
      "International Freelance Invoicing With USDC: Replacing 5% SWIFT Wires With {{fee_percent}} Settlement",
    subtitle:
      "A complete cross-border billing playbook for engineers, designers, and agencies: fee math vs. SWIFT/PayPal/Payoneer, client-friendly PDF invoice clauses, and instant 2-second settlement.",
    meta_title:
      "International Freelance Invoicing With USDC (0.5% vs SWIFT & PayPal)",
    meta_description:
      "Replace 4%–6% international SWIFT wire and PayPal fees with 0.5% non-custodial USDC invoicing on Base, Arbitrum, and Polygon. Includes client onboarding copy and PDF QR workflow.",
    difficulty_level: "intermediate",
    learning_track: "merchants",
    track_order: 2,
    estimated_minutes: 11,
    prerequisites: [
      "A Payvify account in Freelancer (No-Code) Mode and a self-custodied 0x wallet",
      "An existing invoice template (PDF, Notion, Figma, or accounting tool) used for client billing",
    ],
    key_takeaways: [
      "Independent contractors and agencies billing internationally via PayPal, Payoneer, or correspondent SWIFT wires routinely lose 3.8% to 6.2% per invoice across platform fees, intermediary bank deductions ($25–$50), and hidden FX conversion spreads.",
      "Invoicing in native Circle USDC on Base, Arbitrum One, or Polygon settles {{net_percent}} of contract value into your own wallet in ~2 seconds—24/7/365, including Friday evenings and bank holidays.",
      "Embedding Payvify's 360px high-contrast PNG QR code and clickable /pay/[invoice_id] URL directly onto your standard PDF invoice gives corporate AP teams a familiar, auditable payment receipt.",
      "Offering a modest 1.5% 'Instant USDC Settlement Discount' on $5,000+ retainers motivates traditional clients to pay on-chain while still netting you +2.5% more than PayPal or cards.",
    ],
    intro_markdown: `For remote software engineers, product designers, security auditors, and boutique [B2B agencies](/solutions/agencies), getting paid across borders remains shockingly expensive and slow. Send a **\$5,000.00** invoice from Europe, Latin America, or Asia to a US or UK client over legacy rails and watch what happens: correspondent SWIFT banks deduct \$35–\$50 in intermediary lifting fees while delaying delivery 3 to 5 business days; PayPal or Payoneer deducts 3.5%–4.4% plus a 2.5% currency-conversion spread—quietly costing you **\$250 to \$310 on a single milestone** (\$3,000+ per year!).

Worse still, fintech intermediary accounts frequently freeze large incoming freelance milestones for "routine source-of-funds review" right when rent or contractor payroll is due.

Switching your cross-border billing workflow to **[USDC](/accept/usdc) via [Payvify Freelancer Mode](/solutions/freelancers)** cuts total routing cost to a flat **{{fee_percent,dp2}}** ({{fee_of:5000,dp2}} on a \$5,000 invoice), eliminates intermediary holds permanently, and gives your client's finance department an immutable block-explorer receipt tied to your exact invoice number. This guide provides the exact operational workflow, fee comparison math, and copy-paste client instructions to transition your retainers smoothly.`,
    steps: [
      {
        step_number: 1,
        title: "Specify Dual Payment Options in Your Statement of Work (SOW)",
        body_markdown: `Never surprise a client's accounts-payable (AP) team on invoice day—introduce USDC settlement cleanly inside the Payment Terms clause of your contract or SOW alongside your fallback bank wire details:

> *"Invoices are payable in USD via (A) Instant Non-Custodial USDC on Base, Arbitrum, or Polygon via hosted Payvify checkout link (0% wire fee, instant confirmation receipt), or (B) International Wire Transfer (client covers all intermediary SWIFT correspondent fees)."*

Highlighting that **Option A avoids \$40 SWIFT fees** (or offering a 1% fast-settlement discount) converts a remarkably high share of tech, SaaS, startup, and international clients on the very first invoice.`,
        verification:
          "Update your master contract or invoice footer template with the dual-rail clause above.",
      },
      {
        step_number: 2,
        title: "Select the Right Chain for Your Client's Treasury Setup",
        body_markdown: `Ask one 10-second question before generating the milestone link—*"Will you pay from Coinbase / Web3 wallet or from an international exchange like Binance?"*:
- **US / EU Startups & Coinbase Business Users:** Generate the link in **USDC on [Base Mainnet](/networks/base)** or **[Arbitrum One](/networks/arbitrum)** (Coinbase supports free/sub-cent native Base USDC withdrawals!).
- **APAC / MENA / LATAM / CIS Corporate Clients:** Generate the link in **USDT or USDC on [BNB Smart Chain](/networks/bnb-chain)** or **[Polygon](/networks/polygon)**.`,
        verification:
          "Confirm your store's payout wallet is configured and locked with 2FA inside /dashboard.",
      },
      {
        step_number: 3,
        title: "Generate a Memo-Tagged Link and High-Contrast PDF QR Code",
        body_markdown: `Inside \`/dashboard\` (**Freelancer Mode**), open the **Invoice link and QR code** card:
1. Choose **Fixed Price** for an exact milestone (e.g., \`5000.00\`)—or choose **Client Enters Amount** if issuing a reusable monthly retainer link where hours vary each billing cycle!
2. Enter a clear, audit-ready **Service Description / Invoice Memo** matching your PDF invoice number: \`Invoice #2026-114 — November Backend Architecture Retainer\`.
3. Click **Create invoice link** and click **Download QR for PDF Invoice** to save the crisp 360px black-on-white PNG.`,
        verification:
          "Open the downloaded PNG and verify high contrast against a white PDF page background.",
      },
      {
        step_number: 4,
        title: "Embed Both the Clickable Link and QR Code Onto Your PDF Invoice",
        body_markdown: `Place the QR PNG in the bottom-right "Payment Instructions" box of your PDF invoice right beside a clickable hyperlink to \`https://payvify.io/pay/[invoice_id]\` (or your evergreen \`https://payvify.io/@username\` URL if you want the link to stay valid for 30+ days before the client opens the PDF!).

**Pro Tip for Net-15 / Net-30 Corporate Invoices:** Fixed-price \`/pay/inv_...\` quotes use {{invoice_expiry,adj,a}} active rate window once generated, whereas **Open-Amount links** and your **\`/@username\` profile** let the client click the link 14 days later, lock the exact invoice amount when they are ready to sign, and pay immediately!`,
        verification:
          "Test clicking the hyperlink inside your exported PDF viewer to ensure no trailing punctuation broke the URL.",
      },
      {
        step_number: 5,
        title: "Verify On-Chain Receipt and Export Your Monthly Income CSV",
        body_markdown: `The moment your client completes checkout, **{{net_percent}}** of the invoice lands directly in your \`0x\` wallet and the invoice row inside your **Net Income & Accounting Ledger** updates to \`paid\` with a clickable block-explorer receipt link (\`Basescan\` / \`Arbiscan\` / \`Polygonscan\`).

Send your client a 1-line confirmation citing the public transaction hash for their corporate audit file, and click **Export CSV** at month-end to archive your gross, {{fee_percent}} fee, and net USD figures.`,
        verification:
          "Click the Explorer Receipt link in your dashboard ledger to verify the exact USDC transfer into your 0x address.",
      },
    ],
    deep_dive_markdown: `## Real Take-Home Comparison on a \$5,000 International Client Invoice

See what actually reaches a freelancer's pocket on a **\$5,000.00 USD** cross-border invoice across four common payment methods:

| Payment Rail | Platform / Bank Fee | Hidden FX / Correspondent Cut | Settlement Delay | Net Received (USD Value) | Annual Loss (12 Invoices) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **PayPal Commercial Cross-Border** | 4.40% + \$0.30 (\$220.30) | ~2.5% FX withdrawal spread (\$119) | 1–5 days (21d hold risk) | **\$4,660.70** | -\$4,071.60 / yr |
| **International SWIFT Bank Wire** | \$25–\$45 sender/lifting fee | ~2.0% bank FX spread (\$100) | 3–5 business days | **\$4,855.00** | -\$1,740.00 / yr |
| **Payoneer / Fintech Collector** | 1.0%–3.0% (\$50–\$150) | ~2.0% local withdrawal fee (\$98) | 2–4 business days | **\$4,752.00 – \$4,852.00** | -\$1,776+ / yr |
| **Payvify Non-Custodial USDC** | **0.50% flat (\$25.00)** | **\$0.00 (1:1 Native USDC)** | **~2 seconds (24/7/365)** | **\$4,975.00** | **Only \$300 / yr (+Save \$3,771)** |

### Handling Multi-Currency (EUR / GBP) Client Contracts Cleanly
If a European client contracts you for **€4,000 EUR**, you have two frictionless choices:
1. Agree in the SOW to convert at the European Central Bank (ECB) mid-market rate on invoice date into USDC (zero bank spread!).
2. Settle directly in **[Circle EURC](/accept/eurc)** on Base Mainnet, through \`PayvifyRouter\` once it lists EURC (until then the full amount reaches you and the fee goes on your fee balance), preserving exact 1:1 Euro parity from client treasury to your wallet.`,
    faqs: [
      {
        question: "What if my corporate client sends invoices through a Net-15 approval workflow so {{invoice_expiry,adj,a}} fixed link would expire?",
        answer:
          "Use either an Open-Amount Payment Link ('Client Enters Amount') or your permanent /@username profile URL on Net-15/Net-30 PDF invoices! With both options, the client opens the link whenever their AP team approves the bill (even 20 days later), enters the exact invoice total + invoice number memo, locks the quote, and pays in 10 seconds.",
      },
      {
        question: "Does my client need a Payvify account to pay my freelance invoice?",
        answer:
          "Never. Clients open your /pay/[invoice_id] or /@username URL in any browser and pay straight from MetaMask, Rabby, Coinbase Wallet, Trust Wallet, Safe multisig, or an exchange QR withdrawal with zero signup.",
      },
      {
        question: "How do I pay local rent or groceries from USDC in my self-custody wallet?",
        answer:
          "Transfer only the portion you need for local fiat expenses from your self-custody wallet to a regulated local exchange off-ramp (Coinbase, Kraken, Bitstamp, or regional SEPA/PIX/SPEI partners) for 1:1 bank payout, while keeping your savings in sovereign USD stablecoins.",
      },
      {
        question: "Is there any cap on single invoice size for large $25,000+ agency milestones?",
        answer:
          "Payvify supports invoices up to {{max_invoice}} USD with zero custodial review holds because funds route peer-to-peer or atomically through PayvifyRouter.sol directly into your wallet.",
      },
    ],
    sources: [
      {
        label: "World Bank Remittance & Cross-Border Payment Cost Database",
        url: "https://remittanceprices.worldbank.org/",
      },
      {
        label: "Circle USDC Business & Cross-Border Treasury Documentation",
        url: "https://www.circle.com/usdc",
      },
      {
        label: "Ethereum EIP-20 Standard for Programmable Token Settlement",
        url: "https://eips.ethereum.org/EIPS/eip-20",
      },
    ],
    related_links: [
      { label: "Solutions for Freelancers", href: "/solutions/freelancers" },
      { label: "Solutions for Agencies", href: "/solutions/agencies" },
      { label: "Stablecoins vs. Cards & Wires", href: "/compare/crypto-vs-cards-and-wires" },
      { label: "Accept USDC ({{fee_percent}} Fee)", href: "/accept/usdc" },
    ],
    author_name: "Claire Moreau",
    author_role: "Head of Product Experience & SXO at Payvify",
    reviewer_name: "Marcus Vance",
    reviewer_role: "Principal Web3 Security Architect at Payvify",
    last_reviewed_at: "2026-11-24T17:00:00.000Z",
  },
  {
    id: "gde_t2_08_public_profile_links",
    slug: "public-payment-profile-and-open-amount-links",
    title:
      "How to Build a High-Converting /@username Crypto Payment Profile for Consultants and Creators",
    subtitle:
      "Turn payvify.io/@username into your permanent, privacy-preserving checkout hub for consulting calls, open-source sponsorships, retainers, and global creator support.",
    meta_title:
      "Build a /@username Crypto Payment & Tipping Profile | Payvify Guide",
    meta_description:
      "Configure your Payvify /@username public payment page, craft a high-trust bio, combine preset and open-amount flows, and accept borderless USDC/USDT without doxxing bank details.",
    difficulty_level: "intermediate",
    learning_track: "merchants",
    track_order: 3,
    estimated_minutes: 9,
    prerequisites: [
      "A registered Payvify username (which automatically maps to /@[username] via Next.js rewrite)",
      "A verified 0x payout wallet linked inside /dashboard",
    ],
    key_takeaways: [
      "Every Payvify account automatically receives a clean public checkout profile at /@[username] backed by Next.js server rendering, verified trust badges, and direct {{fee_percent}} non-custodial wallet settlement.",
      "Sharing /@username instead of pasting raw 42-character 0x strings in social bios eliminates copy-paste typos, lets payers attach structured reference notes, and generates verifiable explorer receipts.",
      "Unlike Patreon, BuyMeACoffee, or Ko-fi (which deduct 5%–12% + card fees and enforce payout minimums), even a $5.00 Base or Polygon USDC contribution on /@username delivers ${{net_units:5}} straight into your wallet in 2 seconds.",
      "Protecting personal privacy: /@username never exposes your home address, legal bank account name, or private API credentials—only your chosen handle, public bio, and checkout flow.",
    ],
    intro_markdown: `Pasting a bare \`0x71C7...976F\` wallet string into a GitHub README, X (Twitter) bio, YouTube description, or consulting proposal creates immediate friction for supporters and clients: *Which blockchain network do you monitor? Should they send USDC or USDT? How do they tell you which invoice or sponsorship slot the transfer was for?* Worse, sharing traditional PayPal.me or bank wire details publicly often exposes your legal residential name or banking metadata to strangers on the internet.

Payvify solves both problems with your built-in **Public Payment Profile (\`/@username\`)**—engineered for [independent consultants](/solutions/freelancers), [creators, educators, and open-source maintainers](/solutions/creators). Visitors land on a fast, high-trust dark-mode checkout widget bearing your handle, custom services bio, a **Paid straight to their own wallet** badge, amount and currency fields, a coin selector, and an optional client reference note.

This guide shows you how to optimize your \`/@username\` profile for maximum trust and conversion, pair it with tiered fixed links, and deploy print/slide QR codes for live streams, podcasts, and conference talks.`,
    steps: [
      {
        step_number: 1,
        title: "Craft a Specific, Value-Driven Public Bio Inside Freelancer Mode",
        body_markdown: `Open \`/dashboard\` in **Freelancer (No-Code)** mode and locate the **Public Freelancer Payment Page** card. Your bio (up to 400 sanitized plain-text characters) appears directly beneath your verified \`@username\` header.

Avoid vague bios like *"Send crypto here."* Instead, state **who you are** and **what payments this page accepts** so clients feel confident before locking an amount:
- *Consultant Example:* \`Independent Cloud & Security Architect. Use this portal to settle invoice milestones, 60-minute architecture reviews ($250), or retainer deposits in USDC/USDT.\`
- *Creator / OSS Example:* \`Maintainer of OpenIndex CLI. {{net_percent}} of your USDC/USDT sponsorship settles directly on-chain to fund weekly releases and bug bounties.\``,
        verification:
          "Click 'Save Public Bio' and open /@[your_username] in an incognito tab to inspect how the bio wraps on both desktop and mobile widths.",
      },
      {
        step_number: 2,
        title: "Test the Visitor Checkout Flow With a Reference Note",
        body_markdown: `On your live \`/@username\` page, test the exact experience a client or sponsor sees:
1. Pick a suggested amount or type your own under **Amount**, and choose USD or EUR under **Currency**.
2. Under **Coin**, keep **Any coin (choose on the next page)** or pick one of the coins your store accepts, such as USDC on Base.
3. Fill in the **Invoice Reference or Client Note (Optional)** field (e.g., \`Sponsor Banner — December Newsletter (@acme_dev)\`).
4. Click **Proceed to Instant Crypto Checkout**. Payvify creates the invoice through \`POST /api/public/pay/[username]\` (rate limited per IP address). With **Any coin** the visitor goes on to \`/pay/[invoice_id]\` to choose the coin; with a coin picked, the payment details open on the same page.`,
        verification:
          "Confirm your test note appears cleanly in the 'Date & Memo' column of your /dashboard Net Income Ledger.",
      },
      {
        step_number: 3,
        title: "Combine Evergreen /@username With Fixed-Tier Service Links",
        body_markdown: `High-converting consultants use a two-link architecture across their public presence:
- **Evergreen General Portal (\`payvify.io/@username\`):** Placed in your email signature, LinkedIn "Featured" link, X bio, and GitHub \`FUNDING.yml\` for variable sponsorships, tips, and custom invoice amounts.
- **Dedicated Open-Amount or Fixed Links:** Generated per campaign or client deliverable when you want a pre-filled memo (such as \`1-Hour Smart Contract Triage Call\`) already attached.`,
        verification:
          "Add your /@username URL to your GitHub .github/FUNDING.yml custom array or email signature block.",
      },
      {
        step_number: 4,
        title: "Download Your Profile QR Code for Slides, Videos, and PDFs",
        body_markdown: `Inside the **Public Freelancer Payment Page** card on \`/dashboard\`, Payvify renders a clean black-on-white QR code encoding your exact \`/@username\` URL. Download or screenshot this QR badge to place on:
- Lower-third overlays during YouTube / Twitch technical livestreams
- Final "Support / Work With Me" slides in conference decks
- Printed business cards and B2B proposal cover sheets`,
        verification:
          "Scan the profile QR code with your smartphone camera to confirm it opens /@[username] directly in mobile Safari or Chrome.",
      },
      {
        step_number: 5,
        title: "Isolate Public Profile Inflows Into a Dedicated Wallet if Desired",
        body_markdown: `Want public tips/sponsorships to land in a separate \`0x\` address from your private B2B client store? Because \`/@username\` routes payments to your **primary (earliest created) store's network wallets**, you can let Store #1 serve your public \`/@username\` page while creating Store #2 inside **Developer & Stores** mode with a separate hardware/multisig \`0x\` address for private enterprise contracts!`,
        verification:
          "Verify which store is listed first in Developer & Stores mode and confirm its per-network 0x addresses match your intended public payout destination.",
      },
    ],
    deep_dive_markdown: `## Creator & Consultant Economics: \`/@username\` vs. Legacy Tipping Platforms

On micro-sponsorships and consulting calls alike, fixed \$0.30 card fees and 5%–10% platform cuts quietly destroy creator take-home income:

| Contribution / Booking Size | Patreon / Creator Platform (~8% + 2.9% + \$0.30) | PayPal.me International (~4.4% + \$0.30 + FX) | Payvify \`/@username\` (0.5% Flat on Base/Polygon) | Extra Income Kept by You |
| :--- | :--- | :--- | :--- | :--- |
| **\$5.00 Community Tip** | \$4.15 net (**-17.0% lost**) | \$4.35 net (**-13.0% lost**) | **\$4.975 USDC (-0.5%)** | **+19.8% more net** |
| **\$25.00 Monthly Sponsor** | \$21.97 net (-12.1% lost) | \$23.10 net (-7.6% lost) | **\$24.875 USDC (-0.5%)** | **+\$2.90 per sponsor** |
| **\$250.00 Advisory Call** | \$222.45 net (-11.0% lost) | \$233.70 net (-6.5% lost) | **\$248.75 USDC (-0.5%)** | **+\$26.30 per call** |
| **\$2,500.00 Audit Retainer** | \$2,227.20 net (-10.9% lost) | \$2,340.00 net (-6.4% lost) | **\$2,487.50 USDC (-0.5%)** | **+\$260.30 per retainer** |

### Built-In Anti-Abuse & Privacy Engineering on \`/@username\`
Public payment pages are protected by SQLite IP rate limiting (\`public_pay\`) so bots cannot flood your dashboard with thousands of empty unpaid invoices, while your personal recovery email, login password hash, and \`pvf_live_...\` API keys are strictly excluded from public serialization.`,
    faqs: [
      {
        question: "Does /@username expose my real name, home address, or bank account like PayPal business profiles often do?",
        answer:
          "No. Payvify never collects residential addresses or bank accounts. Visitors to /@username see only your chosen username, your public bio, and the public 0x destination wallet address required to execute on-chain ERC-20 settlement.",
      },
      {
        question: "Can supporters pay me from mobile wallets without browser extensions?",
        answer:
          "Yes! Every invoice created from /@username offers both a 1-Click Web3 Browser Wallet tab and a Direct QR / Wallet Transfer tab compatible with any mobile wallet app.",
      },
      {
        question: "What if someone tries to spam my /@username page with fake unpaid clicks?",
        answer:
          "POST /api/public/pay/[username] enforces strict per-IP rate limiting, and your Net Income & Accounting Ledger filters cleanly to verified paid settlements so unpaid expired quotes never clutter your tax CSV.",
      },
      {
        question: "Can I change my public bio anytime without breaking existing links?",
        answer:
          "Yes. Updating your bio via PATCH /api/user/mode updates /@username immediately while keeping your URL and all previously generated payment links intact.",
      },
    ],
    sources: [
      {
        label: "Next.js Documentation — URL Rewrites (/@username to /u/[username])",
        url: "https://nextjs.org/docs/app/api-reference/config/next-config-js/rewrites",
      },
      {
        label: "GitHub Docs — Displaying a Sponsor Button (FUNDING.yml Custom URLs)",
        url: "https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/customizing-your-repository/displaying-a-sponsor-button-in-your-repository",
      },
      {
        label: "Ethereum EIP-681 — Standard Payment URI Format for Mobile Wallets",
        url: "https://eips.ethereum.org/EIPS/eip-681",
      },
    ],
    related_links: [
      { label: "Solutions for Creators", href: "/solutions/creators" },
      { label: "Solutions for Freelancers", href: "/solutions/freelancers" },
      { label: "Polygon Low-Fee Checkout", href: "/networks/polygon" },
      { label: "Base Sub-Cent Checkout", href: "/networks/base" },
    ],
    author_name: "Claire Moreau",
    author_role: "Head of Product Experience & SXO at Payvify",
    reviewer_name: "Devon Lindqvist",
    reviewer_role: "Senior Protocol Integration Engineer at Payvify",
    last_reviewed_at: "2026-11-24T18:00:00.000Z",
  },
  {
    id: "gde_t2_09_bookkeeping_tax",
    slug: "crypto-bookkeeping-csv-ledgers-tax-readiness",
    title:
      "Crypto Bookkeeping and Tax Readiness: Exporting On-Chain Ledgers for Your Accountant",
    subtitle:
      "Why 1:1 USD/EUR stablecoin settlement eliminates capital-gains cost-basis headaches, and how to reconcile Payvify CSV exports with block-explorer receipts for clean CPA audits.",
    meta_title:
      "Crypto Merchant Bookkeeping, CSV Ledgers & Tax Readiness Guide | Payvify",
    meta_description:
      "Practical accounting workflow for businesses accepting USDC and USDT: zero volatility cost-basis tracking, exporting Payvify CSV ledgers, deductibility of 0.5% fees, and audit trails.",
    difficulty_level: "intermediate",
    learning_track: "merchants",
    track_order: 4,
    estimated_minutes: 11,
    prerequisites: [
      "At least one test or live settled invoice in Payvify /dashboard",
      "Your business's standard bookkeeping spreadsheet or accounting software (QuickBooks, Xero, Wave, or CPA template)",
    ],
    key_takeaways: [
      "Accepting 1:1 USD-pegged stablecoins (USDC/USDT) eliminates 95% of traditional crypto tax complexity because fair market value at receipt ($1.00) matches disposal value ($1.00), avoiding chaotic capital-gains swings between invoice and off-ramp.",
      "Non-custodial No-KYC onboarding (/no-kyc-compliance) removes third-party custodial delays—it does NOT exempt legitimate businesses from reporting ordinary commercial revenue in their local tax jurisdiction.",
      "Payvify's 1-Click CSV Ledger Export records UTC timestamp, invoice ID, client order/memo reference, gross USD amount, deductible {{fee_percent}} protocol routing fee, net wallet inflow, chain, and immutable 0x transaction hash.",
      "Pairing your monthly Payvify CSV with your PDF invoices gives corporate auditors and CPAs cryptographic proof of revenue superior to mutable paper bank statements.",
    ],
    intro_markdown: `> **Important YMYL & Regulatory Notice:** Payvify provides non-custodial payment routing software and accounting export tools—not legal, tax, or certified public accounting (CPA) advice. Tax treatment of digital assets varies by jurisdiction; always review your ledger workflow with a qualified tax professional in your country of incorporation.

Many CFOs and accountants hesitate at the phrase "crypto payments" because they picture tracking thousands of volatile Bitcoin or altcoin trades with fluctuating cost-basis lots every time the company pays a bill. **Invoicing in 1:1 fiat-backed stablecoins ([USDC](/accept/usdc), [USDT](/accept/usdt), or [EURC](/accept/eurc)) is fundamentally different.** When a client pays a \$2,000.00 invoice in USDC, you recognize \$2,000.00 of gross ordinary business income, record {{fee_of:2000,dp2,a}} ({{fee_percent,dp2}}) payment-processing expense, and hold {{net_of:2000,dp2}} of 1:1 dollar-equivalent assets—with virtually zero unrealized price swing when you later off-ramp to your bank account!

Even better, public EVM blockchains are the most transparent triple-entry accounting ledgers ever invented: every single settled Payvify invoice links to a permanent, timestamped cryptographic receipt on Basescan, Polygonscan, Arbiscan, or BscScan. Follow this 5-step monthly close checklist to hand your accountant a spotless set of books.`,
    steps: [
      {
        step_number: 1,
        title: "Dedicate Clean Merchant Wallets Strictly to Business Activity",
        body_markdown: `The cardinal rule of clean corporate bookkeeping—on-chain or in traditional banking—is **zero commingling of personal and business funds**. Never use the same \`0x\` address for personal DeFi trading, NFT purchases, and your business's Payvify store payouts!

Create a dedicated corporate wallet (or Safe multisig) used **exclusively** for receiving Payvify store revenue, paying documented business contractors/vendors, and transferring batch withdrawals to your corporate exchange/bank off-ramp. That single discipline cuts year-end CPA review hours by 80%.`,
        verification:
          "Inspect your store's 0x payout wallet on Debank or Basescan and confirm 100% of its transactions correspond to business revenue or business expenses/withdrawals.",
      },
      {
        step_number: 2,
        title: "Enforce Consistent Order IDs or Invoice Memos on Every Payment",
        body_markdown: `An anonymous \`995.00 USDC\` transfer on a block explorer tells your accountant *how much* arrived and *when*, whereas Payvify bridges the *who* and *why*:
- **In Freelancer Mode:** Always enter your sequential invoice code in the **Service Description / Invoice Memo** field (e.g., \`INV-2026-042 — Acme Corp Q4 Audit\`).
- **In REST API / WooCommerce Mode:** Pass your internal ERP or WooCommerce order number in \`order_id\` (e.g., \`WC-10482\`) and optional department/SKU tags in \`metadata\`.`,
        verification:
          "Verify every paid row in /dashboard displays an unambiguous order_id or client memo matching your issued commercial invoice.",
      },
      {
        step_number: 3,
        title: "Export Your Monthly CSV Ledger From /dashboard on the 1st of Each Month",
        body_markdown: `On the first business day of each month, open \`/dashboard\`, scroll to **Net Income & Accounting Ledger**, and click **Export CSV**. Save the file using a standardized naming convention such as \`2026-11-payvify-settled-ledger.csv\`.

Each row in the exported CSV captures the complete double-entry audit tuple:
- \`paid_at\` / \`created_at\` (ISO-8601 UTC timestamp)
- \`invoice_id\` & \`order_id\` / \`description\`
- \`base_amount\` (Gross Invoice Revenue)
- \`fee_amount\` ({{fee_percent,dp2}} Protocol Routing Fee — deductible merchant processing expense)
- \`merchant_amount\` (Net Stablecoin Deposited to Your \`0x\` Wallet)
- \`currency\`, \`network\`, \`merchant_wallet\`, \`payer_wallet\`, and \`tx_hash\``,
        verification:
          "Open the exported CSV in Excel, Google Sheets, or LibreOffice Calc and confirm SUM(base_amount) - SUM(fee_amount) equals SUM(merchant_amount).",
      },
      {
        step_number: 4,
        title: "Book Gross Revenue and the {{fee_percent}} Routing Fee Properly in Double-Entry Software",
        body_markdown: `In Xero, QuickBooks, or standard IFRS/GAAP double-entry bookkeeping, avoid booking only the net \`{{net_percent}}\` deposit—record the gross sale and the processing fee separately just like Stripe or PayPal payouts:
- **Credit:** \`4000 — Sales / Consulting Revenue\` = **\$1,000.00**
- **Debit:** \`6120 — Merchant Payment Processing Fees (Payvify {{fee_percent}})\` = **{{fee_of:1000,dp2}}**
- **Debit:** \`1050 — Digital Dollar Treasury (USDC - Base 0x...)\` = **{{net_of:1000,dp2}}**

Setting up a dedicated "USDC Treasury Wallet" asset/bank account inside Xero or QuickBooks makes importing your monthly Payvify CSV identical to reconciling a USD bank feed.`,
        verification:
          "Confirm the ending token balance of account '1050 — Digital Dollar Treasury' in your accounting tool matches your actual on-chain 0x wallet USDC balance at 23:59 UTC on month-end.",
      },
      {
        step_number: 5,
        title: "Archive Off-Ramp Exchange Receipts Alongside On-Chain Tx Hashes",
        body_markdown: `Whenever you transfer a batch of accumulated USDC (for example, \`15,000.00 USDC\`) from your self-custody \`0x\` treasury wallet to Circle Mint, Coinbase, or Kraken to wire USD/EUR to your corporate checking account, treat it as an **internal balance-sheet transfer between two company accounts** (NOT double-counted revenue!):
- **Credit:** \`1050 — Digital Dollar Treasury (USDC)\` = \`$15,000.00\`
- **Debit:** \`1010 — Corporate Checking Account\` = \`$14,995.00\` (plus \`$5.00\` off-ramp fee if any).

Attach the outgoing \`0x\` transaction hash and the exchange conversion confirmation PDF to that transfer entry.`,
        verification:
          "Verify your CPA can trace any sample invoice from PDF -> Payvify CSV -> Basescan TxHash -> Monthly Off-Ramp Batch -> Bank Statement Deposit in under 2 minutes.",
      },
    ],
    deep_dive_markdown: `## Accounting Complexity Comparison: Volatile Crypto vs. Regulated Stablecoins

| Accounting Dimension | Accepting Volatile Crypto (BTC / Altcoins) | Accepting Native USDC / USDT via Payvify |
| :--- | :--- | :--- |
| **Fair Market Valuation at Sale** | Requires minute-by-minute oracle spot price lookup | **Exact 1:1 USD face value** (\`1,000 USDC = \$1,000.00\`) |
| **Unrealized Swing Before Off-Ramp** | High — 10% drop creates capital loss & cash shortfall | **Near-zero** — 1:1 Treasury-backed dollar peg |
| **FIFO / LIFO Tax Lot Headaches** | Complex capital gains/losses on every outgoing bill payment | Minimal/par — simplifies contractor & vendor payouts |
| **Deductible Gateway Fee Proof** | Often bundled inside opaque custodial exchange spreads | Explicit \`fee_amount\` column + on-chain \`PaymentRouted\` event |
| **Independent Audit Verifiability** | Custodial internal database CSV only | **Immutable public EVM block-explorer \`tx_hash\` per row** |

### Sub-Ledger Compatibility With Crypto Tax Tools (Koinly, CoinTracker, Tres Finance)
If your CPA uses automated Web3 sub-ledger software such as **Tres Finance**, **Cryptio**, **Koinly**, or **CoinTracker**, simply paste your dedicated Payvify merchant \`0x\` address in read-only mode (zero private keys!)—the software automatically ingests all Base, Polygon, Arbitrum, and BNB Chain ERC-20 transfers, which you enrich with your Payvify CSV invoice memos.`,
    faqs: [
      {
        question: "Does No-KYC on Payvify mean crypto business income is tax-free?",
        answer:
          "No—and any site claiming otherwise is giving dangerous misinformation. Just like receiving physical cash or direct peer-to-peer payments, legitimate businesses and freelancers must report gross commercial income according to their local tax residence laws. Payvify's No-KYC architecture (/no-kyc-compliance) eliminates third-party custodial freezes and underwriting delays, while our CSV export makes lawful tax reporting effortless.",
      },
      {
        question: "Is Payvify's {{fee_percent}} protocol routing fee tax-deductible as a business expense?",
        answer:
          "In virtually all standard tax jurisdictions (including IRS Schedule C / corporate filings, UK HMRC, and EU corporate tax frameworks), payment processing and smart-contract routing fees incurred to collect business revenue are ordinary and necessary deductible business expenses—confirm classification with your local CPA.",
      },
      {
        question: "What if I pay an overseas subcontractor directly in USDC from my merchant wallet?",
        answer:
          "Paying contractors directly in USDC saves both parties 4% in bank wire fees! Simply collect your contractor's standard invoice (and W-8BEN / W-9 if you are a US company) and record the outgoing 0x transaction hash alongside their invoice PDF.",
      },
      {
        question: "How do I account for the tiny ~$0.005 ETH/POL/BNB gas fee when sending funds out of my treasury wallet?",
        answer:
          "When your business sends an outgoing transfer (e.g., to an off-ramp or contractor), the ~$0.005 network gas fee is booked under Network/Bank Transaction Fees. Note that when receiving customer payments via Payvify, the buyer pays network gas, so your incoming gas cost is $0.00.",
      },
    ],
    sources: [
      {
        label: "FASB ASU 2023-08 — Accounting for and Disclosure of Crypto Assets",
        url: "https://www.fasb.org/",
      },
      {
        label: "IRS Digital Assets & Business Income Reporting Guidance",
        url: "https://www.irs.gov/businesses/small-businesses-self-employed/digital-assets",
      },
      {
        label: "OECD Crypto-Asset Reporting & International Accounting Overview",
        url: "https://www.oecd.org/en/topics/taxation.html",
      },
    ],
    related_links: [
      { label: "No-KYC & AML Compliance Pillar", href: "/no-kyc-compliance" },
      { label: "Solutions for Agencies", href: "/solutions/agencies" },
      { label: "Solutions for Freelancers", href: "/solutions/freelancers" },
      { label: "Terms & Conditions", href: "/terms" },
    ],
    author_name: "Marcus Vance",
    author_role: "Principal Web3 Security Architect at Payvify",
    reviewer_name: "Claire Moreau",
    reviewer_role: "Head of Product Experience & SXO at Payvify",
    last_reviewed_at: "2026-11-24T19:00:00.000Z",
  },
  {
    id: "gde_t2_10_chargeback_refund_policy",
    slug: "chargeback-free-digital-goods-refund-policy",
    title:
      "Eliminating Chargeback Fraud for Digital Goods and SaaS While Running a Fair Refund Policy",
    subtitle:
      "Stop losing merchandise and $25 card dispute penalties to friendly fraud—while giving honest buyers fast, verifiable, merchant-controlled USDC/USDT refunds.",
    meta_title:
      "Eliminate Chargeback Fraud With Crypto & Run a Fair Refund Policy | Payvify",
    meta_description:
      "How digital product sellers, SaaS founders, and WooCommerce merchants eliminate friendly-fraud chargebacks with irreversible USDC settlement while running a high-trust voluntary refund workflow.",
    difficulty_level: "intermediate",
    learning_track: "merchants",
    track_order: 5,
    estimated_minutes: 10,
    prerequisites: [
      "A digital product storefront, SaaS app, or WooCommerce catalog accepting USDC/USDT via Payvify",
      "A published Terms of Sale / Refund Policy page on your merchant website",
    ],
    key_takeaways: [
      "Friendly fraud (buyers consuming a digital download or SaaS credit and then clicking 'Dispute Transaction' in their banking app) costs online merchants over $100B globally—plus $15–$25 non-refundable card dispute penalties per incident.",
      "Exceeding a 0.9%–1.0% Visa/Mastercard dispute ratio places merchants into monitoring programs, freezes payouts in 10%–25% rolling reserves, or terminates card processing outright.",
      "On-chain EVM stablecoin settlements are cryptographically push-authorized by the buyer's own private key and irreversible after finality—reducing involuntary chargebacks and dispute penalties to $0.00 forever.",
      "Irreversible settlement does NOT mean 'no refunds for honest customers': Payvify records every buyer's verified payer_wallet address so you can issue instant, voluntary, zero-penalty refunds on your own terms.",
    ],
    intro_markdown: `If you sell [digital products, software licenses, online courses, game items](/solutions/digital-products), or [API-driven SaaS credits](/solutions/saas), credit-card **friendly fraud** is an existential threat to your business. A buyer purchases a \$149 software license using a stolen card—or worse, their own legitimate card—downloads your files in 10 seconds, and taps *"I don't recognize this charge"* inside their mobile banking app two weeks later. Not only do legacy card networks claw back the entire **\$149.00**, they slap your account with a **non-refundable \$15 to \$25 dispute penalty** even if you issue a refund, and count the incident toward Visa/Mastercard's **0.9% dispute termination ceiling**!

**[Non-custodial stablecoin settlement](/compare/non-custodial-vs-custodial) flips the power asymmetry back to honest commerce.** Because every USDC or USDT payment is a cryptographic *push* transaction signed locally by the payer's private key, there is no card-issuing bank capable of unilaterally pulling money back out of your \`0x\` wallet weeks later.

Yet elite brands know that **customer trust requires a fair, responsive refund policy** when an honest buyer makes a duplicate purchase or encounters a genuine product issue. This guide shows you how to combine **zero involuntary chargebacks** with a **high-trust, phishing-safe voluntary crypto refund SOP**.`,
    steps: [
      {
        step_number: 1,
        title: "Publish a Clear, Buyer-Friendly Crypto Refund Clause in Your Store Terms",
        body_markdown: `Shoppers convert at higher rates when they know a human merchant stands behind the product. Add a transparent Digital Asset Refund Policy section to your storefront's Terms of Sale specifying:
1. **Eligibility Window:** (e.g., *"14-day satisfaction guarantee for unused SaaS seats; replacement or full USDC refund within 7 days for defective software builds"*).
2. **Refund Currency & Amount:** Specify clearly that refunds are denominated in the **exact USD/EUR invoice amount in USDC or USDT** (preventing exchange-rate disputes).
3. **Destination Rule:** State that for anti-fraud security, refunds are sent **exclusively back to the original \`payer_wallet\` address** recorded on the blockchain receipt.`,
        verification:
          "Confirm your checkout footer links to your Refund Policy and explicitly states the refund return-to-origin-wallet rule.",
      },
      {
        step_number: 2,
        title: "Locate the Verified Invoice and Payer Wallet Inside /dashboard",
        body_markdown: `When a customer contacts your support desk requesting a legitimate refund:
1. Ask for their **Order Number** or **Payvify Invoice ID** (\`inv_...\`).
2. Look up the invoice inside \`/dashboard\` and verify its status is \`paid\`.
3. Click the **Explorer Receipt** link (\`tx_hash\`) to inspect the settled transaction on Basescan, Polygonscan, Arbiscan, or BscScan, confirming the exact \`From\` (\`payer_wallet\`) address, token contract, and net \`merchant_amount\` received.`,
        verification:
          "Match the on-chain tx_hash From address against the payer_wallet recorded on the Payvify invoice.",
      },
      {
        step_number: 3,
        title: "Never Send Refunds to an Unverified Different Wallet ('Exchange Origin' Exception)",
        body_markdown: `**Critical Security Guardrail:** Scam rings frequently monitor public Discord/support channels and email merchants claiming, *"I paid Order #1042, please send my refund to this new wallet \`0x9999...\` instead!"*

- **Default Rule (95% of cases — Self-Custody Wallet Payer):** Send the refund **straight back to the exact \`payer_wallet\`** on the original receipt. Even without asking the buyer, you know mathematically that the person who signed the purchase controls that \`0x\` address!
- **Exception (Buyer Paid via Centralized Exchange Withdrawal):** On Basescan/BscScan, the \`From\` address will be labeled \`Binance: Hot Wallet\` or \`Coinbase 10\`. Sending funds directly back to an exchange hot wallet will NOT credit the user's sub-account! In that specific case only, verify the buyer's authenticated store account email + exact withdrawal timestamp/txid screenshot before sending to their newly provided self-custody \`0x\` address.`,
        verification:
          "Always inspect the 'From' address label on the block explorer before initiating a return transfer: if unlabeled EOA/Safe, return strictly to payer_wallet; if labeled Exchange Hot Wallet, require account-authenticated verification.",
      },
      {
        step_number: 4,
        title: "Execute the Direct ERC-20 Refund From Your Operating Float Wallet",
        body_markdown: `Notice why Guide #5 recommended keeping a small **Operating Expense Float Wallet** (\$200–\$2,000) separate from your offline Cold Treasury Vault: you can process a \$49 customer refund in 15 seconds from your Float Wallet without even taking your Cold Hardware Vault out of the safe!

Send the agreed USDC/USDT refund on the **same network** (Base, Polygon, Arbitrum, or BSC) for <\$0.01 in gas, copy the resulting refund \`0x\` transaction hash, and revoke the customer's software license key or SaaS seat inside your application.`,
        verification:
          "Confirm the outgoing refund transaction shows 'Success' on the block explorer.",
      },
      {
        step_number: 5,
        title: "Email the Immutable Refund Explorer Link & Log for Tax Deduction",
        body_markdown: `Reply to the customer with the direct block-explorer URL of the refund transaction. Unlike credit-card refunds—which take **5 to 10 business days** to appear on a buyer's statement while frustrated customers email you asking *"Where is my refund?"*—an on-chain USDC refund arrives in the buyer's wallet in **2 seconds** with undeniable public proof!

Record the refund \`tx_hash\` against the original order in your bookkeeping sheet as \`Sales Returns & Allowances\` so your taxable gross revenue adjusts downward accurately.`,
        verification:
          "Archive the refund tx_hash in your internal order notes so the order cannot be refunded a second time.",
      },
    ],
    deep_dive_markdown: `## Financial Anatomy of a \$100 Refund vs. Chargeback: Cards vs. Payvify USDC

See how dramatic the cost and operational difference is when handling a \$100 order reversal:

| Metric | Card Chargeback ("Friendly Fraud") | Voluntary Card Refund (Stripe) | Voluntary Payvify USDC Refund |
| :--- | :--- | :--- | :--- |
| **Original Processing Fee Returned?** | No — Merchant loses \$3.20 original fee | **No** — Stripe keeps original \$3.20 fee! | Protocol split was \$0.50 (6x smaller) |
| **Extra Penalty Fee Charged?** | **\$15.00 – \$25.00** dispute penalty | \$0.00 | **\$0.00** (<\$0.01 L2 gas) |
| **Dispute Ratio / Ban Risk?** | Counts toward **0.9% Visa ban limit** | None (if caught before dispute) | **0.00% — Ban risk does not exist** |
| **Speed to Customer's Hands** | 30–75 days bank arbitration | 5–10 business days statement delay | **~2 seconds instant finality** |
| **Proof of Refund Delivery** | Opaque ARN code banks often misplace | Processor dashboard screenshot | **Public immutable explorer \`tx_hash\`** |
| **Total Net Cost Beyond \$100 Principal** | **-\$18.20 to -\$28.20 lost** (+ lost key) | **-\$3.20 lost** | **-\$0.51 total** |

### Encouraging High-Risk Cart Tiers Toward Crypto Checkout
Many SaaS and digital-goods stores eliminate 90% of card fraud overnight with a simple **Risk-Tiered Checkout Rule**: allow credit cards on verified \$19/month plans, while requiring **Instant USDC / USDT Checkout** (or offering a **5% Instant Crypto Discount**) on high-fraud SKUs such as \$299 lifetime licenses, bulk API credit packs, gift cards, and orders from high-chargeback IP regions.`,
    faqs: [
      {
        question: "Should I refund 100% of the invoice face value or {{net_percent}}?",
        answer:
          "Best-in-class merchants refund 100.0% of the customer's purchase price (absorbing the tiny {{fee_percent}} = {{fee_of:50}} fee on a $50 item) when the issue was a product bug or satisfaction guarantee—building massive customer goodwill for pennies. For accidental duplicate/wrong-amount transfers caused by the buyer, deducting {{fee_percent}} + $0.01 gas is standard.",
      },
      {
        question: "Why do Stripe and PayPal keep their 2.9% + $0.30 fee even when I voluntarily refund a card buyer?",
        answer:
          "Major card acquirers changed their terms globally so original interchange and processing fees ($3.20 on a $100 order, or $32.00 on a $1,000 order!) are never returned to the merchant on a refund. With Payvify's 0.5% routing, that sunk cost drops by over 84%.",
      },
      {
        question: "Can a scammer claim they 'never received' my on-chain USDC refund?",
        answer:
          "Impossible. Once your ERC-20 transfer to their payer_wallet confirms on Base, Polygon, Arbitrum, or BNB Chain, the public block explorer provides cryptographic, timestamped, court-admissible proof that the exact USDC units entered their address.",
      },
      {
        question: "How do I prevent card-testing bots from attacking my hybrid checkout?",
        answer:
          "Bots use stolen credit card lists to run thousands of $1 authorizations. Crypto push checkouts are completely immune to card-testing because no transaction occurs on-chain unless the buyer possesses funded USDC and signs locally.",
      },
    ],
    sources: [
      {
        label: "Visa Visa Claims Resolution & Dispute Monitoring Program (VDMP) Rules",
        url: "https://usa.visa.com/support/small-business/dispute-resolution.html",
      },
      {
        label: "OWASP E-Commerce & Payment Refund Verification Security Guidelines",
        url: "https://cheatsheetseries.owasp.org/",
      },
      {
        label: "Ethereum EIP-20 — Verifiable On-Chain Transfer Event Receipts",
        url: "https://eips.ethereum.org/EIPS/eip-20",
      },
    ],
    related_links: [
      { label: "Solutions for Digital Products", href: "/solutions/digital-products" },
      { label: "Solutions for SaaS Platforms", href: "/solutions/saas" },
      { label: "Non-Custodial vs. Custodial Matrix", href: "/compare/non-custodial-vs-custodial" },
      { label: "Payvify vs. Traditional Gateways", href: "/compare/payvify-vs-traditional-gateways" },
    ],
    author_name: "Claire Moreau",
    author_role: "Head of Product Experience & SXO at Payvify",
    reviewer_name: "Elena Rostova",
    reviewer_role: "Lead Smart Contract Auditor at Payvify",
    last_reviewed_at: "2026-11-24T20:00:00.000Z",
  },
];
