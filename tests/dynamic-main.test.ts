/**
 * Final checks from the main session for "everything dynamic":
 *   - the schema.org offers quote the fee from the values a page passes in
 *     (they kept a fixed 0.5% default when only settingsText was given);
 *   - the Litecoin and Dogecoin confirmation answers follow the admin's
 *     number while still naming the default.
 * Pure: no database, no page render.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSchemaGraph } from "../src/lib/schema";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  findSettingsTokens,
  type SettingsTextValues,
} from "../src/lib/settings-text";
import { NETWORKS_COMMERCIAL_DATA } from "../src/lib/commercial/networks-data";
import { ACCEPT_TOKEN_LIST } from "../src/lib/commercial/accept-data";

const CUSTOM: SettingsTextValues = {
  feeLimitUsd: 150,
  feePercent: 0.75,
  confirmations: { litecoin: 4, dogecoin: 10 },
};

function offerDescriptions(graph: ReturnType<typeof buildSchemaGraph>): string[] {
  const out: string[] = [];
  for (const node of graph["@graph"]) {
    const offers = (node as { offers?: { description?: unknown } }).offers;
    if (offers && typeof offers.description === "string") out.push(offers.description);
  }
  return out;
}

test("schema offers follow the fee in settingsText when no feePercent is passed", () => {
  const graph = buildSchemaGraph({
    service: {
      name: "Payvify for SaaS",
      description: "Accept stablecoins.",
      serviceType: "Stablecoin Payment Processing",
      path: "/solutions/saas",
    },
    includeSoftwareApp: true,
    settingsText: CUSTOM,
  });
  const offers = offerDescriptions(graph);
  assert.ok(offers.length >= 2, "service and software offers are present");
  for (const d of offers) {
    assert.match(d, /0\.75%/);
    assert.doesNotMatch(d, /0\.50%/);
  }
  assert.deepEqual(findSettingsTokens(JSON.stringify(graph)), []);
});

test("an explicit feePercent still wins, and the written default is unchanged", () => {
  const explicit = buildSchemaGraph({
    service: { name: "x", description: "y", serviceType: "z", path: "/solutions/saas" },
    settingsText: CUSTOM,
    feePercent: 1,
  });
  assert.ok(offerDescriptions(explicit).every((d) => d.includes("1.00%")));
  const plain = buildSchemaGraph({
    service: { name: "x", description: "y", serviceType: "z", path: "/solutions/saas" },
  });
  assert.ok(offerDescriptions(plain).every((d) => d.includes("0.50%")));
});

function answer(question: RegExp, faqs: Array<{ question: string; answer: string }>): string {
  const hit = faqs.find((f) => question.test(f.question));
  assert.ok(hit, `FAQ ${question} exists`);
  return hit.answer;
}

test("Litecoin and Dogecoin confirmation answers follow the admin's number", () => {
  const ltc = answer(/How many confirmations does a Litecoin payment need/, NETWORKS_COMMERCIAL_DATA.litecoin.faqs);
  const doge = answer(/How long does a Dogecoin payment take to count/, NETWORKS_COMMERCIAL_DATA.dogecoin.faqs);
  const ltcEntry = ACCEPT_TOKEN_LIST.find((entry) => entry.slug === "ltc");
  assert.ok(ltcEntry, "the /accept/ltc page exists");
  const ltcAccept = answer(/How many confirmations are required/, ltcEntry.faqs ?? []);

  assert.equal(
    applySettingsText(ltc, WRITTEN_SETTINGS_TEXT_VALUES),
    "Payvify waits for two blocks, about five minutes. Two is the default, and the platform operator can set a different number in the admin."
  );
  assert.equal(
    applySettingsText(doge, WRITTEN_SETTINGS_TEXT_VALUES),
    "Payvify waits for six blocks, about six minutes. Six is the default, and the operator can change the number in the admin."
  );
  assert.equal(
    applySettingsText(ltcAccept, WRITTEN_SETTINGS_TEXT_VALUES),
    "Payvify waits for two blocks, about five minutes; two is the default and the operator can change it."
  );

  assert.match(applySettingsText(ltc, CUSTOM), /^Payvify waits for four blocks, about ten minutes\. Two is the default/);
  assert.match(applySettingsText(doge, CUSTOM), /^Payvify waits for ten blocks, about ten minutes\. Six is the default/);
  assert.match(applySettingsText(ltcAccept, CUSTOM), /^Payvify waits for four blocks, about ten minutes; two is the default/);
});
