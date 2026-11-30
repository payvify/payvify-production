/**
 * The /solutions/[industry] pages. Values the super admin sets are written as
 * settings tokens (settings-text.ts): the fee ({{fee_percent}},
 * {{net_percent}}), amounts derived from it ({{fee_of:10}}, ${{net_units:5}})
 * and the pairs on ({{rail_count}}). The page and its metadata replace them
 * with the current values; rendered at WRITTEN_SETTINGS_TEXT_VALUES the text
 * is the text as it was written. The savings scenario's Payvify figures are
 * the ones at the written 0.5%; the page shows savingsAtFee() at the fee set
 * in the super admin.
 */
export interface SolutionIndustryEntry {
  slug:
    | "freelancers"
    | "saas"
    | "woocommerce"
    | "digital-products"
    | "agencies"
    | "creators";
  name: string;
  badge: string;
  heroTitle: string;
  metaTitle: string;
  metaDescription: string;
  heroSubtitle: string;
  painPointsSolved: Array<{
    problem: string;
    solution: string;
  }>;
  workflowSteps: Array<{
    stepTitle: string;
    stepDetail: string;
  }>;
  savingsScenario: {
    label: string;
    monthlyVolumeUsd: number;
    avgTicketUsd: number;
    legacyFeeNote: string;
    legacyMonthlyCostUsd: number;
    payvifyMonthlyCostUsd: number;
    annualSavedUsd: number;
  };
  faqs: Array<{
    question: string;
    answer: string;
  }>;
}

export const SOLUTIONS_INDUSTRY_DATA: Record<
  SolutionIndustryEntry["slug"],
  SolutionIndustryEntry
