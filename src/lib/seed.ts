import {
  rawExecute,
  rawQueryOne,
  withRawTransaction,
} from "./db";
import { SEED_ARTICLES_PART_1 } from "./seed-articles-part1";
import { SEED_ARTICLES_PART_2 } from "./seed-articles-part2";
import { BLOG_ENRICHMENT_BY_SLUG } from "./seed-enrichment";
import { SEED_BLOG_LOT_1 } from "./seed-blog-lot1";
import { SEED_BLOG_LOT_2 } from "./seed-blog-lot2";
import { SEED_BLOG_LOT_3 } from "./seed-blog-lot3";
import { SEED_GUIDES_TRACK_1 } from "./seed-guides-track1";
import { SEED_GUIDES_TRACK_2 } from "./seed-guides-track2";
import { SEED_GUIDES_TRACK_3 } from "./seed-guides-track3";
import { SEED_GUIDES_TRACK_4 } from "./seed-guides-track4";
import { encryptAesGcm, generateId } from "./security";
import { DEFAULT_AD_SLOTS } from "./seed-ad-slots";
import { WRITTEN_SETTINGS_TEXT_VALUES, applySettingsText } from "./settings-text";

/**
 * The length of a module text as visitors read it. Settings tokens
 * ({{fee_percent}} is 15 characters for "0.5%") make the module text longer
 * than the stored text it reads the same as, so the "seed text is longer, the
 * stored text must be an older, shorter version" checks below compare what
 * the texts read, at the values the seed text was written with.
 */
function readLength(text: string): number {
  return applySettingsText(text, WRITTEN_SETTINGS_TEXT_VALUES).length;
}

const DEFAULT_TREASURY =
  process.env.TREASURY_WALLET_BASE ||
  "0x71C7656EC7ab88b098defB751B7401B5f6d8976F";

/**
 * Recorded in `system_settings` once the starter content has been seeded.
 *
 * "Already seeded" used to be inferred from row counts (at least 40 articles and
 * 20 guides). Deleting a single starter article dropped the count below the
 * threshold, so every later cold start re-ran the seed, put the article back and
 * overwrote edited content. The marker records the fact itself: content an
 * operator removes stays removed. Bump the version to ship new starter content.
 */
export const CONTENT_SEED_MARKER_KEY = "content_seed_v1";

