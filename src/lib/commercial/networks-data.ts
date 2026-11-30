/**
 * The /networks/[chain] pages. Values the super admin sets are written as
 * settings tokens (settings-text.ts), never as literals: the fee
 * ({{fee_percent}}, {{net_percent}}), the fee balance limit ({{fee_limit}}),
 * the invoice maximum ({{max_invoice}}), the network and coin pairs on
 * ({{rail_count}}) and the confirmations a network waits for
 * ({{blocks:bitcoin}}). The page and its metadata replace them with the
 * current values; rendered at WRITTEN_SETTINGS_TEXT_VALUES the text is the
 * text as it was written. specs.confirmationsRequired stays the built-in
 * default (a test compares it with chain-constants.ts); the page shows the
 * count the platform requires now. A time next to a block count ("2 blocks
 * (~5 minutes, configurable)") stays literal: the page shows only the count
 * when the platform requires a different one.
 */
export interface NetworkPageEntry {
  slug: "base" | "polygon" | "arbitrum" | "bnb-chain" | "solana" | "bitcoin" | "tron" | "litecoin" | "dogecoin";
  internalChainKey: "base" | "polygon" | "arbitrum" | "bsc" | "solana" | "bitcoin" | "tron" | "litecoin" | "dogecoin";
  name: string;
  badge: string;
  heroTitle: string;
  metaTitle: string;
  metaDescription: string;
  heroSubtitle: string;
  specs: {
    chainId: number | string;
    chainIdLabel?: string;
    avgBlockTime: string;
    avgGasFee: string;
    confirmationsRequired: number;
    finalityLabel?: string;
    supportedTokens: string[];
    explorerUrl: string;
    architectureType: string;
  };
  rpcReliabilityNote: string;
  idealUseCases: Array<{
    title: string;
    description: string;
  }>;
  faqs: Array<{
    question: string;
    answer: string;
  }>;
}

export const NETWORKS_COMMERCIAL_DATA: Record<
  NetworkPageEntry["slug"],
  NetworkPageEntry
