/**
 * Visit counting without cookies: the rules for what a page view records.
 *
 * The beacon (components/VisitBeacon.tsx) sends the path, the referrer, the
 * screen width and campaign tags of each view; the collect route uses these
 * rules to decide whether the view counts and what is kept. Nothing kept
 * identifies a person: the address and user agent only feed a hash made with
 * a salt that changes every UTC day (see analytics-store.ts).
 *
 * The module has no imports, so the rules are testable on their own and the
 * admin page can use the shared types in the browser.
 */

/** Date ranges the admin report offers, in days ending today (UTC). */
export const ANALYTICS_RANGE_DAYS = [7, 30, 90] as const;
export type AnalyticsRangeDays = (typeof ANALYTICS_RANGE_DAYS)[number];
export const DEFAULT_ANALYTICS_RANGE_DAYS: AnalyticsRangeDays = 30;

/** Page views older than this are deleted by the daily maintenance run. */
export const ANALYTICS_RETENTION_DAYS = 400;

/** Views accepted per address per minute. Reading is slower than this; a script is not. */
export const ANALYTICS_VIEWS_PER_MINUTE = 60;

/** A visitor with a view in this window counts as live in the admin report. */
export const ANALYTICS_LIVE_WINDOW_MINUTES = 30;

export type AnalyticsDevice = "mobile" | "tablet" | "desktop";

export interface AnalyticsDay {
  /** UTC day, YYYY-MM-DD. */
  day: string;
  views: number;
  visitors: number;
}

export interface AnalyticsRow {
  label: string;
  /** Secondary text, such as a country's ISO code. */
  detail: string | null;
  views: number;
  visitors: number;
}

export interface AnalyticsCampaignRow {
  source: string | null;
  medium: string | null;
  campaign: string | null;
  views: number;
  visitors: number;
}

export interface VisitAnalyticsReport {
  rangeDays: AnalyticsRangeDays;
  /** First and last UTC day of the range, YYYY-MM-DD; the last is today. */
  from: string;
  to: string;
  generatedAt: string;
  totals: {
    views: number;
    /** Distinct visitors per day, summed over the range. */
    visitors: number;
    viewsToday: number;
    visitorsToday: number;
    liveVisitors: number;
  };
  /** One entry per day of the range, oldest first, days without views included. */
  daily: AnalyticsDay[];
  pages: AnalyticsRow[];
  referrers: AnalyticsRow[];
  countries: AnalyticsRow[];
  devices: AnalyticsRow[];
  browsers: AnalyticsRow[];
  campaigns: AnalyticsCampaignRow[];
}

export function parseAnalyticsRange(value: unknown): AnalyticsRangeDays {
  const days = Number(value);
  return ANALYTICS_RANGE_DAYS.find((d) => d === days) ?? DEFAULT_ANALYTICS_RANGE_DAYS;
}

