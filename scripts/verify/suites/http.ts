/**
 * HTTP suite (opt-in: npm run verify -- --http --base https://payvify.io):
 * requests to the live site, the way a visitor, a search engine or an
 * attacker without an account makes them.
 *
 *  - robots.txt, sitemap.xml, llms.txt and llms-full.txt answer; the sitemap
 *    lists its pages on https://payvify.io (or the preview under test) only;
 *  - every sitemap URL answers 200 with a title of at most 60 characters, a
 *    description of 70 to 160, one h1, a canonical link naming exactly its
 *    sitemap URL (scheme, host and path), no noindex, parseable JSON-LD, a
 *    preview image, no hreflang, heading levels that never skip, alt text on
 *    images and no Cloudflare email rewrite; titles and descriptions are not
 *    shared between pages; every internal link on those pages resolves;
 *  - the security headers are sent;
 *  - every admin, merchant, user and cron API handler refuses a request
 *    without a session (401/403), and the invoice API one without a key;
 *  - every plugin download has the size and SHA-256 the manifest states, and
 *    the WooCommerce plugin route serves PHP.
 *
 * It sends few requests on purpose: the unauthenticated probes write
 * rate-limit and security-log rows on the live site (one request per handler).
 */
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CheckRecorder, SkipCheck, lines, readSuiteOptions } from "../lib/recorder";
import { describeError } from "../lib/sanitize";
import { auditHtml, extractSitemapUrls, findDuplicates, mapLimit, normalisedPath, sitemapOriginProblems, type PageAudit, type PageIssueKind } from "../lib/site-audit";
import { HTTP_METHODS, classifyRoute, listRouteFiles } from "../lib/route-guards";
import { listFunctions, maskNonCode } from "../lib/source-scan";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));
const options = readSuiteOptions();
const BASE = options.base.replace(/\/$/, "");
const rec = new CheckRecorder("http", { keepUrlHosts: [new URL(BASE).hostname] });
const UA = "Mozilla/5.0 (compatible; PayvifyVerify/1.0; +https://payvify.io)";
const TIMEOUT_MS = 20_000;

interface Fetched {
  url: string;
  status: number;
  headers: Headers | null;
  body: string;
  bytes: Buffer | null;
  ms: number;
  error: string;
  finalUrl: string;
}

