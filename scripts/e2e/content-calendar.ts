// The content calendar end to end, inside one database transaction that is
// rolled back: the scheduled articles and guide are added once, stay hidden
// until their date, appear after it, and are not added again once the marker
// is recorded. The live rows are compared before and after.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { Client } from "pg";

let failed = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) failed++;
}

async function main() {
  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  const fingerprint = async () =>
    (
      await client.query(
        `SELECT md5(string_agg(kind || slug || publish_status || COALESCE(scheduled_for, ''), '|' ORDER BY kind, slug)) AS f
         FROM (SELECT 'g' AS kind, slug, publish_status, scheduled_for FROM guides
               UNION ALL SELECT 'b', slug, publish_status, scheduled_for FROM blog_posts) x`
      )
    ).rows[0].f as string;
  const before = await fingerprint();
  await client.query("BEGIN");
  await client.query("SET LOCAL statement_timeout = '60s'");
  await client.query("SET LOCAL lock_timeout = '3s'");
  let depth = 0;
  const txClient = {
    query: (sql: any, params?: any) => {
      const text = typeof sql === "string" ? sql.trim().toUpperCase() : "";
      if (text === "BEGIN") return client.query(`SAVEPOINT nested_${++depth}`);
      if (text === "COMMIT") return client.query(`RELEASE SAVEPOINT nested_${depth--}`);
      if (text === "ROLLBACK") return client.query(`ROLLBACK TO SAVEPOINT nested_${depth--}`);
      return params === undefined ? client.query(sql) : client.query(sql, params);
    },
    release: () => undefined,
  };
  (globalThis as any).__payvifyPgPool = { query: txClient.query, connect: async () => txClient, on: () => undefined, end: async () => undefined };

  try {
    const db = await import("../../src/lib/db");
    const { CONTENT_VERTICALS_MARKER_KEY, VERTICAL_ARTICLES, VERTICAL_GUIDES } = await import("../../src/lib/content-verticals");
    const { buildLiveContentWhereClause } = await import("../../src/lib/content-visibility");

    console.log("scheduled articles and guide");
    // Inside the transaction the marker is cleared, so the insert path runs even
    // after the calendar has been applied in production; slugs that already
    // exist are skipped.
    await client.query("DELETE FROM system_settings WHERE key = $1", [CONTENT_VERTICALS_MARKER_KEY]);
    const articleSlugs = VERTICAL_ARTICLES.map((a) => a.slug);
    const guideSlugs = VERTICAL_GUIDES.map((g) => g.slug);
    const present =
      Number((await client.query("SELECT COUNT(*)::int AS n FROM blog_posts WHERE slug = ANY($1::text[])", [articleSlugs])).rows[0].n) +
      Number((await client.query("SELECT COUNT(*)::int AS n FROM guides WHERE slug = ANY($1::text[])", [guideSlugs])).rows[0].n);
    const expected = articleSlugs.length + guideSlugs.length - present;
    const first = await db.applyContentVerticals();
    check(first.ok && first.inserted === expected, `every missing item is added (${first.inserted} of ${expected})`);

    const rows = await client.query(
      "SELECT slug, publish_status, scheduled_for, published_at, is_published FROM blog_posts WHERE slug = ANY($1::text[])",
      [articleSlugs]
    );
    check(rows.rowCount === articleSlugs.length, `all ${articleSlugs.length} articles are stored`);
    check(
      rows.rows.every((r: any) => r.publish_status === "scheduled" && r.scheduled_for && r.published_at === r.scheduled_for),
      "each article is a scheduled post whose publication date is its scheduled date"
    );
    const guideRows = await client.query("SELECT slug, publish_status, scheduled_for FROM guides WHERE slug = ANY($1::text[])", [guideSlugs]);
    check(guideRows.rowCount === guideSlugs.length && guideRows.rows.every((r: any) => r.publish_status === "scheduled"), "the guide is stored as scheduled");

    // Hidden before the date, visible after it, through the same filter the pages use.
    const earliest = [...VERTICAL_ARTICLES.map((a) => a.scheduled_for), ...VERTICAL_GUIDES.map((g) => g.scheduled_for)].sort()[0];
    const latest = [...VERTICAL_ARTICLES.map((a) => a.scheduled_for), ...VERTICAL_GUIDES.map((g) => g.scheduled_for)].sort().at(-1)!;
    const { clause } = buildLiveContentWhereClause(undefined, 2);
    const liveCount = async (iso: string) =>
      Number((await client.query(`SELECT COUNT(*)::int AS n FROM blog_posts WHERE slug = ANY($1::text[]) AND ${clause}`, [articleSlugs, iso])).rows[0].n);
    const dayBefore = new Date(Date.parse(earliest) - 86_400_000).toISOString();
    const dayAfter = new Date(Date.parse(latest) + 86_400_000).toISOString();
    check((await liveCount(dayBefore)) === 0, "no article is visible before its date");
    check((await liveCount(dayAfter)) === articleSlugs.length, "every article is visible after its date");

    console.log("runs once");
    await client.query(
      "INSERT INTO system_settings (key, value, updated_at) VALUES ($1, 'applied', now()::text) ON CONFLICT (key) DO NOTHING",
      [CONTENT_VERTICALS_MARKER_KEY]
    );
    await client.query("DELETE FROM blog_posts WHERE slug = $1", [articleSlugs[0]]);
    const again = await db.applyContentVerticals();
    check(again.ok && again.inserted === 0, "with the marker recorded nothing is added, not even a post the operator deleted");
  } finally {
    await client.query("ROLLBACK");
    const after = await fingerprint();
    console.log(`rolled back — articles and guides unchanged: ${after === before}`);
    if (after !== before) failed++;
    await client.end();
  }
  console.log(failed === 0 ? "CONTENT CALENDAR PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => {
    failed++;
    console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 900) : e);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
