/**
 * The /compare/[slug] pages. Values the super admin sets are written as
 * settings tokens (settings-text.ts): the fee ({{fee_percent}},
 * {{fee_percent,dp2}}, {{net_percent}}), amounts derived from it
 * ({{fee_of:25000}}, ${{net_units:5}}) and the pairs on ({{rail_count}}). The
 * page and its metadata replace them with the current values; rendered at
 * WRITTEN_SETTINGS_TEXT_VALUES the text is the text as it was written.
 * The "$50,000/month" savings answer stays literal as a whole: its yearly
 * saving ($16,200) is card cost minus the fee, which no token states.
 */
export interface ComparisonRowItem {
  criterion: string;
  optionAValue: string;
  optionBValue: string;
  advantage: "payvify" | "alternative" | "neutral";
}

export interface ComparisonPageEntry {
  slug:
    | "non-custodial-vs-custodial"
    | "crypto-vs-cards-and-wires"
    | "payvify-vs-traditional-gateways";
  badge: string;
  heroTitle: string;
  metaTitle: string;
  metaDescription: string;
  heroSubtitle: string;
  columnALabel: string;
  columnBLabel: string;
  rows: ComparisonRowItem[];
  whenToChoosePayvify: {
    heading: string;
    points: string[];
  };
  whenToChooseAlternative: {
    heading: string;
    points: string[];
  };
  faqs: Array<{
    question: string;
    answer: string;
  }>;
}

export const COMPARE_PAGES_DATA: Record<
  ComparisonPageEntry["slug"],
  ComparisonPageEntry
