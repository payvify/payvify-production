import { randomBytes } from "node:crypto";
import { execute, query, queryOne } from "./db";
import { generateId } from "./security";
import {
  ANALYTICS_LIVE_WINDOW_MINUTES,
  ANALYTICS_RETENTION_DAYS,
  addUtcDays,
  fillDailySeries,
  utcDay,
  type AnalyticsCampaignRow,
  type AnalyticsDay,
  type AnalyticsDevice,
  type AnalyticsRangeDays,
  type AnalyticsRow,
  type VisitAnalyticsReport,
} from "./analytics";

/** Database access for visit counting. The rules themselves are in analytics.ts. */

const SALT_KEY_PREFIX = "analytics_salt_";

declare global {
  // eslint-disable-next-line no-var
  var __payvifyAnalyticsSalt: { day: string; salt: string } | undefined;
}

export function analyticsSaltKey(day: string): string {
  return `${SALT_KEY_PREFIX}${day}`;
}

/**
 * The random value that visitor hashes are made with on `day` (UTC).
 *
 * Every server instance has to use the same value, so it lives in
 * system_settings. The first view of a day creates it and deletes the earlier
 * days' values; from then on an earlier day's hash cannot be recomputed from
 * an address, so visits cannot be linked across days.
 */
export async function getDailyAnalyticsSalt(day: string): Promise<string> {
  const cached = globalThis.__payvifyAnalyticsSalt;
  if (cached && cached.day === day) return cached.salt;

  const key = analyticsSaltKey(day);
  let row = await queryOne<{ value: string }>(
    "SELECT value FROM system_settings WHERE key = $1",
    [key]
  );
  if (!row) {
    row = await queryOne<{ value: string }>(
      `INSERT INTO system_settings (key, value, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (key) DO NOTHING
       RETURNING value`,
      [key, randomBytes(32).toString("hex"), new Date().toISOString()]
    );
    if (row) {
      await deleteAnalyticsSaltsBefore(day);
    } else {
      // Another instance created it between the two statements.
      row = await queryOne<{ value: string }>(
        "SELECT value FROM system_settings WHERE key = $1",
        [key]
      );
    }
  }
  if (!row?.value) {
    throw new Error("The visit-counting salt could not be read or created.");
  }
  globalThis.__payvifyAnalyticsSalt = { day, salt: row.value };
  return row.value;
}

/**
 * Deletes the salts of days before `day`. Only earlier days: an instance still
 * finishing the previous day must not delete the salt the new day just got.
 * Keys sort by date because the date is zero-padded; the "C" collation makes
 * the comparison byte order whatever the database's collation is.
 */
export async function deleteAnalyticsSaltsBefore(day: string): Promise<number> {
  const res = await execute(
    `DELETE FROM system_settings
     WHERE starts_with(key, 'analytics_salt_') AND key COLLATE "C" < $1`,
    [analyticsSaltKey(day)]
  );
  return res.rowCount;
}

export interface PageViewInput {
  day: string;
  path: string;
  referrerHost: string | null;
  country: string | null;
  device: AnalyticsDevice;
  browser: string;
  visitorHash: string;
  utmSource: string | null;
  utmMedium: string | null;
  utmCampaign: string | null;
}

