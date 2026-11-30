import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import {
  Clock,
  ShieldCheck,
  UserCheck,
  CheckCircle2,
  BookOpen,
  ExternalLink,
  ChevronRight,
  ArrowLeft,
  ArrowRight,
  ClipboardCheck,
  Layers,
} from "lucide-react";
import {
  query,
  queryOne,
  type GuideDifficultyLevel,
  type GuideLearningTrack,
  type GuideRelatedLink,
  type GuideRow,
  type GuideStepItem,
} from "@/lib/db";
import {
  buildLiveContentWhereClause,
  filterLiveGuides,
  isContentLive,
} from "@/lib/content-visibility";
import {
  buildPageMetadata,
  type CitationSourceItem,
  type FaqSchemaItem,
} from "@/lib/schema";
import { applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { MarkdownRenderer } from "@/components/MarkdownRenderer";
import { FaqAccordion } from "@/components/FaqAccordion";
import { JsonLd } from "@/components/JsonLd";
import { ReadingProgressBar } from "@/components/ReadingProgressBar";
import { AdSlotBanner } from "@/components/AdSlotBanner";
import {
  GuideTocScrollspy,
  type GuideTocItem,
} from "@/components/GuideTocScrollspy";

export const dynamic = "force-dynamic";

function formatTrackLabel(track: GuideLearningTrack): string {
  switch (track) {
    case "fundamentals":
      return "Track 1: Beginner Fundamentals";
    case "merchants":
      return "Track 2: Merchant Operations";
    case "developers":
      return "Track 3: Developer & API";
    case "security":
      return "Track 4: Security & Architecture";
  }
}

function formatProficiencySchema(
  level: GuideDifficultyLevel
): "Beginner" | "Intermediate" | "Advanced" | "Expert" {
  switch (level) {
    case "beginner":
      return "Beginner";
    case "intermediate":
      return "Intermediate";
    case "advanced":
      return "Advanced";
    case "expert":
      return "Expert";
  }
}

/**
 * A dictionary label may name the number of guides with a `{count}`
 * placeholder, which is replaced with the live count; the dictionaries never
 * hold a fixed number. Labels without the placeholder are returned as they are.
 */
function withGuideCount(label: string, count: number | null): string {
  // Without a count (the query failed), the number is left out rather than guessed.
  if (count === null) return label.replace(/\s*\{count\}\s*/g, " ").trim();
  return label.replace(/\{count\}/g, String(count));
}

function safeJsonParse<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function computeGuideWordCount(
  guide: GuideRow,
  steps: GuideStepItem[],
  takeaways: string[],
  faqs: FaqSchemaItem[]
): number {
  const combined = [
    guide.title,
    guide.subtitle,
    ...takeaways,
    guide.intro_markdown,
    ...steps.map(
      (s) => `${s.title} ${s.body_markdown} ${s.verification}`
    ),
    guide.deep_dive_markdown,
    ...faqs.map((f) => `${f.question} ${f.answer}`),
  ]
    .join(" ")
    .replace(/[`#*_|>-]/g, " ")
    .trim();

  return combined ? combined.split(/\s+/).filter(Boolean).length : 0;
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const [row, settingsText] = await Promise.all([
    queryOne<GuideRow>("SELECT * FROM guides WHERE slug = $1", [slug]),
    getSettingsTextValues(),
  ]);

  if (!row || !isContentLive(row)) {
    return { title: "Guide Not Found" };
  }
  // Stored text may quote admin settings ({{fee_limit}}): the title and
  // description carry the current values, like the page itself.
  const guide = applySettingsTextDeep({ ...row }, settingsText);

  return buildPageMetadata({
    title: guide.meta_title,
    description: guide.meta_description,
    path: `/guides/${guide.slug}`,
    keywords: [
      guide.learning_track,
      guide.difficulty_level,
      "crypto payment guide",
      "non-custodial USDC tutorial",
      "Payvify",
    ],
    ogType: "article",
    publishedTime: guide.created_at,
    modifiedTime: guide.updated_at,
    authors: [guide.author_name],
    section: formatTrackLabel(guide.learning_track),
  });
}

export default async function GuideDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [row, settingsText] = await Promise.all([
    queryOne<GuideRow>("SELECT * FROM guides WHERE slug = $1", [slug]),
    getSettingsTextValues(),
  ]);

  if (!row || !isContentLive(row)) {
    notFound();
  }
  // Settings tokens in the stored text ({{fee_limit}} and the like, see
  // settings-text.ts) become the values set in the super admin before anything
  // below reads the row. The JSON columns are replaced as text: no value holds
  // a quote or backslash, so they still parse.
  const guide = applySettingsTextDeep({ ...row }, settingsText);

  const prerequisites = safeJsonParse<string[]>(guide.prerequisites_json, []);
  const keyTakeaways = safeJsonParse<string[]>(guide.key_takeaways_json, []);
  const steps = safeJsonParse<GuideStepItem[]>(guide.steps_json, []);
  const faqs = safeJsonParse<FaqSchemaItem[]>(guide.faq_json, []);
  const sources = safeJsonParse<CitationSourceItem[]>(guide.sources_json, []);
  const relatedLinks = safeJsonParse<GuideRelatedLink[]>(
    guide.related_links_json,
    []
  );

  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

  const wordCount = computeGuideWordCount(guide, steps, keyTakeaways, faqs);
  const trackLabel = formatTrackLabel(guide.learning_track);
  const proficiencyLevel = formatProficiencySchema(guide.difficulty_level);

  // Fetch live siblings in the same learning track (and seamless cross-track progression)
  const { clause, nowIso } = buildLiveContentWhereClause(undefined, 2);
  type NavGuideSummary = Pick<
    GuideRow,
    | "id"
    | "slug"
    | "title"
    | "learning_track"
    | "track_order"
    | "publish_status"
    | "scheduled_for"
  >;

  const rawTrackSiblings = await query<NavGuideSummary>(
    `SELECT id, slug, title, learning_track, track_order, publish_status, scheduled_for
     FROM guides
     WHERE learning_track = $1 AND ${clause}
     ORDER BY track_order ASC`,
    [guide.learning_track, nowIso]
  );
  const trackSiblings = filterLiveGuides(rawTrackSiblings);
  const currentIdx = trackSiblings.findIndex((s) => s.slug === guide.slug);

  let prevGuide: NavGuideSummary | null =
    currentIdx > 0 ? trackSiblings[currentIdx - 1] : null;
  let nextGuide: NavGuideSummary | null =
    currentIdx >= 0 && currentIdx < trackSiblings.length - 1
      ? trackSiblings[currentIdx + 1]
      : null;

  const prevTrackByCurrent: Partial<
    Record<GuideLearningTrack, GuideLearningTrack>
  > = {
    merchants: "fundamentals",
    developers: "merchants",
    security: "developers",
  };
  const precedingTrack = prevTrackByCurrent[guide.learning_track];
  if (!prevGuide && precedingTrack) {
    const rawPrevTrackItems = await query<NavGuideSummary>(
      `SELECT id, slug, title, learning_track, track_order, publish_status, scheduled_for
       FROM guides
       WHERE learning_track = $1 AND ${clause}
       ORDER BY track_order DESC
       LIMIT 5`,
      [precedingTrack, nowIso]
    );
    prevGuide = filterLiveGuides(rawPrevTrackItems)[0] || null;
  }

  const nextTrackMeta: Partial<
    Record<
      GuideLearningTrack,
      { targetTrack: GuideLearningTrack; label: string }
    >
  > = {
    fundamentals: {
      targetTrack: "merchants",
      label: dict.guides.continueToTrack2,
    },
    merchants: {
      targetTrack: "developers",
      label: dict.guides.continueToTrack3,
    },
    developers: {
      targetTrack: "security",
      label: dict.guides.continueToTrack4,
    },
  };

  let nextGuideBadgeLabel = dict.guides.nextGuideLabel;
  const handoff = nextTrackMeta[guide.learning_track];
  if (!nextGuide && handoff) {
    const rawNextTrackFirst = await query<NavGuideSummary>(
      `SELECT id, slug, title, learning_track, track_order, publish_status, scheduled_for
       FROM guides
       WHERE learning_track = $1 AND ${clause}
       ORDER BY track_order ASC
       LIMIT 5`,
      [handoff.targetTrack, nowIso]
    );
    const resolvedNext = filterLiveGuides(rawNextTrackFirst)[0] || null;
    if (resolvedNext) {
      nextGuide = resolvedNext;
      nextGuideBadgeLabel = handoff.label;
    }
  }
  // The neighbouring guides' titles are stored text as well.
  if (prevGuide) prevGuide = applySettingsTextDeep({ ...prevGuide }, settingsText);
  if (nextGuide) nextGuide = applySettingsTextDeep({ ...nextGuide }, settingsText);

  // The last guide of the curriculum links back to the hub with the number of
  // live guides, counted from the rows (never a fixed number).
  let liveGuideCount: number | null = null;
  if (!nextGuide) {
    try {
      const countClause = buildLiveContentWhereClause(undefined, 1);
      const liveRows = await query<Pick<GuideRow, "id" | "publish_status" | "scheduled_for">>(
        `SELECT id, publish_status, scheduled_for FROM guides WHERE ${countClause.clause}`,
        [countClause.nowIso]
      );
      liveGuideCount = filterLiveGuides(liveRows).length;
    } catch {
      liveGuideCount = null;
    }
  }
  const browseAllLabel =
    liveGuideCount !== null && liveGuideCount > 0
      ? `Browse all ${liveGuideCount} ${liveGuideCount === 1 ? "guide" : "guides"} and tracks`
      : "Browse all guides and tracks";

  const tocItems: GuideTocItem[] = [
    { id: "guide-overview", label: "Overview & Architecture" },
    ...steps.map((s) => ({
      id: `step-${s.step_number}`,
      label: `Step ${s.step_number}: ${s.title}`,
      indent: true,
    })),
    { id: "guide-deep-dive", label: "Deep Dive & Reference Matrix" },
    ...(faqs.length > 0
      ? [{ id: "guide-faqs", label: "Operational FAQs" }]
      : []),
  ];

  return (
    <>
      <ReadingProgressBar />

      <JsonLd
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Operational Guides", path: "/guides" },
          { name: guide.title, path: `/guides/${guide.slug}` },
        ]}
        howTo={{
          name: guide.title,
          description: guide.meta_description,
          totalTimeIso: `PT${Math.max(1, guide.estimated_minutes)}M`,
          steps: steps.map((s) => ({
            name: s.title,
            text: `${s.body_markdown.replace(/[`*_\[\]]/g, "")} Verification: ${s.verification}`,
          })),
        }}
        article={{
          headline: guide.title,
          description: guide.meta_description,
          slug: guide.slug,
          pathOverride: `/guides/${guide.slug}`,
          proficiencyLevel,
          schemaType: "TechArticle",
          authorName: guide.author_name,
          authorRole: guide.author_role,
          reviewerName: guide.reviewer_name,
          reviewerRole: guide.reviewer_role,
          datePublished: guide.created_at,
          dateModified: guide.updated_at,
          lastReviewedAt: guide.last_reviewed_at,
          keywords: [
            guide.learning_track,
            proficiencyLevel,
            "Non-Custodial Crypto Payments",
            "USDC Settlement",
          ],
          articleSection: trackLabel,
          wordCount,
          citations: sources,
          speakableSelectors: ["#guide-subtitle", "#guide-takeaways"],
        }}
        faqs={faqs}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
        {/* Semantic Breadcrumb */}
        <nav
          aria-label="Breadcrumb"
          className="mb-8 flex flex-wrap items-center gap-1.5 text-xs text-slate-400"
        >
          <Link href="/" className="hover:text-emerald-400 transition-colors">
            Home
          </Link>
          <ChevronRight
            className="w-3.5 h-3.5 text-slate-600"
            aria-hidden="true"
          />
          <Link
            href="/guides"
            className="hover:text-emerald-400 transition-colors"
          >
            Guides
          </Link>
          <ChevronRight
            className="w-3.5 h-3.5 text-slate-600"
            aria-hidden="true"
          />
          <span className="text-emerald-300 font-medium">{trackLabel}</span>
          <ChevronRight
            className="w-3.5 h-3.5 text-slate-600"
            aria-hidden="true"
          />
          <span className="text-slate-300 truncate max-w-xs sm:max-w-md">
            {guide.title}
          </span>
        </nav>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Main Operational Playbook Column */}
          <article className="lg:col-span-8 space-y-10">
            <header className="space-y-5 pb-8 border-b border-slate-800">
              <div className="flex flex-wrap items-center gap-2.5 text-xs">
                <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-semibold">
                  {proficiencyLevel}
                </span>
                <span className="px-3 py-1 rounded-full bg-carbon-900 border border-slate-800 text-sky-300 font-mono font-semibold">
                  {trackLabel} · #{guide.track_order}
                </span>
                <span className="inline-flex items-center gap-1 text-slate-300">
                  <Clock
                    className="w-3.5 h-3.5 text-emerald-400"
                    aria-hidden="true"
                  />
                  {guide.estimated_minutes} min completion (
                  {wordCount.toLocaleString("en-US")} words)
                </span>
                <span className="text-slate-400">
                  Reviewed{" "}
                  {new Date(guide.last_reviewed_at).toLocaleDateString("en-US", {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
              </div>

              <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white leading-tight">
                {guide.title}
              </h1>

              <p
                id="guide-subtitle"
                className="text-base sm:text-lg text-slate-300 leading-relaxed"
              >
                {guide.subtitle}
              </p>

              {/* E-E-A-T Dual Verification Card */}
              <div className="p-4 rounded-2xl surface-card grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/35 flex items-center justify-center shrink-0">
                    <UserCheck
                      className="w-4 h-4 text-emerald-400"
                      aria-hidden="true"
                    />
                  </div>
                  <div>
                    <div className="text-slate-400">Authored By</div>
                    <div className="font-bold text-white">
                      {guide.author_name}
                    </div>
                    <div className="text-slate-400">{guide.author_role}</div>
                  </div>
                </div>

                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/35 flex items-center justify-center shrink-0">
                    <ShieldCheck
                      className="w-4 h-4 text-sky-400"
                      aria-hidden="true"
                    />
                  </div>
                  <div>
                    <div className="text-slate-400">Technically Reviewed By</div>
                    <div className="font-bold text-white">
                      {guide.reviewer_name}
                    </div>
                    <div className="text-emerald-400">{guide.reviewer_role}</div>
                  </div>
                </div>
              </div>

              {/* Prerequisites Box */}
              {prerequisites.length > 0 && (
                <section
                  aria-label="Prerequisites"
                  className="p-5 rounded-2xl bg-carbon-900/85 border border-slate-800 space-y-2.5"
                >
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-sky-300">
                    <ClipboardCheck className="w-4 h-4" aria-hidden="true" />
                    <span>Before You Begin (Prerequisites)</span>
                  </div>
                  <ul className="space-y-2 text-xs sm:text-sm text-slate-300">
                    {prerequisites.map((req, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <span
                          className="w-1.5 h-1.5 rounded-full bg-sky-400 mt-2 shrink-0"
                          aria-hidden="true"
                        />
                        <span>{req}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              {/* Answer-First Executive Summary / Key Takeaways (GEO & Speakable) */}
              {keyTakeaways.length > 0 && (
                <section
                  id="guide-takeaways"
                  aria-label="Executive Summary and Key Takeaways"
                  className="p-5 sm:p-6 rounded-2xl bg-emerald-950/25 border border-emerald-500/35 space-y-3"
                >
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
                    <BookOpen
                      className="w-4 h-4 text-emerald-400"
                      aria-hidden="true"
                    />
                    <span>Executive Summary &amp; Key Takeaways</span>
                  </div>
                  <ul className="space-y-2.5 text-xs sm:text-sm text-slate-200 leading-relaxed">
                    {keyTakeaways.map((point, idx) => (
                      <li key={idx} className="flex items-start gap-2.5">
                        <CheckCircle2
                          className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{point}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </header>

            {/* Intro / Architecture Context */}
            <section
              id="guide-overview"
              tabIndex={-1}
              className="scroll-mt-24 focus:outline-none"
            >
              <h2 className="text-2xl font-bold tracking-tight text-white mb-4">
                Operational Overview
              </h2>
              <MarkdownRenderer content={guide.intro_markdown} settings={settingsText} />
            </section>

            {/* Structured Step-by-Step Playbook */}
            <section aria-label="Step-by-Step Operational Playbook" className="space-y-6">
              <div className="flex items-center justify-between border-b border-slate-800 pb-3">
                <h2 className="text-2xl font-bold tracking-tight text-white">
                  Step-by-Step Implementation Playbook ({steps.length} Steps)
                </h2>
                <span className="text-xs font-mono text-emerald-400">
                  Estimated: {guide.estimated_minutes} min
                </span>
              </div>

              {steps.map((step) => (
                <section
                  key={step.step_number}
                  id={`step-${step.step_number}`}
                  tabIndex={-1}
                  className="scroll-mt-24 rounded-2xl surface-card overflow-hidden focus:outline-none"
                >
                  <div className="px-6 py-4 bg-carbon-950/90 border-b border-white/[0.08] flex items-center gap-3">
                    <span className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-emerald-500/20 border border-emerald-500/40 font-mono tabular-metric text-xs font-extrabold text-emerald-300 shrink-0">
                      {String(step.step_number).padStart(2, "0")}
                    </span>
                    <h3 className="text-base sm:text-lg font-bold text-white leading-snug">
                      {step.title}
                    </h3>
                  </div>

                  <div className="px-6 py-4">
                    <MarkdownRenderer content={step.body_markdown} settings={settingsText} />
                  </div>

                  <div className="px-6 py-3.5 bg-emerald-950/25 border-t border-emerald-500/25 flex items-start gap-2.5 text-xs text-emerald-200 leading-relaxed">
                    <CheckCircle2
                      className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                      aria-hidden="true"
                    />
                    <div>
                      <strong className="text-emerald-300 uppercase tracking-wide font-mono text-[11px] mr-1.5">
                        Verification Checkpoint:
                      </strong>
                      <span>{step.verification}</span>
                    </div>
                  </div>
                </section>
              ))}
            </section>

            {/* Deep Dive & Reference Matrices */}
            <section
              id="guide-deep-dive"
              tabIndex={-1}
              className="scroll-mt-24 focus:outline-none"
            >
              <MarkdownRenderer content={guide.deep_dive_markdown} settings={settingsText} />
            </section>

            {/* Interactive FAQs */}
            {faqs.length > 0 && (
              <section
                id="guide-faqs"
                tabIndex={-1}
                className="scroll-mt-24 focus:outline-none"
              >
                <FaqAccordion
                  title="Operational & Technical FAQs"
                  items={faqs}
                />
              </section>
            )}

            {/* Authoritative Sources & Contextual Commercial Links */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {sources.length > 0 && (
                <section
                  aria-label="Verifiable Sources"
                  className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3"
                >
                  <h2 className="text-sm font-bold uppercase tracking-wider text-white">
                    Authoritative Standards &amp; Citations
                  </h2>
                  <ol className="space-y-2 text-xs text-slate-300 list-decimal pl-4 marker:text-emerald-400">
                    {sources.map((src, idx) => (
                      <li key={idx}>
                        <a
                          href={src.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-sky-300 hover:text-emerald-300 hover:underline break-words"
                        >
                          <span>{src.label}</span>
                          <ExternalLink
                            className="w-3 h-3 shrink-0"
                            aria-hidden="true"
                          />
                        </a>
                      </li>
                    ))}
                  </ol>
                </section>
              )}

              {relatedLinks.length > 0 && (
                <section
                  aria-label="Related Platform Modules"
                  className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3"
                >
                  <div className="flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-white">
                    <Layers
                      className="w-4 h-4 text-emerald-400"
                      aria-hidden="true"
                    />
                    <span>Related Payvify Infrastructure</span>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    {relatedLinks.map((lnk) => (
                      <Link
                        key={lnk.href}
                        href={lnk.href}
                        className="p-2.5 rounded-xl bg-carbon-950 border border-slate-800 hover:border-emerald-500/45 text-xs font-semibold text-emerald-300 flex items-center justify-between transition-colors"
                      >
                        <span>{lnk.label}</span>
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </Link>
                    ))}
                  </div>
                </section>
              )}
            </div>

            {/* Continue This Learning Track Footer Navigation */}
            <nav
              aria-label="Continue This Learning Track"
              className="pt-8 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4"
            >
              {prevGuide ? (
                <Link
                  href={`/guides/${prevGuide.slug}`}
                  className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 hover:border-emerald-500/45 transition-colors flex flex-col justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400">
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    {dict.guides.prevGuideLabel}
                  </span>
                  <span className="text-sm font-bold text-white leading-snug">
                    {prevGuide.title}
                  </span>
                </Link>
              ) : (
                <Link
                  href="/guides"
                  className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 hover:border-slate-700 transition-colors flex flex-col justify-between gap-2"
                >
                  <span className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-400">
                    <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                    All Playbooks
                  </span>
                  <span className="text-sm font-bold text-white">
                    Return to Operational Guides Hub
                  </span>
                </Link>
              )}

              {nextGuide ? (
                <Link
                  href={`/guides/${nextGuide.slug}`}
                  className="p-5 rounded-2xl bg-emerald-950/25 border border-emerald-500/40 hover:bg-emerald-950/40 transition-colors flex flex-col justify-between gap-2 sm:text-right"
                >
                  <span className="inline-flex items-center sm:justify-end gap-1.5 text-xs font-mono text-emerald-300">
                    <span>{nextGuideBadgeLabel}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-bold text-white leading-snug">
                    {nextGuide.title}
                  </span>
                </Link>
              ) : (
                <Link
                  href="/guides"
                  className="p-5 rounded-2xl bg-emerald-950/25 border border-emerald-500/40 hover:bg-emerald-950/40 transition-colors flex flex-col justify-between gap-2 sm:text-right"
                >
                  <span className="inline-flex items-center sm:justify-end gap-1.5 text-xs font-mono text-emerald-300">
                    <span>{withGuideCount(dict.guides.curriculumCompleteLabel, liveGuideCount)}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-bold text-white leading-snug">
                    {browseAllLabel}
                  </span>
                </Link>
              )}
            </nav>
          </article>

          {/* Sticky Scrollspy Table of Contents & Action Rail */}
          <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-24">
            <GuideTocScrollspy items={tocItems} />

            <div className="p-5 rounded-2xl surface-bento space-y-3">
              <div className="text-sm font-bold text-white">
                Ready to Put This Playbook Into Action?
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Open your non-custodial Payvify account in about a minute, without KYC/KYB documents, and test the whole flow with a $1 payment of your own.
              </p>
              <Link
                href="/register"
                className="btn-primary-fintech !min-h-0 px-4 py-2.5 rounded-xl text-xs"
              >
                <span>Create Free Account</span>
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            </div>

            <AdSlotBanner slotKey="blog_sidebar" />
          </aside>
        </div>
      </div>
    </>
  );
}
