/**
 * Settings tokens in stored content: the articles, the guides, the header
 * banner and the blog sidebar ad state admin settings ({{fee_percent}},
 * {{invoice_expiry}}, {{network_count}}... see settings-text.ts), and every
 * page that shows them replaces the tokens with the current values. Rows stored before the seed and
 * calendar modules were written with tokens still hold the literal figures;
 * this module plans the change that turns them into tokens. Pure: no database
 * access. db.ts (applyContentSettingsTokens, behind CONTENT_CORRECTIONS_MARKER_KEY)
 * writes the plan, and scripts/content-settings-dry-run.ts prints it.
 *
 * For every visitor-facing column of a stored row:
 *   (a) when a seed or calendar module defines the row, the candidate is the
 *       module's value stored exactly the way the bootstrap stores it (JSON
 *       columns serialised as seed.ts and db.ts do, then the correction rules
 *       and the search title and description changes applied). When the
 *       candidate reads exactly like the stored value at the WRITTEN settings,
 *       the candidate is stored;
 *   (b) otherwise (edited in the admin, or not from a module) the literal
 *       figures of the stored value become tokens (tokenizeSettingsLiterals),
 *       which converts only what reads back exactly. Of the ad slots only the
 *       header banner gets (b); the blog sidebar changes only through (a).
 * Either way the column reads exactly as before at the WRITTEN settings, so a
 * page shows the same words until a setting changes. A JSON column changes
 * only while it is written the way the site writes JSON, and stays valid.
 * Running the plan again on its own result changes nothing.
 */

import { correctContentRow } from "./content-corrections";
import { CONTENT_SEO_METADATA_CHANGES } from "./content-seo-metadata";
import { VERTICAL_ARTICLES, VERTICAL_GUIDES } from "./content-verticals";
import { DEFAULT_AD_SLOTS } from "./seed-ad-slots";
import { SEED_ARTICLES_PART_1, type SeedBlogArticle } from "./seed-articles-part1";
import { SEED_ARTICLES_PART_2 } from "./seed-articles-part2";
import { SEED_BLOG_LOT_1 } from "./seed-blog-lot1";
import type { SeedBlogLot1Article } from "./seed-blog-lot1-part1";
import { SEED_BLOG_LOT_2 } from "./seed-blog-lot2";
import { SEED_BLOG_LOT_3 } from "./seed-blog-lot3";
import { BLOG_ENRICHMENT_BY_SLUG } from "./seed-enrichment";
import { SEED_GUIDES_TRACK_1, type SeedGuideDefinition } from "./seed-guides-track1";
import { SEED_GUIDES_TRACK_2 } from "./seed-guides-track2";
import { SEED_GUIDES_TRACK_3 } from "./seed-guides-track3";
import { SEED_GUIDES_TRACK_4 } from "./seed-guides-track4";
import { WRITTEN_SETTINGS_TEXT_VALUES, applySettingsText, findSettingsTokens } from "./settings-text";
import { tokenizeSettingsLiterals } from "./settings-text-tokenize";

/**
 * The tokenizer's time grows with the square of a line's length (a 37,000
 * character line takes seconds and more runs out of memory), so (b) leaves a
 * text with a longer line as it is, with a note. The longest line in the
 * site's own articles is a few thousand characters.
 */
export const SETTINGS_TOKEN_MAX_LINE = 10_000;

function hasLongLine(text: string): boolean {
  if (text.length <= SETTINGS_TOKEN_MAX_LINE) return false;
  let start = 0;
  while (start < text.length) {
    let end = text.indexOf("\n", start);
    if (end < 0) end = text.length;
    if (end - start > SETTINGS_TOKEN_MAX_LINE) return true;
    start = end + 1;
  }
  return false;
}

