import type { LegalLocaleBundle } from "./types";

export const legalEn: LegalLocaleBundle = {
  ui: {
    effectiveDateLabel: "Effective Date",
    policyVersionLabel: "Policy Version",
    tocHeading: "Table of Contents",
    printButtonLabel: "Print / Save PDF",
    openCookieSettingsButton: "Open Cookie Preferences",
    homeBreadcrumb: "Home",
    nonCustodialBadge: "Strictly Non-Custodial Software Governance",
    relatedPoliciesHeading: "Related Legal & Governance Documents",
    termsLinkLabel: "Terms & Conditions",
    privacyLinkLabel: "GDPR Privacy Policy",
    cookiesLinkLabel: "Cookie Policy",
  },
  terms: {
    title: "Terms and Conditions of Service",
    metaTitle: "Terms & Conditions — Non-Custodial Payment Routing Agreement",
    metaDescription:
      "Comprehensive Terms and Conditions governing Payvify.io non-custodial payment routing software, PayvifyRouter smart contracts, REST APIs, and merchant obligations.",
    effectiveDateValue: "November 24, 2026",
    intro:
      "These Terms and Conditions (\"Terms\") constitute a legally binding agreement between you (whether as an individual creator, freelancer, developer, corporate merchant, or checkout visitor) and Payvify Non-Custodial Payment Systems (\"Payvify\", \"we\", \"us\", or \"our\") governing access to and use of the payvify.io software platform, REST APIs, WooCommerce integration plugins, hosted invoice interfaces, and open-source multi-chain settlement interfaces across EVM, Solana, and Bitcoin.",
    sections: [
      {
        id: "section-1",
        heading: "1. Acceptance of Terms and Eligibility",
        paragraphs: [
          "By registering a Payvify account, generating payment invoices, calling Payvify API endpoints, or interacting with any hosted checkout interface or PayvifyRouter smart contract, you acknowledge that you have read, understood, and agreed to be bound by these Terms, our Privacy Policy, and our Cookie Policy.",
          "You represent and warrant that you are at least eighteen (18) years of age (or the age of legal majority in your jurisdiction), possess full legal capacity to enter into binding contracts, and, where acting on behalf of a company or organization, hold full corporate authority to bind that entity.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Nature of the Service — Strictly Non-Custodial Software Interface",
        paragraphs: [
          "Payvify is strictly a non-custodial technical orchestration software provider, public blockchain RPC/Esplora indexer, cryptographic webhook dispatcher, and smart contract interface. Payvify is NOT a bank, credit institution, payment institution, money transmitter, virtual asset service provider (VASP) custodian, exchange, broker, or escrow agent.",
          "At zero point in any transaction lifecycle does Payvify generate, store, possess, pool, custody, control, or have the technical ability to freeze, seize, or redirect merchant or buyer funds. All cryptocurrency transfers execute directly peer-to-peer on public blockchains (Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, and Bitcoin) between the buyer's self-custodial wallet and the merchant's designated payout wallet address (either directly or via atomic on-chain split settlement).",
        ],
      },
      {
        id: "section-3",
        heading: "3. Account Registration, Cryptographic API Keys (pvf_user_), and User Security Responsibility",
        paragraphs: [
          "Merchant authentication utilizes a triple-credential security architecture requiring your chosen username, master password, and a cryptographically generated 256-bit Personal Access Key prefixed with pvf_user_. Store-level API integrations additionally utilize Merchant API Keys (pvf_live_) and Webhook HMAC Secrets (whsec_).",
          "You bear sole and exclusive responsibility for backing up and safeguarding your credentials, Personal Access Key, hardware or software wallet private keys, seed phrases, and two-factor authentication (2FA) channels. Because Payvify never stores plaintext passwords or wallet private keys, loss of your wallet seed phrase permanently prevents access to funds in that wallet, and unauthorized disclosure of your credentials is strictly your responsibility.",
        ],
        bullets: [
          "Always verify the EIP-55 checksum of every configured EVM payout wallet address across Base, Polygon, Arbitrum One, and BNB Smart Chain.",
          "Keep 2FA Wallet-Lock step-up verification enabled before modifying payout destinations.",
          "Rotate Store API Keys and Webhook Secrets immediately in the Merchant Console if you suspect server compromise.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Protocol Routing Fee ({{fee_percent}}) vs. Blockchain Gas Fees",
        paragraphs: [
          "Payvify charges $0.00 in monthly subscription or setup fees. When a payment settles via Smart Contract Router Split mode (router_split), the PayvifyRouter.sol smart contract atomically deducts the active protocol routing fee (default {{fee_percent,dp2}}, and permanently capped in immutable Solidity bytecode at MAX_FEE_BPS = 500 or 5.00%) and transfers the net balance ({{net_percent,dp2}} at default rate) directly to the merchant's wallet within the same EVM transaction.",
          "Protocol routing fees settled on-chain are final and non-refundable. Separate from Payvify's protocol routing fee, every blockchain transaction requires network gas fees paid in the chain's native token (such as ETH on Base/Arbitrum, POL on Polygon, or BNB on BNB Smart Chain) directly to decentralized network validators by the transaction sender.",
        ],
      },
      {
        id: "section-5",
        heading: "5. Irreversibility of Blockchain Transactions and No Chargebacks",
        paragraphs: [
          "Transactions confirmed on public EVM blockchains are cryptographically immutable and irreversible. Neither Payvify nor any network validator can reverse, cancel, recall, or initiate a chargeback on a confirmed stablecoin transfer.",
          "Any commercial dispute regarding product delivery, service quality, overpayments, underpayments, wrong-network transfers, or refund requests exists strictly and exclusively between the buyer and the merchant. Merchants retain sole discretion and technical control to issue voluntary refunds directly from their own wallet to a buyer's address.",
        ],
      },
      {
        id: "section-6",
        heading: "6. Merchant Responsibilities, Tax Compliance, and Prohibited Activities",
        paragraphs: [
          "Merchants are solely responsible for determining, collecting, reporting, and remitting all applicable value-added taxes (VAT), sales taxes, income taxes, accounting records, and regulatory filings arising from their commercial sales.",
          "You agree not to use Payvify software, APIs, or payment links in connection with any unlawful, deceptive, or sanctioned activity.",
        ],
        bullets: [
          "Violation of international economic sanctions lists (including OFAC, EU Consolidated Sanctions, UN, or UK HM Treasury designations).",
          "Sale of illegal narcotics, stolen data, malware, ransomware, counterfeit goods, non-consensual content, or unlawful weapons.",
          "Fraudulent investment schemes, phishing, Ponzi structures, money laundering, or terrorist financing.",
          "Attempting to spoof transaction hashes, exploit RPC endpoints, or bypass transaction replay protections.",
        ],
      },
      {
        id: "section-7",
        heading: "7. Smart Contract, RPC, and Blockchain Network Risks",
        paragraphs: [
          "You expressly acknowledge and assume the inherent technical risks of cryptographic protocols and public blockchain networks. While PayvifyRouter.sol utilizes OpenZeppelin ReentrancyGuard and SafeERC20 standards and Payvify operates a Multi-RPC Failover Pool, Payvify does not control underlying blockchain networks or stablecoin issuers.",
          "Payvify shall not be liable for losses or delays caused by blockchain reorganizations, chain forks, sequencer downtime, gas price spikes, third-party RPC outages, smart contract vulnerabilities in external token contracts, issuer blacklisting or depegging of USDC or USDT, or flaws in third-party Web3 browser wallets.",
        ],
      },
      {
        id: "section-8",
        heading: "8. API Usage, Rate Limits, Webhooks, and Fair Use",
        paragraphs: [
          "Access to Payvify REST APIs (/api/v1/invoices, /api/verify-payment) is subject to automated IP and key-based rate limits designed to protect infrastructure stability. Automated scraping, denial-of-service flooding, or abusive polling exceeding documented limits may result in temporary HTTP 429 throttling or API key suspension.",
          "Merchants integrating automated fulfillment must cryptographically verify the X-Payvify-Signature HMAC-SHA256 header and confirm status === 'paid' idempotently before releasing goods or services.",
        ],
      },
      {
        id: "section-9",
        heading: "9. Intellectual Property, Open-Source Components, and Third-Party Ad Slots",
        paragraphs: [
          "The Payvify brand, interface design, documentation, editorial research guides, and proprietary orchestration software remain the intellectual property of Payvify, subject to applicable open-source licenses governing standalone smart contract or plugin files.",
          "Certain pages on Payvify may display clearly labeled first-party announcements or third-party sponsored banners. Payvify does not endorse, guarantee, or assume liability for third-party products or services advertised in sponsored slots.",
        ],
      },
      {
        id: "section-10",
        heading: "10. Disclaimers of Warranties (\"AS IS\" / \"AS AVAILABLE\") and Limitation of Liability",
        paragraphs: [
          "THE PAYVIFY SOFTWARE, SMART CONTRACTS, APIS, AND DOCUMENTATION ARE PROVIDED STRICTLY \"AS IS\" AND \"AS AVAILABLE\" WITHOUT WARRANTIES OF ANY KIND, WHETHER EXPRESS, IMPLIED, OR STATUTORY, INCLUDING IMPLIED WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE, UNINTERRUPTED UPTIME, OR NON-INFRINGEMENT.",
          "TO THE MAXIMUM EXTENT PERMITTED BY APPLICABLE LAW, PAYVIFY AND ITS ENGINEERS SHALL NOT BE LIABLE FOR ANY INDIRECT, INCIDENTAL, CONSEQUENTIAL, SPECIAL, OR PUNITIVE DAMAGES, LOSS OF DIGITAL ASSETS, LOST PROFITS, OR DATA LOSS. IN ALL EVENTS, PAYVIFY'S AGGREGATE LIABILITY SHALL NOT EXCEED THE TOTAL PROTOCOL ROUTING FEES ACTUALLY RECEIVED BY PAYVIFY FROM YOUR ACCOUNT DURING THE THREE (3) MONTHS IMMEDIATELY PRECEDING THE CLAIM.",
        ],
      },
      {
        id: "section-11",
        heading: "11. Account Suspension, Termination, and Data Export",
        paragraphs: [
          "You may stop using Payvify at any time and export your historical invoice ledger in CSV format directly from the Merchant Dashboard. Payvify reserves the right to suspend or terminate dashboard and API access (status = banned) for accounts violating Section 6 or threatening platform security.",
          "Because Payvify is strictly non-custodial, suspension of dashboard or API software access never confiscates, locks, or impairs funds already settled into your external EVM wallet.",
        ],
      },
      {
        id: "section-12",
        heading: "12. Amendments to Terms and Contact Information",
        paragraphs: [
          "We may update these Terms periodically to reflect protocol upgrades, new supported networks, or legal requirements. When updated, we increment the Policy Version number displayed at the top of this page and update the Effective Date. Continued use of Payvify following an update constitutes acceptance of the revised Terms.",
          "For legal inquiries, compliance notices, or terms questions, contact our governance team at legal@payvify.io.",
        ],
      },
    ],
  },
  privacy: {
    title: "GDPR and ePrivacy Data Protection Policy",
    metaTitle: "Privacy Policy — GDPR Data Minimization & Cryptographic Security",
    metaDescription:
      "Comprehensive GDPR, ePrivacy, and CCPA Privacy Policy explaining Payvify's zero-custody data minimization, AES-256-GCM encryption, public blockchain notice, and user rights.",
    effectiveDateValue: "November 24, 2026",
    intro:
      "Payvify Non-Custodial Payment Systems (\"Payvify\", \"we\", \"us\") engineers payment infrastructure around cryptographic data minimization. This Privacy Policy explains how we process limited technical and account data in accordance with Regulation (EU) 2016/679 (General Data Protection Regulation — \"GDPR\"), Directive 2002/58/EC (\"ePrivacy Directive\"), and applicable global privacy laws including the CCPA/CPRA.",
    sections: [
      {
        id: "section-1",
        heading: "1. Data Controller Identity and Scope",
        paragraphs: [
          "Payvify acts as the Data Controller for account registration records, dashboard preferences, and security logs processed through payvify.io. Where merchants generate invoices containing order references or customer metadata via our API, the merchant acts as the independent Data Controller for their commercial relationship with the buyer, and Payvify processes invoice technical records solely to verify on-chain settlement and deliver signed webhooks.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Data Minimization Principle — What We Collect",
        paragraphs: [
          "We collect strictly the minimum technical fields necessary to route non-custodial invoices and secure merchant accounts:",
        ],
        bullets: [
          "Account Credentials: Chosen username, bcryptjs (cost-12) salted password hash, SHA-256 hash and AES-256-GCM ciphertext of your Personal Access Key, and optional AES-256-GCM encrypted recovery email address.",
          "Merchant & Freelancer Configuration: Public EVM (0x...), Solana (Base58), and Bitcoin (bc1... / 1... / 3...) payout wallet addresses, optional public profile bio, store names, webhook callback URLs, and AES-256-GCM encrypted Store API Keys and Webhook Secrets.",
          "Invoice & Settlement Telemetry: Order IDs, token amounts, selected blockchain network (EVM, Solana, or Bitcoin), public payer wallet address, public blockchain transaction hash or signature (tx_hash), confirmation count, and webhook HTTP delivery logs.",
          "Security & Anti-Abuse Logs: Client IP address, user-agent string (truncated), rate-limit counters, and authentication security events required to block brute-force and replay attacks.",
          "Visit Statistics: Cookie-less page-view counts (page, referring site, country, device type, browser family and campaign tags), kept for 400 days; no IP address or user-agent string is stored, and visitors are counted with a hash whose random key changes daily and is then deleted, so visits cannot be linked across days.",
        ],
      },
      {
        id: "section-3",
        heading: "3. What We NEVER Collect",
        paragraphs: [
          "By architectural design, Payvify never requests, collects, transmits, or stores:",
        ],
        bullets: [
          "Wallet private keys, mnemonic seed phrases, or keystore passwords.",
          "Custodial fiat bank account numbers, payment card numbers (PAN/CVV), or custodial crypto balances.",
          "Government identity documents, biometric selfies, or invasive KYC dossiers.",
          "Unconsented cross-site behavioral profiling or third-party QR tracking pixels on checkout pages.",
        ],
      },
      {
        id: "section-4",
        heading: "4. Public Blockchain Transparency Notice",
        paragraphs: [
          "IMPORTANT NOTICE: Cryptocurrency payments execute directly on decentralized public blockchains (Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, Bitcoin, and Base Sepolia). Wallet addresses, token transfer amounts, smart contract events (PaymentRouted), and transaction hashes or signatures broadcast to public blockchains are permanently public, replicated across thousands of independent global nodes, and cryptographically immutable.",
          "Payvify does not operate or control public blockchains and cannot modify, redact, or erase on-chain ledger data under GDPR Article 17 (\"Right to Erasure\"). Off-chain records stored in Payvify's database remain subject to our deletion and retention controls below.",
        ],
      },
      {
        id: "section-5",
        heading: "5. Legal Bases for Processing under GDPR (Article 6)",
        paragraphs: [
          "For users in the European Economic Area (EEA), United Kingdom, and Switzerland, we rely on the following strict legal bases:",
        ],
        bullets: [
          "Contractual Necessity — GDPR Art. 6(1)(b): Processing account credentials, payout wallet addresses, invoice states, and webhook dispatches necessary to provide the non-custodial gateway service you requested.",
          "Legitimate Interests — GDPR Art. 6(1)(f): Processing IP rate-limit counters, OTP challenges, transaction anti-replay checks, and sanitized security audit logs strictly necessary to safeguard accounts and prevent fraud.",
          "Explicit Consent — GDPR Art. 6(1)(a) & ePrivacy Art. 5(3): Storing optional Functional UI preferences or loading third-party Analytics & Advertising ad slots ONLY after you explicitly opt in via our Cookie Preference Center.",
        ],
      },
      {
        id: "section-6",
        heading: "6. Data Security and Cryptographic Safeguards",
        paragraphs: [
          "Payvify implements defense-in-depth technical and organizational safeguards: AES-256-GCM authenticated encryption (96-bit random IVs and 128-bit integrity tags) for all stored API keys, webhook secrets, optional emails, and custom RPC URLs; cost-12 bcrypt password hashing; HttpOnly and SameSite=Lax signed JWT session cookies; 2FA Wallet-Lock step-up verification; parameterized PostgreSQL queries over TLS; and local EIP-681, Solana Pay, and BIP-21 QR generation that never leaks buyer IP addresses to external image servers.",
        ],
      },
      {
        id: "section-7",
        heading: "7. Data Retention Periods and Deletion Policy",
        paragraphs: [
          "Account and store configurations are retained while your account remains active. Expired unpaid invoices and consumed OTP challenges may be periodically purged. Security and rate-limit logs are retained only for the duration necessary to investigate abuse and protect system integrity (typically 30 to 90 days).",
          "Upon verified account deletion request, Payvify permanently erases your account profile, encrypted email, API keys, and webhook secrets from active databases within thirty (30) days, except where minimal anonymized accounting records are required by law.",
        ],
      },
      {
        id: "section-8",
        heading: "8. Third-Party Infrastructure and Sub-Processors",
        paragraphs: [
          "Payvify minimizes external sub-processors. Encrypted application records are stored in managed PostgreSQL infrastructure protected by TLS in transit and AES-256-GCM field-level encryption at rest. To verify blockchain finality, the server queries JSON-RPC and Esplora providers across Base, Polygon, Arbitrum, BNB Chain, Solana, and Bitcoin, sending only public block/transaction queries—never merchant emails or account credentials. Support inquiries submitted via /contact may be delivered via Resend HTTPS API, and optional Telegram 2FA or operational alerts are transmitted via the Telegram Bot API to the user's configured chat ID.",
        ],
      },
      {
        id: "section-9",
        heading: "9. Your Privacy Rights under GDPR and CCPA",
        paragraphs: [
          "Depending on your jurisdiction, you hold the following enforceable rights free of charge:",
        ],
        bullets: [
          "Right of Access & Data Portability (GDPR Art. 15 & 20): Inspect your account data and export invoice ledgers in machine-readable CSV format at any time.",
          "Right to Rectification & Erasure (GDPR Art. 16 & 17): Update your bio, wallets, or email, or request erasure of off-chain personal data.",
          "Right to Restrict or Object to Processing (GDPR Art. 18 & 21): Object to processing based on legitimate interests.",
          "Right to Withdraw Consent at Any Time (GDPR Art. 7(3)): Revoke Functional or Advertising cookie consent instantly via the \"Cookie Settings\" button in the footer without affecting the lawfulness of prior processing.",
          "CCPA/CPRA Non-Sale Guarantee: Payvify does NOT sell personal information for monetary consideration. You have the right to non-discrimination when exercising privacy rights.",
          "Right to Lodge a Complaint: EEA/UK residents may lodge a complaint with their national Data Protection Authority.",
        ],
      },
      {
        id: "section-10",
        heading: "10. International Transfers, Children's Privacy, Policy Updates, and Contact",
        paragraphs: [
          "Where technical infrastructure involves cross-border data transmission outside the EEA, we rely on European Commission Standard Contractual Clauses (SCCs) and strong encryption in transit (TLS 1.3) and at rest (AES-256-GCM). Payvify services are not directed to individuals under 18 years of age, and we do not knowingly collect data from minors.",
          "Material updates to this Privacy Policy increment the Policy Version shown above. To exercise any data protection right or contact our Data Protection Officer, email privacy@payvify.io.",
        ],
      },
    ],
  },
  cookies: {
    title: "Cookie and Local Storage Policy",
    metaTitle: "Cookie Policy — ePrivacy & GDPR Storage Inventory",
    metaDescription:
      "Transparent inventory of every first-party cookie and localStorage key used by Payvify.io, including payvify_session, NEXT_LOCALE, payvify_cookie_consent, and consent-gated ad slots.",
    effectiveDateValue: "November 24, 2026",
    intro:
      "This Cookie and Local Storage Policy explains what cookies and browser storage keys Payvify.io uses, why each item exists, and how you maintain full granular control over non-essential storage in compliance with EU Directive 2002/58/EC (ePrivacy Directive) and the GDPR.",
    inventoryHeading: "Complete Cookie & Browser Storage Inventory",
    inventoryColumns: {
      name: "Cookie / Storage Key",
      storageType: "Type",
      category: "Consent Category",
      purpose: "Exact Technical Purpose",
      duration: "Retention / Expiry",
    },
    inventoryRows: [
      {
        name: "payvify_session",
        storageType: "HTTP Cookie (HttpOnly, SameSite=Lax)",
        category: "Strictly Necessary",
        purpose:
          "Stores the cryptographically signed HS256 JWT session token authenticating logged-in merchants and administrators. Inaccessible to client-side JavaScript.",
        duration: "7 days (or immediate deletion on Sign Out)",
      },
      {
        name: "NEXT_LOCALE",
        storageType: "HTTP Cookie (SameSite=Lax)",
        category: "Strictly Necessary",
        purpose:
          "Remembers the interface and legal document language explicitly selected by the user (en, ru, es, fr, de) so pages render in your chosen language.",
        duration: "365 days",
      },
      {
        name: "payvify_cookie_consent",
        storageType: "HTTP Cookie (SameSite=Lax) & localStorage",
        category: "Strictly Necessary",
        purpose:
          "Records your granular GDPR consent state (necessary, functional, analytics_ads, policy version, and ISO timestamp) so rejected categories remain blocked.",
        duration: "180 days (or until Policy Version increments)",
      },
      {
        name: "PAYVIFY_REF",
        storageType: "HTTP Cookie (SameSite=Lax, First-Party)",
        category: "Strictly Necessary / Partner Attribution",
        purpose:
          "Stores the alphanumeric partner referral code (PVF...) only when you arrive via an explicit ?ref= affiliate link so merchant signup attribution works without cross-site tracking.",
        duration: "30 days",
      },
      {
        name: "payvify_ui_prefs",
        storageType: "Browser localStorage",
        category: "Functional",
        purpose:
          "Persists non-essential workspace UI conveniences such as collapsing the dashboard Quick Start onboarding checklist. Only written if Functional cookies are accepted.",
        duration: "Persistent until cleared or revoked",
      },
      {
        name: "Consent-Gated Ad Slots (requires_consent = 1)",
        storageType: "Sandboxed Iframe / Third-Party Ad Script",
        category: "Analytics & Advertising",
        purpose:
          "Optional third-party crypto ad network placements. Strictly blocked from rendering or executing network requests unless Analytics & Advertising consent is explicitly granted.",
        duration: "Blocked by default; per ad provider if accepted",
      },
    ],
    sections: [
      {
        id: "section-1",
        heading: "1. What Are Cookies and Browser Local Storage?",
        paragraphs: [
          "Cookies are small text strings placed by a web server in your browser and sent back on subsequent requests to the same origin. Local Storage (window.localStorage) allows a web application to store key-value preferences locally inside your browser on your device without transmitting them in HTTP headers.",
        ],
      },
      {
        id: "section-2",
        heading: "2. Zero Dark Patterns and Default-Off Non-Essential Categories",
        paragraphs: [
          "Payvify enforces strict privacy-by-default engineering. On your first visit, both Functional preferences and Analytics & Advertising storage are set to OFF by default. Our consent banner presents three equal-weight choices—Accept All, Reject Non-Essential, and Customize Preferences—without deceptive colors, hidden reject links, or cookie walls blocking access to legal documentation.",
        ],
      },
      {
        id: "section-3",
        heading: "3. Technical Enforcement on Sponsored Ad Slots",
        paragraphs: [
          "First-party house announcements configured with zero tracking scripts render safely inside sanitized HTML containers without setting any cookies. Whenever an administrator flags an ad placement as requiring advertising consent (requires_consent = 1), Payvify's client consent gate prevents the iframe or script from mounting in the DOM unless your payvify_cookie_consent record contains analytics_ads: true.",
        ],
      },
      {
        id: "section-4",
        heading: "4. How to Modify or Withdraw Your Consent at Any Time",
        paragraphs: [
          "You can inspect, change, or withdraw your cookie consent at any moment with one click by pressing the permanent \"Cookie Settings\" button in the global website footer, or by clicking \"Open Cookie Preferences\" at the top of this page. Withdrawing consent immediately updates payvify_cookie_consent, removes optional payvify_ui_prefs storage, and unmounts any consent-gated ad slots.",
          "You may also delete cookies directly through your browser's privacy settings (Chrome, Firefox, Safari, Brave, or Edge). Note that clearing payvify_session will sign you out of the Merchant Console.",
        ],
      },
    ],
  },
};