/** The UTC calendar day of `date`. Days, salts and the report all use UTC. */
export function utcDay(date: Date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

/** `day` (YYYY-MM-DD) moved by `delta` days. */
export function addUtcDays(day: string, delta: number): string {
  const [year, month, date] = day.split("-").map(Number);
  return utcDay(new Date(Date.UTC(year, month - 1, date + delta)));
}

/** Every day from `from` to `to`, with zeros where `rows` has no entry. */
export function fillDailySeries(
  from: string,
  to: string,
  rows: ReadonlyArray<AnalyticsDay>
): AnalyticsDay[] {
  const byDay = new Map(rows.map((row) => [row.day, row]));
  const out: AnalyticsDay[] = [];
  // Bounded so a malformed range can never loop for long.
  for (let day = from, i = 0; day <= to && i < 1000; day = addUtcDays(day, 1), i++) {
    const row = byDay.get(day);
    out.push({ day, views: row?.views ?? 0, visitors: row?.visitors ?? 0 });
  }
  return out;
}

// Control characters, DEL included: Postgres rejects NUL in text, and none of
// them belongs in a path or a label shown in the admin.
const CONTROL_CHARS = /[\u0000-\u001F\u007F]/g;

const MAX_PATH_LENGTH = 200;
const MAX_UTM_LENGTH = 100;

/**
 * The path a view is recorded under, or null when the view is not counted.
 *
 * Admin and API paths are never counted. A checkout is recorded as
 * /pay/[invoice] and a public profile (also reachable as /@name) as
 * /u/[username], so no invoice id or username is ever stored.
 */
export function normalizeAnalyticsPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let path = raw.trim().split(/[?#]/, 1)[0];
  if (!path.startsWith("/")) return null;
  try {
    path = decodeURIComponent(path);
  } catch {
    // A malformed escape is kept as sent; it is only ever displayed.
  }
  path = path.replace(CONTROL_CHARS, "").replace(/\/{2,}/g, "/");
  if (path.length > 1) path = path.replace(/\/+$/, "");

  const lower = path.toLowerCase();
  if (/^\/(?:admin|api)(?:\/|$)/.test(lower)) return null;
  if (/^\/pay\/./.test(lower)) return "/pay/[invoice]";
  if (/^\/u\/./.test(lower) || /^\/@./.test(lower)) return "/u/[username]";
  return path.slice(0, MAX_PATH_LENGTH);
}

/** A campaign tag as stored: no control characters, trimmed, at most 100 characters. */
export function cleanUtmValue(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  return raw.replace(CONTROL_CHARS, "").trim().slice(0, MAX_UTM_LENGTH) || null;
}

/**
 * Automated clients. The beacon only fires where JavaScript runs, so what
 * matters most are crawlers and tools that render pages (Googlebot, Bingbot,
 * Lighthouse, uptime checks with a browser, headless automation); the rest
 * covers requests forged against the endpoint.
 */
const BOT_USER_AGENT = new RegExp(
  [
    // Generic words. "Cubot" is a phone brand, not a bot.
    "(?<!cu)bot(?:\\b|[_-])",
    "crawl",
    "spider",
    "slurp",
    "scrap",
    "archiv",
    "fetch",
    "preview",
    "validator",
    "check",
    "scan",
    "monitor",
    "uptime",
    // Search, social and AI agents whose names do not say "bot".
    "google",
    "yandex",
    "facebookexternalhit",
    "meta-external",
    "embedly",
    "iframely",
    "vkshare",
    "daumoa",
    "qwantify",
    "yeti\\/",
    "chatgpt",
    "claude-",
    "anthropic",
    "perplexity",
    "cohere",
    "sitebulb",
    // Performance and availability tools.
    "lighthouse",
    "pagespeed",
    "gtmetrix",
    "pingdom",
    "ptst\\/",
    "speedcurve",
    "debugbear",
    "statuscake",
    "site24x7",
    "newrelic",
    "datadog",
    "nodeping",
    "catchpoint",
    "vercel",
    "cloudflare",
    // Headless and automated browsers.
    "headless",
    "phantomjs",
    "slimerjs",
    "selenium",
    "webdriver",
    "puppeteer",
    "playwright",
    "cypress",
    "jsdom",
    "htmlunit",
    // HTTP libraries and security scanners.
    "curl",
    "wget",
    "python",
    "go-http",
    "java\\/",
    "okhttp",
    "axios",
    "undici",
    "httpclient",
    "postman",
    "insomnia",
    "nmap",
    "nikto",
    "sqlmap",
    "nessus",
    "zgrab",
    "censys",
    "nuclei",
    "acunetix",
    "qualys",
  ].join("|"),
  "i"
);

export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  const ua = (userAgent || "").trim().slice(0, 512);
  // Every browser in use announces itself as "Mozilla/5.0"; scripts and HTTP
  // libraries usually do not, and an empty or tiny value is never a browser.
  if (ua.length < 30 || !/mozilla\/|^opera\//i.test(ua)) return true;
  return BOT_USER_AGENT.test(ua);
}

/**
 * Mobile, tablet or desktop. The user agent decides where it can; `touch`
 * separates an iPad, which asks for desktop sites with a Mac user agent, from
 * a Mac; the screen width only decides for user agents naming no known system.
 */
export function classifyDevice(
  userAgent: string,
  hints: { screenWidth?: number | null; touch?: boolean | null } = {}
): AnalyticsDevice {
  const ua = userAgent.slice(0, 512);
  if (/ipad|tablet|playbook|silk\/|kindle/i.test(ua)) return "tablet";
  if (/mobi|iphone|ipod|windows phone|blackberry|bb10|opera mini/i.test(ua)) return "mobile";
  // Android browsers say "Mobile" on phones only.
  if (/android/i.test(ua)) return "tablet";
  if (/macintosh/i.test(ua) && hints.touch) return "tablet";
  if (/windows nt|macintosh|cros|x11|linux/i.test(ua)) return "desktop";
  const width = Number(hints.screenWidth) || 0;
  if (width > 0 && width < 768) return "mobile";
  if (width >= 768 && width < 1100) return "tablet";
  return "desktop";
}

// Order matters: in-app browsers and Chromium-based browsers also carry the
// tokens of the engines they build on ("Chrome/", "Safari/").
const BROWSER_FAMILIES: ReadonlyArray<readonly [RegExp, string]> = [
  [/FBAN|FBAV|FB_IAB|FBIOS/, "Facebook"],
  [/Instagram/, "Instagram"],
  [/Edg(?:e|A|iOS)?\//, "Edge"],
  [/OPR\/|OPT\/|OPiOS\/|Opera/, "Opera"],
  [/SamsungBrowser\//, "Samsung Internet"],
  [/YaBrowser\//, "Yandex"],
  [/UCBrowser\//, "UC Browser"],
  [/Vivaldi\//, "Vivaldi"],
  [/DuckDuckGo\/|Ddg\//, "DuckDuckGo"],
  [/Silk\//, "Silk"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/; wv\)/, "Android WebView"],
  [/Chrome\/|CriOS\/|Chromium\//, "Chrome"],
  [/MSIE |Trident\//, "Internet Explorer"],
  [/Safari\/|iPhone|iPad|iPod/, "Safari"],
];

export function classifyBrowser(userAgent: string): string {
  const ua = userAgent.slice(0, 512);
  for (const [pattern, name] of BROWSER_FAMILIES) {
    if (pattern.test(ua)) return name;
  }
  return "Other";
}

/** The site's own host names: a referrer from them is a visit already counted. */
const SITE_HOSTS = ["payvify.io"];

function bareHost(host: string): string {
  return host.trim().toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
}

/**
 * The referring site's host, or null for a direct visit, a link from this
 * site, or anything that is not a web or app address. Only the host is kept:
 * the path and query of the page someone came from can identify them.
 */
export function parseReferrerHost(
  referrer: unknown,
  ownHosts: ReadonlyArray<string> = []
): string | null {
  if (typeof referrer !== "string" || !referrer.trim()) return null;
  let url: URL;
  try {
    url = new URL(referrer.trim());
  } catch {
    return null;
  }
  if (!["http:", "https:", "android-app:"].includes(url.protocol)) return null;
  const host = bareHost(url.hostname);
  if (!host || host.length > 253) return null;
  const own = [...SITE_HOSTS, ...ownHosts].map(bareHost).filter(Boolean);
  if (own.some((name) => host === name || host.endsWith(`.${name}`))) return null;
  return host;
}

const LOCAL_HOST =
  /^(?:localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[?::1\]?)$|\.(?:localhost|local|internal)$/;

/**
 * Whether a request to `hostname` is a visit to the public site. A local
 * development server and preview deployments use the production database;
 * their traffic is the team's own and is not counted.
 */
export function isCountedSiteHost(hostname: string, canonicalHost: string): boolean {
  const host = bareHost(hostname);
  return Boolean(host) && host === bareHost(canonicalHost) && !LOCAL_HOST.test(host);
}

/**
 * The visitor's country as an ISO 3166-1 alpha-2 code, or null when unknown.
 *
 * Behind Cloudflare, Vercel sees a Cloudflare edge server, so its country
 * header names the edge's country; Cloudflare's own header names the
 * visitor's. That header is believed only when the request really came
 * through Cloudflare (`viaCloudflare`, see client-ip.ts), as anyone can send
 * it straight to the deployment.
 */
export function resolveVisitorCountry(headers: Headers, viaCloudflare: boolean): string | null {
  const fromCloudflare = viaCloudflare ? headers.get("cf-ipcountry") : null;
  const raw = fromCloudflare ?? headers.get("x-vercel-ip-country");
  const code = (raw || "").trim().toUpperCase();
  // "XX" is Cloudflare's unknown; "T1" (Tor) and others fail the pattern.
  return /^[A-Z]{2}$/.test(code) && code !== "XX" ? code : null;
}