> = {
  freelancers: {
    slug: "freelancers",
    name: "Freelancers & Independent Consultants",
    badge: "Freelancer No-Code Mode · /@username Public Payment Links",
    heroTitle:
      "Crypto Invoicing for Freelancers — Keep {{net_percent}} With Instant Wallet Payouts",
    metaTitle:
      "Crypto Payment Links for Freelancers ({{fee_percent}} Fee) | No-KYC USDC & USDT Invoicing",
    metaDescription:
      "Generate shareable USDC & USDT payment links, /@username public pages, and print-ready PDF QR invoices in 10 seconds. Keep {{net_percent}} with no processor holds.",
    heroSubtitle:
      "Stop losing 4%–6% of your hard-earned client invoices to cross-border platform fees, FX spreads, and 5-day withdrawal holds. Switch to Freelancer Mode in one click and receive digital dollars straight to your wallet in 2 seconds.",
    painPointsSolved: [
      {
        problem: "Percentage fees plus FX spread on international client invoices",
        solution:
          "Flat {{fee_percent}} routing fee on USDC/USDT with 1:1 dollar parity and zero currency-conversion markups.",
      },
      {
        problem: "Arbitrary 21-day account holds on new or large milestone payments",
        solution:
          "100% non-custodial settlement straight into your own hardware or mobile wallet—impossible for Payvify to freeze.",
      },
      {
        problem: "Complex API setup just to send a simple client invoice",
        solution:
          "Dedicated No-Code Freelancer Mode generates fixed-price or client-entered links + 360px PDF QR codes in 10 seconds.",
      },
    ],
    workflowSteps: [
      {
        stepTitle: "1. Claim Your /@username & Set Your 0x Wallet",
        stepDetail:
          "Register in 30 seconds with zero KYB paperwork. Customize your public bio and share http://payvify.io/@username on proposals.",
      },
      {
        stepTitle: "2. Generate a Fixed or Open-Amount Link + PDF QR",
        stepDetail:
          "Create a milestone link (e.g., $1,500 USDC on Base) or let clients enter their own retainer amount, and embed the high-contrast PNG QR on your PDF invoice.",
      },
      {
        stepTitle: "3. Receive Instant {{net_percent}} Settlement & Export Tax CSV",
        stepDetail:
          "Funds arrive directly in your wallet within seconds, and every paid invoice logs cleanly in your downloadable CSV income ledger.",
      },
    ],
    savingsScenario: {
      label: "Independent Engineer / Designer Billing $8,000/mo",
      monthlyVolumeUsd: 8000,
      avgTicketUsd: 1600,
      legacyFeeNote: "Cross-border platform + FX (~4.2%)",
      legacyMonthlyCostUsd: 336,
      payvifyMonthlyCostUsd: 40,
      annualSavedUsd: 3552,
    },
    faqs: [
      {
        question: "Do I need to write any code to use Payvify as a freelancer?",
        answer:
          "Zero code is required. Freelancer Mode hides API keys and webhooks behind the Invoice link and QR code card, signed payment links that never expire, and the public /@username payment page.",
      },
      {
        question: "Can my client choose the exact amount to pay on an open retainer link?",
        answer:
          "Yes. Selecting 'Client Enters Amount' creates a shareable link where your client locks the USD amount at checkout before paying via wallet or QR.",
      },
      {
        question: "Can I switch to Developer Mode later if I launch a digital product store?",
        answer:
          "Yes. Toggle between Freelancer Mode and Developer & Stores Mode anytime at the top of /dashboard using the exact same account and ledger.",
      },
      {
        question: "How do I track invoices for my annual tax return?",
        answer:
          "Click 'Export CSV' inside your Freelancer dashboard to download a clean spreadsheet of dates, client memos, gross amounts, {{fee_percent}} fees, net payouts, and block explorer receipts.",
      },
    ],
  },
  saas: {
    slug: "saas",
    name: "B2B & Developer SaaS Platforms",
    badge: "REST API v1 · HMAC-SHA256 Webhooks · Global Subscription Billing",
    heroTitle:
      "Non-Custodial Stablecoin Billing API for Global SaaS & AI Platforms",
    metaTitle:
      "Crypto Payment API for SaaS & AI Platforms | {{fee_percent}} USDC Billing & Webhooks",
    metaDescription:
      "Monetize global developers and B2B teams where corporate cards fail. Integrate POST /api/v1/invoices and constant-time HMAC-SHA256 webhooks in 15 minutes.",
    heroSubtitle:
      "AI, cloud, and developer SaaS products lose up to 28% of international signups to false cross-border card declines—and get hit with stolen-card testing attacks. Accept deterministic USDC & USDT top-ups and annual plans at {{fee_percent}}.",
    painPointsSolved: [
      {
        problem: "Card-testing bot attacks triggering dispute fees and processor warnings",
        solution:
          "On-chain push payments cannot be card-tested or charged back—eliminating dispute ratios completely.",
      },
      {
        problem: "Legitimate developers in APAC, LATAM, and MENA blocked by card issuers",
        solution:
          "Global engineering teams pay annual plans or prepaid API credits in USDC/USDT on Base or Arbitrum in 2 seconds.",
      },
      {
        problem: "Webhook spoofing or unreliable RPC confirmation listeners",
        solution:
          "Payvify verifies finality across Multi-RPC circuit breakers and signs every callback with X-Payvify-Signature (HMAC-SHA256).",
      },
    ],
    workflowSteps: [
      {
        stepTitle: "1. Provision a Store API Key (pvf_live_...) & Webhook Secret",
        stepDetail:
          "Configure your SaaS backend callback URL and per-chain Safe multisig treasury addresses inside Developer Mode.",
      },
      {
        stepTitle: "2. Create Usage Credits or Annual Plan Invoices via REST",
        stepDetail:
          "POST /api/v1/invoices with your internal tenant/order ID and redirect the user to the hosted zero-custody checkout URL.",
      },
      {
        stepTitle: "3. Provision Entitlements Automatically on Signed Webhook",
        stepDetail:
          "Verify X-Payvify-Signature via constant-time HMAC-SHA256 and unlock seats or API credits immediately upon invoice.paid.",
      },
    ],
    savingsScenario: {
      label: "Growing AI / DevTools SaaS at $45,000/mo GMV",
      monthlyVolumeUsd: 45000,
      avgTicketUsd: 90,
      legacyFeeNote: "2.9% + $0.30 + 0.8% billing/FX (~3.9%)",
      legacyMonthlyCostUsd: 1905,
      payvifyMonthlyCostUsd: 225,
      annualSavedUsd: 20160,
    },
    faqs: [
      {
        question: "How do SaaS apps handle recurring billing with non-custodial crypto?",
        answer:
          "Non-custodial wallets never allow silent pull-debits without user consent—a major trust advantage for buyers. SaaS platforms either sell discounted annual/quarterly plans or trigger automated renewal invoice emails via POST /api/v1/invoices, or offer prepaid usage credit wallets.",
      },
      {
        question: "How do we test webhook fulfillment before launch?",
        answer:
          "payvify.io has no testnet. Send test webhook in Dashboard > Developers delivers a signed sample invoice.paid, marked as a test, to your endpoint without any payment. Then pay a real $1 invoice yourself in USDC on Base or Solana, where the network fee is under a cent, to run the whole flow end to end.",
      },
      {
        question: "What happens if our SaaS webhook endpoint is briefly offline during a deploy?",
        answer:
          "A failed delivery is retried automatically, up to 5 attempts in total, about 2 minutes, 10 minutes, 30 minutes and 2 hours apart. Every attempt, its HTTP status and the start of the response are recorded in /dashboard, where you can also resend it by hand, and your server can read the invoice status at any time.",
      },
      {
        question: "Are our Merchant API keys stored securely?",
        answer:
          "API keys are looked up via SHA-256 hashes and stored encrypted at rest using 256-bit AES-256-GCM authenticated encryption.",
      },
    ],
  },
  woocommerce: {
    slug: "woocommerce",
    name: "WooCommerce & WordPress Stores",
    badge: "Free WordPress Plugin · USD and EUR Stores · All {{rail_count}} Coin Pairs",
    heroTitle:
      "WooCommerce Crypto Payment Gateway — No KYC, {{fee_percent}} Fee & Zero Chargebacks",
    metaTitle:
      "WooCommerce Crypto Payment Plugin, No KYC, {{fee_percent}} Fee",
    metaDescription:
      "Free WooCommerce plugin for USD and EUR stores: customers pay in USDC, USDT, BTC, ETH, SOL and more, straight to your wallet. Orders update themselves.",
    heroSubtitle:
      "High-growth WooCommerce stores routinely face sudden 10% rolling reserves or de-platforming from legacy processors. Install the free Payvify plugin and let customers pay in USDC, USDT, Bitcoin, ETH, Solana and more, straight to your wallet, whether your store is priced in US dollars or euros.",
    painPointsSolved: [
      {
        problem: "Sudden processor holds and rolling reserves freezing inventory cashflow",
        solution:
          "{{net_percent}} of every WooCommerce order settles directly to your wallet on-chain before you ship a single item.",
      },
      {
        problem: "Bloated WordPress crypto plugins requiring external composer dependencies",
        solution:
          "One PHP file with no Composer dependencies, built on WordPress's own HTTP API, with Checkout block and HPOS support and constant-time hash_equals() webhook checks.",
      },
      {
        problem: "Fraudulent chargebacks wiping out thin e-commerce product margins",
        solution:
          "Irreversible Layer-2 USDC and USDT finality eliminates friendly-fraud chargebacks permanently.",
      },
    ],
    workflowSteps: [
      {
        stepTitle: "1. Download the Plugin From /docs/woocommerce",
        stepDetail:
          "Download payvify-woocommerce.zip, then in WordPress Admin open Plugins -> Add New Plugin -> Upload Plugin, upload the zip as it is and activate Payvify for WooCommerce.",
      },
      {
        stepTitle: "2. Paste Your Store API Key & Webhook Secret",
        stepDetail:
          "In WooCommerce -> Settings -> Payments -> Payvify, paste the pvf_live_... key and whsec_... secret from Dashboard -> Developers, keep Coins offered on the customer's choice (or pick one coin), and click Test connection.",
      },
      {
        stepTitle: "3. Orders Mark Themselves Paid",
        stepDetail:
          "When the payment confirms, Payvify calls ?wc-api=wc_payvify_gateway with a signed webhook; the plugin checks the signature, time, invoice and amount and marks the order Processing or Completed. If a firewall blocks the webhook, the plugin asks Payvify for the status when the customer returns and every 10 minutes.",
      },
    ],
    savingsScenario: {
      label: "WooCommerce Store Processing $60,000/mo ($120 Avg Cart)",
      monthlyVolumeUsd: 60000,
      avgTicketUsd: 120,
      legacyFeeNote: "2.9% + $0.30 + international card fee",
      legacyMonthlyCostUsd: 1890,
      payvifyMonthlyCostUsd: 300,
      annualSavedUsd: 19080,
    },
    faqs: [
      {
        question: "Where can I download the official Payvify WooCommerce plugin?",
        answer:
          "At /docs/woocommerce, free and without registration: payvify-woocommerce.zip for the Upload Plugin screen, and the single PHP file for installing by FTP.",
      },
      {
        question: "Does it work for a store priced in euros?",
        answer:
          "Yes. Stores priced in US dollars or euros can use it, and the order total is sent in that currency. For any other store currency the payment method is hidden and the admin sees a notice.",
      },
      {
        question: "How does the plugin prevent fake order-paid webhook requests?",
        answer:
          "The plugin reads raw php://input bytes, computes hash_hmac('sha256', $rawBody, $webhookSecret), compares it with PHP's constant-time hash_equals() and refuses a timestamp more than 15 minutes old. It then requires the invoice ID stored on the order and an amount that matches the order total; a wrong amount only adds an order note for review.",
      },
      {
        question: "Does the plugin slow down WordPress frontend page speed?",
        answer:
          "No. Nothing is added to your product pages; the Checkout block gets a small script that shows the payment option, and the invoice is created server to server only when a customer places the order.",
      },
      {
        question: "Is duplicate webhook delivery safe on WooCommerce orders?",
        answer:
          "Yes. An order that is already paid is left as it is and the webhook is answered with HTTP 200, so retries and resends never mark an order paid twice.",
      },
    ],
  },
  "digital-products": {
    slug: "digital-products",
    name: "Digital Products, Courses & Software Keys",
    badge: "Zero Friendly-Fraud Chargebacks · Instant Webhook License Delivery",
    heroTitle:
      "Accept Crypto for Digital Products & Software — Zero Chargebacks, {{fee_percent}} Fee",
    metaTitle:
      "Crypto Payment Gateway for Digital Products & Software Keys | Zero Chargebacks",
    metaDescription:
      "Protect digital downloads, software licenses, courses, and templates from chargeback fraud, with non-custodial USDC & USDT settlement at a {{fee_percent}} flat fee.",
    heroSubtitle:
      "Sellers of instant-delivery software keys, UI kits, e-books, and online courses are prime targets for 'friendly fraud' card reversals—losing both the digital product and a $25 dispute fee. On-chain stablecoin finality keeps {{net_percent}} of every sale permanently.",
    painPointsSolved: [
      {
        problem: "Buyers downloading software keys then filing 'unauthorized' card chargebacks",
        solution:
          "Cryptographically signed on-chain USDC/USDT transfers cannot be unilaterally reversed after download.",
      },
      {
        problem: "1%+ dispute thresholds getting digital merchants banned by card processors",
        solution:
          "Non-custodial architecture has zero chargeback ratio—while letting you issue voluntary refunds to verified buyers anytime.",
      },
      {
        problem: "Gumroad / marketplace fees taking 10% + $0.50 of every digital sale",
        solution:
          "Keep {{net_percent}} of gross revenue with Payvify's {{fee_percent}} flat smart contract routing.",
      },
    ],
    workflowSteps: [
      {
        stepTitle: "1. Create Hosted Product Links or Connect Your Checkout API",
        stepDetail:
          "Generate fixed-price links in 10 seconds or trigger POST /api/v1/invoices with your license SKU in metadata.",
      },
      {
        stepTitle: "2. Customer Pays in 2 Seconds via Wallet or Mobile QR",
        stepDetail:
          "Sub-cent Layer-2 fees on Base and Polygon keep impulse digital purchases ($15–$299) completely frictionless.",
      },
      {
        stepTitle: "3. Deliver Download Link via success_url & Signed Webhook",
        stepDetail:
          "Redirect paid buyers immediately via success_url while fulfilling license keys from your backend webhook handler.",
      },
    ],
    savingsScenario: {
      label: "Digital Creator / Software Vendor at $20,000/mo ($50 Avg Item)",
      monthlyVolumeUsd: 20000,
      avgTicketUsd: 50,
      legacyFeeNote: "Digital MoR / Card Gateway (~5.0% + $0.30)",
      legacyMonthlyCostUsd: 1120,
      payvifyMonthlyCostUsd: 100,
      annualSavedUsd: 12240,
    },
    faqs: [
      {
        question: "How do I issue a legitimate refund to a customer if needed?",
        answer:
          "Every verified Payvify invoice records the buyer's exact payer_wallet address. You retain 100% discretion to send a full or partial USDC/USDT refund directly from your wallet with zero $25 processor dispute penalty.",
      },
      {
        question: "Are low-ticket $10–$25 digital downloads practical with crypto?",
        answer:
          "Yes—on Layer-2 networks like Base, Polygon, and Arbitrum One, buyer gas is under $0.01 and Payvify charges $0.00 fixed per-transaction fee (only {{fee_percent}}, or {{fee_of:10}} on a $10 item).",
      },
      {
        question: "Can I attach custom license metadata to each invoice?",
        answer:
          "Yes. Pass a JSON metadata object (such as user_email, product_sku, license_tier) to POST /api/v1/invoices, and Payvify echoes it inside your signed HMAC webhook.",
      },
      {
        question: "Do buyers need to create a Payvify account to purchase?",
        answer:
          "Never. Buyers pay directly from any self-custody wallet or QR transfer with zero account registration.",
      },
    ],
  },
  agencies: {
    slug: "agencies",
    name: "Agencies, Dev Shops & B2B Consultancies",
    badge: "Replace 5-Day SWIFT Wires · Direct Safe Multisig Treasury Settlement",
    heroTitle:
      "B2B Stablecoin Invoicing for Agencies — Settle $10k+ Retainers in 2 Seconds",
    metaTitle:
      "B2B Crypto Invoicing for Agencies & Dev Shops | Replace SWIFT Wires ({{fee_percent}} Fee)",
    metaDescription:
      "Settle international agency retainers in USDC & USDT directly into your corporate Safe multisig at a {{fee_percent}} flat fee, instead of slow 4.5% SWIFT wires.",
    heroSubtitle:
      "International B2B wires get stuck in correspondent bank compliance queues for 3 to 5 business days while intermediary banks shave off $45 wire fees and 3% FX spreads. Settle client retainers straight into your agency's Safe multisig in seconds.",
    painPointsSolved: [
      {
        problem: "3–5 business day SWIFT delays stalling sprint kickoffs and payroll",
        solution:
          "Instant 2-second on-chain settlement 24/7/365—including weekends and international bank holidays.",
      },
      {
        problem: "Single-person hot wallet risk when managing agency treasury",
        solution:
          "Point Payvify store payout addresses directly to a 2-of-3 or 3-of-5 Safe multisig contract on Base, Arbitrum, or Polygon.",
      },
      {
        problem: "Manual reconciliation across messy blockchain explorer transactions",
        solution:
          "Deterministic invoice IDs, client memos, and 1-click CSV accounting export match every deposit to an exact client contract.",
      },
    ],
    workflowSteps: [
      {
        stepTitle: "1. Set Your Agency Safe Multisig as Payout Destination",
        stepDetail:
          "Lock your multi-signature treasury address across Base, Arbitrum, Polygon, and BSC using 2FA Wallet-Lock step-up security.",
      },
      {
        stepTitle: "2. Issue Branded Milestone Links With PDF QR Codes",
        stepDetail:
          "Attach Payvify's print-ready QR code and hosted link to your agency's statement of work or monthly retainer PDF.",
      },
      {
        stepTitle: "3. Instant Multisig Receipt + Clean Bookkeeping Export",
        stepDetail:
          "{{net_percent}} lands directly in your Safe vault with verified transaction hashes ready for monthly CPA reconciliation.",
      },
    ],
    savingsScenario: {
      label: "Global Software / Marketing Agency Billing $100,000/mo",
      monthlyVolumeUsd: 100000,
      avgTicketUsd: 10000,
      legacyFeeNote: "International Wire + FX / Card (~3.5%)",
      legacyMonthlyCostUsd: 3500,
      payvifyMonthlyCostUsd: 500,
      annualSavedUsd: 36000,
    },
    faqs: [
      {
        question: "Does PayvifyRouter.sol support Safe (formerly Gnosis Safe) multisig addresses?",
        answer:
          "Yes. ERC-20 transfers of USDC and USDT settle cleanly into Safe smart contract accounts without gas stipends or fallback issues.",
      },
      {
        question: "How do we prevent an employee from changing the agency's payout wallet?",
        answer:
          "Enable 2FA Wallet-Lock in /dashboard. Even with an active session, changing any payout wallet address requires a fresh single-use 6-digit OTP code.",
      },
      {
        question: "Are high-value $25,000+ invoices subject to manual review delays?",
        answer:
          "No. Because Payvify never custody-holds funds, on-chain settlements execute atomically with zero manual withdrawal queues.",
      },
      {
        question: "How does AML screening protect our agency treasury?",
        answer:
          "Payvify automatically screens incoming payer addresses against active sanctions and exploit lists during verification.",
      },
    ],
  },
  creators: {
    slug: "creators",
    name: "Creators, Educators & Open-Source Maintainers",
    badge: "Global Borderless Support · /@username Tipping & Sponsorships",
    heroTitle:
      "Non-Custodial Crypto Tipping & Sponsorships for Creators — Keep {{net_percent}}",
    metaTitle:
      "Crypto Tipping & Sponsorship Page for Creators | /@username ({{fee_percent}} Fee, No KYC)",
    metaDescription:
      "Launch a /@username payment and sponsorship page in 30 seconds and keep {{net_percent}} of every contribution, with sub-cent Layer-2 network fees and no lock-in.",
    heroSubtitle:
      "Creator platforms take 5%–30% cuts, restrict payouts in dozens of countries, and hold creator balances for weeks. Claim your Payvify /@username page to accept global sponsorships, tips, and coaching payments straight to your wallet.",
    painPointsSolved: [
      {
        problem: "10%–30% creator platform cuts + minimum $100 payout thresholds",
        solution:
          "Every $5 or $500 contribution settles {{net_percent}} straight into your wallet immediately—zero minimum balance threshold.",
      },
      {
        problem: "Geographic payout exclusions blocking global open-source maintainers",
        solution:
          "Any creator in supported non-sanctioned jurisdictions only needs a free self-custody EVM wallet to receive global USDC/USDT.",
      },
      {
        problem: "Posting raw static 0x wallet addresses in bios with zero context or receipts",
        solution:
          "Your /@username page lets supporters attach notes, pick exact networks, and get verifiable confirmation receipts.",
      },
    ],
    workflowSteps: [
      {
        stepTitle: "1. Register & Customize Your /@username Profile",
        stepDetail:
          "Add your creator bio or open-source project description inside Freelancer Mode in seconds.",
      },
      {
        stepTitle: "2. Share /@username on GitHub, YouTube, X, or Newsletters",
        stepDetail:
          "Supporters pick their amount (or choose preset tiers) and pay in USDC or USDT on Base, Polygon, Arbitrum, or BSC.",
      },
      {
        stepTitle: "3. Receive {{net_percent}} Instantly With Zero Custody Risk",
        stepDetail:
          "Funds land directly in your wallet in ~2 seconds—no payout requests, no W-8 queue delays, and zero chargebacks.",
      },
    ],
    savingsScenario: {
      label: "Creator / Maintainer Receiving $5,000/mo ($25 Avg Support)",
      monthlyVolumeUsd: 5000,
      avgTicketUsd: 25,
      legacyFeeNote: "Creator Platform (8% + $0.30/tx + card fee)",
      legacyMonthlyCostUsd: 460,
      payvifyMonthlyCostUsd: 25,
      annualSavedUsd: 5220,
    },
    faqs: [
      {
        question: "Are $5 micro-tips viable with Payvify?",
        answer:
          "Yes. On Base and Polygon, network gas is under $0.01 and Payvify charges zero fixed cent fee—so on a $5.00 USDC tip, you receive ${{net_units:5}} directly in your wallet.",
      },
      {
        question: "Can sponsors include a message or invoice reference on /@username?",
        answer:
          "Yes. Your public /@username widget includes an optional note/reference field saved directly in your dashboard ledger.",
      },
      {
        question: "Does my /@username page expose my private API keys?",
        answer:
          "Never. Public profile pages expose only your display username, bio, and public checkout creation flow protected by IP rate limits.",
      },
      {
        question: "Can I embed a QR code for live streams or conference slides?",
        answer:
          "Yes. Freelancer Mode generates a clean high-contrast QR code for your /@username profile ready for slides, videos, or print.",
      },
    ],
  },
};

export const SOLUTIONS_INDUSTRY_LIST = Object.values(SOLUTIONS_INDUSTRY_DATA);

/**
 * The scenario's Payvify cost per month and yearly saving at `feePercent`
 * (the fee set in the super admin), in whole dollars like the other figures.
 * At 0.5% they are the scenario's own payvifyMonthlyCostUsd and
 * annualSavedUsd. A saving never shows below zero.
 */
export function savingsAtFee(
  scenario: Pick<SolutionIndustryEntry["savingsScenario"], "monthlyVolumeUsd" | "legacyMonthlyCostUsd">,
  feePercent: number
): { payvifyMonthlyCostUsd: number; annualSavedUsd: number } {
  const rate = Number.isFinite(feePercent) && feePercent > 0 ? feePercent : 0;
  const payvifyMonthlyCostUsd = Math.round((scenario.monthlyVolumeUsd * rate) / 100);
  return {
    payvifyMonthlyCostUsd,
    annualSavedUsd: Math.max(0, (scenario.legacyMonthlyCostUsd - payvifyMonthlyCostUsd) * 12),
  };
}
