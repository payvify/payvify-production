"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Search,
  X,
  Clock,
  ShieldCheck,
  UserCheck,
  Star,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Compass,
} from "lucide-react";

/**
 * One article card. The text comes from the database with its settings tokens
 * ({{fee_limit}}, settings-text.ts) already replaced on the server: this client
 * component has no access to the current values.
 */
export interface PublicBlogCardItem {
  id: string;
  slug: string;
  title: string;
  excerpt: string;
  category: string;
  focus_keyword: string;
  tags: string[];
  author_name: string;
  author_role: string;
  reviewer_name: string;
  reading_time_min: number;
  last_reviewed_at: string;
  published_at: string;
  featured: number;
}

export interface BlogDirectoryLabels {
  searchPlaceholder: string;
  allCategories: string;
  crossHubBadge: string;
  crossHubText: string;
  crossHubCta: string;
  paginationAriaLabel: string;
  prevPage: string;
  nextPage: string;
  pageLabel: string;
  showingLabel: string;
  ofLabel: string;
  readArticleCta: string;
  noArticlesMatch: string;
}

const ARTICLES_PER_PAGE = 12;

export function BlogDirectoryClient({
  posts,
  categories,
  initialQuery,
  initialCategory,
  labels,
  sidebarSlot,
}: {
  posts: PublicBlogCardItem[];
  categories: string[];
  initialQuery: string;
  initialCategory: string;
  labels: BlogDirectoryLabels;
  sidebarSlot: React.ReactNode;
}) {
  const router = useRouter();
  const [query, setQuery] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [currentPage, setCurrentPage] = useState(1);
  const [liveStatusMessage, setLiveStatusMessage] = useState("");

  const syncUrlParams = (nextQ: string, nextCat: string) => {
    const params = new URLSearchParams();
    if (nextQ.trim()) params.set("q", nextQ.trim());
    if (nextCat.trim()) params.set("category", nextCat.trim());
    const qs = params.toString();
    router.replace(qs ? `/blog?${qs}` : "/blog", { scroll: false });
  };

  const handleQueryChange = (nextQ: string) => {
    setQuery(nextQ);
    setCurrentPage(1);
    syncUrlParams(nextQ, selectedCategory);
  };

  const handleCategoryChange = (nextCat: string) => {
    const resolved = selectedCategory === nextCat ? "" : nextCat;
    setSelectedCategory(resolved);
    setCurrentPage(1);
    syncUrlParams(query, resolved);
  };

  const filteredPosts = useMemo(() => {
    const qLower = query.trim().toLowerCase();
    return posts.filter((post) => {
      if (selectedCategory && post.category !== selectedCategory) {
        return false;
      }
      if (!qLower) return true;
      return (
        post.title.toLowerCase().includes(qLower) ||
        post.excerpt.toLowerCase().includes(qLower) ||
        post.category.toLowerCase().includes(qLower) ||
        post.focus_keyword.toLowerCase().includes(qLower) ||
        post.tags.some((t) => t.toLowerCase().includes(qLower))
      );
    });
  }, [posts, query, selectedCategory]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredPosts.length / ARTICLES_PER_PAGE)
  );
  const safePage = Math.min(currentPage, totalPages);

  const paginatedPosts = useMemo(() => {
    const startIdx = (safePage - 1) * ARTICLES_PER_PAGE;
    return filteredPosts.slice(startIdx, startIdx + ARTICLES_PER_PAGE);
  }, [filteredPosts, safePage]);

  const startItemNumber =
    filteredPosts.length === 0 ? 0 : (safePage - 1) * ARTICLES_PER_PAGE + 1;
  const endItemNumber = Math.min(
    safePage * ARTICLES_PER_PAGE,
    filteredPosts.length
  );

  // Debounced polite announcement for screen readers on filter/page updates
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLiveStatusMessage(
        filteredPosts.length === 0
          ? labels.noArticlesMatch
          : `${labels.showingLabel} ${startItemNumber}-${endItemNumber} ${labels.ofLabel} ${filteredPosts.length}`
      );
    }, 220);
    return () => window.clearTimeout(timer);
  }, [
    filteredPosts.length,
    startItemNumber,
    endItemNumber,
    labels.noArticlesMatch,
    labels.showingLabel,
    labels.ofLabel,
  ]);

  const featuredOnPageOne =
    safePage === 1 && !query.trim() && !selectedCategory
      ? paginatedPosts.find((p) => p.featured === 1) || paginatedPosts[0] || null
      : null;

  const remainingPagePosts = featuredOnPageOne
    ? paginatedPosts.filter((p) => p.id !== featuredOnPageOne.id)
    : paginatedPosts;

  const isPrevDisabled = safePage <= 1;
  const isNextDisabled = safePage >= totalPages;

  const goToPage = (target: number) => {
    if (target < 1 || target > totalPages || target === safePage) return;
    setCurrentPage(target);
    const headingEl = document.getElementById("blog-results-anchor");
    if (headingEl) {
      headingEl.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="space-y-8">
      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {liveStatusMessage}
      </div>

      {/* Cross-Hub Operational Guides Academy Banner */}
      <aside
        aria-label="Operational Guides Academy"
        className="p-5 sm:p-6 rounded-2xl surface-bento flex flex-col md:flex-row md:items-center justify-between gap-4"
      >
        <div className="space-y-1.5 max-w-3xl">
          <div className="inline-flex items-center gap-1.5 text-[11px] font-mono font-bold uppercase tracking-wider text-emerald-300">
            <Compass className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{labels.crossHubBadge}</span>
          </div>
          <p className="text-xs sm:text-sm font-medium text-slate-200 leading-relaxed">
            {labels.crossHubText}
          </p>
        </div>

        <Link
          href="/guides"
          className="btn-secondary-fintech !min-h-0 px-4 py-2.5 rounded-xl text-xs shrink-0"
        >
          <span>{labels.crossHubCta}</span>
          <ArrowRight className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
        </Link>
      </aside>

      {/* Instant Search & Category Filter Bar */}
      <search
        id="blog-results-anchor"
        aria-label="Filter Research Articles"
        className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-4 p-4 rounded-2xl surface-card scroll-mt-24"
      >
        <div className="relative flex-1">
          <Search
            className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <label htmlFor="blog-search-input" className="sr-only">
            {labels.searchPlaceholder}
          </label>
          <input
            id="blog-search-input"
            type="search"
            value={query}
            onChange={(e) => handleQueryChange(e.target.value)}
            enterKeyHint="search"
            autoComplete="off"
            placeholder={labels.searchPlaceholder}
            className="w-full pl-10 pr-9 py-2 min-h-[40px] rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => handleQueryChange("")}
              aria-label="Clear search query"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 min-h-[28px] min-w-[28px] inline-flex items-center justify-center text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
        </div>

        <div
          role="group"
          aria-label="Article Category Filter"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            aria-pressed={!selectedCategory}
            onClick={() => {
              setSelectedCategory("");
              setCurrentPage(1);
              syncUrlParams(query, "");
            }}
            className={`px-3 py-1.5 min-h-[32px] rounded-lg text-xs font-medium border transition-colors ${
              !selectedCategory
                ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                : "bg-carbon-950 border-slate-800 text-slate-400 hover:text-white"
            }`}
          >
            {labels.allCategories} ({posts.length})
          </button>
          {categories.map((cat) => {
            const isActive = selectedCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                aria-pressed={isActive}
                onClick={() => handleCategoryChange(cat)}
                className={`px-3 py-1.5 min-h-[32px] rounded-lg text-xs font-medium border transition-colors ${
                  isActive
                    ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                    : "bg-carbon-950 border-slate-800 text-slate-400 hover:text-white"
                }`}
              >
                {cat}
              </button>
            );
          })}
        </div>
      </search>

      {/* Featured Spotlight on Default Page 1 */}
      {featuredOnPageOne && (
        <article className="p-7 sm:p-9 rounded-3xl surface-bento space-y-5">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-amber-300 font-bold">
              <Star className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Featured Pillar Research</span>
            </span>
            <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-semibold">
              {featuredOnPageOne.category}
            </span>
            <span className="inline-flex items-center gap-1 font-mono tabular-metric text-slate-300">
              <Clock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              {featuredOnPageOne.reading_time_min} min read
            </span>
          </div>

          <h2 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight max-w-4xl">
            <Link
              href={`/blog/${featuredOnPageOne.slug}`}
              className="hover:text-emerald-400 transition-colors"
            >
              {featuredOnPageOne.title}
            </Link>
          </h2>

          <p className="text-sm sm:text-base text-slate-300 max-w-4xl leading-relaxed">
            {featuredOnPageOne.excerpt}
          </p>

          <div className="pt-4 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                <UserCheck
                  className="w-3.5 h-3.5 text-emerald-400"
                  aria-hidden="true"
                />
                <strong>{featuredOnPageOne.author_name}</strong> (
                {featuredOnPageOne.author_role})
              </span>
              <span className="inline-flex items-center gap-1.5 text-cyan-300">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                Reviewed by {featuredOnPageOne.reviewer_name}
              </span>
            </div>

            <Link
              href={`/blog/${featuredOnPageOne.slug}`}
              className="btn-primary-fintech !min-h-0 px-4 py-2 rounded-xl text-xs"
            >
              <span>{labels.readArticleCta}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </article>
      )}

      {/* Main Feed + Sticky Editorial Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-8 space-y-6">
          {filteredPosts.length === 0 ? (
            <div className="p-8 rounded-2xl surface-card text-center text-sm text-slate-400">
              {labels.noArticlesMatch}
            </div>
          ) : (
            remainingPagePosts.map((post) => (
              <article
                key={post.id}
                className="p-6 sm:p-8 rounded-2xl surface-card space-y-4"
              >
                <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                  <span className="px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 font-semibold">
                    {post.category}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <Clock
                      className="w-3.5 h-3.5 text-emerald-400"
                      aria-hidden="true"
                    />
                    {post.reading_time_min} min read
                  </span>
                  <span>
                    Last Reviewed{" "}
                    {new Date(post.last_reviewed_at).toLocaleDateString(
                      "en-US",
                      {
                        year: "numeric",
                        month: "short",
                        day: "numeric",
                      }
                    )}
                  </span>
                </div>

                <h2 className="text-xl sm:text-2xl font-bold text-white leading-snug">
                  <Link
                    href={`/blog/${post.slug}`}
                    className="hover:text-emerald-400 transition-colors"
                  >
                    {post.title}
                  </Link>
                </h2>

                <p className="text-sm text-slate-300 leading-relaxed">
                  {post.excerpt}
                </p>

                {post.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {post.tags.slice(0, 5).map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded bg-carbon-950 border border-slate-800 text-[11px] font-mono text-slate-400"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                )}

                <div className="pt-4 border-t border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="text-slate-400">
                    Author:{" "}
                    <strong className="text-slate-200">
                      {post.author_name}
                    </strong>{" "}
                    &middot; Reviewed by{" "}
                    <span className="text-emerald-300">
                      {post.reviewer_name}
                    </span>
                  </div>
                  <Link
                    href={`/blog/${post.slug}`}
                    className="inline-flex items-center gap-1 py-1 font-semibold text-emerald-400 hover:text-emerald-300"
                  >
                    <span>{labels.readArticleCta}</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </div>
              </article>
            ))
          )}

          {/* Accessible Client-Side Pagination Controls (10 Articles Per Page) */}
          {filteredPosts.length > 0 && (
            <nav
              aria-label={labels.paginationAriaLabel}
              className="p-4 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-4"
            >
              <div className="text-xs font-mono text-slate-400">
                {labels.showingLabel}{" "}
                <strong className="text-white">
                  {startItemNumber}&ndash;{endItemNumber}
                </strong>{" "}
                {labels.ofLabel}{" "}
                <strong className="text-white">{filteredPosts.length}</strong>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  aria-disabled={isPrevDisabled}
                  onClick={() => {
                    if (!isPrevDisabled) goToPage(safePage - 1);
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold border transition-colors ${
                    isPrevDisabled
                      ? "bg-carbon-950/60 border-slate-800/70 text-slate-600 cursor-not-allowed"
                      : "bg-carbon-950 border-slate-800 text-slate-200 hover:border-emerald-500/45 hover:text-emerald-300"
                  }`}
                >
                  <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{labels.prevPage}</span>
                </button>

                {Array.from({ length: totalPages }, (_, idx) => idx + 1).map(
                  (pageNum) => {
                    const isCurrent = pageNum === safePage;
                    return (
                      <button
                        key={pageNum}
                        type="button"
                        aria-label={`${labels.pageLabel} ${pageNum}`}
                        aria-current={isCurrent ? "page" : undefined}
                        onClick={() => goToPage(pageNum)}
                        className={`px-3 py-1.5 min-h-[36px] min-w-[36px] rounded-xl text-xs font-mono font-bold border transition-colors ${
                          isCurrent
                            ? "bg-emerald-500 text-slate-950 border-emerald-400"
                            : "bg-carbon-950 border-slate-800 text-slate-300 hover:border-emerald-500/45"
                        }`}
                      >
                        {pageNum}
                      </button>
                    );
                  }
                )}

                <button
                  type="button"
                  aria-disabled={isNextDisabled}
                  onClick={() => {
                    if (!isNextDisabled) goToPage(safePage + 1);
                  }}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] rounded-xl text-xs font-semibold border transition-colors ${
                    isNextDisabled
                      ? "bg-carbon-950/60 border-slate-800/70 text-slate-600 cursor-not-allowed"
                      : "bg-carbon-950 border-slate-800 text-slate-200 hover:border-emerald-500/45 hover:text-emerald-300"
                  }`}
                >
                  <span>{labels.nextPage}</span>
                  <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </nav>
          )}
        </div>

        <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-24">
          {sidebarSlot}
        </aside>
      </div>
    </div>
  );
}
