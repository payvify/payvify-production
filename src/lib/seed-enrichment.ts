export interface BlogEnrichmentMetadata {
  excerpt: string;
  tags: string[];
  keyTakeaways: string[];
  sources: Array<{ label: string; url: string }>;
  authorBio: string;
  reviewerRole: string;
  lastReviewedAt: string;
  readingTimeMin: number;
  schemaType: "TechArticle" | "Article" | "HowTo";
  featured: number;
}

export const BLOG_ENRICHMENT_BY_SLUG: Record<string, BlogEnrichmentMetadata> = {
  "how-non-custodial-crypto-payment-gateways-work": {
    excerpt:
      "Architectural deep dive into non-custodial crypto payment gateways, comparing atomic Solidity router splitting and deterministic micro-decimal settlement against custodial hot-wallet processors.",
    tags: [
      "Non-Custodial Architecture",
      "Solidity Router",
      "Zero Custody",
      "EVM Settlement",
      "Payment Gateways",
    ],
    keyTakeaways: [
      "Non-custodial crypto payment gateways act strictly as indexing and cryptographic webhook layers—never generating or holding private keys for merchant funds.",
      "PayvifyRouter.sol settles {{net_percent}} to the merchant payout wallet and {{fee_percent}} to the platform treasury inside one atomic EVM transaction with zero stored contract balance.",
      "An immutable MAX_FEE_BPS = 500 (5.00%) ceiling compiled into Solidity bytecode provides cryptographic proof against predatory fee hikes.",
      "Direct P2P Micro-Decimal Mode assigns deterministic 4-decimal offsets (e.g., 25.0014 USDC) so mobile QR and exchange transfers settle without address sweeping.",
    ],
    sources: [
      {
        label: "OpenZeppelin Contracts v5 — SafeERC20 & ReentrancyGuard Specification",
        url: "https://docs.openzeppelin.com/contracts/5.x/api/token/erc20#SafeERC20",
      },
      {
        label: "Ethereum EIP-20: Token Standard Specification",
        url: "https://eips.ethereum.org/EIPS/eip-20",
      },
      {
        label: "IETF RFC 2104 — HMAC: Keyed-Hashing for Message Authentication",
        url: "https://datatracker.ietf.org/doc/html/rfc2104",
      },
    ],
    authorBio:
      "Marcus Vance is Principal Web3 Security Architect at Payvify with 12+ years designing non-custodial settlement protocols, HSM key vaults, and payment cryptography.",
    reviewerRole: "Lead Smart Contract Auditor at Payvify",
    lastReviewedAt: "2026-11-20T10:00:00.000Z",
    readingTimeMin: 12,
    schemaType: "TechArticle",
    featured: 1,
  },
  "accepting-usdc-usdt-base-polygon-arbitrum-merchant-guide": {
    excerpt:
      "Engineering blueprint for online merchants accepting canonical native USDC and USDT on Base, Polygon, Arbitrum One, and BNB Smart Chain with sub-cent Layer-2 gas and BigInt decimal safety.",
    tags: [
      "USDC",
      "USDT",
      "Base Mainnet",
      "Arbitrum One",
      "Polygon",
      "BNB Smart Chain",
    ],
    keyTakeaways: [
      "Layer-2 rollups like Base and Arbitrum One reduce stablecoin checkout gas costs below $0.01 with 1-to-2-second block finality.",
      "Strict contract-address whitelisting prevents counterfeit token spoofing and separates Circle Native USDC from deprecated bridged tokens.",
      "USDC and USDT use 6 decimals on Base, Polygon, and Arbitrum, whereas Binance-Peg USDC and USDT on BNB Smart Chain use 18 decimals—requiring BigInt parseUnits normalization.",
      "Per-network payout wallet configuration lets merchants route mainnet inflows straight into hardware wallets or Safe multisig vaults.",
    ],
    sources: [
      {
        label: "Circle Developer Documentation — Official Multichain USDC Contract Addresses",
        url: "https://developers.circle.com/stablecoins/usdc-on-main-networks",
      },
      {
        label: "Base Network Documentation — OP Stack Rollup Architecture & Fees",
        url: "https://docs.base.org/",
      },
      {
        label: "Viem TypeScript Documentation — parseUnits & Public Client RPC",
        url: "https://viem.sh/docs/utilities/parseUnits",
      },
    ],
    authorBio:
      "Devon Lindqvist is Senior Protocol Integration Engineer at Payvify specializing in multi-chain EVM indexing, rollup finality, and e-commerce payment SDKs.",
    reviewerRole: "Principal Web3 Security Architect at Payvify",
    lastReviewedAt: "2026-11-20T12:00:00.000Z",
    readingTimeMin: 11,
    schemaType: "TechArticle",
    featured: 0,
  },
  "smart-contract-payment-routing-vs-custodial-processors": {
    excerpt:
      "Quantitative and architectural comparison of {{fee_percent,dp2}} atomic smart contract payment routing versus 2.9% + $0.30 legacy card rails and custodial crypto processors.",
    tags: [
      "Chargeback Prevention",
      "Payment Economics",
      "Smart Contracts",
      "Safe Multisig",
      "B2B Treasury",
    ],
    keyTakeaways: [
      "Eliminating 2.9% + $0.30 card fees in favor of 0.50% atomic routing saves over $51,500 annually at $150,000 monthly GMV—before counting prevented chargebacks.",
      "PayvifyRouter.sol is non-upgradeable and holds zero token balances between blocks, removing omnibus hot-wallet honeypot risk.",
      "Merchants retain full control over voluntary customer refunds by sending stablecoins back to the verified payer_wallet address with zero $25 dispute penalties.",
      "Pointing store payout addresses to Safe multi-signature vaults enables enterprise role-separated treasury governance with zero checkout latency.",
    ],
    sources: [
      {
        label: "OpenZeppelin Security — Reentrancy After Istanbul & CEI Pattern",
        url: "https://docs.openzeppelin.com/contracts/5.x/api/utils#ReentrancyGuard",
      },
      {
        label: "Safe Smart Account Documentation — Multi-Signature Treasury Architecture",
        url: "https://docs.safe.global/",
      },
      {
        label: "Solidity v0.8.20 Documentation — Checked Arithmetic & Custom Errors",
        url: "https://docs.soliditylang.org/en/v0.8.20/",
      },
    ],
    authorBio:
      "Elena Rostova is Lead Smart Contract Auditor at Payvify focusing on formal verification, DeFi invariant testing, and stateless EVM settlement design.",
    reviewerRole: "Principal Web3 Security Architect at Payvify",
    lastReviewedAt: "2026-11-21T09:30:00.000Z",
    readingTimeMin: 11,
    schemaType: "TechArticle",
    featured: 0,
  },
  "integrate-no-kyc-stablecoin-payments-woocommerce-webhooks-hmac": {
    excerpt:
      "Complete PHP and WordPress engineering tutorial for integrating non-custodial USDC and USDT checkout into WooCommerce with constant-time HMAC-SHA256 webhook verification.",
    tags: [
      "WooCommerce",
      "WordPress",
      "HMAC-SHA256",
      "Webhooks",
      "PHP Security",
    ],
    keyTakeaways: [
      "Server-to-server invoice creation keeps Merchant Store API keys (pvf_live_...) isolated inside PHP backend configuration and out of browser markup.",
      "Webhook listeners must compute HMAC-SHA256 over raw php://input bytes before JSON decoding and verify digests via constant-time hash_equals().",
      "Binding both _payvify_invoice_id and WooCommerce wc_order_key inside signed metadata prevents cross-environment order spoofing.",
      "Idempotent $order->is_paid() checks ensure manual or automated webhook retries return HTTP 200 without duplicating order fulfillment.",
    ],
    sources: [
      {
        label: "WooCommerce Developer Docs — Payment Gateway API Specification",
        url: "https://developer.woocommerce.com/docs/features/payments/payment-gateway-api/",
      },
      {
        label: "PHP Manual — hash_equals Timing-Attack Safe String Comparison",
        url: "https://www.php.net/manual/en/function.hash-equals.php",
      },
      {
        label: "OWASP Webhook Security & HMAC Verification Cheat Sheet",
        url: "https://cheatsheetseries.owasp.org/",
      },
    ],
    authorBio:
      "Devon Lindqvist is Senior Protocol Integration Engineer at Payvify specializing in multi-chain EVM indexing, rollup finality, and e-commerce payment SDKs.",
    reviewerRole: "Lead Smart Contract Auditor at Payvify",
    lastReviewedAt: "2026-11-21T14:00:00.000Z",
    readingTimeMin: 12,
    schemaType: "HowTo",
    featured: 0,
  },
  "optimizing-crypto-checkout-ux-sxo-reducing-cart-abandonment": {
    excerpt:
      "How Search Experience Optimization (SXO), automatic EIP-1193 network switching, Core Web Vitals engineering, and multi-RPC failover reduce crypto checkout abandonment.",
    tags: [
      "SXO",
      "Checkout UX",
      "EIP-1193",
      "Core Web Vitals",
      "Conversion Optimization",
    ],
    keyTakeaways: [
      "Defaulting checkout options to sub-cent Layer-2 networks (Base, Arbitrum, Polygon) eliminates L1 gas shock and cuts confirmation wait times to 2 seconds.",
      "Supporting both 1-click EIP-1193 browser wallet execution and local EIP-681 QR codes serves 100% of desktop and mobile crypto buyers.",
      "Server-rendered invoice summaries, zero-CLS reserved QR containers, and <100ms INP feedback maximize both search rankings and buyer completion.",
      "Multi-RPC failover pools with automatic circuit breakers ensure provider rate limits never stall live checkout confirmation polling.",
    ],
    sources: [
      {
        label: "Ethereum EIP-1193 — JavaScript Provider API Specification",
        url: "https://eips.ethereum.org/EIPS/eip-1193",
      },
      {
        label: "Ethereum EIP-3326 — wallet_switchEthereumChain RPC Method",
        url: "https://eips.ethereum.org/EIPS/eip-3326",
      },
      {
        label: "Google Web.dev — Core Web Vitals (LCP, INP, CLS) Thresholds",
        url: "https://web.dev/articles/vitals",
      },
    ],
    authorBio:
      "Claire Moreau is Head of Product Experience & SXO at Payvify leading checkout conversion ergonomics, accessibility architecture, and fintech trust design.",
    reviewerRole: "Senior Protocol Integration Engineer at Payvify",
    lastReviewedAt: "2026-11-22T11:00:00.000Z",
    readingTimeMin: 11,
    schemaType: "TechArticle",
    featured: 0,
  },
  "cryptographic-api-security-web3-merchants-aes-256-gcm-hmac-2fa": {
    excerpt:
      "Threat model and cryptographic defense architecture for Web3 merchants: triple-credential authentication, AES-256-GCM key storage, HMAC webhooks, and step-up 2FA wallet locks.",
    tags: [
      "AES-256-GCM",
      "API Security",
      "2FA Wallet Lock",
      "Threat Modeling",
      "OpsSec",
    ],
    keyTakeaways: [
      "In non-custodial payment gateways, the primary adversary goal shifts from hot-wallet theft to payout address substitution—neutralized via step-up 2FA wallet locks.",
      "Triple-credential authentication (Username + bcrypt cost-12 Password + 256-bit Personal Access Key) renders credential-stuffing attacks ineffective.",
      "AES-256-GCM authenticated encryption protects revealable API keys, webhook secrets, RPC credentials, and optional emails against tampering at rest.",
      "Sandboxed ad rendering and strict Content-Security-Policy headers isolate merchant sessions and checkout wallet prompts from third-party scripts.",
    ],
    sources: [
      {
        label: "NIST SP 800-38D — Recommendation for Galois/Counter Mode (GCM)",
        url: "https://csrc.nist.gov/pubs/sp/800/38/d/final",
      },
      {
        label: "OWASP Cryptographic Storage & Authentication Cheat Sheets",
        url: "https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html",
      },
      {
        label: "Node.js Web Crypto & OpenSSL Cipheriv Documentation",
        url: "https://nodejs.org/api/crypto.html",
      },
    ],
    authorBio:
      "Marcus Vance is Principal Web3 Security Architect at Payvify with 12+ years designing non-custodial settlement protocols, HSM key vaults, and payment cryptography.",
    reviewerRole: "Lead Smart Contract Auditor at Payvify",
    lastReviewedAt: "2026-11-22T16:30:00.000Z",
    readingTimeMin: 11,
    schemaType: "TechArticle",
    featured: 0,
  },
};
