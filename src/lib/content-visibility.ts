import type { BlogPostRow, GuideRow } from "./db";

export type PublishStatus = "published" | "scheduled" | "draft";

export interface SchedulableContentLike {
  publish_status?: string | null;
  scheduled_for?: string | null;
  is_published?: number | null;
}

/**
 * Evaluates whether a blog post or operational guide is publicly live right now.
 *
 * Rules:
 * 1. `publish_status === 'published'` (and legacy `is_published` is not explicitly 0) -> LIVE
 * 2. `publish_status === 'scheduled'` AND `scheduled_for` is a valid ISO timestamp `<= now` -> LIVE
 * 3. `publish_status === 'draft'` OR future `scheduled_for > now` -> HIDDEN (404 / omitted from sitemaps & LLMs)
 */
export function isContentLive(
  row: SchedulableContentLike | null | undefined,
  nowDate: Date = new Date()
): boolean {
  if (!row) return false;

  const status = (row.publish_status || "published").trim().toLowerCase();

  if (status === "draft") {
    return false;
  }

  if (status === "scheduled") {
    if (!row.scheduled_for || !row.scheduled_for.trim()) {
      return false;
    }
    const scheduledMs = Date.parse(row.scheduled_for);
    if (!Number.isFinite(scheduledMs)) {
      return false;
    }
    return scheduledMs <= nowDate.getTime();
  }

  if (status === "published") {
    if (typeof row.is_published === "number" && row.is_published === 0) {
      return false;
    }
    return true;
  }

  return false;
}

/**
 * Builds a parameterized PostgreSQL `WHERE` predicate for live content queries.
 * Always pair with `filterLiveContent()` in TypeScript so non-UTC or varying ISO offsets
 * in `scheduled_for` are evaluated identically to `Date.parse()`.
 */
export function buildLiveContentWhereClause(
  tableAlias?: string,
  paramIndex = 1
): {
  clause: string;
  nowIso: string;
} {
  const prefix = tableAlias ? `${tableAlias}.` : "";
  const nowIso = new Date().toISOString();
  const clause = `(${prefix}publish_status = 'published' OR (${prefix}publish_status = 'scheduled' AND ${prefix}scheduled_for IS NOT NULL AND ${prefix}scheduled_for <= $${paramIndex}))`;
  return { clause, nowIso };
}

export function filterLiveBlogPosts<T extends Partial<BlogPostRow>>(
  rows: T[],
  nowDate: Date = new Date()
): T[] {
  return rows.filter((r) => isContentLive(r, nowDate));
}

export function filterLiveGuides<T extends Partial<GuideRow>>(
  rows: T[],
  nowDate: Date = new Date()
): T[] {
  return rows.filter((r) => isContentLive(r, nowDate));
}
