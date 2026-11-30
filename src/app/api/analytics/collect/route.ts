import { z } from "zod";
import { checkRateLimit } from "@/lib/db";
import { extractClientIp, sha256Hex } from "@/lib/security";
import { isViaCloudflare } from "@/lib/client-ip";
import { SITE_BASE_URL } from "@/lib/schema";
import {
  ANALYTICS_VIEWS_PER_MINUTE,
  classifyBrowser,
  classifyDevice,
  cleanUtmValue,
  isBotUserAgent,
  isCountedSiteHost,
  normalizeAnalyticsPath,
  parseReferrerHost,
  resolveVisitorCountry,
  utcDay,
} from "@/lib/analytics";
import { getDailyAnalyticsSalt, recordPageView } from "@/lib/analytics-store";

/**
 * Page-view beacon (components/VisitBeacon.tsx). Everything the beacon can
 * send is answered 204 with no body, recorded or not: it never reads the
 * answer, and a dropped view (a bot, an admin path, a burst past the limit)
 * must not show up as an error in a visitor's console. Only a malformed body,
 * which the beacon never sends, gets an error status.
 */

const MAX_BODY_CHARS = 4096;

const CollectSchema = z.object({
  path: z.string().min(1).max(2048),
  referrer: z.string().max(2048).optional(),
  width: z.number().finite().min(0).max(100_000).optional(),
  touch: z.boolean().optional(),
  utm_source: z.string().max(512).optional(),
  utm_medium: z.string().max(512).optional(),
  utm_campaign: z.string().max(512).optional(),
});

const noContent = () => new Response(null, { status: 204 });

function hostOf(value: string): string | null {
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

let loggedFailure = false;

export async function POST(request: Request) {
  const requestHost = new URL(request.url).hostname;
  const canonicalHost = hostOf(SITE_BASE_URL) ?? "payvify.io";
  if (!isCountedSiteHost(requestHost, canonicalHost)) return noContent();

  // A browser names the page that sent the request; another site's pages
  // cannot add views by posting here.
  const origin = request.headers.get("origin");
  if (origin && hostOf(origin) !== requestHost) return noContent();

  const userAgent = request.headers.get("user-agent") || "";
  if (isBotUserAgent(userAgent)) return noContent();

  if (Number(request.headers.get("content-length") || 0) > MAX_BODY_CHARS) {
    return new Response(null, { status: 413 });
  }
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_BODY_CHARS) return new Response(null, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  const parsed = CollectSchema.safeParse(body);
  if (!parsed.success) return new Response(null, { status: 400 });

  const path = normalizeAnalyticsPath(parsed.data.path);
  if (!path) return noContent();

  const ip = extractClientIp(request.headers);
  const day = utcDay();
  try {
    const salt = await getDailyAnalyticsSalt(day);
    // The counter is keyed by a hash under the same daily salt, so even the
    // rate-limit table never holds the address.
    const limit = await checkRateLimit(
      `pv:${sha256Hex(`${salt}|rate|${ip}`).slice(0, 32)}`,
      ANALYTICS_VIEWS_PER_MINUTE,
      60_000
    );
    if (!limit.allowed) return noContent();

    await recordPageView({
      day,
      path,
      referrerHost: parseReferrerHost(parsed.data.referrer, [canonicalHost, requestHost]),
      country: resolveVisitorCountry(request.headers, isViaCloudflare(request.headers)),
      device: classifyDevice(userAgent, {
        screenWidth: parsed.data.width,
        touch: parsed.data.touch,
      }),
      browser: classifyBrowser(userAgent),
      visitorHash: sha256Hex(`${salt}|${ip}|${userAgent}`).slice(0, 32),
      utmSource: cleanUtmValue(parsed.data.utm_source),
      utmMedium: cleanUtmValue(parsed.data.utm_medium),
      utmCampaign: cleanUtmValue(parsed.data.utm_campaign),
    });
  } catch (err) {
    // Logged once per instance: if the table is missing, every view would
    // otherwise repeat the same line.
    if (!loggedFailure) {
      loggedFailure = true;
      console.error(
        "[Payvify Analytics] A page view could not be recorded:",
        err instanceof Error ? err.message : err
      );
    }
  }
  return noContent();
}
