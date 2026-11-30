import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { auditHtml, decodeEntities, extractSitemapUrls, findDuplicates, headingJump, mapLimit, sameCanonicalUrl, sitemapOriginProblems } from "../lib/site-audit";
import { allowedTipSpread, judgeFallbackTips } from "../lib/endpoint-checks";
import { PinnedRpcPoolCache, installNetworkGuards, parsePublicFallbackUrls } from "../db/network-guard";
import { acceptPageCoverage, diffKeys, expectedMainnetRails, labelNamesCoin, networkPageCoverage } from "../lib/coverage";
import { generateTestAddresses } from "../db/fixtures";
import {
  isValidBitcoinAddress,
  isValidDogecoinAddress,
  isValidEvmAddressFormat,
  isValidLitecoinAddress,
  isValidSolanaAddress,
  isValidTronAddress,
} from "../../../src/lib/address-validation";

const ROOT = resolve(fileURLToPath(new URL("../../..", import.meta.url)));

const page = (head: string, body: string) => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const goodHead =
  '<title>Accept USDC Payments | Payvify</title><meta name="description" content="Accept USDC on Base, Solana, Polygon, Arbitrum and BNB Smart Chain, paid straight into your own wallet."><link rel="canonical" href="https://payvify.io/accept/usdc"><meta property="og:image" content="https://payvify.io/og?t=USDC"><script type="application/ld+json">{"@type":"WebPage"}</script>';

test("a well-formed page passes the page audit and its internal links are collected", () => {
  const a = auditHtml(
    "https://payvify.io/accept/usdc",
    page(goodHead, '<h1>Accept USDC</h1><a href="/networks/base#fees">Base</a><a href="https://payvify.io/docs?x=1">Docs</a><a href="https://other.example/">Out</a><a href="mailto:a@b.c">Mail</a><script>var s = "<h1>not counted</h1>";</script>')
  );
  assert.deepEqual(a.problems, []);
  assert.equal(a.h1Count, 1);
  assert.deepEqual(a.internalLinks.sort(), ["https://payvify.io/docs", "https://payvify.io/networks/base"]);
});

test("the page audit names each search problem", () => {
  const bad = auditHtml(
    "https://payvify.io/x",
    page(
      `<title>${"T".repeat(61)}</title><meta name="description" content="short"><meta name="robots" content="noindex"><link rel="canonical" href="https://payvify.io/y"><script type="application/ld+json">{"broken": </script>`,
      "<h1>a</h1><h1>b</h1>"
    )
  );
  const text = bad.problems.join("\n");
  for (const p of [/title is 61 characters/, /description is 5 characters/, /2 h1 elements/, /canonical points to https:\/\/payvify\.io\/y, not to this page/, /noindex/, /JSON-LD does not parse/]) {
    assert.match(text, p);
  }
  const empty = auditHtml("https://payvify.io/z", page("", "")).problems.join("\n");
  for (const p of [/no <title>/, /no meta description/, /0 h1/, /no canonical/, /no og:image/]) assert.match(empty, p);
  assert.equal(decodeEntities("Fees &amp; limits &#x27;0.5%&#39; &mdash;"), "Fees & limits '0.5%' -");
});

