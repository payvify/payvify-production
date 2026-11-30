// Visit counting end to end, inside one database transaction that is rolled
// back: the collect route's handler is called with crafted requests (a normal
// visit, bots, admin and API paths, grouped checkout and profile paths, other
// sites and servers, a burst past the rate limit) and the admin report is read
// back and compared with the rows.
//
// page_views, system_settings and rate_limits are temporary tables created in
// the transaction. A temporary table is private to this session and shadows
// the live one, so the live tables are never written or locked for writing;
// page_views is built from the migration in db.ts, so its DDL is tested too.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { Client } from "pg";
import { readFileSync } from "fs";

let failed = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) failed++;
}

const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
const FIREFOX = "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0";
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const SAFARI_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const SAMSUNG =
  "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36";
const EDGE = `${CHROME} Edg/131.0.0.0`;
const GOOGLEBOT =
  "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const HEADLESS =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36";
const LIGHTHOUSE = `${CHROME} Chrome-Lighthouse`;
// A Cloudflare edge address (172.64.0.0/13): requests from it carry the
// visitor's address in cf-connecting-ip.
const CLOUDFLARE_EDGE = "172.64.10.10";

type Visit = {
  ip: string;
  ua?: string | null;
  viaCloudflare?: boolean;
  country?: string;
  vercelCountry?: string;
  forgedCloudflareIp?: string;
  origin?: string | null;
  host?: string;
  rawBody?: string;
};

