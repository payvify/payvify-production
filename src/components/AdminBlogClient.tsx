"use client";

import React, { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  FileText,
  Plus,
  Save,
  Trash2,
  ExternalLink,
  Search,
  Star,
  CalendarClock,
  CheckCircle2,
  BookOpen,
  Play,
  X,
} from "lucide-react";
import type { BlogPostRow, GuideRow } from "@/lib/db";
import { useSettingsText } from "./SettingsTextProvider";

interface FaqItem {
  question: string;
  answer: string;
}

interface SourceItem {
  label: string;
  url: string;
}

function safeParseArray<T>(raw: string | null | undefined, fallback: T[]): T[] {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) {
    const tomorrow = new Date(Date.now() + 86_400_000);
    return tomorrow.toISOString().slice(0, 16);
  }
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) {
    return new Date(Date.now() + 86_400_000).toISOString().slice(0, 16);
  }
  return parsed.toISOString().slice(0, 16);
}

function isRowCurrentlyLive(row: {
  publish_status?: string | null;
  scheduled_for?: string | null;
  is_published?: number | null;
}): boolean {
  const st = (row.publish_status || "published").toLowerCase();
  if (st === "draft") return false;
  if (st === "scheduled") {
    if (!row.scheduled_for) return false;
    const ms = Date.parse(row.scheduled_for);
    return Number.isFinite(ms) && ms <= Date.now();
  }
  if (typeof row.is_published === "number" && row.is_published === 0) {
    return false;
  }
  return st === "published";
}

interface ArticleFormState {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  meta_title: string;
  meta_description: string;
  canonical_url: string;
  focus_keyword: string;
  category: string;
  tags: string[];
  keyTakeaways: string[];
  faqs: FaqItem[];
  sources: SourceItem[];
  author_name: string;
  author_role: string;
  author_bio: string;
  reviewer_name: string;
  reviewer_role: string;
  last_reviewed_at: string;
  reading_time_min: number;
  schema_type: "TechArticle" | "Article" | "HowTo";
  featured: boolean;
  content: string;
  publish_status: "published" | "scheduled" | "draft";
  scheduled_for_local: string;
}

function createEmptyForm(): ArticleFormState {
  return {
    id: "",
    title: "",
    slug: "",
    excerpt: "",
    meta_title: "",
    meta_description: "",
    canonical_url: "",
    focus_keyword: "",
    category: "Architecture & Security",
    tags: ["Non-Custodial", "USDC", "Smart Contracts"],
    keyTakeaways: [
      "Non-custodial routing delivers {{net_percent}} of gross stablecoin payments directly to the merchant payout wallet.",
    ],
    faqs: [
      {
        question: "How does non-custodial settlement protect merchant revenue?",
        answer:
          "Funds transfer directly from the buyer to the merchant payout wallet on-chain without intermediary custody.",
      },
    ],
    sources: [
      {
        label: "Ethereum EIP-20 Token Standard",
        url: "https://eips.ethereum.org/EIPS/eip-20",
      },
    ],
    author_name: "Payvify Security Engineering",
    author_role: "Security engineering team",
    author_bio:
      "The team that builds Payvify's payment verification, webhook signing, 2FA wallet locks and sanctions screening.",
    reviewer_name: "Payvify Protocol Engineering",
    reviewer_role: "Protocol and integrations team",
    last_reviewed_at: new Date().toISOString().slice(0, 10),
    reading_time_min: 10,
    schema_type: "TechArticle",
    featured: false,
    content:
      "## Introduction\n\nWrite your technical research article in Markdown...",
    publish_status: "published",
    scheduled_for_local: toDatetimeLocalValue(null),
  };
}

function mapPostToForm(post?: BlogPostRow): ArticleFormState {
  if (!post) return createEmptyForm();
  const resolvedStatus: "published" | "scheduled" | "draft" =
    post.publish_status ||
    (post.is_published === 0 ? "draft" : "published");

  return {
    id: post.id,
    title: post.title,
    slug: post.slug,
    excerpt: post.excerpt || post.meta_description || "",
    meta_title: post.meta_title,
    meta_description: post.meta_description,
    canonical_url: post.canonical_url || "",
    focus_keyword: post.focus_keyword,
    category: post.category,
    tags: safeParseArray<string>(post.tags_json, []),
    keyTakeaways: safeParseArray<string>(post.key_takeaways_json, []),
    faqs: safeParseArray<FaqItem>(post.faq_json, []),
    sources: safeParseArray<SourceItem>(post.sources_json, []),
    author_name: post.author_name,
    author_role: post.author_role,
    author_bio: post.author_bio || "",
    reviewer_name: post.reviewer_name,
    reviewer_role: post.reviewer_role || "Technical Security Reviewer",
    last_reviewed_at: (post.last_reviewed_at || post.updated_at || "").slice(
      0,
      10
    ),
    reading_time_min: post.reading_time_min || post.reading_time || 10,
    schema_type: post.schema_type || "TechArticle",
    featured: post.featured === 1,
    content: post.content,
    publish_status: resolvedStatus,
    scheduled_for_local: toDatetimeLocalValue(post.scheduled_for),
  };
}

