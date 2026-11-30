/**
 * G4b: the seeded articles, blog lots and guide tracks state the super admin
 * settings as settings tokens (src/lib/settings-text.ts), so stored copies of
 * them follow the admin. Pure: no database, no page render.
 *
 * What is checked here:
 *   - every token in the seed modules is valid and none is left after rendering,
 *     at the WRITTEN values and at other values;
 *   - the stored forms (JSON columns as seed.ts writes them) stay valid JSON;
 *   - representative sentences render to the original text at the WRITTEN
 *     values and follow other values (fee, window, limits, counts, blocks);
 *   - the literals left on purpose stay literal (search titles and
 *     descriptions that content-seo-metadata.ts replaces by exact match, and
 *     worked examples whose derived figures no token can follow);
 *   - code blocks hold no tokens.
 * The character-for-character invariant against the committed text is
 * checked by scripts/settings-text-invariant.ts.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  applySettingsTextDeep,
  findSettingsTokens,
  parseSettingsToken,
  type SettingsTextValues,
} from "../src/lib/settings-text";
import { correctContentText } from "../src/lib/content-corrections";
import { CONTENT_SEO_METADATA_CHANGES } from "../src/lib/content-seo-metadata";
import { SEED_ARTICLES_PART_1 } from "../src/lib/seed-articles-part1";
import { SEED_ARTICLES_PART_2 } from "../src/lib/seed-articles-part2";
import { SEED_BLOG_LOT_1 } from "../src/lib/seed-blog-lot1";
import { SEED_BLOG_LOT_2 } from "../src/lib/seed-blog-lot2";
import { SEED_BLOG_LOT_3 } from "../src/lib/seed-blog-lot3";
import { SEED_GUIDES_TRACK_1 } from "../src/lib/seed-guides-track1";
import { SEED_GUIDES_TRACK_2 } from "../src/lib/seed-guides-track2";
import { SEED_GUIDES_TRACK_3 } from "../src/lib/seed-guides-track3";
import { SEED_GUIDES_TRACK_4 } from "../src/lib/seed-guides-track4";

// Nothing here may reach a database.
delete process.env.DATABASE_URL;

const W = WRITTEN_SETTINGS_TEXT_VALUES;

// Values an admin could set: fee 0.75%, window 45 minutes, minimum $1,
// maximum $250,000, Dogecoin and one coin elsewhere off, Base at 3 blocks.
const OTHER: SettingsTextValues = {
  feeLimitUsd: 150,
  feePercent: 0.75,
  invoiceExpiryMinutes: 45,
  minInvoiceUsd: 1,
  maxInvoiceUsd: 250_000,
  networkCount: 8,
  coinCount: 10,
  railCount: 20,
  confirmations: { base: 3 },
};
// A window of whole hours is written in hours.
const ONE_HOUR: SettingsTextValues = { ...OTHER, invoiceExpiryMinutes: 60 };

const BLOG_ROWS = [
  ...SEED_ARTICLES_PART_1,
  ...SEED_ARTICLES_PART_2,
  ...SEED_BLOG_LOT_1,
  ...SEED_BLOG_LOT_2,
  ...SEED_BLOG_LOT_3,
] as ReadonlyArray<{ slug: string; meta_title: string; meta_description: string }>;
const GUIDE_ROWS = [...SEED_GUIDES_TRACK_1, ...SEED_GUIDES_TRACK_2, ...SEED_GUIDES_TRACK_3, ...SEED_GUIDES_TRACK_4];

function allStrings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) allStrings(v, out);
  else if (value && typeof value === "object") for (const v of Object.values(value)) allStrings(v, out);
  return out;
}

const CORPUS = allStrings([BLOG_ROWS, GUIDE_ROWS]);

/** The one seed string that contains `fragment` (as written, tokens included). */
function seedText(fragment: string): string {
  const hits = CORPUS.filter((t) => t.includes(fragment));
  assert.equal(hits.length, 1, `expected one seed string with ${JSON.stringify(fragment)}, found ${hits.length}`);
  return hits[0];
}

/** The paragraph, list or table (text between blank lines) of the seed text that contains `fragment`. */
function seedBlock(fragment: string): string {
  const block = seedText(fragment)
    .split(/\n[ \t]*\n/)
    .find((b) => b.includes(fragment));
  assert.ok(block, fragment);
  return block;
}

