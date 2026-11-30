"use client";

import React, { useMemo, useState } from "react";
import Link from "next/link";
import {
  Search,
  Clock,
  CheckCircle2,
  ArrowRight,
  Compass,
  Briefcase,
  Code2,
  ShieldCheck,
  ListChecks,
} from "lucide-react";
import type { GuideDifficultyLevel, GuideLearningTrack } from "@/lib/db";

/**
 * One guide card. The text comes from the database with its settings tokens
 * ({{fee_limit}}, settings-text.ts) already replaced on the server: this client
 * component has no access to the current values.
 */
export interface PublicGuideCardItem {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  difficulty_level: GuideDifficultyLevel;
  learning_track: GuideLearningTrack;
  track_order: number;
  estimated_minutes: number;
  step_count: number;
  last_reviewed_at: string;
}

export interface GuidesHubLabels {
  searchPlaceholder: string;
  filterAllLevels: string;
  levelBeginner: string;
  levelIntermediate: string;
  levelAdvanced: string;
  levelExpert: string;
  filterAllTracks: string;
  track1Title: string;
  track1Desc: string;
  track2Title: string;
  track2Desc: string;
  track3Title: string;
  track3Desc: string;
  track4Title: string;
  track4Desc: string;
  comingNextBadge: string;
  guidesCountSuffix: string;
  stepsSuffix: string;
  minReadSuffix: string;
  readPlaybookCta: string;
  noGuidesMatch: string;
}

