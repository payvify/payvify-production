import { NextResponse } from "next/server";
import {
  getPlatformSettings,
  getEffectiveFeePercent,
  getSystemSettingsMap,
  query,
  queryOne,
  type BlogPostRow,
  type GuideRow,
  type GuideStepItem,
} from "@/lib/db";
import { filterLiveBlogPosts, filterLiveGuides } from "@/lib/content-visibility";
import { SITE_BASE_URL } from "@/lib/schema";

export const dynamic = "force-dynamic";

const LLMS_FULL_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "public, max-age=3600, s-maxage=86400",
};

export async function GET() {
  let activeFee = 0.5;
  let termsVersion = "1.0";
  let privacyVersion = "1.0";
  let cookieVersion = "1.0";
  let posts: BlogPostRow[] = [];
  let guides: GuideRow[] = [];

  try {
    const [settings, sysSettings, clockRow] = await Promise.all([
      getPlatformSettings(),
      getSystemSettingsMap(),
      queryOne<{ db_now: string }>("SELECT NOW()::text AS db_now"),
    ]);
    activeFee = getEffectiveFeePercent(settings);
    termsVersion = sysSettings.terms_version || "1.0";
    privacyVersion = sysSettings.privacy_version || "1.0";
    cookieVersion = sysSettings.cookie_policy_version || "1.0";

    const refNow = clockRow?.db_now ? new Date(clockRow.db_now) : new Date();
    const nowIso = refNow.toISOString();
    const liveClause =
      "(publish_status = 'published' OR (publish_status = 'scheduled' AND scheduled_for IS NOT NULL AND scheduled_for <= $1))";

    const [rawPosts, rawGuides] = await Promise.all([
      query<BlogPostRow>(
        `SELECT * FROM blog_posts WHERE is_published = 1 AND ${liveClause} ORDER BY featured DESC, published_at DESC`,
        [nowIso]
      ),
      query<GuideRow>(
        `SELECT * FROM guides
         WHERE ${liveClause}
         ORDER BY CASE learning_track
           WHEN 'fundamentals' THEN 1
           WHEN 'merchants' THEN 2
           WHEN 'developers' THEN 3
           WHEN 'security' THEN 4
           ELSE 5
         END ASC, track_order ASC`,
        [nowIso]
      ),
    ]);

    posts = filterLiveBlogPosts(rawPosts, refNow);
    guides = filterLiveGuides(rawGuides, refNow);
  } catch {
    // Graceful fallback when database is unreachable
  }

  const netMerchantPct = (100 - activeFee).toFixed(2);
  const feeBps = Math.round(activeFee * 100);

  const fullGuides = guides
    .map((guide) => {
      let takeawaysText = "";
      try {
        const t = JSON.parse(guide.key_takeaways_json || "[]") as string[];
        takeawaysText = t.map((x) => `- ${x}`).join("\n");
      } catch {
        takeawaysText = "";
      }

      let stepsText = "";
      try {
        const s = JSON.parse(guide.steps_json || "[]") as GuideStepItem[];
        stepsText = s
          .map(
            (st) =>
              `#### Step ${st.step_number}: ${st.title}\n${st.body_markdown}\nVerification Checkpoint: ${st.verification}`
          )
          .join("\n\n");
      } catch {
        stepsText = "";
      }

      let faqsText = "";
      try {
        const f = JSON.parse(guide.faq_json || "[]") as Array<{
          question: string;
          answer: string;
        }>;
        faqsText = f
          .map((item) => `Q: ${item.question}\nA: ${item.answer}`)
          .join("\n\n");
      } catch {
        faqsText = "";
      }

      return `--------------------------------------------------------------------------------
GUIDE: ${guide.title}
CANONICAL URL: ${SITE_BASE_URL}/guides/${guide.slug}
TRACK: ${guide.learning_track} (#${guide.track_order}) | DIFFICULTY: ${guide.difficulty_level} | EST. TIME: ${guide.estimated_minutes} min
AUTHOR: ${guide.author_name} (${guide.author_role}) | REVIEWER: ${guide.reviewer_name} (${guide.reviewer_role})
--------------------------------------------------------------------------------

### Summary
${guide.subtitle}

${takeawaysText ? `### Key Takeaways\n${takeawaysText}\n` : ""}
### Introduction
${guide.intro_markdown}

### Step-by-Step Instructions
${stepsText}

${guide.deep_dive_markdown}

${faqsText ? `### Frequently Asked Questions\n${faqsText}` : ""}`;
    })
    .join("\n\n");

  const fullArticles = posts
    .map((post) => {
      let takeawaysText = "";
      try {
        const parsedTakeaways = JSON.parse(
          post.key_takeaways_json || "[]"
        ) as string[];
        if (parsedTakeaways.length > 0) {
          takeawaysText = parsedTakeaways.map((t) => `- ${t}`).join("\n");
        }
      } catch {
        takeawaysText = "";
      }

      let faqsText = "";
      try {
        const parsedFaqs = JSON.parse(post.faq_json || "[]") as Array<{
          question: string;
          answer: string;
        }>;
        faqsText = parsedFaqs
          .map((f) => `Q: ${f.question}\nA: ${f.answer}`)
          .join("\n\n");
      } catch {
        faqsText = "";
      }

      let sourcesText = "";
      try {
        const parsedSources = JSON.parse(post.sources_json || "[]") as Array<{
          label: string;
          url: string;
        }>;
        sourcesText = parsedSources
          .map((s) => `- ${s.label}: ${s.url}`)
          .join("\n");
      } catch {
        sourcesText = "";
      }

      return `--------------------------------------------------------------------------------
ARTICLE: ${post.title}
CANONICAL URL: ${SITE_BASE_URL}/blog/${post.slug}
CATEGORY: ${post.category} | SCHEMA: ${post.schema_type || "TechArticle"} | READ TIME: ${post.reading_time_min || post.reading_time} min
AUTHOR: ${post.author_name} (${post.author_role}) | REVIEWER: ${post.reviewer_name} (${post.reviewer_role || "Technical Reviewer"})
PUBLISHED: ${post.published_at}
--------------------------------------------------------------------------------

### Executive Summary
${post.excerpt || post.meta_description}

${takeawaysText ? `### Key Takeaways\n${takeawaysText}\n` : ""}
### Technical Excerpt & Content
${post.content}

${faqsText ? `### Article FAQs\n${faqsText}\n` : ""}${sourcesText ? `### External Citations\n${sourcesText}` : ""}`;
    })
    .join("\n\n");

  const fullCorpus = `# Payvify — Complete AI & Technical Knowledge Base (llms-full.txt)

> Non-custodial multi-chain stablecoin payment gateway and atomic smart contract router engineered for sovereign, No-KYC / No-KYB internet commerce.

Canonical Origin: ${SITE_BASE_URL}
Summary Index: ${SITE_BASE_URL}/llms.txt
XML Sitemap: ${SITE_BASE_URL}/sitemap.xml
Active Protocol Fee: ${activeFee.toFixed(2)}% (${feeBps} bps; $0.00 monthly fee; immutable Solidity cap MAX_FEE_BPS = 500 / 5.00%)
Merchant Net Settlement: ${netMerchantPct}% settled directly to the merchant's own wallet in the same block
Custody Model: 100% Non-Custodial (Payvify never holds, pools, sweeps, or controls merchant private keys or funds)
Onboarding Model: Instant No-KYC / No-KYB non-custodial wallet registration paired with real-time OFAC/AML wallet address screening
Supported UI Languages: English (en), Russian (ru), Spanish (es), French (fr), German (de)
Legal Policy Versions: Terms v${termsVersion}, Privacy v${privacyVersion}, Cookies v${cookieVersion}

================================================================================
1. ARCHITECTURE & NON-CUSTODIAL SETTLEMENT MODEL
================================================================================

Payvify eliminates custodial intermediary risk, rolling reserves, withdrawal delays, and chargebacks by executing payment splitting atomically on-chain:

1. **EVM Atomic Router Split (\`PayvifyRouter.sol\` — Solidity 0.8.20):**
   - Built with OpenZeppelin \`SafeERC20\`, \`ReentrancyGuard\`, and \`Ownable\`.
   - When a customer pays an invoice via \`processPayment(bytes32 invoiceId, address merchant, address token, uint256 totalAmount)\`, the contract atomically transfers ${netMerchantPct}% (\`merchantAmount\`) directly from the payer to the merchant's self-custody wallet and ${activeFee.toFixed(2)}% (\`feeAmount\`) to the protocol treasury in a single transaction.
   - \`processedInvoices[invoiceId]\` enforces cryptographic on-chain replay protection so no invoice hash can ever be settled twice.
   - \`MAX_FEE_BPS = 500\` (5.00%) is a compile-time \`constant\` in Solidity, guaranteeing mathematically that the protocol fee can never exceed 5.00% and that the contract holds zero token balances between transactions.
   - If a merchant or chain operates without a router contract, Payvify supports \`direct_p2p\` micro-decimal verification mode sending 100% directly to the merchant's wallet.

2. **Solana Mainnet Native Atomic Settlement (~0.4s Finality):**
   - Constructs a single atomic Solana transaction transferring ${netMerchantPct}% to the merchant's Associated Token Account (or native SOL pubkey) and ${activeFee.toFixed(2)}% to the treasury for canonical SPL USDC, SPL USDT, or native SOL, verified via \`getTransaction\` at \`confirmed\` commitment.

3. **Bitcoin Mainnet Native BIP-21 UTXO Settlement:**
   - Generates standard BIP-21 payment URIs for SegWit (\`bc1q...\`), Taproot (\`bc1p...\`), and Base58Check addresses with a strict 546-satoshi dust floor, verified deterministically via redundant Esplora indexers (\`mempool.space\` and \`blockstream.info\`).

4. **Why No-KYC / No-KYB Applies:**
   - Under FinCEN FIN-2019-G001 and FATF non-custodial software principles, Payvify operates strictly as unhosted software infrastructure and immutable smart contract code: Payvify never takes possession or independent control of customer or merchant funds. At the same time, Payvify enforces automated real-time OFAC SDN and exploit address screening before invoice generation and during transaction verification.

5. **Fee Comparison ($10,000 Monthly Volume, $100 Average Order):**
   - Traditional Card Processors (2.9% + $0.30): $320.00 fees + rolling reserves + $15-$25 chargeback penalties -> $9,680.00 net.
   - Custodial Crypto Gateways (1.0% + withdrawal gas): $100.00+ fees + custodial freeze/insolvency risk -> ~$9,900.00 net.
   - Payvify Non-Custodial Router (${activeFee.toFixed(2)}% + $0 fixed): $${(10000 * (activeFee / 100)).toFixed(2)} protocol fee, $0 reserves, $0 chargebacks -> $${(10000 * (1 - activeFee / 100)).toFixed(2)} instant direct-to-wallet net.

================================================================================
2. VERIFIED PRODUCTION SMART CONTRACTS & SETTLEMENT RAILS
================================================================================

All 4 EVM \`PayvifyRouter.sol\` contracts are deployed and verified on mainnet with \`feeBps = 50\` (0.50%), \`MAX_FEE_BPS = 500\` (5.00%), and production EVM Treasury \`0x57e21b318a999FD055Fd7419187F6420cf291b6B\`:

| Network | Chain ID | Verified PayvifyRouter Contract | Supported Assets & Canonical Token Contracts | Block Explorer |
| :--- | :--- | :--- | :--- | :--- |
| **Base Mainnet** | \`8453\` | \`0xA5ca40a5bee07f125210BbC7ABC36197A8b2fE03\` | USDC: \`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913\` (6 dec), USDT: \`0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2\` (6 dec) | https://basescan.org/address/0xA5ca40a5bee07f125210BbC7ABC36197A8b2fE03 |
| **Polygon Mainnet** | \`137\` | \`0x15797c0f262bA4f191BD05E83398C00c7FA37893\` | USDC: \`0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359\` (6 dec), USDT: \`0xc2132D05D31c914a87C6611C10748AEb04B58e8F\` (6 dec) | https://polygonscan.com/address/0x15797c0f262bA4f191BD05E83398C00c7FA37893 |
| **Arbitrum One** | \`42161\` | \`0x15797c0f262bA4f191BD05E83398C00c7FA37893\` | USDC: \`0xaf88d065e77c8cC2239327C5EDb3A432268e5831\` (6 dec), USDT: \`0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9\` (6 dec) | https://arbiscan.io/address/0x15797c0f262bA4f191BD05E83398C00c7FA37893 |
| **BNB Smart Chain** | \`56\` | \`0x15797c0f262bA4f191BD05E83398C00c7FA37893\` | USDC: \`0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d\` (18 dec), USDT: \`0x55d398326f99059fF775485246999027B3197955\` (18 dec) | https://bscscan.com/address/0x15797c0f262bA4f191BD05E83398C00c7FA37893 |
| **Solana Mainnet** | Mainnet-Beta | Native SPL / SOL Atomic Split | USDC Mint: \`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v\` (6 dec), USDT Mint: \`Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB\` (6 dec), Native \`SOL\` (9 dec) | https://solscan.io |
| **Bitcoin Mainnet** | Bitcoin L1 | Native BIP-21 UTXO Settlement | Native \`BTC\` (8 dec / satoshis, SegWit \`bc1q\` & Taproot \`bc1p\`, 546-sat dust guard) | https://mempool.space |

================================================================================
3. MERCHANT INTEGRATION, REST API V1 & SECURITY CONTROLS
================================================================================

### 3.1 Invoice Creation & Verification Workflow
1. **Create Invoice (\`POST ${SITE_BASE_URL}/api/v1/invoices\`):**
   - Authenticate with header \`X-Payvify-Key: pvf_live_<store_api_key>\`.
   - Pass \`amount\` (USD), \`currency\` (\`USDC\`, \`USDT\`, \`SOL\`, or \`BTC\`), \`network\` (\`base\`, \`polygon\`, \`arbitrum\`, \`bsc\`, \`solana\`, or \`bitcoin\`), \`order_id\`, \`callback_url\`, and \`success_url\`.
   - Returns \`invoice_id\`, hosted checkout URL \`${SITE_BASE_URL}/pay/{invoice_id}\`, exact token \`pay_amount\`, \`merchant_wallet\`, \`router_address\` (if EVM router mode), and deterministic \`invoice_bytes32\`.
2. **Query Invoice Status (\`GET ${SITE_BASE_URL}/api/v1/invoices/{invoice_id}\`):**
   - Returns live invoice status (\`pending\`, \`confirming\`, \`paid\`, \`expired\`), confirmation count, and settled \`tx_hash\`.
3. **On-Chain Receipt Verification (\`POST ${SITE_BASE_URL}/api/verify-payment\`):**
   - Verifies EVM logs/receipts via \`viem\`, Solana SPL/lamport balance deltas via JSON-RPC, and Bitcoin UTXO outputs via Esplora.
   - Enforces strict cross-invoice anti-replay (\`TX_REPLAY_REJECTED\`), network/chain-ID validation, token contract validation, exact amount verification, and payer AML screening (\`AML_ADDRESS_BLOCKED\`).
4. **WooCommerce Plugin (\`GET ${SITE_BASE_URL}/api/docs/woocommerce-plugin\`):**
   - Downloadable single-file WordPress WooCommerce plugin (\`payvify-woocommerce.php\` v1.1.0) with automatic HMAC-SHA256 order completion callbacks.

### 3.2 HMAC-SHA256 Webhook Verification
Every \`invoice.paid\` webhook POST includes:
- \`X-Payvify-Event: invoice.paid\`
- \`X-Payvify-Signature: sha256=<hex_digest>\`

Merchants compute \`HMAC_SHA256(raw_request_body, webhook_secret)\` using their store's \`whsec_...\` secret and compare digests using a constant-time equality check (\`crypto.timingSafeEqual\`) before fulfilling orders.

### 3.3 Defense-in-Depth Infrastructure Security
- **Triple-Factor Credential & Vault Security:** Merchant accounts combine username, cost-12 bcrypt password hashing, and a high-entropy personal recovery key (\`pvf_user_...\`). All sensitive runtime API keys and webhook secrets are encrypted at rest in PostgreSQL using AES-256-GCM (96-bit random IV + 128-bit authentication tag).
- **Multi-RPC Failover & Circuit Breakers:** Every supported blockchain is backed by prioritized primary and secondary RPC/Esplora providers (Alchemy, Helius, Chainstack, dRPC, Mempool.space, Blockstream) with automatic latency tracking and exponential cooldown circuit breakers (5m / 15m / 60m).
- **Real-Time OFAC & Exploit Screening:** Both merchant payout wallets and payer addresses are screened against sanctioned OFAC SDN and known exploit address databases across EVM, Solana, and Bitcoin formats.

================================================================================
4. INDEX OF VERIFIED PUBLIC ROUTES
================================================================================

- Homepage: ${SITE_BASE_URL}/
- Documentation & REST API v1: ${SITE_BASE_URL}/docs
- WooCommerce Integration Guide: ${SITE_BASE_URL}/docs/woocommerce
- Operational Guides Hub: ${SITE_BASE_URL}/guides
- Engineering & Research Blog: ${SITE_BASE_URL}/blog
- No-KYC / No-KYB & AML Compliance: ${SITE_BASE_URL}/no-kyc-compliance
- Security Architecture & Safe Harbor: ${SITE_BASE_URL}/security
- Affiliate & Partner Program: ${SITE_BASE_URL}/affiliates
- Crypto Payments Glossary: ${SITE_BASE_URL}/glossary
- Live Multi-RPC Network Status: ${SITE_BASE_URL}/status
- About Payvify: ${SITE_BASE_URL}/about
- Editorial Policy: ${SITE_BASE_URL}/editorial-policy
- Contact Support & Security: ${SITE_BASE_URL}/contact
- Accept Assets: ${SITE_BASE_URL}/accept/usdc | ${SITE_BASE_URL}/accept/usdt | ${SITE_BASE_URL}/accept/sol | ${SITE_BASE_URL}/accept/btc | ${SITE_BASE_URL}/accept/eurc | ${SITE_BASE_URL}/accept/eth
- Blockchain Networks: ${SITE_BASE_URL}/networks/base | ${SITE_BASE_URL}/networks/polygon | ${SITE_BASE_URL}/networks/arbitrum | ${SITE_BASE_URL}/networks/bnb-chain | ${SITE_BASE_URL}/networks/solana | ${SITE_BASE_URL}/networks/bitcoin
- Industry Solutions: ${SITE_BASE_URL}/solutions/freelancers | ${SITE_BASE_URL}/solutions/saas | ${SITE_BASE_URL}/solutions/woocommerce | ${SITE_BASE_URL}/solutions/digital-products | ${SITE_BASE_URL}/solutions/agencies | ${SITE_BASE_URL}/solutions/creators
- Comparisons: ${SITE_BASE_URL}/compare/non-custodial-vs-custodial | ${SITE_BASE_URL}/compare/crypto-vs-cards-and-wires | ${SITE_BASE_URL}/compare/payvify-vs-traditional-gateways
- Legal Policies: ${SITE_BASE_URL}/terms | ${SITE_BASE_URL}/privacy | ${SITE_BASE_URL}/cookies

================================================================================
5. PUBLISHED GUIDES KNOWLEDGE BASE (${guides.length} LIVE GUIDES)
================================================================================

${fullGuides || "Visit https://payvify.io/guides for live operational playbooks."}

================================================================================
6. PUBLISHED BLOG & RESEARCH KNOWLEDGE BASE (${posts.length} LIVE ARTICLES)
================================================================================

${fullArticles || "Visit https://payvify.io/blog for live engineering articles."}
`;

  return new NextResponse(fullCorpus, {
    status: 200,
    headers: LLMS_FULL_HEADERS,
  });
}
