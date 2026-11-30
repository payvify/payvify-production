import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  addUtcDays,
  classifyBrowser,
  classifyDevice,
  cleanUtmValue,
  fillDailySeries,
  isBotUserAgent,
  isCountedSiteHost,
  normalizeAnalyticsPath,
  parseAnalyticsRange,
  parseReferrerHost,
  resolveVisitorCountry,
  utcDay,
  type VisitAnalyticsReport,
} from "../src/lib/analytics";
import { isViaCloudflare } from "../src/lib/client-ip";
import { AdminAnalyticsClient } from "../src/components/AdminAnalyticsClient";

const UA = {
  chromeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  operaWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 OPR/116.0.0.0",
  yandexWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 YaBrowser/24.12.0.0 Safari/537.36",
  firefoxLinux: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  chromebook:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  ie11: "Mozilla/5.0 (Windows NT 10.0; WOW64; Trident/7.0; rv:11.0) like Gecko",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  safariIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  chromeIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  firefoxIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15",
  safariIpad:
    "Mozilla/5.0 (iPad; CPU OS 17_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1",
  chromeAndroidPhone:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  chromeAndroidTablet:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeAndroid:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 EdgA/131.0.0.0",
  samsungPhone:
    "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  firefoxAndroid: "Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0",
  firefoxAndroidTablet: "Mozilla/5.0 (Android 14; Tablet; rv:133.0) Gecko/133.0 Firefox/133.0",
  androidWebView:
    "Mozilla/5.0 (Linux; Android 13; SM-G991B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36",
  instagramAndroid:
    "Mozilla/5.0 (Linux; Android 13; SM-G991B Build/TP1A.220624.014; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0.6778.81 Mobile Safari/537.36 Instagram 358.0.0.51.97 Android (33/13; 420dpi; 1080x2176; samsung; SM-G991B; o1s; exynos2100; en_US; 663165405)",
  facebookIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.38.109;FBBV/628712212;FBDV/iPhone15,2;FBMD/iPhone;FBSN/iOS;FBSV/17.5;FBSS/3;FBID/phone;FBLC/en_US;FBOP/80]",
  kindle:
    "Mozilla/5.0 (Linux; Android 11; KFTRWI) AppleWebKit/537.36 (KHTML, like Gecko) Silk/131.3.1 like Chrome/131.0.6778.135 Safari/537.36",
  // A phone brand: its name contains "bot" but it is a person's browser.
  cubot:
    "Mozilla/5.0 (Linux; Android 11; CUBOT X50) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  cubotUnderscore:
    "Mozilla/5.0 (Linux; Android 12; CUBOT_P80) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
};