export async function seedDatabaseIfNeeded(options?: {
  force?: boolean;
}): Promise<void> {
  if (!options?.force) {
    const counts = await rawQueryOne<{
      g: number;
      b: number;
      s: number;
      s9: number;
      seeded: number;
    }>(
      `SELECT
        (SELECT COUNT(*)::int FROM guides) AS g,
        (SELECT COUNT(*)::int FROM blog_posts) AS b,
        (SELECT COUNT(*)::int FROM system_settings WHERE key = 'affiliate_enabled') AS s,
        (SELECT COUNT(*)::int FROM system_settings WHERE key = 'sprint9_schema_v1') AS s9,
        (SELECT COUNT(*)::int FROM system_settings WHERE key = $1) AS seeded`,
      [CONTENT_SEED_MARKER_KEY]
    );
    if (counts && Number(counts.seeded) >= 1) {
      return;
    }
    // Databases seeded before the marker existed: full content means done.
    if (
      counts &&
      Number(counts.g) >= 20 &&
      Number(counts.b) >= 40 &&
      Number(counts.s) >= 1 &&
      Number(counts.s9) >= 1
    ) {
      return;
    }
  }

  const now = new Date().toISOString();
  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io"
  ).replace(/\/$/, "");

  // 1. Seed singleton platform_settings (0.50% fee default)
  await rawExecute(
    `INSERT INTO platform_settings (
      id, fee_percent, promo_zero_fee,
      treasury_base, treasury_polygon, treasury_arbitrum, treasury_bsc, treasury_base_sepolia,
      router_base, router_polygon, router_arbitrum, router_bsc, router_base_sepolia,
      updated_at
    ) VALUES (1, 0.50, 0, $1, $2, $3, $4, $5, '', '', '', '', '', $6)
    ON CONFLICT (id) DO NOTHING`,
    [
      process.env.TREASURY_WALLET_BASE || DEFAULT_TREASURY,
      process.env.TREASURY_WALLET_POLYGON || DEFAULT_TREASURY,
      process.env.TREASURY_WALLET_ARBITRUM || DEFAULT_TREASURY,
      process.env.TREASURY_WALLET_BSC || DEFAULT_TREASURY,
      process.env.TREASURY_WALLET_BASE_SEPOLIA || DEFAULT_TREASURY,
      now,
    ]
  );

  // 2. Seed default system_settings keys idempotently
  const defaultSystemSettings: Array<{ key: string; value: string }> = [
    { key: "maintenance_mode", value: "false" },
    {
      key: "maintenance_message",
      value:
        "Payvify indexing and dashboard services are undergoing brief scheduled maintenance. Non-custodial on-chain settlement remains unaffected.",
    },
    {
      key: "enabled_chains_json",
      value: JSON.stringify([
        "base",
        "polygon",
        "arbitrum",
        "bsc",
        "solana",
        "bitcoin",
        "base_sepolia",
      ]),
    },
    { key: "terms_version", value: "1.0" },
    { key: "privacy_version", value: "1.0" },
    { key: "cookie_policy_version", value: "1.0" },
    { key: "aml_enforcement_mode", value: "strict" },
    {
      key: "deployer_wallet_address",
      value: "0xF07181Fb61c6a6f94e2e36Cd233E8334547CaB57",
    },
    { key: "treasury_solana_address", value: "" },
    { key: "treasury_bitcoin_address", value: "" },
    { key: "btc_fee_mode", value: "direct_merchant_verified" },
    { key: "btc_min_confirmations", value: "1" },
    { key: "solana_rpc_primary", value: "" },
    { key: "solana_rpc_secondary", value: "" },
    { key: "solana_rpc_tertiary", value: "" },
    { key: "bitcoin_api_primary", value: "https://mempool.space/api" },
    { key: "bitcoin_api_secondary", value: "https://blockstream.info/api" },
    { key: "affiliate_enabled", value: "true" },
    { key: "affiliate_default_share_pct", value: "20" },
    { key: "affiliate_min_payout_usd", value: "10" },
    { key: "maintenance_checkout_paused", value: "false" },
    { key: "chain_enabled_base", value: "true" },
    { key: "chain_enabled_polygon", value: "true" },
    { key: "chain_enabled_arbitrum", value: "true" },
    { key: "chain_enabled_bsc", value: "true" },
    { key: "chain_enabled_solana", value: "true" },
    { key: "chain_enabled_bitcoin", value: "true" },
    { key: "chain_enabled_base_sepolia", value: "true" },
    { key: "platform_fee_bps", value: "50" },
    { key: "invoice_expiry_minutes", value: "30" },
    { key: "min_invoice_usd", value: "0.50" },
    { key: "max_invoice_usd", value: "1000000" },
    { key: "confirmations_base", value: "2" },
    { key: "confirmations_polygon", value: "3" },
    { key: "confirmations_arbitrum", value: "2" },
    { key: "confirmations_bsc", value: "3" },
    { key: "confirmations_solana", value: "1" },
    { key: "confirmations_bitcoin", value: "1" },
    { key: "confirmations_base_sepolia", value: "1" },
    { key: "contact_from_email", value: "Payvify Support <noreply@payvify.io>" },
    { key: "contact_to_email", value: "support@payvify.io" },
    { key: "telegram_admin_chat_id", value: "" },
    { key: "alert_admin_login", value: "true" },
    { key: "alert_new_merchant", value: "true" },
    { key: "alert_large_invoice_paid", value: "true" },
    { key: "alert_large_invoice_threshold_usd", value: "1000" },
    { key: "alert_rpc_failover", value: "true" },
    { key: "vault_resend_api_key_enc", value: "" },
    { key: "vault_telegram_bot_token_enc", value: "" },
    { key: "vault_coingecko_api_key_enc", value: "" },
    { key: "vault_etherscan_api_key_enc", value: "" },
    { key: "vault_external_aml_api_key_enc", value: "" },
    { key: "sprint9_schema_v1", value: "true" },
  ];

  await withRawTransaction(async (client) => {
    for (const item of defaultSystemSettings) {
      await rawExecute(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ($1, $2, $3)
         ON CONFLICT (key) DO NOTHING`,
        [item.key, item.value, now],
        client
      );
    }

    const s6Migrated = await rawQueryOne<{ value: string }>(
      "SELECT value FROM system_settings WHERE key = 'sprint6_multichain_enabled_v1'",
      [],
      client
    );
    if (!s6Migrated) {
      const existingChainsRow = await rawQueryOne<{ value: string }>(
        "SELECT value FROM system_settings WHERE key = 'enabled_chains_json'",
        [],
        client
      );
      if (existingChainsRow) {
        try {
          const parsed = JSON.parse(existingChainsRow.value);
          if (Array.isArray(parsed)) {
            const merged = Array.from(
              new Set([...parsed, "solana", "bitcoin"])
            );
            await rawExecute(
              "UPDATE system_settings SET value = $1, updated_at = $2 WHERE key = 'enabled_chains_json'",
              [JSON.stringify(merged), now],
              client
            );
          }
        } catch {
          // Ignore malformed JSON
        }
      }
      await rawExecute(
        `INSERT INTO system_settings (key, value, updated_at)
         VALUES ('sprint6_multichain_enabled_v1', 'true', $1)
         ON CONFLICT (key) DO NOTHING`,
        [now],
        client
      );
    }
  });

  // 2b. Seed minimal realistic publicly documented OFAC reference addresses idempotently
  const amlCountRow = await rawQueryOne<{ count: number }>(
    "SELECT COUNT(*)::int AS count FROM aml_screened_addresses"
  );
  if (Number(amlCountRow?.count ?? 0) === 0) {
    const publicOfacReferences: Array<{
      address: string;
      risk_category: "sanctions" | "exploit";
      source: string;
      reason: string;
    }> = [
      {
        address: "0xd90e2f925da726b50c4ed8d0fb90ad053324f31b",
        risk_category: "sanctions",
        source: "public_ofac_reference",
        reason:
          "U.S. Treasury OFAC SDN Public Reference — Tornado Cash Router Contract",
      },
      {
        address: "0x722122df12d4e14e13ac3b6895a86e84145b6967",
        risk_category: "sanctions",
        source: "public_ofac_reference",
        reason:
          "U.S. Treasury OFAC SDN Public Reference — Tornado Cash Proxy Contract",
      },
      {
        address: "0x8589427373d6d84e98730d7795d8f6f8731fda16",
        risk_category: "sanctions",
        source: "public_ofac_reference",
        reason:
          "U.S. Treasury OFAC SDN Public Reference — Sanctioned Mixer Pool Reference",
      },
    ];

    await withRawTransaction(async (client) => {
      for (const item of publicOfacReferences) {
        await rawExecute(
          `INSERT INTO aml_screened_addresses (
            id, address, chain_scope, risk_category, source, reason, is_active, created_at
          ) VALUES ($1, $2, 'all', $3, $4, $5, 1, $6)
          ON CONFLICT (address) DO NOTHING`,
          [
            generateId("aml"),
            item.address.toLowerCase(),
            item.risk_category,
            item.source,
            item.reason,
            now,
          ],
          client
        );
      }
    });
  }

  // 3. Seed initial encrypted Multi-RPC endpoints if rpc_endpoints is empty
  const rpcCountRow = await rawQueryOne<{ count: number }>(
    "SELECT COUNT(*)::int AS count FROM rpc_endpoints"
  );
  if (Number(rpcCountRow?.count ?? 0) === 0) {
    const initialRpcs: Array<{
      chain_key: string;
      label: string;
      url: string;
      priority: number;
    }> = [
      {
        chain_key: "base",
        label: "Base Official Sequencer Primary",
        url:
          process.env.BASE_RPC_URL ||
          process.env.RPC_BASE_MAINNET ||
          "https://mainnet.base.org",
        priority: 1,
      },
      {
        chain_key: "base",
        label: "Base PublicNode Secondary",
        url: "https://base-rpc.publicnode.com",
        priority: 2,
      },
      {
        chain_key: "polygon",
        label: "Polygon PublicNode Primary",
        url:
          process.env.POLYGON_RPC_URL ||
          process.env.RPC_POLYGON_MAINNET ||
          "https://polygon-bor-rpc.publicnode.com",
        priority: 1,
      },
      {
        chain_key: "polygon",
        label: "Polygon dRPC Secondary",
        url: "https://polygon.drpc.org",
        priority: 2,
      },
      {
        chain_key: "arbitrum",
        label: "Arbitrum One Sequencer Primary",
        url:
          process.env.ARBITRUM_RPC_URL ||
          process.env.RPC_ARBITRUM_MAINNET ||
          "https://arb1.arbitrum.io/rpc",
        priority: 1,
      },
      {
        chain_key: "arbitrum",
        label: "Arbitrum PublicNode Secondary",
        url: "https://arbitrum-one-rpc.publicnode.com",
        priority: 2,
      },
      {
        chain_key: "bsc",
        label: "BNB Chain Official Primary",
        url:
          process.env.BSC_RPC_URL ||
          process.env.RPC_BSC_MAINNET ||
          "https://bsc-dataseed.binance.org",
        priority: 1,
      },
      {
        chain_key: "bsc",
        label: "BNB Chain PublicNode Secondary",
        url: "https://bsc-rpc.publicnode.com",
        priority: 2,
      },
      {
        chain_key: "base_sepolia",
        label: "Base Sepolia Official Primary",
        url:
          process.env.BASE_SEPOLIA_RPC_URL ||
          process.env.RPC_BASE_SEPOLIA ||
          "https://sepolia.base.org",
        priority: 1,
      },
      {
        chain_key: "base_sepolia",
        label: "Base Sepolia PublicNode Secondary",
        url: "https://base-sepolia-rpc.publicnode.com",
        priority: 2,
      },
    ];

    await withRawTransaction(async (client) => {
      for (const item of initialRpcs) {
        await rawExecute(
          `INSERT INTO rpc_endpoints (
            id, chain_key, label, encrypted_url, priority, is_enabled, status,
            last_latency_ms, last_block_number, failure_count, last_error,
            cooldown_until, last_checked_at, created_at, updated_at
          ) VALUES ($1, $2, $3, $4, $5, 1, 'healthy', NULL, NULL, 0, NULL, NULL, NULL, $6, $7)
          ON CONFLICT (id) DO NOTHING`,
          [
            generateId("rpc"),
            item.chain_key,
            item.label,
            encryptAesGcm(item.url),
            item.priority,
            now,
            now,
          ],
          client
        );
      }
    });
  }

  // 3b. Idempotently seed Solana & Bitcoin Multi-Provider endpoints if missing
  for (const nonEvmSeed of [
    {
      chain_key: "solana",
      items: [
        {
          label: "Solana Mainnet-Beta Official Primary",
          url:
            process.env.SOLANA_RPC_URL ||
            "https://api.mainnet-beta.solana.com",
          priority: 1,
        },
        {
          label: "Solana PublicNode Secondary",
          url: "https://solana-rpc.publicnode.com",
          priority: 2,
        },
      ],
    },
    {
      chain_key: "bitcoin",
      items: [
        {
          label: "Mempool.space Esplora Primary",
          url: process.env.BITCOIN_API_URL || "https://mempool.space/api",
          priority: 1,
        },
        {
          label: "Blockstream Esplora Secondary",
          url: "https://blockstream.info/api",
          priority: 2,
        },
      ],
    },
  ]) {
    const chainCountRow = await rawQueryOne<{ c: number }>(
      "SELECT COUNT(*)::int AS c FROM rpc_endpoints WHERE chain_key = $1",
      [nonEvmSeed.chain_key]
    );
    if (Number(chainCountRow?.c ?? 0) === 0) {
      await withRawTransaction(async (client) => {
        for (const ep of nonEvmSeed.items) {
          await rawExecute(
            `INSERT INTO rpc_endpoints (
              id, chain_key, label, encrypted_url, priority, is_enabled, status,
              last_latency_ms, last_block_number, failure_count, last_error,
              cooldown_until, last_checked_at, created_at, updated_at
            ) VALUES ($1, $2, $3, $4, $5, 1, 'healthy', NULL, NULL, 0, NULL, NULL, NULL, $6, $7)
            ON CONFLICT (id) DO NOTHING`,
            [
              generateId("rpc"),
              nonEvmSeed.chain_key,
              ep.label,
              encryptAesGcm(ep.url),
              ep.priority,
              now,
              now,
            ],
            client
          );
        }
      });
    }
  }

  // 4. Seed all 6 configurable crypto ad slots idempotently (seed-ad-slots.ts;
  // the header banner and the blog sidebar state the counts and the fee as
  // settings tokens, replaced with the current values where slots are shown)
  const adSlotCountRow = await rawQueryOne<{ count: number }>(
    "SELECT COUNT(*)::int AS count FROM ad_slots"
  );
  if (Number(adSlotCountRow?.count ?? 0) < 6) {
    await withRawTransaction(async (client) => {
      for (const slot of DEFAULT_AD_SLOTS) {
        await rawExecute(
          `INSERT INTO ad_slots (
            slot_key, label, dimensions, html_code, is_enabled, requires_consent, impressions, updated_at
          ) VALUES ($1, $2, $3, $4, $5, $6, 0, $7)
          ON CONFLICT (slot_key) DO NOTHING`,
          [
            slot.slot_key,
            slot.label,
            slot.dimensions,
            slot.html_code,
            slot.is_enabled,
            slot.requires_consent,
            now,
          ],
          client
        );
      }
    });
  }

  // 5. Seed or idempotently enrich all 6 base long-form SEO/GEO/AIO/YMYL articles
  const allBaseArticles = [...SEED_ARTICLES_PART_1, ...SEED_ARTICLES_PART_2];
  await withRawTransaction(async (client) => {
    for (const article of allBaseArticles) {
      const enrich = BLOG_ENRICHMENT_BY_SLUG[article.slug];
      const existing = await rawQueryOne<{
        id: string;
        key_takeaways_json: string | null;
        content: string;
      }>(
        "SELECT id, key_takeaways_json, content FROM blog_posts WHERE slug = $1",
        [article.slug],
        client
      );

      if (!existing) {
        const reviewerName = article.reviewer_name.split(",")[0].trim();
        const reviewerRole =
          enrich?.reviewerRole ||
          article.reviewer_name.split(",").slice(1).join(",").trim() ||
          "Technical Reviewer";
        const lastReviewed = enrich?.lastReviewedAt || article.published_at;
        await rawExecute(
          `INSERT INTO blog_posts (
            id, title, slug, excerpt, meta_title, meta_description, canonical_url,
            focus_keyword, category, tags_json, key_takeaways_json, faq_json, sources_json,
            author_name, author_role, author_bio, reviewer_name, reviewer_role,
            last_reviewed_at, reading_time, reading_time_min, schema_type, featured,
            content, is_published, publish_status, scheduled_for, published_at, updated_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, $7,
            $8, $9, $10, $11, $12, $13,
            $14, $15, $16, $17, $18,
            $19, $20, $21, $22, $23,
            $24, 1, 'published', NULL, $25, $26
          ) ON CONFLICT (slug) DO NOTHING`,
          [
            article.id,
            article.title,
            article.slug,
            enrich?.excerpt || article.meta_description,
            article.meta_title,
            article.meta_description,
            `${baseUrl}/blog/${article.slug}`,
            article.focus_keyword,
            article.category,
            JSON.stringify(enrich?.tags || []),
            JSON.stringify(enrich?.keyTakeaways || []),
            article.faq_json,
            JSON.stringify(enrich?.sources || []),
            article.author_name,
            article.author_role,
            enrich?.authorBio || article.author_role,
            reviewerName,
            reviewerRole,
            lastReviewed,
            article.reading_time,
            enrich?.readingTimeMin || article.reading_time,
            enrich?.schemaType || "TechArticle",
            enrich?.featured ?? 0,
            article.content,
            article.published_at,
            lastReviewed,
          ],
          client
        );
      } else if (
        enrich &&
        (!existing.key_takeaways_json ||
          existing.key_takeaways_json === "[]" ||
          readLength(existing.content) < readLength(article.content))
      ) {
        await rawExecute(
          `UPDATE blog_posts
           SET excerpt = COALESCE(NULLIF(excerpt, ''), $1),
               canonical_url = COALESCE(NULLIF(canonical_url, ''), $2),
               tags_json = CASE WHEN tags_json IS NULL OR tags_json = '[]' THEN $3 ELSE tags_json END,
               key_takeaways_json = CASE WHEN key_takeaways_json IS NULL OR key_takeaways_json = '[]' THEN $4 ELSE key_takeaways_json END,
               sources_json = CASE WHEN sources_json IS NULL OR sources_json = '[]' THEN $5 ELSE sources_json END,
               author_bio = COALESCE(NULLIF(author_bio, ''), $6),
               reviewer_name = $7,
               reviewer_role = COALESCE(NULLIF(reviewer_role, ''), $8),
               last_reviewed_at = COALESCE(NULLIF(last_reviewed_at, ''), $9),
               reading_time_min = $10,
               schema_type = COALESCE(NULLIF(schema_type, ''), $11),
               featured = $12,
               content = $13
           WHERE slug = $14`,
          [
            enrich.excerpt,
            `${baseUrl}/blog/${article.slug}`,
            JSON.stringify(enrich.tags),
            JSON.stringify(enrich.keyTakeaways),
            JSON.stringify(enrich.sources),
            enrich.authorBio,
            article.reviewer_name.split(",")[0].trim(),
            enrich.reviewerRole,
            enrich.lastReviewedAt,
            enrich.readingTimeMin,
            enrich.schemaType,
            enrich.featured,
            article.content,
            article.slug,
          ],
          client
        );
      }
    }
  });

  // 5B. Seed Lots 1-3 Blog Expansion (34 articles: 4 published + 30 Auto-Drip scheduled) idempotently
  const seedTimeMs = Date.now();
  const expandedBlogArticles = [
    ...SEED_BLOG_LOT_1,
    ...SEED_BLOG_LOT_2,
    ...SEED_BLOG_LOT_3,
  ];

  await withRawTransaction(async (client) => {
    for (const item of expandedBlogArticles) {
      const existingLot = await rawQueryOne<{ id: string; content: string }>(
        "SELECT id, content FROM blog_posts WHERE id = $1",
        [item.id],
        client
      );
      if (existingLot) {
        if (readLength(existingLot.content ?? "") < readLength(item.content)) {
          await rawExecute(
            "UPDATE blog_posts SET content = $1 WHERE id = $2",
            [item.content, item.id],
            client
          );
        }
        continue;
      }

      const isScheduled =
        item.publish_status === "scheduled" &&
        typeof item.drip_offset_days === "number";
      const dynamicScheduledIso = isScheduled
        ? new Date(seedTimeMs + item.drip_offset_days! * 86_400_000).toISOString()
        : null;

      await rawExecute(
        `INSERT INTO blog_posts (
          id, title, slug, excerpt, meta_title, meta_description, canonical_url,
          focus_keyword, category, tags_json, key_takeaways_json, faq_json, sources_json,
          author_name, author_role, author_bio, reviewer_name, reviewer_role,
          last_reviewed_at, reading_time, reading_time_min, schema_type, featured,
          content, is_published, publish_status, scheduled_for, published_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6, $7,
          $8, $9, $10, $11, $12, $13,
          $14, $15, $16, $17, $18,
          $19, $20, $21, $22, $23,
          $24, 1, $25, $26, $27, $28
        ) ON CONFLICT (slug) DO NOTHING`,
        [
          item.id,
          item.title,
          item.slug,
          item.excerpt,
          item.meta_title,
          item.meta_description,
          `${baseUrl}/blog/${item.slug}`,
          item.focus_keyword,
          item.category,
          JSON.stringify(item.tags),
          JSON.stringify(item.key_takeaways),
          JSON.stringify(item.faqs),
          JSON.stringify(item.sources),
          item.author_name,
          item.author_role,
          item.author_bio,
          item.reviewer_name,
          item.reviewer_role,
          item.last_reviewed_at,
          item.reading_time_min,
          item.reading_time_min,
          item.schema_type,
          item.featured,
          item.content,
          item.publish_status,
          dynamicScheduledIso,
          dynamicScheduledIso || item.published_at,
          item.last_reviewed_at || now,
        ],
        client
      );
    }
  });

  // 6. Seed all 20 Track 1-4 Operational Guides idempotently (never overwriting admin edits)
  const allGuides = [
    ...SEED_GUIDES_TRACK_1,
    ...SEED_GUIDES_TRACK_2,
    ...SEED_GUIDES_TRACK_3,
    ...SEED_GUIDES_TRACK_4,
  ];

  await withRawTransaction(async (client) => {
    for (const g of allGuides) {
      await rawExecute(
        `INSERT INTO guides (
          id, slug, title, subtitle, meta_title, meta_description,
          difficulty_level, learning_track, track_order, estimated_minutes,
          prerequisites_json, key_takeaways_json, intro_markdown, steps_json,
          deep_dive_markdown, faq_json, sources_json, related_links_json,
          author_name, author_role, reviewer_name, reviewer_role, last_reviewed_at,
          publish_status, scheduled_for, created_at, updated_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10,
          $11, $12, $13, $14,
          $15, $16, $17, $18,
          $19, $20, $21, $22, $23,
          'published', NULL, $24, $25
        ) ON CONFLICT (slug) DO NOTHING`,
        [
          g.id,
          g.slug,
          g.title,
          g.subtitle,
          g.meta_title,
          g.meta_description,
          g.difficulty_level,
          g.learning_track,
          g.track_order,
          g.estimated_minutes,
          JSON.stringify(g.prerequisites),
          JSON.stringify(g.key_takeaways),
          g.intro_markdown,
          JSON.stringify(g.steps),
          g.deep_dive_markdown,
          JSON.stringify(g.faqs),
          JSON.stringify(g.sources),
          JSON.stringify(g.related_links),
          g.author_name,
          g.author_role,
          g.reviewer_name,
          g.reviewer_role,
          g.last_reviewed_at,
          g.last_reviewed_at || now,
          g.last_reviewed_at || now,
        ],
        client
      );
    }
  });
}