/** How many settings tokens of each name a text holds. */
function tokenNameCounts(text: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const token of findSettingsTokens(text)) {
    const name = /^\{\{([a-z][a-z0-9_]*)/.exec(token)?.[1] ?? token;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

/**
 * A settings token of the stored text that the new text no longer has (a
 * stored {{fee_limit}} where the module keeps "$5"), or null. Writing such a
 * text would freeze a figure the stored text already follows the admin with.
 */
export function droppedSettingsToken(stored: string, updated: string): string | null {
  if (!stored.includes("{{")) return null;
  const after = tokenNameCounts(updated);
  for (const [name, n] of tokenNameCounts(stored)) {
    if ((after.get(name) ?? 0) < n) return name;
  }
  return null;
}

export type SettingsTokenTable = "blog_posts" | "guides" | "ad_slots";

/** The tables the step goes through, in order. */
export const SETTINGS_TOKEN_TABLES: readonly SettingsTokenTable[] = ["blog_posts", "guides", "ad_slots"];

/** The column that identifies a row of each table. */
export const SETTINGS_TOKEN_KEY_COLUMN: Readonly<Record<SettingsTokenTable, string>> = {
  blog_posts: "id",
  guides: "id",
  ad_slots: "slot_key",
};

/**
 * The columns a visitor, a crawler or a screen reader sees. Left out on
 * purpose: ids, slugs, URLs and citations (sources_json), dates, numbers and
 * enumerations, and the category, which also works as a filter in links.
 */
export const SETTINGS_TOKEN_COLUMNS: Readonly<Record<SettingsTokenTable, readonly string[]>> = {
  blog_posts: [
    "title",
    "excerpt",
    "meta_title",
    "meta_description",
    "focus_keyword",
    "tags_json",
    "key_takeaways_json",
    "faq_json",
    "author_name",
    "author_role",
    "author_bio",
    "reviewer_name",
    "reviewer_role",
    "content",
  ],
  guides: [
    "title",
    "subtitle",
    "meta_title",
    "meta_description",
    "prerequisites_json",
    "key_takeaways_json",
    "intro_markdown",
    "steps_json",
    "deep_dive_markdown",
    "faq_json",
    "related_links_json",
    "author_name",
    "author_role",
    "reviewer_name",
    "reviewer_role",
  ],
  ad_slots: ["html_code"],
};

/**
 * The ad slots the step covers: the header banner states the coin and network
 * counts and the fee, the blog sidebar the fee ("0.5% Processing"), and the
 * footer banner gets its seeded text corrected (AD_SLOT_TEXT_FIXES).
 */
export const SETTINGS_TOKEN_AD_SLOTS: readonly string[] = ["header_banner", "blog_sidebar", "footer_banner"];

/**
 * Seeded ad slot text that was wrong, replaced in a stored slot that is
 * otherwise as seeded (a slot the admin rewrote is left alone; the original is
 * backed up like every change of this step). The footer banner, shown on every
 * page, offered a "Base Sepolia sandbox": payvify.io has no test network.
 */
export const AD_SLOT_TEXT_FIXES: Readonly<Record<string, ReadonlyArray<readonly [string, string]>>> = {
  footer_banner: [
    [
      "REST API, HMAC-SHA256 webhooks, Base Sepolia sandbox, and open-source Solidity router included.",
      "REST API, HMAC-SHA256 webhooks, and open-source Solidity router included.",
    ],
  ],
};

function fixStaleAdSlotText(slotKey: string, text: string): string {
  let out = text;
  for (const [from, to] of AD_SLOT_TEXT_FIXES[slotKey] ?? []) out = out.split(from).join(to);
  return out;
}

/**
 * The slots whose stored text is tokenized (b) when it no longer reads like
 * the seeded one. Any other slot changes only to its seeded text (a): an ad
 * the admin wrote may quote another company's rates.
 */
export const SETTINGS_TOKEN_TOKENIZED_AD_SLOTS: readonly string[] = ["header_banner"];

/** Keys inside JSON columns whose strings are links, not text. */
const JSON_KEYS_NOT_TEXT = new Set(["href", "url", "slug", "id", "path"]);

/** The SELECT that reads the rows of one table for the plan (fixed names only). */
export function selectSettingsTokenRows(table: SettingsTokenTable): { sql: string; params: unknown[] } {
  const key = SETTINGS_TOKEN_KEY_COLUMN[table];
  const columns = [key, ...SETTINGS_TOKEN_COLUMNS[table]].join(", ");
  if (table === "ad_slots") {
    return { sql: `SELECT ${columns} FROM ad_slots WHERE slot_key = ANY($1::text[]) ORDER BY slot_key`, params: [[...SETTINGS_TOKEN_AD_SLOTS]] };
  }
  return { sql: `SELECT ${columns} FROM ${table} ORDER BY ${key}`, params: [] };
}

// ---------------------------------------------------------------------------
// The module rows, stored the way the bootstrap stores them

type ColumnValues = Record<string, string>;

/** seed.ts, step 5: the base articles with their enrichment. */
function baseArticleColumns(article: SeedBlogArticle): ColumnValues {
  const enrich = BLOG_ENRICHMENT_BY_SLUG[article.slug];
  return {
    title: article.title,
    excerpt: enrich?.excerpt || article.meta_description,
    meta_title: article.meta_title,
    meta_description: article.meta_description,
    focus_keyword: article.focus_keyword,
    tags_json: JSON.stringify(enrich?.tags || []),
    key_takeaways_json: JSON.stringify(enrich?.keyTakeaways || []),
    faq_json: article.faq_json,
    author_name: article.author_name,
    author_role: article.author_role,
    author_bio: enrich?.authorBio || article.author_role,
    reviewer_name: article.reviewer_name.split(",")[0].trim(),
    reviewer_role:
      enrich?.reviewerRole || article.reviewer_name.split(",").slice(1).join(",").trim() || "Technical Reviewer",
    content: article.content,
  };
}

/** seed.ts, step 5B, and db.ts applyContentVerticals: the later articles. */
function articleColumns(item: Pick<
  SeedBlogLot1Article,
  | "title"
  | "excerpt"
  | "meta_title"
  | "meta_description"
  | "focus_keyword"
  | "tags"
  | "key_takeaways"
  | "faqs"
  | "author_name"
  | "author_role"
  | "author_bio"
  | "reviewer_name"
  | "reviewer_role"
  | "content"
>): ColumnValues {
  return {
    title: item.title,
    excerpt: item.excerpt,
    meta_title: item.meta_title,
    meta_description: item.meta_description,
    focus_keyword: item.focus_keyword,
    tags_json: JSON.stringify(item.tags),
    key_takeaways_json: JSON.stringify(item.key_takeaways),
    faq_json: JSON.stringify(item.faqs),
    author_name: item.author_name,
    author_role: item.author_role,
    author_bio: item.author_bio,
    reviewer_name: item.reviewer_name,
    reviewer_role: item.reviewer_role,
    content: item.content,
  };
}

/** seed.ts, step 6, and db.ts applyContentVerticals: the guides. */
function guideColumns(g: Omit<SeedGuideDefinition, "id" | "last_reviewed_at">): ColumnValues {
  return {
    title: g.title,
    subtitle: g.subtitle,
    meta_title: g.meta_title,
    meta_description: g.meta_description,
    prerequisites_json: JSON.stringify(g.prerequisites),
    key_takeaways_json: JSON.stringify(g.key_takeaways),
    intro_markdown: g.intro_markdown,
    steps_json: JSON.stringify(g.steps),
    deep_dive_markdown: g.deep_dive_markdown,
    faq_json: JSON.stringify(g.faqs),
    related_links_json: JSON.stringify(g.related_links),
    author_name: g.author_name,
    author_role: g.author_role,
    reviewer_name: g.reviewer_name,
    reviewer_role: g.reviewer_role,
  };
}

/** True when two texts read the same at the WRITTEN settings. */
export function readsTheSame(a: string, b: string): boolean {
  return a === b || applySettingsText(a, WRITTEN_SETTINGS_TEXT_VALUES) === applySettingsText(b, WRITTEN_SETTINGS_TEXT_VALUES);
}

/**
 * The bootstrap's later steps on a module row: the correction rules
 * (content-corrections.ts), then the search title and description changes
 * (content-seo-metadata.ts), each matched as the text reads at the WRITTEN
 * settings, as db.ts matches them.
 */
function storedForm(table: "blog_posts" | "guides", id: string, slug: string, values: ColumnValues): ColumnValues {
  const out: ColumnValues = { ...values };
  for (const change of correctContentRow({ id, ...values })) out[change.column] = change.corrected;
  for (const change of CONTENT_SEO_METADATA_CHANGES) {
    if (change.table !== table || change.slug !== slug) continue;
    if (change.title && out.meta_title !== undefined && readsTheSame(out.meta_title, change.title.from)) {
      out.meta_title = change.title.to;
    }
    if (change.description && out.meta_description !== undefined && readsTheSame(out.meta_description, change.description.from)) {
      out.meta_description = change.description.to;
    }
  }
  return out;
}

export interface ModuleContentRow {
  table: SettingsTokenTable;
  key: string;
  slug: string;
  /** Where the row comes from, for messages. */
  source: string;
  values: ColumnValues;
}

let moduleRowsCache: Map<string, ModuleContentRow> | null = null;

function moduleKey(table: SettingsTokenTable, key: string): string {
  return `${table}:${key}`;
}

/** Every row a seed or calendar module defines, keyed by table and id (slot key). */
export function moduleContentRows(): Map<string, ModuleContentRow> {
  if (moduleRowsCache) return moduleRowsCache;
  const rows = new Map<string, ModuleContentRow>();
  const add = (row: ModuleContentRow) => rows.set(moduleKey(row.table, row.key), row);
  for (const a of [...SEED_ARTICLES_PART_1, ...SEED_ARTICLES_PART_2]) {
    add({ table: "blog_posts", key: a.id, slug: a.slug, source: "seed article", values: storedForm("blog_posts", a.id, a.slug, baseArticleColumns(a)) });
  }
  for (const a of [...SEED_BLOG_LOT_1, ...SEED_BLOG_LOT_2, ...SEED_BLOG_LOT_3]) {
    add({ table: "blog_posts", key: a.id, slug: a.slug, source: "seed article", values: storedForm("blog_posts", a.id, a.slug, articleColumns(a)) });
  }
  for (const a of VERTICAL_ARTICLES) {
    add({ table: "blog_posts", key: a.id, slug: a.slug, source: "calendar article", values: storedForm("blog_posts", a.id, a.slug, articleColumns(a)) });
  }
  for (const g of [...SEED_GUIDES_TRACK_1, ...SEED_GUIDES_TRACK_2, ...SEED_GUIDES_TRACK_3, ...SEED_GUIDES_TRACK_4]) {
    add({ table: "guides", key: g.id, slug: g.slug, source: "seed guide", values: storedForm("guides", g.id, g.slug, guideColumns(g)) });
  }
  for (const g of VERTICAL_GUIDES) {
    add({ table: "guides", key: g.id, slug: g.slug, source: "calendar guide", values: storedForm("guides", g.id, g.slug, guideColumns(g)) });
  }
  for (const slot of DEFAULT_AD_SLOTS) {
    if (!SETTINGS_TOKEN_AD_SLOTS.includes(slot.slot_key)) continue;
    add({ table: "ad_slots", key: slot.slot_key, slug: slot.slot_key, source: "seeded ad slot", values: { html_code: slot.html_code } });
  }
  moduleRowsCache = rows;
  return rows;
}

// ---------------------------------------------------------------------------
// The plan

export type SettingsTokenSource = "module" | "tokenized";

export interface SettingsTokenChange {
  column: string;
  original: string;
  updated: string;
  /** (a) the module's value, or (b) the stored value with its figures as tokens. */
  source: SettingsTokenSource;
}

export interface SettingsTokenNote {
  column: string;
  /** Why a column with figures in it was left as it is. */
  reason: string;
}

export interface SettingsTokenRowPlan {
  table: SettingsTokenTable;
  key: string;
  /** True when a module defines the row. */
  fromModule: boolean;
  changes: SettingsTokenChange[];
  /** Columns compared or tokenized that stay as they are. */
  unchanged: number;
  /** Figures the tokenizer left for a person to decide, with the reason. */
  review: Array<{ column: string; literal: string; reason: string; context: string }>;
  notes: SettingsTokenNote[];
}

function isJsonColumn(column: string): boolean {
  return column.endsWith("_json");
}

/** A JSON value with every text string tokenized; `changed` when one changed. */
function tokenizeJsonValue(
  value: unknown,
  column: string,
  review: SettingsTokenRowPlan["review"],
  notes: SettingsTokenNote[],
  keyName = ""
): { value: unknown; changed: boolean } {
  if (typeof value === "string") {
    if (JSON_KEYS_NOT_TEXT.has(keyName)) return { value, changed: false };
    if (hasLongLine(value)) {
      notes.push({ column, reason: `a text with a line over ${SETTINGS_TOKEN_MAX_LINE} characters; left as it is` });
      return { value, changed: false };
    }
    const result = tokenizeSettingsLiterals(value);
    for (const r of result.review) review.push({ column, literal: r.literal, reason: r.reason, context: r.context });
    return { value: result.text, changed: result.text !== value };
  }
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const r = tokenizeJsonValue(item, column, review, notes, keyName);
      changed ||= r.changed;
      return r.value;
    });
    return { value: out, changed };
  }
  if (value && typeof value === "object") {
    let changed = false;
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const r = tokenizeJsonValue(v, column, review, notes, k);
      changed ||= r.changed;
      out[k] = r.value;
    }
    return { value: out, changed };
  }
  return { value, changed: false };
}

