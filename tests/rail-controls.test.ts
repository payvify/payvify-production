import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAINNET_RAILS,
  effectiveRailLimits,
  isKnownRailKey,
  isRailEnabled,
  parseDisabledRails,
  parseRailLimits,
  railKey,
  serializeDisabledRails,
  serializeRailLimits,
} from "../src/lib/rail-controls";
import {
  ALL_CHAIN_KEYS,
  CHAINS_ON_UNTIL_SET,
  DEFAULT_ENABLED_CHAINS,
  isChainOn,
  parseEnabledChainsList,
  resolveChainToggles,
} from "../src/lib/chain-toggles";
import {
  VAULT_KEY_DEFINITIONS,
  buildResolvedConfig,
  detectTreasuryWarnings,
  isRailEnabledInConfig,
  railLimitsInConfig,
} from "../src/lib/runtime-config";
import type { PlatformSettingsRow } from "../src/lib/db";

// ---------------------------------------------------------------------------
// Per-coin switches and limits (rail-controls.ts)
// ---------------------------------------------------------------------------

test("the 22 mainnet rails, in display order, with their keys", () => {
  assert.equal(MAINNET_RAILS.length, 22);
  assert.equal(MAINNET_RAILS[0].key, "base:USDC");
  assert.equal(MAINNET_RAILS[MAINNET_RAILS.length - 1].key, "tron:TRX");
  assert.equal(new Set(MAINNET_RAILS.map((r) => r.key)).size, 22, "no duplicates");
  assert.equal(MAINNET_RAILS.some((r) => r.network === "base_sepolia"), false);
  assert.equal(railKey("dogecoin", "DOGE"), "dogecoin:DOGE");
  assert.equal(isKnownRailKey("tron:USDT"), true);
  assert.equal(isKnownRailKey("tron:USDC"), false, "no USDC on TRON");
  assert.equal(isKnownRailKey("base_sepolia:USDC"), false);
  assert.equal(isKnownRailKey(42), false);
});

test("disabled rails: unknown entries and broken JSON never disable anything", () => {
  assert.deepEqual([...parseDisabledRails('["dogecoin:DOGE","nope:X",7,"tron:TRX"]')].sort(), [
    "dogecoin:DOGE",
    "tron:TRX",
  ]);
  assert.equal(parseDisabledRails("{not json").size, 0);
  assert.equal(parseDisabledRails('{"dogecoin:DOGE":true}').size, 0, "an object is not a list");
  assert.equal(parseDisabledRails(null).size, 0);
  assert.equal(parseDisabledRails("").size, 0);
  assert.equal(
    serializeDisabledRails(["tron:TRX", "dogecoin:DOGE", "tron:TRX", "bogus"]),
    '["dogecoin:DOGE","tron:TRX"]'
  );
});

test("rail limits: bad values are dropped so a coin is never blocked by mistake", () => {
  const limits = parseRailLimits(
    JSON.stringify({
      "bitcoin:BTC": { minUsd: 10, maxUsd: 50000 },
      "dogecoin:DOGE": { minUsd: 5 },
      "tron:USDT": { maxUsd: "250.555" },
      "base:USDC": { minUsd: 100, maxUsd: 10 },
      "solana:SOL": { minUsd: -3 },
      "nope:X": { minUsd: 1 },
    })
  );
  assert.deepEqual(limits, {
    "bitcoin:BTC": { minUsd: 10, maxUsd: 50000 },
    "dogecoin:DOGE": { minUsd: 5 },
    "tron:USDT": { maxUsd: 250.56 },
  });
  assert.deepEqual(parseRailLimits("[1,2]"), {});
  assert.deepEqual(parseRailLimits("oops"), {});
  assert.equal(
    serializeRailLimits({ "tron:USDT": { maxUsd: 250 }, "bitcoin:BTC": { minUsd: 10 } }),
    '{"bitcoin:BTC":{"minUsd":10},"tron:USDT":{"maxUsd":250}}'
  );
});