export function GuidesHubClient({
  guides,
  labels,
}: {
  guides: PublicGuideCardItem[];
  labels: GuidesHubLabels;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedLevel, setSelectedLevel] = useState<
    "all" | GuideDifficultyLevel
  >("all");
  const [selectedTrack, setSelectedTrack] = useState<
    "all" | GuideLearningTrack
  >("all");

  const trackMeta = useMemo(() => {
    const countFor = (t: GuideLearningTrack) =>
      guides.filter((g) => g.learning_track === t);

    const t1 = countFor("fundamentals");
    const t2 = countFor("merchants");
    const t3 = countFor("developers");
    const t4 = countFor("security");

    return [
      {
        track: "fundamentals" as const,
        level: "beginner" as const,
        title: labels.track1Title,
        desc: labels.track1Desc,
        count: t1.length,
        minutes: t1.reduce((acc, g) => acc + g.estimated_minutes, 0),
        icon: Compass,
        fallbackHref: "/guides/what-is-non-custodial-wallet-setup-guide",
      },
      {
        track: "merchants" as const,
        level: "intermediate" as const,
        title: labels.track2Title,
        desc: labels.track2Desc,
        count: t2.length,
        minutes: t2.reduce((acc, g) => acc + g.estimated_minutes, 0),
        icon: Briefcase,
        fallbackHref: "/guides/woocommerce-non-custodial-crypto-checkout-setup",
      },
      {
        track: "developers" as const,
        level: "advanced" as const,
        title: labels.track3Title,
        desc: labels.track3Desc,
        count: t3.length,
        minutes: t3.reduce((acc, g) => acc + g.estimated_minutes, 0),
        icon: Code2,
        fallbackHref: "/docs",
      },
      {
        track: "security" as const,
        level: "expert" as const,
        title: labels.track4Title,
        desc: labels.track4Desc,
        count: t4.length,
        minutes: t4.reduce((acc, g) => acc + g.estimated_minutes, 0),
        icon: ShieldCheck,
        fallbackHref: "/security",
      },
    ];
  }, [guides, labels]);

  const filteredGuides = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return guides.filter((g) => {
      if (selectedLevel !== "all" && g.difficulty_level !== selectedLevel) {
        return false;
      }
      if (selectedTrack !== "all" && g.learning_track !== selectedTrack) {
        return false;
      }
      if (!q) return true;
      return (
        g.title.toLowerCase().includes(q) ||
        g.subtitle.toLowerCase().includes(q) ||
        g.slug.toLowerCase().includes(q) ||
        g.learning_track.toLowerCase().includes(q)
      );
    });
  }, [guides, searchQuery, selectedLevel, selectedTrack]);

  const levelBadge = (lvl: GuideDifficultyLevel) => {
    switch (lvl) {
      case "beginner":
        return {
          text: labels.levelBeginner,
          cls: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
        };
      case "intermediate":
        return {
          text: labels.levelIntermediate,
          cls: "bg-sky-500/15 text-sky-300 border-sky-500/35",
        };
      case "advanced":
        return {
          text: labels.levelAdvanced,
          cls: "bg-amber-500/15 text-amber-300 border-amber-500/35",
        };
      case "expert":
        return {
          text: labels.levelExpert,
          cls: "bg-rose-500/15 text-rose-300 border-rose-500/35",
        };
    }
  };

  return (
    <div className="space-y-10">
      {/* 4 Visual Learning Track Cards */}
      <section aria-label="Learning Tracks" className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {trackMeta.map((tm) => {
          const Icon = tm.icon;
          const isSelected = selectedTrack === tm.track;
          const hasLiveGuides = tm.count > 0;

          return (
            <article
              key={tm.track}
              className={`p-5 rounded-2xl flex flex-col justify-between space-y-4 ${
                isSelected
                  ? "surface-bento !border-emerald-500/50"
                  : "surface-card"
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center">
                    <Icon
                      className="w-4 h-4 text-emerald-400"
                      aria-hidden="true"
                    />
                  </div>
                  {hasLiveGuides ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono tabular-metric font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      {tm.count} {labels.guidesCountSuffix} · {tm.minutes}m
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-slate-800 text-slate-300 border border-slate-700">
                      {labels.comingNextBadge}
                    </span>
                  )}
                </div>

                <h2 className="text-sm font-bold text-white leading-snug">
                  {tm.title}
                </h2>
                <p className="text-xs text-slate-400 leading-relaxed">
                  {tm.desc}
                </p>
              </div>

              {hasLiveGuides ? (
                <button
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() =>
                    setSelectedTrack((prev) =>
                      prev === tm.track ? "all" : tm.track
                    )
                  }
                  className={`w-full py-2 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                    isSelected
                      ? "bg-emerald-500 text-slate-950 border-emerald-400 font-bold"
                      : "bg-carbon-950 text-slate-200 border-white/[0.08] hover:border-emerald-500/40"
                  }`}
                >
                  {isSelected ? "Showing Track — Clear" : "Filter Track"}
                </button>
              ) : (
                <Link
                  href={tm.fallbackHref}
                  className="inline-flex items-center justify-center gap-1 w-full py-2 px-3 rounded-xl text-xs font-semibold bg-carbon-950 text-emerald-300 border border-white/[0.08] hover:border-emerald-500/40 transition-colors"
                >
                  <span>Explore Live Docs</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              )}
            </article>
          );
        })}
      </section>

      {/* Instant Search + Difficulty & Track Filter Bar */}
      <search
        aria-label="Filter Operational Guides"
        className="p-5 rounded-2xl surface-card space-y-4"
      >
        <div className="relative">
          <Search
            className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <label htmlFor="guides-search-input" className="sr-only">
            {labels.searchPlaceholder}
          </label>
          <input
            id="guides-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={labels.searchPlaceholder}
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Difficulty Filter"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(
              [
                { id: "all", label: labels.filterAllLevels },
                { id: "beginner", label: labels.levelBeginner },
                { id: "intermediate", label: labels.levelIntermediate },
                { id: "advanced", label: labels.levelAdvanced },
                { id: "expert", label: labels.levelExpert },
              ] as const
            ).map((pill) => {
              const active = selectedLevel === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedLevel(pill.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/45"
                      : "bg-carbon-950 text-slate-400 border-slate-800 hover:text-white"
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {selectedTrack !== "all" && (
            <button
              type="button"
              onClick={() => setSelectedTrack("all")}
              className="text-xs font-semibold text-emerald-400 hover:underline"
            >
              {labels.filterAllTracks}
            </button>
          )}
        </div>
      </search>

      {/* Guides Grid */}
      {filteredGuides.length === 0 ? (
        <div className="p-10 rounded-2xl bg-carbon-900 border border-slate-800 text-center text-sm text-slate-400">
          {labels.noGuidesMatch}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {filteredGuides.map((guide) => {
            const badge = levelBadge(guide.difficulty_level);
            return (
              <article
                key={guide.id}
                className="p-6 rounded-2xl surface-card flex flex-col justify-between space-y-5"
              >
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded-full border font-semibold ${badge.cls}`}
                      >
                        {badge.text}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full bg-carbon-950 border border-white/[0.08] font-mono tabular-metric text-[11px] text-slate-300 capitalize">
                        {guide.learning_track} #{guide.track_order}
                      </span>
                    </div>

                    <span className="inline-flex items-center gap-1 text-slate-400 font-mono tabular-metric text-[11px]">
                      <Clock
                        className="w-3.5 h-3.5 text-emerald-400"
                        aria-hidden="true"
                      />
                      {guide.estimated_minutes} {labels.minReadSuffix}
                    </span>
                  </div>

                  <h3 className="text-lg sm:text-xl font-bold text-white leading-snug">
                    <Link
                      href={`/guides/${guide.slug}`}
                      className="hover:text-emerald-400 transition-colors"
                    >
                      {guide.title}
                    </Link>
                  </h3>

                  <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                    {guide.subtitle}
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 text-slate-400">
                    <span className="inline-flex items-center gap-1 font-mono text-slate-300">
                      <ListChecks
                        className="w-3.5 h-3.5 text-emerald-400"
                        aria-hidden="true"
                      />
                      {guide.step_count} {labels.stepsSuffix}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <CheckCircle2
                        className="w-3.5 h-3.5 text-sky-400"
                        aria-hidden="true"
                      />
                      Reviewed{" "}
                      {new Date(guide.last_reviewed_at).toLocaleDateString(
                        "en-US",
                        {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        }
                      )}
                    </span>
                  </div>

                  <Link
                    href={`/guides/${guide.slug}`}
                    className="inline-flex items-center gap-1 font-bold text-emerald-400 hover:text-emerald-300"
                  >
                    <span>{labels.readPlaybookCta}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
