export type GlossaryDifficulty = "Beginner" | "Intermediate" | "Expert";

export interface GlossaryEntry {
  term: string;
  slug: string;
  letter: string;
  difficulty: GlossaryDifficulty;
  category: string;
  definition: string;
  relatedSlug?: string;
}

/**
 * Definitions may quote super admin settings as tokens ({{fee_percent}},
 * {{net_percent}}; see src/lib/settings-text.ts). Render them with
 * applySettingsTextDeep(GLOSSARY_TERMS, await getSettingsTextValues()) before
 * they reach a page, its structured data or a client component.
 */
export const GLOSSARY_TERMS: GlossaryEntry[] = [
  {
    term: "Atomic Split Settlement",
    slug: "atomic-split-settlement",
    letter: "A",
    difficulty: "Expert",
    category: "Smart Contracts",
    definition:
      "An EVM execution pattern where a single customer transaction simultaneously transfers the net sale amount ({{net_percent}} by default) directly to the merchant payout wallet and the protocol routing fee ({{fee_percent}}) to the platform treasury. Either both transfers succeed in the same block or the entire transaction reverts cleanly.",
    relatedSlug: "smart-contract-router",
  },
  {
    term: "Block Finality",
    slug: "block-finality",
    letter: "B",
    difficulty: "Intermediate",
    category: "Consensus",
    definition:
      "The cryptographic guarantee that a confirmed blockchain transaction cannot be altered, reversed, or reorganized without invalidating consensus. Modern Layer-2 rollups such as Base and Arbitrum One achieve soft confirmation in ~1-2 seconds and anchor state roots to Ethereum L1.",
    relatedSlug: "confirmation-count",
  },
  {
    term: "Chargeback",
    slug: "chargeback",
    letter: "C",
    difficulty: "Beginner",
    category: "Payments & Risk",
    definition:
      "A forced payment reversal initiated by a cardholder's issuing bank in traditional card networks, typically accompanied by a $15 to $25 dispute penalty against the merchant. On-chain stablecoin settlements are push-based and cryptographically irreversible, eliminating involuntary chargebacks.",
    relatedSlug: "non-custodial-payment-gateway",
  },
  {
    term: "Circuit Breaker",
    slug: "circuit-breaker",
    letter: "C",
    difficulty: "Expert",
    category: "Infrastructure",
    definition:
      "A fault-isolation mechanism that monitors JSON-RPC node health and automatically places rate-limited (HTTP 429), unauthorized (401/403), or timed-out endpoints into exponential cooldown windows (5m, 15m, 60m) while routing live verification calls to healthy backup providers.",
    relatedSlug: "multi-rpc-failover",
  },
  {
    term: "Confirmation Count",
    slug: "confirmation-count",
    letter: "C",
    difficulty: "Beginner",
    category: "Consensus",
    definition:
      "The number of blocks appended to a blockchain starting from the block that included a specific payment transaction (calculated as latestBlock - txBlock + 1). Higher confirmation counts increase resistance against short-range chain reorganizations.",
    relatedSlug: "block-finality",
  },
  {
    term: "EVM Address",
    slug: "evm-address",
    letter: "E",
    difficulty: "Beginner",
    category: "Wallets",
    definition:
      "A 42-character hexadecimal public identifier starting with 0x (derived from the Keccak-256 hash of a public key) used to receive tokens across Ethereum Virtual Machine networks such as Base, Polygon, Arbitrum One, and BNB Smart Chain. Mixed-case capitalization encodes an EIP-55 typo checksum.",
    relatedSlug: "self-custody",
  },
  {
    term: "Gas Fee",
    slug: "gas-fee",
    letter: "G",
    difficulty: "Beginner",
    category: "Networks",
    definition:
      "The computational network fee paid in a blockchain's native asset (ETH on Base and Arbitrum, POL on Polygon, BNB on BNB Smart Chain) directly to network validators by the transaction sender. On Layer-2 rollups, ERC-20 stablecoin transfers typically cost less than $0.01.",
    relatedSlug: "layer-2-rollup",
  },
  {
    term: "Hardware Wallet",
    slug: "hardware-wallet",
    letter: "H",
    difficulty: "Beginner",
    category: "Security",
    definition:
      "A dedicated physical security device (such as Ledger or Trezor) that generates and isolates cryptographic private keys inside an offline secure element chip, ensuring keys never touch internet-connected computers while allowing merchants to receive unlimited incoming payouts.",
    relatedSlug: "seed-phrase",
  },
  {
    term: "HMAC-SHA256 Signature",
    slug: "hmac-sha256-signature",
    letter: "H",
    difficulty: "Expert",
    category: "Cryptography",
    definition:
      "A keyed-hash message authentication code computed over raw HTTP webhook bytes using a shared secret (whsec_...). Comparing X-Payvify-Signature with constant-time equality (crypto.timingSafeEqual) proves to a merchant server that an invoice.paid notification genuinely originated from Payvify without tampering.",
    relatedSlug: "webhook",
  },
  {
    term: "Layer-2 Rollup",
    slug: "layer-2-rollup",
    letter: "L",
    difficulty: "Intermediate",
    category: "Networks",
    definition:
      "A scaling network (such as Base or Arbitrum One) that executes smart contract transactions at high speed and sub-cent fees off the main Ethereum Layer-1 chain while publishing compressed cryptographic transaction batches back to Ethereum for underlying security.",
    relatedSlug: "gas-fee",
  },
  {
    term: "Mempool",
    slug: "mempool",
    letter: "M",
    difficulty: "Intermediate",
    category: "Networks",
    definition:
      "The distributed waiting queue of signed, broadcast transactions that blockchain nodes have validated but not yet sealed into a confirmed block. Once a sequencer or validator mines the transaction into a block, a permanent transaction receipt is generated.",
    relatedSlug: "transaction-hash",
  },
  {
    term: "Multi-RPC Failover",
    slug: "multi-rpc-failover",
    letter: "M",
    difficulty: "Expert",
    category: "Infrastructure",
    definition:
      "An architecture that maintains a prioritized pool of encrypted JSON-RPC node URLs per blockchain network so that if Provider #1 exhausts its free quota or exceeds a 4,500 ms timeout, the request transparently retries on Provider #2 and public fallbacks without dropping checkout verifications.",
    relatedSlug: "circuit-breaker",
  },
  {
    term: "No-KYC Software Interface",
    slug: "no-kyc-software-interface",
    letter: "N",
    difficulty: "Intermediate",
    category: "Compliance",
    definition:
      "Non-custodial technical software that provides invoice encoding, RPC event indexing, and webhook notifications without ever taking custody of user funds. Because no financial intermediary holds or transmits customer money, onboarding requires only a public destination wallet address.",
    relatedSlug: "on-chain-aml-transparency",
  },
  {
    term: "Non-Custodial Payment Gateway",
    slug: "non-custodial-payment-gateway",
    letter: "N",
    difficulty: "Beginner",
    category: "Architecture",
    definition:
      "A crypto payment processor that never holds, pools, or controls private keys for merchant revenue. Payments travel directly from the buyer's wallet into the merchant's self-custodial wallet on-chain, eliminating exchange insolvency, withdrawal holds, and account freezes.",
    relatedSlug: "self-custody",
  },
  {
    term: "On-Chain AML Transparency",
    slug: "on-chain-aml-transparency",
    letter: "O",
    difficulty: "Intermediate",
    category: "Compliance",
    definition:
      "The inherent auditability of public blockchains whereby every token transfer, sender address, recipient address, timestamp, and transaction hash is permanently verifiable on public block explorers, allowing enterprises and accountants to screen counterparties and reconcile ledgers transparently.",
    relatedSlug: "transaction-hash",
  },
  {
    term: "Open-Amount Invoice",
    slug: "open-amount-invoice",
    letter: "O",
    difficulty: "Beginner",
    category: "Invoicing",
    definition:
      "A flexible payment link where the freelancer or creator leaves the USD price unlocked so the client can enter a custom retainer, milestone amount, or tip at checkout before locking the exact deterministic stablecoin unit amount.",
    relatedSlug: "protocol-routing-fee",
  },
  {
    term: "Protocol Routing Fee",
    slug: "protocol-routing-fee",
    letter: "P",
    difficulty: "Intermediate",
    category: "Economics",
    definition:
      "The flat {{fee_percent,dp2}} software routing split executed atomically by PayvifyRouter.sol during settlement (permanently capped at MAX_FEE_BPS = 500 or 5.00% in immutable Solidity bytecode), with $0.00 monthly subscription cost and zero hidden exchange-rate markups.",
    relatedSlug: "atomic-split-settlement",
  },
  {
    term: "Replay Attack",
    slug: "replay-attack",
    letter: "R",
    difficulty: "Expert",
    category: "Security",
    definition:
      "A malicious attempt to reuse an already confirmed transaction hash from an older order to falsely mark a second unpaid invoice as paid. Payvify blocks replay attacks both on-chain via processedInvoices[invoiceId] and off-chain via case-insensitive tx_hash uniqueness checks.",
    relatedSlug: "transaction-hash",
  },
  {
    term: "Seed Phrase",
    slug: "seed-phrase",
    letter: "S",
    difficulty: "Beginner",
    category: "Security",
    definition:
      "A human-readable sequence of 12 or 24 BIP-39 recovery words generated by your self-custodial wallet that mathematically derives your private keys. Never type your seed phrase into any website or share it with any payment gateway—Payvify only ever needs your public 0x address.",
    relatedSlug: "hardware-wallet",
  },
  {
    term: "Self-Custody",
    slug: "self-custody",
    letter: "S",
    difficulty: "Beginner",
    category: "Wallets",
    definition:
      "Direct ownership and exclusive cryptographic control of digital assets via private keys held solely by the user (or a corporate multi-signature vault like Safe), removing third-party counterparty risk.",
    relatedSlug: "non-custodial-payment-gateway",
  },
  {
    term: "Smart Contract Router",
    slug: "smart-contract-router",
    letter: "S",
    difficulty: "Expert",
    category: "Smart Contracts",
    definition:
      "An immutable, non-custodial EVM program (PayvifyRouter.sol) guarded by OpenZeppelin ReentrancyGuard and SafeERC20 that routes incoming ERC-20 stablecoins directly to merchant and treasury addresses inside one transaction while holding a permanent 0.00 token balance between blocks.",
    relatedSlug: "atomic-split-settlement",
  },
  {
    term: "Stablecoin",
    slug: "stablecoin",
    letter: "S",
    difficulty: "Beginner",
    category: "Tokens",
    definition:
      "A blockchain token engineered to maintain a stable 1:1 peg to a sovereign fiat currency such as the US Dollar or Euro, allowing merchants to combine instant 24/7 global crypto settlement with predictable fiat accounting and zero cryptocurrency price volatility.",
    relatedSlug: "usdc-usdt-eurc",
  },
  {
    term: "Transaction Hash",
    slug: "transaction-hash",
    letter: "T",
    difficulty: "Beginner",
    category: "Networks",
    definition:
      "A unique 66-character 0x hexadecimal cryptographic fingerprint (tx_hash) identifying a specific blockchain transaction on public block explorers such as Basescan, Polygonscan, Arbiscan, and BscScan, serving as tamper-proof proof of payment.",
    relatedSlug: "confirmation-count",
  },
  {
    term: "USDC / USDT / EURC",
    slug: "usdc-usdt-eurc",
    letter: "U",
    difficulty: "Beginner",
    category: "Tokens",
    definition:
      "Leading fiat-backed ERC-20 stablecoins: USDC (USD Coin) and EURC (Euro Coin) issued by Circle with regulated reserve attestations, and USDT (Tether) representing the deepest global stablecoin liquidity across EVM commerce.",
    relatedSlug: "stablecoin",
  },
  {
    term: "Webhook",
    slug: "webhook",
    letter: "W",
    difficulty: "Intermediate",
    category: "Integration",
    definition:
      "An automated server-to-server HTTP POST callback sent by Payvify to a merchant's callback_url the moment an invoice reaches paid finality on-chain, enabling instant unattended fulfillment of SaaS subscriptions, digital downloads, or WooCommerce orders.",
    relatedSlug: "hmac-sha256-signature",
  },
];