test("the canonical must name the page's sitemap URL: same scheme and host, not only the same path", () => {
  const withCanonical = (href: string) =>
    page(goodHead.replace('href="https://payvify.io/accept/usdc"', `href="${href}"`), "<h1>Accept USDC</h1>");
  const kinds = (href: string, fetchedFrom = "https://payvify.io/accept/usdc") =>
    auditHtml(fetchedFrom, withCanonical(href), { canonicalUrl: "https://payvify.io/accept/usdc" }).issues.filter((i) => i.kind === "canonical");
  assert.deepEqual(kinds("https://payvify.io/accept/usdc"), []);
  assert.deepEqual(kinds("https://payvify.io/accept/usdc/"), [], "a trailing slash is ignored");
  assert.deepEqual(kinds("https://PAYVIFY.io/accept/usdc"), [], "the host is compared without case");
  for (const wrong of [
    "https://payvify-git-main.vercel.app/accept/usdc",
    "http://payvify.io/accept/usdc",
    "http://localhost:3000/accept/usdc",
    "https://www.payvify.io/accept/usdc",
    "https://payvify.io/accept/usdt",
  ]) {
    assert.equal(kinds(wrong).length, 1, `passed: ${wrong}`);
  }
  // Fetched from a preview: a canonical on the preview host is wrong, the production URL is right.
  assert.deepEqual(kinds("https://payvify.io/accept/usdc", "https://preview.example.com/accept/usdc"), []);
  assert.equal(kinds("/accept/usdc", "https://preview.example.com/accept/usdc").length, 1, "a relative canonical resolves to the preview host");
  assert.equal(sameCanonicalUrl("https://payvify.io/", "https://payvify.io"), true);
  assert.equal(sameCanonicalUrl("https://payvify.io:443/a", "https://payvify.io/a"), true);
  assert.equal(sameCanonicalUrl("not a url", "https://payvify.io/a"), false);
});

test("the checks the earlier site audit made are back: preview image, hreflang, heading order, image alt, email rewrite", () => {
  const a = auditHtml(
    "https://payvify.io/x",
    page(
      '<title>Fine title</title><meta name="description" content="A description that is long enough to pass the seventy character minimum.">' +
        '<link rel="canonical" href="https://payvify.io/x"><link rel="alternate" hreflang="de" href="https://payvify.io/x?hl=de">',
      '<h1>One</h1><h2>Two</h2><h4>Four</h4><img src="/a.webp"><img src="/b.webp" alt=""><a href="/cdn-cgi/l/email-protection#abc">mail</a><script>var x = "<h6>";</script>'
    )
  );
  assert.deepEqual(a.issues.map((i) => i.kind).sort(), ["email-rewrite", "headings", "hreflang", "image-alt", "og-image"]);
  assert.match(a.problems.join("\n"), /heading levels skip from <h2> to <h4>/);
  assert.match(a.problems.join("\n"), /1 image\(s\) without an alt attribute/);
  // A heading problem is never counted as an h1 problem.
  assert.ok(!a.issues.some((i) => i.kind === "h1"));
  assert.deepEqual(headingJump([1, 2, 3, 2, 3, 4]), null);
  assert.deepEqual(headingJump([2, 1, 3]), { from: 1, to: 3 });
  assert.deepEqual(
    findDuplicates([
      { url: "https://payvify.io/a", value: "Same" },
      { url: "https://payvify.io/b", value: "Same " },
      { url: "https://payvify.io/c", value: "Other" },
      { url: "https://payvify.io/d", value: "" },
      { url: "https://payvify.io/e", value: "" },
    ]),
    [{ value: "Same", urls: ["https://payvify.io/a", "https://payvify.io/b"] }]
  );
});

test("the sitemap must list its pages on https://payvify.io, or on the preview under test, and on one origin only", () => {
  const urls = ["https://payvify.io/", "https://payvify.io/pricing"];
  assert.deepEqual(sitemapOriginProblems(urls, "https://payvify.io"), []);
  assert.deepEqual(sitemapOriginProblems(urls, "https://preview.example.com"), []);
  assert.deepEqual(sitemapOriginProblems(["https://preview.example.com/a"], "https://preview.example.com"), []);
  assert.equal(sitemapOriginProblems(["http://payvify.io/a"], "https://payvify.io").length, 1, "http is not the site's origin");
  assert.equal(sitemapOriginProblems(["https://payvify-git-x.vercel.app/a"], "https://payvify.io").length, 1);
  assert.equal(sitemapOriginProblems(["http://localhost:3000/a"], "https://payvify.io").length, 1);
  assert.match(sitemapOriginProblems(["https://payvify.io/a", "https://preview.example.com/b"], "https://preview.example.com").join("\n"), /more than one origin/);
});

