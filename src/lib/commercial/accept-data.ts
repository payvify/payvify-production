export interface SupportedAssetNetworkRow {
  network: string;
  chainSlug?: string;
  chainId: number | string;
  decimals: number;
  finality: string;
  avgGas: string;
  contractNote: string;
}

export interface AcceptTokenEntry {
  slug: "usdc" | "usdt" | "eurc" | "sol" | "btc";
  symbol: string;
  name: string;
  badge: string;
  heroTitle: string;
  metaTitle: string;
  metaDescription: string;
  heroSubtitle: string;
  pegAndVolatilityProfile: string;
  settlementSpeed: string;
  typicalGasRange: string;
  whyMerchantsChoose: Array<{
    title: string;
    description: string;
  }>;
  supportedNetworks: SupportedAssetNetworkRow[];
  sampleMonthlyVolumeUsd: number;
  faqs: Array<{
    question: string;
    answer: string;
  }>;
}

export const ACCEPT_TOKENS_DATA: Record<AcceptTokenEntry["slug"], AcceptTokenEntry> = {
  usdc: {
    slug: "usdc",
    symbol: "USDC",
    name: "USD Coin",
    badge: "Circle Regulated Reserve Dollar · Native Multi-Chain ERC-20",
    heroTitle:
      "Accept USDC Payments With 0.5% Flat Fee — Non-Custodial & No KYC",
    metaTitle:
      "Accept USDC Payments (0.5% Fee) | Non-Custodial Merchant Gateway — No KYC",
    metaDescription:
      "Accept native Circle USDC on Base, Solana, Polygon, Arbitrum One, and BNB Smart Chain with 0.5% atomic settlement, zero custody, zero chargebacks, and instant payout.",
    heroSubtitle:
      "Settle digital US dollars directly from customer Web3 or mobile wallets into your own hardware wallet or Safe multisig in ~2 seconds. Zero rolling reserves, zero FX spread, and zero custodial freezes.",
    pegAndVolatilityProfile:
      "1:1 USD-pegged fiat-backed stablecoin issued by Circle with monthly Big-Four reserve attestations held in short-duration U.S. Treasuries and cash.",
    settlementSpeed: "~1.8 – 2.2 seconds on Layer-2",
    typicalGasRange: "$0.002 – $0.015",
    whyMerchantsChoose: [
      {
        title: "Institutional Dollar Treasury Standard",
        description:
          "Circle Native USDC eliminates crypto price volatility at checkout so a $250 SaaS invoice settles as $248.75 net USD value straight into your corporate wallet.",
      },
      {
        title: "Canonical Contract Whitelisting",
        description:
          "Payvify strictly verifies official Circle native token contracts (such as 0x8335...2913 on Base and 0xaf88...5831 on Arbitrum), rejecting counterfeit or deprecated bridged tokens.",
      },
      {
        title: "Sub-Cent Layer-2 Buyer Experience",
        description:
          "Buyers on Base, Polygon, and Arbitrum pay less than one cent in network gas and complete payment via 1-click EIP-1193 wallet prompt or EIP-681 mobile QR scan.",
      },
    ],
    supportedNetworks: [
      {
        network: "Base Mainnet",
        chainSlug: "base",
        chainId: 8453,
        decimals: 6,
        finality: "~2 sec",
        avgGas: "<$0.005",
        contractNote: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913 (Native Circle)",
      },
      {
        network: "Solana Mainnet",
        chainSlug: "solana",
        chainId: "Mainnet-Beta",
        decimals: 6,
        finality: "~0.4 sec",
        avgGas: "~$0.0005",
        contractNote: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v (Canonical Circle SPL)",
      },
      {
        network: "Polygon Mainnet",
        chainSlug: "polygon",
        chainId: 137,
        decimals: 6,
        finality: "~2.2 sec",
        avgGas: "<$0.01",
        contractNote: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359 (Native Circle)",
      },
      {
        network: "Arbitrum One",
        chainSlug: "arbitrum",
        chainId: 42161,
        decimals: 6,
        finality: "~1.5 sec",
        avgGas: "<$0.01",
        contractNote: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831 (Native Circle)",
      },
      {
        network: "BNB Smart Chain",
        chainSlug: "bnb-chain",
        chainId: 56,
        decimals: 18,
        finality: "~3 sec",
        avgGas: "~$0.03",
        contractNote: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d (Binance-Peg)",
      },
    ],
    sampleMonthlyVolumeUsd: 25000,
    faqs: [
      {
        question: "Does Payvify accept bridged USDC.e or only canonical native USDC?",
        answer:
          "Payvify enforces canonical native Circle USDC contract addresses on Base, Polygon, and Arbitrum One so merchants never accumulate fragmented or deprecated bridged liquidity.",
      },
      {
        question: "How fast do USDC payments arrive in my payout wallet?",
        answer:
          "Funds transfer directly to your configured 0x wallet inside the customer's own transaction—typically confirming in 1.5 to 3 seconds on Layer-2 EVM networks.",
      },
      {
        question: "Can buyers pay a USDC invoice from Coinbase, Binance, or a mobile wallet?",
        answer:
          "Yes. Desktop users can execute 1-click Web3 router settlement, while mobile wallet and exchange senders can use Direct P2P Micro-Decimal Mode with exact 4-decimal matching.",
      },
      {
        question: "How does Payvify handle 6-decimal vs. 18-decimal USDC differences?",
        answer:
          "Payvify normalizes all token unit calculations on the server using viem parseUnits() against each chain's exact decimals (6 on Base/Polygon/Arbitrum, 18 on BNB Chain) to prevent rounding errors.",
      },
    ],
  },
  usdt: {
    slug: "usdt",
    symbol: "USDT",
    name: "Tether USD",
    badge: "World's Most Liquid Global Settlement Dollar · Emerging Market Standard",
    heroTitle:
      "Accept USDT Payments Globally With 0.5% Atomic Routing & Zero Custody",
    metaTitle:
      "Accept USDT (Tether) Payments | 0.5% Non-Custodial Crypto Gateway — No KYC",
    metaDescription:
      "Accept USDT across BNB Smart Chain, Solana, Polygon, Arbitrum One, and Base with 0.5% non-custodial atomic settlement, HMAC webhooks, and WooCommerce plugin.",
    heroSubtitle:
      "Tap into over $120B+ of global Tether liquidity across Latin America, Europe, MENA, and APAC. Accept instant USDT checkout without card FX markups, cross-border rejections, or custodial holding pools.",
    pegAndVolatilityProfile:
      "1:1 USD-pegged stablecoin with the deepest global exchange and peer-to-peer liquidity across emerging and cross-border B2B markets.",
    settlementSpeed: "~0.4 – 3.0 seconds",
    typicalGasRange: "$0.0005 – $0.03",
    whyMerchantsChoose: [
      {
        title: "Unmatched Emerging-Market Buyer Reach",
        description:
          "Millions of international freelancers, B2B importers, and retail buyers hold USDT on BNB Smart Chain, Solana, Polygon, and Arbitrum as their primary digital dollar account.",
      },
      {
        title: "SafeERC20 & Canonical SPL Mint Verification",
        description:
          "PayvifyRouter.sol uses OpenZeppelin SafeERC20 on EVM while our Solana engine strictly verifies Tether's canonical SPL mint (Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB).",
      },
      {
        title: "Eliminate 4.5% Cross-Border Card Declines",
        description:
          "International cards suffer 15%–30% false fraud declines and steep FX fees. On-chain USDT settles deterministically from any country in seconds.",
      },
    ],
    supportedNetworks: [
      {
        network: "BNB Smart Chain",
        chainSlug: "bnb-chain",
        chainId: 56,
        decimals: 18,
        finality: "~3 sec",
        avgGas: "~$0.03",
        contractNote: "0x55d398326f99059fF775485246999027B3197955 (BEP-20 USDT)",
      },
      {
        network: "Solana Mainnet",
        chainSlug: "solana",
        chainId: "Mainnet-Beta",
        decimals: 6,
        finality: "~0.4 sec",
        avgGas: "~$0.0005",
        contractNote: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB (Canonical Tether SPL)",
      },
      {
        network: "Polygon Mainnet",
        chainSlug: "polygon",
        chainId: 137,
        decimals: 6,
        finality: "~2.2 sec",
        avgGas: "<$0.01",
        contractNote: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F (Polygon USDT0)",
      },
      {
        network: "Arbitrum One",
        chainSlug: "arbitrum",
        chainId: 42161,
        decimals: 6,
        finality: "~1.5 sec",
        avgGas: "<$0.01",
        contractNote: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9 (Arbitrum USDT0)",
      },
      {
        network: "Base Mainnet",
        chainSlug: "base",
        chainId: 8453,
        decimals: 6,
        finality: "~2 sec",
        avgGas: "<$0.005",
        contractNote: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2 (Base USDT)",
      },
    ],
    sampleMonthlyVolumeUsd: 40000,
    faqs: [
      {
        question: "Which network is most popular for retail USDT e-commerce orders?",
        answer:
          "BNB Smart Chain (BEP-20) and Polygon account for high retail USDT checkout volume due to near-universal exchange withdrawal support and low ~$0.01–$0.03 transaction fees.",
      },
      {
        question: "Is PayvifyRouter.sol safe with USDT's non-standard ERC-20 ABI?",
        answer:
          "Yes. PayvifyRouter.sol imports OpenZeppelin v5 SafeERC20 (safeTransferFrom and safeTransfer), ensuring full compatibility with tokens that omit boolean return values.",
      },
      {
        question: "Can I route BNB Chain USDT to a different treasury wallet than Base USDC?",
        answer:
          "Yes. Developer & Store Mode lets you configure distinct per-network EVM payout addresses (wallet_base, wallet_polygon, wallet_arbitrum, wallet_bsc) protected by 2FA Wallet-Locks.",
      },
      {
        question: "Are there any withdrawal fees to move my USDT?",
        answer:
          "Zero. Because Payvify never holds your USDT, 99.5% is already inside your own wallet the moment the invoice confirms.",
      },
    ],
  },
  eurc: {
    slug: "eurc",
    symbol: "EURC",
    name: "Euro Coin",
    badge: "Euro stablecoin by Circle · Invoice in euros, get paid in euros",
    heroTitle:
      "Accept EURC (Euro Coin) Payments — Invoice in Euros, 0.5% Non-Custodial",
    metaTitle:
      "Accept EURC (Euro Coin) Payments | Non-Custodial Euro Stablecoin Checkout",
    metaDescription:
      "Bill customers in euros and receive EURC straight into your own wallet on Base or Solana. 0.5% fee, no custody, and no dollar conversion on a euro invoice.",
    heroSubtitle:
      "For merchants, SaaS vendors and agencies that price in euros. A euro invoice is paid in exactly that many EURC, sent from the customer's wallet to yours on Base or Solana.",
    pegAndVolatilityProfile:
      "Euro-pegged stablecoin issued by Circle. Payvify counts 1 EURC as 1 euro, the same way it counts 1 USDC as 1 dollar; the token's market price can differ slightly from the peg.",
    settlementSpeed: "Seconds on Base and Solana",
    typicalGasRange: "<$0.01",
    whyMerchantsChoose: [
      {
        title: "Euro invoices without a dollar detour",
        description:
          "State the amount in euros and the customer pays exactly that many EURC. Nothing is converted to dollars and back along the way.",
      },
      {
        title: "Paid into your own wallet",
        description:
          "The customer's transaction sends EURC to your wallet and the 0.5% fee to Payvify in the same step: through the router contract on Base, as two transfers on Solana. Payvify never holds the payment.",
      },
      {
        title: "No banking hours",
        description:
          "A stablecoin transfer confirms in seconds on a Sunday exactly as it does on a Tuesday.",
      },
    ],
    supportedNetworks: [
      {
        network: "Base Mainnet",
        chainSlug: "base",
        chainId: 8453,
        decimals: 6,
        finality: "~2 sec",
        avgGas: "<$0.01",
        contractNote: "0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42 (EURC issued by Circle)",
      },
      {
        network: "Solana Mainnet",
        chainSlug: "solana",
        chainId: "Mainnet-Beta",
        decimals: 6,
        finality: "~1 sec",
        avgGas: "~$0.0005",
        contractNote: "HzwqbKZw8HxMN6bF2yFZNrht3c2iXXzpKcFu7uBEDKtr (EURC issued by Circle)",
      },
    ],
    sampleMonthlyVolumeUsd: 30000,
    faqs: [
      {
        question: "On which networks can I accept EURC?",
        answer:
          "Base and Solana: the two networks Payvify serves on which Circle issues EURC. Circle does not issue EURC on Polygon, Arbitrum or BNB Smart Chain, so it is not offered there.",
      },
      {
        question: "Is the invoice amount in euros or in dollars?",
        answer:
          "Either. Create the invoice with amount_currency set to EUR and the customer pays exactly that many EURC. Without it the amount is read as US dollars and converted to euros at the live rate when the invoice is created. Reports and fees use the dollar value recorded at that moment.",
      },
      {
        question: "What is EURC?",
        answer:
          "A euro-pegged stablecoin issued by Circle, the company that issues USDC. Circle's own documentation describes how it is backed and regulated.",
      },
      {
        question: "Can one store accept both EURC and USDC?",
        answer:
          "Yes. The currency is chosen per invoice, so a store can bill European customers in EURC and others in USDC or USDT with the same payout wallet.",
      },
    ],
  },
  sol: {
    slug: "sol",
    symbol: "SOL",
    name: "Solana",
    badge: "Native Solana Layer-1 Settlement Asset · ~400ms Slot Finality",
    heroTitle:
      "Accept SOL Payments With 0.5% Flat Fee — Non-Custodial, Settled in Seconds",
    metaTitle:
      "Accept Solana (SOL) Payments | 0.5% Non-Custodial Gateway — No KYC",
    metaDescription:
      "Accept native SOL and SPL USDC/USDT on Solana Mainnet with ~0.4s confirmation, ~$0.0005 buyer fees, Phantom/Solflare 1-click atomic splits, and zero custody.",
    heroSubtitle:
      "Settle native SOL (9 decimals / lamports) directly into your self-custodied Base58 wallet or Squads multisig in ~400 milliseconds. Buyers pay ~$0.0005 in network fees and complete checkout in one Phantom or Solflare click.",
    pegAndVolatilityProfile:
      "Market-priced native utility and settlement asset of Solana Mainnet (1 SOL = 1,000,000,000 lamports), converted from USD invoice totals via live cached spot quotes and locked for the invoice window.",
    settlementSpeed: "~0.4 seconds (Confirmed Slot)",
    typicalGasRange: "~$0.0005",
    whyMerchantsChoose: [
      {
        title: "400ms Sub-Second Buyer Experience",
        description:
          "Solana's Proof-of-History and parallel SVM runtime confirm native SOL transfers in under half a second—faster than tapping a physical contactless card.",
      },
      {
        title: "Atomic Multi-Instruction 99.5% / 0.5% Split",
        description:
          "Phantom and Solflare sign a single atomic SystemProgram transaction sending 99.5% of lamports directly to your Base58 wallet and 0.5% to the protocol treasury.",
      },
      {
        title: "Pair With SPL USDC & USDT on One Store",
        description:
          "Configure a single Solana Base58 payout address in /dashboard to accept native SOL alongside zero-volatility SPL USDC and SPL USDT simultaneously.",
      },
    ],
    supportedNetworks: [
      {
        network: "Solana Mainnet",
        chainSlug: "solana",
        chainId: "Mainnet-Beta",
        decimals: 9,
        finality: "~0.4 sec",
        avgGas: "~$0.0005",
        contractNote: "Native SOL (SystemProgram.transfer · 10^9 Lamports)",
      },
    ],
    sampleMonthlyVolumeUsd: 30000,
    faqs: [
      {
        question: "How does Payvify calculate exact SOL amounts for USD-priced invoices?",
        answer:
          "When a buyer locks an invoice in SOL, Payvify fetches a live aggregated SOL/USD spot rate, computes exact 9-decimal lamports using BigInt arithmetic, and locks that quote for the invoice expiration window.",
      },
      {
        question: "Which Solana wallets are supported at checkout?",
        answer:
          "Desktop and mobile buyers can pay in 1 click using Phantom or Solflare, or scan the standard Solana Pay QR code from Backpack, Glow, Ledger Live, or any Solana mobile wallet.",
      },
      {
        question: "Does Payvify load heavy Solana JavaScript libraries on public pages?",
        answer:
          "No. @solana/web3.js is dynamically imported strictly when a buyer clicks the Phantom/Solflare wallet button on an active Solana invoice, keeping merchant and SEO pages ultra-fast.",
      },
      {
        question: "How are Solana transactions verified on the server?",
        answer:
          "Payvify calls getTransaction (jsonParsed, commitment: confirmed) across an encrypted Multi-RPC failover pool, verifying meta.err === null, exact preBalances/postBalances lamport deltas, anti-replay uniqueness, and signer AML status.",
      },
    ],
  },
  btc: {
    slug: "btc",
    symbol: "BTC",
    name: "Bitcoin",
    badge: "Original Proof-of-Work Digital Reserve Asset · Direct SegWit & Taproot UTXO",
    heroTitle:
      "Accept Bitcoin (BTC) Payments Directly to Your Wallet — Zero Custody & No KYC",
    metaTitle:
      "Accept Bitcoin (BTC) Payments | Non-Custodial Direct UTXO Gateway — No KYC",
    metaDescription:
      "Accept native Bitcoin (BTC) directly into your SegWit (bc1q) or Taproot (bc1p) cold storage wallet with BIP-21 QR codes, redundant Esplora verification, and zero custody.",
    heroSubtitle:
      "Receive native Layer-1 Bitcoin (1 BTC = 100,000,000 satoshis) straight into your own hardware wallet without third-party custodians, KYB underwriting queues, or withdrawal thresholds.",
    pegAndVolatilityProfile:
      "Decentralized capped-supply (21,000,000 BTC) Proof-of-Work monetary asset. USD invoice totals lock to exact integer satoshis at checkout creation with 546-satoshi dust-limit protection.",
    settlementSpeed: "Instant Mempool (0/1) · ~10m Block",
    typicalGasRange: "~$0.80 – $2.50",
    whyMerchantsChoose: [
      {
        title: "True Cold-Storage Self-Custody (bc1q & bc1p)",
        description:
          "Point your Payvify store directly to a Ledger, Trezor, Coldcard, or multisig SegWit/Taproot address—funds never sit on an exchange or gateway balance sheet.",
      },
      {
        title: "Universal BIP-21 QR & Satoshi Precision",
        description:
          "Hosted checkout renders a standards-compliant bitcoin:<address>?amount=<btc> QR code alongside copyable BTC and integer satoshi amounts.",
      },
      {
        title: "Zero VPS or Full-Node Maintenance",
        description:
          "Get sovereign direct-to-wallet Bitcoin verification backed by redundant Esplora providers (mempool.space + blockstream.info) without maintaining a 600GB+ Bitcoin node.",
      },
    ],
    supportedNetworks: [
      {
        network: "Bitcoin Mainnet",
        chainSlug: "bitcoin",
        chainId: "Bitcoin L1",
        decimals: 8,
        finality: "1 block (~10m)",
        avgGas: "~$0.80 – $2.50",
        contractNote: "Native UTXO · SegWit (bc1q), Taproot (bc1p), P2PKH/P2SH",
      },
    ],
    sampleMonthlyVolumeUsd: 50000,
    faqs: [
      {
        question: "How does Payvify verify Bitcoin payments without running custodial deposit wallets?",
        answer:
          "Buyers broadcast standard Bitcoin transactions directly to your configured Bitcoin payout address. Payvify queries redundant Esplora indexers (mempool.space and blockstream.info) to verify the 64-hex TXID, exact vout satoshi value, anti-replay uniqueness, and block confirmation depth.",
      },
      {
        question: "What happens while a Bitcoin payment is waiting for its first block confirmation?",
        answer:
          "Payvify detects unconfirmed transactions in the Bitcoin mempool immediately (0 confirmations) and updates the live checkout status to 'Seen in Mempool — Waiting for 1 Block Confirmation' so buyers never wonder if their transfer went through.",
      },
      {
        question: "Are SegWit (bc1q) and Taproot (bc1p) Bitcoin addresses supported?",
        answer:
          "Yes. Payvify's validator supports Native SegWit Bech32 (bc1q...), Taproot Bech32m (bc1p...), Legacy Base58 (1...), and P2SH (3...) mainnet addresses while rejecting mixed-case or testnet strings.",
      },
      {
        question: "Can a Bitcoin payment ever be reversed via a credit card-style chargeback?",
        answer:
          "No. Confirmed Bitcoin Proof-of-Work blocks are thermodynamically irreversible, eliminating friendly fraud and $15–$25 processor dispute penalties.",
      },
    ],
  },
};

export const ACCEPT_TOKEN_LIST = Object.values(ACCEPT_TOKENS_DATA);
