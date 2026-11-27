"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Search, X } from "lucide-react";

export function BlogSearchFilterBar({
  initialQuery,
  initialCategory,
  categories,
  totalCount,
}: {
  initialQuery: string;
  initialCategory: string;
  categories: string[];
  totalCount: number;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);

  const pushFilter = (nextQ: string, nextCat: string) => {
    const params = new URLSearchParams();
    if (nextQ.trim()) params.set("q", nextQ.trim());
    if (nextCat.trim()) params.set("category", nextCat.trim());
    const qs = params.toString();
    router.replace(qs ? `/blog?${qs}` : "/blog", { scroll: false });
  };

  return (
    <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 p-4 rounded-2xl bg-carbon-900 border border-slate-800">
      <form
        action="/blog"
        method="get"
        onSubmit={(e) => {
          e.preventDefault();
          pushFilter(query, initialCategory);
        }}
        className="flex-1 flex gap-2"
      >
        {initialCategory && (
          <input type="hidden" name="category" value={initialCategory} />
        )}
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="blog-search-input" className="sr-only">
            Search technical research guides
          </label>
          <input
            id="blog-search-input"
            type="search"
            name="q"
            value={query}
            onChange={(e) => {
              const val = e.target.value;
              setQuery(val);
              pushFilter(val, initialCategory);
            }}
            enterKeyHint="search"
            placeholder="Instant search (e.g., PayvifyRouter, WooCommerce, AES-256-GCM, USDC)..."
            className="w-full pl-10 pr-9 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery("");
                pushFilter("", initialCategory);
              }}
              aria-label="Clear search query"
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <button
          type="submit"
          className="px-4 py-2 rounded-xl text-xs font-semibold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
        >
          Search
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => pushFilter(query, "")}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
            !initialCategory
              ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
              : "bg-carbon-950 border-slate-800 text-slate-400 hover:text-white"
          }`}
        >
          All ({totalCount})
        </button>
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() =>
              pushFilter(query, initialCategory === cat ? "" : cat)
            }
            className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
              initialCategory === cat
                ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                : "bg-carbon-950 border-slate-800 text-slate-400 hover:text-white"
            }`}
          >
            {cat}
          </button>
        ))}
      </div>
    </div>
  );
}