> = {
  "non-custodial-vs-custodial": {
    slug: "non-custodial-vs-custodial",
    badge: "Architectural Security & Custody Comparison",
    heroTitle:
      "Non-Custodial vs. Custodial Crypto Payment Gateways (2026 Architecture Matrix)",
    metaTitle:
      "Non-Custodial vs Custodial Crypto Payment Gateways | Full Technical Comparison",
    metaDescription:
      "Objective 13-point engineering comparison of non-custodial smart contract payment routers (Payvify) vs. custodial hot-wallet crypto gateways.",
    heroSubtitle:
      "Not all crypto payment processors work the same way. Custodial processors collect customer funds into pooled third-party wallets before allowing withdrawals; Payvify routes {{net_percent}} atomically into your own wallet inside the buyer's transaction.",
    columnALabel: "Payvify (Non-Custodial Router)",
    columnBLabel: "Custodial Crypto Gateways",
    rows: [
      {
        criterion: "Private Key & Fund Control",
        optionAValue: "100% Merchant Self-Custody (Hardware / Safe Multisig)",
        optionBValue: "Gateway holds pooled omnibus hot-wallet keys",
        advantage: "payvify",
      },
      {
        criterion: "Merchant Signup & KYB Delay",
        optionAValue: "< 60 seconds (No-KYC / No-KYB software setup)",
        optionBValue: "3 to 14 days manual KYB corporate document review",
        advantage: "payvify",
      },
      {
        criterion: "Counterparty Insolvency / Hack Risk",
        optionAValue: "$0.00 balance held in PayvifyRouter.sol between blocks",
        optionBValue: "Full exposure until manual withdrawal completes",
        advantage: "payvify",
      },
      {
        criterion: "Transaction Processing Fee",
        optionAValue: "{{fee_percent,dp2}} flat atomic split ($0 monthly)",
        optionBValue: "0.80% – 1.50% + withdrawal network sweep fees",
        advantage: "payvify",
      },
      {
        criterion: "Minimum Withdrawal Threshold",
        optionAValue: "None ($0.00 — every invoice settles immediately)",
        optionBValue: "Typically $50 – $250 minimum balance before payout",
        advantage: "payvify",
      },
      {
        criterion: "Settlement Speed to Your Wallet",
        optionAValue: "~0.4s Solana / ~2s EVM L2 / Direct Bitcoin UTXO",
        optionBValue: "Hours to days depending on withdrawal batching",
        advantage: "payvify",
      },
      {
        criterion: "Account Freeze / Reserve Exposure",
        optionAValue: "None — settled funds never sit on Payvify",
        optionBValue: "Subject to sudden compliance holds & withdrawal locks",
        advantage: "payvify",
      },
      {
        criterion: "Maximum Fee Ceiling Guarantee",
        optionAValue: "Hardcoded MAX_FEE_BPS = 500 (5.00%) in Solidity",
        optionBValue: "Mutable SaaS pricing terms at provider discretion",
        advantage: "payvify",
      },
      {
        criterion: "AML & Sanctions Hygiene",
        optionAValue: "Automated real-time EVM, Solana & Bitcoin AML screening",
        optionBValue: "Opaque post-deposit blacklisting & frozen balances",
        advantage: "payvify",
      },
      {
        criterion: "Built-In Auto-Fiat Bank Off-Ramp",
        optionAValue: "Settles USDC/USDT on-chain (off-ramp at will)",
        optionBValue: "Often bundles automatic SEPA/ACH bank conversion",
        advantage: "alternative",
      },
      {
        criterion: "Webhook Cryptographic Integrity",
        optionAValue: "Constant-time HMAC-SHA256 + 1-click replay log",
        optionBValue: "Standard signed webhooks",
        advantage: "neutral",
      },
      {
        criterion: "RPC Infrastructure Resilience",
        optionAValue: "Multi-RPC failover pool with HTTP 429 circuit breakers",
        optionBValue: "Internal node infrastructure",
        advantage: "neutral",
      },
      {
        criterion: "Identity Document Breach Risk",
        optionAValue: "Zero passports or bank statements stored",
        optionBValue: "Centralized KYB document repository",
        advantage: "payvify",
      },
    ],
    whenToChoosePayvify: {
      heading: "When Payvify Non-Custodial Routing Is the Right Fit",
      points: [
        "You want immediate 60-second onboarding with zero custodial freeze risk and direct settlement into your own Ledger or Safe multisig.",
        "You hold, pay contractors/suppliers in, or off-ramp USDC/USDT on your own schedule rather than paying 1.5%+ per-order custodial conversion spreads.",
        "You run SaaS, WooCommerce, digital products, or global freelance consulting and want predictable {{fee_percent}} routing with zero rolling reserves.",
      ],
    },
    whenToChooseAlternative: {
      heading: "When a Custodial Off-Ramp Gateway May Make Sense",
      points: [
        "Your corporate accounting policy strictly forbids holding even 1:1 regulated USDC on a company balance sheet for a single hour and mandates automatic daily ACH/SEPA bank wires.",
        "You accept weeks of KYB underwriting and 1%–2% custodial conversion fees in exchange for delegated fiat bank settlement.",
      ],
    },
    faqs: [
      {
        question: "If Payvify is non-custodial, how is the {{fee_percent}} protocol fee collected?",
        answer:
          "In Smart Contract Router Mode, PayvifyRouter.sol splits the payment atomically inside the buyer's transaction: {{net_percent}} goes straight to your wallet and {{fee_percent}} goes to the protocol treasury in the same block.",
      },
      {
        question: "What happens to my past revenue if Payvify's web dashboard goes offline?",
        answer:
          "100% of your settled funds are already inside your own EVM wallet on Base, Polygon, Arbitrum, or BNB Chain—completely independent of Payvify's servers.",
      },
      {
        question: "Can I off-ramp USDC received via Payvify to my bank account later?",
        answer:
          "Yes. Because canonical native USDC and USDT sit in your own wallet, you can transfer any portion whenever you choose to Circle Mint, Coinbase, Kraken, or local off-ramps—usually at 0%–0.1% institutional rates.",
      },
      {
        question: "Does non-custodial mean zero AML protection?",
        answer:
          "No. Payvify screens wallet addresses against public sanctions and exploit registries in real time while preserving merchant self-custody.",
      },
    ],
  },
  "crypto-vs-cards-and-wires": {
    slug: "crypto-vs-cards-and-wires",
    badge: "Global Payment Rail Economics & Finality Analysis",
    heroTitle:
      "Layer-2 Stablecoins vs. Credit Cards & International SWIFT Wires",
    metaTitle:
      "Stablecoin Payments vs Credit Cards & SWIFT Wires | Cost & Speed Comparison",
    metaDescription:
      "Data-backed comparison of {{fee_percent}} Layer-2 USDC/USDT settlement against 2.9% + $0.30 credit card networks and 4.5% cross-border SWIFT bank wires.",
    heroSubtitle:
      "Legacy card rails were designed in the 1960s and correspondent SWIFT wires close every weekend. Compare unit economics, settlement finality, chargeback exposure, and cross-border reach across modern Layer-2 stablecoins, cards, and wires.",
    columnALabel: "Layer-2 USDC/USDT via Payvify",
    columnBLabel: "Cards (2.9%+$0.30) & SWIFT (~4.5%)",
    rows: [
      {
        criterion: "Percentage Processing Fee",
        optionAValue: "{{fee_percent,dp2}} flat protocol routing",
        optionBValue: "2.9%–3.9% (Cards) / 1.5%–4.5% FX (Wires)",
        advantage: "payvify",
      },
      {
        criterion: "Fixed Per-Transaction Fee",
        optionAValue: "$0.00 fixed fee (+ <$0.01 buyer L2 gas)",
        optionBValue: "$0.30 per card swipe / $25–$50 per SWIFT wire",
        advantage: "payvify",
      },
      {
        criterion: "Settlement Time to Usable Cash/Stablecoin",
        optionAValue: "Seconds, any day of the week",
        optionBValue: "T+2 to T+7 business days (closed weekends/holidays)",
        advantage: "payvify",
      },
      {
        criterion: "Chargebacks & Dispute Penalties",
        optionAValue: "Zero chargebacks ($0 dispute fees)",
        optionBValue: "$15–$25 fee per dispute + lost merchandise",
        advantage: "payvify",
      },
      {
        criterion: "Rolling Reserves on High-Growth Stores",
        optionAValue: "0% reserve — {{net_percent}} settles immediately",
        optionBValue: "5%–15% held for 90–180 days on digital/global stores",
        advantage: "payvify",
      },
      {
        criterion: "Cross-Border False Decline Rate",
        optionAValue: "0% issuer decline — any valid wallet signs & pays",
        optionBValue: "12%–30% false fraud blocks on international cards",
        advantage: "payvify",
      },
      {
        criterion: "Foreign Exchange (FX) Markup",
        optionAValue: "0.00% — global 1:1 USD/EUR stablecoin settlement",
        optionBValue: "1.5%–3.0% hidden bank/processor conversion spread",
        advantage: "payvify",
      },
      {
        criterion: "Micro-Transaction Viability ($2 – $10)",
        optionAValue: "{{net_percent}} net retained (${{net_units:5}} on $5.00 order)",
        optionBValue: "Eroded by $0.30 fixed fee ($4.55 on $5.00 order)",
        advantage: "payvify",
      },
      {
        criterion: "High-Ticket B2B Viability ($25,000+)",
        optionAValue: "{{fee_of:25000}} flat fee, 2-second settlement, no wire cap",
        optionBValue: "$725+ card fee or 4-day SWIFT compliance queue",
        advantage: "payvify",
      },
      {
        criterion: "Mainstream Non-Crypto Consumer Familiarity",
        optionAValue: "Requires buyer Web3 wallet or exchange USDT/USDC",
        optionBValue: "Universal consumer credit/debit card familiarity",
        advantage: "alternative",
      },
      {
        criterion: "Consumer Credit / Buy-Now-Pay-Later",
        optionAValue: "100% funded balance settlement (zero credit risk)",
        optionBValue: "Supports revolving credit lines & installments",
        advantage: "alternative",
      },
      {
        criterion: "Public Cryptographic Receipt Verification",
        optionAValue: "Immutable public block explorer tx hash",
        optionBValue: "Private bank MT103 or processor dashboard ID",
        advantage: "payvify",
      },
    ],
    whenToChoosePayvify: {
      heading: "Where Layer-2 Stablecoins Decisively Outperform Cards & Wires",
      points: [
        "Cross-border B2B retainers, international SaaS, digital goods, and global freelance services where cards reject buyers or charge ~4%.",
        "Offering Payvify alongside your existing card checkout (e.g., on WooCommerce or SaaS billing) to capture crypto-preferred buyers and eliminate chargebacks.",
        "High-margin protection: shifting even 30% of volume from 2.9%+$0.30 cards to {{fee_percent}} USDC adds thousands straight to net profit.",
      ],
    },
    whenToChooseAlternative: {
      heading: "Where Traditional Card Rails Remain Essential",
      points: [
        "Local domestic consumer retail where everyday shoppers rely on credit card rewards or installment financing and do not yet hold USDC/USDT.",
        "Most merchants run a hybrid stack: cards for domestic credit shoppers + Payvify for global, B2B, digital, and crypto-native orders.",
      ],
    },
    faqs: [
      {
        question: "Can I run Payvify alongside Stripe or PayPal on the same store?",
        answer:
          "Yes—and that is the most common enterprise setup. On WooCommerce or custom SaaS checkouts, Payvify sits cleanly as an additional 'Pay with USDC / USDT (Instant, Zero FX)' option.",
      },
      {
        question: "How much does a merchant save on $50,000/month switching from cards to Payvify?",
        answer:
          // Both costs follow the fee setting; the saving is their difference,
          // which no token states, so it is not written out.
          "At $50,000/month ($100 average order), a 2.9% + $0.30 card processor costs $1,600/month ($19,200/year), whereas Payvify at {{fee_percent}} costs {{fee_of:50000}}/month ({{fee_of:600000}}/year), before counting prevented chargebacks.",
      },
      {
        question: "Why are Layer-2 stablecoin fees under $0.01 when Ethereum used to cost $10?",
        answer:
          "Modern Ethereum Layer-2 rollups (Base and Arbitrum One) compress thousands of transactions using EIP-4844 blob data, bringing ERC-20 gas below half a cent while inheriting Ethereum's security.",
      },
      {
        question: "Do international stablecoin payments settle on weekends?",
        answer:
          "Yes. Blockchain networks operate 24/7/365 without banking cut-off hours or holiday delays.",
      },
    ],
  },
  "payvify-vs-traditional-gateways": {
    slug: "payvify-vs-traditional-gateways",
    badge: "Platform Evaluation & Developer DX Matrix",
    heroTitle:
      "Payvify vs. Legacy & Hosted Payment Gateways — Complete Buyer's Guide",
    metaTitle:
      "Payvify vs Traditional Payment Gateways | Fees, Custody, API & UX Matrix",
    metaDescription:
      "Compare Payvify's Dual-Mode (Freelancer + Developer) {{fee_percent}} non-custodial gateway against legacy custodial and hosted crypto payment processors.",
    heroSubtitle:
      "Evaluate Payvify across developer ergonomics, no-code freelancer tooling, smart contract fee guarantees, multi-RPC reliability, and GDPR/AML governance.",
    columnALabel: "Payvify Carbon Platform",
    columnBLabel: "Traditional Hosted Gateways",
    rows: [
      {
        criterion: "Dual Workspace Modes (1-Click Switch)",
        optionAValue: "Freelancer (No-Code + /@username) & Developer API Suite",
        optionBValue: "Separate tools for invoicing vs. developer APIs",
        advantage: "payvify",
      },
      {
        criterion: "Custody Architecture",
        optionAValue: "100% Non-Custodial (EVM Router + Solana Atomic + BTC UTXO)",
        optionBValue: "Custodial balance ledger with delayed sweeps",
        advantage: "payvify",
      },
      {
        criterion: "Protocol Fee & Smart Contract Cap",
        optionAValue: "{{fee_percent,dp2}} active fee · Hardcoded 5.00% Solidity ceiling",
        optionBValue: "1.0% – 2.9% + mutable platform pricing",
        advantage: "payvify",
      },
      {
        criterion: "Onboarding Requirements",
        optionAValue: "No KYC / No KYB — live in 60 seconds",
        optionBValue: "Corporate KYB review & regional restrictions",
        advantage: "payvify",
      },
      {
        criterion: "AML & Sanctions Screening",
        optionAValue: "Real-time EVM, Solana Base58 & Bitcoin AML screening",
        optionBValue: "Post-deposit account holds & opaque freezes",
        advantage: "payvify",
      },
      {
        criterion: "RPC & Esplora Uptime Engineering",
        optionAValue: "Encrypted Multi-RPC / Esplora pool + circuit-breaker failover",
        optionBValue: "Single-provider RPC bottleneck risk",
        advantage: "payvify",
      },
      {
        criterion: "Credential & Wallet Security",
        optionAValue: "Triple-credential login + AES-256-GCM + 2FA Wallet Locks",
        optionBValue: "Email/password login",
        advantage: "payvify",
      },
      {
        criterion: "WooCommerce Integration",
        optionAValue: "Free plugin with no dependencies, for USD and EUR stores, all {{rail_count}} coin pairs",
        optionBValue: "Heavy third-party marketplace extensions",
        advantage: "payvify",
      },
      {
        criterion: "Testing Before Launch",
        optionAValue: "No testnet: a real $1 payment plus signed test webhooks from the dashboard",
        optionBValue: "Often a separate test account that moves no real money",
        advantage: "neutral",
      },
      {
        criterion: "Multilingual UX & Legal Transparency",
        optionAValue: "5 languages (EN, RU, ES, FR, DE) + GDPR consent engine",
        optionBValue: "English-only legal docs & third-party trackers",
        advantage: "payvify",
      },
      {
        criterion: "Fiat Card Acquiring (Visa/Mastercard)",
        optionAValue: "Focused 100% on non-custodial Web3 stablecoin rails",
        optionBValue: "Available on traditional fiat processors",
        advantage: "alternative",
      },
      {
        criterion: "Monthly SaaS Subscription Cost",
        optionAValue: "$0.00 / month — pure pay-as-you-settle",
        optionBValue: "$0 – $99/month for advanced webhook/team tiers",
        advantage: "payvify",
      },
    ],
    whenToChoosePayvify: {
      heading: "Why Teams Consolidate Crypto Checkout on Payvify",
      points: [
        "One unified account powers public /@username tipping, PDF QR invoices, WooCommerce stores, and custom REST API v1 microservices.",
        "Cryptographic guarantees at every layer: non-upgradeable Solidity router, AES-256-GCM secret storage, 2FA wallet locks, and constant-time HMAC webhooks.",
        "Transparent public /status telemetry, no third-party tracking cookies by default, and instant CSV accounting exports.",
      ],
    },
    whenToChooseAlternative: {
      heading: "When You Should Pair Payvify With Another Provider",
      points: [
        "If you also need Visa, Mastercard, Apple Pay, or Klarna acquiring, keep your fiat processor for card buyers and add Payvify alongside it for zero-chargeback {{fee_percent}} global stablecoin checkout.",
      ],
    },
    faqs: [
      {
        question: "Are there any setup fees, monthly minimums, or API seat charges on Payvify?",
        answer:
          "None. Every merchant gets both Freelancer Mode and Developer Mode (up to 20 stores per account), REST API v1, webhooks, and the store plugins for $0/month—paying only {{fee_percent}} on settled invoices.",
      },
      {
        question: "How quickly can a developer verify the entire Payvify API flow?",
        answer:
          "In a few minutes, and for a few cents: payvify.io has no testnet. Register, create a $1 invoice with POST /api/v1/invoices, pay it yourself in USDC on Base or Solana, and watch the signed HMAC-SHA256 webhook arrive in your delivery log. Send test webhook in Dashboard > Developers checks your handler without paying.",
      },
      {
        question: "Does Payvify lock merchants into proprietary smart contracts?",
        answer:
          "No. Payments go straight to your own addresses: PayvifyRouter only splits a stablecoin payment inside the customer's transaction and never takes custody of it, and Bitcoin, Litecoin, Dogecoin, TRON and native coins use no contract at all. You can stop using Payvify at any time without moving any funds.",
      },
      {
        question: "Where can our security team audit Payvify's architecture?",
        answer:
          "Visit /security for our threat model and responsible disclosure policy, /no-kyc-compliance for our AML screening architecture, and /status for live Multi-RPC pool telemetry.",
      },
    ],
  },
};

export const COMPARE_PAGES_LIST = Object.values(COMPARE_PAGES_DATA);
