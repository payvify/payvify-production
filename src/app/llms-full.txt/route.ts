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
import { getRuntimeConfig } from "@/lib/runtime-config";
import { applySettingsText } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import {
  INTEGRATIONS_HUB_PATH,
  WOOCOMMERCE_DOCS_PATH,
  buildIntegrationsLlmsSection,
  getIntegration,
  pluginReleaseFor,
} from "@/lib/integrations";
import { BASE_EURC_ADDRESS, SOLANA_EURC_MINT } from "@/lib/chain-constants";
import { acceptPageUrls } from "../llms.txt/llms-content";

/** The WooCommerce plugin facts, from the plugin manifest (never a hand-written version). */
function wooCommercePluginText(): string {
  const entry = getIntegration("woocommerce");
  const release = entry ? pluginReleaseFor(entry) : undefined;
  const zip = release
    ? `the zip ${SITE_BASE_URL}${release.downloadPath} (version ${release.version}, SHA-256 ${release.sha256})`
    : `the zip listed on ${SITE_BASE_URL}${WOOCOMMERCE_DOCS_PATH}`;
  return `Downloadable as ${zip}, or as the single PHP file \`payvify-woocommerce.php\` from \`GET ${SITE_BASE_URL}/api/docs/woocommerce-plugin\`. It works in stores priced in USD or EUR, with the classic checkout and the Checkout block, and offers each of the {{rail_count}} network and coin pairs the store has a payout address for. It creates an invoice per order, verifies the HMAC-SHA256 webhook and marks the order paid. Setup guide: ${SITE_BASE_URL}${WOOCOMMERCE_DOCS_PATH}.`;
}

export const dynamic = "force-dynamic";

// Minutes, not a day: the text quotes the fee balance limit and the fee set in
// the super admin, so a change reaches crawlers soon (same as next.config.mjs).
const LLMS_FULL_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=300",
};

type EvmRouterKey = "base" | "polygon" | "arbitrum" | "bsc";