> = {
  base: {
    slug: "base",
    internalChainKey: "base",
    name: "Base Mainnet",
    badge: "Coinbase-Incubated OP Stack Layer-2 · Sub-Cent Stablecoin Checkout",
    heroTitle:
      "Base Crypto Payment Gateway — Sub-Cent Gas & 2-Second Finality",
    metaTitle:
      "Base Crypto Payment Gateway (USDC & USDT) | {{fee_percent}} Non-Custodial Processor",
    metaDescription:
      "Accept native USDC and USDT on Base Mainnet (Chain ID 8453) with <$0.005 gas, ~2s finality, Multi-RPC circuit-breaker failover, and {{fee_percent}} atomic routing.",
    heroSubtitle:
      "Base combines Ethereum-anchored rollup security with sub-cent EIP-4844 blob gas fees and direct Coinbase ecosystem liquidity—making it the fastest-growing settlement rail for SaaS, creators, and e-commerce.",
    specs: {
      chainId: 8453,
      avgBlockTime: "2.0 seconds",
      avgGasFee: "< $0.005 USD",
      confirmationsRequired: 2,
      supportedTokens: ["Native Circle USDC", "USDT", "Circle EURC", "ETH (native)"],
      explorerUrl: "https://basescan.org",
      architectureType: "Optimistic Rollup (OP Stack / EIP-4844)",
    },
    rpcReliabilityNote:
      "Payvify reads Base Mainnet (8453) through an encrypted Multi-RPC pool with a 4,500 ms limit per call and automatic 5m/15m/60m HTTP 429 cooldown failover.",
    idealUseCases: [
      {
        title: "SaaS Micro-Billing & API Credits ($5 – $500)",
        description:
          "Because Base gas costs fractions of a penny, even $5 developer credit top-ups settle economically without card processors eating $0.30 + 2.9% (~9% effective fee).",
      },
      {
        title: "Creator Tipping & Freelancer /@username Links",
        description:
          "Clients using Coinbase Wallet, Rabby, or MetaMask complete Base USDC checkout in one click with 2-second confirmation.",
      },
      {
        title: "Testing With a Real $1 Payment",
        description:
          "payvify.io has no testnet. Pay a $1 USDC invoice on Base yourself: the network fee is under a cent, and the webhook and status checks behave exactly as they will for your customers.",
      },
    ],
    faqs: [
      {
        question: "What is the official USDC contract address verified by Payvify on Base?",
        answer:
          "Payvify verifies Circle's canonical native Base USDC contract at 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 (6 decimals).",
      },
      {
        question: "How many confirmations does Payvify require on Base Mainnet?",
        answer:
          "Payvify requires {{confirmations:base}} block {{confirmations:base,unit}} on Base Mainnet (~{{wait:base}} total wall-clock time) before marking an invoice paid and firing signed HMAC-SHA256 webhooks.",
      },
      {
        question: "Who pays the Base network gas fee during checkout?",
        answer:
          "The buyer pays the sub-cent network gas fee (<$0.005) directly from their wallet when signing the transaction. Merchants pay $0.00 in sweep or withdrawal gas.",
      },
      {
        question: "What happens if the primary Base RPC endpoint rate-limits?",
        answer:
          "Payvify's Multi-RPC Failover engine automatically trips the primary node into cooldown and completes receipt verification on secondary Base RPC nodes with zero checkout interruption.",
      },
    ],
  },
  polygon: {
    slug: "polygon",
    internalChainKey: "polygon",
    name: "Polygon Mainnet",
    badge: "Battle-Tested Retail Commerce Chain · Universal Wallet & Exchange Support",
    heroTitle:
      "Polygon Crypto Payment Gateway — Low-Fee USDC & USDT Checkout",
    metaTitle:
      "Polygon Crypto Payment Gateway (USDC & USDT) | {{fee_percent}} Non-Custodial Router",
    metaDescription:
      "Accept native USDC and USDT on Polygon Mainnet (Chain ID 137) with <$0.01 fees, WooCommerce plugin integration, HMAC webhooks, and zero custody.",
    heroSubtitle:
      "Supported by virtually every mobile wallet, fintech app, and global exchange on earth, Polygon PoS delivers reliable ~2.2-second block times and sub-cent stablecoin checkout for retail e-commerce.",
    specs: {
      chainId: 137,
      avgBlockTime: "2.2 seconds",
      avgGasFee: "< $0.01 USD",
      confirmationsRequired: 3,
      supportedTokens: ["Native Circle USDC", "Polygon USDT0", "POL (native)"],
      explorerUrl: "https://polygonscan.com",
      architectureType: "EVM Proof-of-Stake Commit Chain",
    },
    rpcReliabilityNote:
      "Polygon verification runs across prioritized aggregator and PublicNode fallback endpoints with strict block-range log scanning and automatic chain-ID verification.",
    idealUseCases: [
      {
        title: "WooCommerce & Digital Storefronts",
        description:
          "Retail shoppers worldwide already hold Polygon USDC and USDT on mobile wallets and exchanges, maximizing checkout conversion rates.",
      },
      {
        title: "Global Freelance & Agency Invoicing",
        description:
          "Clients can pay invoices directly from mobile QR scans using Direct P2P Micro-Decimal Mode without needing a desktop browser extension.",
      },
      {
        title: "Gaming, Memberships & Digital Downloads",
        description:
          "Fast {{blocks:polygon,adj}} finality unlocks instant digital license delivery via Payvify's signed webhook callbacks with zero chargeback exposure.",
      },
    ],
    faqs: [
      {
        question: "Does Payvify use native Circle USDC on Polygon instead of bridged USDC.e?",
        answer:
          "Yes. Payvify strictly whitelists Circle's native Polygon USDC contract (0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359) alongside canonical Polygon USDT (0xc2132D05D31c914a87C6611C10748AEb04B58e8F).",
      },
      {
        question: "What gas token do buyers need on Polygon?",
        answer:
          "Buyers need less than $0.01 worth of POL (formerly MATIC) in their wallet to broadcast an ERC-20 transfer or PayvifyRouter split transaction.",
      },
      {
        question: "Can I use a Ledger or Safe multisig for my Polygon merchant payouts?",
        answer:
          "Yes. Any valid 0x EVM address—including hardware wallets and Safe multisig contracts on Polygon—can be configured as your store's wallet_polygon destination.",
      },
      {
        question: "How does Payvify prevent wrong-network transfers between Polygon and Base?",
        answer:
          "Web3 wallet checkout invokes EIP-3326 wallet_switchEthereumChain to Chain ID 0x89 automatically, and /api/verify-payment rejects cross-chain hashes with WRONG_NETWORK.",
      },
    ],
  },
  arbitrum: {
    slug: "arbitrum",
    internalChainKey: "arbitrum",
    name: "Arbitrum One",
    badge: "Deepest Layer-2 DeFi Liquidity · ~1.5s Nitro Execution Finality",
    heroTitle:
      "Arbitrum One Crypto Payment Processor — High-Speed Institutional USDC & USDT",
    metaTitle:
      "Arbitrum Crypto Payment Gateway | Accept USDC & USDT With {{fee_percent}} Fee",
    metaDescription:
      "Accept native USDC and USDT0 on Arbitrum One (Chain ID 42161) with fast Nitro execution, non-custodial contract routing and Safe multisig payouts.",
    heroSubtitle:
      "Home to the deepest Layer-2 stablecoin and DeFi liquidity in Ethereum, Arbitrum One delivers sub-second sequencer responsiveness and institutional-grade B2B treasury settlement.",
    specs: {
      chainId: 42161,
      avgBlockTime: "0.25s L2 / ~1.5s receipt",
      avgGasFee: "< $0.01 USD",
      confirmationsRequired: 2,
      supportedTokens: ["Native Circle USDC", "Arbitrum USDT0", "ETH (native)"],
      explorerUrl: "https://arbiscan.io",
      architectureType: "Arbitrum Nitro Optimistic Rollup",
    },
    rpcReliabilityNote:
      "Arbitrum One requests route through dedicated Nitro sequencer and independent public RPC endpoints guarded by Payvify's circuit-breaker pool.",
    idealUseCases: [
      {
        title: "High-Value B2B Retainers & Enterprise Software ($2k – $100k+)",
        description:
          "Replace 4-day international SWIFT wires and 3.5% FX bank fees with instant $0-reserve Arbitrum USDC settlements straight into a corporate Safe multisig.",
      },
      {
        title: "Web3 Infrastructure, RPC, & Analytics SaaS",
        description:
          "Protocol teams and quantitative desks overwhelmingly hold working capital on Arbitrum One, enabling frictionless B2B invoice payment.",
      },
      {
        title: "Treasury Yield & DeFi Composability",
        description:
          "Because funds land directly in your own Arbitrum wallet immediately, your treasury team retains full sovereignty without waiting for gateway payout batches.",
      },
    ],
    faqs: [
      {
        question: "Which USDC and USDT contracts are supported on Arbitrum One?",
        answer:
          "Payvify verifies native Circle USDC (0xaf88d065e77c8cC2239327C5EDb3A432268e5831) and canonical Arbitrum USDT0 (0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9), both using 6 decimals.",
      },
      {
        question: "Is there any maximum invoice cap on Arbitrum settlements?",
        answer:
          "Each invoice can be as large as the platform maximum, {{max_invoice}} by default, and the platform can set its own limits for a coin on a network. There are no account tiers or rolling reserves, because funds never pass through a Payvify account: settlements execute peer-to-peer or via PayvifyRouter.sol on-chain.",
      },
      {
        question: "Can Payvify increase its routing fee above {{fee_percent}} unexpectedly?",
        answer:
          "Active fee settings are transparent on every invoice, and PayvifyRouter.sol compiles an immutable MAX_FEE_BPS = 500 (5.00% hard cap) directly into EVM bytecode.",
      },
      {
        question: "Are Arbitrum transactions screened for AML/sanctions compliance?",
        answer:
          "Yes. Both merchant payout wallets and incoming payer addresses are checked in real time against Payvify's AML sanctions/exploit screening database.",
      },
    ],
  },
  "bnb-chain": {
    slug: "bnb-chain",
    internalChainKey: "bsc",
    name: "BNB Smart Chain (BSC)",
    badge: "Global Retail & Cross-Border USDT Powerhouse · Chain ID 56",
    heroTitle:
      "BNB Smart Chain (BEP-20) Payment Gateway — Global USDT & USDC Settlement",
    metaTitle:
      "BNB Smart Chain (BSC / BEP-20) Crypto Payment Gateway | {{fee_percent}} Fee, No KYC",
    metaDescription:
      "Accept BEP-20 USDT and USDC on BNB Smart Chain (Chain ID 56) with 18-decimal precision, fast blocks, non-custodial settlement and a WooCommerce plugin.",
    heroSubtitle:
      "BNB Smart Chain powers massive daily retail and B2B stablecoin volume across Asia, MENA, Latin America, and Eastern Europe. Accept BEP-20 USDT and USDC directly into your own wallet at a flat {{fee_percent}} fee.",
    specs: {
      chainId: 56,
      avgBlockTime: "3.0 seconds",
      avgGasFee: "~$0.02 – $0.04 USD",
      confirmationsRequired: 3,
      supportedTokens: ["BEP-20 USDT (18 dec)", "BEP-20 USDC (18 dec)", "BNB (native, 18 dec)"],
      explorerUrl: "https://bscscan.com",
      architectureType: "EVM Proof-of-Staked-Authority (PoSA)",
    },
    rpcReliabilityNote:
      "Payvify balances BNB Smart Chain verification across official dataseed and PublicNode endpoints with BigInt 18-decimal precision normalization.",
    idealUseCases: [
      {
        title: "Cross-Border E-Commerce & International Wholesale",
        description:
          "Buyers in regions with restricted international Visa/Mastercard rails routinely pay suppliers in BEP-20 USDT with 3-second confirmation.",
      },
      {
        title: "Exchange-Direct P2P Checkout",
        description:
          "Direct P2P Micro-Decimal Mode allows buyers to withdraw or send exact 4-decimal BEP-20 amounts straight to your merchant wallet via QR code.",
      },
      {
        title: "Global Digital Services & Hosting Providers",
        description:
          "Eliminate stolen-card chargebacks on VPS hosting, VPNs, domains, and software licenses while automating provisioning via HMAC webhooks.",
      },
    ],
    faqs: [
      {
        question: "Why do BSC USDT and USDC use 18 decimals instead of 6?",
        answer:
          "Binance-Peg USDT (0x55d3...7955) and USDC (0x8AC7...580d) on BNB Smart Chain follow the 18-decimal BEP-20 convention. Payvify handles 18-decimal BigInt conversion automatically so invoice amounts always match exact USD values.",
      },
      {
        question: "How fast are BEP-20 payments confirmed on Payvify?",
        answer:
          "With 3-second block times and 3 required confirmations on BNB Smart Chain, invoices typically reach full finality and trigger merchant webhooks in ~9 seconds.",
      },
      {
        question: "Do I need a Binance account to receive BNB Smart Chain payouts?",
        answer:
          "No. Any standard non-custodial EVM wallet (Ledger, Trezor, MetaMask, Rabby, Trust Wallet, or Safe) receives BEP-20 USDC and USDT directly on Chain ID 56.",
      },
      {
        question: "Does the WooCommerce plugin support BNB Smart Chain?",
        answer:
          "Yes. The WooCommerce plugin offers all {{rail_count}} network and coin pairs Payvify accepts, including USDC, USDT and BNB on BNB Smart Chain. By default the customer chooses the coin on the payment page; you can also offer a single pair, such as USDT on BNB Smart Chain.",
      },
    ],
  },
  solana: {
    slug: "solana",
    internalChainKey: "solana",
    name: "Solana Mainnet",
    badge: "High-Throughput SVM Layer-1 · ~400ms Slot Finality & Sub-Cent SPL Fees",
    heroTitle:
      "Solana Crypto Payment Gateway — 400ms Finality, Sub-Cent Gas & Native Atomic Split",
    metaTitle:
      "Solana Crypto Payment Gateway (USDC, USDT & SOL) | {{fee_percent}} Non-Custodial",
    metaDescription:
      "Accept SPL USDC, SPL USDT and native SOL on Solana with ~0.4s confirmation, ~$0.0005 network fees, one-transaction Phantom and Solflare splits, no custody.",
    heroSubtitle:
      "Solana processes thousands of parallel transactions per second with ~400ms slot times and ~$0.0005 buyer fees. Payvify bundles {{net_percent}} merchant payout and {{fee_percent}} protocol routing into a single atomic Solana transaction—with zero intermediate custody.",
    specs: {
      chainId: "Mainnet-Beta",
      chainIdLabel: "Cluster / Network",
      avgBlockTime: "~0.4 seconds",
      avgGasFee: "~$0.0005 USD",
      confirmationsRequired: 1,
      finalityLabel: "Confirmed (~0.4s)",
      supportedTokens: [
        "SPL USDC (6 dec)",
        "SPL USDT (6 dec)",
        "SPL EURC (6 dec)",
        "Native SOL (9 dec)",
      ],
      explorerUrl: "https://solscan.io",
      architectureType: "Solana Virtual Machine (SVM) · Proof-of-History + Tower BFT",
    },
    rpcReliabilityNote:
      "Payvify verifies Solana Mainnet signatures via getTransaction (jsonParsed, commitment: confirmed, maxSupportedTransactionVersion: 0) across an encrypted Multi-RPC failover pool with automatic HTTP 429 cooldown switching.",
    idealUseCases: [
      {
        title: "High-Velocity Consumer Checkout & AI Micro-Credits",
        description:
          "Sub-millicent (~$0.0005) Solana fees make $1 to $20 AI token packs, API calls, and gaming top-ups profitable without card fixed-fee erosion.",
      },
      {
        title: "1-Click Phantom & Solflare Desktop/Mobile Checkout",
        description:
          "Buyers sign one atomic transaction transferring {{net_percent}} SPL USDC, SPL USDT, or native SOL straight to your Base58 wallet or Squads multisig.",
      },
      {
        title: "Global Creator & Freelancer Instant Payouts",
        description:
          "Add your Solana Base58 payout address in /dashboard to accept instant borderless USDC, USDT, and SOL on your /@username link.",
      },
    ],
    faqs: [
      {
        question: "Which SPL USDC and USDT token mints does Payvify verify on Solana?",
        answer:
          "Payvify strictly verifies Circle's canonical Solana USDC mint (EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v, 6 decimals) and Tether's canonical Solana USDT mint (Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB, 6 decimals), rejecting spoofed or unverified SPL mints.",
      },
      {
        question: "How does Payvify execute a {{net_percent}} / {{fee_percent}} split on Solana without holding funds?",
        answer:
          "Solana natively supports multi-instruction atomic transactions. Phantom and Solflare wallets sign a single transaction containing the {{net_percent}} transfer to your merchant ATA/wallet and the {{fee_percent}} transfer to the protocol treasury—either both succeed in the same slot or neither executes.",
      },
      {
        question: "What if my Solana merchant wallet does not have an Associated Token Account (ATA) yet?",
        answer:
          "Payvify's Solana transaction builder prepends an idempotent Associated Token Program instruction (CreateIdempotent) automatically so first-time SPL USDC or USDT settlements never fail.",
      },
      {
        question: "Are Solana Base58 addresses screened for AML compliance?",
        answer:
          "Yes. Payvify validates exact case-sensitive 32-byte Base58 encoding and screens both merchant payout wallets and transaction fee-payer signers against our real-time AML registry.",
      },
    ],
  },
  bitcoin: {
    slug: "bitcoin",
    internalChainKey: "bitcoin",
    name: "Bitcoin Mainnet",
    badge: "Sovereign Proof-of-Work Monetary Network · Native SegWit & Taproot UTXO",
    heroTitle:
      "Non-Custodial Bitcoin Payment Gateway — Direct UTXO Settlement, Zero KYC & Zero Custody",
    metaTitle:
      "Non-Custodial Bitcoin (BTC) Payment Gateway | Direct Wallet UTXO & No KYC",
    metaDescription:
      "Accept native Bitcoin (BTC) into your own SegWit (bc1q) or Taproot (bc1p) wallet with BIP-21 QR checkout, redundant Esplora verification and zero custody.",
    heroSubtitle:
      "Accept the world's largest decentralized monetary asset directly into your own hardware wallet or multisig vault. Payvify indexes Bitcoin UTXO outputs in real time across redundant Esplora providers without ever touching your private keys.",
    specs: {
      chainId: "Bitcoin L1",
      chainIdLabel: "Network Layer",
      avgBlockTime: "~10 minutes",
      avgGasFee: "~$0.80 – $2.50 USD",
      confirmationsRequired: 1,
      finalityLabel: "{{blocks:bitcoin}} (configurable)",
      supportedTokens: [
        "Native BTC (SegWit bc1q)",
        "Taproot (bc1p)",
        "Legacy (1...) / P2SH (3...)",
      ],
      explorerUrl: "https://mempool.space",
      architectureType: "SHA-256 Proof-of-Work · Native UTXO Settlement",
    },
    rpcReliabilityNote:
      "Payvify verifies 64-hex Bitcoin TXIDs and exact BigInt satoshi vout values across mempool.space and blockstream.info Esplora endpoints with instant mempool (0/{{confirmations:bitcoin}}) detection and configurable block-depth confirmation.",
    idealUseCases: [
      {
        title: "High-Ticket B2B Invoices & Sovereign Treasury Accumulation",
        description:
          "Settle $1,000 to $250,000+ international invoices directly into cold-storage SegWit or Taproot addresses with zero chargeback risk and zero wire limits.",
      },
      {
        title: "Privacy-Respecting Digital Infrastructure, Hosting & VPNs",
        description:
          "Serve Bitcoin-native customers worldwide using standard BIP-21 QR codes compatible with Sparrow, Electrum, BlueWallet, Ledger Live, and Trezor Suite.",
      },
      {
        title: "Hybrid Stablecoin + Bitcoin Checkout Optionality",
        description:
          "Offer sub-second Layer-2/Solana USDC alongside native L1 Bitcoin on a single unified store API and webhook pipeline.",
      },
    ],
    faqs: [
      {
        question: "Which Bitcoin address formats can merchants use on Payvify?",
        answer:
          "Payvify validates and supports Native SegWit Bech32 (bc1q...), Taproot Bech32m (bc1p...), Legacy P2PKH (1...), and Nested SegWit P2SH (3...) mainnet payout addresses.",
      },
      {
        question: "How does Payvify detect Bitcoin payments in the mempool before the next ~10-minute block?",
        answer:
          "As soon as a buyer broadcasts their BTC transaction, Payvify's Esplora verifier detects the unconfirmed UTXO in the mempool (0 confirmations) to update the live checkout stepper, then dispatches the signed HMAC-SHA256 paid webhook once the required block confirmation threshold is reached.",
      },
      {
        question: "How does Payvify handle Bitcoin's 546-satoshi dust limit on small orders?",
        answer:
          "Payvify enforces a strict 546-satoshi dust guard in BigInt arithmetic. If a {{fee_percent}} protocol fee output would fall below 546 satoshis, Payvify automatically routes 100% of the satoshi amount directly to the merchant output so transactions are never rejected by Bitcoin relay nodes.",
      },
      {
        question: "Does Payvify require KYC/KYB to accept native Bitcoin?",
        answer:
          "No. Payvify never holds or forwards your BTC—buyers pay your Bitcoin address directly on-chain while input prevout addresses are screened automatically for sanctions hygiene.",
      },
    ],
  },
  tron: {
    slug: "tron",
    internalChainKey: "tron",
    name: "TRON Mainnet",
    badge: "The Largest USDT Network · TRC-20 Tether and Native TRX",
    heroTitle: "TRON Payment Gateway: Accept USDT (TRC-20) and TRX Straight to Your Wallet",
    metaTitle: "TRON (TRC-20) Crypto Payment Gateway for USDT and TRX",
    metaDescription: "Accept USDT TRC-20 and TRX on TRON directly into your own wallet. Payments count once their block is final, with a flat {{fee_percent}} fee and no custody.",
    heroSubtitle: "More USDT moves on TRON than on any other network, and it is the network most exchanges and customers in emerging markets withdraw to. Payvify verifies each TRC-20 transfer from its on-chain receipt and credits the invoice once the block is solidified, about a minute after the payment is sent.",
    specs: {
      chainId: 728126428,
      chainIdLabel: "Chain ID",
      avgBlockTime: "~3 seconds",
      avgGasFee: "~$1–4 per USDT transfer, TRX often free",
      confirmationsRequired: 1,
      finalityLabel: "Solidified block (~1 minute)",
      supportedTokens: [
        "USDT (TRC-20)",
        "TRX (native)",
      ],
      explorerUrl: "https://tronscan.org",
      architectureType: "Delegated Proof-of-Stake · Account model with TRC-20 tokens",
    },
    rpcReliabilityNote: "Payvify reads TRON through free public APIs with no key: the wallet and walletsolidity HTTP APIs (PublicNode first, TronGrid second) for receipts, and TRON's EVM-style JSON-RPC for finding USDT transfers to a store's address. A USDT payment is read from the Transfer event in the receipt, never from the call data, so a transfer that ran out of energy can never be mistaken for a payment.",
    idealUseCases: [
      {
        title: "Customers who hold USDT on exchanges",
        description: "Binance, OKX, Bybit and most exchanges withdraw USDT on TRON by default. Accepting TRC-20 lets these customers pay without moving funds to another network first.",
      },
      {
        title: "Emerging-market and cross-border sales",
        description: "Where cards are declined or international transfers are slow, USDT on TRON is often the payment method customers already use. The invoice is in dollars and settles in about a minute.",
      },
      {
        title: "Digital services, hosting and subscriptions",
        description: "Each invoice gets its own exact amount, so a store can take many TRON payments to one address and every payment is matched to the right order automatically.",
      },
    ],
    faqs: [
      {
        question: "How does Payvify know a TRON payment is final?",
        answer: "A TRON payment is counted only once its block is solidified, which TRON's walletsolidity API reports about a minute after inclusion. A solidified block cannot be reorganised, so a payment marked paid stays paid.",
      },
      {
        question: "Do customers need to paste a transaction ID?",
        answer: "Not for USDT: Payvify finds the transfer to your address by its exact amount. For TRX, and for any payment you want checked at once, the customer can paste the 64-character transaction ID on the checkout page.",
      },
      {
        question: "How is the {{fee_percent}} fee collected on TRON?",
        answer: "A TRON wallet pays one recipient per transfer, so the whole payment goes to your address and the {{fee_percent}} is added to your Payvify fee balance. When the balance reaches {{fee_limit}}, TRON payments pause until you pay it in USDC or USDT.",
      },
      {
        question: "Which TRON address can I use?",
        answer: "Any TRON account address (34 characters, starting with T). Payvify checks its checksum when you save it, so a mistyped address is refused instead of receiving your customers' payments.",
      },
    ],
  },
  litecoin: {
    slug: "litecoin",
    internalChainKey: "litecoin",
    name: "Litecoin Mainnet",
    badge: "Fast, Low-Fee UTXO Payments · Native LTC",
    heroTitle: "Litecoin Payment Gateway: Accept LTC Straight to Your Wallet",
    metaTitle: "Litecoin (LTC) Payment Gateway with No Custody",
    metaDescription: "Accept Litecoin directly into your own LTC wallet. Each payment is matched by its exact amount and counted after {{blocks:litecoin,word}}, about {{wait:litecoin,word}}. {{fee_percent}} fee.",
    heroSubtitle: "Litecoin keeps Bitcoin's model with blocks every two and a half minutes and fees of about a cent. Payvify prices each invoice in LTC at the live rate, finds the payment to your address by its exact amount and counts it after {{confirmations:litecoin,noun,word}}.",
    specs: {
      chainId: "Litecoin L1",
      chainIdLabel: "Network Layer",
      avgBlockTime: "~2.5 minutes",
      avgGasFee: "~$0.01",
      confirmationsRequired: 2,
      finalityLabel: "2 blocks (~5 minutes, configurable)",
      supportedTokens: [
        "Native LTC (ltc1 SegWit)",
        "Legacy L... and P2SH M...",
      ],
      explorerUrl: "https://litecoinspace.org",
      architectureType: "Scrypt Proof-of-Work · UTXO model",
    },
    rpcReliabilityNote: "Payvify verifies Litecoin through Litecoin Space, which runs the same open-source Esplora API as mempool.space. Payments are matched by the exact litoshi amount sent to your address, confirmations are counted from the chain tip, and the sending addresses are screened against sanctions lists.",
    idealUseCases: [
      {
        title: "Low-fee payments from crypto-native customers",
        description: "LTC costs about a cent to send, which makes it practical for small orders that Bitcoin fees would make expensive.",
      },
      {
        title: "Digital goods with fast delivery",
        // Worded so the verb agrees at any count ("one block" as well as "two blocks").
        description:
          "Payvify counts a payment after {{blocks:litecoin,word}}, about {{wait:litecoin,word}}, so licences and downloads can be delivered shortly after payment.",
      },
      {
        title: "An alternative for Bitcoin holders",
        description: "Customers who keep a mix of coins can pay in LTC from the same wallets they use for Bitcoin.",
      },
    ],
    faqs: [
      {
        question: "Which Litecoin addresses does Payvify accept?",
        answer: "SegWit addresses starting with ltc1, and legacy addresses starting with L or M. Old 3... addresses are refused because they are also valid Bitcoin addresses, and a Bitcoin address pasted by mistake would lose the payment.",
      },
      {
        question: "How many confirmations does a Litecoin payment need?",
        answer: "Payvify waits for {{blocks:litecoin,word}}, about {{wait:litecoin,word}}. Two is the default, and the platform operator can set a different number in the admin.",
      },
      {
        question: "How is the {{fee_percent}} fee collected on Litecoin?",
        answer: "The full payment goes to your address and the {{fee_percent}} is added to your fee balance, as for Bitcoin. Litecoin payments pause if the balance reaches {{fee_limit}} and resume as soon as it is paid.",
      },
    ],
  },
  dogecoin: {
    slug: "dogecoin",
    internalChainKey: "dogecoin",
    name: "Dogecoin Mainnet",
    badge: "One-Minute Blocks · Native DOGE",
    heroTitle: "Dogecoin Payment Gateway: Accept DOGE Straight to Your Wallet",
    metaTitle: "Dogecoin (DOGE) Payment Gateway with No Custody",
    metaDescription: "Accept Dogecoin directly into your own DOGE wallet, priced at the live rate and counted after {{confirmations:dogecoin,word}} one-minute {{blocks:dogecoin,unit}}. {{fee_percent}} fee, no custody, no chargebacks.",
    heroSubtitle: "Dogecoin has one of the largest communities of everyday crypto spenders. Payvify prices each invoice in DOGE at the live rate, matches the payment to your address and counts it after {{confirmations:dogecoin,word}} one-minute {{blocks:dogecoin,unit}}.",
    specs: {
      chainId: "Dogecoin L1",
      chainIdLabel: "Network Layer",
      avgBlockTime: "~1 minute",
      avgGasFee: "~$0.01",
      confirmationsRequired: 6,
      finalityLabel: "6 blocks (~6 minutes, configurable)",
      supportedTokens: [
        "Native DOGE (D... and A.../9... addresses)",
      ],
      explorerUrl: "https://dogechain.com",
      architectureType: "Scrypt Proof-of-Work (merge-mined with Litecoin) · UTXO model",
    },
    rpcReliabilityNote: "Payvify verifies Dogecoin through dogechain.com's free API, converting each answer to exact koinu amounts without floating point. Address searches are limited to one every fifteen seconds per invoice to stay within the API's limits; a pasted transaction ID is checked at once.",
    idealUseCases: [
      {
        title: "Community and creator sales",
        description: "Accept the coin your audience already holds, at a fee of about a cent per payment.",
      },
      {
        title: "Small online orders",
        description: "Low network fees make DOGE practical for purchases of a few dollars.",
      },
      {
        title: "Tips and donations",
        description: "Pair Dogecoin with your public payment page to receive tips of any size.",
      },
    ],
    faqs: [
      {
        question: "How long does a Dogecoin payment take to count?",
        answer: "Payvify waits for {{blocks:dogecoin,word}}, about {{wait:dogecoin,word}}. Six is the default, and the operator can change the number in the admin.",
      },
      {
        question: "Is the DOGE amount fixed when the invoice is created?",
        answer: "Yes. The dollar amount is converted to DOGE at the live market rate when the customer chooses Dogecoin, and the customer sends exactly that amount.",
      },
      {
        question: "How is the {{fee_percent}} fee collected on Dogecoin?",
        answer: "It is added to your fee balance, as for Bitcoin and Litecoin; the payment itself goes in full to your address.",
      },
    ],
  },
};

export const NETWORKS_COMMERCIAL_LIST = Object.values(NETWORKS_COMMERCIAL_DATA);
