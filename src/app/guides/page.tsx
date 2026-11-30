import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import {
  Compass,
  ArrowRight,
  Clock,
  ListChecks,
  ShieldCheck,
} from "lucide-react";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import { query, type GuideRow, type GuideStepItem } from "@/lib/db";
import {
  buildLiveContentWhereClause,
  filterLiveGuides,
} from "@/lib/content-visibility";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { JsonLd } from "@/components/JsonLd";
import {
  GuidesHubClient,
  type GuidesHubLabels,
  type PublicGuideCardItem,
} from "@/components/GuidesHubClient";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "Operational Crypto Payment Guides & Playbooks (Beginner to Enterprise)",
    description:
      "Step-by-step crypto payment guides: your first non-custodial wallet, USDC, USDT and EURC, Layer-2 fees, WooCommerce setup, invoicing and tax CSV exports.",
    path: "/guides",
    keywords: [
      "crypto payment guides",
      "how to accept USDC tutorial",
      "non-custodial wallet setup guide",
      "WooCommerce crypto setup tutorial",
      "freelance crypto invoicing guide",
    ],
  });
}

const DEFAULT_GUIDES_LABELS: GuidesHubLabels = {
  searchPlaceholder:
    "Search playbooks (e.g., Wallet Setup, WooCommerce, USDC, Gas Fees, Tax CSV)...",
  filterAllLevels: "All Levels",
  levelBeginner: "Complete Beginner",
  levelIntermediate: "Intermediate",
  levelAdvanced: "Advanced",
  levelExpert: "Expert",
  filterAllTracks: "Show All Learning Tracks",
  track1Title: "Track 1: Complete Beginner Fundamentals",
  track1Desc:
    "Zero prior crypto experience required: 0x wallets, seed security, USDC/EURC pegs, Layer-2 gas, and your first 5-minute payment.",
  track2Title: "Track 2: Freelancers, Agencies & E-Commerce",
  track2Desc:
    "Operational playbooks for WooCommerce stores, cross-border retainers, /@username profiles, CPA CSV bookkeeping, and refund SOPs.",
  track3Title: "Track 3: Developer & API Integrations",
  track3Desc:
    "Programmatic REST API v1 invoice lifecycles, HMAC-SHA256 webhook verification, and Multi-RPC architecture.",
  track4Title: "Track 4: Enterprise Security & Architecture",
  track4Desc:
    "PayvifyRouter.sol Solidity invariants, Safe multisig governance, and automated sanctions/exploit screening.",
  comingNextBadge: "Docs Live",
  guidesCountSuffix: "guides",
  stepsSuffix: "steps",
  minReadSuffix: "min",
  readPlaybookCta: "Open Playbook",
  noGuidesMatch:
    "No operational guides matched your current search or difficulty filter.",
};