test("effective limits are the stricter of the global and the rail's own", () => {
  assert.deepEqual(effectiveRailLimits({ globalMinUsd: 0.5, globalMaxUsd: 1_000_000 }), {
    minUsd: 0.5,
    maxUsd: 1_000_000,
  });
  assert.deepEqual(
    effectiveRailLimits({ globalMinUsd: 0.5, globalMaxUsd: 1_000_000, limit: { minUsd: 10, maxUsd: 50_000 } }),
    { minUsd: 10, maxUsd: 50_000 }
  );
  assert.deepEqual(
    effectiveRailLimits({ globalMinUsd: 20, globalMaxUsd: 100, limit: { minUsd: 10, maxUsd: 5000 } }),
    { minUsd: 20, maxUsd: 100 },
    "a rail cannot widen the platform limits"
  );
  const { maxUsd } = effectiveRailLimits({ globalMinUsd: 0.5, globalMaxUsd: 1_000_000, limit: { minUsd: 3 } });
  assert.equal(Number.isFinite(maxUsd), true, "never Infinity");
});

test("a rail is on only when its network is on and the coin is not switched off", () => {
  const chainEnabled = { base: true, dogecoin: true, tron: false };
  assert.equal(isRailEnabled({ chainEnabled, disabledRails: [] }, "base", "USDC"), true);
  assert.equal(isRailEnabled({ chainEnabled, disabledRails: ["dogecoin:DOGE"] }, "dogecoin", "DOGE"), false);
  assert.equal(isRailEnabled({ chainEnabled, disabledRails: new Set(["dogecoin:DOGE"]) }, "base", "USDC"), true);
  assert.equal(isRailEnabled({ chainEnabled, disabledRails: [] }, "tron", "USDT"), false, "network off");
  assert.equal(isRailEnabled({ chainEnabled, disabledRails: [] }, "polygon", "USDC"), false, "unknown network is off");
});

// ---------------------------------------------------------------------------
// Network switches (chain-toggles.ts), bug B7
// ---------------------------------------------------------------------------

test("chain toggle: 'true' turns a network on even when the saved list leaves it out", () => {
  const state = resolveChainToggles({
    enabled_chains_json: '["base","polygon"]',
    chain_enabled_solana: "true",
    chain_enabled_polygon: "false",
  });
  assert.equal(state.chainEnabled.solana, true, "B7: true is no longer ignored");
  assert.equal(state.chainEnabled.polygon, false, "false wins over the list");
  assert.equal(state.chainEnabled.base, true, "no toggle: the list decides");
  assert.equal(state.chainEnabled.arbitrum, false, "no toggle, not listed");
});

test("chain toggle: Litecoin, Dogecoin and TRON are on until their key is written", () => {
  const unset = resolveChainToggles({ enabled_chains_json: '["base"]' });
  for (const chain of CHAINS_ON_UNTIL_SET) assert.equal(unset.chainEnabled[chain], true, chain);
  const off = resolveChainToggles({ enabled_chains_json: '["base"]', chain_enabled_dogecoin: "false" });
  assert.equal(off.chainEnabled.dogecoin, false);
  assert.equal(off.chainEnabled.litecoin, true);
  // A key that exists with another value follows the list, as before.
  const odd = resolveChainToggles({ enabled_chains_json: '["base"]', chain_enabled_tron: "" });
  assert.equal(odd.chainEnabled.tron, false);
  const listed = resolveChainToggles({ enabled_chains_json: '["base","tron"]', chain_enabled_tron: "maybe" });
  assert.equal(listed.chainEnabled.tron, true);
});

test("chain toggle: a missing or broken list means the default list", () => {
  assert.deepEqual([...parseEnabledChainsList(undefined)], [...DEFAULT_ENABLED_CHAINS]);
  assert.deepEqual([...parseEnabledChainsList("   ")], [...DEFAULT_ENABLED_CHAINS]);
  assert.deepEqual([...parseEnabledChainsList("{bad")], [...DEFAULT_ENABLED_CHAINS]);
  assert.deepEqual([...parseEnabledChainsList('{"base":true}')], [...DEFAULT_ENABLED_CHAINS]);
  assert.deepEqual([...parseEnabledChainsList('["base",3,null,"tron"]')], ["base", "tron"]);
  assert.deepEqual([...parseEnabledChainsList("[]")], []);
  const empty = resolveChainToggles({});
  assert.deepEqual(
    empty.enabledChainKeys,
    ["base", "polygon", "arbitrum", "bsc", "solana", "bitcoin", "litecoin", "dogecoin", "tron", "base_sepolia"]
  );
});

