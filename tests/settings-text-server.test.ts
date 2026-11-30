import { test } from "node:test";
import assert from "node:assert/strict";
import type { PlatformSettingsRow } from "../src/lib/db";
import { buildResolvedConfig } from "../src/lib/runtime-config";
import { applySettingsText } from "../src/lib/settings-text";
import { getSettingsTextValues } from "../src/lib/settings-text-server";

// Nothing here may reach a database: the values come from the runtime settings
// cache, which withSettings fills, as the pages read them.
delete process.env.DATABASE_URL;

const PLATFORM_ROW: PlatformSettingsRow = {
  id: 1,
  fee_percent: 0.5,
  promo_zero_fee: 0,
  treasury_base: "",
  treasury_polygon: "",
  treasury_arbitrum: "",
  treasury_bsc: "",
  treasury_base_sepolia: "",
  router_base: "",
  router_polygon: "",
  router_arbitrum: "",
  router_bsc: "",
  router_base_sepolia: "",
  updated_at: "2026-11-30T00:00:00.000Z",
};

/** Runs `run` as if the super admin had saved these settings. */
async function withSettings<T>(
  platform: Partial<PlatformSettingsRow>,
  sysMap: Record<string, string>,
  run: () => Promise<T>
): Promise<T> {
  const saved = globalThis.__payvifyRuntimeConfigCache;
  globalThis.__payvifyRuntimeConfigCache = {
    expiresAt: Date.now() + 60_000,
    data: buildResolvedConfig({ ...PLATFORM_ROW, ...platform }, sysMap),
  };
  try {
    return await run();
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
  }
}

/** The two values these tests are about (the values hold every setting). */
const limitAndFee = (v: { feeLimitUsd: number; feePercent: number }) => ({ feeLimitUsd: v.feeLimitUsd, feePercent: v.feePercent });

// Sentences as the calendar articles hold them: each states 0.5% beside the token.
const TICKETS = "Selling {{fee_limit_sales}} of tickets for Bitcoin is enough to reach {{fee_limit}}.";
const TRON =
  "0.5% is added to your fee balance: a $200 order adds $1. When the balance reaches {{fee_limit}}, which takes {{fee_limit_sales}} of such payments, TRON payments pause.";

test("the values are the limit and the fee rate saved in the super admin", async () => {
  // Production on 2026-11-30: a $150 limit at 50 basis points.
  const values = await withSettings({}, { fee_balance_limit_usd: "150.00", platform_fee_bps: "50" }, getSettingsTextValues);
  assert.deepEqual(limitAndFee(values), { feeLimitUsd: 150, feePercent: 0.5 });
  assert.equal(applySettingsText(TICKETS, values), "Selling $30,000 of tickets for Bitcoin is enough to reach $150.");
  // A new limit shows at once.
  const later = await withSettings({}, { fee_balance_limit_usd: "250.00", platform_fee_bps: "50" }, getSettingsTextValues);
  assert.equal(applySettingsText(TICKETS, later), "Selling $50,000 of tickets for Bitcoin is enough to reach $250.");
  // Nothing saved: the built-in $5 at the platform row's 0.5%.
  assert.deepEqual(limitAndFee(await withSettings({}, {}, getSettingsTextValues)), { feeLimitUsd: 5, feePercent: 0.5 });
});

test("a zero-fee promotion keeps the configured rate, so the text stays whole and agrees with its 0.5%", async () => {
  const values = await withSettings({ promo_zero_fee: 1 }, { fee_balance_limit_usd: "150.00", platform_fee_bps: "50" }, getSettingsTextValues);
  assert.deepEqual(limitAndFee(values), { feeLimitUsd: 150, feePercent: 0.5 });
  const shown = applySettingsText(TRON, values);
  assert.equal(
    shown,
    "0.5% is added to your fee balance: a $200 order adds $1. When the balance reaches $150, which takes $30,000 of such payments, TRON payments pause."
  );
  assert.doesNotMatch(shown, /any amount/);
});

test("a fee set to 0 still gives every sentence a figure, at the 0.5% the sentence states", async () => {
  const values = await withSettings({}, { fee_balance_limit_usd: "150.00", platform_fee_bps: "0" }, getSettingsTextValues);
  assert.deepEqual(limitAndFee(values), { feeLimitUsd: 150, feePercent: 0 });
  assert.equal(applySettingsText(TICKETS, values), "Selling $30,000 of tickets for Bitcoin is enough to reach $150.");
  assert.equal(applySettingsText("{{fee_percent}}", values), "0%");
});

test("another configured rate changes the sales figure", async () => {
  const values = await withSettings({}, { fee_balance_limit_usd: "150.00", platform_fee_bps: "100" }, getSettingsTextValues);
  assert.deepEqual(limitAndFee(values), { feeLimitUsd: 150, feePercent: 1 });
  assert.equal(applySettingsText(TICKETS, values), "Selling $15,000 of tickets for Bitcoin is enough to reach $150.");
});
