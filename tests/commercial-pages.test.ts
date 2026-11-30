import { test } from "node:test";
import assert from "node:assert/strict";
import { NETWORKS_COMMERCIAL_LIST, NETWORKS_COMMERCIAL_DATA } from "../src/lib/commercial/networks-data";
import { ACCEPT_TOKEN_LIST } from "../src/lib/commercial/accept-data";
import { ALL_SUPPORTED_NETWORKS, PRICE_QUOTED_CURRENCIES } from "../src/lib/chain-constants";

test("every network page describes a network Payvify actually supports", () => {
  for (const page of NETWORKS_COMMERCIAL_LIST) {
    assert.ok(page.internalChainKey in ALL_SUPPORTED_NETWORKS, `${page.slug}: unknown chain ${page.internalChainKey}`);
    assert.ok(page.faqs.length >= 3, `${page.slug}: too few FAQs`);
    assert.ok(page.idealUseCases.length >= 3, `${page.slug}: too few use cases`);
  }
  for (const key of ["tron", "litecoin", "dogecoin"] as const) {
    assert.ok(NETWORKS_COMMERCIAL_LIST.some((p) => p.internalChainKey === key), `no page for ${key}`);
  }
});

test("every coin page links only to network pages that exist", () => {
  for (const coin of ACCEPT_TOKEN_LIST) {
    for (const row of coin.supportedNetworks) {
      if (row.chainSlug) {
        assert.ok(row.chainSlug in NETWORKS_COMMERCIAL_DATA, `${coin.slug}: links to missing /networks/${row.chainSlug}`);
      }
    }
  }
  for (const symbol of ["TRX", "LTC", "DOGE"]) {
    assert.ok(ACCEPT_TOKEN_LIST.some((c) => c.symbol === symbol), `no coin page for ${symbol}`);
    assert.ok((PRICE_QUOTED_CURRENCIES as readonly string[]).includes(symbol), `${symbol} is not priced`);
  }
  assert.ok(
    ACCEPT_TOKEN_LIST.find((c) => c.slug === "usdt")?.supportedNetworks.some((r) => r.chainSlug === "tron"),
    "the USDT page does not list TRON"
  );
});

test("titles and descriptions of the network and coin pages fit search results", () => {
  const pages = [...NETWORKS_COMMERCIAL_LIST, ...ACCEPT_TOKEN_LIST];
  const slugs = new Set<string>();
  for (const p of pages) {
    const key = `${"symbol" in p ? "accept" : "networks"}/${p.slug}`;
    assert.ok(!slugs.has(key), `duplicate ${key}`);
    slugs.add(key);
    assert.ok(p.metaDescription.length >= 70 && p.metaDescription.length <= 155, `${key}: description is ${p.metaDescription.length} characters`);
    assert.ok(!/[\u{1F300}-\u{1FAFF}]/u.test(p.heroTitle + p.metaDescription), `${key}: emoji`);
  }
});
