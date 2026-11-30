/**
 * Search titles and descriptions for the stored guides and articles.
 *
 * Search results show about 60 characters of a title and 155 of a description;
 * the stored ones ran to 76 and 194, so results cut them mid-phrase. These are
 * rewritten to fit, keeping the same topic and keywords.
 *
 * Each change names the exact text it replaces: a row whose title or
 * description was edited in the admin since is left as it is. The original is
 * kept in content_corrections_backup (see applyContentSeoMetadata in db.ts), so
 * a change can be reversed by copying it back.
 *
 * A `to` text states admin settings as tokens ({{fee_percent}}, settings-text.ts),
 * which the pages replace with the current values; a `from` text stays literal.
 * db.ts compares `from` with the stored text as that reads at the WRITTEN
 * settings, so a stored text written with tokens is matched as well.
 */

export const CONTENT_SEO_METADATA_MARKER_KEY = "content_seo_metadata_v1";

export interface SeoMetadataChange {
  table: "guides" | "blog_posts";
  slug: string;
  title?: { from: string; to: string };
  description?: { from: string; to: string };
}

export const CONTENT_SEO_METADATA_CHANGES: ReadonlyArray<SeoMetadataChange> = [
  {
    table: "guides",
    slug: "rest-api-invoice-lifecycle-idempotent-checkout",
    title: {
      from: "Idempotent Crypto Checkout With Payvify REST API & Next.js | Developer Guide",
      to: "Idempotent Crypto Checkout with the Payvify REST API",
    },
    description: {
      from: "Advanced engineering playbook for building an idempotent non-custodial crypto checkout in Next.js using pvf_live_ keys, invoice state machines, and hybrid verification.",
      to: "Build an idempotent, non-custodial crypto checkout in Next.js with pvf_live_ keys, an invoice state machine and hybrid on-chain verification.",
    },
  },
  {
    table: "guides",
    slug: "hmac-sha256-webhook-verification-security-guide",
    title: {
      from: "HMAC-SHA256 Crypto Webhook Verification Guide (Next.js & PHP) | Payvify",
      to: "HMAC-SHA256 Webhook Verification Guide (Next.js & PHP)",
    },
    description: {
      from: "Learn how to verify Payvify X-Payvify-Signature HMAC-SHA256 webhooks using raw request bytes, crypto.timingSafeEqual, replay windows, and idempotent retries.",
      to: "Verify Payvify X-Payvify-Signature HMAC-SHA256 webhooks with raw request bytes, crypto.timingSafeEqual, replay windows and idempotent retries.",
    },
  },
  {
    table: "guides",
    slug: "viem-wagmi-custom-web3-checkout-integration",
    title: {
      from: "Custom Web3 Checkout With Viem, ERC-20 Approve & PayvifyRouter | Guide",
      to: "Custom Web3 Checkout with Viem, ERC-20 and PayvifyRouter",
    },
    description: {
      from: "Step-by-step developer guide to building an embedded EVM crypto checkout with Viem, 6 vs 18 decimal BigInt math, exact ERC-20 approvals, and PayvifyRouter.",
      to: "Developer guide to an embedded EVM checkout with Viem: 6 vs 18 decimal BigInt math, exact ERC-20 approvals and the PayvifyRouter contract.",
    },
  },
  {
    table: "guides",
    slug: "saas-recurring-crypto-billing-renewal-invoices",
    title: {
      from: "SaaS Recurring Crypto Billing & Subscription Architecture Guide | Payvify",
      to: "SaaS Recurring Crypto Billing: Subscription Architecture",
    },
  },
  {
    table: "guides",
    slug: "headless-ecommerce-custom-cart-crypto-checkout",
    title: {
      from: "Headless E-Commerce & Custom Cart Crypto Checkout Guide | Payvify",
      to: "Headless E-Commerce Crypto Checkout for Custom Carts",
    },
    description: {
      from: "Complete architectural guide to integrating non-custodial USDC/USDT checkout into headless storefronts: price locking, inventory holds, and license fulfillment.",
      to: "Add non-custodial USDC and USDT checkout to a headless storefront: price locking, inventory holds, webhooks and automatic license fulfillment.",
    },
  },
  {
    table: "guides",
    slug: "what-is-non-custodial-wallet-setup-guide",
    title: {
      from: "How to Set Up a Non-Custodial Crypto Wallet (0x EVM Beginner Guide)",
      to: "How to Set Up a Non-Custodial Crypto Wallet",
    },
    description: {
      from: "Step-by-step beginner handbook to setting up a non-custodial EVM wallet (Rabby or MetaMask), securing your 12-word recovery phrase offline, and verifying your 0x payout address.",
      to: "Set up a non-custodial EVM wallet (Rabby or MetaMask), keep your 12-word recovery phrase offline and verify your 0x payout address before going live.",
    },
  },
  {
    table: "guides",
    slug: "understanding-stablecoins-usdc-usdt-eurc",
    title: {
      from: "USDC vs USDT vs EURC for Business Payments | Merchant Stablecoin Guide",
      to: "USDC vs USDT vs EURC for Business Payments",
    },
    description: {
      from: "Compare Circle USDC, Tether USDT, and Euro Coin (EURC) for business invoicing and e-commerce: 1:1 reserve backing, 6 vs 18 decimals, MiCA alignment, and network liquidity.",
      to: "Compare USDC, USDT and EURC for invoicing and e-commerce: reserve backing, token decimals, MiCA status and liquidity on each network.",
    },
  },
  {
    table: "guides",
    slug: "layer-2-gas-fees-beginners-guide",
    title: {
      from: "Crypto Gas Fees & Layer-2 Networks Explained (Base, Arbitrum, Polygon)",
      to: "Crypto Gas Fees and Layer-2 Networks Explained",
    },
    description: {
      from: "Beginner-friendly breakdown of EVM blockchain gas fees vs gateway fees, how EIP-4844 Layer-2 rollups cut USDC payment gas below $0.01, and which gas token each chain uses.",
      to: "Gas fees vs gateway fees: how Layer-2 networks such as Base, Arbitrum and Polygon bring USDC payment gas below $0.01, and which gas token each uses.",
    },
  },
  {
    table: "guides",
    slug: "receive-first-crypto-payment-no-code",
    title: {
      from: "How to Accept Crypto Payments Without Code in 5 Minutes | Payvify Guide",
      to: "Accept Crypto Payments Without Code in 5 Minutes",
    },
    description: {
      from: "Step-by-step tutorial to create a non-custodial Payvify account in 60 seconds, generate a shareable USDC/USDT payment link or PDF QR code, and verify your first settlement.",
      to: "Create a non-custodial Payvify account in 60 seconds, share a USDC or USDT payment link or QR code, and confirm your first settlement on-chain.",
    },
  },
  {
    table: "guides",
    slug: "treasury-wallet-security-anti-phishing-handbook",
    title: {
      from: "Merchant Crypto Wallet Security & Anti-Phishing Handbook | Payvify",
      to: "Merchant Crypto Wallet Security and Anti-Phishing Guide",
    },
    description: {
      from: "Protect your self-custodied USDC and USDT revenue with role-separated hot/cold wallets, Payvify 2FA Wallet-Locks, EIP-712/ERC-20 phishing defenses, and Safe multisig governance.",
      to: "Protect self-custodied USDC and USDT revenue with separate hot and cold wallets, 2FA wallet locks, phishing defenses and Safe multisig governance.",
    },
  },
  {
    table: "guides",
    slug: "woocommerce-non-custodial-crypto-checkout-setup",
    title: {
      from: "WooCommerce Crypto Payment Setup (USDC & USDT) | Plugin & HMAC Webhooks",
      to: "WooCommerce Crypto Payments Setup: USDC and USDT Plugin",
    },
    description: {
      from: "Complete operational guide to installing payvify-woocommerce.php on WordPress/WooCommerce, configuring pvf_live_ and whsec_ keys, and verifying HMAC-SHA256 order fulfillment.",
      to: "Install the Payvify WooCommerce plugin, configure pvf_live_ and whsec_ keys, and fulfil orders automatically with verified HMAC-SHA256 webhooks.",
    },
  },
  {
    table: "guides",
    slug: "cross-border-freelance-invoicing-usdc-workflow",
    title: {
      from: "International Freelance Invoicing With USDC (0.5% vs SWIFT & PayPal)",
      to: "International Freelance Invoicing with USDC",
    },
    description: {
      from: "Replace 4%–6% international SWIFT wire and PayPal fees with 0.5% non-custodial USDC invoicing on Base, Arbitrum, and Polygon. Includes client onboarding copy and PDF QR workflow.",
      to: "Replace 4-6% SWIFT and PayPal costs with {{fee_percent}} non-custodial USDC invoices on Base, Arbitrum and Polygon, with client onboarding copy and a QR workflow.",
    },
  },
  {
    table: "guides",
    slug: "public-payment-profile-and-open-amount-links",
    title: {
      from: "Build a /@username Crypto Payment & Tipping Profile | Payvify Guide",
      to: "Build a Crypto Payment and Tipping Profile Page",
    },
    description: {
      from: "Configure your Payvify /@username public payment page, craft a high-trust bio, combine preset and open-amount flows, and accept borderless USDC/USDT without doxxing bank details.",
      to: "Set up your Payvify /@username payment page, write a high-trust bio, combine preset and open amounts, and accept USDC or USDT without sharing bank details.",
    },
  },
  {
    table: "guides",
    slug: "crypto-bookkeeping-csv-ledgers-tax-readiness",
    title: {
      from: "Crypto Merchant Bookkeeping, CSV Ledgers & Tax Readiness Guide | Payvify",
      to: "Crypto Bookkeeping, CSV Ledgers and Tax Readiness",
    },
    description: {
      from: "Practical accounting workflow for businesses accepting USDC and USDT: zero volatility cost-basis tracking, exporting Payvify CSV ledgers, deductibility of 0.5% fees, and audit trails.",
      to: "An accounting workflow for USDC and USDT revenue: stable cost basis, Payvify CSV exports, deducting the {{fee_percent}} fee and keeping an audit-ready trail.",
    },
  },
  {
    table: "guides",
    slug: "chargeback-free-digital-goods-refund-policy",
    title: {
      from: "Eliminate Chargeback Fraud With Crypto & Run a Fair Refund Policy | Payvify",
      to: "End Chargeback Fraud with Crypto and Keep Fair Refunds",
    },
    description: {
      from: "How digital product sellers, SaaS founders, and WooCommerce merchants eliminate friendly-fraud chargebacks with irreversible USDC settlement while running a high-trust voluntary refund workflow.",
      to: "How digital product sellers, SaaS founders and WooCommerce stores stop friendly-fraud chargebacks with final USDC settlement and a fair refund policy.",
    },
  },
  {
    table: "guides",
    slug: "payvify-router-atomic-split-smart-contract-architecture",
    title: {
      from: "Inside PayvifyRouter.sol: Atomic 99.5% / 0.5% Smart Contract Architecture",
      to: "Inside PayvifyRouter.sol: Atomic {{fee_percent}} Split Architecture",
    },
    description: {
      from: "Expert smart contract engineering guide dissecting PayvifyRouter.sol: zero-custody TVL invariants, basis-points math, SafeERC20, reentrancy guards, and event logs.",
      to: "Engineering walkthrough of PayvifyRouter.sol: zero-custody invariants, basis-point math, SafeERC20, reentrancy guards and the events it emits.",
    },
  },
  {
    table: "guides",
    slug: "multi-rpc-failover-circuit-breaker-engineering",
    title: {
      from: "Multi-RPC Failover & Circuit Breaker Engineering for Web3 Gateways | Payvify",
      to: "Multi-RPC Failover and Circuit Breakers for Web3 Gateways",
    },
    description: {
      from: "Deep infrastructure guide to building multi-provider EVM RPC failover pools with sliding circuit breakers, stale-head detection, and encrypted endpoint storage.",
      to: "Build multi-provider EVM RPC failover pools with sliding circuit breakers, stale-head detection and encrypted endpoint storage for payment gateways.",
    },
  },
  {
    table: "guides",
    slug: "preventing-replay-attacks-chain-spoofing-payment-gateways",
    title: {
      from: "Preventing Crypto Payment Replay Attacks, Chain Spoofing & Token Exploits",
      to: "Preventing Payment Replay Attacks and Chain Spoofing",
    },
    description: {
      from: "Expert security playbook detailing how Payvify blocks tx_hash replay attacks, cross-chain spoofing, fake ERC-20 Transfer logs, and decimal truncation exploits.",
      to: "How Payvify blocks transaction replay, cross-chain spoofing, fake ERC-20 Transfer logs and decimal truncation exploits before an order is marked paid.",
    },
  },
  {
    table: "guides",
    slug: "non-custodial-aml-screening-sanctions-compliance-architecture",
    title: {
      from: "No-KYC Non-Custodial Crypto Gateway + Real-Time AML Screening Architecture",
      to: "Non-Custodial Payments with Real-Time AML Screening",
    },
  },
  {
    table: "guides",
    slug: "production-hardening-vercel-supabase-cloudflare-web3",
    title: {
      from: "Production Hardening Guide: Vercel, Supabase & Cloudflare for Web3 Gateways",
      to: "Production Hardening: Vercel, Supabase and Cloudflare",
    },
    description: {
      from: "End-to-end DevSecOps production checklist for hardening a non-custodial crypto payment gateway across Cloudflare WAF, Vercel/VPS, PostgreSQL/SQLite, and wallets.",
      to: "A DevSecOps checklist for hardening a non-custodial crypto payment gateway across Cloudflare WAF, Vercel, PostgreSQL and the wallets that receive funds.",
    },
  },
  {
    table: "blog_posts",
    slug: "how-non-custodial-crypto-payment-gateways-work",
    title: {
      from: "How Non-Custodial Crypto Payment Gateways Work | Zero-Custody Architecture",
      to: "How Non-Custodial Crypto Payment Gateways Work",
    },
    description: {
      from: "Deep technical breakdown of non-custodial crypto payment gateways, atomic smart contract splitting, deterministic micro-decimal settlement, and zero-custody security.",
      to: "How non-custodial crypto payment gateways work: atomic smart contract splits, exact decimal settlement and why funds never sit with the processor.",
    },
  },
  {
    table: "blog_posts",
    slug: "accepting-usdc-usdt-base-polygon-arbitrum-merchant-guide",
    title: {
      from: "Accepting USDC & USDT on Base, Polygon & Arbitrum | Merchant Guide",
      to: "Accept USDC and USDT on Base, Polygon and Arbitrum",
    },
  },
  {
    table: "blog_posts",
    slug: "smart-contract-payment-routing-vs-custodial-processors",
    title: {
      from: "Smart Contract Payment Routing vs Custodial Gateways | Risk Analysis",
      to: "Smart Contract Payment Routing vs Custodial Gateways",
    },
    description: {
      from: "Compare Solidity smart contract payment routing against custodial crypto processors and legacy card rails. Eliminate chargebacks, rolling reserves, and counterparty risk.",
      to: "Smart contract payment routing compared with custodial crypto processors and card rails: no chargebacks, no rolling reserves and no counterparty risk.",
    },
  },
  {
    table: "blog_posts",
    slug: "integrate-no-kyc-stablecoin-payments-woocommerce-webhooks-hmac",
    title: {
      from: "Integrate Stablecoin Payments in WooCommerce via HMAC Webhooks",
      to: "Stablecoin Payments in WooCommerce via HMAC Webhooks",
    },
  },
  {
    table: "blog_posts",
    slug: "optimizing-crypto-checkout-ux-sxo-reducing-cart-abandonment",
    title: {
      from: "Crypto Checkout UX & SXO Optimization | Reduce Cart Abandonment",
      to: "Crypto Checkout UX: How to Reduce Cart Abandonment",
    },
    description: {
      from: "Learn how Search Experience Optimization (SXO) and frictionless Web3 checkout design reduce cart abandonment using Layer-2 stablecoins, EIP-1193 switching, and live status feedback.",
      to: "How search experience optimization and a frictionless Web3 checkout cut cart abandonment: Layer-2 stablecoins, network switching and live status.",
    },
  },
  {
    table: "blog_posts",
    slug: "true-cost-of-card-processing-hidden-fees-2026",
    title: {
      from: "True Cost of Credit Card Processing in 2026: Hidden Fees vs. 0.5% USDC",
      to: "The True Cost of Card Processing in 2026",
    },
    description: {
      from: "Quantitative 2026 breakdown of credit card interchange, cross-border assessments, FX spreads, dispute fees, and rolling reserves vs. 0.5% non-custodial USDC.",
      to: "A 2026 breakdown of card interchange, cross-border assessments, FX spreads, dispute fees and rolling reserves, compared with {{fee_percent}} non-custodial USDC.",
    },
  },
  {
    table: "blog_posts",
    slug: "cryptographic-api-security-web3-merchants-aes-256-gcm-hmac-2fa",
    title: {
      from: "Web3 Merchant API Security: AES-256-GCM, HMAC & 2FA Wallet Locks",
      to: "Web3 Merchant API Security: AES-256-GCM, HMAC and 2FA",
    },
    description: {
      from: "Architectural security guide covering AES-256-GCM authenticated encryption, triple-credential authentication, HMAC-SHA256 webhooks, and 2FA payout wallet locks.",
      to: "How AES-256-GCM encryption, triple-credential authentication, HMAC-SHA256 webhooks and 2FA payout wallet locks protect a merchant's crypto revenue.",
    },
  },
  {
    table: "blog_posts",
    slug: "why-payment-processors-freeze-merchant-accounts",
    title: {
      from: "Why Payment Processors Freeze Merchant Accounts & Non-Custodial Fix",
      to: "Why Payment Processors Freeze Merchant Accounts",
    },
    description: {
      from: "Understand why custodial payment processors freeze legitimate merchant funds for 180 days during volume spikes and how non-custodial settlement removes hold risk.",
      to: "Why custodial processors freeze legitimate merchant funds for up to 180 days after volume spikes, and how non-custodial settlement removes that risk.",
    },
  },
  {
    table: "blog_posts",
    slug: "b2b-stablecoin-settlement-vs-swift-wire-transfers",
    title: {
      from: "B2B Stablecoin Settlement vs. SWIFT Wire Transfers (2026 Benchmark)",
      to: "B2B Stablecoin Settlement vs SWIFT Wires (2026)",
    },
  },
  {
    table: "blog_posts",
    slug: "high-margin-digital-business-crypto-checkout-economics",
    title: {
      from: "Crypto Checkout Economics for SaaS & Digital Goods ($10k-$250k/mo Model)",
      to: "Crypto Checkout Economics for SaaS and Digital Goods",
    },
  },
  {
    table: "blog_posts",
    slug: "paypal-wise-stripe-fx-spread-analysis-freelancers",
    title: {
      from: "PayPal, Wise & Stripe Hidden FX Spreads for Freelancers vs. 0.5% USDC",
      to: "PayPal, Wise and Stripe FX Spreads for Freelancers",
    },
  },
  {
    table: "blog_posts",
    slug: "woocommerce-checkout-conversion-rate-crypto-payments",
    title: {
      from: "WooCommerce Crypto Checkout Conversion Rate & Margin Impact Analysis",
      to: "WooCommerce Crypto Checkout: Conversion and Margin Impact",
    },
  },
  {
    table: "blog_posts",
    slug: "micropayments-economics-why-cards-fail-under-10-dollars",
    title: {
      from: "Why Credit Cards Break Under $10: Layer-2 Stablecoin Micropayment Math",
      to: "Why Credit Cards Fail Under $10: Stablecoin Micropayments",
    },
    description: {
      from: "Mathematical breakdown of why the $0.30 fixed card fee destroys sub-$10 digital commerce and how Layer-2 USDC micropayments at 0.5% unlock pay-per-use models.",
      to: "Why the $0.30 fixed card fee breaks sub-$10 digital sales, and how Layer-2 USDC payments at {{fee_percent}} make pay-per-use pricing viable.",
    },
  },
  {
    table: "blog_posts",
    slug: "digital-agencies-retainer-billing-usdc-eurc",
    title: {
      from: "How Digital Agencies Bill Monthly Retainers in USDC & EURC | Payvify",
      to: "How Digital Agencies Bill Retainers in USDC and EURC",
    },
  },
  {
    table: "blog_posts",
    slug: "creator-economy-monetization-without-platform-cuts",
    title: {
      from: "Direct Creator Monetization: Keep 99.5% Without 10%-30% Platform Cuts",
      to: "Creator Monetization: Keep {{net_percent}} Without Platform Cuts",
    },
  },
  {
    table: "blog_posts",
    slug: "eurc-vs-usdc-european-merchants-sepa-comparison",
    title: {
      from: "EURC vs. USDC vs. SEPA Instant for European Merchants (2026 Guide)",
      to: "EURC vs USDC vs SEPA Instant for European Merchants",
    },
  },
  {
    table: "blog_posts",
    slug: "friendly-fraud-chargeback-statistics-digital-goods",
    title: {
      from: "Friendly Fraud & Chargeback Economics: Why Disputes Cost 2x+ Order Value",
      to: "Friendly Fraud: Why Chargebacks Cost 2x the Order Value",
    },
    description: {
      from: "Quantitative analysis of friendly fraud chargebacks on digital goods—breaking down the 2.4x-3.8x fraud multiplier and how non-custodial crypto eliminates clawbacks.",
      to: "Friendly fraud on digital goods explained: the 2.4x to 3.8x cost multiplier of each chargeback and how final crypto settlement removes clawbacks.",
    },
  },
  {
    table: "blog_posts",
    slug: "multi-chain-checkout-ux-reducing-buyer-abandonment",
    title: {
      from: "Multi-Chain Crypto Checkout UX: Base, Polygon, Arbitrum & BNB Chain",
      to: "Multi-Chain Checkout UX: Base, Polygon, Arbitrum, BNB",
    },
  },
  {
    table: "blog_posts",
    slug: "non-custodial-software-vs-money-transmitters-regulatory-distinction",
    title: {
      from: "Non-Custodial Payment Software vs. Custodial Money Transmitters (2026)",
      to: "Non-Custodial Payment Software vs Money Transmitters",
    },
    description: {
      from: "Technical and structural comparison of non-custodial smart contract payment routers versus custodial money transmitters, omnibus holding pools, and AML hygiene.",
      to: "How non-custodial smart contract payment routers differ from custodial money transmitters, omnibus holding pools and their AML obligations.",
    },
  },
  {
    table: "blog_posts",
    slug: "kyb-onboarding-delays-costing-global-merchants-revenue",
    title: {
      from: "Hidden Cost of 14-Day KYB Underwriting Delays for SaaS & Agencies",
      to: "The Hidden Cost of 14-Day KYB Underwriting Delays",
    },
    description: {
      from: "Quantitative analysis of lost launch revenue, cross-border KYB document loops, and false-positive merchant rejections—and how non-custodial USDC checkout launches in 60 seconds.",
      to: "Lost launch revenue, cross-border KYB document loops and false merchant rejections, and how non-custodial USDC checkout goes live in 60 seconds.",
    },
  },
  {
    table: "blog_posts",
    slug: "how-on-chain-aml-screening-protects-merchants-without-kyc",
    title: {
      from: "Automated On-Chain AML & Sanctions Screening Without KYC Friction",
      to: "On-Chain AML and Sanctions Screening Without KYC Friction",
    },
    description: {
      from: "Technical breakdown of pre-settlement EVM wallet screening against OFAC SDN and exploit registries, strict vs. monitor modes, and merchant treasury protection.",
      to: "How pre-settlement wallet screening against OFAC SDN and exploit registries works, strict vs monitor modes, and how it protects a merchant treasury.",
    },
  },
  {
    table: "blog_posts",
    slug: "mica-regulation-europe-stablecoin-payments-merchants-2026",
    title: {
      from: "EU MiCA & Stablecoin Payments in 2026: Merchant Guide to EURC & USDC",
      to: "EU MiCA and Stablecoin Payments: A 2026 Merchant Guide",
    },
    description: {
      from: "2026 European merchant analysis of EU MiCA Regulation (EU) 2023/1114, Electronic Money Tokens (EURC and USDC), CASP vs. non-custodial software boundaries, and SEPA parity.",
      to: "What EU MiCA (Regulation 2023/1114) means for merchants: e-money tokens such as EURC and USDC, CASP vs non-custodial software, and SEPA parity.",
    },
  },
  {
    table: "blog_posts",
    slug: "custodial-exchange-insolvencies-lessons-for-merchant-treasury",
    title: {
      from: "Lessons From Custodial Payment Failures: Zero Counterparty Treasury",
      to: "Lessons from Custodial Failures for Merchant Treasury",
    },
    description: {
      from: "Corporate treasury analysis of omnibus custodial failures, withdrawal gates, and bankruptcy claims vs. $0.00-balance atomic smart contract payment settlement.",
      to: "What omnibus custodial failures, withdrawal gates and bankruptcy claims teach merchants, and why atomic settlement leaves no balance at risk.",
    },
  },
  {
    table: "blog_posts",
    slug: "stablecoin-accounting-cost-basis-vs-volatile-crypto-payments",
    title: {
      from: "Stablecoin Accounting & Cost Basis vs. Volatile Crypto Payments",
      to: "Stablecoin Accounting vs Volatile Crypto Payments",
    },
  },
  {
    table: "blog_posts",
    slug: "vat-gst-invoicing-cross-border-crypto-payments-guide",
    title: {
      from: "VAT, GST & Cross-Border Invoicing Guide for USDC & EURC Payments",
      to: "VAT, GST and Cross-Border Invoicing for Crypto Payments",
    },
    description: {
      from: "Practical CFO and merchant guide to EU VAT, UK VAT, GST, B2B reverse-charge rules, and fiat-equivalent invoice documentation when clients settle in USDC or EURC.",
      to: "EU VAT, UK VAT, GST and B2B reverse-charge rules, and the fiat-equivalent invoice records you need when clients pay in USDC or EURC.",
    },
  },
  {
    table: "blog_posts",
    slug: "emerging-markets-stablecoin-commerce-latam-africa-apac",
    title: {
      from: "Accepting Stablecoins From LATAM, APAC & MENA: Fix Card Declines",
      to: "Accept Stablecoins from LATAM, APAC and MENA Buyers",
    },
    description: {
      from: "2026 data analysis of cross-border credit card false declines (18%-35%), local FX controls, and how Layer-2 USDC/USDT checkout unlocks LATAM, APAC, and MENA revenue.",
      to: "Cross-border card false declines reach 18-35% in some markets. How Layer-2 USDC and USDT checkout recovers sales in LATAM, APAC and MENA.",
    },
  },
  {
    table: "blog_posts",
    slug: "audit-ready-on-chain-records-cryptographic-proof-of-payment",
    title: {
      from: "Cryptographic Proof of Payment: On-Chain Tx Hashes vs. Bank Receipts",
      to: "Cryptographic Proof of Payment vs Bank Receipts",
    },
    description: {
      from: "Technical comparison of EVM transaction hashes, ERC-20 Transfer logs, and Keccak-256 invoice digests against mutable PDF wire receipts and MT103 bank traces.",
      to: "How EVM transaction hashes, ERC-20 Transfer logs and invoice digests compare with editable PDF wire receipts and MT103 bank traces as proof of payment.",
    },
  },
  {
    table: "blog_posts",
    slug: "enterprise-treasury-segregation-hot-wallets-vs-cold-storage",
    title: {
      from: "Corporate Crypto Treasury Design: Checkout Wallets vs. Cold Storage",
      to: "Crypto Treasury Design: Checkout Wallets vs Cold Storage",
    },
    description: {
      from: "Enterprise treasury blueprint for separating incoming Payvify checkout settlement addresses, operational AP hot wallets, and multi-sig hardware cold storage.",
      to: "A treasury blueprint that separates checkout settlement addresses, operational hot wallets and multisig hardware cold storage for crypto revenue.",
    },
  },
  {
    table: "blog_posts",
    slug: "privacy-preserving-merchant-operations-gdpr-data-minimization",
    title: {
      from: "GDPR Data Minimization in Web3 Checkout: Reduce PII Breach Liability",
      to: "GDPR Data Minimization in Web3 Checkout",
    },
    description: {
      from: "Legal-engineering analysis of GDPR Article 5(1)(c) data minimization, PCI-DSS scope reduction, ePrivacy zero-dark-pattern consent, and non-custodial checkout.",
      to: "GDPR Article 5(1)(c) data minimization, PCI-DSS scope reduction and consent without dark patterns, applied to a non-custodial crypto checkout.",
    },
  },
  {
    table: "blog_posts",
    slug: "base-vs-polygon-vs-arbitrum-vs-bnb-chain-payment-benchmarks-2026",
    title: {
      from: "Base vs. Polygon vs. Arbitrum vs. BNB Chain: 2026 Payment Benchmarks",
      to: "Base vs Polygon vs Arbitrum vs BNB Chain for Payments",
    },
    description: {
      from: "2026 engineering and liquidity benchmarks comparing Base, Polygon, Arbitrum One, and BNB Smart Chain for non-custodial USDC, USDT, and EURC merchant payments.",
      to: "2026 cost, speed and liquidity benchmarks for Base, Polygon, Arbitrum One and BNB Smart Chain for non-custodial USDC, USDT and EURC payments.",
    },
  },
  {
    table: "blog_posts",
    slug: "anatomy-of-atomic-split-smart-contracts-zero-tvl-security",
    title: {
      from: "Zero-TVL Smart Contract Architecture: Pass-Through Payment Routers",
      to: "Zero-TVL Smart Contracts: Pass-Through Payment Routers",
    },
    description: {
      from: "Smart-contract security deep dive comparing pooled merchant vault contracts against stateless Zero-TVL atomic payment routers (PayvifyRouter.sol, ReentrancyGuard, SafeERC20).",
      to: "Pooled merchant vault contracts compared with stateless zero-TVL payment routers such as PayvifyRouter.sol, with ReentrancyGuard and SafeERC20.",
    },
  },
  {
    table: "blog_posts",
    slug: "why-single-rpc-crypto-checkouts-fail-under-load",
    title: {
      from: "Why Single-RPC Crypto Checkouts Fail Under Load & Failover Fix",
      to: "Why Single-RPC Crypto Checkouts Fail Under Load",
    },
    description: {
      from: "Distributed systems analysis of EVM JSON-RPC bottlenecks (HTTP 429 rate limits, stale block heads, gateway timeouts) and multi-provider circuit-breaker failover.",
      to: "EVM JSON-RPC bottlenecks explained: HTTP 429 rate limits, stale block heads and timeouts, and how multi-provider circuit-breaker failover fixes them.",
    },
  },
  {
    table: "blog_posts",
    slug: "erc20-decimal-precision-exploits-6-vs-18-decimals-explained",
    title: {
      from: "The 6-vs-18 ERC-20 Decimal Trap: Floating-Point Checkout Bugs Explained",
      to: "The 6 vs 18 ERC-20 Decimal Trap in Crypto Checkouts",
    },
    description: {
      from: "Technical post-mortem analysis of IEEE-754 floating-point rounding bugs and 6-decimal vs. 18-decimal ERC-20 unit exploits in custom crypto checkouts—and how viem parseUnits/BigInt prevents them.",
      to: "How floating-point rounding and 6 vs 18 decimal ERC-20 units break custom crypto checkouts, and how viem parseUnits and BigInt math prevent it.",
    },
  },
  {
    table: "blog_posts",
    slug: "hmac-sha256-vs-ip-whitelisting-webhook-security-comparison",
    title: {
      from: "HMAC-SHA256 Signatures vs. IP Allowlisting for Payment Webhooks",
      to: "HMAC-SHA256 Signatures vs IP Allowlists for Webhooks",
    },
    description: {
      from: "Security engineering comparison of RFC 2104 HMAC-SHA256 raw-body signatures, constant-time timingSafeEqual verification, and idempotent order fulfillment vs. fragile IP allowlists.",
      to: "Why raw-body HMAC-SHA256 signatures with constant-time verification and idempotent fulfillment beat fragile IP allowlists for payment webhooks.",
    },
  },
  {
    table: "blog_posts",
    slug: "how-tx-hash-replay-and-chain-spoofing-attacks-work",
    title: {
      from: "Transaction Replay & Cross-Chain Spoofing Attacks on Crypto Checkouts",
      to: "Transaction Replay and Chain Spoofing on Crypto Checkouts",
    },
    description: {
      from: "Adversarial threat breakdown of cross-invoice tx_hash replay, testnet/sidechain ID spoofing, fake-ticker ERC-20 contracts, and Payvify's 6-layer verification pipeline.",
      to: "How cross-invoice transaction replay, testnet chain spoofing and fake-ticker ERC-20 tokens work, and the checks Payvify runs before a payment counts.",
    },
  },
  {
    table: "blog_posts",
    slug: "non-custodial-payments-for-b2b-saas-annual-contracts",
    title: {
      from: "Closing $10,000+ B2B SaaS Annual Contracts With 0.5% USDC Invoicing",
      to: "Closing $10,000+ B2B SaaS Contracts with USDC Invoices",
    },
    description: {
      from: "B2B SaaS unit-economics breakdown comparing $10k-$50k enterprise annual contract settlement via 0.5% non-custodial USDC/EURC vs. corporate cards and SWIFT wires.",
      to: "Unit economics of settling $10k-$50k enterprise SaaS contracts with {{fee_percent}} non-custodial USDC or EURC, compared with corporate cards and SWIFT wires.",
    },
  },
  {
    table: "blog_posts",
    slug: "gaming-digital-licenses-vpn-hosting-zero-chargeback-payments",
    title: {
      from: "Zero-Chargeback Crypto Checkout for Hosting, VPN, APIs & Licenses",
      to: "Zero-Chargeback Checkout for Hosting, VPN and API Sellers",
    },
    description: {
      from: "Why VPS hosting, VPN, AI/RPC API, and digital-license providers face 1.2%+ card dispute ratios and account closures—and how 0.5% non-custodial USDC/USDT protects revenue.",
      to: "Why hosting, VPN, API and license sellers face 1.2%+ card dispute ratios and account closures, and how {{fee_percent}} non-custodial USDC and USDT protects revenue.",
    },
  },
  {
    table: "blog_posts",
    slug: "open-source-maintainers-independent-consultants-crypto-retainers",
    title: {
      from: "Global Stablecoin Retainers for Independent Engineers & Maintainers",
      to: "Stablecoin Retainers for Independent Engineers",
    },
    description: {
      from: "How independent software engineers, security auditors, and open-source maintainers bill global B2B retainers and sponsorships at 0.5% via non-custodial USDC/EURC.",
      to: "How independent engineers, security auditors and open-source maintainers bill global retainers and sponsorships at {{fee_percent}} with non-custodial USDC or EURC.",
    },
  },
  {
    table: "blog_posts",
    slug: "self-hosted-btcpay-vs-zero-maintenance-non-custodial-routers",
    title: {
      from: "Self-Hosted Crypto Node Gateways vs. Non-Custodial EVM Routers (TCO)",
      to: "Self-Hosted Crypto Gateways vs Non-Custodial Routers",
    },
    description: {
      from: "Objective 2026 engineering Total Cost of Ownership (TCO) comparison of self-hosted full-node crypto payment servers vs. zero-maintenance non-custodial EVM smart contract routers.",
      to: "A 2026 total cost of ownership comparison of self-hosted full-node crypto payment servers and zero-maintenance non-custodial smart contract routers.",
    },
  },
  {
    table: "blog_posts",
    slug: "state-of-non-custodial-merchant-payments-2026-2027-outlook",
    title: {
      from: "State of Non-Custodial Stablecoin Payments: 2026-2027 Industry Outlook",
      to: "State of Non-Custodial Stablecoin Payments 2026-2027",
    },
    description: {
      from: "Flagship 2026-2027 industry report on non-custodial stablecoin commerce: EIP-4844 sub-cent L2 finality, USDC/USDT/EURC institutional adoption, AML hygiene, and merchant sovereignty.",
      to: "Industry outlook for non-custodial stablecoin commerce: sub-cent Layer-2 fees, USDC, USDT and EURC adoption, AML hygiene and merchant control of funds.",
    },
  },
];