/** (b): the stored value with its literal figures as tokens, or null when nothing changes. */
function tokenizedValue(
  column: string,
  stored: string,
  review: SettingsTokenRowPlan["review"],
  notes: SettingsTokenNote[]
): string | null {
  if (!isJsonColumn(column)) {
    if (hasLongLine(stored)) {
      notes.push({ column, reason: `a line over ${SETTINGS_TOKEN_MAX_LINE} characters; left as it is` });
      return null;
    }
    const result = tokenizeSettingsLiterals(stored);
    for (const r of result.review) review.push({ column, literal: r.literal, reason: r.reason, context: r.context });
    return result.text === stored ? null : result.text;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    notes.push({ column, reason: "the stored JSON does not parse; left as it is" });
    return null;
  }
  const { value, changed } = tokenizeJsonValue(parsed, column, review, notes);
  if (!changed) return null;
  if (JSON.stringify(parsed) !== stored) {
    // Written by hand in another layout: rewriting it would change more than the figures.
    notes.push({ column, reason: "the stored JSON is not laid out the way the site writes it; left as it is" });
    return null;
  }
  return JSON.stringify(value);
}

/**
 * The change one stored row needs, column by column ((a) or (b) above). `row`
 * holds the key column and the columns of SETTINGS_TOKEN_COLUMNS; columns
 * that are missing, null or empty are skipped.
 */
