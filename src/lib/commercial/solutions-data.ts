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
      "Crypto Invoicing for Freelancers — Keep 99.5% With Instant Wallet Payouts",
    metaTitle:
      "Crypto Payment Links for Freelancers (0.5% Fee) | No-KYC USDC & USDT Invoicing",
    metaDescription:
      "Generate shareable USDC & USDT payment links, /@username public pages, and print-ready PDF QR invoices in 10 seconds. Keep 99.5% with zero Payoneer/PayPal holds.",
    heroSubtitle:
      "Stop losing 4%–6% of your hard-earned client invoices to cross-border platform fees, FX spreads, and 5-day withdrawal holds. Switch to Freelancer Mode in one click and receive digital dollars straight to your wallet in 2 seconds.",
    painPointsSolved: [
      {
        problem: "4.4% + FX spread on international PayPal/Payoneer client invoices",
        solution:
          "Flat 0.5% routing fee on USDC/USDT with 1:1 dollar parity and zero currency-conversion markups.",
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
        stepTitle: "3. Receive Instant 99.5% Settlement & Export Tax CSV",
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
          "Zero code is required. Freelancer Mode hides API keys and webhooks behind a clean 10-second Payment Link Generator, PDF QR downloader, and public /@username payment page.",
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
          "Click 'Export CSV' inside your Freelancer dashboard to download a clean spreadsheet of dates, client memos, gross amounts, 0.5% fees, net payouts, and block explorer receipts.",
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
      "Crypto Payment API for SaaS & AI Platforms | 0.5% USDC Billing & Webhooks",
    metaDescription:
      "Monetize global developers and B2B teams where corporate cards fail. Integrate POST /api/v1/invoices and constant-time HMAC-SHA256 webhooks in 15 minutes.",
    heroSubtitle:
      "AI, cloud, and developer SaaS products lose up to 28% of international signups to false cross-border card declines—and get hit with stolen-card testing attacks. Accept deterministic USDC & USDT top-ups and annual plans at 0.5%.",
    painPointsSolved: [
      {
        problem: "Card-testing bot attacks triggering $15 dispute penalties & Stripe warnings",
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
        question: "Can we test webhook fulfillment locally without spending mainnet funds?",
        answer:
          "Yes. Base Sepolia Testnet is enabled out of the box and includes a 1-click local payment simulator that dispatches real HMAC-SHA256 webhooks to your localhost endpoint.",
      },
      {
        question: "What happens if our SaaS webhook endpoint is briefly offline during a deploy?",
        answer:
          "Every delivery attempt, HTTP status code, and response snippet is recorded in /dashboard (and /admin), with 1-click idempotent manual replay.",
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
    badge: "Single-File PHP Plugin · Zero Monthly App Fees · Instant Settlement",
    heroTitle:
      "WooCommerce Crypto Payment Gateway — No KYC, 0.5% Fee & Zero Chargebacks",
    metaTitle:
      "WooCommerce Crypto Payment Plugin (USDC & USDT) | No KYC, 0.5% Flat Fee",
    metaDescription:
      "Download payvify-woocommerce.php and add non-custodial USDC & USDT checkout to WordPress/WooCommerce in 5 minutes with HMAC-SHA256 automatic order fulfillment.",
    heroSubtitle:
      "High-growth WooCommerce stores routinely face sudden 10% rolling reserves or de-platforming from legacy processors. Install our lightweight, dependency-free PHP gateway plugin and settle stablecoin orders directly to your wallet.",
    painPointsSolved: [
      {
        problem: "Sudden Stripe/PayPal holds & 10% rolling reserves freezing inventory cashflow",
        solution:
          "99.5% of every WooCommerce order settles directly to your wallet on-chain before you ship a single item.",
      },
      {
        problem: "Bloated WordPress crypto plugins requiring external composer dependencies",
        solution:
          "Single clean PHP file (payvify-woocommerce.php) using native WordPress HTTP APIs and timing-safe hash_equals() HMAC verification.",
      },
      {
        problem: "Fraudulent chargebacks wiping out thin e-commerce product margins",
        solution:
          "Irreversible Layer-2 USDC and USDT finality eliminates friendly-fraud chargebacks permanently.",
      },
    ],
    workflowSteps: [
      {
        stepTitle: "1. Download payvify-woocommerce.php From /docs/woocommerce",
        stepDetail:
          "Upload the single-file plugin to wp-content/plugins/payvify-woocommerce/ and activate it in WordPress Admin.",
      },
      {
        stepTitle: "2. Paste Your Store API Key & Webhook Secret",
        stepDetail:
          "In WooCommerce -> Settings -> Payments -> Payvify, enter your pvf_live_... key, whsec_... secret, and preferred default chain.",
      },
      {
        stepTitle: "3. Orders Auto-Complete via Signed WC-API Callback",
        stepDetail:
          "When buyers pay on Base, Polygon, Arbitrum, or BSC, Payvify calls ?wc-api=wc_gateway_payvify, verifies HMAC, and marks the WooCommerce order Processing/Completed.",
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
          "Download it directly at /docs/woocommerce (served dynamically from /api/docs/woocommerce-plugin) with zero registration wall.",
      },
      {
        question: "How does the plugin prevent fake order-paid webhook requests?",
        answer:
          "The plugin reads raw php://input bytes, computes hash_hmac('sha256', $rawBody, $webhookSecret), compares it via PHP's constant-time hash_equals(), and verifies both the invoice ID and WooCommerce order_key before calling $order->payment_complete().",
      },
      {
        question: "Does the plugin slow down WordPress frontend page speed?",
        answer:
          "Not at all. Zero external JavaScript is loaded on your product or cart pages; invoice creation happens server-to-server only when a customer clicks Place Order.",
      },
      {
        question: "Is duplicate webhook delivery safe on WooCommerce orders?",
        answer:
          "Yes. The callback handler checks $order->is_paid() first and returns an idempotent HTTP 200 if already fulfilled.",
      },
    ],
  },
  "digital-products": {
    slug: "digital-products",
    name: "Digital Products, Courses & Software Keys",
    badge: "Zero Friendly-Fraud Chargebacks · Instant Webhook License Delivery",
    heroTitle:
      "Accept Crypto for Digital Products & Software — Zero Chargebacks, 0.5% Fee",
    metaTitle:
      "Crypto Payment Gateway for Digital Products & Software Keys | Zero Chargebacks",
    metaDescription:
      "Protect digital downloads, software licenses, courses, and templates from chargeback fraud. Instant non-custodial USDC & USDT settlement at a 0.5% flat fee.",
    heroSubtitle:
      "Sellers of instant-delivery software keys, UI kits, e-books, and online courses are prime targets for 'friendly fraud' card reversals—losing both the digital product and a $25 dispute fee. On-chain stablecoin finality keeps 99.5% of every sale permanently.",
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
          "Keep 99.5% of gross revenue with Payvify's 0.5% flat smart contract routing.",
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
          "Yes—on Layer-2 networks like Base, Polygon, and Arbitrum One, buyer gas is under $0.01 and Payvify charges $0.00 fixed per-transaction fee (only 0.5%, or $0.05 on a $10 item).",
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
      "B2B Crypto Invoicing for Agencies & Dev Shops | Replace SWIFT Wires (0.5% Fee)",
    metaDescription:
      "Settle high-value international agency retainers in USDC & USDT directly into your corporate Safe multisig at 0.5% flat fee—replacing slow 4.5% SWIFT wires.",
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
          "99.5% lands directly in your Safe vault with verified transaction hashes ready for monthly CPA reconciliation.",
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
      "Non-Custodial Crypto Tipping & Sponsorships for Creators — Keep 99.5%",
    metaTitle:
      "Crypto Tipping & Sponsorship Page for Creators | /@username (0.5% Fee, No KYC)",
    metaDescription:
      "Launch a borderless /@username USDC & USDT payment and sponsorship page in 30 seconds. Keep 99.5% of every contribution with sub-cent Layer-2 gas and zero platform lock-in.",
    heroSubtitle:
      "Creator platforms take 5%–30% cuts, restrict payouts in dozens of countries, and hold creator balances for weeks. Claim your Payvify /@username page to accept global sponsorships, tips, and coaching payments straight to your wallet.",
    painPointsSolved: [
      {
        problem: "10%–30% creator platform cuts + minimum $100 payout thresholds",
        solution:
          "Every $5 or $500 contribution settles 99.5% straight into your wallet immediately—zero minimum balance threshold.",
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
        stepTitle: "3. Receive 99.5% Instantly With Zero Custody Risk",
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
          "Yes. On Base and Polygon, network gas is under $0.01 and Payvify charges zero fixed cent fee—so on a $5.00 USDC tip, you receive $4.975 directly in your wallet.",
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