export async function GET() {
  let activeFee = 0.5;
  let routers: Partial<Record<EvmRouterKey, string>> = {};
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
    routers = (await getRuntimeConfig()).routers;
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

  // Router addresses come from the live configuration, never from this file: a
  // redeploy changes them, and a stale address here would mislead integrators.
  const routerText = (key: EvmRouterKey): string => {
    const address = (routers[key] || "").trim();
    return address
      ? `\`${address}\``
      : "not configured (direct transfers)";
  };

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

  // Settings tokens ({{fee_limit}}, {{rail_count}}, {{wl_surcharge}}, ...) in
  // this text, in the stored guides and articles and in the integration text
  // become the values set in the super admin (settings-text.ts). Never
  // throws: defaults on a failure.
  const settingsText = await getSettingsTextValues();

  const fullCorpus = applySettingsText(`# Payvify — Complete AI & Technical Knowledge Base (llms-full.txt)

> Non-custodial multi-chain stablecoin payment gateway and atomic smart contract router engineered for sovereign, No-KYC / No-KYB internet commerce.

Canonical Origin: ${SITE_BASE_URL}
Summary Index: ${SITE_BASE_URL}/llms.txt
XML Sitemap: ${SITE_BASE_URL}/sitemap.xml
Active Protocol Fee: ${activeFee.toFixed(2)}% (${feeBps} bps; $0.00 monthly fee; immutable Solidity cap MAX_FEE_BPS = 500 / 5.00%)
Merchant Net Settlement: ${netMerchantPct}% settled directly to the merchant's own wallet in the same transaction on router and Solana payments; on the direct rails (Bitcoin, Litecoin, Dogecoin, TRON, native ETH, POL and BNB) the merchant receives 100% and the ${activeFee.toFixed(2)}% fee is added to the merchant's fee balance
Custody Model: 100% Non-Custodial (Payvify never holds, pools, sweeps, or controls merchant private keys or funds)
Onboarding Model: Instant No-KYC / No-KYB non-custodial wallet registration paired with real-time OFAC/AML wallet address screening
Supported UI Languages: English (en), Russian (ru), Spanish (es), French (fr), German (de)
Legal Policy Versions: Terms v${termsVersion}, Privacy v${privacyVersion}, Cookies v${cookieVersion}

================================================================================
1. ARCHITECTURE & NON-CUSTODIAL SETTLEMENT MODEL
================================================================================

Payvify eliminates custodial intermediary risk, rolling reserves, withdrawal delays, and chargebacks by executing payment splitting atomically on-chain:

1. **EVM Atomic Router Split (\`PayvifyRouter.sol\` — Solidity 0.8.20):**
   - Built with OpenZeppelin \`SafeERC20\`, \`ReentrancyGuard\`, and \`Ownable\`. The contract has not had a third-party audit.
   - When a customer pays an invoice via \`processPayment(bytes32 invoiceId, address merchant, address token, uint256 totalAmount)\`, the contract atomically transfers ${netMerchantPct}% (\`merchantAmount\`) directly from the payer to the merchant's self-custody wallet and ${activeFee.toFixed(2)}% (\`feeAmount\`) to the protocol treasury in a single transaction.
   - The contract records each payment before moving tokens and refuses to route the same payment twice, so a payer cannot pay one invoice twice by accident.
   - \`MAX_FEE_BPS = 500\` (5.00%) is a compile-time \`constant\`, so the fee can never exceed 5.00%. The contract owner can change the fee up to that cap, the treasury address and the token whitelist. Payments move from the payer straight to the merchant and treasury; the contract takes no custody of them.
   - If a merchant or chain operates without a router contract, Payvify supports \`direct_p2p\` micro-decimal verification mode sending 100% directly to the merchant's wallet.

2. **Solana Mainnet Native Atomic Settlement (~0.4s block time):**
   - Constructs a single atomic Solana transaction transferring ${netMerchantPct}% to the merchant's Associated Token Account (or native SOL pubkey) and ${activeFee.toFixed(2)}% to the treasury for canonical SPL USDC, SPL USDT, SPL EURC, or native SOL, verified via \`getTransaction\` at \`confirmed\` commitment.

3. **Bitcoin Mainnet Native BIP-21 UTXO Settlement:**
   - Generates standard BIP-21 payment URIs for SegWit (\`bc1q...\`), Taproot (\`bc1p...\`), and Base58Check addresses with a strict 546-satoshi dust floor, verified deterministically via redundant Esplora indexers (\`mempool.space\` and \`blockstream.info\`).

4. **Litecoin, Dogecoin and TRON Direct Settlement:**
   - Litecoin (\`ltc1\`, \`L\` and \`M\` addresses, {{confirmations:litecoin,noun}}) is verified through the Esplora API at litecoinspace.org; Dogecoin ({{confirmations:dogecoin,noun}}) through dogechain.com, converted to exact koinu without floating point. Payments are matched by the exact amount sent to the merchant's address, or by a pasted transaction ID.
   - TRON: USDT (TRC-20, contract \`TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t\`) is read from the Transfer event in the transaction receipt, never from call data, and TRX from the TransferContract. A payment counts only once its block is solidified (walletsolidity), about a minute after inclusion. Addresses are checksum-validated (Base58Check / bech32 / bech32m) before they are saved.

5. **How the Fee Is Collected on Direct Rails:**
   - An ordinary wallet cannot split a Bitcoin, Litecoin, Dogecoin or TRON payment between two recipients, and a \`direct_p2p\` invoice pays the merchant only, so on those rails the whole payment goes to the merchant and the ${activeFee.toFixed(2)}% fee is added to the merchant's fee balance. Native ETH (Base, Arbitrum One), POL (Polygon) and BNB (BNB Smart Chain) are plain transfers the router does not handle, so they are settled the same way, as is EURC on Base while the router does not list it. When the balance reaches the account's limit ({{fee_limit}} unless the account has its own), those rails pause until the merchant pays it in USDC or USDT; router and Solana payments keep working throughout.
   - White-label checkout (the merchant's own name, logo and colour on the payment page) adds {{wl_surcharge,a}} surcharge until a store has settled {{wl_free_threshold}}, then it is free.

6. **Why No-KYC / No-KYB Applies:**
   - Payvify is non-custodial software: it never takes possession or control of customer or merchant funds, which is why it does not collect KYC/KYB documents at signup. This describes how the product works and is not a legal opinion; merchants remain responsible for the rules that apply to them. Payvify screens addresses against published OFAC SDN and known exploit lists when a payout wallet is saved and when a payment is verified.

7. **Fee Comparison ($10,000 Monthly Volume, $100 Average Order):**
   - Traditional Card Processors (2.9% + $0.30): $320.00 fees + rolling reserves + $15-$25 chargeback penalties -> $9,680.00 net.
   - Custodial Crypto Gateways (1.0% + withdrawal gas): $100.00+ fees + custodial freeze/insolvency risk -> ~$9,900.00 net.
   - Payvify Non-Custodial Router (${activeFee.toFixed(2)}% + $0 fixed): $${(10000 * (activeFee / 100)).toFixed(2)} protocol fee, $0 reserves, $0 chargebacks -> $${(10000 * (1 - activeFee / 100)).toFixed(2)} instant direct-to-wallet net.

================================================================================
2. PRODUCTION SMART CONTRACTS & SETTLEMENT RAILS
================================================================================

The \`PayvifyRouter.sol\` contract is deployed on each EVM mainnet listed below. The fee is stored in each contract and capped by \`MAX_FEE_BPS = 500\` (5.00%). Router addresses are shown as currently configured:

| Network | Chain ID | PayvifyRouter Contract | Supported Assets & Canonical Token Contracts | Block Explorer |
| :--- | :--- | :--- | :--- | :--- |
| **Base Mainnet** | \`8453\` | ${routerText("base")} | USDC: \`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913\` (6 dec), USDT: \`0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2\` (6 dec), EURC: \`${BASE_EURC_ADDRESS}\` (6 dec; through the router when it lists EURC, otherwise direct + fee balance), Native \`ETH\` (18 dec; direct + fee balance) | https://basescan.org |
| **Polygon Mainnet** | \`137\` | ${routerText("polygon")} | USDC: \`0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359\` (6 dec), USDT: \`0xc2132D05D31c914a87C6611C10748AEb04B58e8F\` (6 dec), Native \`POL\` (18 dec; direct + fee balance) | https://polygonscan.com |
| **Arbitrum One** | \`42161\` | ${routerText("arbitrum")} | USDC: \`0xaf88d065e77c8cC2239327C5EDb3A432268e5831\` (6 dec), USDT: \`0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9\` (6 dec), Native \`ETH\` (18 dec; direct + fee balance) | https://arbiscan.io |
| **BNB Smart Chain** | \`56\` | ${routerText("bsc")} | USDC: \`0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d\` (18 dec), USDT: \`0x55d398326f99059fF775485246999027B3197955\` (18 dec), Native \`BNB\` (18 dec; direct + fee balance) | https://bscscan.com |
| **Solana Mainnet** | Mainnet-Beta | Native SPL / SOL Atomic Split | USDC Mint: \`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v\` (6 dec), USDT Mint: \`Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB\` (6 dec), EURC Mint: \`${SOLANA_EURC_MINT}\` (6 dec), Native \`SOL\` (9 dec) | https://solscan.io |
| **Bitcoin Mainnet** | Bitcoin L1 | Native BIP-21 UTXO Settlement | Native \`BTC\` (8 dec / satoshis, SegWit \`bc1q\` & Taproot \`bc1p\`, 546-sat dust guard) | https://mempool.space |
| **TRON Mainnet** | \`728126428\` | Direct to merchant + fee balance | USDT (TRC-20): \`TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t\` (6 dec), Native \`TRX\` (6 dec / sun) | https://tronscan.org |
| **Litecoin Mainnet** | Litecoin L1 | Direct UTXO + fee balance | Native \`LTC\` (8 dec / litoshi, \`ltc1\`, \`L\`, \`M\` addresses) | https://litecoinspace.org |
| **Dogecoin Mainnet** | Dogecoin L1 | Direct UTXO + fee balance | Native \`DOGE\` (8 dec / koinu, \`D\` and \`A\`/\`9\` addresses) | https://dogechain.com |

================================================================================
3. MERCHANT INTEGRATION, REST API V1 & SECURITY CONTROLS
================================================================================

### 3.1 Invoice Creation & Verification Workflow
1. **Create Invoice (\`POST ${SITE_BASE_URL}/api/v1/invoices\`):**
   - Authenticate with header \`X-Payvify-Key: pvf_live_<store_api_key>\`.
   - Pass \`amount\` (USD, or EUR with \`amount_currency\`), optionally \`currency\` (\`USDC\`, \`USDT\`, \`EURC\`, \`SOL\`, \`BTC\`, \`ETH\`, \`POL\`, \`BNB\`, \`LTC\`, \`DOGE\` or \`TRX\`) and \`network\` (\`base\`, \`polygon\`, \`arbitrum\`, \`bsc\`, \`solana\`, \`bitcoin\`, \`litecoin\`, \`dogecoin\` or \`tron\`); leave them out and the customer chooses at checkout. Also \`order_id\`, \`callback_url\` and \`success_url\`.
   - Returns \`invoice_id\`, hosted checkout URL \`${SITE_BASE_URL}/pay/{invoice_id}\`, exact token \`pay_amount\`, \`merchant_wallet\`, \`router_address\` (if EVM router mode), and deterministic \`invoice_bytes32\`.
2. **Query Invoice Status (\`GET ${SITE_BASE_URL}/api/v1/invoices/{invoice_id}\`):**
   - Returns live invoice status (\`pending\`, \`confirming\`, \`paid\`, \`expired\`), confirmation count, and settled \`tx_hash\`.
3. **On-Chain Receipt Verification (\`POST ${SITE_BASE_URL}/api/verify-payment\`):**
   - Verifies EVM logs/receipts via \`viem\`, Solana SPL/lamport balance deltas via JSON-RPC, Bitcoin and Litecoin outputs via Esplora, Dogecoin outputs via dogechain.com, and TRON receipts via the walletsolidity API.
   - Enforces strict cross-invoice anti-replay (\`TX_REPLAY_REJECTED\`), network/chain-ID validation, token contract validation, exact amount verification, and payer AML screening (\`AML_ADDRESS_BLOCKED\`).
4. **WooCommerce Plugin:**
   - ${wooCommercePluginText()}
   - Plugins for Easy Digital Downloads, PrestaShop, OpenCart, Magento 2 and WHMCS, and guides for every other platform, are listed in section 4 below and at ${SITE_BASE_URL}${INTEGRATIONS_HUB_PATH}.

### 3.2 HMAC-SHA256 Webhook Verification
Every \`invoice.paid\` webhook POST includes:
- \`X-Payvify-Event: invoice.paid\`
- \`X-Payvify-Signature: sha256=<hex_digest>\`
- \`X-Payvify-Delivery: whlog_...\` (new on every attempt, so it is not an idempotency key)

Merchants compute \`HMAC_SHA256(raw_request_body, webhook_secret)\` using their store's full \`whsec_...\` secret as the key, compare digests using a constant-time equality check (\`crypto.timingSafeEqual\`, \`hash_equals\`, \`hmac.compare_digest\`), refuse a body whose \`timestamp\` is more than 15 minutes old, check that \`invoice_id\` matches the invoice stored on the order and that the amount matches, then fulfil the order once and answer 2xx within 8 seconds without a redirect. Each invoice gets up to 5 delivery attempts in total, so integrations also poll \`GET /api/v1/invoices/{invoice_id}\` as a fallback.

### 3.3 Defense-in-Depth Infrastructure Security
- **Triple-Factor Credential & Vault Security:** Merchant accounts combine username, cost-12 bcrypt password hashing, and a high-entropy personal recovery key (\`pvf_user_...\`). All sensitive runtime API keys and webhook secrets are encrypted at rest in PostgreSQL using AES-256-GCM (96-bit random IV + 128-bit authentication tag).
- **Multi-RPC Failover & Circuit Breakers:** Every supported blockchain is backed by prioritized primary and secondary RPC/Esplora providers (Alchemy, Helius, Chainstack, dRPC, Mempool.space, Blockstream) with automatic latency tracking and exponential cooldown circuit breakers (5m / 15m / 60m).
- **Real-Time OFAC & Exploit Screening:** Both merchant payout wallets and payer addresses are screened against sanctioned OFAC SDN and known exploit address databases across EVM, Solana, Bitcoin, Litecoin, Dogecoin and TRON formats.

================================================================================
4. INTEGRATIONS: STORE PLUGINS, PAYMENT LINKS AND API GUIDES
================================================================================

${buildIntegrationsLlmsSection(SITE_BASE_URL, { detailed: true })}

================================================================================
5. INDEX OF VERIFIED PUBLIC ROUTES
================================================================================

- Homepage: ${SITE_BASE_URL}/
- Documentation & REST API v1: ${SITE_BASE_URL}/docs
- Integrations Hub: ${SITE_BASE_URL}${INTEGRATIONS_HUB_PATH}
- WooCommerce Integration Guide: ${SITE_BASE_URL}${WOOCOMMERCE_DOCS_PATH}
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
- Accept Assets: ${acceptPageUrls(SITE_BASE_URL).join(" | ")}
- Blockchain Networks: ${SITE_BASE_URL}/networks/base | ${SITE_BASE_URL}/networks/polygon | ${SITE_BASE_URL}/networks/arbitrum | ${SITE_BASE_URL}/networks/bnb-chain | ${SITE_BASE_URL}/networks/solana | ${SITE_BASE_URL}/networks/bitcoin | ${SITE_BASE_URL}/networks/tron | ${SITE_BASE_URL}/networks/litecoin | ${SITE_BASE_URL}/networks/dogecoin
- Industry Solutions: ${SITE_BASE_URL}/solutions/freelancers | ${SITE_BASE_URL}/solutions/saas | ${SITE_BASE_URL}/solutions/woocommerce | ${SITE_BASE_URL}/solutions/digital-products | ${SITE_BASE_URL}/solutions/agencies | ${SITE_BASE_URL}/solutions/creators
- Comparisons: ${SITE_BASE_URL}/compare/non-custodial-vs-custodial | ${SITE_BASE_URL}/compare/crypto-vs-cards-and-wires | ${SITE_BASE_URL}/compare/payvify-vs-traditional-gateways
- Legal Policies: ${SITE_BASE_URL}/terms | ${SITE_BASE_URL}/privacy | ${SITE_BASE_URL}/cookies

================================================================================
6. PUBLISHED GUIDES KNOWLEDGE BASE (${guides.length} LIVE GUIDES)
================================================================================

${fullGuides || "Visit https://payvify.io/guides for live operational playbooks."}

================================================================================
7. PUBLISHED BLOG & RESEARCH KNOWLEDGE BASE (${posts.length} LIVE ARTICLES)
================================================================================

${fullArticles || "Visit https://payvify.io/blog for live engineering articles."}
`, settingsText);

  return new NextResponse(fullCorpus, {
    status: 200,
    headers: LLMS_FULL_HEADERS,
  });
}