export function planSettingsTokenRow(table: SettingsTokenTable, row: Record<string, unknown>): SettingsTokenRowPlan {
  const key = String(row[SETTINGS_TOKEN_KEY_COLUMN[table]] ?? "");
  const moduleRow = key ? moduleContentRows().get(moduleKey(table, key)) : undefined;
  const plan: SettingsTokenRowPlan = { table, key, fromModule: Boolean(moduleRow), changes: [], unchanged: 0, review: [], notes: [] };
  if (!key) return plan;
  const mayTokenize = table !== "ad_slots" || SETTINGS_TOKEN_TOKENIZED_AD_SLOTS.includes(key);
  for (const column of SETTINGS_TOKEN_COLUMNS[table]) {
    const stored = row[column];
    if (typeof stored !== "string" || !stored) continue;
    const candidate = moduleRow?.values[column];
    // A seeded slot is compared with its stale text corrected first.
    const compared = table === "ad_slots" ? fixStaleAdSlotText(key, stored) : stored;
    if (candidate !== undefined && readsTheSame(candidate, compared)) {
      if (candidate === stored) {
        plan.unchanged++;
        continue;
      }
      const lost = droppedSettingsToken(stored, candidate);
      if (lost) {
        plan.notes.push({ column, reason: `the module text has no {{${lost}}} where the stored text has one; left as it is` });
        plan.unchanged++;
        continue;
      }
      plan.changes.push({ column, original: stored, updated: candidate, source: "module" });
      continue;
    }
    if (!mayTokenize) {
      plan.unchanged++;
      continue;
    }
    const updated = tokenizedValue(column, stored, plan.review, plan.notes);
    if (updated === null) {
      plan.unchanged++;
      continue;
    }
    if (!readsTheSame(updated, stored)) {
      // The tokenizer checks this itself; a column that would read differently is never written.
      plan.notes.push({ column, reason: "the tokenized text would not read the same; left as it is" });
      plan.unchanged++;
      continue;
    }
    const lost = droppedSettingsToken(stored, updated);
    if (lost) {
      // The tokenizer never touches a token; checked here all the same.
      plan.notes.push({ column, reason: `the tokenized text loses a {{${lost}}}; left as it is` });
      plan.unchanged++;
      continue;
    }
    if (isJsonColumn(column)) {
      try {
        JSON.parse(updated);
      } catch {
        plan.notes.push({ column, reason: "the tokenized JSON would not parse; left as it is" });
        plan.unchanged++;
        continue;
      }
    }
    plan.changes.push({ column, original: stored, updated, source: "tokenized" });
  }
  return plan;
}

