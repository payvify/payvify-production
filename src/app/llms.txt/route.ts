import { NextResponse } from "next/server";
import {
  getPlatformSettings,
  getEffectiveFeePercent,
  query,
  queryOne,
  type GuideRow,
} from "@/lib/db";
import { filterLiveBlogPosts, filterLiveGuides } from "@/lib/content-visibility";
import { SITE_BASE_URL } from "@/lib/schema";
import { getRuntimeConfig } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

const LLMS_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "public, max-age=3600, s-maxage=86400",
};

type EvmRouterKey = "base" | "polygon" | "arbitrum" | "bsc";

export async function GET() {
  let activeFee = 0.5;
  let routers: Partial<Record<EvmRouterKey, string>> = {};
  let guides: Array<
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
  > = [];
  let posts: Array<{
    title: string;
    slug: string;
    summary: string;
    category: string;
    read_min: number;
    is_published: number;
    publish_status: "published" | "scheduled" | "draft";
    scheduled_for: string | null;
  }> = [];

  try {
    const [settings, clockRow] = await Promise.all([
      getPlatformSettings(),
      queryOne<{ db_now: string }>("SELECT NOW()::text AS db_now"),
    ]);
    activeFee = getEffectiveFeePercent(settings);
    routers = (await getRuntimeConfig()).routers;

    const refNow = clockRow?.db_now ? new Date(clockRow.db_now) : new Date();
    const nowIso = refNow.toISOString();
    const liveClause =
      "(publish_status = 'published' OR (publish_status = 'scheduled' AND scheduled_for IS NOT NULL AND scheduled_for <= $1))";

    const [rawGuides, rawPosts] = await Promise.all([
      query<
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
      query<{
        title: string;
        slug: string;
        summary: string;
        category: string;
        read_min: number;
        is_published: number;
        publish_status: "published" | "scheduled" | "draft";
        scheduled_for: string | null;
      }>(
        `SELECT title, slug, COALESCE(excerpt, meta_description) AS summary,
                category, COALESCE(reading_time_min, reading_time) AS read_min,
                is_published, publish_status, scheduled_for
         FROM blog_posts
         WHERE is_published = 1 AND ${liveClause}
         ORDER BY featured DESC, published_at DESC`,
        [nowIso]
      ),
    ]);

    guides = filterLiveGuides(rawGuides, refNow);
    posts = filterLiveBlogPosts(rawPosts, refNow);
  } catch {
    // Graceful static fallback when database is unreachable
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

  const guideLines = guides
    .map(
      (g) =>
        `- [${g.title}](${SITE_BASE_URL}/guides/${g.slug}): ${g.subtitle}`
    )
    .join("\n");

  const blogLines = posts
    .map(
      (p) =>
        `- [${p.title}](${SITE_BASE_URL}/blog/${p.slug}): ${p.summary}`
    )
    .join("\n");

  const markdown = `# Payvify

> Non-custodial multi-chain stablecoin payment gateway and atomic smart contract router engineered for sovereign, No-KYC / No-KYB internet commerce.

Payvify (${SITE_BASE_URL}) routes ERC-20 USDC and USDT payments through immutable \`PayvifyRouter.sol\` smart contracts on Base, Polygon, Arbitrum One, and BNB Smart Chain, alongside native SPL/SOL atomic settlement on Solana, direct BIP-21 UTXO settlement on Bitcoin, Litecoin and Dogecoin, and USDT (TRC-20) and TRX on TRON. On the direct rails (Bitcoin, Litecoin, Dogecoin and TRON) the whole payment goes to the merchant and the fee is added to the merchant's fee balance, which pauses those rails at $5 until it is paid in USDC or USDT. Merchants receive ${netMerchantPct}% directly into their own self-custodied wallets while ${activeFee.toFixed(2)}% (${feeBps} bps, capped permanently at 500 bps in Solidity) routes atomically in the same transaction, with zero custody of merchant funds, zero rolling reserves, zero chargebacks, real-time OFAC/AML address screening, and constant-time HMAC-SHA256 signed webhooks. For the complete technical specification, verified contract registry, and full guide/article corpus, read [Complete LLM Knowledge Base (llms-full.txt)](${SITE_BASE_URL}/llms-full.txt).

## Core Platform & Documentation

- [Payvify Homepage](${SITE_BASE_URL}/): Overview of non-custodial multi-chain crypto checkout, live ${activeFee.toFixed(2)}% fee calculator, and settlement architecture.
- [Complete AI & RAG Knowledge Corpus](${SITE_BASE_URL}/llms-full.txt): Self-contained technical specification covering smart contract addresses, REST API v1, webhook verification, and all published guides and research articles.
- [REST API v1 & Webhook Documentation](${SITE_BASE_URL}/docs): Integration reference for \`POST /api/v1/invoices\`, \`GET /api/v1/invoices/[invoice_id]\`, \`POST /api/verify-payment\`, and HMAC-SHA256 webhook verification.
- [WooCommerce Crypto Gateway Plugin](${SITE_BASE_URL}/docs/woocommerce): Single-file WordPress WooCommerce gateway (\`payvify-woocommerce.php\`) supporting EVM, Solana, Bitcoin, Litecoin, Dogecoin and TRON checkout.
- [No-KYC / No-KYB & Automated AML Architecture](${SITE_BASE_URL}/no-kyc-compliance): Architectural explanation of non-custodial smart contract routing paired with real-time OFAC and exploit address screening.
- [Cryptographic & Smart Contract Security](${SITE_BASE_URL}/security): Threat model, \`PayvifyRouter.sol\` invariants, AES-256-GCM vault encryption, replay protection, and Safe Harbor disclosure policy.
- [Affiliate & Partner Revenue-Share Program](${SITE_BASE_URL}/affiliates): Non-custodial partner program paying a 20% recurring share of settled protocol fees in USDC or USDT.
- [Solutions for Freelancers](${SITE_BASE_URL}/solutions/freelancers): Direct wallet invoicing and public payment links without intermediary account holds.
- [Solutions for SaaS & AI Platforms](${SITE_BASE_URL}/solutions/saas): Programmable stablecoin checkout and HMAC-SHA256 webhook automation for software subscriptions and API credits.
- [Solutions for WooCommerce Stores](${SITE_BASE_URL}/solutions/woocommerce): Instant non-custodial USDC, USDT, SOL, and BTC settlement for e-commerce merchants.
- [Solutions for Digital Products](${SITE_BASE_URL}/solutions/digital-products): Chargeback-free global crypto checkout for digital downloads and licenses.
- [Solutions for Agencies & B2B](${SITE_BASE_URL}/solutions/agencies): High-value cross-border stablecoin invoice settlement without SWIFT delays or wire fees.
- [Solutions for Creators](${SITE_BASE_URL}/solutions/creators): Sovereign global monetization with instant direct-to-wallet payouts.
- [Non-Custodial vs. Custodial Gateways](${SITE_BASE_URL}/compare/non-custodial-vs-custodial): Architectural comparison of atomic smart contract splitting versus custodial balance pooling.
- [Crypto Settlement vs. Cards & SWIFT Wires](${SITE_BASE_URL}/compare/crypto-vs-cards-and-wires): Cost, finality, and chargeback comparison between Layer-2 stablecoins and legacy payment rails.
- [Payvify vs. Traditional Crypto Gateways](${SITE_BASE_URL}/compare/payvify-vs-traditional-gateways): Feature and fee comparison across custody risk, KYB friction, and multi-chain coverage.

## Supported Blockchain Networks

- [Base Mainnet Payment Gateway (Chain ID 8453)](${SITE_BASE_URL}/networks/base): \`PayvifyRouter\` at ${routerText("base")} settling native USDC and USDT in ~2 seconds.
- [Polygon Mainnet Payment Gateway (Chain ID 137)](${SITE_BASE_URL}/networks/polygon): \`PayvifyRouter\` at ${routerText("polygon")} settling native USDC and USDT with sub-cent gas costs.
- [Arbitrum One Payment Gateway (Chain ID 42161)](${SITE_BASE_URL}/networks/arbitrum): \`PayvifyRouter\` at ${routerText("arbitrum")} settling Arbitrum USDC and USDT atomically.
- [BNB Smart Chain Payment Gateway (Chain ID 56)](${SITE_BASE_URL}/networks/bnb-chain): \`PayvifyRouter\` at ${routerText("bsc")} settling 18-decimal Binance-Peg USDC and USDT.
- [Solana Mainnet Payment Gateway](${SITE_BASE_URL}/networks/solana): Sub-second atomic SPL USDC, SPL USDT, and native SOL settlement confirmed in about a second.
- [Bitcoin Mainnet Payment Gateway](${SITE_BASE_URL}/networks/bitcoin): Direct BIP-21 SegWit (\`bc1q\`) and Taproot (\`bc1p\`) BTC UTXO settlement verified via redundant Esplora indexers.
- [TRON Payment Gateway (USDT TRC-20 and TRX)](${SITE_BASE_URL}/networks/tron): USDT TRC-20 verified from the Transfer event in the transaction receipt and TRX transfers, counted once the block is solidified (about a minute).
- [Litecoin Payment Gateway](${SITE_BASE_URL}/networks/litecoin): Native LTC to ltc1, L or M addresses, matched by exact amount and counted after two blocks (about five minutes).
- [Dogecoin Payment Gateway](${SITE_BASE_URL}/networks/dogecoin): Native DOGE to the merchant's own address, counted after six one-minute blocks.
- [Accept USDC Payments](${SITE_BASE_URL}/accept/usdc): Multi-chain Circle USDC acceptance across Base, Solana, Polygon, Arbitrum One, and BNB Smart Chain.
- [Accept USDT Payments](${SITE_BASE_URL}/accept/usdt): Multi-chain Tether USDT acceptance with atomic non-custodial settlement.
- [Accept EURC Payments](${SITE_BASE_URL}/accept/eurc): Circle's euro stablecoin on Base and Solana; an invoice stated in euros is paid in exactly that many EURC.
- [Accept Solana (SOL) Payments](${SITE_BASE_URL}/accept/sol): Native SOL checkout with real-time USD conversion and instant wallet settlement.
- [Accept Bitcoin (BTC) Payments](${SITE_BASE_URL}/accept/btc): Sovereign L1 Bitcoin checkout with zero intermediary custody.
- [Accept TRX Payments](${SITE_BASE_URL}/accept/trx): Native TRON coin priced at the live rate and credited once the block is final.
- [Accept Litecoin (LTC) Payments](${SITE_BASE_URL}/accept/ltc): Low-fee UTXO payments straight to the merchant's wallet.
- [Accept Dogecoin (DOGE) Payments](${SITE_BASE_URL}/accept/doge): Dogecoin priced at the live rate and paid straight to the merchant's wallet.

## Guides & Technical Resources

- [Operational Crypto Payment Guides Hub](${SITE_BASE_URL}/guides): Structured step-by-step merchant and developer playbooks from wallet setup to accounting reconciliation.
- [Engineering & Payment Architecture Blog](${SITE_BASE_URL}/blog): Technical research covering smart contract payment routers, stablecoin treasury operations, and Web3 security.
- [Non-Custodial Crypto Payments Glossary](${SITE_BASE_URL}/glossary): Structured A-Z reference defining atomic split settlement, EIP-55 checksums, SPL tokens, UTXOs, and HMAC-SHA256 webhooks.
${guideLines ? `${guideLines}\n` : ""}${blogLines ? `${blogLines}\n` : ""}
## Legal & Network Status

- [Live Network & Multi-RPC Status](${SITE_BASE_URL}/status): Real-time RPC pool health, latency telemetry, and synced block heights across all supported chains.
- [About Payvify](${SITE_BASE_URL}/about): Engineering mission, non-custodial design principles, and transparent ${activeFee.toFixed(2)}% protocol fee model.
- [Editorial & Technical Review Policy](${SITE_BASE_URL}/editorial-policy): Dual engineering review standards, on-chain verification methodology, and editorial independence.
- [Contact Support & Security Desk](${SITE_BASE_URL}/contact): Direct merchant integration support, compliance inquiries, and security vulnerability reporting.
- [Terms and Conditions](${SITE_BASE_URL}/terms): Governing terms for non-custodial software interface and smart contract router usage.
- [Privacy Policy](${SITE_BASE_URL}/privacy): GDPR-aligned data minimization, AES-256-GCM encryption practices, and user privacy rights.
- [Cookie Policy](${SITE_BASE_URL}/cookies): Strictly necessary session cookies and opt-in consent controls.
`;

  return new NextResponse(markdown, {
    status: 200,
    headers: LLMS_HEADERS,
  });
}
