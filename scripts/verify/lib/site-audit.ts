/**
 * Search-facing audit of one HTML page, as the earlier site-audit script did:
 * title at most 60 characters, description 70 to 160, exactly one h1, a
 * canonical link to the page's own URL (scheme, host and path), no noindex,
 * parseable JSON-LD, a preview image (og:image), no hreflang alternates,
 * heading levels that never skip one, alt text on every image, no Cloudflare
 * email-protection rewrite, and the internal links it contains. Plus sitemap
 * parsing and the duplicate titles and descriptions across pages.
 *
 * Pure: regular expressions over the HTML, no browser and no dependency.
 */

export const TITLE_MAX = 60;
export const DESCRIPTION_MIN = 70;
export const DESCRIPTION_MAX = 160;

/** What a page problem is about; the HTTP suite reports each kind as its own check. */
export type PageIssueKind =
  | "title"
  | "description"
  | "h1"
  | "canonical"
  | "noindex"
  | "json-ld"
  | "og-image"
  | "hreflang"
  | "headings"
  | "image-alt"
  | "email-rewrite"
  | "settings-token";

/**
 * A settings token written by the site ("{{fee_percent}}", "{{blocks:base,adj}}"),
 * valid or not, that reached the page raw. The names are the ones
 * src/lib/settings-text.ts renders; Liquid and Handlebars variables in code
 * samples ("{{ order.total }}", with spaces) are not matched.
 */
const SETTINGS_TOKEN_NAMES =
  "fee_percent|net_percent|fee_bps|net_bps|fee_limit|fee_limit_sales|wl_surcharge|wl_free_threshold|wl_total_percent|invoice_expiry|min_invoice|max_invoice|affiliate_share|affiliate_min_payout|network_count|coin_count|rail_count|confirmations|blocks|wait|fee_of|net_of|fee_units|net_units|wl_fee_of|wl_total_of|wl_months|affiliate_of|coin_list|network_list";
const RAW_SETTINGS_TOKEN = new RegExp(`\\{\\{(?:${SETTINGS_TOKEN_NAMES})(?=[:,}])[^{}\\s]{0,80}?\\}\\}`, "g");

/** Every raw settings token in the HTML (see RAW_SETTINGS_TOKEN). */
export function rawSettingsTokens(html: string): string[] {
  return html.includes("{{") ? [...html.matchAll(RAW_SETTINGS_TOKEN)].map((m) => m[0]) : [];
}

export interface PageIssue {
  kind: PageIssueKind;
  text: string;
}

export interface PageAudit {
  title: string;
  description: string;
  h1Count: number;
  canonical: string;
  noindex: boolean;
  jsonLdBlocks: number;
  jsonLdErrors: string[];
  ogImage: string;
  internalLinks: string[];
  /** Every problem, by kind. */
  issues: PageIssue[];
  /** The same problems as text. */
  problems: string[];
}

export interface AuditOptions {
  /**
   * The URL the canonical must name: the page's URL in the sitemap. Default:
   * the URL the page was fetched from. Scheme, host and path must match (a
   * trailing slash is ignored), so a canonical on another host, on http, or
   * on a preview domain is a problem.
   */
  canonicalUrl?: string;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-", hellip: "..." };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : whole;
    }
    return ENTITIES[code.toLowerCase()] ?? whole;
  });
}

/** Attributes of one tag's opening text, names in lower case. */
export function parseAttributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const inner = tag.replace(/^<\s*[a-zA-Z0-9]+/, "").replace(/\/?>$/, "");
  let m: RegExpExecArray | null;
  while ((m = re.exec(inner))) out[m[1].toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
  return out;
}

/** The HTML without scripts, styles, templates and comments (their text is not page content). */
export function stripNonContent(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<script\b[\s\S]*?<\/script>/gi, " ")
    .replace(/<style\b[\s\S]*?<\/style>/gi, " ")
    .replace(/<template\b[\s\S]*?<\/template>/gi, " ")
    .replace(/<noscript\b[\s\S]*?<\/noscript>/gi, " ");
}