export interface SettingsTokenSummary {
  /** The report the dry-run script prints. */
  text: string;
  /** The same, with every planned change, for --json. */
  json: {
    rows: Record<SettingsTokenTable, number>;
    rowsFromModules: number;
    counts: { module: number; tokenized: number; unchanged: number; rowsChanged: number; review: number; notes: number };
    changes: Array<{ table: SettingsTokenTable; key: string; column: string; source: SettingsTokenSource; old: string; new: string }>;
    review: Array<{ table: SettingsTokenTable; key: string; column: string; literal: string; reason: string; context: string }>;
    notes: Array<{ table: SettingsTokenTable; key: string; column: string; reason: string }>;
  };
}

/** The dry-run report: counts per category (a), (b) and unchanged, then samples. */
export function summarizeSettingsTokenPlans(plans: SettingsTokenRowPlan[], options: { samples?: number } = {}): SettingsTokenSummary {
  const samples = options.samples ?? 12;
  const rows = { blog_posts: 0, guides: 0, ad_slots: 0 } as Record<SettingsTokenTable, number>;
  const perTable = new Map<SettingsTokenTable, { module: number; tokenized: number; unchanged: number }>();
  const json: SettingsTokenSummary["json"] = {
    rows,
    rowsFromModules: 0,
    counts: { module: 0, tokenized: 0, unchanged: 0, rowsChanged: 0, review: 0, notes: 0 },
    changes: [],
    review: [],
    notes: [],
  };
  for (const plan of plans) {
    rows[plan.table]++;
    if (plan.fromModule) json.rowsFromModules++;
    const t = perTable.get(plan.table) ?? { module: 0, tokenized: 0, unchanged: 0 };
    t.unchanged += plan.unchanged;
    json.counts.unchanged += plan.unchanged;
    if (plan.changes.length > 0) json.counts.rowsChanged++;
    for (const c of plan.changes) {
      if (c.source === "module") {
        t.module++;
        json.counts.module++;
      } else {
        t.tokenized++;
        json.counts.tokenized++;
      }
      const diff = firstDifference(c.original, c.updated);
      json.changes.push({ table: plan.table, key: plan.key, column: c.column, source: c.source, old: diff.before, new: diff.after });
    }
    for (const r of plan.review) json.review.push({ table: plan.table, key: plan.key, ...r });
    for (const n of plan.notes) json.notes.push({ table: plan.table, key: plan.key, ...n });
    perTable.set(plan.table, t);
  }
  json.counts.review = json.review.length;
  json.counts.notes = json.notes.length;

  const rowsWith = (source: SettingsTokenSource) => new Set(json.changes.filter((c) => c.source === source).map((c) => `${c.table}:${c.key}`)).size;
  const lines: string[] = [
    "SETTINGS TOKENS IN STORED CONTENT: DRY RUN (read only; nothing was written)",
    `Rows read: ${SETTINGS_TOKEN_TABLES.map((t) => `${t} ${rows[t]}`).join(", ")} (defined by a seed or calendar module: ${json.rowsFromModules})`,
    "",
    `(a) module value             ${json.counts.module} column(s) in ${rowsWith("module")} row(s)`,
    `(b) stored value tokenized   ${json.counts.tokenized} column(s) in ${rowsWith("tokenized")} row(s)`,
    `unchanged                    ${json.counts.unchanged} column(s)`,
    `rows that change             ${json.counts.rowsChanged}`,
    `figures left for review      ${json.counts.review} (they stay as they are)`,
    `columns left with a note     ${json.counts.notes}`,
    "",
    "Per table: (a) / (b) / unchanged",
    ...SETTINGS_TOKEN_TABLES.map((t) => {
      const c = perTable.get(t) ?? { module: 0, tokenized: 0, unchanged: 0 };
      return `  ${t.padEnd(11)} ${c.module} / ${c.tokenized} / ${c.unchanged}`;
    }),
  ];
  for (const [source, title] of [
    ["module", "(a) module value"],
    ["tokenized", "(b) stored value tokenized"],
  ] as const) {
    const list = json.changes.filter((c) => c.source === source);
    lines.push("", `== ${title}: ${Math.min(samples, list.length)} sample(s) of ${list.length}`);
    for (const c of list.slice(0, samples)) {
      lines.push(`  ${c.table} ${c.key} ${c.column}`, `    old: ${c.old}`, `    new: ${c.new}`);
    }
  }
  lines.push("", `== Figures left for review: ${Math.min(40, json.review.length)} of ${json.review.length}`);
  for (const r of json.review.slice(0, 40)) {
    lines.push(`  ${r.table} ${r.key} ${r.column}  ${r.literal}: ${r.reason}`, `    ${r.context}`);
  }
  lines.push("", `== Columns left as they are, with a note: ${json.notes.length}`);
  for (const n of json.notes) lines.push(`  ${n.table} ${n.key} ${n.column}: ${n.reason}`);
  return { text: lines.join("\n"), json };
}

/** The text around the first place two values differ, for reports: "old" and "new". */
export function firstDifference(before: string, after: string, width = 70): { before: string; after: string } {
  let i = 0;
  while (i < before.length && i < after.length && before[i] === after[i]) i++;
  let endB = before.length;
  let endA = after.length;
  while (endB > i && endA > i && before[endB - 1] === after[endA - 1]) {
    endB--;
    endA--;
  }
  const from = Math.max(0, i - Math.floor(width / 2));
  const clip = (s: string, end: number) => {
    const to = Math.min(s.length, Math.max(end, i) + Math.floor(width / 2));
    return `${from > 0 ? "..." : ""}${s.slice(from, to)}${to < s.length ? "..." : ""}`.replace(/\s+/g, " ");
  };
  return { before: clip(before, endB), after: clip(after, endA) };
}
