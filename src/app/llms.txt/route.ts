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
import { applySettingsText } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import {
  INTEGRATIONS_HUB_PATH,
  WOOCOMMERCE_DOCS_PATH,
  buildIntegrationsLlmsSection,
  getIntegration,
  pluginReleaseFor,
} from "@/lib/integrations";
import {
  buildAcceptLlmsLines,
  litecoinWaitPhrase,
  mainnetPairCount,
  networkCoinList,
  wooCommerceSolutionSummary,
} from "./llms-content";
import { pausedPairsSentence, pausedRailKeysFromValues } from "@/lib/paused-pairs-text";

/** The WooCommerce line, from the registry and the plugin manifest (never hand-written claims). */
function wooCommerceLine(): string {
  const entry = getIntegration("woocommerce");
  if (!entry) return "";
  const release = pluginReleaseFor(entry);
  const version = release ? ` Version ${release.version}: ${SITE_BASE_URL}${release.downloadPath}.` : "";
  return `- [WooCommerce Crypto Gateway Plugin](${SITE_BASE_URL}${WOOCOMMERCE_DOCS_PATH}): ${entry.metaDescription} For stores priced in USD or EUR; it offers each of the {{rail_count}} network and coin pairs the store has a payout address for.${version} Also offered as the single file \`payvify-woocommerce.php\` at ${SITE_BASE_URL}/api/docs/woocommerce-plugin.`;
}

export const dynamic = "force-dynamic";

