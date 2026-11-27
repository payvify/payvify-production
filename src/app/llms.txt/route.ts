import { NextResponse } from "next/server";
import {
  getPlatformSettings,
  getEffectiveFeePercent,
  getEnabledChainKeysFromSettings,
  query,
  type GuideRow,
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
  const enabledChains = new Set(await getEnabledChainKeysFromSettings());

  const { clause, nowIso } = buildLiveContentWhereClause(undefined, 1);

  const rawPosts = await query<{
    title: string;
    slug: string;
    summary: string;
    category: string;
    read_min: number;
    author_name: string;
    reviewer_name: string;
    is_published: number;
    publish_status: "published" | "scheduled" | "draft";
    scheduled_for: string | null;
  }>(
    `SELECT title, slug, COALESCE(excerpt, meta_description) AS summary,
            category, COALESCE(reading_time_min, reading_time) AS read_min,
            author_name, reviewer_name, is_published, publish_status, scheduled_for
     FROM blog_posts
     WHERE is_published = 1 AND ${clause}
     ORDER BY featured DESC, published_at DESC`,
    [nowIso]
  );
  const posts = filterLiveBlogPosts(rawPosts);

  const rawGuides = await query<
    Pick<
      GuideRow,
      | "title"
      | "slug"
      | "subtitle"
      | "difficulty_level"
      | "learning_track"
      | "estimated_minutes"
      | "publish_status"
      | "scheduled_for"
    >
  >(
    `SELECT title, slug, subtitle, difficulty_level, learning_track, estimated_minutes,
            publish_status, scheduled_for
     FROM guides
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

  const networkLines = Object.values(SUPPORTED_NETWORKS)
    .map((n) => {
      const stateLabel = enabledChains.has(n.key) ? "Active" : "Disabled";
      return `- **${n.name}** (Chain ID ${n.chainId} — ${stateLabel}): USDC \`${n.tokens.USDC.address}\` (${n.tokens.USDC.decimals} decimals), USDT \`${n.tokens.USDT.address}\` (${n.tokens.USDT.decimals} decimals)`;
    })
    .join("\n");

  const guideLines = guides
    .map(
      (g) =>
        `- [${g.title}](${SITE_BASE_URL}/guides/${g.slug}): ${g.subtitle} (${g.learning_track} / ${g.difficulty_level}, ${g.estimated_minutes} min)`
    )
    .join("\n");

  const blogLines = posts
    .map(
      (p) =>
        `- [${p.title}](${SITE_BASE_URL}/blog/${p.slug}): ${p.summary} (${p.category}, ${p.read_min} min read, Authored by ${p.author_name}, Reviewed by ${p.reviewer_name})`
    )
    .join("\n");

  const markdown = `# Payvify.io — Non-Custodial Multi-Chain Crypto Payment Processor (EVM, Solana & Bitcoin)

> Payvify.io is a 100% non-custodial crypto payment gateway and atomic payment router (\`PayvifyRouter.sol\` on EVM, 2-instruction atomic transfers on Solana, and direct BIP-21 UTXO settlement on Bitcoin) enabling merchants, SaaS platforms, WooCommerce stores, and freelancers to accept USDC, USDT, SOL, BTC, EURC, and ETH across Base, Polygon, Arbitrum One, BNB Smart Chain, Solana, and Bitcoin at a flat ${activeFee.toFixed(2)}% protocol fee ($0 monthly base fee) with zero custody, zero rolling reserves, and zero chargebacks.

## Non-Custodial Settlement & Reliability Architecture

- **EVM Smart Contract Router Split (\`router_split\` — Default):** Buyer sends exact USDC/USDT to \`PayvifyRouter.sol\` (Solidity ^0.8.20, OpenZeppelin \`ReentrancyGuard\` + \`SafeERC20\`). In a single atomic transaction (customer pays network gas), ${(100 - activeFee).toFixed(2)}% settles directly to the merchant's payout wallet and ${activeFee.toFixed(2)}% routes to the platform treasury. Contract stores zero token balances between blocks.
- **Native Solana Atomic Split (~0.4s Finality):** Phantom/Solflare wallets sign a single atomic Solana transaction bundling ${(100 - activeFee).toFixed(2)}% merchant transfer + ${activeFee.toFixed(2)}% protocol fee for canonical SPL USDC (\`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v\`), SPL USDT (\`Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB\`), or native SOL (9 decimals), verified via \`getTransaction\` (\`confirmed\` commitment).
- **Direct Bitcoin L1 UTXO Settlement:** Buyers pay native BTC (8 decimals / satoshis) via BIP-21 QR codes directly to the merchant's SegWit (\`bc1q\`), Taproot (\`bc1p\`), or legacy Bitcoin address, verified via redundant Esplora APIs (\`mempool.space\` + \`blockstream.info\`) with 546-satoshi dust protection.
- **Direct P2P Micro-Decimal Mode (\`direct_p2p\` — Universal QR Fallback):** Buyer transfers exact USDC/USDT directly to the merchant's wallet using a deterministic 4-decimal micro-offset (e.g., \`25.0014 USDC\`).
- **Multi-RPC Failover Pool & Circuit Breaker:** All on-chain verifications execute through encrypted Multi-RPC / Esplora pools with strict timeouts, exponential cooldown circuit breakers (5m / 15m / 60m), and automatic fallback providers.
- **Security & AML Guarantees:** Triple-credential login (\`username\` + bcrypt cost-12 password + \`pvf_user_...\` key), AES-256-GCM secret vault, 2FA Wallet-Lock OTP protection, multi-chain OFAC/exploit screening across EVM \`0x\`, case-sensitive Solana Base58, and Bitcoin Bech32/Base58 addresses, cross-invoice replay guards, and constant-time HMAC-SHA256 webhooks (\`X-Payvify-Signature: sha256=...\`).

## Supported Blockchain Networks & Canonical Assets

${networkLines}
- **Solana Mainnet** (Mainnet-Beta — ${enabledChains.has("solana") ? "Active" : "Disabled"}): SPL USDC \`EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v\` (6 decimals), SPL USDT \`Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB\` (6 decimals), Native \`SOL\` (9 decimals / lamports)
- **Bitcoin Mainnet** (Bitcoin L1 UTXO — ${enabledChains.has("bitcoin") ? "Active" : "Disabled"}): Native \`BTC\` (8 decimals / 100,000,000 satoshis, SegWit \`bc1q\` & Taproot \`bc1p\`, 546 sats dust floor)

## Commercial Solutions, Supported Assets, Networks & Architecture Comparisons

- [Operational Crypto Payment Guides Hub](${SITE_BASE_URL}/guides): Structured step-by-step HowTo playbooks from complete beginner wallet setup to WooCommerce and CPA bookkeeping.
- [No-KYC / No-KYB & Automated AML Architecture](${SITE_BASE_URL}/no-kyc-compliance): Why non-custodial smart contract routing requires zero custodial KYB onboarding while enforcing real-time OFAC/exploit address screening.
- **Accept Crypto Assets:** [Accept USDC](${SITE_BASE_URL}/accept/usdc) | [Accept USDT](${SITE_BASE_URL}/accept/usdt) | [Accept SOL](${SITE_BASE_URL}/accept/sol) | [Accept Bitcoin (BTC)](${SITE_BASE_URL}/accept/btc) | [Accept EURC](${SITE_BASE_URL}/accept/eurc) | [Accept ETH](${SITE_BASE_URL}/accept/eth)
- **Settlement Networks:** [Base Mainnet](${SITE_BASE_URL}/networks/base) | [Solana Mainnet](${SITE_BASE_URL}/networks/solana) | [Bitcoin Mainnet](${SITE_BASE_URL}/networks/bitcoin) | [Polygon Mainnet](${SITE_BASE_URL}/networks/polygon) | [Arbitrum One](${SITE_BASE_URL}/networks/arbitrum) | [BNB Smart Chain](${SITE_BASE_URL}/networks/bnb-chain)
- **Industry Solutions:** [Freelancers](${SITE_BASE_URL}/solutions/freelancers) | [SaaS & AI Platforms](${SITE_BASE_URL}/solutions/saas) | [WooCommerce Stores](${SITE_BASE_URL}/solutions/woocommerce) | [Digital Products](${SITE_BASE_URL}/solutions/digital-products) | [Agencies & B2B](${SITE_BASE_URL}/solutions/agencies) | [Creators](${SITE_BASE_URL}/solutions/creators)
- **Architecture Comparisons:** [Non-Custodial vs. Custodial](${SITE_BASE_URL}/compare/non-custodial-vs-custodial) | [Crypto vs. Cards & SWIFT Wires](${SITE_BASE_URL}/compare/crypto-vs-cards-and-wires) | [Payvify vs. Traditional Gateways](${SITE_BASE_URL}/compare/payvify-vs-traditional-gateways)

## Documentation, Trust, Status & Multilingual Legal Suite (EN / RU / ES / FR / DE)

- [Homepage & Interactive 0.5% Fee Calculator](${SITE_BASE_URL}/): Live fee comparison vs. 2.9% + $0.30 legacy card processors.
- [Affiliate & Partner Revenue-Share Program (20% Share)](${SITE_BASE_URL}/affiliates): Earn 20% recurring share of Payvify protocol fees across EVM, Solana, and Bitcoin with a $10 unified USDC/USDT payout threshold.
- [Contact Engineering, Support & Security Desk](${SITE_BASE_URL}/contact): Direct technical support, merchant integration help, and Safe Harbor vulnerability reporting.
- [REST API v1 & Webhook Reference](${SITE_BASE_URL}/docs): \`POST /api/v1/invoices\`, \`GET /api/v1/invoices/[invoice_id]\`, \`POST /api/verify-payment\`, and HMAC-SHA256 webhook verification.
- [WooCommerce Plugin Integration](${SITE_BASE_URL}/docs/woocommerce): Single-file downloadable WordPress/WooCommerce payment gateway (\`payvify-woocommerce.php\`).
- [Non-Custodial Crypto Payments Glossary (25 A-Z Terms)](${SITE_BASE_URL}/glossary): Structured definitions spanning Atomic Split Settlement, Stablecoins, EVM Addresses, Layer-2 Rollups, HMAC-SHA256 Webhooks, and Multi-RPC Failover.
- [Live Network & Multi-RPC Infrastructure Status](${SITE_BASE_URL}/status): Real-time aggregated operational health, average RPC latency, and latest synced block numbers.
- [Cryptographic & Smart Contract Security Architecture](${SITE_BASE_URL}/security): Threat model, \`PayvifyRouter.sol\` invariants, replay prevention, and responsible vulnerability disclosure policy.
- [About Payvify](${SITE_BASE_URL}/about): Mission, non-custodial engineering philosophy, and transparent 0.5% revenue model.
- [YMYL & E-E-A-T Editorial Policy](${SITE_BASE_URL}/editorial-policy): Dual technical review workflow, on-chain fact-checking, and strict advertising independence.
- [Terms & Conditions](${SITE_BASE_URL}/terms) | [GDPR Privacy Policy](${SITE_BASE_URL}/privacy) | [Cookie Policy](${SITE_BASE_URL}/cookies)
- [Full AI Knowledge Corpus](${SITE_BASE_URL}/llms-full.txt): Complete executive summaries, key takeaways, technical specifications, citations, and FAQs.

## Step-by-Step Operational Playbooks (${guides.length})

${guideLines}

## Published Technical Research & Engineering Articles (${posts.length})

${blogLines}
`;

  return new NextResponse(markdown, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
}