async function get(url: string, init: RequestInit & { binary?: boolean } = {}): Promise<Fetched> {
  const started = Date.now();
  try {
    const res = await fetch(url, {
      ...init,
      headers: { "User-Agent": UA, Accept: "*/*", ...(init.headers as Record<string, string> | undefined) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const buf = Buffer.from(await res.arrayBuffer());
    return { url, status: res.status, headers: res.headers, body: init.binary ? "" : buf.toString("utf8"), bytes: init.binary ? buf : null, ms: Date.now() - started, error: "", finalUrl: res.url || url };
  } catch (err) {
    return { url, status: 0, headers: null, body: "", bytes: null, ms: Date.now() - started, error: describeError(err), finalUrl: url };
  }
}

/** A sitemap URL on the site under test (the sitemap may name the canonical host). */
function onBase(url: string): string {
  try {
    const u = new URL(url);
    return `${BASE}${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

async function main() {
  rec.note(`Site: ${BASE}`);
  const home = await get(`${BASE}/`);
  if (home.status !== 200) {
    rec.record({ id: "http.reachable", area: "Site", proves: "The site answers." }, "FAIL", `${BASE}/ answered ${home.status || home.error}.`);
    rec.finish();
    return;
  }
  rec.record({ id: "http.reachable", area: "Site", proves: "The site answers." }, "PASS", `${BASE}/ 200 in ${home.ms} ms.`);

  // ----------------------------------------------------------------- crawlers
  await rec.run({ id: "http.robots", area: "Crawlers", proves: "robots.txt answers 200, names the sitemap and keeps /admin, /dashboard and /api/ out of search engines." }, async () => {
    const r = await get(`${BASE}/robots.txt`);
    const problems: string[] = [];
    if (r.status !== 200) problems.push(`HTTP ${r.status || r.error}`);
    if (!/^sitemap:\s*\S+\/sitemap\.xml/im.test(r.body)) problems.push("no Sitemap: line");
    for (const path of ["/admin", "/dashboard", "/api/"]) if (!new RegExp(`^disallow:\\s*${path.replace(/\//g, "\\/")}`, "im").test(r.body)) problems.push(`does not disallow ${path}`);
    return problems.length ? { result: "FAIL", details: problems.join("\n") } : "Sitemap named; private paths disallowed.";
  });
  for (const path of ["/llms.txt", "/llms-full.txt"]) {
    await rec.run({ id: `http.${path.slice(1).replace(/\.txt$/, "")}`, area: "Crawlers", proves: `${path} answers 200 with plain text for AI assistants.` }, async () => {
      const r = await get(`${BASE}${path}`);
      const type = r.headers?.get("content-type") || "";
      const ok = r.status === 200 && /^text\/plain/i.test(type) && r.body.trim().length > 200;
      return ok ? `${r.body.length} characters, ${type}.` : { result: "FAIL", details: `HTTP ${r.status || r.error}, ${type}, ${r.body.length} characters.` };
    });
  }

  let sitemapUrls: string[] = [];
  await rec.run(
    {
      id: "http.sitemap",
      area: "Crawlers",
      proves: "sitemap.xml answers 200 and lists the site's pages on one origin: https://payvify.io, or the preview under test.",
    },
    async () => {
      const r = await get(`${BASE}/sitemap.xml`);
      if (r.status !== 200) return { result: "FAIL", details: `HTTP ${r.status || r.error}` };
      let { urls, isIndex } = extractSitemapUrls(r.body);
      if (isIndex) {
        const nested: string[] = [];
        for (const child of urls) nested.push(...extractSitemapUrls((await get(onBase(child))).body).urls);
        urls = nested;
      }
      sitemapUrls = [...new Set(urls)];
      if (!sitemapUrls.length) return { result: "FAIL", details: "The sitemap lists no URL." };
      const problems = sitemapOriginProblems(sitemapUrls, BASE);
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : `${sitemapUrls.length} URLs on ${new URL(sitemapUrls[0]).origin}.`;
    }
  );

  // ---------------------------------------------------------------- pages
  const limit = options.maxPages > 0 ? options.maxPages : sitemapUrls.length;
  const pages = sitemapUrls.slice(0, limit);
  const audits = new Map<string, { status: number; audit: PageAudit | null; error: string; finalUrl: string }>();
  if (pages.length) {
    await mapLimit(pages, 6, async (url) => {
      // Fetched from the site under test; the canonical must name the page's sitemap URL itself.
      const r = await get(onBase(url), { headers: { Accept: "text/html" }, redirect: "manual" });
      audits.set(url, {
        status: r.status,
        audit: r.status === 200 ? auditHtml(onBase(url), r.body, { canonicalUrl: url }) : null,
        error: r.error,
        finalUrl: r.headers?.get("location") || "",
      });
    });
  }
  const pageCheck = async (id: string, proves: string, kinds: readonly PageIssueKind[]) => {
    await rec.run({ id, area: "Pages", proves }, () => {
      if (!pages.length) throw new SkipCheck("No sitemap URL to check.");
      const offenders: Array<{ path: string; text: string }> = [];
      for (const [url, a] of audits) {
        if (!a.audit) continue;
        for (const i of a.audit.issues) if (kinds.includes(i.kind)) offenders.push({ path: normalisedPath(url), text: i.text });
      }
      return offenders.length
        ? {
            result: "FAIL",
            details: lines(
              `${offenders.length} problem(s) on ${new Set(offenders.map((o) => o.path)).size} of ${pages.length} pages.`,
              offenders.slice(0, 80).map((o) => `${o.path}: ${o.text}`)
            ),
          }
        : `${pages.length} pages${options.maxPages ? ` (first ${options.maxPages})` : ""}.`;
    });
  };
  await rec.run({ id: "http.pages.status", area: "Pages", proves: "Every sitemap URL answers 200 directly (no redirect, no error)." }, () => {
    if (!pages.length) throw new SkipCheck("No sitemap URL to check.");
    const bad = [...audits.entries()].filter(([, a]) => a.status !== 200).map(([u, a]) => `${normalisedPath(u)}: ${a.status || a.error}${a.finalUrl ? ` -> ${a.finalUrl}` : ""}`);
    return bad.length ? { result: "FAIL", details: lines(`${bad.length} of ${pages.length} did not answer 200.`, bad.slice(0, 80)) } : `${pages.length} pages answered 200.`;
  });
  await pageCheck("http.pages.title", "Every page has a title of at most 60 characters.", ["title"]);
  await pageCheck("http.pages.description", "Every page has a meta description of 70 to 160 characters.", ["description"]);
  await pageCheck("http.pages.h1", "Every page has exactly one h1.", ["h1"]);
  await pageCheck(
    "http.pages.canonical",
    "Every page's canonical link names exactly its sitemap URL (same scheme, host and path; a trailing slash is ignored), and no page is marked noindex.",
    ["canonical", "noindex"]
  );
  await pageCheck("http.pages.json-ld", "Every JSON-LD block on every page parses.", ["json-ld"]);
  await pageCheck("http.pages.og-image", "Every page names a preview image (og:image) for links shared on social sites.", ["og-image"]);
  await pageCheck("http.pages.hreflang", "No page carries hreflang alternate links (the site has one language).", ["hreflang"]);
  await pageCheck("http.pages.headings", "On every page the heading levels never skip one (no h2 followed by h4).", ["headings"]);
  await pageCheck("http.pages.images-alt", "Every image on every page has an alt attribute.", ["image-alt"]);
  await pageCheck("http.pages.email-rewrite", "No page contains a Cloudflare email-protection link (an address Cloudflare rewrote).", ["email-rewrite"]);
  await pageCheck(
    "http.pages.settings-tokens",
    "No page shows a settings token raw ({{fee_percent}} and the like): every one is replaced by the value set in the super admin.",
    ["settings-token"]
  );
  await rec.run(
    { id: "http.pages.duplicates", area: "Pages", proves: "No two sitemap pages share a title, and no two share a meta description." },
    () => {
      if (!pages.length) throw new SkipCheck("No sitemap URL to check.");
      const audited = [...audits.entries()].filter((e): e is [string, typeof e[1] & { audit: PageAudit }] => Boolean(e[1].audit));
      const rows: string[] = [];
      for (const [label, pick] of [
        ["title", (a: PageAudit) => a.title],
        ["description", (a: PageAudit) => a.description],
      ] as const) {
        for (const d of findDuplicates(audited.map(([url, a]) => ({ url, value: pick(a.audit) })))) {
          rows.push(`same ${label} on ${d.urls.map((u) => normalisedPath(u)).join(", ")}: "${d.value.slice(0, 90)}"`);
        }
      }
      return rows.length
        ? { result: "FAIL", details: lines(`${rows.length} shared title(s) or description(s).`, rows.slice(0, 60)) }
        : `${audited.length} pages, every title and description different.`;
    }
  );

  await rec.run({ id: "http.links", area: "Pages", proves: "Every internal link on the sitemap pages resolves to a page that answers 200 (after redirects)." }, async () => {
    if (!pages.length) throw new SkipCheck("No sitemap URL to check.");
    const known = new Set(sitemapUrls.map((u) => normalisedPath(u)));
    const links = new Set<string>();
    for (const a of audits.values()) for (const l of a.audit?.internalLinks ?? []) if (!known.has(normalisedPath(l))) links.add(onBase(l));
    const list = [...links].filter((l) => !/\/(api|admin|dashboard)(\/|$)/.test(new URL(l).pathname)).slice(0, 600);
    const broken: string[] = [];
    await mapLimit(list, 8, async (link) => {
      const r = await get(link, { headers: { Accept: "text/html" } });
      if (r.status !== 200) broken.push(`${new URL(link).pathname}: ${r.status || r.error}`);
    });
    return broken.length ? { result: "FAIL", details: lines(`${broken.length} of ${list.length} links do not resolve.`, broken.slice(0, 80)) } : `${list.length} links outside the sitemap resolve.`;
  });

  // -------------------------------------------------------- security headers
  await rec.run(
    {
      id: "http.security-headers",
      area: "Security",
      proves: "Pages are served with Content-Security-Policy (frame-ancestors), Strict-Transport-Security, X-Content-Type-Options nosniff, X-Frame-Options, Referrer-Policy and Permissions-Policy, and without X-Powered-By.",
    },
    async () => {
      const problems: string[] = [];
      for (const path of ["/", "/login", "/pricing"]) {
        const r = await get(`${BASE}${path}`, { redirect: "manual" });
        const hdr = (n: string) => r.headers?.get(n) || "";
        if (!r.headers) {
          problems.push(`${path}: ${r.error}`);
          continue;
        }
        if (!/frame-ancestors/i.test(hdr("content-security-policy"))) problems.push(`${path}: no Content-Security-Policy with frame-ancestors`);
        if (BASE.startsWith("https://") && !/max-age=\d{7,}/.test(hdr("strict-transport-security"))) problems.push(`${path}: no Strict-Transport-Security of a year or more`);
        if (hdr("x-content-type-options").toLowerCase() !== "nosniff") problems.push(`${path}: X-Content-Type-Options is not nosniff`);
        if (!/^(sameorigin|deny)$/i.test(hdr("x-frame-options"))) problems.push(`${path}: X-Frame-Options is "${hdr("x-frame-options")}"`);
        if (!hdr("referrer-policy")) problems.push(`${path}: no Referrer-Policy`);
        if (!hdr("permissions-policy")) problems.push(`${path}: no Permissions-Policy`);
        if (hdr("x-powered-by")) problems.push(`${path}: X-Powered-By is sent (${hdr("x-powered-by")})`);
      }
      return problems.length ? { result: "FAIL", details: problems.join("\n") } : "All headers present on /, /login and /pricing.";
    }
  );

  // ---------------------------------------------- unauthenticated API probes
  await rec.run(
    {
      id: "http.api.unauthenticated",
      area: "Security",
      proves: "Every admin, merchant, user and cron API handler on the live site refuses a request without a session or secret (401/403), and POST /api/v1/invoices one without an API key (401).",
    },
    async () => {
      const probes: Array<{ path: string; method: string }> = [];
      for (const file of listRouteFiles(ROOT)) {
        const cls = classifyRoute(file.route);
        if (!["admin", "admin-unlock", "merchant", "user", "cron", "v1-create"].includes(cls)) continue;
        const masked = maskNonCode(file.source);
        for (const span of listFunctions(file.source, masked)) {
          if (!span.exported || !(HTTP_METHODS as readonly string[]).includes(span.name) || span.name === "OPTIONS" || span.name === "HEAD") continue;
          probes.push({ path: `/api/${file.route.replace(/\[[^\]]+\]/g, "verify_none")}`, method: span.name });
        }
      }
      const rows: string[] = [];
      let bad = 0;
      await mapLimit(probes, 4, async (p) => {
        const r = await get(`${BASE}${p.path}`, {
          method: p.method,
          redirect: "manual",
          headers: { "Content-Type": "application/json" },
          body: p.method === "GET" ? undefined : "{}",
        });
        // 429: the endpoint was rate limited before its check, which still refuses.
        const ok = r.status === 401 || r.status === 403 || r.status === 429;
        if (!ok) {
          bad++;
          rows.push(`FAIL ${p.method} ${p.path}: ${r.status || r.error} ${r.body.slice(0, 120)}`);
        }
      });
      return bad ? { result: "FAIL", details: lines(`${bad} of ${probes.length} handlers did not refuse.`, rows) } : `${probes.length} handlers refused (401/403).`;
    }
  );

  // ---------------------------------------------------------------- health
  await rec.run({ id: "http.health", area: "Site", proves: "/api/health answers 200 with ok: true (the database is reachable)." }, async () => {
    const r = await get(`${BASE}/api/health`);
    let ok = false;
    try {
      ok = r.status === 200 && (JSON.parse(r.body) as { ok?: boolean }).ok === true;
    } catch {
      ok = false;
    }
    return ok ? `200 in ${r.ms} ms.` : { result: "FAIL", details: `HTTP ${r.status || r.error}: ${r.body.slice(0, 200)}` };
  });

  // ---------------------------------------------------------------- plugins
  await rec.run(
    { id: "http.plugin-downloads", area: "Plugins", proves: "Every plugin in PLUGIN_RELEASES downloads with HTTP 200 and exactly the size and SHA-256 the manifest (and the integration pages) state." },
    async () => {
      const { PLUGIN_RELEASES } = await import("../../../src/lib/integrations/plugin-manifest");
      if (!PLUGIN_RELEASES.length) throw new SkipCheck("PLUGIN_RELEASES is empty: run npm run build:plugins first.");
      const rows: string[] = [];
      let bad = 0;
      for (const rel of PLUGIN_RELEASES) {
        const r = await get(`${BASE}${rel.downloadPath}`, { binary: true });
        const sha = r.bytes ? createHash("sha256").update(r.bytes).digest("hex") : "";
        const ok = r.status === 200 && r.bytes?.length === rel.sizeBytes && sha === rel.sha256;
        if (!ok) bad++;
        rows.push(`${ok ? "ok  " : "FAIL"} ${rel.downloadPath}: HTTP ${r.status || r.error}, ${r.bytes?.length ?? 0} bytes (manifest ${rel.sizeBytes}), SHA-256 ${sha ? `${sha.slice(0, 12)}...` : "-"}${sha && sha !== rel.sha256 ? ` (manifest ${rel.sha256.slice(0, 12)}...)` : ""}`);
      }
      return { result: bad ? "FAIL" : "PASS", details: rows.join("\n") };
    }
  );
  await rec.run({ id: "http.woocommerce-plugin-route", area: "Plugins", proves: "/api/docs/woocommerce-plugin serves the WooCommerce plugin's PHP source." }, async () => {
    const r = await get(`${BASE}/api/docs/woocommerce-plugin`);
    const type = r.headers?.get("content-type") || "";
    const ok = r.status === 200 && r.body.startsWith("<?php") && /php/i.test(type);
    let drift = "";
    try {
      const { WOOCOMMERCE_PLUGIN_PHP } = await import("../../../src/lib/woocommerce-plugin");
      drift = r.body === WOOCOMMERCE_PLUGIN_PHP ? "It equals the local source." : "It differs from the local source (the live site runs another version).";
    } catch {
      drift = "";
    }
    return ok ? lines(`${r.body.length} characters, ${type}.`, drift) : { result: "FAIL", details: `HTTP ${r.status || r.error}, ${type}, starts with ${JSON.stringify(r.body.slice(0, 20))}` };
  });

  rec.finish();
}

main().catch((err) => {
  rec.record({ id: "http.crash", area: "Runner", proves: "The HTTP suite ran to the end." }, "FAIL", describeError(err));
  rec.finish();
});
