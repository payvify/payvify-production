"use client";

import React, { useMemo, useState } from "react";
import { Search, X, BookMarked, Link2 } from "lucide-react";
import type { TranslationDictionary } from "@/i18n/en";
import type { GlossaryDifficulty, GlossaryEntry } from "@/lib/glossary-data";

export function GlossaryClient({
  terms,
  dict,
}: {
  terms: GlossaryEntry[];
  dict: TranslationDictionary;
}) {
  const [query, setQuery] = useState("");
  const [difficulty, setDifficulty] = useState<"All" | GlossaryDifficulty>(
    "All"
  );

  const filteredTerms = useMemo(() => {
    const q = query.trim().toLowerCase();
    return terms.filter((item) => {
      const matchesDiff =
        difficulty === "All" || item.difficulty === difficulty;
      const matchesQ =
        !q ||
        item.term.toLowerCase().includes(q) ||
        item.definition.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q);
      return matchesDiff && matchesQ;
    });
  }, [terms, query, difficulty]);

  const availableLetters = useMemo(() => {
    return Array.from(new Set(filteredTerms.map((t) => t.letter))).sort();
  }, [filteredTerms]);

  const allAlphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");

  const groupedByLetter = useMemo(() => {
    const map = new Map<string, GlossaryEntry[]>();
    for (const item of filteredTerms) {
      const arr = map.get(item.letter) || [];
      arr.push(item);
      map.set(item.letter, arr);
    }
    return Array.from(map.entries()).sort(([a], [b]) => a.localeCompare(b));
  }, [filteredTerms]);

  const difficultyBadgeStyle = (lvl: GlossaryDifficulty) => {
    if (lvl === "Beginner") {
      return "bg-emerald-500/15 border-emerald-500/35 text-emerald-300";
    }
    if (lvl === "Intermediate") {
      return "bg-sky-500/15 border-sky-500/35 text-sky-300";
    }
    return "bg-amber-500/15 border-amber-500/35 text-amber-300";
  };

  const localizedDiffLabel = (lvl: GlossaryDifficulty) => {
    if (lvl === "Beginner") return dict.glossary.filterBeginner;
    if (lvl === "Intermediate") return dict.glossary.filterIntermediate;
    return dict.glossary.filterExpert;
  };

  return (
    <div className="space-y-8">
      {/* Search + Difficulty Filter Pills */}
      <div className="p-4 sm:p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="relative flex-1">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <label htmlFor="glossary-search" className="sr-only">
              {dict.glossary.searchPlaceholder}
            </label>
            <input
              id="glossary-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={dict.glossary.searchPlaceholder}
              className="w-full pl-10 pr-9 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                { id: "All", label: `${dict.glossary.filterAll} (${terms.length})` },
                { id: "Beginner", label: dict.glossary.filterBeginner },
                { id: "Intermediate", label: dict.glossary.filterIntermediate },
                { id: "Expert", label: dict.glossary.filterExpert },
              ] as const
            ).map((pill) => (
              <button
                key={pill.id}
                type="button"
                onClick={() => setDifficulty(pill.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-semibold border transition-colors ${
                  difficulty === pill.id
                    ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                    : "bg-carbon-950 border-slate-800 text-slate-400 hover:text-white"
                }`}
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {/* A-Z Quick Jump Index */}
        <nav
          aria-label={dict.glossary.jumpToLabel}
          className="pt-3 border-t border-slate-800/80 flex flex-wrap items-center gap-1.5"
        >
          <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500 mr-1.5">
            {dict.glossary.jumpToLabel}:
          </span>
          {allAlphabet.map((letter) => {
            const active = availableLetters.includes(letter);
            return active ? (
              <a
                key={letter}
                href={`#letter-${letter}`}
                className="w-7 h-7 rounded-lg bg-carbon-950 hover:bg-emerald-500/20 border border-slate-800 hover:border-emerald-500/40 text-xs font-mono font-bold text-emerald-300 inline-flex items-center justify-center transition-colors"
              >
                {letter}
              </a>
            ) : (
              <span
                key={letter}
                aria-disabled="true"
                className="w-7 h-7 rounded-lg bg-carbon-950/40 border border-slate-900 text-xs font-mono text-slate-700 inline-flex items-center justify-center select-none"
              >
                {letter}
              </span>
            );
          })}
        </nav>
      </div>

      {/* Grouped Definitions */}
      {groupedByLetter.length === 0 ? (
        <div className="p-10 rounded-2xl bg-carbon-900 border border-slate-800 text-center text-sm text-slate-400">
          {dict.glossary.noResults}
        </div>
      ) : (
        <div className="space-y-10">
          {groupedByLetter.map(([letter, entries]) => (
            <section
              key={letter}
              id={`letter-${letter}`}
              className="space-y-4 scroll-mt-24"
            >
              <div className="flex items-center gap-3">
                <h2 className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 font-mono text-base font-extrabold flex items-center justify-center">
                  {letter}
                </h2>
                <div className="h-px flex-1 bg-slate-800" />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                {entries.map((entry) => {
                  const relatedItem = entry.relatedSlug
                    ? terms.find((t) => t.slug === entry.relatedSlug)
                    : undefined;

                  return (
                    <article
                      key={entry.slug}
                      id={entry.slug}
                      className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 hover:border-slate-700 transition-colors flex flex-col justify-between gap-4 scroll-mt-24"
                    >
                      <div className="space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-mono text-slate-400">
                            {entry.category}
                          </span>
                          <span
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${difficultyBadgeStyle(
                              entry.difficulty
                            )}`}
                          >
                            {localizedDiffLabel(entry.difficulty)}
                          </span>
                        </div>

                        <h3 className="text-lg font-bold text-white flex items-center justify-between gap-2">
                          <span>{entry.term}</span>
                          <a
                            href={`#${entry.slug}`}
                            aria-label={`Direct link to ${entry.term}`}
                            className="text-slate-600 hover:text-emerald-400 transition-colors"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                          </a>
                        </h3>

                        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                          {entry.definition}
                        </p>
                      </div>

                      {relatedItem && (
                        <div className="pt-3 border-t border-slate-800/80 flex items-center gap-1.5 text-xs text-slate-400">
                          <BookMarked className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>See also:</span>
                          <a
                            href={`#${relatedItem.slug}`}
                            className="text-emerald-400 hover:underline font-medium"
                          >
                            {relatedItem.term}
                          </a>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
