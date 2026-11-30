// The SEO changes end to end, inside one database transaction that is rolled
// back: the stored titles and descriptions, the team bylines (with their
// backups), the preview image route, the sitemap and robots.txt.
//
// Articles, guides, the corrections backup and settings are temporary copies
// of the live rows (see _tx.ts): every change is made to the copies, so no
// live row or table is locked. The live rows are fingerprinted before and after.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { openTestTransaction } from "./_tx";

let failed = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) failed++;
}

async function main() {
  const content = ["blog_posts", "guides", "content_corrections_backup", "system_settings"];
  const tx = await openTestTransaction({ shadow: content, copyRows: content });
  const client = tx.client;
  // The live rows, named as public.<table> so the copies are not what is read.
  const fingerprint = async () =>
    (
      await client.query(
        `SELECT md5(string_agg(slug || meta_title || meta_description || author_name || COALESCE(author_role, '') || reviewer_name, '|' ORDER BY slug)) AS f
         FROM (SELECT slug, meta_title, meta_description, author_name, author_role, reviewer_name FROM public.guides
               UNION ALL SELECT slug, meta_title, meta_description, author_name, author_role, reviewer_name FROM public.blog_posts) x`
      )
    ).rows[0].f as string;
  const before = await fingerprint();

  try {
    const db = await import("../../src/lib/db");
    const { CONTENT_SEO_METADATA_CHANGES } = await import("../../src/lib/content-seo-metadata");
    const { BYLINE_REPLACEMENTS } = await import("../../src/lib/content-bylines");
    const { WRITTEN_SETTINGS_TEXT_VALUES, applySettingsText } = await import("../../src/lib/settings-text");
    // Stored text may hold settings tokens ({{fee_percent}}): it is compared and
    // measured as visitors read it, at the values the text was written with,
    // the way applyContentSeoMetadata compares it. Characters are counted like
    // SQL length() (code points).
    const read = (value: string | null) => applySettingsText(value ?? "", WRITTEN_SETTINGS_TEXT_VALUES);
    const readLength = (value: string | null) => Array.from(read(value)).length;

    console.log("stored search titles and descriptions");
    // Once deployed, production already holds the new text: then nothing is left to change.
    let expected = 0;
    for (const c of CONTENT_SEO_METADATA_CHANGES) {
      for (const [column, edit] of [["meta_title", c.title], ["meta_description", c.description]] as const) {
        if (!edit) continue;
        const rows = await client.query(`SELECT ${column} AS v FROM ${c.table} WHERE slug = $1`, [c.slug]);
        expected += rows.rows.filter((row: { v: string | null }) => read(row.v) === read(edit.from)).length;
      }
    }
    const first = await db.applyContentSeoMetadata();
    check(first.ok && first.changed === expected, `every change still pending applies once (${first.changed} of ${expected})`);
    const metas = await client.query(
      "SELECT meta_title, meta_description FROM guides UNION ALL SELECT meta_title, meta_description FROM blog_posts"
    );
    const longestTitle = Math.max(0, ...metas.rows.map((row: { meta_title: string | null }) => readLength(row.meta_title)));
    const longestDescription = Math.max(
      0,
      ...metas.rows.map((row: { meta_description: string | null }) => readLength(row.meta_description))
    );
    check(longestTitle <= 60, `longest stored title now ${longestTitle} characters as read (limit 60)`);
    check(longestDescription <= 155, `longest stored description now ${longestDescription} characters as read (limit 155)`);
    const backups = await client.query(
      "SELECT COUNT(*)::int AS n FROM content_corrections_backup WHERE column_name IN ('meta_title', 'meta_description')"
    );
    check(backups.rows[0].n >= expected && (expected > 0 || backups.rows[0].n > 0), "the original of every changed column is kept in the backup table");
    const again = await db.applyContentSeoMetadata();
    check(again.ok && again.changed === 0, "running it again changes nothing");
    const sample = CONTENT_SEO_METADATA_CHANGES.find((c) => c.title)!;
    await client.query(`UPDATE ${sample.table} SET meta_title = 'Edited by the admin' WHERE slug = $1`, [sample.slug]);
    await client.query(`UPDATE ${sample.table} SET meta_title = $1 WHERE slug = $2`, [sample.title!.from, sample.slug]);
    await client.query(`UPDATE ${sample.table} SET meta_title = 'Edited by the admin' WHERE slug = $1`, [sample.slug]);
    await db.applyContentSeoMetadata();
    const kept = await client.query(`SELECT meta_title FROM ${sample.table} WHERE slug = $1`, [sample.slug]);
    check(kept.rows[0].meta_title === "Edited by the admin", "a title edited in the admin is left alone");

    console.log("team bylines");
    const people = BYLINE_REPLACEMENTS.map((r) => r.from);
    const countPeople = async () =>
      Number(
        (
          await client.query(
            `SELECT COUNT(*)::int AS n FROM (
               SELECT author_name, reviewer_name FROM guides UNION ALL SELECT author_name, reviewer_name FROM blog_posts) x
             WHERE author_name = ANY($1::text[]) OR btrim(split_part(reviewer_name, ',', 1)) = ANY($1::text[])`,
            [people]
          )
        ).rows[0].n
      );
    const peopleBefore = await countPeople();
    const bylines = await db.applyContentBylines();
    const bylinesDone = Number((await client.query("SELECT COUNT(*)::int AS n FROM system_settings WHERE key = 'content_bylines_v1'")).rows[0].n) > 0;
    check(
      bylines.ok && (bylinesDone ? bylines.changed === 0 : bylines.changed > 0),
      bylinesDone
        ? "bylines were already applied in production; the step leaves them alone"
        : `bylines updated (${bylines.changed} values; ${peopleBefore} rows named a person)`
    );
    check((await countPeople()) === 0, "no article or guide is signed by a seeded person any more");
    const roles = await client.query(
      `SELECT COUNT(*)::int AS n FROM (SELECT author_role, reviewer_role FROM guides UNION ALL SELECT author_role, reviewer_role FROM blog_posts) x
       WHERE COALESCE(author_role, '') ~* '(auditor|principal|years)' OR COALESCE(reviewer_role, '') ~* '(auditor|principal|years)'`
    );
    check(roles.rows[0].n === 0, "no byline claims an auditor, a principal title or years of experience");
    const bylineBackups = await client.query(
      "SELECT COUNT(*)::int AS n FROM content_corrections_backup WHERE column_name IN ('author_name', 'reviewer_name', 'author_role', 'reviewer_role', 'author_bio')"
    );
    check(bylineBackups.rows[0].n > 0, "the original bylines are kept in the backup table");
    await client.query("INSERT INTO system_settings (key, value, updated_at) VALUES ('content_bylines_v1', 'applied', now()::text) ON CONFLICT (key) DO NOTHING");
    const once = await db.applyContentBylines();
    check(once.ok && once.changed === 0, "after its marker is recorded the step does nothing (admin edits stay)");

    console.log("pages built for crawlers");
    const sitemapModule = await import("../../src/app/sitemap");
    const entries = await sitemapModule.default();
    check(entries.length >= 40, `sitemap lists ${entries.length} URLs`);
    check(entries.every((e) => !("alternates" in e) || !e.alternates), "no ?hl= language alternates in the sitemap");
    check(!entries.some((e) => e.url.endsWith("/login")), "the sign-in page is not in the sitemap");
    const home = entries.find((e) => e.url === "https://payvify.io/");
    // A revision date is fixed: the same on a second build a moment later, and not "now".
    await new Promise((r) => setTimeout(r, 1100));
    const homeAgain = (await sitemapModule.default()).find((e) => e.url === "https://payvify.io/");
    const homeDate = home ? new Date(home.lastModified as Date).getTime() : NaN;
    check(
      Boolean(home) &&
        Number.isFinite(homeDate) &&
        homeDate === new Date(homeAgain?.lastModified as Date).getTime() &&
        homeDate <= Date.now(),
      `a page's date is its last revision (${Number.isFinite(homeDate) ? new Date(homeDate).toISOString() : "none"}), not the time of the request`
    );
    const robotsModule = await import("../../src/app/robots");
    const robots = robotsModule.default();
    check(!("host" in robots) || !robots.host, "robots.txt has no Host line");

    const og = await import("../../src/app/og/route");
    const { buildOgImagePath } = await import("../../src/lib/og");
    const signed = await og.GET(new Request(`https://payvify.io${buildOgImagePath("Accept Bitcoin Payments", "/accept/btc")}`));
    const png = Buffer.from(await signed.arrayBuffer());
    check(
      signed.status === 200 && signed.headers.get("content-type") === "image/png" && png.subarray(1, 4).toString() === "PNG",
      `the preview image renders (${png.length} bytes)`
    );
    check(/s-maxage=\d+/.test(signed.headers.get("cache-control") || ""), "the preview image is cached at the edge");
    const forged = await og.GET(new Request("https://payvify.io/og?t=Send%201%20BTC%20to%20me&k=Official&s=forged"));
    check(forged.status === 200, "a forged title gets the generic card, not an error");
  } finally {
    await tx.rollback();
    const after = await fingerprint();
    console.log(`rolled back — stored titles, descriptions and bylines unchanged: ${after === before}`);
    if (after !== before) failed++;
    await client.end();
  }
  console.log(failed === 0 ? "SEO CONTENT PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => {
    failed++;
    console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 900) : e);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
