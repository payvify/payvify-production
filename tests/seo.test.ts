import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildPageMetadata,
  buildSearchTitle,
  clampDescription,
  stripBrandSuffix,
} from "../src/lib/schema";
import { buildOgImagePath, normalizeOgText, ogKickerForPath, verifyOgText } from "../src/lib/og";
import { ProtectedEmail, withProtectedEmails } from "../src/components/ProtectedEmail";
import { CONTENT_SEO_METADATA_CHANGES } from "../src/lib/content-seo-metadata";
import { BYLINE_REPLACEMENTS, TEAM_BYLINES, isTeamByline } from "../src/lib/content-bylines";

test("search titles fit in 60 characters and keep the main clause", () => {
  assert.equal(buildSearchTitle("Accept USDC Payments (0.5% Fee) | Non-Custodial Merchant Gateway — No KYC"), "Accept USDC Payments (0.5% Fee) | Payvify");
  assert.equal(buildSearchTitle("Privacy Policy — GDPR Data Minimization & Cryptographic Ledger Scope"), "Privacy Policy | Payvify");
  assert.equal(buildSearchTitle("Payvify vs Traditional Payment Gateways | Fees, Custody, API & UX Matrix"), "Payvify vs Traditional Payment Gateways");
  assert.equal(buildSearchTitle("Short title"), "Short title | Payvify");
  for (const raw of [
    "Inside PayvifyRouter.sol: Atomic 99.5% / 0.5% Smart Contract Architecture Explained In Depth",
    "A".repeat(90),
    "Word ".repeat(30),
  ]) {
    const t = buildSearchTitle(raw);
    assert.ok(t.length <= 60, `${t.length}: ${t}`);
    assert.ok(t.length > 0);
  }
});

test("the brand is never doubled", () => {
  assert.equal(stripBrandSuffix("HMAC Webhook Verification Guide | Payvify"), "HMAC Webhook Verification Guide");
  assert.equal(stripBrandSuffix("Crypto Payment Guide | Payvify Guide"), "Crypto Payment Guide");
  assert.equal(stripBrandSuffix("Guide — Payvify.io"), "Guide");
  const t = buildSearchTitle("How to Accept Crypto | Payvify");
  assert.equal(t.match(/Payvify/g)?.length, 1);
});

test("descriptions fit in 155 characters, preferring whole sentences", () => {
  const short = "A short description.";
  assert.equal(clampDescription(short), short);
  const two =
    "Accept stablecoins straight into your own wallet on six networks with no custody at any point in the payment flow at all. A second sentence that pushes it over the limit by quite a lot.";
  assert.equal(clampDescription(two), "Accept stablecoins straight into your own wallet on six networks with no custody at any point in the payment flow at all.");
  const one = "word ".repeat(60).trim();
  const c = clampDescription(one);
  assert.ok(c.length <= 156 && c.endsWith("…"), c);
});

test("page metadata: short title, one canonical, no language alternates, a signed preview image", () => {
  const m = buildPageMetadata({
    title: "Base Crypto Payment Gateway (USDC & USDT) | 0.5% Non-Custodial Processor",
    description: "Accept native USDC and USDT on Base.",
    path: "/networks/base",
  });
  assert.deepEqual(m.title, { absolute: "Base Crypto Payment Gateway (USDC & USDT) | Payvify" });
  assert.deepEqual(m.alternates, { canonical: "/networks/base" });
  const og = m.openGraph as { images: Array<{ url: string; width: number; height: number }> };
  assert.equal(og.images.length, 1);
  assert.equal(og.images[0].width, 1200);
  const url = new URL(og.images[0].url, "https://payvify.io");
  assert.equal(url.pathname, "/og");
  assert.ok(verifyOgText(url.searchParams.get("t")!, url.searchParams.get("k")!, url.searchParams.get("s")!));
  assert.equal(m.robots, undefined);
  const hidden = buildPageMetadata({ title: "Sign in", description: "Sign in.", path: "/login", noindex: true });
  assert.deepEqual(hidden.robots, { index: false, follow: true });
});

test("preview images only render the titles this site signed", () => {
  const path = buildOgImagePath("Accept Bitcoin Payments", "/accept/btc");
  const u = new URL(path, "https://payvify.io");
  const t = u.searchParams.get("t")!;
  const k = u.searchParams.get("k")!;
  const s = u.searchParams.get("s")!;
  assert.equal(k, "Accept crypto payments");
  assert.ok(verifyOgText(t, k, s));
  assert.equal(verifyOgText("Send 1 BTC to this address", k, s), false);
  assert.equal(verifyOgText(t, "Official notice", s), false);
  assert.equal(verifyOgText(t, k, ""), false);
  assert.equal(normalizeOgText("x".repeat(500)).title.length, 120);
  assert.equal(ogKickerForPath("/guides/a-guide"), "Guide");
  assert.equal(ogKickerForPath("/"), "Non-custodial crypto payments");
});

test("email addresses are real mailto links kept away from Cloudflare's rewrite", () => {
  const html = renderToStaticMarkup(createElement(ProtectedEmail, { address: "support@payvify.io" }));
  assert.match(html, /<!--email_off--><a href="mailto:support@payvify.io" class="[^"]*">support@payvify.io<\/a><!--\/email_off-->/);
  // Anything that is not an address is rendered as plain, escaped text.
  const bad = renderToStaticMarkup(createElement(ProtectedEmail, { address: '"><script>alert(1)</script>' }));
  assert.ok(!bad.includes("<script>"));
  const mixed = renderToStaticMarkup(createElement("p", null, withProtectedEmails("Write to legal@payvify.io or security@payvify.io today.")));
  assert.equal(mixed.match(/email_off--><a href="mailto:/g)?.length, 2);
  assert.ok(mixed.includes("Write to ") && mixed.includes(" today."));
  assert.equal(withProtectedEmails("no address here"), "no address here");
});

test("stored title and description changes fit the limits and target distinct rows", () => {
  const seen = new Set<string>();
  for (const c of CONTENT_SEO_METADATA_CHANGES) {
    const key = `${c.table}:${c.slug}`;
    assert.ok(!seen.has(key), `duplicate ${key}`);
    seen.add(key);
    if (c.title) {
      assert.ok(c.title.to.length <= 60, `${c.slug}: ${c.title.to.length}`);
      assert.notEqual(c.title.to, c.title.from);
    }
    if (c.description) {
      assert.ok(c.description.to.length <= 155 && c.description.to.length >= 100, `${c.slug}: ${c.description.to.length}`);
    }
    for (const text of [c.title?.to, c.description?.to]) if (text) assert.ok(!/[\n\\"]/.test(text));
  }
  assert.ok(CONTENT_SEO_METADATA_CHANGES.length >= 50);
});

test("bylines: every seeded person maps to a described Payvify team", () => {
  const teams = new Set(TEAM_BYLINES.map((t) => t.name));
  for (const r of BYLINE_REPLACEMENTS) {
    assert.ok(teams.has(r.to), `${r.from} -> ${r.to} has no team description`);
    assert.equal(isTeamByline(r.from), false);
    assert.equal(isTeamByline(r.to), true);
  }
  for (const t of TEAM_BYLINES) {
    assert.ok(!/auditor|principal|years|independent/i.test(`${t.role} ${t.bio}`), t.name);
  }
});