test("every token in the seed modules is valid and none is left after rendering", () => {
  assert.ok(CORPUS.length > 2500, `${CORPUS.length} strings`);
  let tokens = 0;
  for (const text of CORPUS) {
    for (const token of findSettingsTokens(text)) {
      tokens++;
      assert.ok(parseSettingsToken(token), `not a valid token: ${token} in ${text.slice(0, 120)}`);
    }
    for (const values of [W, OTHER, ONE_HOUR]) {
      assert.deepEqual(findSettingsTokens(applySettingsText(text, values)), [], text.slice(0, 120));
    }
    // A "$" written before a token is the currency sign of a coin-unit amount
    // with more than two decimals ("$0.995"): only fee_units and net_units.
    for (const m of text.matchAll(/\$\{\{([a-z_]+)/g)) {
      assert.ok(["fee_units", "net_units"].includes(m[1]), `"$" before {{${m[1]}}} in ${text.slice(0, 120)}`);
    }
  }
  // About 280 tokens were written into these modules on 2026-11-30.
  assert.ok(tokens >= 250, `only ${tokens} tokens in the seed modules`);
});

test("the stored forms stay valid JSON at any values and render like the module values", () => {
  for (const values of [OTHER, ONE_HOUR]) {
    for (const g of GUIDE_ROWS) {
      for (const part of [g.steps, g.faqs, g.key_takeaways, g.related_links, g.prerequisites]) {
        const stored = applySettingsText(JSON.stringify(part), values);
        assert.deepEqual(JSON.parse(stored), applySettingsTextDeep(part, values), g.slug);
      }
    }
    for (const a of [...SEED_ARTICLES_PART_1, ...SEED_ARTICLES_PART_2]) {
      assert.doesNotThrow(() => JSON.parse(applySettingsText(a.faq_json, values)), a.slug);
    }
    for (const a of [...SEED_BLOG_LOT_1, ...SEED_BLOG_LOT_2, ...SEED_BLOG_LOT_3]) {
      for (const part of [a.faqs, a.key_takeaways, a.tags]) {
        assert.deepEqual(JSON.parse(applySettingsText(JSON.stringify(part), values)), applySettingsTextDeep(part, values), a.slug);
      }
    }
  }
});

// [a fragment of the seed text as written, the text at the WRITTEN values, the text at OTHER]
const SENTENCES: Array<[string, string, string]> = [
  [
    "retains ${{net_units:1}} on a $1.00 purchase",
    "On Payvify's flat 0.50% atomic router (supporting invoices right down to $0.50 USD), a merchant retains $0.995 on a $1.00 purchase and $4.975 on a $5.00 purchase—99.50% margin across every ticket size.",
    "On Payvify's flat 0.75% atomic router (supporting invoices right down to $1 USD), a merchant retains $0.9925 on a $1.00 purchase and $4.9625 on a $5.00 purchase—99.25% margin across every ticket size.",
  ],
  [
    "your corporate wallet receives `{{net_units:2000,dp2}} USDC`",
    "your corporate wallet receives `1,990.00 USDC` (`$2,000.00` gross minus `$10.00` deductible `0.50%` routing fee) in ~2 seconds.",
    "your corporate wallet receives `1,985.00 USDC` (`$2,000.00` gross minus `$15.00` deductible `0.75%` routing fee) in ~2 seconds.",
  ],
  [
    "any value from {{min_invoice}} USD",
    "Fixed-amount invoices support any value from $0.50 USD up to $1,000,000.00 USD per single transaction.",
    "Fixed-amount invoices support any value from $1 USD up to $250,000.00 USD per single transaction.",
  ],
  [
    "Invoice is live inside its {{invoice_expiry,adj}} window",
    "Invoice is live inside its 30-minute window (`expires_at > now`)",
    "Invoice is live inside its 45-minute window (`expires_at > now`)",
  ],
  [
    "Locks {{invoice_expiry,num}}m timer",
    "| Client enters & locks USD amount at checkout | Locks 30m timer once client confirms amount |",
    "| Client enters & locks USD amount at checkout | Locks 45m timer once client confirms amount |",
  ],
  [
    "within {{invoice_expiry,num}}:00;",
    "Document your store's 30-minute checkout timer clearly beneath the QR code ('Send from a self-custody wallet within 30:00;",
    "Document your store's 45-minute checkout timer clearly beneath the QR code ('Send from a self-custody wallet within 45:00;",
  ],
  [
    "all {{network_count,word}} of its networks",
    "While Payvify accepts payments on all nine of its networks at the same time,",
    "While Payvify accepts payments on all eight of its networks at the same time,",
  ],
  [
    "{{confirmations:base,noun,title}} on Base",
    "displaying a live confirmation counter (e.g., `1 / 2 Confirmations on Base`)",
    "displaying a live confirmation counter (e.g., `1 / 3 Confirmations on Base`)",
  ],
  [
    "routing **{{net_percent}}** (`{{net_bps}} bps`)",
    "routing **99.5%** (`9950 bps`) straight from `msg.sender` to `merchant` and **0.5%** (`50 bps`) to `treasuryWallet`",
    "routing **99.25%** (`9925 bps`) straight from `msg.sender` to `merchant` and **0.75%** (`75 bps`) to `treasuryWallet`",
  ],
  [
    "Payvify Base USDC takes ${{fee_units:5}}",
    "Payvify Base USDC takes $0.025 (0.5% -> **$4.975 net**)",
    "Payvify Base USDC takes $0.0375 (0.75% -> **$4.9625 net**)",
  ],
  [
    "**`{{fee_of:30000}}/mo`",
    "**`$150/mo` (`0.50%` pay-only-when-paid)**",
    "**`$225/mo` (`0.75%` pay-only-when-paid)**",
  ],
  [
    "absorbing the tiny {{fee_percent}} = {{fee_of:50}} fee",
    "(absorbing the tiny 0.5% = $0.25 fee on a $50 item) when the issue was a product bug or satisfaction guarantee—building massive customer goodwill for pennies. For accidental duplicate/wrong-amount transfers caused by the buyer, deducting 0.5% + $0.01 gas is standard.",
    "(absorbing the tiny 0.75% = $0.38 fee on a $50 item) when the issue was a product bug or satisfaction guarantee—building massive customer goodwill for pennies. For accidental duplicate/wrong-amount transfers caused by the buyer, deducting 0.75% + $0.01 gas is standard.",
  ],
];

test("the written values give the original sentences and other values follow the settings", () => {
  for (const [fragment, written, other] of SENTENCES) {
    const text = seedText(fragment);
    const atWritten = applySettingsText(text, W);
    assert.ok(atWritten.includes(written), `at the written values: ${written}\n got: ${atWritten.slice(0, 400)}`);
    const atOther = applySettingsText(text, OTHER);
    assert.ok(atOther.includes(other), `at other values: ${other}\n got: ${atOther.slice(0, 400)}`);
    assert.ok(!atOther.includes(written), `does not follow the settings: ${written}`);
  }
  // Whole hours are written in hours; the bare number stays in minutes.
  assert.ok(applySettingsText(seedText("Invoice is live inside its {{invoice_expiry,adj}} window"), ONE_HOUR).includes("inside its 1-hour window"));
  assert.ok(applySettingsText(seedText("Locks {{invoice_expiry,num}}m timer"), ONE_HOUR).includes("Locks 60m timer"));
});

test("search titles and descriptions stay literal, so their exact-match rewrite still applies on fresh installs", () => {
  // db.ts replaces a stored meta title or description only while it equals the
  // change's `from` text, after the correction rules ran. A token in the seed
  // would stop that match.
  let checked = 0;
  for (const change of CONTENT_SEO_METADATA_CHANGES) {
    const rows: ReadonlyArray<{ slug: string; meta_title: string; meta_description: string }> =
      change.table === "guides" ? GUIDE_ROWS : BLOG_ROWS;
    const row = rows.find((r) => r.slug === change.slug);
    assert.ok(row, `${change.table} ${change.slug} is not seeded`);
    if (change.title) {
      assert.equal(correctContentText(row.meta_title), change.title.from, `${change.slug} meta_title`);
      checked++;
    }
    if (change.description) {
      assert.equal(correctContentText(row.meta_description), change.description.from, `${change.slug} meta_description`);
      checked++;
    }
  }
  assert.ok(checked >= 100, `${checked} search fields checked`);
});

test("worked examples whose derived figures no token can follow keep their written rate", () => {
  // Each pair: the literal statement of the rate that stays, and the figure
  // computed from it in the same passage that no token can write.
  const KEPT: Array<[string, string]> = [
    ["via Payvify's 0.50% non-custodial Layer-2 USDC/USDT router", "recovers 430 to 590 basis points"],
    ["Deploy a parallel **0.5% USDC / USDT** option", "your business still nets **97.5%** instantly"],
    ["break even against a 0.50% routing fee?", "break even against a 0.50% routing fee?"],
  ];
  for (const [literal, derived] of KEPT) {
    const block = seedBlock(literal);
    assert.ok(block.includes(derived), derived);
    assert.deepEqual(findSettingsTokens(block), [], `a token was written into: ${literal}`);
  }
  // The break-even answer derives figures from the rate.
  const answer = seedBlock("costs substantially less up to ~$240,000/month");
  assert.ok(answer.includes("a 0.50% pay-as-you-go router"));
  assert.deepEqual(findSettingsTokens(answer), []);
  // Figures worked out from the invoice window follow it ({{invoice_expiry:+2}},
  // {{invoice_expiry,sec}}): the inventory step reads as written at the
  // built-in window and moves with another one.
  const step = seedBlock("**Recommended Inventory Hold TTL:**");
  assert.ok(applySettingsText(step, W).includes("`30 minutes` (`1,800 seconds`)"));
  assert.ok(applySettingsText(step, W).includes("`32 minutes` (`1,920 seconds`)"));
  assert.ok(applySettingsText(step, OTHER).includes("`45 minutes` (`2,700 seconds`)"));
  assert.ok(applySettingsText(step, OTHER).includes("`47 minutes` (`2,820 seconds`)"));
  const grace = seedBlock("Adding a **120-second grace buffer**");
  assert.ok(applySettingsText(grace, W).includes("at minute `29:50`"));
  assert.ok(applySettingsText(grace, OTHER).includes("at minute `44:50`"));
  assert.ok(applySettingsText(seedBlock("Holds With Payvify's {{invoice_expiry,adj,title}} Window"), OTHER).includes("Holds With Payvify's 45-Minute Window"));
});

test("code blocks in the seed text hold no tokens", () => {
  for (const text of CORPUS) {
    for (const block of text.match(/```[\s\S]*?```/g) ?? []) {
      assert.deepEqual(findSettingsTokens(block), [], block.slice(0, 120));
    }
  }
});