test("a server fallback endpoint that stays silent fails the check and is named; tips must agree", () => {
  const ok = (url: string, tip: bigint) => ({ url, tip, ms: 50, error: "" });
  const pass = judgeFallbackTips("tron", [ok("https://api.trongrid.io", 100n), ok("https://tron-rpc.publicnode.com", 102n)]);
  assert.equal(pass.ok, true);
  assert.match(pass.details[0], /2 of 2 answered; spread 2 blocks \(allowed 40\)/);
  const silent = judgeFallbackTips("tron", [ok("https://tron-rpc.publicnode.com", 100n), { url: "https://api.trongrid.io", tip: null, ms: 20, error: "HTTP 429", retried: true }]);
  assert.equal(silent.ok, false, "one answering endpoint is not enough: the server would have no failover");
  assert.match(silent.details[0], /not answering: api\.trongrid\.io/);
  assert.match(silent.details.join("\n"), /HTTP 429 \(also on a second attempt\)/);
  assert.equal(judgeFallbackTips("bitcoin", [ok("https://mempool.space/api", 900_000n), ok("https://blockstream.info/api", 899_990n)]).ok, false, "10 blocks apart on Bitcoin");
  assert.equal(judgeFallbackTips("base", []).ok, false);
  assert.equal(allowedTipSpread("solana"), 300);
  assert.equal(allowedTipSpread("bitcoin"), 3);
  assert.equal(allowedTipSpread("base"), 60);
});

test("sitemaps and sitemap indexes are read", () => {
  assert.deepEqual(extractSitemapUrls("<urlset><url><loc>https://payvify.io/</loc></url><url><loc> https://payvify.io/a?x=1&amp;y=2 </loc></url></urlset>"), {
    urls: ["https://payvify.io/", "https://payvify.io/a?x=1&y=2"],
    isIndex: false,
  });
  assert.equal(extractSitemapUrls("<sitemapindex><sitemap><loc>https://payvify.io/s1.xml</loc></sitemap></sitemapindex>").isIndex, true);
});

test("mapLimit keeps order and never runs more than the limit at once", async () => {
  let running = 0;
  let peak = 0;
  const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    running--;
    return n * 2;
  });
  assert.deepEqual(out, [2, 4, 6, 8, 10, 12, 14]);
  assert.ok(peak <= 3);
});

test("the server's public fallback endpoints are read from rpc-manager.ts for every network", () => {
  const fallbacks = parsePublicFallbackUrls(readFileSync(join(ROOT, "src/lib/rpc-manager.ts"), "utf8"));
  for (const net of ["base", "polygon", "arbitrum", "bsc", "solana", "bitcoin", "litecoin", "dogecoin", "tron"]) {
    assert.ok((fallbacks[net] || []).length >= 1, `no fallback for ${net}`);
    assert.ok(fallbacks[net].every((u) => u.startsWith("https://")));
  }
});

test("the pinned RPC pool survives clear() and delete() and never names a database row", () => {
  const cache = new PinnedRpcPoolCache();
  cache.pin("base", ["https://mainnet.base.org"]);
  cache.clear();
  assert.equal(cache.delete("base"), false);
  const entry = cache.get("base");
  assert.ok(entry && entry.expiresAt > Date.now());
  assert.deepEqual(entry.candidates.map((c) => [c.id, c.url]), [[null, "https://mainnet.base.org"]]);
  // A test may point a pinned network elsewhere (a local chain copy); it stays pinned and id-less.
  cache.set("base", {
    expiresAt: 0,
    candidates: [{ id: "rpc_live_row" as unknown as null, label: "fork", url: "http://127.0.0.1:8545", priority: 1, failureCount: 0, inCooldown: false }],
  });
  cache.clear();
  const replaced = cache.get("base");
  assert.deepEqual(replaced?.candidates.map((c) => [c.id, c.url]), [[null, "http://127.0.0.1:8545"]]);
  assert.ok((replaced?.expiresAt ?? 0) > Date.now());
});