export default async function GuidesHubPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

  const dictGuides = (
    dict as unknown as {
      guides?: Partial<GuidesHubLabels> & {
        badge?: string;
        heading?: string;
        subheading?: string;
        startHereBadge?: string;
        startHereTitle?: string;
        startHereDesc?: string;
        startHereCta?: string;
      };
    }
  ).guides;

  const labels: GuidesHubLabels = {
    ...DEFAULT_GUIDES_LABELS,
    ...dictGuides,
  };

  const { clause, nowIso } = buildLiveContentWhereClause(undefined, 1);
  const [rawGuides, settingsText] = await Promise.all([
    query<GuideRow>(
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
    ),
    getSettingsTextValues(),
  ]);

  const liveGuides = filterLiveGuides(rawGuides);

  const cards: PublicGuideCardItem[] = liveGuides.map((g) => {
    let stepCount = 5;
    try {
      const parsed = JSON.parse(g.steps_json || "[]") as GuideStepItem[];
      if (Array.isArray(parsed) && parsed.length > 0) {
        stepCount = parsed.length;
      }
    } catch {
      stepCount = 5;
    }

    return {
      id: g.id,
      slug: g.slug,
      title: g.title,
      subtitle: g.subtitle,
      difficulty_level: g.difficulty_level,
      learning_track: g.learning_track,
      track_order: g.track_order,
      estimated_minutes: g.estimated_minutes,
      step_count: stepCount,
      last_reviewed_at: g.last_reviewed_at,
    };
  });
  // Titles and subtitles are stored text: settings tokens ({{fee_limit}}) are
  // replaced here, before the cards reach the client component and JSON-LD.
  const guideCards = applySettingsTextDeep(cards, settingsText);

  // Counts come from the live rows: a guide scheduled for later is not counted
  // until it is published.
  const guideCount = guideCards.length;
  const trackCount = new Set(guideCards.map((g) => g.learning_track)).size;
  const guidesLabel = `${guideCount} ${guideCount === 1 ? "guide" : "guides"}`;
  const tracksLabel = `${trackCount} learning ${trackCount === 1 ? "track" : "tracks"}`;

  const track1Cards = guideCards.filter(
    (g) => g.learning_track === "fundamentals"
  );
  const startHereGuide = track1Cards[0] || guideCards[0] || null;
  const track1TotalMin = track1Cards.reduce(
    (acc, g) => acc + g.estimated_minutes,
    0
  );
  const track1TotalSteps = track1Cards.reduce(
    (acc, g) => acc + g.step_count,
    0
  );

  return (
    <>
      <JsonLd
        webPage={{
          type: "CollectionPage",
          name: "Payvify Operational Crypto Payment Guides & Learning Hub",
          description: `${guidesLabel} spanning Beginner wallet fundamentals, Merchant e-commerce & invoicing, Advanced REST/Viem developer integrations, and Expert smart contract, Multi-RPC, anti-replay, and AML security architecture.`,
          path: "/guides",
        }}
        itemList={{
          name: "Payvify Step-by-Step Crypto Payment Playbooks",
          description: `A curriculum of ${guidesLabel} in ${tracksLabel}, from beginner wallet setup to enterprise Web3 security architecture.`,
          path: "/guides",
          items: guideCards.map((g) => ({
            name: g.title,
            url: `/guides/${g.slug}`,
            description: g.subtitle,
          })),
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Operational Guides", path: "/guides" },
        ]}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-12">
        {/* Header */}
        <header className="max-w-3xl space-y-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="eyebrow-pill">
              <Compass className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>
                {dictGuides?.badge ||
                  "Step-by-Step Operational Playbooks · Technically Reviewed"}
              </span>
            </div>
            <span className="inline-flex items-center px-3 py-1.5 rounded-full bg-carbon-900 border border-white/[0.08] font-mono tabular-metric text-xs font-semibold text-slate-200">
              {guidesLabel} · {tracksLabel}
            </span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            {dictGuides?.heading ||
              "Crypto Payment Implementation & Operations Hub"}
          </h1>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {dictGuides?.subheading ||
              "Actionable, verification-driven playbooks taking you from setting up your very first non-custodial 0x wallet to automating WooCommerce orders, replacing 5% SWIFT wires, and exporting CPA-ready ledgers."}
          </p>
        </header>

        {/* Start Here: Complete Beginner Learning Path Card */}
        {startHereGuide && (
          <section
            aria-label="Start Here Beginner Learning Path"
            className="p-6 sm:p-8 rounded-3xl surface-bento flex flex-col lg:flex-row lg:items-center justify-between gap-6"
          >
            <div className="space-y-3 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="px-3 py-1 rounded-full bg-emerald-500 text-slate-950 font-extrabold uppercase tracking-wide">
                  {dictGuides?.startHereBadge || "Start Here · Beginner Path"}
                </span>
                <span className="inline-flex items-center gap-1 font-mono tabular-metric text-emerald-300">
                  <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
                  {track1Cards.length} Modules ({track1TotalSteps} Verified Steps)
                </span>
                <span className="inline-flex items-center gap-1 font-mono tabular-metric text-slate-300">
                  <Clock className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                  ~{track1TotalMin} min total track
                </span>
              </div>

              <h2 className="text-xl sm:text-2xl font-extrabold text-white leading-snug">
                {dictGuides?.startHereTitle ||
                  "New to Self-Custody? Start With Guide #1: Setting Up Your First Non-Custodial Wallet"}
              </h2>

              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                {dictGuides?.startHereDesc ||
                  "Learn the exact difference between your public 0x payout address and 12-word recovery phrase, verify multi-chain compatibility across Base and Polygon, and receive your first payment in 5 minutes without code."}
              </p>
            </div>

            <div className="flex flex-col sm:flex-row lg:flex-col items-stretch sm:items-center lg:items-end gap-3 shrink-0">
              <Link
                href={`/guides/${startHereGuide.slug}`}
                className="btn-primary-fintech px-6 py-3.5 rounded-xl text-sm"
              >
                <span>
                  {dictGuides?.startHereCta || "Begin Guide #1"}
                </span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </Link>
              <span className="inline-flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck
                  className="w-3.5 h-3.5 text-emerald-400"
                  aria-hidden="true"
                />
                Zero coding or prior Web3 experience required
              </span>
            </div>
          </section>
        )}

        {/* Interactive Tracks, Search, Filters & Cards */}
        <GuidesHubClient guides={guideCards} labels={labels} />
      </div>
    </>
  );
}
