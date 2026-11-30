/**
 * The /accept/[token] pages. Values the super admin sets are written as
 * settings tokens (settings-text.ts), never as literals: the fee
 * ({{fee_percent}}, {{net_percent}}, {{net_of:250}}), the fee balance limit
 * ({{fee_limit}}) and the confirmations a network waits for
 * ({{confirmations:polygon,noun}}). The page and its metadata replace them
 * with the current values. Rendered at WRITTEN_SETTINGS_TEXT_VALUES, the text
 * is the text as it was written. Finality times next to a block count
 * ("2 blocks (~5 minutes)") stay literal: the page shows only the count when
 * the platform requires a different one (finalityForLiveCount).
 */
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
  slug: "usdc" | "usdt" | "eurc" | "sol" | "btc" | "eth" | "pol" | "bnb" | "trx" | "ltc" | "doge";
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
      "Accept USDC Payments With {{fee_percent}} Flat Fee — Non-Custodial & No KYC",
    metaTitle:
      "Accept USDC Payments ({{fee_percent}} Fee) | Non-Custodial Merchant Gateway — No KYC",
    metaDescription:
      "Accept native Circle USDC on Base, Solana, Polygon, Arbitrum One and BNB Smart Chain with a {{fee_percent}} on-chain split, zero custody and zero chargebacks.",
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
          "Circle Native USDC eliminates crypto price volatility at checkout so a $250 SaaS invoice settles as {{net_of:250}} net USD value straight into your corporate wallet.",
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
          "Funds transfer directly to your configured payout wallet inside the customer's own transaction—typically confirming in 1.5 to 3 seconds on Layer-2 EVM networks and in about a second on Solana.",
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
      "Accept USDT Payments Globally With a {{fee_percent}} Fee & Zero Custody",
    metaTitle:
      "Accept USDT (Tether) Payments | {{fee_percent}} Non-Custodial Crypto Gateway — No KYC",
    metaDescription:
      "Accept USDT on TRON (TRC-20), BNB Smart Chain, Solana, Polygon, Arbitrum One and Base, straight to your wallet, with a flat {{fee_percent}} fee and signed webhooks.",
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
      {
        network: "TRON Mainnet",
        chainSlug: "tron",
        chainId: 728126428,
        decimals: 6,
        finality: "Solidified (~1 minute)",
        avgGas: "~$1–4 (energy)",
        contractNote: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t (TRC-20 USDT, verified from the Transfer event)",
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
          "Zero. Payvify never holds your USDT: your share is already inside your own wallet the moment the invoice confirms. On TRON the whole payment arrives and the {{fee_percent}} is added to your fee balance instead.",
      },
    ],
  },
  eurc: {
    slug: "eurc",
    symbol: "EURC",
    name: "Euro Coin",
    badge: "Euro stablecoin by Circle · Invoice in euros, get paid in euros",
    heroTitle:
      "Accept EURC (Euro Coin) Payments — Invoice in Euros, {{fee_percent}} Non-Custodial",
    metaTitle:
      "Accept EURC (Euro Coin) Payments | Non-Custodial Euro Stablecoin Checkout",
    metaDescription:
      "Bill customers in euros and receive EURC straight into your own wallet on Base or Solana. {{fee_percent}} fee, no custody, and no dollar conversion on a euro invoice.",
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
          "On Solana the customer's transaction sends EURC to your wallet and the {{fee_percent}} fee to Payvify as two transfers in the same step. On Base the router contract does the same only when it lists EURC; otherwise you receive the full amount and the fee goes on your fee balance. Payvify never holds the payment.",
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
      "Accept SOL Payments With {{fee_percent}} Flat Fee — Non-Custodial, Settled in Seconds",
    metaTitle:
      "Accept Solana (SOL) Payments | {{fee_percent}} Non-Custodial Gateway — No KYC",
    metaDescription:
      "Accept native SOL and SPL USDC/USDT on Solana with ~0.4s confirmation, ~$0.0005 buyer fees, one-click Phantom and Solflare splits and zero custody.",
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
        title: "Atomic Multi-Instruction {{net_percent}} / {{fee_percent}} Split",
        description:
          "Phantom and Solflare sign a single atomic SystemProgram transaction sending {{net_percent}} of lamports directly to your Base58 wallet and {{fee_percent}} to the protocol treasury.",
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
      "Accept native Bitcoin (BTC) into your own SegWit (bc1q) or Taproot (bc1p) cold storage wallet with BIP-21 QR codes, Esplora verification and zero custody.",
    heroSubtitle:
      "Receive native Layer-1 Bitcoin (1 BTC = 100,000,000 satoshis) straight into your own hardware wallet without third-party custodians, KYB underwriting queues, or withdrawal thresholds.",
    pegAndVolatilityProfile:
      "Decentralized capped-supply (21,000,000 BTC) Proof-of-Work monetary asset. USD invoice totals lock to exact integer satoshis at checkout creation with 546-satoshi dust-limit protection.",
    settlementSpeed: "Instant Mempool (0/{{confirmations:bitcoin}}) · ~10m Block",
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
          "Payvify detects unconfirmed transactions in the Bitcoin mempool immediately (0 confirmations) and updates the live checkout status to 'Detected in the Bitcoin mempool — waiting for {{confirmations:bitcoin}} block {{confirmations:bitcoin,unit}}' so buyers never wonder if their transfer went through.",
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
  eth: {
    slug: "eth",
    symbol: "ETH",
    name: "Ether",
    badge: "Native coin of Base and Arbitrum One · Paid straight to your wallet",
    heroTitle: "Accept ETH Payments on Base and Arbitrum One",
    metaTitle: "Accept ETH Payments on Base and Arbitrum",
    metaDescription:
      "Accept ETH on Base and Arbitrum One straight into your own wallet: priced at the live rate, matched by transaction hash, {{fee_percent}} fee on your fee balance.",
    heroSubtitle:
      "Customers pay in ETH on Base or Arbitrum One, two Ethereum layer-2 networks where a transfer costs about a cent. Payvify converts your invoice to ETH at the live rate, checks the payment on-chain and marks the invoice paid after two confirmations. The ETH goes straight to your address.",
    pegAndVolatilityProfile:
      "Market-priced native coin (18 decimals, counted in wei). The dollar or euro amount is converted to ETH at the live rate when the customer chooses ETH, and that ETH amount stays fixed for the invoice window. Without a live price, no ETH invoice is created.",
    settlementSpeed: "Seconds · 2 confirmations",
    typicalGasRange: "About $0.01",
    whyMerchantsChoose: [
      {
        title: "The coin many crypto customers already hold",
        description:
          "Customers with ETH on Base or Arbitrum can pay without swapping it into a stablecoin first.",
      },
      {
        title: "Layer-2 fees, not mainnet fees",
        description:
          "On Base and Arbitrum One an ETH transfer costs about a cent, so even small orders are practical.",
      },
      {
        title: "One address for ETH and stablecoins",
        description:
          "Your Base and Arbitrum payout addresses receive ETH, USDC and USDT alike. Payvify never holds any of it.",
      },
    ],
    supportedNetworks: [
      {
        network: "Base Mainnet",
        chainSlug: "base",
        chainId: 8453,
        decimals: 18,
        finality: "2 blocks (~4 sec)",
        avgGas: "<$0.01",
        contractNote: "Native ETH, no token contract · any 0x address",
      },
      {
        network: "Arbitrum One",
        chainSlug: "arbitrum",
        chainId: 42161,
        decimals: 18,
        finality: "2 blocks (~1 sec)",
        avgGas: "~$0.01",
        contractNote: "Native ETH, no token contract · any 0x address",
      },
    ],
    sampleMonthlyVolumeUsd: 20000,
    faqs: [
      {
        question: "Which networks can customers pay ETH on?",
        answer:
          "Base and Arbitrum One. ETH sent on Ethereum mainnet or on any other network does not pay a Payvify invoice, so the payment page names the network and asks the customer's browser wallet to switch to it.",
      },
      {
        question: "How is the {{fee_percent}} fee collected on ETH?",
        answer:
          "PayvifyRouter moves tokens, not native coins, so an ETH payment goes to your address in full and the {{fee_percent}} is added to your fee balance. When the balance reaches {{fee_limit}}, ETH payments and the other coins whose fee goes on the balance pause until you pay it in USDC or USDT from your dashboard.",
      },
      {
        question: "How does Payvify find an ETH payment?",
        answer:
          "By its transaction hash. When the customer pays from a browser wallet on the payment page, the hash is recorded for them. When they pay by QR code or from an exchange, they paste the transaction hash on the payment page, and Payvify checks the amount, your address and the confirmations on-chain.",
      },
      {
        question: "Can a store accept ETH and USDC at the same time?",
        answer:
          "Yes. By default the customer chooses among every coin your store has a payout address for, so ETH sits next to USDC, USDT and the others on the payment page.",
      },
    ],
  },
  pol: {
    slug: "pol",
    symbol: "POL",
    name: "Polygon Ecosystem Token",
    badge: "Native coin of Polygon PoS · Paid straight to your wallet",
    heroTitle: "Accept POL Payments on Polygon",
    metaTitle: "Accept POL (Polygon) Payments with No Custody",
    metaDescription:
      "Accept POL on Polygon straight into your own wallet: priced at the live rate, matched by transaction hash, with the {{fee_percent}} fee on your fee balance.",
    heroSubtitle:
      "POL is the coin Polygon PoS uses for gas, held by many of the wallets and exchanges that serve Polygon customers. Payvify converts your invoice to POL at the live rate, checks the payment on-chain and marks the invoice paid after {{confirmations:polygon,noun,word}}.",
    pegAndVolatilityProfile:
      "Market-priced native coin (18 decimals). The dollar or euro amount is converted to POL at the live rate when the customer chooses POL, and that POL amount stays fixed for the invoice window. Without a live price, no POL invoice is created.",
    settlementSpeed: "Seconds · {{confirmations:polygon,noun}}",
    typicalGasRange: "Under $0.01",
    whyMerchantsChoose: [
      {
        title: "Customers already on Polygon",
        description:
          "Customers who keep POL for gas can pay with it directly instead of buying a stablecoin first.",
      },
      {
        title: "Fees under a cent",
        description: "A POL transfer on Polygon costs less than a cent, so small orders stay practical.",
      },
      {
        title: "Straight to your Polygon address",
        description:
          "The same 0x address receives POL, USDC and USDT. Payvify never holds the payment.",
      },
    ],
    supportedNetworks: [
      {
        network: "Polygon Mainnet",
        chainSlug: "polygon",
        chainId: 137,
        decimals: 18,
        finality: "3 blocks (~6 sec)",
        avgGas: "<$0.01",
        contractNote: "Native POL, no token contract · any 0x address",
      },
    ],
    sampleMonthlyVolumeUsd: 10000,
    faqs: [
      {
        question: "Is POL the same as MATIC?",
        answer:
          "POL replaced MATIC as the native gas coin of Polygon PoS. Payvify accepts native POL on Polygon; POL or MATIC held as a token on Ethereum mainnet or another network does not pay the invoice.",
      },
      {
        question: "How is the {{fee_percent}} fee collected on POL?",
        answer:
          "The router contract moves tokens, not native coins, so the whole POL payment goes to your address and the {{fee_percent}} is added to your fee balance. When the balance reaches {{fee_limit}}, POL payments and the other coins whose fee goes on the balance pause until you pay it in USDC or USDT.",
      },
      {
        question: "How does Payvify find a POL payment?",
        answer:
          "By its transaction hash: the payment page records it when the customer pays from a browser wallet, and asks for it when they pay by QR code or from an exchange. Payvify then checks the amount, your address and {{confirmations:polygon,noun,word}} on-chain.",
      },
    ],
  },
  bnb: {
    slug: "bnb",
    symbol: "BNB",
    name: "BNB",
    badge: "Native coin of BNB Smart Chain · Paid straight to your wallet",
    heroTitle: "Accept BNB Payments on BNB Smart Chain",
    metaTitle: "Accept BNB Payments with No Custody",
    metaDescription:
      "Accept BNB on BNB Smart Chain straight into your own wallet. Priced at the live rate, matched by transaction hash, with the {{fee_percent}} fee on your fee balance.",
    heroSubtitle:
      "BNB is the gas coin of BNB Smart Chain and one of the most traded coins on exchanges. Payvify converts your invoice to BNB at the live rate, checks the payment on-chain and marks the invoice paid after {{confirmations:bsc,noun,word}}. The BNB goes straight to your address.",
    pegAndVolatilityProfile:
      "Market-priced native coin (18 decimals). The dollar or euro amount is converted to BNB at the live rate when the customer chooses BNB, and that BNB amount stays fixed for the invoice window. Without a live price, no BNB invoice is created.",
    settlementSpeed: "Seconds · {{confirmations:bsc,noun}}",
    typicalGasRange: "About $0.03",
    whyMerchantsChoose: [
      {
        title: "Exchange customers",
        description:
          "Customers who hold BNB on an exchange or in a BNB Smart Chain wallet can pay without converting it first.",
      },
      {
        title: "Low, predictable fees",
        description: "A BNB transfer costs a few cents, so the customer pays little on top of the order.",
      },
      {
        title: "Straight to your address",
        description:
          "The same 0x address receives BNB and BEP-20 USDC and USDT. Payvify never holds the payment.",
      },
    ],
    supportedNetworks: [
      {
        network: "BNB Smart Chain",
        chainSlug: "bnb-chain",
        chainId: 56,
        decimals: 18,
        finality: "3 blocks (a few seconds)",
        avgGas: "~$0.03",
        contractNote: "Native BNB, no token contract · any 0x address",
      },
    ],
    sampleMonthlyVolumeUsd: 15000,
    faqs: [
      {
        question: "Which network does BNB have to be sent on?",
        answer:
          "BNB Smart Chain (chain ID 56). BNB sent on any other network does not pay the invoice; the payment page names the network and asks a browser wallet to switch to it.",
      },
      {
        question: "How is the {{fee_percent}} fee collected on BNB?",
        answer:
          "The router contract moves tokens, not native coins, so the whole BNB payment goes to your address and the {{fee_percent}} is added to your fee balance. When the balance reaches {{fee_limit}}, BNB payments and the other coins whose fee goes on the balance pause until you pay it in USDC or USDT.",
      },
      {
        question: "How does Payvify find a BNB payment?",
        answer:
          "By its transaction hash: the payment page records it when the customer pays from a browser wallet, and asks for it when they pay by QR code or from an exchange. Payvify then checks the amount, your address and {{confirmations:bsc,noun,word}} on-chain.",
      },
    ],
  },
  trx: {
    slug: "trx",
    symbol: "TRX",
    name: "TRON",
    badge: "Native Coin of the TRON Network",
    heroTitle: "Accept TRX Payments Straight to Your TRON Wallet",
    metaTitle: "Accept TRX (TRON) Payments with No Custody",
    metaDescription: "Accept TRX directly into your own TRON wallet. Invoices are priced at the live rate and paid once the block is final, about a minute. Flat {{fee_percent}} fee.",
    heroSubtitle: "TRX is the native coin of TRON, the network that carries most of the world's USDT. Payvify converts your dollar invoice to TRX at the live rate and credits it once the transfer's block is solidified.",
    pegAndVolatilityProfile: "Market-priced coin. The dollar amount is converted to TRX (6 decimals, in sun) at the live rate when the customer chooses it; the customer sends exactly that amount.",
    settlementSpeed: "~3 second blocks · final in ~1 minute",
    typicalGasRange: "Free with bandwidth, otherwise ~0.27 TRX",
    whyMerchantsChoose: [
      {
        title: "Paid straight to your TRON address",
        description: "No balance is held for you: the TRX arrives in your own wallet, which you can also use for USDT TRC-20.",
      },
      {
        title: "Final in about a minute",
        description: "A TRON block is solidified about a minute after the transfer; Payvify credits the invoice then, so it can never be reversed.",
      },
      {
        title: "Matched by exact amount or transaction ID",
        description: "Each invoice has its own amount; the customer can also paste the transaction ID for an immediate check.",
      },
    ],
    supportedNetworks: [
      {
        network: "TRON Mainnet",
        chainSlug: "tron",
        chainId: 728126428,
        decimals: 6,
        finality: "Solidified (~1 minute)",
        avgGas: "Free with bandwidth",
        contractNote: "Native TRX (TransferContract), any T... account address",
      },
    ],
    sampleMonthlyVolumeUsd: 20000,
    faqs: [
      {
        question: "What does a TRX payment cost the customer?",
        answer: "A plain TRX transfer is free when the sending account has bandwidth, which every account receives daily, and otherwise costs a fraction of a TRX.",
      },
      {
        question: "How is the {{fee_percent}} fee collected?",
        answer: "The whole payment goes to your address and the {{fee_percent}} is added to your Payvify fee balance; TRON payments pause if the balance reaches {{fee_limit}}.",
      },
      {
        question: "Can I accept USDT and TRX on the same address?",
        answer: "Yes. Your TRON payout address receives both, and the customer chooses which to pay with on the checkout page.",
      },
    ],
  },
  ltc: {
    slug: "ltc",
    symbol: "LTC",
    name: "Litecoin",
    badge: "Fast UTXO Payments with Cent-Level Fees",
    heroTitle: "Accept Litecoin (LTC) Payments Straight to Your Wallet",
    metaTitle: "Accept Litecoin (LTC) Payments with No Custody",
    metaDescription: "Accept Litecoin straight into your own wallet: priced at the live rate, matched by exact amount and counted after {{blocks:litecoin,word}}. {{fee_percent}} fee, no chargebacks.",
    heroSubtitle: "Litecoin is one of the longest-running cryptocurrencies, with two-and-a-half-minute blocks and fees of about a cent. Payvify prices the invoice in LTC and credits it after {{confirmations:litecoin,noun,word}}.",
    pegAndVolatilityProfile: "Market-priced coin with a fixed 84,000,000 supply. The invoice is converted to LTC (8 decimals) at the live rate when the customer chooses it.",
    settlementSpeed: "~2.5 minute blocks · {{confirmations:litecoin,noun}}",
    typicalGasRange: "~$0.01",
    whyMerchantsChoose: [
      {
        title: "Low fees for small orders",
        description: "About a cent per payment, so even a few-dollar order is practical.",
      },
      {
        title: "Your own SegWit address",
        description: "Payments go to your ltc1, L or M address; nothing is held by Payvify.",
      },
      {
        title: "Checked like Bitcoin",
        description: "Exact amount to your address, {{confirmations:litecoin,noun,word}}, sender screened against sanctions lists.",
      },
    ],
    supportedNetworks: [
      {
        network: "Litecoin Mainnet",
        chainSlug: "litecoin",
        chainId: "Litecoin L1",
        decimals: 8,
        finality: "2 blocks (~5 minutes)",
        avgGas: "~$0.01",
        contractNote: "Native UTXO · ltc1 SegWit, L... and M... addresses",
      },
    ],
    sampleMonthlyVolumeUsd: 20000,
    faqs: [
      {
        question: "Which wallets can pay a Litecoin invoice?",
        answer: "Any Litecoin wallet or exchange. The checkout shows a litecoin: QR code with the amount, plus the address and amount to copy.",
      },
      {
        question: "How many confirmations are required?",
        answer: "Payvify waits for {{blocks:litecoin,word}}, about {{wait:litecoin,word}}; two is the default and the operator can change it.",
      },
      {
        question: "Why is my 3... address refused?",
        answer: "That form is also a valid Bitcoin address; to make sure a Bitcoin address is never used for Litecoin by mistake, use an ltc1, L or M address.",
      },
    ],
  },
  doge: {
    slug: "doge",
    symbol: "DOGE",
    name: "Dogecoin",
    badge: "One-Minute Blocks, Everyday Spending",
    heroTitle: "Accept Dogecoin (DOGE) Payments Straight to Your Wallet",
    metaTitle: "Accept Dogecoin (DOGE) Payments with No Custody",
    metaDescription: "Accept Dogecoin directly into your own wallet, priced at the live rate and counted after {{confirmations:dogecoin,word}} one-minute {{blocks:dogecoin,unit}}. Flat {{fee_percent}} fee, no custody, no chargebacks.",
    heroSubtitle: "Dogecoin is widely held for everyday spending and tipping. Payvify converts your invoice to DOGE at the live rate and credits it after {{confirmations:dogecoin,word}} one-minute {{blocks:dogecoin,unit}}.",
    pegAndVolatilityProfile: "Market-priced coin. The invoice is converted to DOGE (8 decimals, in koinu) at the live rate when the customer chooses it.",
    settlementSpeed: "~1 minute blocks · {{confirmations:dogecoin,noun}}",
    typicalGasRange: "~$0.01",
    whyMerchantsChoose: [
      {
        title: "A large community of spenders",
        description: "Accept the coin many customers already hold and like to spend.",
      },
      {
        title: "Cheap and quick",
        description: "About a cent per payment and roughly {{wait:dogecoin,word}} to count.",
      },
      {
        title: "Straight to your wallet",
        description: "Payments go to your D... address; Payvify never holds them.",
      },
    ],
    supportedNetworks: [
      {
        network: "Dogecoin Mainnet",
        chainSlug: "dogecoin",
        chainId: "Dogecoin L1",
        decimals: 8,
        finality: "6 blocks (~6 minutes)",
        avgGas: "~$0.01",
        contractNote: "Native UTXO · D... (P2PKH) and A.../9... (P2SH) addresses",
      },
    ],
    sampleMonthlyVolumeUsd: 10000,
    faqs: [
      {
        question: "How does Payvify find a Dogecoin payment?",
        answer: "By the exact amount sent to your address, through dogechain.com's API; the customer can also paste the transaction ID.",
      },
      {
        question: "How is the {{fee_percent}} fee collected?",
        answer: "It is added to your fee balance; the payment itself goes in full to your address.",
      },
      {
        question: "Can a DOGE payment be charged back?",
        answer: "No. Once the blocks confirm, the payment cannot be reversed by the sender or anyone else.",
      },
    ],
  },
};

export const ACCEPT_TOKEN_LIST = Object.values(ACCEPT_TOKENS_DATA);