// Minutes, not a day: the text quotes the fee balance limit and the fee set in
// the super admin, so a change reaches crawlers soon (same as next.config.mjs).
const LLMS_HEADERS = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "public, max-age=300, s-maxage=600, stale-while-revalidate=300",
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
  // Without a router the stablecoins are direct transfers, and the sentence says so.
  const routerSentence = (key: EvmRouterKey): string => {
    const address = (routers[key] || "").trim();
    return address
      ? `\`PayvifyRouter\` at \`${address}\` splits the fee off USDC and USDT payments in the same transaction.`
      : "No `PayvifyRouter` is configured, so USDC and USDT are direct transfers with the fee on the fee balance.";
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

  // Settings tokens ({{fee_limit}}, {{rail_count}}, {{affiliate_share}}, ...)
  // in this text, in stored guide and article text and in the integration and
  // coin page text become the values set in the super admin (settings-text.ts).
  // Never throws: defaults on a failure.
  const settingsText = await getSettingsTextValues();
  // The intro lists every pair Payvify supports; pairs the super admin has
  // switched off are named after it, so no reader is offered a paused pair.
  const pausedNote = pausedPairsSentence(pausedRailKeysFromValues(settingsText));

  const markdown = applySettingsText(`# Payvify

> Non-custodial multi-chain stablecoin payment gateway and atomic smart contract router engineered for sovereign, No-KYC / No-KYB internet commerce.

Payvify (${SITE_BASE_URL}) routes ERC-20 USDC and USDT payments through non-upgradeable \`PayvifyRouter.sol\` smart contracts on Base, Polygon, Arbitrum One, and BNB Smart Chain, alongside native SPL/SOL atomic settlement on Solana, direct BIP-21 UTXO settlement on Bitcoin, Litecoin and Dogecoin, and USDT (TRC-20) and TRX on TRON. It also accepts EURC on Base and Solana, and the native coins ETH (Base, Arbitrum One), POL (Polygon) and BNB (BNB Smart Chain): ${mainnetPairCount()} network and coin pairs in all.${pausedNote ? ` ${pausedNote}` : ""} On the direct rails (Bitcoin, Litecoin, Dogecoin, TRON and the native ETH, POL and BNB, which the router does not handle) the whole payment goes to the merchant and the fee is added to the merchant's fee balance, which pauses those rails once it reaches the account's limit ({{fee_limit}} unless the account has its own) until it is paid in USDC or USDT. On router and Solana payments, merchants receive ${netMerchantPct}% directly into their own self-custodied wallets while ${activeFee.toFixed(2)}% (${feeBps} bps, capped permanently at 500 bps in Solidity) goes to the treasury in the same transaction. Throughout: zero custody of merchant funds, zero rolling reserves, zero chargebacks, real-time OFAC/AML address screening, and constant-time HMAC-SHA256 signed webhooks. For the complete technical specification, verified contract registry, and full guide/article corpus, read [Complete LLM Knowledge Base (llms-full.txt)](${SITE_BASE_URL}/llms-full.txt).

## Core Platform & Documentation

- [Payvify Homepage](${SITE_BASE_URL}/): Overview of non-custodial multi-chain crypto checkout, live ${activeFee.toFixed(2)}% fee calculator, and settlement architecture.
- [Complete AI & RAG Knowledge Corpus](${SITE_BASE_URL}/llms-full.txt): Self-contained technical specification covering smart contract addresses, REST API v1, webhook verification, and all published guides and research articles.
- [REST API v1 & Webhook Documentation](${SITE_BASE_URL}/docs): Integration reference for \`POST /api/v1/invoices\`, \`GET /api/v1/invoices/[invoice_id]\`, \`POST /api/verify-payment\`, and HMAC-SHA256 webhook verification.
- [Integrations Hub](${SITE_BASE_URL}${INTEGRATIONS_HUB_PATH}): Every way to add Payvify to a website: store plugins, payment links and buttons, and API guides with server code.
${wooCommerceLine()}
- [No-KYC / No-KYB & Automated AML Architecture](${SITE_BASE_URL}/no-kyc-compliance): Architectural explanation of non-custodial smart contract routing paired with real-time OFAC and exploit address screening.
- [Cryptographic & Smart Contract Security](${SITE_BASE_URL}/security): Threat model, \`PayvifyRouter.sol\` invariants, AES-256-GCM vault encryption, replay protection, and Safe Harbor disclosure policy.
- [Affiliate & Partner Revenue-Share Program](${SITE_BASE_URL}/affiliates): Non-custodial partner program paying {{affiliate_share,a}} recurring share of settled protocol fees in USDC or USDT.
- [Solutions for Freelancers](${SITE_BASE_URL}/solutions/freelancers): Direct wallet invoicing and public payment links without intermediary account holds.
- [Solutions for SaaS & AI Platforms](${SITE_BASE_URL}/solutions/saas): Programmable stablecoin checkout and HMAC-SHA256 webhook automation for software subscriptions and API credits.
- [Solutions for WooCommerce Stores](${SITE_BASE_URL}/solutions/woocommerce): ${wooCommerceSolutionSummary()}
- [Solutions for Digital Products](${SITE_BASE_URL}/solutions/digital-products): Chargeback-free global crypto checkout for digital downloads and licenses.
- [Solutions for Agencies & B2B](${SITE_BASE_URL}/solutions/agencies): High-value cross-border stablecoin invoice settlement without SWIFT delays or wire fees.
- [Solutions for Creators](${SITE_BASE_URL}/solutions/creators): Sovereign global monetization with instant direct-to-wallet payouts.
- [Non-Custodial vs. Custodial Gateways](${SITE_BASE_URL}/compare/non-custodial-vs-custodial): Architectural comparison of atomic smart contract splitting versus custodial balance pooling.
- [Crypto Settlement vs. Cards & SWIFT Wires](${SITE_BASE_URL}/compare/crypto-vs-cards-and-wires): Cost, finality, and chargeback comparison between Layer-2 stablecoins and legacy payment rails.
- [Payvify vs. Traditional Crypto Gateways](${SITE_BASE_URL}/compare/payvify-vs-traditional-gateways): Feature and fee comparison across custody risk, KYB friction, and multi-chain coverage.

## Supported Blockchain Networks

- [Base Mainnet Payment Gateway (Chain ID 8453)](${SITE_BASE_URL}/networks/base): ${networkCoinList("base")}. ${routerSentence("base")} Native ETH goes to the merchant in full, with the fee on the fee balance.
- [Polygon Mainnet Payment Gateway (Chain ID 137)](${SITE_BASE_URL}/networks/polygon): ${networkCoinList("polygon")}, with sub-cent gas costs. ${routerSentence("polygon")} Native POL goes to the merchant in full, with the fee on the fee balance.
- [Arbitrum One Payment Gateway (Chain ID 42161)](${SITE_BASE_URL}/networks/arbitrum): ${networkCoinList("arbitrum")}. ${routerSentence("arbitrum")} Native ETH goes to the merchant in full, with the fee on the fee balance.
- [BNB Smart Chain Payment Gateway (Chain ID 56)](${SITE_BASE_URL}/networks/bnb-chain): ${networkCoinList("bsc")}, with 18-decimal Binance-Peg USDC and USDT. ${routerSentence("bsc")} Native BNB goes to the merchant in full, with the fee on the fee balance.
- [Solana Mainnet Payment Gateway](${SITE_BASE_URL}/networks/solana): ${networkCoinList("solana")} (SPL tokens and native SOL), confirmed in about a second, with the fee split off in the same transaction.
- [Bitcoin Mainnet Payment Gateway](${SITE_BASE_URL}/networks/bitcoin): Direct BIP-21 SegWit (\`bc1q\`) and Taproot (\`bc1p\`) BTC UTXO settlement verified via redundant Esplora indexers.
- [TRON Payment Gateway (USDT TRC-20 and TRX)](${SITE_BASE_URL}/networks/tron): USDT TRC-20 verified from the Transfer event in the transaction receipt and TRX transfers, counted once the block is solidified (about a minute).
- [Litecoin Payment Gateway](${SITE_BASE_URL}/networks/litecoin): Native LTC to ltc1, L or M addresses, matched by exact amount and counted after {{blocks:litecoin,word}} (${litecoinWaitPhrase(settingsText.confirmations.litecoin)}).
- [Dogecoin Payment Gateway](${SITE_BASE_URL}/networks/dogecoin): Native DOGE to the merchant's own address, counted after {{confirmations:dogecoin,word}} one-minute {{blocks:dogecoin,unit}}.
${buildAcceptLlmsLines(SITE_BASE_URL, activeFee)}

## Integrations

${buildIntegrationsLlmsSection(SITE_BASE_URL)}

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
`, settingsText);

  return new NextResponse(markdown, {
    status: 200,
    headers: LLMS_HEADERS,
  });
}