test("the network guard answers Telegram, email and AML locally, blocks other hosts and refuses broadcasts", async () => {
  const guard = installNetworkGuards({ allowHosts: ["mainnet.base.org"] });
  try {
    const tg = await fetch("https://api.telegram.org/botX/sendMessage", { method: "POST", body: JSON.stringify({ chat_id: 1, text: "hi" }) });
    assert.equal(((await tg.json()) as { ok: boolean }).ok, true);
    const mail = await fetch("https://api.resend.com/emails", { method: "POST", body: JSON.stringify({ to: ["a@b.c"], subject: "S" }) });
    assert.match(((await mail.json()) as { id: string }).id, /^verify-email-/);
    const aml = await fetch("https://public.chainalysis.com/api/v1/address/0xabc");
    assert.deepEqual(await aml.json(), { identifications: [] });
    await assert.rejects(fetch("https://example.com/"), /not allowed/);
    await assert.rejects(
      fetch("https://mainnet.base.org", { method: "POST", body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_sendRawTransaction", params: ["0x00"] }) }),
      /broadcast/
    );
    const http = await import("node:http");
    assert.throws(() => http.request("http://203.0.113.5/hook"), /other than this machine/);
    assert.equal(guard.traffic.telegram, 1);
    assert.equal(guard.traffic.resend.length, 1);
    assert.deepEqual(guard.traffic.blocked, ["example.com"]);
    assert.equal(guard.traffic.refusedWrites.length, 1);
  } finally {
    guard.restore();
  }
});

test("generated payout addresses pass the application's validators", () => {
  for (let i = 0; i < 20; i++) {
    const a = generateTestAddresses();
    assert.ok(isValidEvmAddressFormat(a.evm), a.evm);
    assert.ok(isValidSolanaAddress(a.solana), a.solana);
    assert.ok(isValidBitcoinAddress(a.bitcoin), a.bitcoin);
    assert.ok(isValidLitecoinAddress(a.litecoin), a.litecoin);
    assert.ok(isValidDogecoinAddress(a.dogecoin), a.dogecoin);
    assert.ok(isValidTronAddress(a.tron), a.tron);
  }
});

test("the coverage helpers find missing pages, networks and coins", () => {
  const networks = {
    base: { isTestnet: false, name: "Base Mainnet", shortName: "Base", supportedCurrencies: ["USDC", "ETH"], assets: {} },
    tron: { isTestnet: false, name: "TRON Mainnet", shortName: "TRON", supportedCurrencies: ["USDT"], assets: {} },
    base_sepolia: { isTestnet: true, name: "Base Sepolia", shortName: "Base Sepolia", supportedCurrencies: ["USDC"], assets: {} },
  };
  const rails = expectedMainnetRails(networks);
  assert.deepEqual(rails.map((r) => r.key), ["base:USDC", "base:ETH", "tron:USDT"]);
  assert.deepEqual(diffKeys(["a", "b"], ["b", "c", "c"]), { missing: ["a"], extra: ["c", "c"], duplicates: ["c"] });
  const networkPages = {
    base: { slug: "base", internalChainKey: "base", name: "Base", specs: { supportedTokens: ["Native Circle USDC"] } },
  };
  const net = networkPageCoverage(rails, networkPages);
  assert.deepEqual(net.networksWithoutPage, ["tron"]);
  assert.deepEqual(net.tokenProblems, [{ slug: "base", network: "base", missing: ["ETH"] }]);
  const accept = {
    usdc: { slug: "usdc", symbol: "USDC", supportedNetworks: [{ network: "Base Mainnet", chainSlug: "base" }, { network: "TRON Mainnet" }] },
    btc: { slug: "btc", symbol: "BTC", supportedNetworks: [] },
  };
  const coins = acceptPageCoverage(rails, accept, networkPages, networks);
  assert.deepEqual(coins.coinsWithoutPage, ["ETH", "USDT"]);
  assert.deepEqual(coins.pageProblems, [{ slug: "usdc", missing: [], extra: ["tron"], unknownRows: [] }]);
  assert.deepEqual(coins.pagesWithoutRail, ["/accept/btc (BTC)"]);
  assert.equal(labelNamesCoin("Polygon USDT0", "USDT"), true);
  assert.equal(labelNamesCoin("BEP-20 USDC (18 dec)", "USDC"), true);
  assert.equal(labelNamesCoin("Native Circle USDC", "USD"), false);
  assert.equal(labelNamesCoin("Circle EURC", "ETH"), false);
});