async function main() {
  // Views are recorded only for the public site; the requests below go to it.
  process.env.NEXT_PUBLIC_APP_URL = "https://payvify.io";

  const client = new Client({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false } });
  await client.connect();
  await client.query("BEGIN");
  await client.query("SET LOCAL statement_timeout = '60s'");
  await client.query("SET LOCAL lock_timeout = '3s'");
  let depth = 0;
  // The report runs its queries in parallel, as it does on the pool; the one
  // client of the transaction takes them in turn.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = queue.then(work, work);
    queue = next.catch(() => undefined);
    return next;
  };
  const txClient = {
    query: (sql: any, params?: any) =>
      inTurn(() => {
        const text = typeof sql === "string" ? sql.trim().toUpperCase() : "";
        if (text === "BEGIN") return client.query(`SAVEPOINT nested_${++depth}`);
        if (text === "COMMIT") return client.query(`RELEASE SAVEPOINT nested_${depth--}`);
        if (text === "ROLLBACK") return client.query(`ROLLBACK TO SAVEPOINT nested_${depth--}`);
        return params === undefined ? client.query(sql) : client.query(sql, params);
      }),
    release: () => undefined,
  };
  (globalThis as any).__payvifyPgPool = { query: txClient.query, connect: async () => txClient, on: () => undefined, end: async () => undefined };
  (globalThis as any).__payvifyAnalyticsSalt = undefined;

  try {
    // ------------------------------------------------------------- the schema
    console.log("schema: page_views from the migration in db.ts");
    const source = readFileSync("src/lib/db.ts", "utf8");
    const ddl = source.match(/const PAGE_VIEWS_DDL = `([\s\S]*?)`;/)?.[1];
    check(
      Boolean(ddl) && /\{ key: "schema_page_views_v1", sql: PAGE_VIEWS_DDL \}/.test(source),
      "the page_views migration is registered in MARKED_SCHEMA_MIGRATIONS"
    );
    await client.query(ddl!.replace(/CREATE TABLE IF NOT EXISTS/g, "CREATE TEMP TABLE IF NOT EXISTS"));
    const table = await client.query(
      "SELECT relpersistence, relrowsecurity FROM pg_class WHERE oid = 'page_views'::regclass"
    );
    check(table.rows[0]?.relpersistence === "t", "page_views resolves to the temporary table in this session");
    check(table.rows[0]?.relrowsecurity === true, "row level security is enabled, with no policies");
    const indexes = (
      await client.query("SELECT indexname FROM pg_indexes WHERE schemaname LIKE 'pg_temp%' AND tablename = 'page_views'")
    ).rows.map((r) => r.indexname as string);
    check(
      indexes.includes("idx_page_views_created") && indexes.includes("idx_page_views_day_path"),
      "the created_at and (day, path) indexes are built"
    );

    await client.query("CREATE TEMP TABLE system_settings (LIKE public.system_settings INCLUDING ALL)");
    await client.query("CREATE TEMP TABLE rate_limits (LIKE public.rate_limits INCLUDING ALL)");
    // Nothing is written until every name the code uses is known to resolve
    // to this session's copy rather than the live table.
    const resolved = (
      await client.query(
        "SELECT relname, relnamespace = pg_my_temp_schema() AS temp FROM pg_class WHERE oid IN ('page_views'::regclass, 'system_settings'::regclass, 'rate_limits'::regclass)"
      )
    ).rows as Array<{ relname: string; temp: boolean }>;
    if (resolved.length !== 3 || resolved.some((r) => !r.temp)) {
      throw new Error(`A table does not resolve to its temporary copy: ${JSON.stringify(resolved)}`);
    }
    check(true, "page_views, system_settings and rate_limits all resolve to temporary copies");
    await client.query(
      `INSERT INTO system_settings (key, value, updated_at) VALUES
         ('analytics_salt_2020-01-01', 'old-salt', '2020-01-01T00:00:00.000Z'),
         ('payvify_e2e_unrelated', 'kept', '2020-01-01T00:00:00.000Z')`
    );

    const collect = await import("../../src/app/api/analytics/collect/route");
    const store = await import("../../src/lib/analytics-store");
    const analytics = await import("../../src/lib/analytics");
    const today = analytics.utcDay();

    const usedIps: string[] = [];
    const post = async (body: unknown, visit: Visit): Promise<number> => {
      usedIps.push(visit.ip);
      const headers: Record<string, string> = { "content-type": "text/plain;charset=UTF-8" };
      if (visit.ua !== null) headers["user-agent"] = visit.ua ?? CHROME;
      if (visit.viaCloudflare) {
        headers["x-forwarded-for"] = CLOUDFLARE_EDGE;
        headers["cf-connecting-ip"] = visit.ip;
        if (visit.country) headers["cf-ipcountry"] = visit.country;
      } else {
        headers["x-forwarded-for"] = visit.ip;
        if (visit.forgedCloudflareIp) {
          headers["cf-connecting-ip"] = visit.forgedCloudflareIp;
          headers["cf-ipcountry"] = "US";
        }
      }
      if (visit.vercelCountry) headers["x-vercel-ip-country"] = visit.vercelCountry;
      if (visit.origin !== null) headers.origin = visit.origin ?? "https://payvify.io";
      const res = await collect.POST(
        new Request(`https://${visit.host ?? "payvify.io"}/api/analytics/collect`, {
          method: "POST",
          headers,
          body: visit.rawBody ?? JSON.stringify(body),
        })
      );
      return res.status;
    };

    type Row = {
      id: string;
      day: string;
      path: string;
      referrer_host: string | null;
      country: string | null;
      device: string;
      browser: string;
      visitor_hash: string;
      utm_source: string | null;
      utm_medium: string | null;
      utm_campaign: string | null;
    };
    const seen = new Set<string>();
    // Rows written since the last call; created_at is the transaction's start
    // time for every row, so it cannot order them.
    const newRows = async (): Promise<Row[]> => {
      const rows = (
        await client.query(
          `SELECT id, to_char(day, 'YYYY-MM-DD') AS day, path, referrer_host, country, device, browser,
                  visitor_hash, utm_source, utm_medium, utm_campaign
           FROM page_views`
        )
      ).rows as Row[];
      const fresh = rows.filter((r) => !seen.has(r.id));
      for (const r of fresh) seen.add(r.id);
      return fresh;
    };

    // ------------------------------------------------------------- one visit
    console.log("a visit through Cloudflare, from a search engine, on a campaign link");
    let status = await post(
      {
        path: "/blog/what-is-usdc",
        referrer: "https://www.google.com/search?q=non+custodial+gateway",
        width: 1920,
        touch: false,
        utm_source: "newsletter",
        utm_medium: "email",
        utm_campaign: "launch",
      },
      { ip: "203.0.113.10", viaCloudflare: true, country: "DE", vercelCountry: "NL" }
    );
    let rows = await newRows();
    const first = rows[0];
    check(status === 204 && rows.length === 1, "answered 204, one row written");
    check(
      first?.path === "/blog/what-is-usdc" &&
        first.referrer_host === "google.com" &&
        first.day === today &&
        first.device === "desktop" &&
        first.browser === "Chrome",
      "path, referring host only (no path or query), UTC day, device and browser"
    );
    check(first?.country === "DE", "the country is Cloudflare's for the visitor, not Vercel's for the edge");
    check(
      first?.utm_source === "newsletter" && first.utm_medium === "email" && first.utm_campaign === "launch",
      "the campaign tags are kept"
    );
    check(/^[0-9a-f]{32}$/.test(first?.visitor_hash ?? ""), "the visitor is a 32-character hash");
    const salts = (
      await client.query("SELECT key, value FROM system_settings WHERE key LIKE 'analytics\\_salt\\_%' ORDER BY key")
    ).rows;
    check(
      salts.length === 1 && salts[0].key === `analytics_salt_${today}` && /^[0-9a-f]{64}$/.test(salts[0].value),
      "the first view of the day creates the day's random salt and deletes the older one"
    );
    const unrelated = await client.query("SELECT value FROM system_settings WHERE key = 'payvify_e2e_unrelated'");
    check(unrelated.rows[0]?.value === "kept", "other settings are not touched by the salt cleanup");

    // ---------------------------------------------------------- the visitor
    console.log("telling visitors apart");
    status = await post(
      { path: "/", referrer: "https://payvify.io/blog/what-is-usdc", width: 1920 },
      { ip: "203.0.113.10", viaCloudflare: true, country: "DE" }
    );
    rows = await newRows();
    check(status === 204 && rows[0]?.visitor_hash === first?.visitor_hash, "the same address and browser are the same visitor that day");
    check(rows[0]?.referrer_host === null, "a link from payvify.io itself is not a referrer");
    await post({ path: "/" }, { ip: "203.0.113.10", ua: FIREFOX, viaCloudflare: true, country: "DE" });
    const otherBrowser = (await newRows())[0];
    await post({ path: "/" }, { ip: "203.0.113.11", viaCloudflare: true, country: "DE" });
    const otherAddress = (await newRows())[0];
    check(
      Boolean(otherBrowser && otherAddress) &&
        otherBrowser.visitor_hash !== first?.visitor_hash &&
        otherAddress.visitor_hash !== first?.visitor_hash,
      "another browser or another address is another visitor"
    );
    check(otherBrowser?.browser === "Firefox", "Firefox is recognised");

    await post({ path: "/" }, { ip: "203.0.113.12", vercelCountry: "FR" });
    const direct = (await newRows())[0];
    await post({ path: "/" }, { ip: "203.0.113.12", vercelCountry: "FR", forgedCloudflareIp: "198.51.100.200" });
    const forged = (await newRows())[0];
    check(
      direct?.country === "FR" && forged?.country === "FR",
      "a request that did not come through Cloudflare cannot choose its country with cf-ipcountry"
    );
    check(
      Boolean(forged) && forged.visitor_hash === direct?.visitor_hash,
      "nor its address with cf-connecting-ip: it is still the same visitor"
    );

    // ---------------------------------------------------------------- paths
    console.log("paths: grouped, counted or left out");
    const grouped: Array<[string, string]> = [
      ["/pay/inv_9f8e7d6c5b4a", "/pay/[invoice]"],
      ["/u/alice_merchant", "/u/[username]"],
      ["/@alice_merchant", "/u/[username]"],
      ["/dashboard", "/dashboard"],
    ];
    for (const [path, stored] of grouped) {
      await post({ path }, { ip: "203.0.113.20" });
      const row = (await newRows())[0];
      check(row?.path === stored, `${path} is recorded as ${stored}`);
    }
    for (const path of ["/admin", "/admin/analytics", "/api/health"]) {
      status = await post({ path }, { ip: "203.0.113.21" });
      check(status === 204 && (await newRows()).length === 0, `${path} is not counted (still answered 204)`);
    }

    // ----------------------------------------------------------------- bots
    console.log("bots and automated browsers");
    const bots: Array<[string, string | null]> = [
      ["Googlebot", GOOGLEBOT],
      ["HeadlessChrome", HEADLESS],
      ["Lighthouse", LIGHTHOUSE],
      ["curl", "curl/8.5.0"],
      ["no user agent", null],
    ];
    for (const [name, ua] of bots) {
      status = await post({ path: "/" }, { ip: "203.0.113.30", ua });
      check(status === 204 && (await newRows()).length === 0, `${name}: answered 204, nothing written`);
    }

    // -------------------------------------------------- other sites, servers
    console.log("other sites and servers");
    status = await post({ path: "/" }, { ip: "203.0.113.40", origin: "https://evil.example" });
    check(status === 204 && (await newRows()).length === 0, "a post from another site's page is not counted");
    status = await post({ path: "/" }, { ip: "203.0.113.40", origin: null });
    check(status === 204 && (await newRows()).length === 1, "a request without an Origin header is counted");
    for (const host of ["localhost:3000", "payvify-git-main.vercel.app"]) {
      status = await post({ path: "/" }, { ip: "203.0.113.41", host, origin: `https://${host}` });
      check(status === 204 && (await newRows()).length === 0, `${host}: a local or preview server is not counted`);
    }

    // ------------------------------------------------------------ malformed
    console.log("malformed requests");
    check((await post(null, { ip: "203.0.113.50", rawBody: "not json" })) === 400, "a body that is not JSON: 400");
    check((await post({ path: 5 }, { ip: "203.0.113.50" })) === 400, "a body that fails validation: 400");
    check(
      (await post(null, { ip: "203.0.113.50", rawBody: JSON.stringify({ path: "/", referrer: "x".repeat(5000) }) })) === 413,
      "an oversized body: 413"
    );
    check((await newRows()).length === 0, "none of them is written");

    // ------------------------------------------------------ devices, browsers
    console.log("devices and browsers through the route");
    const devices: Array<[string, string, boolean, string, string]> = [
      ["iPhone Safari", SAFARI_IPHONE, true, "mobile", "Safari"],
      ["iPad asking for the desktop site", SAFARI_MAC, true, "tablet", "Safari"],
      ["Mac Safari", SAFARI_MAC, false, "desktop", "Safari"],
      ["Samsung phone", SAMSUNG, true, "mobile", "Samsung Internet"],
      ["Edge on Windows", EDGE, false, "desktop", "Edge"],
    ];
    let n = 60;
    for (const [name, ua, touch, device, browser] of devices) {
      await post({ path: "/pricing", width: 1024, touch }, { ip: `203.0.113.${n++}`, ua });
      const row = (await newRows())[0];
      check(row?.device === device && row.browser === browser, `${name}: ${device}, ${browser}`);
    }

    // ----------------------------------------------------------- rate limit
    console.log(`rate limit: ${analytics.ANALYTICS_VIEWS_PER_MINUTE} views per address per minute`);
    const burstIp = "198.51.100.77";
    const limit = analytics.ANALYTICS_VIEWS_PER_MINUTE;
    let accepted = 0;
    for (let i = 0; i < limit; i++) {
      if ((await post({ path: "/blog" }, { ip: burstIp })) === 204) accepted++;
    }
    const burstRows = (await newRows()).length;
    check(accepted === limit && burstRows === limit, `${limit} views in a minute are all recorded`);
    status = await post({ path: "/blog" }, { ip: burstIp });
    check(status === 204 && (await newRows()).length === 0, "the next one is dropped, quietly (204)");
    const counters = (await client.query("SELECT key, count FROM rate_limits")).rows as Array<{ key: string; count: number }>;
    check(
      counters.some((c) => /^pv:[0-9a-f]{32}$/.test(c.key) && Number(c.count) === limit + 1),
      "the counter is keyed by a hash under the daily salt"
    );

    // ------------------------------------------------------ nothing personal
    console.log("no address or user agent is stored");
    const stored = [
      ...(await client.query("SELECT row_to_json(p)::text AS j FROM page_views p")).rows.map((r) => r.j as string),
      ...(await client.query("SELECT key AS j FROM rate_limits")).rows.map((r) => r.j as string),
      ...(await client.query("SELECT key || ' ' || value AS j FROM system_settings")).rows.map((r) => r.j as string),
    ];
    const addresses = [...new Set([...usedIps, CLOUDFLARE_EDGE, "198.51.100.200"])];
    check(
      stored.length > 0 && !stored.some((s) => addresses.some((ip) => s.includes(ip))),
      `none of the ${addresses.length} addresses used appears in page_views, rate_limits or system_settings`
    );
    check(
      !stored.some((s) => /Mozilla|AppleWebKit|Gecko/.test(s)),
      "no user-agent string appears either"
    );
    const leaked = (
      await client.query(
        "SELECT COUNT(*)::int AS n FROM page_views WHERE path ILIKE '%inv\\_9f8e%' OR path ILIKE '%alice%'"
      )
    ).rows[0].n;
    check(Number(leaked) === 0, "no invoice id or username is stored");

    // ------------------------------------------------------- admin report
    console.log("admin report");
    const truth = (
      await client.query(
        `SELECT COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors,
                COUNT(*) FILTER (WHERE path = '/pay/[invoice]')::int AS pay_views,
                COUNT(DISTINCT visitor_hash) FILTER (WHERE device = 'mobile')::int AS mobile_visitors
         FROM page_views WHERE day = $1::date`,
        [today]
      )
    ).rows[0];
    const report = await store.getVisitAnalytics(7);
    check(report.daily.length === 7 && report.to === today && report.from === analytics.addUtcDays(today, -6), "7 days, ending today");
    check(
      report.totals.views === truth.views && report.daily[6].views === truth.views && report.totals.viewsToday === truth.views,
      `total and today's page views match the rows (${truth.views})`
    );
    check(
      report.totals.visitors === truth.visitors && report.totals.visitorsToday === truth.visitors,
      `unique visitors are the distinct hashes of the day (${truth.visitors})`
    );
    check(report.totals.liveVisitors === truth.visitors, "every visitor of this run counts as live (last 30 minutes)");
    check(
      report.daily.slice(0, 6).every((d) => d.views === 0 && d.visitors === 0),
      "days without views are present, at zero"
    );
    check(
      report.pages.some((p) => p.label === "/pay/[invoice]" && p.views === truth.pay_views),
      "top pages list the grouped checkout path"
    );
    // "/" has five visitors and six views, "/pricing" five and five, "/blog"
    // one visitor with sixty views: visitors decide before views do.
    check(
      report.pages.slice(0, 3).map((p) => p.label).join(" ") === "/ /pricing /blog",
      "pages are ranked by visitors, then views: one reader's burst of views does not top the list"
    );
    check(report.referrers.length === 1 && report.referrers[0].label === "google.com", "the only referrer is google.com");
    check(
      report.countries.some((c) => c.label === "Germany" && c.detail === "DE") &&
        report.countries.some((c) => c.label === "France" && c.detail === "FR") &&
        report.countries.some((c) => c.label === "Unknown" && c.detail === null),
      "countries carry English names and codes, unknown included"
    );
    check(
      ["Desktop", "Mobile", "Tablet"].every((label) => report.devices.some((d) => d.label === label)) &&
        report.devices.find((d) => d.label === "Mobile")?.visitors === truth.mobile_visitors,
      "devices: desktop, mobile and tablet"
    );
    check(
      ["Chrome", "Firefox", "Safari", "Samsung Internet", "Edge"].every((b) => report.browsers.some((r) => r.label === b)),
      "browsers: Chrome, Firefox, Safari, Samsung Internet, Edge"
    );
    check(
      report.campaigns.length === 1 &&
        report.campaigns[0].source === "newsletter" &&
        report.campaigns[0].medium === "email" &&
        report.campaigns[0].campaign === "launch",
      "the tagged visit shows under UTM campaigns"
    );
    const month = await store.getVisitAnalytics(30);
    const quarter = await store.getVisitAnalytics(90);
    check(
      month.daily.length === 30 && quarter.daily.length === 90 && quarter.totals.views === truth.views,
      "30 and 90 days have one entry per day and the same totals"
    );

    // ------------------------------------------------------------ retention
    console.log(`retention: ${analytics.ANALYTICS_RETENTION_DAYS} days`);
    await client.query(
      `INSERT INTO page_views (id, created_at, day, path, device, browser, visitor_hash)
       VALUES ('pv_e2e_old', now() - interval '401 days', (now() - interval '401 days')::date, '/old', 'desktop', 'Chrome', 'e2e'),
              ('pv_e2e_recent', now() - interval '399 days', (now() - interval '399 days')::date, '/recent', 'desktop', 'Chrome', 'e2e')`
    );
    const purged = await store.purgeExpiredPageViews();
    const left = (await client.query("SELECT id FROM page_views WHERE id LIKE 'pv\\_e2e\\_%'")).rows.map((r) => r.id);
    check(purged === 1 && left.length === 1 && left[0] === "pv_e2e_recent", "a view older than the retention period is deleted, a newer one kept");
    check(
      Number((await client.query("SELECT COUNT(*)::int AS n FROM page_views WHERE day = $1::date", [today])).rows[0].n) === truth.views,
      "today's views are untouched"
    );

    // ----------------------------------------------------------- next day
    console.log("the next day");
    const todaySalt = await store.getDailyAnalyticsSalt(today);
    const tomorrow = analytics.addUtcDays(today, 1);
    const tomorrowSalt = await store.getDailyAnalyticsSalt(tomorrow);
    const keys = (
      await client.query("SELECT key FROM system_settings WHERE key LIKE 'analytics\\_salt\\_%'")
    ).rows.map((r) => r.key);
    check(
      tomorrowSalt !== todaySalt && keys.length === 1 && keys[0] === `analytics_salt_${tomorrow}`,
      "a new day gets a new random salt and the previous day's is deleted, so its hashes cannot be recomputed"
    );
    await client.query(
      "INSERT INTO system_settings (key, value, updated_at) VALUES ('analytics_salt_2020-01-02', 'stale', '2020-01-02T00:00:00.000Z')"
    );
    check((await store.deleteAnalyticsSaltsBefore(tomorrow)) === 1, "the maintenance run deletes salts a quiet day left behind");

    // ------------------------------------------------------- live database
    const locks = (
      await client.query(
        `SELECT DISTINCT c.relname, l.mode
         FROM pg_locks l
         JOIN pg_class c ON c.oid = l.relation
         JOIN pg_namespace n ON n.oid = c.relnamespace
         WHERE l.pid = pg_backend_pid() AND n.nspname = 'public' AND l.mode <> 'AccessShareLock'`
      )
    ).rows;
    check(
      locks.length === 0,
      `no lock beyond a read lock was taken on any live table${locks.length ? `: ${JSON.stringify(locks)}` : ""}`
    );
  } finally {
    await client.query("ROLLBACK");
    const after = (
      await client.query(
        `SELECT (SELECT COUNT(*)::int FROM pg_class WHERE relnamespace = pg_my_temp_schema() AND relname IN ('page_views', 'system_settings', 'rate_limits')) AS temp_tables,
                (SELECT COUNT(*)::int FROM system_settings WHERE key IN ('analytics_salt_2020-01-01', 'payvify_e2e_unrelated')) AS e2e_settings,
                to_regclass('public.page_views') IS NOT NULL AS live_page_views`
      )
    ).rows[0];
    console.log(
      `rolled back. Temporary tables left: ${after.temp_tables} | e2e settings in the live table: ${after.e2e_settings} | live page_views table: ${after.live_page_views ? "present" : "not created yet"}`
    );
    await client.end();
  }
  console.log(failed === 0 ? "ANALYTICS PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => {
    failed++;
    console.log("ERR", e instanceof Error ? (e.stack || e.message).slice(0, 900) : e);
  })
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