test("chain toggle: enabled keys come out in display order with known names only", () => {
  const state = resolveChainToggles({
    enabled_chains_json: '["tron","ethereum","base"]',
    chain_enabled_litecoin: "false",
    chain_enabled_dogecoin: "false",
  });
  assert.deepEqual(state.enabledChainKeys, ["base", "tron"]);
  assert.equal(Object.keys(state.chainEnabled).length, ALL_CHAIN_KEYS.length);
  assert.equal(isChainOn("base", new Set(), "true"), true);
  assert.equal(isChainOn("base", new Set(["base"]), "false"), false);
  assert.equal(isChainOn("litecoin", new Set(), undefined), true);
});

// ---------------------------------------------------------------------------
// The runtime configuration (contract C1)
// ---------------------------------------------------------------------------

const platform: PlatformSettingsRow = {
  id: 1,
  fee_percent: 0.5,
  promo_zero_fee: 0,
  treasury_base: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7",
  treasury_polygon: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7",
  treasury_arbitrum: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7",
  treasury_bsc: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7",
  treasury_base_sepolia: "",
  router_base: "",
  router_polygon: "",
  router_arbitrum: "",
  router_bsc: "",
  router_base_sepolia: "",
  updated_at: "2026-11-30T00:00:00.000Z",
};

const LTC = "LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9";
const DOGE = "D8ZEVbgf4yPs3MK8dMJJ7PpSyBKsbd66TX";
const TRON = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

