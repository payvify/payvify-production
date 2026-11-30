import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MarkdownRenderer, extractTocHeadings, slugifyHeading } from "../src/components/MarkdownRenderer";
import { VERTICAL_ARTICLES, VERTICAL_GUIDES } from "../src/lib/content-verticals";
import { applySettingsTextDeep, type SettingsTextValues } from "../src/lib/settings-text";

// Pure: nothing here reads the database. The pages themselves need it, so
// their wiring is checked on their source below.

// The owner's setting on 2026-11-30: a $150 platform limit at the 0.5% fee.
const LIVE: SettingsTextValues = { feeLimitUsd: 150, feePercent: 0.5 };

const MARKDOWN = [
  "## Pausing at {{fee_limit}}",
  "",
  "When the balance reaches {{fee_limit}}, which takes {{fee_limit_sales}} of such payments, those methods pause.",
  "",
  "- **The fee balance has a {{fee_limit}} limit.** Pay it in USDC or USDT.",
  "",
  "| Item | Value |",
  "|---|---|",
  "| Limit | {{fee_limit}} |",
  "",
  "> Settle it before it reaches {{fee_limit}}.",
  "",
  "```js",
  "const limitText = '{{fee_limit}}';",
  "```",
].join("\n");

test("stored Markdown renders with the values from the admin, never a raw token", () => {
  const html = renderToStaticMarkup(createElement(MarkdownRenderer, { content: MARKDOWN, settings: LIVE }));
  assert.ok(!html.includes("{{"), html);
  assert.ok(html.includes("When the balance reaches $150, which takes $30,000 of such payments, those methods pause."));
  assert.ok(html.includes("has a $150 limit."));
  assert.ok(html.includes("<td data-label=\"Value\">$150</td>"), "table cells");
  assert.ok(html.includes("before it reaches $150."), "callouts");
  assert.ok(html.includes("const limitText = &#x27;$150&#x27;;"), "code samples");
  // Another value shows at once, with no change to the stored text.
  const later = renderToStaticMarkup(createElement(MarkdownRenderer, { content: MARKDOWN, settings: { feeLimitUsd: 250, feePercent: 0.5 } }));
  assert.ok(later.includes("reaches $250, which takes $50,000 of such payments"));
});

test("without values the renderer falls back to the built-in defaults", () => {
  const html = renderToStaticMarkup(createElement(MarkdownRenderer, { content: MARKDOWN }));
  assert.ok(!html.includes("{{"), html);
  assert.ok(html.includes("When the balance reaches $5, which takes $1,000 of such payments"));
});

test("table of contents entries and heading ids match the rendered headings", () => {
  const toc = extractTocHeadings(MARKDOWN, LIVE);
  assert.deepEqual(toc, [{ id: slugifyHeading("Pausing at $150"), text: "Pausing at $150", level: 2 }]);
  const html = renderToStaticMarkup(createElement(MarkdownRenderer, { content: MARKDOWN, settings: LIVE }));
  assert.ok(html.includes(`<h2 id="${toc[0].id}"`), html.slice(0, 200));
  // Defaults again when no values are passed.
  assert.equal(extractTocHeadings(MARKDOWN)[0].text, "Pausing at $5");
});

/** Every string inside a stored row, with its JSON columns parsed. */
function rowStrings(row: Record<string, unknown>): string[] {
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === "string") out.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") Object.values(value).forEach(walk);
  };
  for (const [column, value] of Object.entries(row)) {
    if (typeof value === "string" && column.endsWith("_json")) walk(JSON.parse(value));
    else walk(value);
  }
  return out;
}

test("a stored calendar row read the way the pages read it has no token left and valid JSON", () => {
  // The rows as db.ts stores them (applyContentVerticals): JSON columns are text.
  const rows: Array<Record<string, unknown>> = [
    ...VERTICAL_ARTICLES.map((a) => ({
      id: a.id,
      title: a.title,
      excerpt: a.excerpt,
      meta_title: a.meta_title,
      meta_description: a.meta_description,
      tags_json: JSON.stringify(a.tags),
      key_takeaways_json: JSON.stringify(a.key_takeaways),
      faq_json: JSON.stringify(a.faqs),
      sources_json: JSON.stringify(a.sources),
      reading_time_min: a.reading_time_min,
      content: a.content,
    })),
    ...VERTICAL_GUIDES.map((g) => ({
      id: g.id,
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
      estimated_minutes: g.estimated_minutes,
    })),
  ];
  let withTokens = 0;
  for (const row of rows) {
    const before = rowStrings(row).join("\n");
    // As blog/[slug] and guides/[slug] do: the whole row, JSON columns as text.
    const shown = applySettingsTextDeep({ ...row }, LIVE);
    const after = rowStrings(shown).join("\n");
    assert.ok(!/\{\{fee_(limit|limit_sales|percent)\}\}/.test(after), `${row.id}: a token is left`);
    if (before.includes("{{fee_limit")) {
      withTokens++;
      assert.ok(after.includes("$150"), `${row.id}: the limit is not shown`);
      assert.ok(!/reaches \$5\b|at \$5\b|\$5 limit/.test(after), `${row.id}: still states $5`);
    }
    // Numbers and the input row are left as they were.
    assert.equal(shown.id, row.id);
    assert.equal(typeof shown.reading_time_min === "number" || typeof shown.estimated_minutes === "number", true);
  }
  assert.ok(withTokens >= 9, `only ${withTokens} rows quote the limit`);
});

const read = (...path: string[]) => readFileSync(join(__dirname, "..", ...path), "utf8");

