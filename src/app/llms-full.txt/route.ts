import { NextResponse } from "next/server";
import {
  getPlatformSettings,
  getEffectiveFeePercent,
  getSystemSettingsMap,
  query,
  type BlogPostRow,
  type GuideRow,
  type GuideStepItem,
} from "@/lib/db";
import {
  buildLiveContentWhereClause,
  filterLiveBlogPosts,
  filterLiveGuides,
} from "@/lib/content-visibility";
import { SUPPORTED_NETWORKS } from "@/lib/chains";
import { SITE_BASE_URL } from "@/lib/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  const settings = await getPlatformSettings();
  const activeFee = getEffectiveFeePercent(settings);
  const sysSettings = await getSystemSettingsMap();

  const { clause, nowIso } = buildLiveContentWhereClause(undefined, 1);

  const rawPosts = await query<BlogPostRow>(
    `SELECT * FROM blog_posts WHERE is_published = 1 AND ${clause} ORDER BY featured DESC, published_at DESC`,
    [nowIso]
  );
  const posts = filterLiveBlogPosts(rawPosts);

  const rawGuides = await query<GuideRow>(
    `SELECT * FROM guides
     WHERE ${clause}
     ORDER BY CASE learning_track
       WHEN 'fundamentals' THEN 1
       WHEN 'merchants' THEN 2
       WHEN 'developers' THEN 3
       WHEN 'security' THEN 4
       ELSE 5
     END ASC, track_order ASC`,
    [nowIso]
  );
  const guides = filterLiveGuides(rawGuides);

  const networkTable = Object.values(SUPPORTED_NETWORKS)
    .map(
      (n) =>
        `| ${n.name} | ${n.chainId} | \`${n.tokens.USDC.address}\` | \`${n.tokens.USDT.address}\` | ${n.tokens.USDC.decimals} | ${n.avgGasUsd} | ${n.explorerUrl} |`
    )
    .join("\n");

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

      return `================================================================================
OPERATIONAL GUIDE: ${guide.title}
URL: ${SITE_BASE_URL}/guides/${guide.slug}
TRACK: ${guide.learning_track} (#${guide.track_order}) | DIFFICULTY: ${guide.difficulty_level}
AUTHOR: ${guide.author_name} (${guide.author_role})
REVIEWER: ${guide.reviewer_name} (${guide.reviewer_role})
ESTIMATED COMPLETION: ${guide.estimated_minutes} min
================================================================================

### Subtitle
${guide.subtitle}

${takeawaysText ? `### Key Takeaways\n${takeawaysText}\n` : ""}
### Overview
${guide.intro_markdown}

### Step-by-Step Playbook
${stepsText}

${guide.deep_dive_markdown}

### Operational FAQs
${faqsText}`;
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

      return `================================================================================
ARTICLE: ${post.title}
URL: ${SITE_BASE_URL}/blog/${post.slug}
SCHEMA TYPE: ${post.schema_type || "TechArticle"} | CATEGORY: ${post.category}
AUTHOR: ${post.author_name} (${post.author_role})
TECHNICAL REVIEWER: ${post.reviewer_name} (${post.reviewer_role || "Technical Reviewer"})
PUBLISHED: ${post.published_at} | LAST REVIEWED: ${post.last_reviewed_at || post.updated_at}
READING TIME: ${post.reading_time_min || post.reading_time} min
================================================================================

### Executive Summary
${post.excerpt || post.meta_description}

${takeawaysText ? `### Key Takeaways\n${takeawaysText}\n` : ""}
${post.content}

### Structured FAQ Summary
${faqsText}

${sourcesText ? `### Citations & Technical References\n${sourcesText}\n` : ""}`;
    })
    .join("\n\n");

  const fullCorpus = `# Payvify.io — Complete Technical & Architectural Knowledge Corpus (llms-full.txt)

Base Origin: ${SITE_BASE_URL}
Platform Model: 100% Non-Custodial Crypto Payment Processor & Atomic Solidity Payment Router
Active Routing Fee: ${activeFee.toFixed(2)}% ($0.00 monthly base cost; hardcoded 5.00% maximum Solidity ceiling: MAX_FEE_BPS = 500)
Custody Risk: Zero (Payvify never holds, pools, freezes, or controls merchant or customer private keys)
Supported Interface Locales: English (en), Russian (ru), Spanish (es), French (fr), German (de) via NEXT_LOCALE
Policy Versions: Terms v${sysSettings.terms_version || "1.0"}, Privacy v${sysSettings.privacy_version || "1.0"}, Cookies v${sysSettings.cookie_policy_version || "1.0"}

## 1. Fee Comparison Matrix ($10,000 Monthly Volume, $100 Average Order)