function withoutEnv<T>(keys: string[], fn: () => T): T {
  const saved = keys.map((k) => [k, process.env[k]] as const);
  for (const k of keys) delete process.env[k];
  try {
    return fn();
  } finally {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

const TREASURY_ENV = ["TREASURY_WALLET_LITECOIN", "TREASURY_WALLET_DOGECOIN", "TREASURY_WALLET_TRON", "TRONGRID_API_KEY"];

test("C1: Litecoin, Dogecoin and TRON fee wallets are read and validated", () => {
  withoutEnv(TREASURY_ENV, () => {
    const cfg = buildResolvedConfig(platform, {
      treasury_litecoin_address: ` ${LTC} `,
      treasury_dogecoin_address: DOGE,
      treasury_tron_address: TRON,
    });
    assert.equal(cfg.treasuries.litecoin, LTC);
    assert.equal(cfg.treasuries.dogecoin, DOGE);
    assert.equal(cfg.treasuries.tron, TRON);

    const wrong = buildResolvedConfig(platform, {
      treasury_litecoin_address: DOGE,
      treasury_dogecoin_address: "D8ZEVbgf4yPs3MK8dMJJ7PpSyBKsbd66TY",
      treasury_tron_address: "0x9a96684E88aa5acE97bf304F72D5ea89b269D2B7",
    });
    assert.deepEqual(
      [wrong.treasuries.litecoin, wrong.treasuries.dogecoin, wrong.treasuries.tron],
      ["", "", ""],
      "an address of the wrong chain or with a bad checksum is never used"
    );
  });
});

test("C1: the env fallback is used when the setting is empty or invalid", () => {
  withoutEnv(TREASURY_ENV, () => {
    process.env.TREASURY_WALLET_TRON = TRON;
    process.env.TREASURY_WALLET_LITECOIN = "not-an-address";
    const cfg = buildResolvedConfig(platform, { treasury_tron_address: "garbage" });
    assert.equal(cfg.treasuries.tron, TRON);
    assert.equal(cfg.treasuries.litecoin, "");
  });
});

test("C1: switched-off coins, rail limits and the TronGrid key", () => {
  withoutEnv(TREASURY_ENV, () => {
    const cfg = buildResolvedConfig(platform, {
      disabled_rails_json: '["tron:TRX","dogecoin:DOGE","x:y"]',
      rail_limits_json: '{"bitcoin:BTC":{"minUsd":10,"maxUsd":5000000}}',
      vault_trongrid_api_key_enc: "plain-test-key",
      min_invoice_usd: "1",
      max_invoice_usd: "200000",
    });
    assert.deepEqual(cfg.disabledRails, ["dogecoin:DOGE", "tron:TRX"]);
    assert.deepEqual(cfg.railLimits, { "bitcoin:BTC": { minUsd: 10, maxUsd: 5000000 } });
    assert.equal(cfg.trongridApiKey, "plain-test-key");

    assert.equal(isRailEnabledInConfig(cfg, "tron", "USDT"), true);
    assert.equal(isRailEnabledInConfig(cfg, "tron", "TRX"), false);
    assert.equal(isRailEnabledInConfig(cfg, "dogecoin", "DOGE"), false);
    assert.deepEqual(railLimitsInConfig(cfg, "bitcoin", "BTC"), { minUsd: 10, maxUsd: 200000 });
    assert.deepEqual(railLimitsInConfig(cfg, "base", "USDC"), { minUsd: 1, maxUsd: 200000 });

    const noKey = buildResolvedConfig(platform, {});
    assert.equal(noKey.trongridApiKey, "");
    assert.deepEqual(noKey.disabledRails, []);
    assert.deepEqual(noKey.railLimits, {});
  });
});

test("C1: the helpers tolerate a configuration built before the new fields existed", () => {
  const legacy = { chainEnabled: { base: true } as never, minInvoiceUsd: 0.5, maxInvoiceUsd: 1000 };
  assert.equal(isRailEnabledInConfig(legacy, "base", "USDC"), true);
  assert.deepEqual(railLimitsInConfig(legacy, "base", "USDC"), { minUsd: 0.5, maxUsd: 1000 });
});

test("C1: the TronGrid key is a blockchain vault secret", () => {
  const def = VAULT_KEY_DEFINITIONS.find((d) => d.key === "trongrid_api_key");
  assert.deepEqual(def, {
    key: "trongrid_api_key",
    dbKey: "vault_trongrid_api_key_enc",
    envKeys: ["TRONGRID_API_KEY"],
    label: "TronGrid API Key",
    category: "blockchain",
  });
});

test("C1: chain toggles reach the runtime configuration", () => {
  const cfg = buildResolvedConfig(platform, {
    enabled_chains_json: '["base"]',
    chain_enabled_bitcoin: "true",
  });
  assert.equal(cfg.chainEnabled.bitcoin, true);
  assert.equal(cfg.chainEnabled.polygon, false);
  assert.equal(cfg.enabledChainKeys.includes("bitcoin"), true);
});

test("treasury warnings: old fields unchanged, fee wallets reported on their own", () => {
  const base = {
    treasury_base: platform.treasury_base,
    treasury_polygon: platform.treasury_polygon,
    treasury_arbitrum: platform.treasury_arbitrum,
    treasury_bsc: platform.treasury_bsc,
    treasury_solana_address: "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU",
    treasury_bitcoin_address: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
  };
  const old = detectTreasuryWarnings(base);
  assert.deepEqual(old, { hasWarnings: false, placeholderEvmChains: [], emptyNonEvmChains: [] });
  assert.equal("missingFeeWalletChains" in old, false, "callers that pass nothing new get the old shape");

  const withFeeWallets = detectTreasuryWarnings({
    ...base,
    treasury_litecoin_address: LTC,
    treasury_dogecoin_address: "",
    treasury_tron_address: "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u",
  });
  assert.deepEqual(withFeeWallets.missingFeeWalletChains, ["Dogecoin", "TRON"]);
  assert.equal(withFeeWallets.hasWarnings, false, "a missing fee wallet does not stop payments");

  const placeholder = detectTreasuryWarnings({ ...base, treasury_base: "0x71C7656EC7ab88b098defB751B7401B5f6d8976F" });
  assert.deepEqual(placeholder.placeholderEvmChains, ["Base Mainnet"]);
  assert.equal(placeholder.hasWarnings, true);
});