// Every page and file that shows stored articles or guides, with how it
// replaces the tokens. Each reads the values with getSettingsTextValues().
const RENDER_PATHS: Array<{ file: string[]; replaces: RegExp[] }> = [
  {
    file: ["src", "app", "blog", "[slug]", "page.tsx"],
    replaces: [
      /const post = applySettingsTextDeep\(\{ \.\.\.row \}, settingsText\);[\s\S]*buildPageMetadata\(/,
      /notFound\(\);\s*\}[\s\S]*const post = applySettingsTextDeep\(\{ \.\.\.row \}, settingsText\);/,
      /applySettingsTextDeep\(\{ \.\.\.rel \}, settingsText\)/,
      /extractTocHeadings\(post\.content, settingsText\)/,
    ],
  },
  {
    file: ["src", "app", "guides", "[slug]", "page.tsx"],
    replaces: [
      /const guide = applySettingsTextDeep\(\{ \.\.\.row \}, settingsText\);\s*return buildPageMetadata\(/,
      /const guide = applySettingsTextDeep\(\{ \.\.\.row \}, settingsText\);\s*const prerequisites = safeJsonParse/,
      /prevGuide = applySettingsTextDeep\(\{ \.\.\.prevGuide \}, settingsText\)/,
      /nextGuide = applySettingsTextDeep\(\{ \.\.\.nextGuide \}, settingsText\)/,
    ],
  },
  {
    file: ["src", "app", "guides", "page.tsx"],
    replaces: [/const guideCards = applySettingsTextDeep\(cards, settingsText\);/],
  },
  {
    file: ["src", "app", "blog", "page.tsx"],
    replaces: [/const cardItems = applySettingsTextDeep\(cards, settingsText\);/],
  },
  {
    file: ["src", "app", "llms.txt", "route.ts"],
    replaces: [/const markdown = applySettingsText\(`# Payvify/, /`, settingsText\);\s*return new NextResponse\(markdown/],
  },
  {
    file: ["src", "app", "llms-full.txt", "route.ts"],
    replaces: [/const fullCorpus = applySettingsText\(`# Payvify/, /`, settingsText\);\s*return new NextResponse\(fullCorpus/],
  },
];

test("every page, feed and llms file built from stored content replaces the tokens with the current values", () => {
  for (const { file, replaces } of RENDER_PATHS) {
    const source = read(...file);
    const name = file.join("/");
    assert.match(source, /import \{ getSettingsTextValues \} from "@\/lib\/settings-text-server";/, `${name}: reads the values`);
    assert.match(source, /getSettingsTextValues\(\)/, `${name}: reads the values`);
    for (const rx of replaces) assert.match(source, rx, `${name}: ${rx}`);
    // Stored Markdown always goes to the renderer with the values.
    for (const use of source.match(/<MarkdownRenderer[^>]*\/>/g) ?? []) {
      assert.match(use, /settings=\{settingsText\}/, `${name}: ${use}`);
    }
  }
});

test("the llms files state the limit through the token, never as a literal $5", () => {
  for (const file of [["src", "app", "llms.txt", "route.ts"], ["src", "app", "llms-full.txt", "route.ts"]]) {
    const source = read(...file);
    assert.ok(!/(reaches|at|pauses?[^.]*at) \$5\b|\$5 until/.test(source), `${file.join("/")} states $5`);
    assert.match(source, /\(\{\{fee_limit\}\} unless the account has its own\)/, `${file.join("/")}: the limit sentence`);
  }
});

test("the llms files are cached for minutes, so a new limit reaches crawlers soon", () => {
  /** Every Cache-Control value in a source text, with its max-age and s-maxage. */
  const cacheValues = (source: string) =>
    [...source.matchAll(/"(public[^"]*max-age[^"]*)"/g)].map((m) => ({
      value: m[1],
      maxAge: Number(/(?:^|[\s,])max-age=(\d+)/.exec(m[1])?.[1] ?? NaN),
      sMaxAge: Number(/s-maxage=(\d+)/.exec(m[1])?.[1] ?? NaN),
    }));
  const routes = [["src", "app", "llms.txt", "route.ts"], ["src", "app", "llms-full.txt", "route.ts"]];
  const config = read("next.config.mjs");
  const llmsConfig = config.slice(config.indexOf('source: "/llms.txt"'), config.indexOf('source: "/(.*)"'));
  assert.ok(llmsConfig.includes('source: "/llms-full.txt"'), "next.config.mjs sets headers for both llms files");
  const sources: Array<[string, string, number]> = [
    ...routes.map((file): [string, string, number] => [file.join("/"), read(...file), 1]),
    ["next.config.mjs", llmsConfig, 2],
  ];
  for (const [name, source, expected] of sources) {
    const values = cacheValues(source);
    assert.equal(values.length, expected, `${name}: ${values.map((v) => v.value).join(" | ")}`);
    for (const { value, maxAge, sMaxAge } of values) {
      assert.ok(maxAge > 0 && maxAge <= 600, `${name}: ${value}`);
      assert.ok(sMaxAge > 0 && sMaxAge <= 600, `${name}: ${value}`);
      assert.match(value, /stale-while-revalidate=\d+/, `${name}: ${value}`);
    }
  }
});

test("editors are told what the tokens show", () => {
  const editor = read("src", "components", "AdminBlogClient.tsx");
  assert.match(editor, /\{"\{\{fee_limit\}\}"\}/);
  assert.match(editor, /aria-describedby="blog-body-settings-hint"/);
  assert.match(editor, /id="blog-body-settings-hint"/);
});