export async function recordPageView(view: PageViewInput): Promise<void> {
  await execute(
    `INSERT INTO page_views (
       id, day, path, referrer_host, country, device, browser, visitor_hash,
       utm_source, utm_medium, utm_campaign
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [
      generateId("pv"),
      view.day,
      view.path,
      view.referrerHost,
      view.country,
      view.device,
      view.browser,
      view.visitorHash,
      view.utmSource,
      view.utmMedium,
      view.utmCampaign,
    ]
  );
}

/** Deletes page views older than the retention period. Returns how many went. */
export async function purgeExpiredPageViews(now: Date = new Date()): Promise<number> {
  const cutoff = new Date(now.getTime() - ANALYTICS_RETENTION_DAYS * 86_400_000);
  const res = await execute("DELETE FROM page_views WHERE created_at < $1", [
    cutoff.toISOString(),
  ]);
  return res.rowCount;
}

const DEVICE_LABELS: Record<string, string> = {
  desktop: "Desktop",
  mobile: "Mobile",
  tablet: "Tablet",
};

let regionNames: Intl.DisplayNames | null | undefined;

/**
 * English country name for an ISO code. Made on the server so the page and
 * its later updates show the same names whatever the browser's locale data.
 */
function countryName(code: string): string {
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(["en"], { type: "region" });
    } catch {
      regionNames = null;
    }
  }
  try {
    return regionNames?.of(code) || code;
  } catch {
    return code;
  }
}

type CountRow = { label: string | null; views: number; visitors: number };

const counts = (row: { views: number; visitors: number }) => ({
  views: Number(row.views) || 0,
  visitors: Number(row.visitors) || 0,
});

/**
 * The admin report for the `rangeDays` days ending today (UTC). "Visitors"
 * are counted per day, since a visitor's hash changes with each day's salt,
 * and summed over the range.
 */
export async function getVisitAnalytics(
  rangeDays: AnalyticsRangeDays,
  now: Date = new Date()
): Promise<VisitAnalyticsReport> {
  const to = utcDay(now);
  const from = addUtcDays(to, -(rangeDays - 1));
  const liveSince = new Date(now.getTime() - ANALYTICS_LIVE_WINDOW_MINUTES * 60_000);
  const range = [from, to];

  const [daily, live, pages, referrers, countries, devices, browsers, campaigns] =
    await Promise.all([
      query<AnalyticsDay>(
        `SELECT to_char(day, 'YYYY-MM-DD') AS day,
                COUNT(*)::int AS views,
                COUNT(DISTINCT visitor_hash)::int AS visitors
         FROM page_views
         WHERE day BETWEEN $1::date AND $2::date
         GROUP BY day
         ORDER BY day`,
        range
      ),
      queryOne<{ live: number }>(
        `SELECT COUNT(DISTINCT visitor_hash)::int AS live
         FROM page_views
         WHERE created_at >= $1::timestamptz`,
        [liveSince.toISOString()]
      ),
      query<CountRow>(
        `SELECT path AS label, COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
         FROM page_views
         WHERE day BETWEEN $1::date AND $2::date
         GROUP BY path
         ORDER BY visitors DESC, views DESC, label ASC
         LIMIT 15`,
        range
      ),
      query<CountRow>(
        `SELECT referrer_host AS label, COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
         FROM page_views
         WHERE day BETWEEN $1::date AND $2::date AND referrer_host IS NOT NULL
         GROUP BY referrer_host
         ORDER BY visitors DESC, views DESC, label ASC
         LIMIT 10`,
        range
      ),
      query<CountRow>(
        `SELECT country AS label, COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
         FROM page_views
         WHERE day BETWEEN $1::date AND $2::date
         GROUP BY country
         ORDER BY visitors DESC, views DESC, label ASC NULLS LAST
         LIMIT 10`,
        range
      ),
      query<CountRow>(
        `SELECT device AS label, COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
         FROM page_views
         WHERE day BETWEEN $1::date AND $2::date
         GROUP BY device
         ORDER BY visitors DESC, views DESC, label ASC`,
        range
      ),
      query<CountRow>(
        `SELECT browser AS label, COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
         FROM page_views
         WHERE day BETWEEN $1::date AND $2::date
         GROUP BY browser
         ORDER BY visitors DESC, views DESC, label ASC
         LIMIT 10`,
        range
      ),
      query<AnalyticsCampaignRow>(
        `SELECT utm_source AS source, utm_medium AS medium, utm_campaign AS campaign,
                COUNT(*)::int AS views, COUNT(DISTINCT visitor_hash)::int AS visitors
         FROM page_views
         WHERE day BETWEEN $1::date AND $2::date
           AND (utm_source IS NOT NULL OR utm_medium IS NOT NULL OR utm_campaign IS NOT NULL)
         GROUP BY utm_source, utm_medium, utm_campaign
         ORDER BY visitors DESC, views DESC, source ASC NULLS LAST, medium ASC NULLS LAST, campaign ASC NULLS LAST
         LIMIT 10`,
        range
      ),
    ]);

  const series = fillDailySeries(
    from,
    to,
    daily.map((row) => ({ day: row.day, ...counts(row) }))
  );
  const today = series[series.length - 1] ?? { day: to, views: 0, visitors: 0 };
  const plain = (rows: CountRow[]): AnalyticsRow[] =>
    rows.map((row) => ({ label: row.label ?? "Unknown", detail: null, ...counts(row) }));

  return {
    rangeDays,
    from,
    to,
    generatedAt: now.toISOString(),
    totals: {
      views: series.reduce((sum, d) => sum + d.views, 0),
      visitors: series.reduce((sum, d) => sum + d.visitors, 0),
      viewsToday: today.views,
      visitorsToday: today.visitors,
      liveVisitors: Number(live?.live) || 0,
    },
    daily: series,
    pages: plain(pages),
    referrers: plain(referrers),
    countries: countries.map((row) => ({
      label: row.label ? countryName(row.label) : "Unknown",
      detail: row.label,
      ...counts(row),
    })),
    devices: devices.map((row) => ({
      label: DEVICE_LABELS[row.label ?? ""] ?? row.label ?? "Unknown",
      detail: null,
      ...counts(row),
    })),
    browsers: plain(browsers),
    campaigns: campaigns.map((row) => ({
      source: row.source,
      medium: row.medium,
      campaign: row.campaign,
      ...counts(row),
    })),
  };
}