| Processor Category | Percentage Fee | Fixed Per-Tx Fee | Rolling Reserve / Hold | Chargeback Penalty | Net Merchant Payout on $10,000 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Legacy Card Gateways (Stripe/PayPal) | 2.90% + FX | $0.30 | 5% - 10% on high-growth | $15 - $25 per dispute | $9,680.00 |
| Custodial Crypto Processors | 1.00% | Network sweep fee | Custodial withdrawal threshold | Custodial account freeze risk | $9,900.00 (minus sweep gas) |
| **Payvify Non-Custodial Router** | **${activeFee.toFixed(2)}%** | **$0.00** | **$0.00 (Instant Direct Wallet)** | **$0.00 (Irreversible On-Chain)** | **$${(10000 * (1 - activeFee / 100)).toFixed(2)}** |

## 2. Canonical Network & Multi-Chain Asset Matrix

| Network | Chain / Network ID | USDC Contract / Mint | USDT Contract / Mint | Decimals | Typical Gas | Explorer |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
${networkTable}
| Solana Mainnet | Mainnet-Beta | \`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v\` | \`Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB\` (+ Native \`SOL\` 9 dec) | 6 / 9 | ~$0.0005 | https://solscan.io |
| Bitcoin Mainnet | Bitcoin L1 (UTXO) | Native \`BTC\` (SegWit \`bc1q\` / Taproot \`bc1p\`) | BIP-21 Direct UTXO (546 sats dust floor) | 8 | ~$0.80 - $2.50 | https://mempool.space |

## 3. REST API v1 & Verification Specification

- **Create Invoice:** \`POST ${SITE_BASE_URL}/api/v1/invoices\` (Header: \`X-Payvify-Key: pvf_live_...\`)
- **Poll Invoice Status:** \`GET ${SITE_BASE_URL}/api/v1/invoices/[invoice_id]\`
- **Verify Transaction / Signature / TXID (Anti-Replay + Multi-Chain AML Guarded):** \`POST ${SITE_BASE_URL}/api/verify-payment\` (Enforces \`MALFORMED_TX_HASH\`, \`WRONG_NETWORK\`, \`TX_REPLAY_REJECTED\`, \`INVOICE_ALREADY_PAID\`, \`AML_ADDRESS_BLOCKED\`, EVM \`viem\` verification, Solana \`getTransaction\` SPL/lamport verification, and Bitcoin Esplora UTXO verification)
- **Webhook Verification:** \`X-Payvify-Signature: sha256=<hmac_sha256_hex_of_raw_body>\` using store \`whsec_...\` secret.

## 4. Trust, Compliance, Commercial Solutions & Legal Endpoints

- Operational Crypto Payment Guides Hub: ${SITE_BASE_URL}/guides
- No-KYC / No-KYB & Automated AML Architecture: ${SITE_BASE_URL}/no-kyc-compliance
- Non-Custodial Affiliate & Partner Program (20% Revenue Share, $10 Min Payout): ${SITE_BASE_URL}/affiliates
- Contact Engineering, Support & Safe Harbor Desk: ${SITE_BASE_URL}/contact
- Accept Assets: ${SITE_BASE_URL}/accept/usdc | ${SITE_BASE_URL}/accept/usdt | ${SITE_BASE_URL}/accept/sol | ${SITE_BASE_URL}/accept/btc | ${SITE_BASE_URL}/accept/eurc | ${SITE_BASE_URL}/accept/eth
- Network Processors: ${SITE_BASE_URL}/networks/base | ${SITE_BASE_URL}/networks/solana | ${SITE_BASE_URL}/networks/bitcoin | ${SITE_BASE_URL}/networks/polygon | ${SITE_BASE_URL}/networks/arbitrum | ${SITE_BASE_URL}/networks/bnb-chain
- Industry Solutions: ${SITE_BASE_URL}/solutions/freelancers | ${SITE_BASE_URL}/solutions/saas | ${SITE_BASE_URL}/solutions/woocommerce | ${SITE_BASE_URL}/solutions/digital-products | ${SITE_BASE_URL}/solutions/agencies | ${SITE_BASE_URL}/solutions/creators
- Architecture Comparisons: ${SITE_BASE_URL}/compare/non-custodial-vs-custodial | ${SITE_BASE_URL}/compare/crypto-vs-cards-and-wires | ${SITE_BASE_URL}/compare/payvify-vs-traditional-gateways
- Live Multi-RPC Network Status: ${SITE_BASE_URL}/status
- Crypto Payments & Web3 Glossary (25 A-Z Definitions): ${SITE_BASE_URL}/glossary
- Security & Vulnerability Disclosure: ${SITE_BASE_URL}/security
- YMYL Editorial Policy: ${SITE_BASE_URL}/editorial-policy
- About Payvify: ${SITE_BASE_URL}/about
- Terms & Conditions: ${SITE_BASE_URL}/terms
- GDPR Privacy Policy: ${SITE_BASE_URL}/privacy
- ePrivacy Cookie Policy: ${SITE_BASE_URL}/cookies

## 5. Operational Playbooks Library (${guides.length} Step-by-Step HowTo Guides)

${fullGuides}

## 6. Technical Research Library (${posts.length} Peer-Reviewed Articles)

${fullArticles}
`;

  return new NextResponse(fullCorpus, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