/** The path of a URL without a trailing slash (the root stays "/"), for comparisons. */
export function normalisedPath(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, "");
    return path || "/";
  } catch {
    return url;
  }
}

/**
 * True when two URLs name the same page: same scheme, same host (and port),
 * same path ignoring a trailing slash. The query and fragment are not compared.
 */
export function sameCanonicalUrl(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.protocol === y.protocol && x.host.toLowerCase() === y.host.toLowerCase() && normalisedPath(x.toString()) === normalisedPath(y.toString());
  } catch {
    return false;
  }
}

/** The first place where heading levels skip one (h2 followed by h4), or null. */
export function headingJump(levels: readonly number[]): { from: number; to: number } | null {
  for (let k = 1; k < levels.length; k++) {
    if (levels[k] > levels[k - 1] + 1) return { from: levels[k - 1], to: levels[k] };
  }
  return null;
}

export function auditHtml(pageUrl: string, html: string, options: AuditOptions = {}): PageAudit {
  const issues: PageIssue[] = [];
  const issue = (kind: PageIssueKind, text: string) => issues.push({ kind, text });
  const head = (/<head\b[\s\S]*?<\/head>/i.exec(html) || [html])[0];
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(head) || /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, " ").trim() : "";
  let description = "";
  let canonical = "";
  let noindex = false;
  let ogImage = "";
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const a = parseAttributes(tag);
    if ((a.name || "").toLowerCase() === "description" && !description) description = (a.content || "").replace(/\s+/g, " ").trim();
    if ((a.name || "").toLowerCase() === "robots" && /noindex/i.test(a.content || "")) noindex = true;
    if ((a.property || a.name || "").toLowerCase() === "og:image" && !ogImage) ogImage = (a.content || "").trim();
  }
  let hreflang = 0;
  for (const tag of html.match(/<link\b[^>]*>/gi) || []) {
    const a = parseAttributes(tag);
    if ((a.rel || "").toLowerCase().split(/\s+/).includes("canonical") && !canonical) canonical = a.href || "";
    if ("hreflang" in a) hreflang++;
  }
  const content = stripNonContent(html);
  const h1Count = (content.match(/<h1[\s>]/gi) || []).length;
  const headingLevels = [...content.matchAll(/<h([1-6])[\s>]/gi)].map((m) => Number(m[1]));
  const imagesWithoutAlt = (content.match(/<img\b[^>]*>/gi) || []).filter((tag) => !("alt" in parseAttributes(tag))).length;

  const jsonLdErrors: string[] = [];
  let jsonLdBlocks = 0;
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (!/type\s*=\s*["']?application\/ld\+json/i.test(m[1])) continue;
    jsonLdBlocks++;
    try {
      JSON.parse(m[2]);
    } catch (err) {
      jsonLdErrors.push(err instanceof Error ? err.message.slice(0, 80) : "invalid JSON");
    }
  }

  const origin = (() => {
    try {
      return new URL(pageUrl).origin;
    } catch {
      return "";
    }
  })();
  const links = new Set<string>();
  for (const tag of content.match(/<a\b[^>]*>/gi) || []) {
    const href = parseAttributes(tag).href;
    if (!href || /^(mailto:|tel:|javascript:|#|data:)/i.test(href)) continue;
    try {
      const resolved = new URL(href, pageUrl);
      if (resolved.origin !== origin) continue;
      resolved.hash = "";
      resolved.search = "";
      links.add(resolved.toString());
    } catch {
      // not a URL
    }
  }

  if (!title) issue("title", "no <title>");
  else if (title.length > TITLE_MAX) issue("title", `title is ${title.length} characters (max ${TITLE_MAX}): "${title}"`);
  if (!description) issue("description", "no meta description");
  else if (description.length < DESCRIPTION_MIN || description.length > DESCRIPTION_MAX) {
    issue("description", `description is ${description.length} characters (${DESCRIPTION_MIN} to ${DESCRIPTION_MAX})`);
  }
  if (h1Count !== 1) issue("h1", `${h1Count} h1 elements (exactly one expected)`);
  const expected = options.canonicalUrl ?? pageUrl;
  if (!canonical) issue("canonical", "no canonical link");
  else {
    let resolved: URL | null = null;
    try {
      resolved = new URL(canonical, pageUrl);
    } catch {
      issue("canonical", `canonical "${canonical}" is not a URL`);
    }
    if (resolved && !sameCanonicalUrl(resolved.toString(), expected)) {
      issue("canonical", `canonical points to ${resolved.toString()}, not to this page (${expected})`);
    }
  }
  if (noindex) issue("noindex", "marked noindex although it is in the sitemap");
  for (const e of jsonLdErrors) issue("json-ld", `JSON-LD does not parse: ${e}`);
  if (!ogImage) issue("og-image", "no og:image preview image");
  if (hreflang) issue("hreflang", `${hreflang} hreflang alternate link(s); the site has one language`);
  const jump = headingJump(headingLevels);
  if (jump) issue("headings", `heading levels skip from <h${jump.from}> to <h${jump.to}>`);
  if (imagesWithoutAlt) issue("image-alt", `${imagesWithoutAlt} image(s) without an alt attribute`);
  if (/cdn-cgi\/l\/email-protection/i.test(html)) issue("email-rewrite", "a Cloudflare email-protection link (the address was rewritten)");
  const rawTokens = rawSettingsTokens(html);
  if (rawTokens.length) {
    issue("settings-token", `${rawTokens.length} settings token(s) shown raw: ${[...new Set(rawTokens)].slice(0, 5).join(", ")}`);
  }
  return {
    title,
    description,
    h1Count,
    canonical,
    noindex,
    jsonLdBlocks,
    jsonLdErrors,
    ogImage,
    internalLinks: [...links],
    issues,
    problems: issues.map((i) => i.text),
  };
}

/** Values shared by more than one page (duplicate titles or descriptions): value -> the pages. */
export function findDuplicates(entries: ReadonlyArray<{ url: string; value: string }>): Array<{ value: string; urls: string[] }> {
  const byValue = new Map<string, string[]>();
  for (const { url, value } of entries) {
    const key = value.trim();
    if (!key) continue;
    byValue.set(key, [...(byValue.get(key) ?? []), url]);
  }
  return [...byValue.entries()].filter(([, urls]) => urls.length > 1).map(([value, urls]) => ({ value, urls }));
}

/**
 * Whether every sitemap URL is on the site's own origin: https://payvify.io,
 * or the origin of the site under test (a preview), and all on one origin.
 * Returns the problems.
 */
export function sitemapOriginProblems(urls: readonly string[], baseUrl: string, productionOrigin = "https://payvify.io"): string[] {
  let baseOrigin = "";
  try {
    baseOrigin = new URL(baseUrl).origin;
  } catch {
    baseOrigin = "";
  }
  const allowed = new Set([productionOrigin, baseOrigin].filter(Boolean));
  const origins = new Set<string>();
  const foreign: string[] = [];
  for (const u of urls) {
    let origin = "";
    try {
      origin = new URL(u).origin;
    } catch {
      foreign.push(u);
      continue;
    }
    origins.add(origin);
    if (!allowed.has(origin)) foreign.push(u);
  }
  const problems: string[] = [];
  if (foreign.length) problems.push(`URLs not on ${[...allowed].join(" or ")}: ${foreign.slice(0, 10).join(", ")}${foreign.length > 10 ? ` (${foreign.length} in all)` : ""}`);
  if (origins.size > 1) problems.push(`URLs on more than one origin: ${[...origins].join(", ")}`);
  return problems;
}

/** The <loc> URLs of a sitemap (urlset or sitemapindex). */
export function extractSitemapUrls(xml: string): { urls: string[]; isIndex: boolean } {
  const isIndex = /<sitemapindex\b/i.test(xml);
  const urls = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));
  return { urls, isIndex };
}

/** Runs `work` over items with at most `concurrency` at a time, keeping order of results. */
export async function mapLimit<T, R>(items: readonly T[], concurrency: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await work(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, worker));
  return results;
}