export interface AdminAutoDripLabels {
  scheduleHeading: string;
  publishNowBtn: string;
  autoDripBtn: string;
  statusAll: string;
  statusLive: string;
  statusScheduled: string;
  statusDraft: string;
  filterAriaLabel: string;
  searchArticlesPlaceholder: string;
  nextReleaseLabel: string;
  noFilteredArticles: string;
}

const DEFAULT_ADMIN_DRIP_LABELS: AdminAutoDripLabels = {
  scheduleHeading: "Auto-Drip Publication Cadence",
  publishNowBtn: "Publish Now",
  autoDripBtn: "Auto-Drip Schedule",
  statusAll: "All",
  statusLive: "Live",
  statusScheduled: "Scheduled",
  statusDraft: "Draft",
  filterAriaLabel: "Filter blog articles by publication status",
  searchArticlesPlaceholder: "Filter queue by title, slug, or category...",
  nextReleaseLabel: "Next Scheduled Release (UTC)",
  noFilteredArticles: "No blog articles match the active status or search filter.",
};

export function AdminBlogClient({
  initialPosts,
  initialGuides = [],
  labels,
}: {
  initialPosts: BlogPostRow[];
  initialGuides?: GuideRow[];
  labels?: Partial<AdminAutoDripLabels>;
}) {
  const router = useRouter();
  // Settings tokens in the meta fields, shown in the search preview with the
  // current values, as the published page shows them.
  const { t: settingsText } = useSettingsText();
  const resolvedLabels: AdminAutoDripLabels = {
    ...DEFAULT_ADMIN_DRIP_LABELS,
    ...labels,
  };
  const [cmsMode, setCmsMode] = useState<"blog" | "guides">("blog");
  const [posts, setPosts] = useState<BlogPostRow[]>(initialPosts);
  const [guides, setGuides] = useState<GuideRow[]>(initialGuides);
  const [blogStatusFilter, setBlogStatusFilter] = useState<
    "all" | "live" | "scheduled" | "draft"
  >("all");
  const [blogSearchQuery, setBlogSearchQuery] = useState<string>("");

  const [selectedId, setSelectedId] = useState<string>(
    initialPosts[0]?.id || "new"
  );
  const [form, setForm] = useState<ArticleFormState>(() =>
    mapPostToForm(initialPosts[0])
  );
  const [tagDraft, setTagDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // Auto-Drip Batch Scheduler State
  const [dripStartLocal, setDripStartLocal] = useState<string>(() =>
    toDatetimeLocalValue(new Date(Date.now() + 86_400_000).toISOString())
  );
  const [dripIntervalDays, setDripIntervalDays] = useState<number>(3);
  const [selectedGuideIds, setSelectedGuideIds] = useState<string[]>([]);
  const [guideScheduleEdits, setGuideScheduleEdits] = useState<
    Record<
      string,
      {
        publish_status: "published" | "scheduled" | "draft";
        scheduled_for_local: string;
      }
    >
  >({});

  const counts = useMemo(() => {
    const blogLive = posts.filter((p) => isRowCurrentlyLive(p)).length;
    const blogScheduled = posts.filter(
      (p) => p.publish_status === "scheduled" && !isRowCurrentlyLive(p)
    ).length;
    const blogDraft = posts.filter(
      (p) => p.publish_status === "draft" || p.is_published === 0
    ).length;

    const guidesLive = guides.filter((g) => isRowCurrentlyLive(g)).length;
    const guidesScheduled = guides.filter(
      (g) => g.publish_status === "scheduled" && !isRowCurrentlyLive(g)
    ).length;
    const guidesDraft = guides.filter((g) => g.publish_status === "draft").length;

    return {
      blogLive,
      blogScheduled,
      blogDraft,
      guidesLive,
      guidesScheduled,
      guidesDraft,
    };
  }, [posts, guides]);

  const nextScheduledBlogIso = useMemo(() => {
    const upcoming = posts
      .filter(
        (p) =>
          p.publish_status === "scheduled" &&
          !isRowCurrentlyLive(p) &&
          Boolean(p.scheduled_for)
      )
      .map((p) => p.scheduled_for as string)
      .filter((iso) => Number.isFinite(Date.parse(iso)))
      .sort((a, b) => Date.parse(a) - Date.parse(b));
    return upcoming[0] || null;
  }, [posts]);

  const filteredBlogPosts = useMemo(() => {
    const q = blogSearchQuery.trim().toLowerCase();
    return posts.filter((post) => {
      const liveNow = isRowCurrentlyLive(post);
      const isDraft = post.publish_status === "draft" || post.is_published === 0;
      const isSched = post.publish_status === "scheduled" && !liveNow && !isDraft;

      if (blogStatusFilter === "live" && !liveNow) return false;
      if (blogStatusFilter === "scheduled" && !isSched) return false;
      if (blogStatusFilter === "draft" && !isDraft) return false;

      if (!q) return true;
      return (
        post.title.toLowerCase().includes(q) ||
        post.slug.toLowerCase().includes(q) ||
        post.category.toLowerCase().includes(q)
      );
    });
  }, [posts, blogStatusFilter, blogSearchQuery]);

  const handleSelectPost = (postId: string) => {
    setSelectedId(postId);
    setBanner(null);
    if (postId === "new") {
      setForm(createEmptyForm());
    } else {
      const found = posts.find((p) => p.id === postId);
      setForm(mapPostToForm(found));
    }
  };

  const handleAddTag = () => {
    const clean = tagDraft.trim();
    if (!clean) return;
    if (!form.tags.includes(clean)) {
      setForm({ ...form, tags: [...form.tags, clean] });
    }
    setTagDraft("");
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);

    const isNew = !form.id;
    const cleanTakeaways = form.keyTakeaways
      .map((t) => t.trim())
      .filter(Boolean);
    const cleanFaqs = form.faqs
      .map((f) => ({ question: f.question.trim(), answer: f.answer.trim() }))
      .filter((f) => f.question && f.answer);
    const cleanSources = form.sources
      .map((s) => ({ label: s.label.trim(), url: s.url.trim() }))
      .filter((s) => s.label && s.url);

    const scheduledIso =
      form.publish_status === "scheduled" && form.scheduled_for_local
        ? new Date(form.scheduled_for_local).toISOString()
        : null;

    try {
      const res = await fetch("/api/admin/blog", {
        method: isNew ? "POST" : "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: isNew ? undefined : form.id,
          title: form.title,
          slug: form.slug,
          excerpt: form.excerpt,
          meta_title: form.meta_title,
          meta_description: form.meta_description,
          canonical_url: form.canonical_url || null,
          focus_keyword: form.focus_keyword,
          category: form.category,
          tags_json: JSON.stringify(form.tags),
          key_takeaways_json: JSON.stringify(cleanTakeaways),
          faq_json: JSON.stringify(cleanFaqs),
          sources_json: JSON.stringify(cleanSources),
          author_name: form.author_name,
          author_role: form.author_role,
          author_bio: form.author_bio,
          reviewer_name: form.reviewer_name,
          reviewer_role: form.reviewer_role,
          last_reviewed_at: form.last_reviewed_at
            ? new Date(form.last_reviewed_at).toISOString()
            : new Date().toISOString(),
          reading_time: Number(form.reading_time_min),
          reading_time_min: Number(form.reading_time_min),
          schema_type: form.schema_type,
          featured: form.featured,
          content: form.content,
          is_published: form.publish_status !== "draft",
          publish_status: form.publish_status,
          scheduled_for: scheduledIso,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to save article.",
        });
        return;
      }

      if (data.posts) {
        setPosts(data.posts);
      }
      setBanner({
        type: "success",
        text: isNew
          ? `Created article (${form.publish_status}).`
          : `Updated article (${form.publish_status}) and refreshed Schema.org @graph.`,
      });
      router.refresh();
    } catch {
      setBanner({ type: "error", text: "Network error saving article." });
    } finally {
      setSaving(false);
    }
  };

  const handlePublishPostNow = async (postId: string) => {
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/blog", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "publish_now", id: postId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.posts) {
        setPosts(data.posts);
        const updated = (data.posts as BlogPostRow[]).find(
          (p) => p.id === postId
        );
        if (updated && selectedId === postId) {
          setForm(mapPostToForm(updated));
        }
        setBanner({
          type: "success",
          text: "Published article immediately to /blog and /sitemap.xml.",
        });
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAutoDripBlogUnpublished = async () => {
    const targetIds = posts
      .filter((p) => !isRowCurrentlyLive(p))
      .map((p) => p.id);
    if (targetIds.length === 0) {
      setBanner({
        type: "error",
        text: "All blog articles are already live. Set an article to Draft or Scheduled first to batch-drip.",
      });
      return;
    }

    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/blog", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "auto_drip",
          ids: targetIds,
          start_date_iso: new Date(dripStartLocal).toISOString(),
          interval_days: dripIntervalDays,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.posts) {
        setPosts(data.posts);
        setBanner({
          type: "success",
          text: `Auto-drip scheduled ${targetIds.length} blog article(s) spaced every ${dripIntervalDays} day(s).`,
        });
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!form.id) return;
    setSaving(true);
    setBanner(null);

    try {
      const res = await fetch(
        `/api/admin/blog?id=${encodeURIComponent(form.id)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        if (data.posts) setPosts(data.posts);
        setSelectedId("new");
        setForm(createEmptyForm());
        setBanner({ type: "success", text: "Deleted article." });
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  };

  // Operational Guides Scheduling Handlers
  const getGuideEdit = (g: GuideRow) =>
    guideScheduleEdits[g.id] || {
      publish_status: g.publish_status || "published",
      scheduled_for_local: toDatetimeLocalValue(g.scheduled_for),
    };

  const handleSaveGuideSchedule = async (g: GuideRow) => {
    const edit = getGuideEdit(g);
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/guides", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_schedule",
          id: g.id,
          publish_status: edit.publish_status,
          scheduled_for:
            edit.publish_status === "scheduled"
              ? new Date(edit.scheduled_for_local).toISOString()
              : null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.guides) {
        setGuides(data.guides);
        setBanner({
          type: "success",
          text: `Updated publication schedule for "/guides/${g.slug}".`,
        });
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  };

  const handlePublishGuideNow = async (guideId: string) => {
    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/guides", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "publish_now", id: guideId }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.guides) {
        setGuides(data.guides);
        setBanner({
          type: "success",
          text: "Guide published live immediately.",
        });
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  };

  const handleAutoDripGuides = async () => {
    const idsToSchedule =
      selectedGuideIds.length > 0
        ? selectedGuideIds
        : guides.filter((g) => !isRowCurrentlyLive(g)).map((g) => g.id);

    if (idsToSchedule.length === 0) {
      setBanner({
        type: "error",
        text: "Select one or more guides (checkboxes) or set guides to Draft/Scheduled to run Auto-Drip.",
      });
      return;
    }

    setSaving(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/guides", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "auto_drip",
          ids: idsToSchedule,
          start_date_iso: new Date(dripStartLocal).toISOString(),
          interval_days: dripIntervalDays,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.guides) {
        setGuides(data.guides);
        setSelectedGuideIds([]);
        setBanner({
          type: "success",
          text: `Auto-drip scheduled ${idsToSchedule.length} guide(s) spaced every ${dripIntervalDays} day(s).`,
        });
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  };

  const wordCount = form.content
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;

  const metaTitleLen = settingsText(form.meta_title).length;
  const metaDescLen = settingsText(form.meta_description).length;

  return (
    <div className="space-y-6">
      {/* Top CMS Telemetry & Mode Bar */}
      <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <FileText
              className="w-5 h-5 text-emerald-400"
              aria-hidden="true"
            />
            <div>
              <h2 className="text-lg font-bold text-white">
                Editorial Blog, Operational Guides &amp; Auto-Drip Scheduler
              </h2>
              <p className="text-xs text-slate-400">
                Anti-scaled-content-abuse publication engine: drafts and future-scheduled items return HTTP 404 and stay out of sitemaps &amp; LLM feeds until their UTC release timestamp.
              </p>
            </div>
          </div>

          <div
            role="group"
            aria-label="Content Management Surface"
            className="inline-flex p-1 rounded-xl bg-carbon-950 border border-slate-800"
          >
            <button
              type="button"
              aria-pressed={cmsMode === "blog"}
              onClick={() => setCmsMode("blog")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                cmsMode === "blog"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-slate-400 hover:text-white border border-transparent"
              }`}
            >
              Research Blog ({posts.length})
            </button>
            <button
              type="button"
              aria-pressed={cmsMode === "guides"}
              onClick={() => setCmsMode("guides")}
              className={`px-3.5 py-2 rounded-lg text-xs font-bold transition-colors ${
                cmsMode === "guides"
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-slate-400 hover:text-white border border-transparent"
              }`}
            >
              Operational /guides ({guides.length})
            </button>
          </div>
        </div>

        {/* Live vs Scheduled vs Draft Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 pt-2 border-t border-slate-800/80 text-xs">
          <div className="p-3 rounded-xl bg-carbon-950 border border-slate-800">
            <div className="text-slate-400">Blog Live</div>
            <div className="text-lg font-extrabold font-mono text-emerald-400">
              {counts.blogLive}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-carbon-950 border border-slate-800">
            <div className="text-slate-400">Blog Scheduled</div>
            <div className="text-lg font-extrabold font-mono text-sky-300">
              {counts.blogScheduled}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-carbon-950 border border-slate-800">
            <div className="text-slate-400">Blog Drafts</div>
            <div className="text-lg font-extrabold font-mono text-amber-300">
              {counts.blogDraft}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-carbon-950 border border-slate-800">
            <div className="text-slate-400">Guides Live</div>
            <div className="text-lg font-extrabold font-mono text-emerald-400">
              {counts.guidesLive}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-carbon-950 border border-slate-800">
            <div className="text-slate-400">Guides Scheduled</div>
            <div className="text-lg font-extrabold font-mono text-sky-300">
              {counts.guidesScheduled}
            </div>
          </div>
          <div className="p-3 rounded-xl bg-carbon-950 border border-slate-800">
            <div className="text-slate-400">Guides Drafts</div>
            <div className="text-lg font-extrabold font-mono text-amber-300">
              {counts.guidesDraft}
            </div>
          </div>
        </div>

        {/* Shared Auto-Drip Batch Cadence Controls */}
        <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 flex flex-wrap items-end justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-300">
              <CalendarClock className="w-4 h-4" aria-hidden="true" />
              <span>1-Click Auto-Drip Cadence Utility</span>
            </div>
            <p className="text-[11px] text-slate-400">
              Space unpublished or selected items automatically at natural multi-day editorial intervals.
            </p>
          </div>

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label
                htmlFor="drip-start-dt"
                className="block text-[11px] text-slate-400 mb-1"
              >
                First Release (UTC)
              </label>
              <input
                id="drip-start-dt"
                type="datetime-local"
                value={dripStartLocal}
                onChange={(e) => setDripStartLocal(e.target.value)}
                className="px-3 py-1.5 rounded-lg bg-carbon-900 border border-slate-700 text-xs font-mono text-white"
              />
            </div>

            <div>
              <label
                htmlFor="drip-interval-days"
                className="block text-[11px] text-slate-400 mb-1"
              >
                Spacing (Days)
              </label>
              <input
                id="drip-interval-days"
                type="number"
                min={1}
                max={30}
                value={dripIntervalDays}
                onChange={(e) =>
                  setDripIntervalDays(Math.max(1, Number(e.target.value) || 3))
                }
                className="w-20 px-3 py-1.5 rounded-lg bg-carbon-900 border border-slate-700 text-xs font-mono text-white"
              />
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={
                cmsMode === "blog"
                  ? handleAutoDripBlogUnpublished
                  : handleAutoDripGuides
              }
              className="px-4 py-2 rounded-xl text-xs font-bold bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition-colors"
            >
              {cmsMode === "blog"
                ? "Auto-Drip Unpublished Blog Posts"
                : `Auto-Drip ${
                    selectedGuideIds.length > 0
                      ? `${selectedGuideIds.length} Selected`
                      : "Unpublished"
                  } Guides`}
            </button>
          </div>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          aria-live="polite"
          className={`p-3.5 rounded-xl border text-xs ${
            banner.type === "success"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* MODE B: OPERATIONAL GUIDES SCHEDULE MANAGER */}
      {cmsMode === "guides" ? (
        <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BookOpen
                className="w-4 h-4 text-emerald-400"
                aria-hidden="true"
              />
              <h3 className="text-base font-bold text-white">
                Operational Playbooks Registry (/guides)
              </h3>
            </div>
            <a
              href="/guides"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:underline"
            >
              Open /guides Hub <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          <div
            tabIndex={0}
            role="region"
            aria-label="Operational Guides Schedule Table"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Select &amp; Guide</th>
                  <th>Track / Level</th>
                  <th>Visibility</th>
                  <th>Schedule Controls</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {guides.map((g) => {
                  const edit = getGuideEdit(g);
                  const liveNow = isRowCurrentlyLive(g);
                  const checked = selectedGuideIds.includes(g.id);

                  return (
                    <tr key={g.id}>
                      <th scope="row">
                        <label className="flex items-start gap-2.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              setSelectedGuideIds((prev) =>
                                e.target.checked
                                  ? [...prev, g.id]
                                  : prev.filter((id) => id !== g.id)
                              );
                            }}
                            className="mt-1 w-4 h-4 accent-emerald-500 shrink-0"
                          />
                          <div>
                            <div className="text-xs font-bold text-white">
                              {g.title}
                            </div>
                            <div className="text-[11px] font-mono text-slate-400">
                              /guides/{g.slug}
                            </div>
                          </div>
                        </label>
                      </th>
                      <td data-label="Track" className="text-xs">
                        <div className="font-semibold text-emerald-300 capitalize">
                          {g.learning_track} #{g.track_order}
                        </div>
                        <div className="text-[11px] text-slate-400 capitalize">
                          {g.difficulty_level} · {g.estimated_minutes} min
                        </div>
                      </td>
                      <td data-label="Visibility" className="text-xs">
                        {liveNow ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-semibold">
                            <CheckCircle2
                              className="w-3 h-3"
                              aria-hidden="true"
                            />
                            Live
                          </span>
                        ) : g.publish_status === "scheduled" ? (
                          <div className="space-y-0.5">
                            <span className="inline-block px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 font-semibold">
                              Scheduled
                            </span>
                            {g.scheduled_for && (
                              <div className="text-[10px] font-mono text-slate-400">
                                {g.scheduled_for.slice(0, 16).replace("T", " ")}{" "}
                                UTC
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="inline-block px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-semibold">
                            Draft
                          </span>
                        )}
                      </td>
                      <td data-label="Schedule">
                        <div className="flex flex-wrap items-center gap-2">
                          <select
                            aria-label={`Publish status for ${g.title}`}
                            value={edit.publish_status}
                            onChange={(e) =>
                              setGuideScheduleEdits((prev) => ({
                                ...prev,
                                [g.id]: {
                                  ...edit,
                                  publish_status: e.target.value as
                                    | "published"
                                    | "scheduled"
                                    | "draft",
                                },
                              }))
                            }
                            className="px-2.5 py-1.5 rounded-lg bg-carbon-950 border border-slate-700 text-xs text-white"
                          >
                            <option value="published">Published</option>
                            <option value="scheduled">Scheduled</option>
                            <option value="draft">Draft</option>
                          </select>

                          {edit.publish_status === "scheduled" && (
                            <input
                              type="datetime-local"
                              aria-label={`Scheduled timestamp for ${g.title}`}
                              value={edit.scheduled_for_local}
                              onChange={(e) =>
                                setGuideScheduleEdits((prev) => ({
                                  ...prev,
                                  [g.id]: {
                                    ...edit,
                                    scheduled_for_local: e.target.value,
                                  },
                                }))
                              }
                              className="px-2 py-1.5 rounded-lg bg-carbon-950 border border-slate-700 text-[11px] font-mono text-white"
                            />
                          )}
                        </div>
                      </td>
                      <td data-label="Actions">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleSaveGuideSchedule(g)}
                            className="px-2.5 py-1.5 rounded-lg bg-carbon-950 border border-slate-700 hover:border-emerald-500 text-xs font-semibold text-white"
                          >
                            Save
                          </button>
                          {!liveNow && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handlePublishGuideNow(g.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400 text-xs font-bold"
                            >
                              <Play className="w-3 h-3" aria-hidden="true" />
                              Publish Now
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        /* MODE A: RESEARCH BLOG ARTICLES EDITOR + SCHEDULE */
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {nextScheduledBlogIso ? (
              <div className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-sky-950/35 border border-sky-500/35 text-xs text-sky-200">
                <CalendarClock className="w-3.5 h-3.5 text-sky-400 shrink-0" aria-hidden="true" />
                <span>
                  <strong className="font-semibold text-white">
                    {resolvedLabels.nextReleaseLabel}:
                  </strong>{" "}
                  <span className="font-mono text-sky-300">
                    {nextScheduledBlogIso.slice(0, 16).replace("T", " ")} UTC
                  </span>{" "}
                  &middot; {counts.blogScheduled} {resolvedLabels.statusScheduled}
                </span>
              </div>
            ) : (
              <div />
            )}

            <button
              type="button"
              onClick={() => handleSelectPost("new")}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
            >
              <Plus className="w-4 h-4" aria-hidden="true" />
              New Research Article
            </button>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Sidebar List + Status Filter Pills + Queue Search */}
            <div className="lg:col-span-4 space-y-3">
              <div className="p-3.5 rounded-xl bg-carbon-900 border border-slate-800 space-y-3">
                <div
                  role="group"
                  aria-label={resolvedLabels.filterAriaLabel}
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      {
                        id: "all",
                        label: `${resolvedLabels.statusAll} (${posts.length})`,
                      },
                      {
                        id: "live",
                        label: `${resolvedLabels.statusLive} (${counts.blogLive})`,
                      },
                      {
                        id: "scheduled",
                        label: `${resolvedLabels.statusScheduled} (${counts.blogScheduled})`,
                      },
                      {
                        id: "draft",
                        label: `${resolvedLabels.statusDraft} (${counts.blogDraft})`,
                      },
                    ] as const
                  ).map((pill) => {
                    const active = blogStatusFilter === pill.id;
                    return (
                      <button
                        key={pill.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setBlogStatusFilter(pill.id)}
                        className={`px-2.5 py-1.5 min-h-[30px] rounded-lg text-[11px] font-bold border transition-colors ${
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

                <div className="relative">
                  <Search
                    className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <label htmlFor="admin-blog-queue-search" className="sr-only">
                    {resolvedLabels.searchArticlesPlaceholder}
                  </label>
                  <input
                    id="admin-blog-queue-search"
                    type="search"
                    value={blogSearchQuery}
                    onChange={(e) => setBlogSearchQuery(e.target.value)}
                    placeholder={resolvedLabels.searchArticlesPlaceholder}
                    className="w-full pl-8 pr-8 py-1.5 min-h-[34px] rounded-lg bg-carbon-950 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                  />
                  {blogSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setBlogSearchQuery("")}
                      aria-label="Clear article filter"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
                    >
                      <X className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              <div className="space-y-2.5 max-h-[820px] overflow-y-auto pr-1">
                {filteredBlogPosts.length === 0 ? (
                  <div className="p-5 rounded-xl bg-carbon-900 border border-slate-800 text-center text-xs text-slate-400">
                    {resolvedLabels.noFilteredArticles}
                  </div>
                ) : (
                  filteredBlogPosts.map((post) => {
                    const liveNow = isRowCurrentlyLive(post);
                    return (
                      <div
                        key={post.id}
                        className={`p-4 rounded-xl border transition-colors space-y-2 ${
                          selectedId === post.id
                            ? "bg-emerald-500/15 border-emerald-500/50 text-white"
                            : "bg-carbon-900 border-slate-800 text-slate-300 hover:border-slate-700"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectPost(post.id)}
                          className="w-full text-left"
                        >
                          <div className="flex items-center justify-between text-[11px] mb-1">
                            <span className="text-emerald-300 font-semibold">
                              {post.category}
                            </span>
                            <div className="flex items-center gap-1.5">
                              {post.featured === 1 && (
                                <span className="inline-flex items-center gap-0.5 text-amber-300 font-semibold">
                                  <Star className="w-3 h-3" aria-hidden="true" />
                                  Featured
                                </span>
                              )}
                              <span
                                className={
                                  liveNow
                                    ? "text-emerald-400 font-semibold"
                                    : post.publish_status === "scheduled"
                                      ? "text-sky-300 font-semibold"
                                      : "text-amber-300 font-semibold"
                                }
                              >
                                {liveNow
                                  ? resolvedLabels.statusLive
                                  : post.publish_status === "scheduled"
                                    ? resolvedLabels.statusScheduled
                                    : resolvedLabels.statusDraft}
                              </span>
                            </div>
                          </div>
                          <div className="text-xs font-bold leading-snug line-clamp-2">
                            {post.title}
                          </div>
                          <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 mt-1.5">
                            <span className="truncate">/blog/{post.slug}</span>
                            <span>{post.schema_type || "TechArticle"}</span>
                          </div>
                        </button>

                        {!liveNow && (
                          <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between text-[11px]">
                            <span className="font-mono text-slate-400">
                              {post.scheduled_for
                                ? `Due ${post.scheduled_for.slice(0, 16).replace("T", " ")}`
                                : "Unpublished Draft"}
                            </span>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handlePublishPostNow(post.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-400"
                            >
                              {resolvedLabels.publishNowBtn}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Rich Article Editor */}
            <form
              onSubmit={handleSave}
              className="lg:col-span-8 p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-800">
                <h3 className="text-base font-bold text-white">
                  {form.id ? "Edit Research Article" : "Create Research Article"}
                </h3>
                {form.id && isRowCurrentlyLive(posts.find((p) => p.id === form.id) || form) && (
                  <a
                    href={`/blog/${form.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:underline"
                  >
                    Open Live Article <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              {/* Core Identity & Taxonomy */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">
                    Article Title (H1) *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.title}
                    onChange={(e) => setForm({ ...form, title: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    URL Slug (lowercase-hyphens) *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.slug}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        slug: e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9-]/g, "-"),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-300"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Category *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.category}
                    onChange={(e) =>
                      setForm({ ...form, category: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Schema.org Primary Type *
                  </label>
                  <select
                    value={form.schema_type}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        schema_type: e.target.value as
                          | "TechArticle"
                          | "Article"
                          | "HowTo",
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                  >
                    <option value="TechArticle">
                      TechArticle (Engineering &amp; Docs)
                    </option>
                    <option value="Article">
                      Article (Industry &amp; Strategy)
                    </option>
                    <option value="HowTo">
                      HowTo (Step-by-Step Implementation)
                    </option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Focus Keyword *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.focus_keyword}
                    onChange={(e) =>
                      setForm({ ...form, focus_keyword: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs text-slate-400 mb-1">
                    Executive Excerpt / Summary *
                  </label>
                  <textarea
                    rows={2}
                    value={form.excerpt}
                    onChange={(e) =>
                      setForm({ ...form, excerpt: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-slate-200"
                  />
                </div>

                {/* Tags Builder */}
                <div className="sm:col-span-2 space-y-2">
                  <label className="block text-xs text-slate-400">
                    Topical Entity Tags
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {form.tags.map((tag, idx) => (
                      <span
                        key={`${tag}-${idx}`}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-carbon-950 border border-slate-800 text-[11px] text-emerald-300"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() =>
                            setForm({
                              ...form,
                              tags: form.tags.filter((_, i) => i !== idx),
                            })
                          }
                          className="text-slate-500 hover:text-rose-400"
                          aria-label={`Remove tag ${tag}`}
                        >
                          &times;
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={tagDraft}
                      onChange={(e) => setTagDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          handleAddTag();
                        }
                      }}
                      placeholder="Add entity tag (e.g. Base Mainnet, ERC-20)..."
                      className="flex-1 px-3 py-1.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={handleAddTag}
                      className="px-3 py-1.5 rounded-xl bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-xs font-semibold text-slate-200"
                    >
                      Add Tag
                    </button>
                  </div>
                </div>
              </div>

              {/* SEO Metadata & Live Google SERP Preview */}
              <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                  <Search className="w-3.5 h-3.5" />
                  <span>SEO Metadata &amp; Live Google SERP Snippet Preview</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-400">Meta Title *</span>
                      <span
                        className={`font-mono text-[11px] ${
                          metaTitleLen > 65
                            ? "text-amber-300"
                            : "text-emerald-400"
                        }`}
                      >
                        {metaTitleLen} / 60 chars recommended
                      </span>
                    </div>
                    <input
                      type="text"
                      required
                      value={form.meta_title}
                      onChange={(e) =>
                        setForm({ ...form, meta_title: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs text-white"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-slate-400">Meta Description *</span>
                      <span
                        className={`font-mono text-[11px] ${
                          metaDescLen > 165
                            ? "text-amber-300"
                            : "text-emerald-400"
                        }`}
                      >
                        {metaDescLen} / 160 chars recommended
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      required
                      value={form.meta_description}
                      onChange={(e) =>
                        setForm({ ...form, meta_description: e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs text-white"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-[#10141d] border border-slate-800 space-y-1">
                  <div className="text-[11px] text-slate-400 font-mono">
                    payvify.io &rsaquo; blog &rsaquo;{" "}
                    {form.slug || "article-slug"}
                  </div>
                  <div className="text-sm font-semibold text-sky-400 truncate">
                    {settingsText(form.meta_title || form.title || "Untitled Research Guide")}
                  </div>
                  <div className="text-xs text-slate-300 line-clamp-2 leading-relaxed">
                    {settingsText(form.meta_description ||
                      "Enter a clear, answer-first meta description...")}
                  </div>
                </div>
              </div>

              {/* E-E-A-T Author & Technical Reviewer */}
              <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-4">
                <div className="text-xs font-bold text-white">
                  YMYL &amp; E-E-A-T Authorship and Dual Technical Review
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Author Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.author_name}
                      onChange={(e) =>
                        setForm({ ...form, author_name: e.target.value })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-carbon-900 border border-slate-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Author Role *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.author_role}
                      onChange={(e) =>
                        setForm({ ...form, author_role: e.target.value })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-carbon-900 border border-slate-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Technical Reviewer Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={form.reviewer_name}
                      onChange={(e) =>
                        setForm({ ...form, reviewer_name: e.target.value })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-carbon-900 border border-slate-800 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Reading Time (Minutes) *
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      required
                      value={form.reading_time_min}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          reading_time_min: Number(e.target.value),
                        })
                      }
                      className="w-full px-3 py-1.5 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
                    />
                  </div>
                </div>
              </div>

              {/* Markdown Body */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs text-slate-400">
                    Markdown / Technical Article Body *
                  </label>
                  <span
                    className={`text-[11px] font-mono ${
                      wordCount >= 1100 ? "text-emerald-400" : "text-amber-300"
                    }`}
                  >
                    {wordCount.toLocaleString("en-US")} words
                  </span>
                </div>
                <textarea
                  rows={14}
                  required
                  value={form.content}
                  onChange={(e) => setForm({ ...form, content: e.target.value })}
                  aria-describedby="blog-body-settings-hint"
                  className="w-full p-3.5 rounded-xl bg-carbon-950 border border-slate-800 font-mono text-xs text-slate-200 leading-relaxed"
                />
                <p id="blog-body-settings-hint" className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
                  Settings tokens show the current values from the super admin settings on the published page, in any
                  text field of the article: <code className="font-mono text-slate-300">{"{{fee_percent}}"}</code> the platform fee, <code className="font-mono text-slate-300">{"{{net_percent}}"}</code> what the merchant
                  receives, <code className="font-mono text-slate-300">{"{{fee_limit}}"}</code> the platform fee balance limit and <code className="font-mono text-slate-300">{"{{fee_limit_sales}}"}</code> the sales
                  that reach it, <code className="font-mono text-slate-300">{"{{invoice_expiry}}"}</code> the invoice window, <code className="font-mono text-slate-300">{"{{min_invoice}}"}</code> and <code className="font-mono text-slate-300">{"{{max_invoice}}"}</code> the
                  invoice limits, <code className="font-mono text-slate-300">{"{{wl_surcharge}}"}</code> and <code className="font-mono text-slate-300">{"{{wl_free_threshold}}"}</code> the white-label surcharge and the
                  volume after which it is free, <code className="font-mono text-slate-300">{"{{affiliate_share}}"}</code> and <code className="font-mono text-slate-300">{"{{affiliate_min_payout}}"}</code> the affiliate
                  share and minimum payout, <code className="font-mono text-slate-300">{"{{network_count}}"}</code>, <code className="font-mono text-slate-300">{"{{coin_count}}"}</code> and <code className="font-mono text-slate-300">{"{{rail_count}}"}</code> the
                  networks, coins and network and coin pairs switched on, and <code className="font-mono text-slate-300">{"{{confirmations:bitcoin}}"}</code> the
                  confirmations a network waits for (any network name after the colon). Add <code className="font-mono text-slate-300">,dp2</code> before the
                  closing braces for two decimals, as in <code className="font-mono text-slate-300">{"{{fee_percent,dp2}}"}</code>. Write the tokens with no
                  spaces inside the braces.
                </p>
              </div>

              {/* Publish Status, Schedule & Save Controls */}
              <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 flex flex-wrap items-end justify-between gap-4">
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Publication Status
                    </label>
                    <select
                      value={form.publish_status}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          publish_status: e.target.value as
                            | "published"
                            | "scheduled"
                            | "draft",
                        })
                      }
                      className="px-3 py-2 rounded-lg bg-carbon-900 border border-slate-700 text-xs font-semibold text-white"
                    >
                      <option value="published">Published Immediately</option>
                      <option value="scheduled">Scheduled (Auto-Drip UTC)</option>
                      <option value="draft">Draft (Hidden / 404)</option>
                    </select>
                  </div>

                  {form.publish_status === "scheduled" && (
                    <div>
                      <label className="block text-[11px] text-slate-400 mb-1">
                        Scheduled Release (UTC)
                      </label>
                      <input
                        type="datetime-local"
                        value={form.scheduled_for_local}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            scheduled_for_local: e.target.value,
                          })
                        }
                        className="px-3 py-2 rounded-lg bg-carbon-900 border border-slate-700 text-xs font-mono text-sky-300"
                      />
                    </div>
                  )}

                  <label className="inline-flex items-center gap-2 pb-2 text-xs font-semibold text-amber-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.featured}
                      onChange={(e) =>
                        setForm({ ...form, featured: e.target.checked })
                      }
                      className="w-4 h-4 accent-amber-400"
                    />
                    <span>Featured Spotlight</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  {form.id && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleDelete}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold bg-rose-950/50 hover:bg-rose-900/60 border border-rose-500/40 text-rose-200"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Delete
                    </button>
                  )}
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? "Saving..." : "Save Article"}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
