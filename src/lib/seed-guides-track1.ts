import type {
  GuideDifficultyLevel,
  GuideLearningTrack,
  GuideRelatedLink,
  GuideStepItem,
} from "./db";
import type { CitationSourceItem, FaqSchemaItem } from "./schema";

export interface SeedGuideDefinition {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  meta_title: string;
  meta_description: string;
  difficulty_level: GuideDifficultyLevel;
  learning_track: GuideLearningTrack;
  track_order: number;
  estimated_minutes: number;
  prerequisites: string[];
  key_takeaways: string[];
  intro_markdown: string;
  steps: GuideStepItem[];
  deep_dive_markdown: string;
  faqs: FaqSchemaItem[];
  sources: CitationSourceItem[];
  related_links: GuideRelatedLink[];
  author_name: string;
  author_role: string;
  reviewer_name: string;
  reviewer_role: string;
  last_reviewed_at: string;
}

export const SEED_GUIDES_TRACK_1: SeedGuideDefinition[] = [
  {
    id: "gde_t1_01_wallet_setup",
    slug: "what-is-non-custodial-wallet-setup-guide",
    title:
      "How to Set Up Your First Non-Custodial Crypto Wallet (Complete Beginner Guide)",
    subtitle:
      "Master the difference between your public 0x address, private key, and 12-word recovery phrase, and configure a clean EVM wallet ready for Base, Polygon, Arbitrum, and BNB Smart Chain.",
    meta_title:
      "How to Set Up a Non-Custodial Crypto Wallet (0x EVM Beginner Guide)",
    meta_description:
      "Step-by-step beginner handbook to setting up a non-custodial EVM wallet (Rabby or MetaMask), securing your 12-word recovery phrase offline, and verifying your 0x payout address.",
    difficulty_level: "beginner",
    learning_track: "fundamentals",
    track_order: 1,
    estimated_minutes: 10,
    prerequisites: [
      "A desktop browser (Chrome, Brave, or Edge) or modern smartphone running iOS or Android",
      "Two clean sheets of physical archival paper and a ballpoint pen for offline recovery backup",
      "Ten uninterrupted minutes in a private environment away from cameras or screen-sharing software",
    ],
    key_takeaways: [
      "A non-custodial EVM wallet never stores your money inside the browser extension itself—your stablecoins live on public blockchains, and the wallet holds the cryptographic private key that authorizes outgoing transfers.",
      "Your 42-character public 0x address is completely safe to share with clients and configure inside Payvify, whereas your 12-word or 24-word Secret Recovery Phrase must never be typed into any website, support chat, or cloud note.",
      "One single EVM 0x address automatically works identically across Base Mainnet, Polygon, Arbitrum One, BNB Smart Chain, and Base Sepolia because all five networks share Ethereum secp256k1 key derivation.",
      "Merchants processing more than $2,500 in cumulative revenue should graduate from a browser hot wallet to a dedicated hardware signer (Ledger or Trezor) or Safe multisig vault.",
    ],
    intro_markdown: `A **non-custodial crypto wallet** is self-sovereign cryptographic software that generates and stores your own private keys locally on your device, giving you—and nobody else—100% mathematical control over your funds. Unlike an account on a centralized exchange (such as Coinbase.com, Binance, or Kraken) or a legacy fintech balance (such as PayPal or Wise), a non-custodial wallet has no bank intermediary, no account-freeze switch, and no withdrawal approval queue.

When you accept [USDC](/accept/usdc) or [USDT](/accept/usdt) through [Payvify's non-custodial architecture](/no-kyc-compliance), customer payments never sit on Payvify's servers. Instead, they settle straight into your own wallet address within roughly 2 seconds. Understanding the three foundational components of an Ethereum Virtual Machine (EVM) wallet—documented in our [Crypto Payments Glossary](/glossary)—eliminates 99% of beginner mistakes before you process a single dollar:

- **Public Payout Address (\`0x...\`):** Think of this 42-character hexadecimal identifier (for example, \`0x71C7656EC7ab88b098defB751B7401B5f6d8976F\`) as your international IBAN or bank routing number. Anyone who knows your \`0x\` address can send you USDC or view public block-explorer receipts, **nobody** can withdraw or move funds using your \`0x\` address alone.
- **Private Key (256-bit Secret Integer):** The mathematical signature key paired to a single \`0x\` address. Your wallet software encrypts this locally with a device password and uses it only when *you* click "Confirm" to send funds out.
- **Secret Recovery Phrase (BIP-39 12 or 24 Words):** The master human-readable backup that deterministically regenerates all of your private keys if your laptop or phone is lost, stolen, or damaged. Whoever possesses these 12 or 24 words owns the wallet unconditionally.`,
    steps: [
      {
        step_number: 1,
        title: "Download Official Open-Source EVM Wallet Software Only From Verified Sources",
        body_markdown: `Select a reputable, audited EVM-compatible wallet. For desktop merchants and freelancers, **Rabby Wallet** (built by DeBank with built-in transaction simulation) and **MetaMask** are industry standards; for mobile-first users, **Coinbase Wallet** (the self-custody app, distinct from the Coinbase exchange app) or **Trust Wallet** work seamlessly.

Navigate directly to the official project domain or verify the publisher badge and review count inside the Chrome Web Store before installing. Never click sponsored search-engine ads when downloading wallet extensions, as lookalike phishing domains frequently impersonate wallet installers.`,
        verification:
          "Confirm the browser extension icon appears in your toolbar and that no website asked you to download an executable (.exe or .dmg) installer for a browser extension.",
      },
      {
        step_number: 2,
        title: "Create a New Wallet and Set a Local Device Encryption Password",
        body_markdown: `Open the wallet extension and choose **Create a new wallet**. You will first be prompted to create a local unlock password (use at least 14 characters). Understand what this password does and does not do: it encrypts your wallet vault file *on this specific computer* so someone walking past your desk cannot send transactions.

If you wipe your hard drive or switch laptops, this local password alone **cannot** recover your wallet—only your 12-word Secret Recovery Phrase in Step 3 can restore your funds on a new device.`,
        verification:
          "Lock the extension manually using its menu icon and unlock it once with your new local password to verify keyboard layout accuracy.",
      },
      {
        step_number: 3,
        title: "Write Your 12-Word Secret Recovery Phrase on Two Offline Paper Copies",
        body_markdown: `When the wallet reveals your **12-word BIP-39 Secret Recovery Phrase**, write every word in exact numbered order (\`#1\` through \`#12\`) with clear spelling on two separate physical cards. Store Copy A in a locked home safe or fireproof envelope and Copy B in a separate secure physical location.

**Strict Operational Prohibitions:** Never take a smartphone photo of your seed words, never paste them into Apple Notes, Google Docs, Notion, iCloud, LastPass/1Password, Telegram Saved Messages, or email drafts. Malware and cloud-sync breaches scan specifically for 12-word BIP-39 English word lists.`,
        verification:
          "Complete the wallet's interactive word-order confirmation quiz using only your handwritten paper sheet—without looking at any digital note.",
      },
      {
        step_number: 4,
        title: "Copy Your Public 0x Address and Verify Multi-Chain EVM Compatibility",
        body_markdown: `Once inside your wallet dashboard, click the copy button beside your account header to copy your full 42-character address starting with \`0x\`. Notice a powerful property of EVM cryptography: **your address on [Base Mainnet](/networks/base), [Polygon](/networks/polygon), [Arbitrum One](/networks/arbitrum), and [BNB Smart Chain](/networks/bnb-chain) is the exact same \`0x...\` string.**

Modern wallets like Rabby automatically display incoming USDC and USDT across all four chains under one unified view. In MetaMask, switching the top network selector between Base, Polygon, Arbitrum, and BNB Chain reveals your balances on each respective network under that identical \`0x\` address.`,
        verification:
          "Paste your address into a plain text editor and verify it starts with 0x, contains exactly 42 characters, and uses only numbers 0-9 and letters a-f / A-F.",
      },
      {
        step_number: 5,
        title: "Perform a Zero-Cost Public Explorer Lookup Before Linking to Payvify",
        body_markdown: `Open a public blockchain explorer such as \`https://basescan.org\` or \`https://arbiscan.io\` and paste your \`0x\` address into the search bar. Even before your wallet has ever executed a single transaction, the explorer will display a valid account page showing \`$0.00\` balance and \`0\` transactions.

This confirms your address checksum is valid and ready to paste into the **Default EVM Payout Wallet** field when registering your Payvify account at \`/register\`—requiring zero private key connection or wallet signature just to receive money.`,
        verification:
          "Basescan displays your checksummed 0x address header cleanly with zero 'Invalid Address Format' errors.",
      },
    ],
    deep_dive_markdown: `## Choosing the Right Wallet Tier as Your Payment Volume Scales

While a free desktop or mobile hot wallet is ideal for testing [Base Sepolia](/docs) and collecting your first \$500 to \$2,500 in client invoices, growing businesses should match their custody tier to their treasury balance. Because Payvify lets you update per-chain payout addresses inside \`/dashboard\` (protected by 2FA Wallet-Lock OTP), you can start with a hot wallet today and point payouts to a cold hardware wallet or multisig vault tomorrow without changing your integration code.

| Custody Tier | Private Key Location | Typical Cost | Recommended Monthly Volume | Primary Security Advantage |
| :--- | :--- | :--- | :--- | :--- |
| **Browser / Mobile Hot Wallet** (Rabby, MetaMask) | Encrypted on internet-connected PC or phone | \$0 (Free) | \$0 – \$2,500 / mo | Instant setup in 3 minutes; ideal for testing and small links |
| **Dedicated Mobile Vault** (iOS Secure Enclave) | Isolated phone used solely for treasury signing | \$0 (Existing iOS/Android) | \$2,500 – \$15,000 / mo | Immune to desktop browser extension malware and phishing tabs |
| **Hardware Cold Wallet** (Trezor Safe 3, Ledger Nano) | Dedicated air-gapped secure element chip | \$79 – \$179 one-time | \$15,000 – \$100,000 / mo | Private key never touches PC RAM; physical button press required |
| **Safe Multisig Treasury** (2-of-3 Hardware Signers) | Smart contract requiring M-of-N approvals | Network gas (<\$0.02 on L2) | \$100,000+ / mo | Eliminates single-person key loss, theft, or insider compromise |

### Golden Rule of Non-Custodial Receiving
Receiving money in crypto **never** requires signing an on-chain approval or entering seed words. When you configure Payvify, you paste *only* your public \`0x\` destination string. Read our [Cryptographic Security Architecture](/security) and [Guide #5 on Merchant Anti-Phishing](/guides/treasury-wallet-security-anti-phishing-handbook) to harden your treasury operations further.

### Step-by-Step Recovery Drill Before Accepting High-Value Invoices
Before routing \$5,000+ in business settlements into a brand-new wallet, elite treasury operators perform a **Zero-Dollar Recovery Drill**:
1. Record your new wallet's \`0x\` address (for example, ending in \`...8976F\`).
2. Open a separate browser profile (or a secondary mobile phone), install the wallet app fresh, and select **Import Existing Wallet Using Secret Recovery Phrase**.
3. Type your 12 handwritten paper words in order and verify that the imported account regenerates the **exact same \`0x...8976F\` address**.
4. Wipe the temporary secondary profile once verified. Completing this 3-minute check proves with 100% certainty that your handwriting is legible, every word belongs to the official 2,048-word BIP-39 dictionary, and your business can recover its treasury from any hardware failure in minutes.`,
    faqs: [
      {
        question: "What happens if I lose my laptop or uninstall the wallet browser extension?",
        answer:
          "Your funds remain 100% safe on the blockchain. Install any BIP-39 compatible EVM wallet on a new device, choose 'Import Existing Wallet', enter your handwritten 12-word Secret Recovery Phrase, and your exact 0x address and all USDC/USDT balances across Base, Polygon, Arbitrum, and BNB Chain reappear immediately.",
      },
      {
        question: "Can I use my centralized exchange deposit address (like Binance or Coinbase) as my Payvify payout wallet?",
        answer:
          "While Direct P2P transfers to an exchange ERC-20 deposit address can technically arrive, we strongly recommend using your own self-custody wallet first. Exchanges occasionally rotate deposit contracts, enforce minimum deposit thresholds, or pause smart-contract internal transfers without warning, whereas your own non-custodial 0x wallet accepts atomic PayvifyRouter splits unconditionally.",
      },
      {
        question: "Do I need ETH or gas tokens in my wallet just to receive USDC payments?",
        answer:
          "No. Receiving incoming USDC or USDT into your 0x address requires zero gas balance in your merchant wallet because the buyer pays the sub-cent network fee (<$0.01) at checkout. You only need ~$0.50 of ETH (on Base/Arbitrum), POL (on Polygon), or BNB (on BSC) later when you want to send or off-ramp those stablecoins elsewhere.",
      },
      {
        question: "Will Payvify support staff ever ask for my 12-word recovery phrase or private key?",
        answer:
          "Never under any circumstance. Payvify only ever needs your public 0x payout address and, for support inquiries on /contact, your public invoice ID or transaction hash.",
      },
      {
        question: "Why do uppercase and lowercase letters change inside my 0x address?",
        answer:
          "Ethereum uses EIP-55 mixed-case checksum encoding, where specific letters a-f are capitalized based on a Keccak-256 hash of the address to catch typos. EVM addresses are case-insensitive on-chain, and Payvify automatically normalizes and checksum-verifies every wallet you save.",
      },
    ],
    sources: [
      {
        label: "Bitcoin BIP-39 Specification — Mnemonic Code for Generating Deterministic Keys",
        url: "https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki",
      },
      {
        label: "Ethereum EIP-55 — Mixed-Case Checksum Address Encoding",
        url: "https://eips.ethereum.org/EIPS/eip-55",
      },
      {
        label: "Ethereum.org Official Documentation — Non-Custodial Crypto Wallets",
        url: "https://ethereum.org/en/wallets/",
      },
    ],
    related_links: [
      { label: "Crypto Payments Glossary (25 Terms)", href: "/glossary" },
      { label: "No-KYC & AML Architecture", href: "/no-kyc-compliance" },
      { label: "Accept USDC With {{fee_percent}} Fee", href: "/accept/usdc" },
      { label: "Security Architecture", href: "/security" },
    ],
    author_name: "Marcus Vance",
    author_role: "Principal Web3 Security Architect at Payvify",
    reviewer_name: "Elena Rostova",
    reviewer_role: "Lead Smart Contract Auditor at Payvify",
    last_reviewed_at: "2026-11-24T10:00:00.000Z",
  },
  {
    id: "gde_t1_02_stablecoins",
    slug: "understanding-stablecoins-usdc-usdt-eurc",
    title:
      "How Stablecoins Work for Business Payments: USDC, USDT, and EURC Explained",
    subtitle:
      "Why modern merchants price and settle in 1:1 fiat-backed digital dollars and euros—eliminating Bitcoin/ETH price swings while retaining 2-second blockchain finality.",
    meta_title:
      "USDC vs USDT vs EURC for Business Payments | Merchant Stablecoin Guide",
    meta_description:
      "Compare Circle USDC, Tether USDT, and Euro Coin (EURC) for business invoicing and e-commerce: 1:1 reserve backing, 6 vs 18 decimals, MiCA alignment, and network liquidity.",
    difficulty_level: "beginner",
    learning_track: "fundamentals",
    track_order: 2,
    estimated_minutes: 10,
    prerequisites: [
      "Basic familiarity with a non-custodial 0x EVM wallet (covered in Track 1, Guide #1)",
      "Clarity on whether your business reports revenue primarily in US Dollars (USD) or Euros (EUR)",
    ],
    key_takeaways: [
      "Fiat-backed payment stablecoins (USDC, USDT, and EURC) maintain a 1:1 peg to sovereign currencies through liquid cash and short-term government treasury reserves—eliminating crypto market volatility for merchant balance sheets.",
      "Circle USDC and EURC emphasize regulated institutional transparency and EU MiCA alignment, whereas Tether USDT offers unmatched retail and cross-border liquidity across Latin America, APAC, MENA, and Eastern Europe.",
      "Always verify canonical native token contract addresses: native Circle USDC on Base, Polygon, and Arbitrum uses 6 decimals, while Binance-Peg USDC and USDT on BNB Smart Chain use 18 decimals.",
      "Accepting both USDC and USDT at checkout maximizes global buyer conversion while keeping {{net_percent}} of invoice face value inside your own wallet.",
    ],
    intro_markdown: `The single biggest misconception keeping traditional businesses from adopting blockchain payments is **price volatility**. If a SaaS company or WooCommerce merchant sells a \$1,000 software license with a 25% profit margin, accepting an unhedged volatile asset that can drop 8% overnight puts the business's operating margin at risk. **Fiat-backed stablecoins** completely solve this problem by combining the stability of a US Dollar or Euro bank deposit with the 24/7, 2-second, chargeback-free settlement of modern Layer-2 blockchains.

When a customer pays a \$1,000.00 invoice in [USDC](/accept/usdc) through Payvify's {{fee_percent}} atomic router, **{{net_units:1000,dp2}} USDC** (worth {{net_of:1000,dp2}} USD) arrives directly in your wallet before the customer even closes the checkout tab. You can hold that digital dollar balance, pay international contractors in seconds, or redeem it 1:1 into your corporate bank account on your own schedule.

Not all stablecoins are created equal, however. Algorithmic experiments without real cash reserves failed historically, which is why Payvify exclusively whitelists **100% reserve-backed fiat stablecoins** issued by tier-one custodians—specifically Circle's **USDC** and **EURC**, and Tether's **USDT**. This guide breaks down how their pegs stay anchored at \$1.00 / €1.00, where each asset dominates geographically, and how Payvify protects your treasury from counterfeit or deprecated bridged tokens.`,
    steps: [
      {
        step_number: 1,
        title: "Understand How 1:1 Fiat Reserve Minting and Redemption Anchors the Peg",
        body_markdown: `Unlike volatile cryptocurrencies whose supply and price float purely on speculation, regulated fiat-backed stablecoins operate as full-reserve digital cash instruments:

- **Minting:** When an institutional market maker deposits \$1,000,000 USD via wire to Circle, Circle holds those funds in segregated cash and short-duration U.S. Treasury bills (under 90-day maturity) and mints exactly \`1,000,000.00 USDC\` on-chain.
- **Redemption & Arbitrage:** Verified institutions can redeem \`1 USDC\` for \`$1.00 USD\` at par. If secondary-market demand ever nudges USDC to \$0.999, arbitrage desks buy USDC on-chain and redeem for \$1.00, instantly restoring the 1:1 peg.`,
        verification:
          "Review Circle's public monthly reserve attestations or Tether's quarterly assurance reports to see the exact breakdown of Treasury bills and cash equivalents.",
      },
      {
        step_number: 2,
        title: "Match USDC, USDT, and EURC to Your Customer Geography and Accounting Currency",
        body_markdown: `Each major stablecoin serves distinct buyer demographics:

- **[USDC (USD Coin)](/accept/usdc):** Preferred by North American, UK, and European SaaS companies, corporate treasuries, and Coinbase/Base users due to Circle's U.S. money-transmitter licensing and Big-Four monthly attestations.
- **[USDT (Tether)](/accept/usdt):** Preferred by international freelancers, wholesale importers, and retail shoppers across LATAM, Southeast Asia, Turkey, MENA, and CIS, where USDT is the default everyday dollar savings rail.
- **[EURC (Euro Coin)](/accept/eurc):** Ideal for Eurozone agencies and merchants invoicing in Euros who want zero EUR/USD foreign-exchange slippage.`,
        verification:
          "Enable both USDC and USDT inside your Payvify store or payment-link generator so neither US/EU corporate buyers nor emerging-market buyers face an extra token swap.",
      },
      {
        step_number: 3,
        title: "Distinguish Canonical Native Stablecoins From Legacy Bridged Tokens",
        body_markdown: `On EVM Layer-2 networks, token symbols like \`USDC\` are not globally unique—any developer can deploy an ERC-20 contract named "USDC". Furthermore, older networks like Polygon and Arbitrum historically transitioned from *bridged* \`USDC.e\` to Circle's **Native USDC**.

Payvify eliminates spoofing and liquidity fragmentation at the protocol layer: \`src/lib/chain-constants.ts\` hard-whitelists only the single official contract address per chain (for example, \`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913\` for Base USDC). Transfers of any non-whitelisted token contract are automatically ignored by \`/api/verify-payment\`.`,
        verification:
          "Inspect the Supported Networks matrix on the Payvify homepage and click any contract link to verify the official 'Circle: USD Coin' verified badge on Basescan, Polygonscan, or Arbiscan.",
      },
      {
        step_number: 4,
        title: "Account for 6-Decimal vs. 18-Decimal Token Precision Across Chains",
        body_markdown: `In Solidity smart contracts, token balances are stored as exact integers without floating-point decimals. On [Base](/networks/base), [Polygon](/networks/polygon), and [Arbitrum One](/networks/arbitrum), both USDC and USDT use **6 decimals**—meaning \`$25.00\` is represented on-chain as \`25000000\` atomic units.

On [BNB Smart Chain](/networks/bnb-chain), Binance-Peg USDT (\`0x55d3...7955\`) and USDC (\`0x8AC7...580d\`) use **18 decimals**—meaning \`$25.00\` equals \`25000000000000000000\` units. Payvify computes \`pay_amount_units\` automatically via \`viem\` \`parseUnits()\` so you always price invoices in plain human-readable dollars (e.g., \`25.00\`).`,
        verification:
          "Create a $10.00 test invoice on Base vs. BNB Smart Chain or inspect GET /api/v1/invoices/[id] to see token_decimals switch cleanly between 6 and 18.",
      },
      {
        step_number: 5,
        title: "Plan Your Treasury Retention vs. Bank Off-Ramp Cadence",
        body_markdown: `Because non-custodial stablecoins do not decay in purchasing power over a week or month like volatile tokens, you do not need to pay expensive 1.5% auto-conversion fees on every single \$50 order. Most Payvify merchants let USDC accumulate inside their hardware wallet or Safe multisig, pay software vendors or remote contractors directly on-chain for <\$0.01, and batch-transfer surplus USDC once a month to a regulated exchange or Circle Mint for 0%–0.1% ACH/SEPA bank withdrawal.`,
        verification:
          "Compare per-order custodial conversion drag (~1.5% = $450 on $30k/mo) against batch monthly USDC off-ramping (~$0–$30) for your business.",
      },
    ],
    deep_dive_markdown: `## Head-to-Head Comparison: USDC vs. USDT vs. EURC for Merchants

Use the reference matrix below when advising finance stakeholders or selecting default invoice currencies across your storefronts and B2B contracts:

| Attribute | Circle USDC | Tether USDT | Circle EURC |
| :--- | :--- | :--- | :--- |
| **Pegged Fiat Currency** | 1.00 US Dollar (\$1.00) | 1.00 US Dollar (\$1.00) | 1.00 Euro (€1.00) |
| **Primary Issuer** | Circle Internet Financial | Tether Operations Limited | Circle (EEA / MiCA framework) |
| **Reserve Composition** | Short-term U.S. Treasuries & Cash | U.S. Treasury Bills (~80%+), Cash, Repo | Regulated EEA Bank Euro Reserves |
| **Strongest Buyer Regions** | US, EU, UK, Global B2B SaaS | LATAM, APAC, MENA, CIS, Global Retail | Eurozone B2B, EU Agencies & SaaS |
| **Top Settlement Chains** | Base, Arbitrum One, Polygon | BNB Smart Chain, Polygon, Arbitrum | Base Mainnet, Ethereum L2 |
| **On-Chain Decimals** | 6 (Base/Poly/Arb) · 18 (BSC) | 6 (Base/Poly/Arb) · 18 (BSC) | 6 Decimals |
| **Payvify Routing Fee** | {{fee_percent,dp2}} Flat (\$0.00 fixed) | {{fee_percent,dp2}} Flat (\$0.00 fixed) | {{fee_percent,dp2}} ERC-20 Router Compatible |

### Numerical Margin Protection Example (\$25,000 Monthly Volume)
Suppose an international [SaaS platform](/solutions/saas) bills 250 customers \$100.00/month:
- **International Credit Cards (2.9% + \$0.30 + 1.5% FX):** Costs **\$1,175.00/month** (\$14,100/year), leaving \$23,825.00 net—before counting chargebacks.
- **Payvify Native USDC / USDT (0.50% Flat):** Costs **\$125.00/month** (\$1,500/year), delivering **24,875.00 USDC** straight into your wallet and retaining **+\$12,600/year** in pure operating margin.

### Practical Decision Checklist: When to Pick USDC vs. USDT vs. EURC
- **Default to USDC on Base or Arbitrum** when billing North American, UK, or European startups, developer tools, AI APIs, and enterprise B2B retainers where finance teams audit monthly Circle Treasury reserve attestations and off-ramp via Coinbase Prime or Circle Mint.
- **Offer USDT on BNB Smart Chain and Polygon** alongside USDC whenever you serve global e-commerce shoppers, international wholesale buyers, or independent contractors in Latin America, Turkey, MENA, Eastern Europe, or Southeast Asia—regions where Tether holds over 75% of everyday digital-dollar wallet share.
- **Use EURC on Base** when both your agency/SaaS pricing and your monthly payroll/tax obligations are denominated in Euros, eliminating the ~1.8% round-trip EUR-to-USD-to-EUR foreign-exchange spread charged by traditional multi-currency fintech accounts.`,
    faqs: [
      {
        question: "Can USDC or USDT fluctuate by a fraction of a cent on exchanges?",
        answer:
          "On open crypto exchanges, USDC and USDT typically trade within a tight band of $0.9995 to $1.0005—far narrower than daily EUR/USD or GBP/USD foreign-exchange swings—while institutional Circle redemptions settle at exact $1.00 par.",
      },
      {
        question: "What happens if a buyer accidentally sends USDT to an invoice requesting USDC?",
        answer:
          "Because both USDC and USDT live at your exact same 0x merchant payout address in Direct P2P mode, the funds are never lost—they sit in your own wallet! However, deterministic verification checks the exact requested token_address, so the invoice will remain pending until you manually fulfill the order or refund/reconcile with the buyer.",
      },
      {
        question: "Why should European businesses consider EURC alongside USDC?",
        answer:
          "If your rent, salaries, and corporate taxes are denominated in Euros, invoicing European clients in USD stablecoins exposes you to EUR/USD currency fluctuations. EURC keeps both invoice pricing and treasury balances 1:1 in Euros.",
      },
      {
        question: "Are stablecoin issuers able to freeze addresses involved in sanctions or hacks?",
        answer:
          "Yes—both Circle (USDC/EURC) and Tether (USDT) comply with law-enforcement court orders and OFAC sanctions at the token-contract level. Payvify complements this by running automated pre-settlement AML address screening (/no-kyc-compliance) to protect legitimate merchants from tainted inflows.",
      },
    ],
    sources: [
      {
        label: "Circle Transparency & Monthly Reserve Attestations (USDC & EURC)",
        url: "https://www.circle.com/transparency",
      },
      {
        label: "Circle Developer Docs — Official Native USDC Multichain Contracts",
        url: "https://developers.circle.com/stablecoins/usdc-on-main-networks",
      },
      {
        label: "European Banking Authority / EU MiCA E-Money Token Framework Overview",
        url: "https://finance.ec.europa.eu/digital-finance/crypto-assets_en",
      },
    ],
    related_links: [
      { label: "Accept USDC Payments", href: "/accept/usdc" },
      { label: "Accept USDT Payments", href: "/accept/usdt" },
      { label: "Accept EURC Payments", href: "/accept/eurc" },
      { label: "Stablecoins vs. Cards & SWIFT Wires", href: "/compare/crypto-vs-cards-and-wires" },
    ],
    author_name: "Devon Lindqvist",
    author_role: "Senior Protocol Integration Engineer at Payvify",
    reviewer_name: "Marcus Vance",
    reviewer_role: "Principal Web3 Security Architect at Payvify",
    last_reviewed_at: "2026-11-24T11:00:00.000Z",
  },
  {
    id: "gde_t1_03_l2_gas_fees",
    slug: "layer-2-gas-fees-beginners-guide",
    title:
      "Understanding Gas Fees and Layer-2 Networks: Why Modern Crypto Payments Cost Under $0.01",
    subtitle:
      "Separate blockchain network gas from Payvify's {{fee_percent}} protocol routing fee, understand why Layer-2 rollups eliminated $10 Ethereum fees, and prevent buyer gas bottlenecks.",
    meta_title:
      "Crypto Gas Fees & Layer-2 Networks Explained (Base, Arbitrum, Polygon)",
    meta_description:
      "Beginner-friendly breakdown of EVM blockchain gas fees vs gateway fees, how EIP-4844 Layer-2 rollups cut USDC payment gas below $0.01, and which gas token each chain uses.",
    difficulty_level: "beginner",
    learning_track: "fundamentals",
    track_order: 3,
    estimated_minutes: 9,
    prerequisites: [
      "An EVM 0x wallet configured (Guide #1) and basic familiarity with USDC/USDT (Guide #2)",
    ],
    key_takeaways: [
      "Every crypto payment involves two distinct, transparent numbers: (1) Blockchain Network Gas (<$0.01 on Layer-2, paid by the buyer to network validators) and (2) Payvify's {{fee_percent,dp2}} Protocol Routing Fee (deducted atomically on-chain with $0.00 monthly or sweep fees).",
      "Ethereum Layer-2 rollups (Base and Arbitrum One) bundle thousands of transactions using EIP-4844 blob data, inheriting Ethereum security while dropping gas costs by over 99% compared to 2021 Ethereum L1.",
      "Each EVM network requires a tiny fraction of its native gas coin in the sender's wallet to broadcast a transaction: ETH on Base and Arbitrum, POL on Polygon, and BNB on BNB Smart Chain.",
      "Defaulting checkout options to Base or Polygon maximizes conversion on small $5–$50 digital orders because sub-cent gas never triggers buyer sticker shock.",
    ],
    intro_markdown: `Anyone who tried sending USDC on Ethereum Mainnet (Layer-1) during 2021 remembers seeing a \$15.00 network fee on a \$20.00 purchase. Those days are permanently over for modern commerce—yet many merchants and buyers still confuse **blockchain gas fees**, **gateway processing fees**, and **which network coin pays for gas**.

In 2024–2026, Ethereum scaled horizontally through **Layer-2 (L2) Rollups**—specifically [Base Mainnet](/networks/base) and [Arbitrum One](/networks/arbitrum)—alongside high-throughput EVM chains like [Polygon](/networks/polygon) and [BNB Smart Chain](/networks/bnb-chain). With the activation of Ethereum's EIP-4844 ("Proto-Danksharding" blob transactions), transferring USDC or executing an atomic \`PayvifyRouter\` split on Base or Arbitrum routinely costs **between \$0.002 and \$0.009 USD** and confirms in under 2 seconds.

This guide explains the exact fee mechanics of an on-chain checkout, which native gas token powers each network, and how to guide buyers so nobody ever gets stuck with \`$100 USDC\` and \`$0.00\` of gas.`,
    steps: [
      {
        step_number: 1,
        title: "Separate Network Gas Fees From Payvify's {{fee_percent}} Protocol Fee",
        body_markdown: `When a customer buys a **\$100.00** item through Payvify on Base Mainnet, trace where every fraction of a cent goes:

1. **Invoice Amount:** \`100.00 USDC\` leaves the buyer's wallet. Inside \`PayvifyRouter.processPayment()\`, **{{net_units:100,dp2}} USDC** settles straight into your merchant wallet and **{{fee_units:100,dp2}} USDC** ({{fee_percent}}) routes to the Payvify protocol treasury.
2. **Blockchain Gas Fee:** Roughly **\$0.004 worth of Base ETH** is paid by the buyer's wallet directly to the Base rollup sequencer/validators to include the transaction in a block. Payvify receives \$0.00 of the gas fee, and you (the merchant) pay **\$0.00 in gas** to receive the payment.`,
        verification:
          "Open any settled Base USDC transaction on Basescan.org and compare the 'ERC-20 Tokens Transferred' lines against the 'Transaction Fee' line (~$0.003).",
      },
      {
        step_number: 2,
        title: "Understand How Layer-2 Rollups Inherit Security Without Layer-1 Prices",
        body_markdown: `Why is Base 500x cheaper than Ethereum Layer-1 while still being secured by Ethereum? Think of Ethereum Layer-1 as an armoured wholesale settlement court, and a Layer-2 rollup (Base or Arbitrum) as an express high-speed clearing lane:

Instead of making Ethereum's global validators process one coffee purchase at a time, the Layer-2 executes thousands of USDC payments every second, compresses their cryptographic state proofs into a compact EIP-4844 data blob, and anchors that batch onto Ethereum Layer-1—splitting the L1 posting cost across thousands of users.`,
        verification:
          "Check Payvify's live /status telemetry page to inspect real-time RPC latency and block heights across Base, Arbitrum, Polygon, and BNB Smart Chain.",
      },
      {
        step_number: 3,
        title: "Know Which Native Gas Token Powers Each Supported Network",
        body_markdown: `ERC-20 stablecoins like USDC and USDT cannot pay their own blockchain gas on standard EVM transactions—a wallet needs a tiny dust balance (even **\$0.25** lasts for 30 to 50 transactions!) of the network's native gas asset:

- **Base Mainnet (Chain ID 8453):** Uses **ETH** (on Base) for gas.
- **Arbitrum One (Chain ID 42161):** Uses **ETH** (on Arbitrum) for gas.
- **Polygon Mainnet (Chain ID 137):** Uses **POL** (formerly MATIC) for gas.
- **BNB Smart Chain (Chain ID 56):** Uses **BNB** (BEP-20) for gas.
- **Base Sepolia Testnet (Chain ID 84532):** Uses free testnet **Sepolia ETH** (or Payvify's zero-gas 1-Click Local Simulator!).`,
        verification:
          "Before moving USDC out of your own merchant treasury wallet later, keep ~$1.00 of that chain's native gas asset in your wallet so you can sign 100+ outgoing transfers effortlessly.",
      },
      {
        step_number: 4,
        title: "Compare Direct Transfer Gas vs. Atomic Router Split Gas",
        body_markdown: `In EVM gas accounting, complexity is measured in *gas units*:
- A plain \`ERC20.transfer()\` (used in Payvify's **Direct P2P Micro-Decimal Mode**) consumes roughly \`45,000 – 65,000\` gas units.
- An atomic \`PayvifyRouter.processPayment()\` split (plus a one-time exact \`approve()\` if not yet approved) consumes roughly \`95,000 – 130,000\` gas units.

On Layer-2 networks like Base, Polygon, and Arbitrum, **both** modes cost less than **\$0.015 USD total**, making atomic {{net_percent}} / {{fee_percent}} smart contract settlement virtually free for buyers.`,
        verification:
          "Toggle between 'EVM Layer-2 Router' and 'Direct /@username' on the homepage AtomicSplitDiagram to compare live finality and gas profiles.",
      },
      {
        step_number: 5,
        title: "Recommend the Optimal Default Network for Your Average Order Size",
        body_markdown: `While Payvify accepts payments on all {{network_count,word}} of its networks at the same time, choosing a smart default in your [Freelancer Link Generator](/solutions/freelancers) or [WooCommerce settings](/solutions/woocommerce) boosts checkout completion:
- **Orders under \$25 (Tips, Micro-SaaS, Digital Downloads):** Default to **Base** or **Polygon** (<\$0.005–\$0.01 gas).
- **Emerging-Market Retail (\$25 – \$500):** Offer **BNB Smart Chain USDT** and **Polygon USDT**.
- **High-Ticket B2B & DeFi Clients (\$1,000+):** Offer **Arbitrum One** and **Base USDC**.`,
        verification:
          "Verify your active store chains in /dashboard and confirm live RPC health on /status.",
      },
    ],
    deep_dive_markdown: `## Complete 2026 Network Gas, Speed & Token Comparison Matrix

| Blockchain Network | Chain ID | Native Gas Coin | Avg Buyer Gas (USD) | Block Time | Payvify Finality | Best Commercial Fit |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Base Mainnet** | \`8453\` | ETH (Base) | **\$0.002 – \$0.006** | 2.0 sec | 2 blocks (~4s) | SaaS, Creators, US/EU USDC Checkout |
| **Arbitrum One** | \`42161\` | ETH (Arbitrum) | **\$0.004 – \$0.010** | 0.25s / ~1.5s | 2 blocks (~2s) | High-Value B2B, Agencies, Web3 Teams |
| **Polygon Mainnet** | \`137\` | POL | **\$0.004 – \$0.012** | 2.2 sec | 3 blocks (~6s) | WooCommerce Retail, Mobile QR Wallets |
| **BNB Smart Chain** | \`56\` | BNB | **\$0.020 – \$0.040** | 3.0 sec | 3 blocks (~9s) | Global Cross-Border USDT E-Commerce |
| *Ethereum L1 (Reference)* | \`1\` | ETH (Mainnet) | *\$0.80 – \$6.50+* | *12.0 sec* | *24–60+ sec* | *Avoided for everyday retail checkout* |

### Troubleshooting: What If a Buyer Has USDC But Zero Gas Coin?
1. **Exchange Direct P2P Withdrawal:** If the buyer is paying from Binance, Coinbase, Bybit, or OKX in Direct P2P mode, the exchange deducts a flat withdrawal fee in USDC/USDT directly—the buyer needs zero ETH/POL/BNB!
2. **Wallet Built-In Gas Refuel:** Modern self-custody wallets like Rabby ("Gas Top Up") and MetaMask ("Gas Station" / Swap) let users convert \$1 of their USDC into native gas in seconds.

### Concrete Unit-Economics Breakdown Across Order Sizes (Base Mainnet)
Notice how Layer-2 gas + Payvify's {{fee_percent,dp2}} flat split outperforms legacy card rails at **every single price point** because there is zero \$0.30 fixed swipe penalty:
- **\$5.00 Creator Tip:** Card processor takes \$0.45 (8.9% effective fee -> \$4.55 net). Payvify Base USDC takes \${{fee_units:5}} ({{fee_percent}} -> **\${{net_units:5}} net**), while buyer pays ~\$0.003 gas.
- **\$49.00 Digital Download:** Card processor takes \$1.72 (3.5% -> \$47.28 net). Payvify Base USDC takes \${{fee_units:49}} ({{fee_percent}} -> **\${{net_units:49}} net**).
- **\$2,500.00 Agency Retainer:** Card processor takes \$72.80 (or \$45+ FX wire -> \$2,427.20 net). Payvify Base/Arbitrum USDC takes {{fee_of:2500}} ({{fee_percent}} -> **{{net_of:2500}} net**), settling in 2 seconds on a Sunday afternoon.`,
    faqs: [
      {
        question: "Does Payvify ever charge merchants network gas fees to sweep funds?",
        answer:
          "Never. Custodial crypto gateways generate temporary deposit addresses and charge merchants 'network sweep fees' ($0.50–$3.00) to consolidate funds. Because Payvify routes funds directly into your wallet inside the buyer's transaction, sweep fees are $0.00 forever.",
      },
      {
        question: "Why is ETH used for gas on Base and Arbitrum if I am paying in USDC?",
        answer:
          "Base and Arbitrum are Ethereum Layer-2 rollups whose execution engines price computational gas in ETH. Only a microscopic amount ($0.005 worth of ETH on Base or Arbitrum) is needed—meaning $1.00 of L2 ETH covers roughly 200 stablecoin payments.",
      },
      {
        question: "Can gas fees spike temporarily during extreme blockchain market congestion?",
        answer:
          "Even during peak on-chain volume spikes, EIP-4844 Layer-2 gas on Base, Arbitrum, and Polygon typically moves from $0.003 to $0.02–$0.04, remaining dramatically cheaper than a single $0.30 credit card swipe fee.",
      },
      {
        question: "How can I test Payvify without acquiring any testnet gas tokens?",
        answer:
          "Create an invoice on Base Sepolia Testnet inside /dashboard, open its /pay/[invoice_id] checkout page, and click the 'Simulate Testnet Payment' button—testing the entire state transition and HMAC webhook loop locally with zero faucet tokens.",
      },
    ],
    sources: [
      {
        label: "Ethereum EIP-4844 — Shard Blob Transactions (Layer-2 Fee Reduction)",
        url: "https://eips.ethereum.org/EIPS/eip-4844",
      },
      {
        label: "Base Network Developer Documentation — Network Fees & Rollup Mechanics",
        url: "https://docs.base.org/docs/fees/",
      },
      {
        label: "Arbitrum Nitro Documentation — Gas and L1/L2 Pricing",
        url: "https://docs.arbitrum.io/how-arbitrum-works/gas-fees",
      },
    ],
    related_links: [
      { label: "Base Mainnet Payment Gateway", href: "/networks/base" },
      { label: "Polygon Payment Gateway", href: "/networks/polygon" },
      { label: "Arbitrum One Payment Gateway", href: "/networks/arbitrum" },
      { label: "Live Multi-RPC Network Status", href: "/status" },
    ],
    author_name: "Devon Lindqvist",
    author_role: "Senior Protocol Integration Engineer at Payvify",
    reviewer_name: "Elena Rostova",
    reviewer_role: "Lead Smart Contract Auditor at Payvify",
    last_reviewed_at: "2026-11-24T12:00:00.000Z",
  },
  {
    id: "gde_t1_04_first_payment",
    slug: "receive-first-crypto-payment-no-code",
    title:
      "How to Receive Your First Crypto Payment in 5 Minutes Without Writing Code",
    subtitle:
      "Complete end-to-end operational walkthrough: deploy your No-KYC Payvify account, back up your Personal Access Key, generate a payment link + PDF QR code, and verify settlement.",
    meta_title:
      "How to Accept Crypto Payments Without Code in 5 Minutes | Payvify Guide",
    meta_description:
      "Step-by-step tutorial to create a non-custodial Payvify account in 60 seconds, generate a shareable USDC/USDT payment link or PDF QR code, and verify your first settlement.",
    difficulty_level: "beginner",
    learning_track: "fundamentals",
    track_order: 4,
    estimated_minutes: 8,
    prerequisites: [
      "A valid 42-character 0x EVM payout wallet address (from Guide #1)",
      "A password manager or offline notebook to save your 256-bit Personal Access Key",
    ],
    key_takeaways: [
      "Payvify requires zero corporate KYB paperwork or identity uploads at signup (/no-kyc-compliance)—you register with a username, password, and your public 0x payout wallet in under 60 seconds.",
      "Every account uses Triple-Credential Authentication (Username + Master Password + pvf_user_... Personal Access Key) to protect your dashboard against credential stuffing.",
      "Freelancer (No-Code) Mode generates shareable /pay/[invoice_id] checkout URLs and high-contrast 360px PNG QR codes for PDF invoices in 10 seconds—supporting both Fixed-Price and Client-Entered Open Amounts.",
      "You can verify the entire checkout, ledger, and CSV export workflow risk-free in 60 seconds using Base Sepolia Testnet before sending your first live mainnet link.",
    ],
    intro_markdown: `You do not need to write a single line of PHP, Node.js, or Solidity to accept institutional-grade [USDC](/accept/usdc) and [USDT](/accept/usdt) payments. Payvify's unified dashboard includes a dedicated **Freelancer (No-Code) Workspace** built specifically for consultants, agencies, creators, and business owners who want to generate a hosted payment link or printable invoice QR code in 10 seconds.

Because Payvify is strictly [non-custodial routing software](/no-kyc-compliance) that never holds customer funds, there is **zero 14-day underwriting queue**: the moment you create your account and paste your \`0x\` payout address, your live checkout infrastructure is operational across Base, Polygon, Arbitrum One, BNB Smart Chain, and Base Sepolia Testnet.

Follow the 6 exact operational steps below—verifying each checkpoint as you go—to go from zero to your first confirmed payment and Quick Start \`"Ready to Accept Crypto"\` badge in under 5 minutes.`,
    steps: [
      {
        step_number: 1,
        title: "Register Your Account With Your Public 0x Payout Address",
        body_markdown: `Navigate to \`/register\` and enter four fields:
1. **Account Username:** Your clean handle (e.g., \`studio_nord\`), which also reserves your public payment profile URL at \`/@studio_nord\`.
2. **Master Password:** Minimum 10 characters (hashed via \`bcrypt\` cost factor 12).
3. **Default EVM Payout Wallet (\`0x...\`):** Paste the public \`0x\` address from your self-custody wallet. Payvify validates the EVM checksum and runs an instant automated AML sanctions hygiene check.
4. **Recovery Email (Optional):** Encrypted at rest via 256-bit \`AES-256-GCM\`.`,
        verification:
          "Click 'Generate Merchant Account & Access Key' and confirm the one-time Personal Access API Key reveal card appears on screen.",
      },
      {
        step_number: 2,
        title: "Back Up Your 256-bit Personal Access Key (pvf_user_...) Immediately",
        body_markdown: `On registration completion, Payvify displays your unique **Personal Access API Key** (prefixed with \`pvf_user_...\`). Unlike conventional email-and-password dashboards that can be compromised by leaked password lists, signing into \`/login\` requires **all three credentials**: Username + Master Password + \`pvf_user_...\` Personal Access Key.

Copy and store \`pvf_user_...\` inside an encrypted password manager (such as Bitwarden, KeePassXC, or 1Password) alongside your Master Password before navigating to Sign In.`,
        verification:
          "Sign in at /login using your Username, Master Password, and Personal Access Key to confirm your HttpOnly session cookie initializes and /dashboard loads.",
      },
      {
        step_number: 3,
        title: "Select 'Freelancer (No-Code)' Mode in the Top Workspace Switcher",
        body_markdown: `At the top of \`/dashboard\`, locate the Dual-Mode Switcher (**Freelancer (No-Code)** vs. **Developer & Stores**). Ensure **Freelancer (No-Code)** is active. This declutters technical developer settings (HMAC secrets, raw JSON webhook logs, and REST headers) and surfaces three streamlined workspaces:
1. **Invoice link and QR code** card
2. **Public \`/@username\` Freelancer Profile**
3. **Net Income & CSV Accounting Ledger**

Notice the **Merchant Quick Start Checklist** at the top of your dashboard—Steps 1 and 2 are already checked green!`,
        verification:
          "Confirm the Quick Start progress bar displays at least 2 of 4 steps completed.",
      },
      {
        step_number: 4,
        title: "Generate a Test Invoice Link on Base Sepolia First",
        body_markdown: `Inside the **Invoice link and QR code** card:
- Select **Fixed Price** (or **Client Enters Amount** if testing an open retainer link).
- Enter \`50.00\`, choose \`USDC\`, and select **Base Sepolia (Testnet)** from the Network dropdown.
- Add an optional Service Memo such as \`UI Design Milestone #1 (Test Payment)\`.
- Click **Create invoice link**.

Payvify instantly generates a unique \`/pay/[invoice_id]\` URL and renders a crisp 360x360 black-on-white QR code engineered for embedding inside PDF invoices.`,
        verification:
          "Click 'Download QR for PDF Invoice' to verify the PNG downloads cleanly, then open the generated /pay/[invoice_id] URL in a new browser tab.",
      },
      {
        step_number: 5,
        title: "Pay the $1 Invoice and Watch the 3-Stage Verification Bar",
        body_markdown: `On your open \`/pay/[invoice_id]\` checkout page, inspect what your real clients will see: your display name, invoice memo, countdown timer, 3-stage verification stepper (**1. Awaiting Payment -> 2. Verifying On-Chain -> 3. Confirmed & Settled**), 1-Click Web3 Wallet tab, and EIP-681 QR Transfer tab.

Because this first test uses **Base Sepolia**, scroll to the amber **Base Sepolia Local Sandbox Active** bar and click **Simulate Testnet Payment**. Watch the progress bar transition to \`Confirmed & Settled\` immediately!`,
        verification:
          "Return to /dashboard and refresh: confirm your Quick Start Checklist collapses into the emerald 'Ready to Accept Crypto' badge and the $50.00 test payment appears in your Net Income Ledger.",
      },
      {
        step_number: 6,
        title: "Switch Network to Base, Polygon, Arbitrum, or BSC for Live Client Payments",
        body_markdown: `Now that you have verified the end-to-end flow, generate a real client invoice by switching the Network dropdown from \`Base Sepolia\` to **Base Mainnet**, **Polygon**, **Arbitrum One**, or **BNB Smart Chain**. Share the \`/pay/[invoice_id]\` link (or your permanent \`/@username\` page) with your client—{{net_percent}} of their USDC or USDT payment will land directly in your \`0x\` wallet within ~2 seconds.`,
        verification:
          "Enable 2FA Wallet-Lock inside the Security drawer of /dashboard so your live payout wallet address cannot be modified without a 6-digit OTP code.",
      },
    ],
    deep_dive_markdown: `## Fixed-Price Invoice Links vs. Open-Amount Links vs. \`/@username\` Profile

Choose the right no-code payment format for each commercial scenario:

| Payment Format | How the Price Is Set | Expiration Window | Best Real-World Use Case |
| :--- | :--- | :--- | :--- |
| **Fixed-Price Link (\`/pay/inv_...\`)** | Locked upfront by merchant (e.g., \`\$1,250.00 USDC\`) | {{invoice_expiry,adj}} deterministic quote window | Statement-of-work milestones, product sales, fixed consulting packages |
| **Open-Amount Link (\`/pay/inv_...\`)** | Client enters & locks USD amount at checkout | Locks {{invoice_expiry,num}}m timer once client confirms amount | Custom hourly invoices, partial deposits, variable B2B settlements |
| **Public Profile (\`/@username\`)** | Visitor enters amount + note anytime | Reusable permanent evergreen URL | Email signatures, X/GitHub bios, creator sponsorships, retainer portals |

### Important Note on Direct P2P 4-Decimal Matching
When \`PayvifyRouter.sol\` is not yet deployed on a chain (or when a store selects \`direct_p2p\` mode), Payvify appends a tiny deterministic 4-decimal offset—such as \`50.0014 USDC\`—so if two clients pay a \$50 invoice to your wallet in the same minute, Payvify matches each on-chain \`Transfer\` log to the exact right invoice with 100% mathematical certainty. Remind QR/exchange payers to copy the exact \`pay_amount\` shown on checkout!

### Common First-Time Setup Mistakes & Instant Fixes
- **Mistake 1 — Forgetting Where \`pvf_user_...\` Was Saved:** Because Payvify enforces Triple-Credential Authentication (\`username\` + \`password\` + \`pvf_user_...\` Personal Access Key) to block credential-stuffing bots, losing your \`pvf_user_...\` key prevents new dashboard logins. Store it inside Bitwarden/1Password immediately during Step 2.
- **Mistake 2 — Sharing a Base Sepolia Test Link With a Real Client:** Testnet links display a prominent amber **TESTNET** badge on \`/pay/[id]\` and accept valueless sandbox tokens. Always double-check that the Network badge reads **Base Mainnet**, **Polygon Mainnet**, **Arbitrum One**, or **BNB Smart Chain** before sending an invoice to a paying client.
- **Mistake 3 — Client Rounding Off the 4-Decimal Direct P2P Amount:** If an invoice in \`direct_p2p\` mode requests \`150.0027 USDC\` and a buyer manually types \`150\` instead of clicking the **Copy Exact Amount** button, the funds still land safely in your \`0x\` wallet, though automatic status matching waits for the exact unit amount. Encourage buyers to use either the **1-Click Web3 Wallet** button (which encodes exact units automatically) or the **Copy Exact Amount** button beside the QR code.`,
    faqs: [
      {
        question: "What happens if a client clicks an expired {{invoice_expiry,adj}} Fixed-Price payment link?",
        answer:
          "The checkout page clearly displays 'Invoice Window Expired' and prevents accidental transfers to stale micro-decimal offsets. Simply generate a fresh link in 10 seconds or share your permanent /@username profile URL, which never expires!",
      },
      {
        question: "Does switching between Freelancer Mode and Developer Mode affect my existing links?",
        answer:
          "Not at all. Both workspace modes read and write the exact same SQLite invoices and payout wallets—switching modes only changes which dashboard controls are emphasized.",
      },
      {
        question: "Is there any fee to generate unpaid payment links or QR codes?",
        answer:
          "Zero. Creating accounts, stores, /@username profiles, and unlimited payment links costs $0.00. The {{fee_percent}} protocol fee applies only when a smart contract split settles.",
      },
      {
        question: "Can I customize my payout wallet differently for Base vs. BNB Smart Chain?",
        answer:
          "Yes! Toggle to 'Developer & Stores' mode at the top of /dashboard to view individual wallet_base, wallet_polygon, wallet_arbitrum, and wallet_bsc fields for your store.",
      },
    ],
    sources: [
      {
        label: "Ethereum EIP-681 — URL Format for Transaction Requests (QR Codes)",
        url: "https://eips.ethereum.org/EIPS/eip-681",
      },
      {
        label: "Ethereum EIP-1193 — Ethereum Provider JavaScript API",
        url: "https://eips.ethereum.org/EIPS/eip-1193",
      },
      {
        label: "OWASP Authentication Cheat Sheet — Multi-Factor & Credential Hardening",
        url: "https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html",
      },
    ],
    related_links: [
      { label: "Solutions for Freelancers", href: "/solutions/freelancers" },
      { label: "Solutions for Creators", href: "/solutions/creators" },
      { label: "No-KYC & AML Compliance", href: "/no-kyc-compliance" },
      { label: "Create Merchant Account", href: "/register" },
    ],
    author_name: "Claire Moreau",
    author_role: "Head of Product Experience & SXO at Payvify",
    reviewer_name: "Devon Lindqvist",
    reviewer_role: "Senior Protocol Integration Engineer at Payvify",
    last_reviewed_at: "2026-11-24T13:30:00.000Z",
  },
  {
    id: "gde_t1_05_wallet_security",
    slug: "treasury-wallet-security-anti-phishing-handbook",
    title:
      "Merchant Wallet Security Basics: Separating Dev Wallets, Treasury Cold Storage, and Avoiding Phishing",
    subtitle:
      "Institutional operational security (OpSec) for self-custody merchants: role-separated wallets, 2FA Wallet-Locks, spotting fake ERC-20 approvals, and cold hardware graduation.",
    meta_title:
      "Merchant Crypto Wallet Security & Anti-Phishing Handbook | Payvify",
    meta_description:
      "Protect your self-custodied USDC and USDT revenue with role-separated hot/cold wallets, Payvify 2FA Wallet-Locks, EIP-712/ERC-20 phishing defenses, and Safe multisig governance.",
    difficulty_level: "beginner",
    learning_track: "fundamentals",
    track_order: 5,
    estimated_minutes: 11,
    prerequisites: [
      "A configured non-custodial wallet (Guide #1) and Payvify merchant account (Guide #4)",
    ],
    key_takeaways: [
      "Eliminating custodial processor risk makes you your own bank—which means separating your daily browser wallet from your long-term Merchant Treasury Cold Wallet is mandatory operational hygiene.",
      "Because receiving Payvify payouts requires ONLY your public 0x address, your main Treasury Cold Wallet never needs to connect to random websites, sign DeFi approvals, or stay unlocked on a developer laptop.",
      "Enabling Payvify's 2FA Wallet-Lock ensures that even if an attacker steals your browser session cookie, they cannot substitute their own 0x payout address without a fresh 6-digit OTP challenge.",
      "Never interact with unsolicited 'airdrop' tokens or zero-value address-poisoning transfers in your transaction history—always copy saved contacts or verify full 42-character addresses.",
    ],
    intro_markdown: `Self-custody is a superpower for online businesses: no processor can freeze your working capital, impose a sudden 10% rolling reserve, or lose your money in an exchange bankruptcy. In exchange for that sovereignty, **operational security (OpSec)** becomes a core business habit—just like locking corporate bank wires behind dual sign-off.

Here is the encouraging engineering truth most beginners miss: **99% of crypto wallet hacks happen when a user connects a wallet holding all their savings to a malicious website and clicks "Approve" or "Sign".** Yet a wallet used purely as a **Payvify Merchant Payout Vault** *never* needs to connect to any website at all to receive revenue! Inbound [USDC](/accept/usdc) and [USDT](/accept/usdt) land passively in your \`0x\` address while your hardware device sits powered off inside a locked drawer.

This handbook gives solo founders, freelancers, and finance teams a battle-tested 5-step security architecture that neutralizes phishing, clipboard/address poisoning, and payout substitution attacks.`,
    steps: [
      {
        step_number: 1,
        title: "Enforce Strict Three-Wallet Role Separation",
        body_markdown: `Never mix software testing, everyday Web3 browsing, and business revenue inside a single wallet seed phrase. Separate your addresses into three distinct roles:
1. **Dev / Sandbox Hot Wallet (Desktop Browser):** Holds \$0 real funds (only Base Sepolia testnet tokens) for testing checkout UX and smart contracts.
2. **Operating Expense Float Wallet (Mobile Secure Enclave or Hardware Account #2):** Holds 1–2 weeks of small contractor/vendor spending money (\$200–\$2,000).
3. **Cold Treasury Vault (Hardware Wallet or Safe Multisig):** Configured as your Payvify store payout address. **Never** connects to dApps, NFT mints, or unfamiliar sites.`,
        verification:
          "Confirm the 0x payout address saved inside your Payvify store belongs to an isolated mobile or hardware vault—not a browser wallet you use for casual browsing.",
      },
      {
        step_number: 2,
        title: "Activate Payvify 2FA Wallet-Lock Inside /dashboard Immediately",
        body_markdown: `In a non-custodial gateway, an attacker cannot steal already-settled invoices from Payvify—so the primary application-level threat is **payout address substitution** (logging into a merchant's dashboard and swapping \`wallet_base\` to the attacker's \`0x\` address for future orders).

Payvify neutralizes this via **Step-Up 2FA Wallet-Locks**. Open \`/dashboard\`, navigate to the Security panel, optionally link your Telegram Chat ID (or use Local Console OTP on self-hosted setups), and enable 2FA. From that moment on, every payout wallet update requires a single-use 6-digit OTP code expiring in 5 minutes (max 3 attempts).`,
        verification:
          "Attempt to edit your store payout wallet without entering a 6-digit OTP and verify the API returns HTTP 403 '2FA Wallet-Lock Active'.",
      },
      {
        step_number: 3,
        title: "Defend Against Address Poisoning & Clipboard Hijackers",
        body_markdown: `**Address poisoning** is a common on-chain social-engineering trick on Polygon, BNB Chain, and Base: bots watch public ERC-20 transfers and send \`0.000001\` dust transfers to active merchants from a vanity \`0x\` address whose **first 4 and last 4 characters** match a vendor you recently paid—hoping you will lazily copy their address from your wallet's "Recent Activity" list!

**Defense Rule:** Never copy recipient addresses from your wallet's incoming transaction history. Maintain an explicit saved Address Book in your wallet or Safe vault, and verify **both the middle characters** (\`chars 12–30\`) and the ends before signing any outgoing transfer.`,
        verification:
          "Save your primary exchange off-ramp address in your wallet's internal Address Book and test sending a $1.00 USDC micro-transfer before any large withdrawal.",
      },
      {
        step_number: 4,
        title: "Recognize Malicious Unlimited ERC-20 approve() & Permit Signatures",
        body_markdown: `When you pay a legitimate Payvify invoice via 1-Click Web3 Wallet in \`router_split\` mode, inspect what \`CheckoutClient.tsx\` requests: it encodes \`approve(routerAddress, exactInvoiceUnits)\`—requesting permission for **only the exact invoice amount** (never unlimited \`uint256.max\`!), directed strictly to the verified \`PayvifyRouter\` contract.

If you ever visit an external website claiming you won a "USDC Reward" and your wallet pops up \`increaseAllowance\`, \`setApprovalForAll\`, or an off-chain \`Permit\` signature for \`Unlimited USDC\`, click **Reject** immediately—signing an unlimited approval lets a drainer contract pull ERC-20 tokens out of that wallet.`,
        verification:
          "Use Rabby Wallet's built-in 'Approvals' inspector or Revoke.cash periodically on any hot wallet to confirm zero unknown contracts hold active token allowances.",
      },
      {
        step_number: 5,
        title: "Graduate to a Hardware Wallet or 2-of-3 Safe Multisig Above $10,000",
        body_markdown: `Once your cumulative stablecoin revenue crosses \$10,000, deploy a free **Safe Smart Account** (\`https://app.safe.global\`) on Base, Arbitrum, or Polygon configured with a **2-of-3 threshold**:
- **Signer 1:** Founder Hardware Wallet (e.g., Trezor / Ledger)
- **Signer 2:** Co-Founder or Mobile Hardware Key
- **Signer 3:** Offline Backup Recovery Key in a bank safe-deposit box

Update your Payvify store payout wallet to the Safe's \`0x\` contract address. Incoming USDC/USDT settles straight into the Safe automatically, while outgoing transfers require 2 separate physical devices to approve.`,
        verification:
          "Send a $2.00 test payment to your Safe 0x address on Base or Arbitrum and confirm the balance appears inside the Safe web interface.",
      },
    ],
    deep_dive_markdown: `## Threat Matrix: Common Crypto Merchant Attack Vectors & Exact Defenses

| Threat Vector | How the Attack Works | Impact if Unprotected | Payvify + Self-Custody Defense |
| :--- | :--- | :--- | :--- |
| **Fake Support Seed Phishing** | Impersonator on Telegram/email asks you to "validate your 12-word phrase" | Total loss of all assets on that seed | Offline paper seed storage; Payvify never asks for keys or seeds |
| **Dashboard Payout Swap** | Stolen laptop session attempts to change store \`0x\` payout address | Future customer invoices routed to attacker | Triple-credential login + mandatory 6-digit **2FA Wallet-Lock** |
| **Address Poisoning Dust** | Bot sends \$0 dust from lookalike \`0xabcd...1234\` address | Merchant copies wrong recipient from history | Use saved Address Book + verify middle characters + \$1 test send |
| **Scam Airdrop Tokens** | Fake NFT/token appears in wallet with URL in token name | User visits phishing site & signs drainer \`Permit\` | Ignore unsolicited tokens; Cold Treasury Vault never connects to sites |
| **Tainted / Sanctioned Payer** | Sanctioned mixer/exploit wallet attempts to pay merchant | Compliance & exchange off-ramp friction | Payvify automated **AML Address Screening** (\`aml-screening.ts\`) |

For deeper protocol-level security specifications, review our [Cryptographic & Smart Contract Security Architecture](/security) and [Responsible Disclosure Policy](/security#vulnerability-disclosure).

### Monthly 5-Minute Merchant Security Audit Routine
Run this quick operational check on the 1st of every month alongside your [CSV bookkeeping export](/guides/crypto-bookkeeping-csv-ledgers-tax-readiness):
1. **Verify Store Payout Addresses:** Open \`/dashboard\` -> **Developer & Stores** and confirm \`wallet_base\`, \`wallet_polygon\`, \`wallet_arbitrum\`, and \`wallet_bsc\` match your hardware/Safe vault checksums character-for-character.
2. **Confirm 2FA Wallet-Lock Status:** Ensure the green **2FA Protection Active** indicator is enabled in your account security panel so payout mutations remain OTP-gated.
3. **Rotate Store API Keys After Contractor Offboarding:** If an external WordPress developer or DevOps contractor ever had access to your \`wp-config\` or \`.env\` file, click **Rotate API Key** and **Rotate Webhook Secret** inside \`/dashboard\`—invalidating old credentials in under 2 seconds without touching your on-chain funds.
4. **Inspect Active ERC-20 Allowances on Operating Wallets:** Open Rabby Wallet's **Approvals** tab on your Operating Expense Float Wallet and revoke any stale third-party DEX or bridge allowances.`,
    faqs: [
      {
        question: "If spam or scam tokens appear inside my wallet on Polygonscan or Basescan, has my wallet been hacked?",
        answer:
          "No! Because your 0x address is public, anyone can airdrop worthless ERC-20 or NFT spam tokens into your address view—just like junk mail in a physical mailbox. Those tokens are completely inert and cannot harm your USDC balance unless you visit the scam URL printed in their name and sign a transaction. Simply ignore or hide them.",
      },
      {
        question: "Does a hardware wallet slow down how fast Payvify settles customer payments?",
        answer:
          "Zero slowdown. Your hardware wallet does not even need to be plugged in or turned on to receive incoming USDC/USDT! Settlements confirm on-chain in ~2 seconds whether your hardware device is on your desk or locked in a vault.",
      },
      {
        question: "What if one of the 3 signers in a 2-of-3 Safe multisig loses their hardware device?",
        answer:
          "That is the exact beauty of a 2-of-3 multisig: the remaining 2 signers still hold quorum to move funds safely and replace the lost 3rd signer key with zero downtime.",
      },
      {
        question: "How does Payvify protect my Merchant API Key and Webhook Secret on disk?",
        answer:
          "Payvify encrypts revealable API keys (pvf_live_...) and webhook secrets (whsec_...) at rest in SQLite using 256-bit AES-256-GCM authenticated encryption with unique random 96-bit IVs.",
      },
    ],
    sources: [
      {
        label: "Safe Smart Account Documentation — Multi-Signature Treasury Best Practices",
        url: "https://docs.safe.global/",
      },
      {
        label: "Ethereum EIP-2612 — Permit Extension for EIP-20 Signed Approvals",
        url: "https://eips.ethereum.org/EIPS/eip-2612",
      },
      {
        label: "NIST SP 800-63B — Digital Identity Guidelines: Authentication & Lifecycle",
        url: "https://pages.nist.gov/800-63-3/sp800-63b.html",
      },
    ],
    related_links: [
      { label: "Cryptographic Security Architecture", href: "/security" },
      { label: "No-KYC & AML Screening", href: "/no-kyc-compliance" },
      { label: "Solutions for Agencies & Multisig", href: "/solutions/agencies" },
      { label: "Contact Security Desk", href: "/contact" },
    ],
    author_name: "Marcus Vance",
    author_role: "Principal Web3 Security Architect at Payvify",
    reviewer_name: "Elena Rostova",
    reviewer_role: "Lead Smart Contract Auditor at Payvify",
    last_reviewed_at: "2026-11-24T15:00:00.000Z",
  },
];