const BOTS: Record<string, string> = {
  googlebot:
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.69 Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
  googleInspection:
    "Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 (compatible; Google-InspectionTool/1.0;)",
  bingbot: "Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)",
  yandexbot: "Mozilla/5.0 (compatible; YandexBot/3.0; +http://yandex.com/bots)",
  baiduspider: "Mozilla/5.0 (compatible; Baiduspider/2.0; +http://www.baidu.com/search/spider.html)",
  applebot:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15 (Applebot/0.1; +http://www.apple.com/go/applebot)",
  ahrefs: "Mozilla/5.0 (compatible; AhrefsBot/7.0; +http://ahrefs.com/robot/)",
  semrush: "Mozilla/5.0 (compatible; SemrushBot/7~bl; +http://www.semrush.com/bot.html)",
  gptbot: "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.1; +https://openai.com/gptbot)",
  chatgptUser:
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
  claudebot:
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
  perplexity:
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; PerplexityBot/1.0; +https://perplexity.ai/perplexitybot)",
  discordbot: "Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)",
  facebookPreview: "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
  twitterbot: "Twitterbot/1.0",
  telegrambot: "TelegramBot (like TwitterBot)",
  headlessChrome:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
  lighthouse:
    "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Chrome-Lighthouse",
  pageSpeed:
    "Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36 Google Page Speed Insights",
  uptimeRobot: "Mozilla/5.0+(compatible; UptimeRobot/2.0; http://www.uptimerobot.com/)",
  pingdom: "Pingdom.com_bot_version_1.4_(http://www.pingdom.com/)",
  datadog:
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 DatadogSynthetics",
  vercel: "Mozilla/5.0 (compatible; vercel-screenshot/1.0; +https://vercel.com)",
  curl: "curl/8.5.0",
  python: "python-requests/2.32.3",
  node: "node",
  bareMozilla: "Mozilla/5.0",
  empty: "",
};

test("bot detection: crawlers, previews, monitors, headless browsers and scripts are left out", () => {
  for (const [name, ua] of Object.entries(BOTS)) {
    assert.equal(isBotUserAgent(ua), true, name);
  }
  assert.equal(isBotUserAgent(null), true, "no user agent at all");
  assert.equal(isBotUserAgent(undefined), true, "no user agent at all");
});

test("bot detection: real browsers are counted, including a phone brand named Cubot", () => {
  for (const [name, ua] of Object.entries(UA)) {
    assert.equal(isBotUserAgent(ua), false, name);
  }
});

test("device class from the user agent", () => {
  const cases: Array<[string, string]> = [
    [UA.chromeWindows, "desktop"],
    [UA.firefoxLinux, "desktop"],
    [UA.chromebook, "desktop"],
    [UA.safariMac, "desktop"],
    [UA.safariIphone, "mobile"],
    [UA.chromeAndroidPhone, "mobile"],
    [UA.samsungPhone, "mobile"],
    [UA.firefoxAndroid, "mobile"],
    [UA.instagramAndroid, "mobile"],
    [UA.facebookIphone, "mobile"],
    [UA.safariIpad, "tablet"],
    // Android browsers leave "Mobile" out on tablets.
    [UA.chromeAndroidTablet, "tablet"],
    [UA.firefoxAndroidTablet, "tablet"],
    [UA.kindle, "tablet"],
  ];
  for (const [ua, device] of cases) assert.equal(classifyDevice(ua), device, ua);
});

test("device class: an iPad with a Mac user agent is told apart by touch, unknown systems by width", () => {
  assert.equal(classifyDevice(UA.safariMac, { touch: true }), "tablet");
  assert.equal(classifyDevice(UA.safariMac, { touch: false, screenWidth: 1024 }), "desktop");
  // A desktop system stays desktop on a small screen.
  assert.equal(classifyDevice(UA.chromeWindows, { screenWidth: 400 }), "desktop");
  const unknown = "Mozilla/5.0 (Unknown Device; rv:1.0) Gecko/20100101 Firefox/120.0";
  assert.equal(classifyDevice(unknown, { screenWidth: 390 }), "mobile");
  assert.equal(classifyDevice(unknown, { screenWidth: 820 }), "tablet");
  assert.equal(classifyDevice(unknown, { screenWidth: 1920 }), "desktop");
  assert.equal(classifyDevice(unknown), "desktop");
});

test("browser family from the user agent", () => {
  const cases: Array<[string, string]> = [
    [UA.chromeWindows, "Chrome"],
    [UA.chromebook, "Chrome"],
    [UA.chromeAndroidPhone, "Chrome"],
    [UA.chromeIphone, "Chrome"],
    [UA.edgeWindows, "Edge"],
    [UA.edgeAndroid, "Edge"],
    [UA.operaWindows, "Opera"],
    [UA.yandexWindows, "Yandex"],
    [UA.samsungPhone, "Samsung Internet"],
    [UA.firefoxLinux, "Firefox"],
    [UA.firefoxAndroid, "Firefox"],
    [UA.firefoxIphone, "Firefox"],
    [UA.safariMac, "Safari"],
    [UA.safariIphone, "Safari"],
    [UA.safariIpad, "Safari"],
    [UA.androidWebView, "Android WebView"],
    [UA.instagramAndroid, "Instagram"],
    [UA.facebookIphone, "Facebook"],
    [UA.kindle, "Silk"],
    [UA.ie11, "Internet Explorer"],
    ["Mozilla/5.0 (PlayStation; PlayStation 5/6.50) AppleWebKit/605.1.15 (KHTML, like Gecko)", "Other"],
  ];
  for (const [ua, browser] of cases) assert.equal(classifyBrowser(ua), browser, ua);
});

test("paths: checkouts and profiles are grouped, so no invoice id or username is stored", () => {
  assert.equal(normalizeAnalyticsPath("/pay/inv_3f9a2c8d"), "/pay/[invoice]");
  assert.equal(normalizeAnalyticsPath("/pay/inv_3f9a2c8d/receipt?x=1"), "/pay/[invoice]");
  assert.equal(normalizeAnalyticsPath("/PAY/INV_ABC"), "/pay/[invoice]");
  assert.equal(normalizeAnalyticsPath("/u/alice"), "/u/[username]");
  assert.equal(normalizeAnalyticsPath("/u/alice/"), "/u/[username]");
  // The /@name address is rewritten to /u/name; the browser keeps showing /@name.
  assert.equal(normalizeAnalyticsPath("/@alice"), "/u/[username]");
  assert.equal(normalizeAnalyticsPath("/%40alice"), "/u/[username]");
  assert.equal(normalizeAnalyticsPath("/pay"), "/pay");
  assert.equal(normalizeAnalyticsPath("/u"), "/u");
});

test("paths: admin and API paths are never counted; the dashboard is", () => {
  for (const path of ["/admin", "/admin/", "/admin/analytics", "/Admin/Settings", "/api", "/api/health", "/%61dmin", "//admin"]) {
    assert.equal(normalizeAnalyticsPath(path), null, path);
  }
  assert.equal(normalizeAnalyticsPath("/dashboard"), "/dashboard");
  // Only the /admin and /api segments themselves are excluded.
  assert.equal(normalizeAnalyticsPath("/administrator"), "/administrator");
  assert.equal(normalizeAnalyticsPath("/apis"), "/apis");
});

test("paths: query, fragment, slashes, escapes and length", () => {
  assert.equal(normalizeAnalyticsPath("/"), "/");
  assert.equal(normalizeAnalyticsPath("///"), "/");
  assert.equal(normalizeAnalyticsPath("/blog/what-is-usdc/"), "/blog/what-is-usdc");
  assert.equal(normalizeAnalyticsPath("/blog?category=guides#top"), "/blog");
  assert.equal(normalizeAnalyticsPath("//blog///post"), "/blog/post");
  // Escaped letters are shown decoded (here Cyrillic "ru").
  assert.equal(normalizeAnalyticsPath("/blog/%D1%80%D1%83"), `/blog/${String.fromCharCode(0x440, 0x443)}`);
  assert.equal(normalizeAnalyticsPath("/broken%E0%A4%A"), "/broken%E0%A4%A");
  assert.equal(normalizeAnalyticsPath("/x\u0000y\u001f"), "/xy");
  assert.equal(normalizeAnalyticsPath(`/${"a".repeat(500)}`)?.length, 200);
  for (const bad of ["", "blog", "https://example.com/x", 42, null, undefined]) {
    assert.equal(normalizeAnalyticsPath(bad), null, String(bad));
  }
});

test("referrers: only the host is kept, and the site's own pages are not a referrer", () => {
  assert.equal(parseReferrerHost("https://www.google.com/search?q=payvify+gateway"), "google.com");
  assert.equal(parseReferrerHost("https://news.ycombinator.com/item?id=42"), "news.ycombinator.com");
  assert.equal(parseReferrerHost("https://EXAMPLE.com./a/b"), "example.com");
  assert.equal(parseReferrerHost("android-app://com.google.android.gm/"), "com.google.android.gm");
  assert.equal(parseReferrerHost("https://payvify.io/blog/x"), null);
  assert.equal(parseReferrerHost("https://www.payvify.io/"), null);
  assert.equal(parseReferrerHost("https://docs.payvify.io/start"), null);
  assert.equal(parseReferrerHost("https://notpayvify.io/"), "notpayvify.io");
  assert.equal(parseReferrerHost("http://localhost:3000/pricing", ["localhost"]), null);
  assert.equal(
    parseReferrerHost("https://payvify-git-main.vercel.app/", ["payvify-git-main.vercel.app"]),
    null
  );
  for (const bad of ["", "   ", "not a url", "javascript:alert(1)", "data:text/html,hi", "file:///etc/passwd", undefined, 7]) {
    assert.equal(parseReferrerHost(bad), null, String(bad));
  }
});

test("country: Cloudflare's header is believed only for requests that came through Cloudflare", () => {
  const headers = new Headers({ "cf-ipcountry": "DE", "x-vercel-ip-country": "NL" });
  assert.equal(resolveVisitorCountry(headers, true), "DE");
  assert.equal(resolveVisitorCountry(headers, false), "NL", "a direct request cannot pick its country");
  assert.equal(resolveVisitorCountry(new Headers({ "x-vercel-ip-country": "nl" }), true), "NL");
  assert.equal(resolveVisitorCountry(new Headers({ "cf-ipcountry": "XX", "x-vercel-ip-country": "NL" }), true), null);
  assert.equal(resolveVisitorCountry(new Headers({ "cf-ipcountry": "T1" }), true), null, "Tor");
  assert.equal(resolveVisitorCountry(new Headers({ "x-vercel-ip-country": "D3" }), false), null);
  assert.equal(resolveVisitorCountry(new Headers(), false), null);

  assert.equal(isViaCloudflare(new Headers({ "x-forwarded-for": "172.64.12.7" })), true);
  assert.equal(isViaCloudflare(new Headers({ "x-forwarded-for": "203.0.113.9" })), false);
});

test("site host: only the public site is counted, never a local or preview server", () => {
  assert.equal(isCountedSiteHost("payvify.io", "payvify.io"), true);
  assert.equal(isCountedSiteHost("www.payvify.io", "payvify.io"), true);
  assert.equal(isCountedSiteHost("PAYVIFY.IO", "www.payvify.io"), true);
  assert.equal(isCountedSiteHost("payvify-git-main.vercel.app", "payvify.io"), false);
  assert.equal(isCountedSiteHost("evil.example", "payvify.io"), false);
  assert.equal(isCountedSiteHost("localhost", "payvify.io"), false);
  // A local environment whose canonical address is itself local counts nothing.
  assert.equal(isCountedSiteHost("localhost", "localhost"), false);
  assert.equal(isCountedSiteHost("127.0.0.1", "127.0.0.1"), false);
  assert.equal(isCountedSiteHost("[::1]", "[::1]"), false);
});

test("campaign tags and the report range", () => {
  assert.equal(cleanUtmValue("  newsletter "), "newsletter");
  assert.equal(cleanUtmValue("spring\u0000sale"), "springsale");
  assert.equal(cleanUtmValue("   "), null);
  assert.equal(cleanUtmValue(""), null);
  assert.equal(cleanUtmValue(12), null);
  assert.equal(cleanUtmValue("x".repeat(300))?.length, 100);

  assert.equal(parseAnalyticsRange("7"), 7);
  assert.equal(parseAnalyticsRange(90), 90);
  assert.equal(parseAnalyticsRange("365"), 30);
  assert.equal(parseAnalyticsRange(null), 30);
  assert.equal(parseAnalyticsRange("abc"), 30);
});

test("days are UTC and every day of the range is present", () => {
  assert.equal(utcDay(new Date("2026-11-30T23:59:59.999Z")), "2026-11-30");
  assert.equal(addUtcDays("2026-03-01", -1), "2026-02-28");
  assert.equal(addUtcDays("2024-03-01", -1), "2024-02-29");
  assert.equal(addUtcDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addUtcDays("2026-11-30", -29), "2026-11-01");
  assert.deepEqual(fillDailySeries("2026-11-28", "2026-11-30", [{ day: "2026-11-29", views: 3, visitors: 2 }]), [
    { day: "2026-11-28", views: 0, visitors: 0 },
    { day: "2026-11-29", views: 3, visitors: 2 },
    { day: "2026-11-30", views: 0, visitors: 0 },
  ]);
  assert.deepEqual(fillDailySeries("2026-11-30", "2026-11-01", []), []);
});

const text = (html: string) =>
  html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

const report: VisitAnalyticsReport = {
  rangeDays: 7,
  from: "2026-11-24",
  to: "2026-11-30",
  generatedAt: "2026-11-30T14:05:09.000Z",
  totals: { views: 1234, visitors: 456, viewsToday: 80, visitorsToday: 1, liveVisitors: 3 },
  daily: fillDailySeries("2026-11-24", "2026-11-30", [
    { day: "2026-11-25", views: 600, visitors: 200 },
    { day: "2026-11-30", views: 80, visitors: 1 },
  ]),
  pages: [
    { label: "/", detail: null, views: 700, visitors: 300 },
    { label: "/pay/[invoice]", detail: null, views: 40, visitors: 30 },
  ],
  referrers: [{ label: "google.com", detail: null, views: 90, visitors: 85 }],
  countries: [
    { label: "Germany", detail: "DE", views: 500, visitors: 228 },
    { label: "Unknown", detail: null, views: 4, visitors: 4 },
  ],
  devices: [{ label: "Desktop", detail: null, views: 900, visitors: 300 }],
  browsers: [{ label: "Chrome", detail: null, views: 800, visitors: 250 }],
  campaigns: [],
};

test("admin page: figures, grouped pages, shares and empty states", () => {
  const page = text(renderToStaticMarkup(createElement(AdminAnalyticsClient, { initialReport: report })));
  assert.match(page, /Visitor Analytics/);
  assert.match(page, /Nov 24 to Nov 30, days in UTC\. Updated 14:05 UTC\./);
  assert.match(page, /Page views 1,234 Last 7 days/);
  assert.match(page, /Unique visitors 456 Counted once per day, summed/);
  assert.match(page, /Views today 80 1 visitor since 00:00 UTC/);
  assert.match(page, /Live visitors 3 Active in the last 30 minutes/);
  assert.match(page, /\/pay\/\[invoice\] 30 40/);
  assert.match(page, /google\.com 85 90/);
  assert.match(page, /Germany DE 228 500 50%/);
  assert.match(page, /No tagged visits in this range\./);
  assert.match(page, /Busiest day: Nov 25, with 600 page views\./);
  assert.match(page, /Daily figures as a table/);
  assert.match(page, /Page views are deleted after 400 days\./);
});

test("admin page: a failed first load shows a notice instead of figures", () => {
  const page = text(renderToStaticMarkup(createElement(AdminAnalyticsClient, { initialReport: null })));
  assert.match(page, /Visit statistics could not be loaded\. Try again in a moment\./);
  assert.doesNotMatch(page, /Unique visitors/);
});
