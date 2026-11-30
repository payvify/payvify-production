import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CONFIRMATION_POLICY,
  applyNetworksPatch,
  buildAdminNetworksView,
  changesNeedStepUp,
  describeAddressSource,
  describeCoinLimits,
  describeNetworkControlChange,
  describeSystemControlsChanges,
  diffNetworkControls,
  enabledChainsListFor,
  isUsableFeeWallet,
  mergeUntouched,
  parseNetworksPatch,
  planChainToggleWrites,
  planNetworkControlWrites,
  planSystemControlsPatch,
  planSystemSettingsPatch,
  railLimitConflict,
  readNetworkControls,
  resolveRailFeeMethod,
  summarizeRpcEndpoints,
  tokenExplorerUrl,
  type NetworkControlsState,
  type NetworksRuntimeInput,
  type SystemControlsValues,
} from "../src/lib/admin-networks-view";
import { MAINNET_RAILS, effectiveRailLimits } from "../src/lib/rail-controls";
import { resolveChainToggles } from "../src/lib/chain-toggles";
import { describeFeeBalance } from "../src/lib/fee-ledger";
import { SEED_PLACEHOLDER_EVM_TREASURY, type NetworkKey } from "../src/lib/chain-constants";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { AdminNetworksClient } from "../src/components/AdminNetworksClient";
import { AdminSettingsClient } from "../src/components/AdminSettingsClient";
import { AdminRpcClient } from "../src/components/AdminRpcClient";
import { AdminWalletsClient } from "../src/components/AdminWalletsClient";
import { AdminIntegrationsClient } from "../src/components/AdminIntegrationsClient";
import { AdminOverviewClient } from "../src/components/AdminOverviewClient";
import {
  AdminFeeBalancesPanel,
  feeBalanceStatus,
  previewForgive,
  type FeesResponse,
} from "../src/components/AdminFeeBalancesPanel";

// Public, checksum-valid sample addresses (well-known burn or example addresses).
const EVM_TREASURY = "0x000000000000000000000000000000000000dEaD";
const EVM_ROUTER = "0x1111111111111111111111111111111111111111";
const SOL_TREASURY = "11111111111111111111111111111111";
const BTC_TREASURY = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const TRON_TREASURY = "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t";

const CONFIRMATIONS: Record<NetworkKey, number> = {
  base: 2,
  polygon: 3,
  arbitrum: 2,
  bsc: 3,
  solana: 1,
  bitcoin: 1,
  litecoin: 2,
  dogecoin: 6,
  tron: 1,
  base_sepolia: 1,
};

function runtime(overrides: Partial<NetworksRuntimeInput> = {}): NetworksRuntimeInput {
  return {
    confirmationsRequired: { ...CONFIRMATIONS },
    treasuries: {
      base: EVM_TREASURY,
      polygon: EVM_TREASURY,
      arbitrum: SEED_PLACEHOLDER_EVM_TREASURY,
      bsc: EVM_TREASURY,
      base_sepolia: SEED_PLACEHOLDER_EVM_TREASURY,
      solana: SOL_TREASURY,
      bitcoin: BTC_TREASURY,
      litecoin: "",
      dogecoin: "",
      tron: TRON_TREASURY,
    },
    routers: { base: EVM_ROUTER, polygon: EVM_ROUTER, arbitrum: EVM_ROUTER, bsc: "", base_sepolia: "" },
    platformFeeBps: 50,
    baseFeeBps: 50,
    promoZeroFee: false,
    minInvoiceUsd: 0.5,
    maxInvoiceUsd: 1_000_000,
    btcFeeMode: "direct_merchant_verified",
    ...overrides,
  };
}

const PLATFORM = {
  treasury_base: EVM_TREASURY,
  treasury_polygon: SEED_PLACEHOLDER_EVM_TREASURY,
  treasury_arbitrum: SEED_PLACEHOLDER_EVM_TREASURY,
  treasury_bsc: EVM_TREASURY,
  treasury_base_sepolia: SEED_PLACEHOLDER_EVM_TREASURY,
  router_base: EVM_ROUTER,
  router_polygon: EVM_ROUTER,
  router_arbitrum: EVM_ROUTER,
  router_bsc: "",
  router_base_sepolia: "",
};

function state(settings: Record<string, string> = {}): NetworkControlsState {
  return readNetworkControls(settings, CONFIRMATIONS);
}

// ------------------------------------------------------------------ PATCH validation

test("a PATCH must name a known network and change something", () => {
  assert.equal(parseNetworksPatch({ network: "ethereum", chain_enabled: false }).ok, false);
  const empty = parseNetworksPatch({ network: "tron" });
  assert.equal(empty.ok, false);
  assert.match((empty as { error: string }).error, /Nothing to change/);
  assert.equal(parseNetworksPatch("not an object").ok, false);
  assert.equal(parseNetworksPatch({ network: "tron", chain_enable: false }).ok, false, "unknown keys are refused");
  const ok = parseNetworksPatch({ network: "tron", chain_enabled: false });
  assert.deepEqual(ok, { ok: true, patch: { network: "tron", chain_enabled: false } });
});

test("coins must belong to the network, and only mainnets have coin controls", () => {
  const wrongCoin = parseNetworksPatch({ network: "tron", coins: { BTC: { enabled: false } } });
  assert.equal(wrongCoin.ok, false);
  assert.match((wrongCoin as { error: string }).error, /BTC is not a coin on TRON/);
  assert.equal(parseNetworksPatch({ network: "base_sepolia", coins: { USDC: { enabled: false } } }).ok, false);
  assert.equal(parseNetworksPatch({ network: "base", coins: { USDC: {} } }).ok, false, "an empty coin entry is refused");
  assert.equal(
    parseNetworksPatch({ network: "base", coins: { USDC: { enabled: false, colour: "red" } } }).ok,
    false,
    "unknown coin keys are refused"
  );
  assert.equal(parseNetworksPatch({ network: "base", coins: { EURC: { enabled: false } } }).ok, true);
});

test("limits must be positive, at most 10 million, at most 2 decimals, and min <= max", () => {
  const bad = [0, -5, 10_000_001, 1.234, Number.NaN];
  for (const value of bad) {
    assert.equal(
      parseNetworksPatch({ network: "bitcoin", coins: { BTC: { min_usd: value } } }).ok,
      false,
      `min ${value} is refused`
    );
  }
  const inverted = parseNetworksPatch({ network: "bitcoin", coins: { BTC: { min_usd: 500, max_usd: 100 } } });
  assert.equal(inverted.ok, false);
  assert.match((inverted as { error: string }).error, /above its maximum/);
  const good = parseNetworksPatch({ network: "bitcoin", coins: { BTC: { min_usd: 10, max_usd: null } } });
  assert.deepEqual(good, { ok: true, patch: { network: "bitcoin", coins: { BTC: { min_usd: 10, max_usd: null } } } });
});

test("confirmations: within each network's bounds; TRON and Solana cannot be set", () => {
  assert.equal(parseNetworksPatch({ network: "tron", confirmations: 3 }).ok, false);
  assert.equal(parseNetworksPatch({ network: "solana", confirmations: 3 }).ok, false);
  assert.equal(CONFIRMATION_POLICY.tron.editable, false);
  assert.match(CONFIRMATION_POLICY.tron.note, /solidified, about 1 minute/);
  assert.equal(parseNetworksPatch({ network: "bitcoin", confirmations: 13 }).ok, false);
  assert.equal(parseNetworksPatch({ network: "bitcoin", confirmations: 0 }).ok, false);
  assert.equal(parseNetworksPatch({ network: "bitcoin", confirmations: 2.5 }).ok, false);
  assert.equal(parseNetworksPatch({ network: "polygon", confirmations: 128 }).ok, true);
  assert.equal(parseNetworksPatch({ network: "dogecoin", confirmations: 60 }).ok, true);
  assert.equal(parseNetworksPatch({ network: "litecoin", confirmations: 25 }).ok, false);
});

// ------------------------------------------------------------------ apply and diff

test("applying a patch reports the exact before and after", () => {
  const before = state();
  const parsed = parseNetworksPatch({ network: "tron", chain_enabled: false, coins: { TRX: { enabled: false } } });
  assert.ok(parsed.ok);
  const applied = applyNetworksPatch(before, parsed.patch);
  assert.ok(applied.ok);
  assert.deepEqual(applied.changes, [
    { field: "chain_enabled", network: "tron", from: true, to: false },
    { field: "coin_enabled", network: "tron", currency: "TRX", from: true, to: false },
  ]);
  assert.deepEqual(applied.next.disabledRails, ["tron:TRX"]);
  assert.equal(changesNeedStepUp(applied.changes), false, "switches need no step-up");
});

test("limits merge with the coin's existing ones before min <= max is checked", () => {
  const before = state({ rail_limits_json: JSON.stringify({ "bitcoin:BTC": { maxUsd: 100 } }) });
  const conflict = applyNetworksPatch(before, { network: "bitcoin", coins: { BTC: { min_usd: 200 } } });
  assert.equal(conflict.ok, false);
  assert.match((conflict as { error: string }).error, /would be above its maximum/);

  const widened = applyNetworksPatch(before, { network: "bitcoin", coins: { BTC: { min_usd: 20, max_usd: null } } });
  assert.ok(widened.ok);
  assert.deepEqual(widened.next.railLimits["bitcoin:BTC"], { minUsd: 20 });
  assert.deepEqual(widened.changes, [
    { field: "min_usd", network: "bitcoin", currency: "BTC", from: null, to: 20 },
    { field: "max_usd", network: "bitcoin", currency: "BTC", from: 100, to: null },
  ]);

  const cleared = applyNetworksPatch(before, { network: "bitcoin", coins: { BTC: { max_usd: null } } });
  assert.ok(cleared.ok);
  assert.equal(cleared.next.railLimits["bitcoin:BTC"], undefined, "no bound left removes the entry");
});

test("a patch that matches the stored values changes nothing", () => {
  const before = state({ disabled_rails_json: '["dogecoin:DOGE"]' });
  const applied = applyNetworksPatch(before, { network: "dogecoin", coins: { DOGE: { enabled: false } }, chain_enabled: true });
  assert.ok(applied.ok);
  assert.deepEqual(applied.changes, []);
  assert.deepEqual(planNetworkControlWrites(before, applied.next, applied.changes), []);
});

test("confirmations changes need step-up and mirror the Bitcoin key", () => {
  const before = state();
  const applied = applyNetworksPatch(before, { network: "bitcoin", confirmations: 3 });
  assert.ok(applied.ok);
  assert.deepEqual(applied.changes, [{ field: "confirmations", network: "bitcoin", from: 1, to: 3 }]);
  assert.equal(changesNeedStepUp(applied.changes), true);
  assert.deepEqual(planNetworkControlWrites(before, applied.next, applied.changes), [
    { key: "confirmations_bitcoin", value: "3" },
    { key: "btc_min_confirmations", value: "3" },
  ]);
});

test("writes: coin switches and limits are serialized in full, toggles keep the saved list in sync", () => {
  const before = state({ enabled_chains_json: '["base","polygon"]', chain_enabled_solana: "false" });
  const applied = applyNetworksPatch(before, {
    network: "solana",
    chain_enabled: true,
    coins: { SOL: { enabled: false, min_usd: 5 } },
  });
  assert.ok(applied.ok);
  const writes = planNetworkControlWrites(before, applied.next, applied.changes);
  const byKey = Object.fromEntries(writes.map((w) => [w.key, w.value]));
  assert.equal(byKey.chain_enabled_solana, "true");
  // litecoin, dogecoin and tron are on while their key is absent; the list
  // written is every network that is on afterwards.
  assert.deepEqual(JSON.parse(byKey.enabled_chains_json), ["base", "polygon", "solana", "litecoin", "dogecoin", "tron"]);
  assert.deepEqual(JSON.parse(byKey.disabled_rails_json), ["solana:SOL"]);
  assert.deepEqual(JSON.parse(byKey.rail_limits_json), { "solana:SOL": { minUsd: 5 } });
  // Reading the written values back gives the intended state.
  const after = resolveChainToggles({
    enabled_chains_json: byKey.enabled_chains_json,
    chain_enabled_solana: byKey.chain_enabled_solana,
  });
  assert.equal(after.chainEnabled.solana, true);
  assert.equal(after.chainEnabled.bitcoin, false);
});

test("planChainToggleWrites writes nothing for a switch that is already in place", () => {
  const before = resolveChainToggles({}).chainEnabled;
  assert.deepEqual(planChainToggleWrites(before, { base: true, tron: true }).writes, []);
  const off = planChainToggleWrites(before, { tron: false, base: true });
  assert.deepEqual(off.changed, ["tron"]);
  assert.deepEqual(off.writes[0], { key: "chain_enabled_tron", value: "false" });
  assert.deepEqual(JSON.parse(off.writes[1].value), enabledChainsListFor(off.after));
  assert.equal(JSON.parse(off.writes[1].value).includes("tron"), false);
});

test("diffNetworkControls compares every network and every rail", () => {
  const a = state();
  const b: NetworkControlsState = {
    ...a,
    chainEnabled: { ...a.chainEnabled, base: false },
    disabledRails: ["polygon:POL"],
    railLimits: { "tron:USDT": { maxUsd: 5000 } },
  };
  assert.deepEqual(diffNetworkControls(a, b), [
    { field: "chain_enabled", network: "base", from: true, to: false },
    { field: "coin_enabled", network: "polygon", currency: "POL", from: true, to: false },
    { field: "max_usd", network: "tron", currency: "USDT", from: null, to: 5000 },
  ]);
});

test("change descriptions are short and specific", () => {
  assert.equal(
    describeNetworkControlChange({ field: "coin_enabled", network: "tron", currency: "TRX", from: true, to: false }),
    "TRX on TRON turned off"
  );
  assert.equal(
    describeNetworkControlChange({ field: "min_usd", network: "bitcoin", currency: "BTC", from: null, to: 25 }),
    "BTC on Bitcoin minimum global to $25.00"
  );
  assert.equal(
    describeNetworkControlChange({ field: "confirmations", network: "dogecoin", from: 6, to: 10 }),
    "Dogecoin confirmations 6 to 10"
  );
});

// ------------------------------------------------------------------ PATCH /api/admin/system

const SYSTEM_EFFECTIVE = {
  maintenanceMessage: "Paused for maintenance.",
  invoiceExpiryMinutes: 30,
  minInvoiceUsd: 0.5,
  maxInvoiceUsd: 1_000_000,
};

test("system PATCH: stale copies of unchanged switches write nothing", () => {
  const settings = { maintenance_mode: "false", maintenance_checkout_paused: "false", chain_enabled_tron: "false" };
  const plan = planSystemSettingsPatch(settings, SYSTEM_EFFECTIVE, {
    maintenance_mode: false,
    maintenance_checkout_paused: false,
    maintenance_message: "Paused for maintenance.",
    chain_toggles: { base: true, tron: false },
  });
  assert.ok(plan.ok);
  assert.deepEqual(plan.writes, []);
  assert.deepEqual(plan.changes, {});
  assert.equal(plan.killSwitch, false);
});

test("system PATCH: each changed key is reported with its old and new value", () => {
  const plan = planSystemSettingsPatch({ maintenance_mode: "false" }, SYSTEM_EFFECTIVE, {
    maintenance_mode: true,
    maintenance_checkout_paused: true,
    chain_toggles: { dogecoin: false },
    invoice_expiry_minutes: 45,
    terms_version: "2.0",
  });
  assert.ok(plan.ok);
  assert.deepEqual(plan.changes, {
    maintenance_mode: { from: false, to: true },
    maintenance_checkout_paused: { from: false, to: true },
    chain_enabled_dogecoin: { from: true, to: false },
    invoice_expiry_minutes: { from: 30, to: 45 },
    terms_version: { from: "1.0", to: "2.0" },
  });
  assert.equal(plan.killSwitch, true);
  const keys = plan.writes.map((w) => w.key);
  assert.deepEqual(keys, [
    "maintenance_mode",
    "maintenance_checkout_paused",
    "chain_enabled_dogecoin",
    "enabled_chains_json",
    "invoice_expiry_minutes",
    "terms_version",
  ]);
});

test("system PATCH: \"true\" adds the network to enabled_chains_json (write side of B7)", () => {
  const plan = planSystemSettingsPatch(
    { enabled_chains_json: '["base","polygon"]', chain_enabled_bitcoin: "false" },
    SYSTEM_EFFECTIVE,
    { chain_toggles: { bitcoin: true } }
  );
  assert.ok(plan.ok);
  const list = JSON.parse(plan.writes.find((w) => w.key === "enabled_chains_json")!.value);
  assert.ok(list.includes("bitcoin"));
  assert.equal(plan.writes.find((w) => w.key === "chain_enabled_bitcoin")?.value, "true");
});

test("system PATCH: a minimum above the maximum in force is refused, and a full list writes only differences", () => {
  const refused = planSystemSettingsPatch({}, SYSTEM_EFFECTIVE, { min_invoice_usd: 2_000_000 });
  assert.equal(refused.ok, false);
  const list = planSystemSettingsPatch(
    {
      enabled_chains_json: JSON.stringify(["base", "polygon", "arbitrum", "bsc", "solana", "bitcoin", "litecoin", "dogecoin", "tron"]),
      chain_enabled_base: "true",
    },
    SYSTEM_EFFECTIVE,
    { enabled_chains: ["base", "polygon", "arbitrum", "bsc", "solana", "bitcoin", "litecoin", "dogecoin", "tron"] }
  );
  assert.ok(list.ok);
  assert.equal(list.writes.some((w) => w.key === "enabled_chains_json"), false);
  assert.equal(list.writes.some((w) => w.key === "chain_enabled_base"), false);
  assert.ok(list.writes.some((w) => w.key === "chain_enabled_base_sepolia" && w.value === "false"));
  assert.deepEqual(list.changes, {}, "base_sepolia was already off (not in the saved list)");
});

// ------------------------------------------------------------------ coverage matrix

test("the coverage matrix has one row per mainnet rail, in order", () => {
  const view = buildAdminNetworksView({ settings: {}, platform: PLATFORM, runtime: runtime(), rpcEndpoints: [] });
  assert.equal(view.coverage.length, 22);
  assert.equal(view.coverage.length, MAINNET_RAILS.length);
  assert.deepEqual(
    view.coverage.map((r) => r.rail_key),
    MAINNET_RAILS.map((r) => r.key)
  );
  assert.equal(view.networks.length, 9);
  assert.equal(view.totals.offered, 22);
  assert.equal(view.live.loaded, false);
});

test("coverage rows: switches, limits, fee wallet and contracts", () => {
  const view = buildAdminNetworksView({
    settings: {
      chain_enabled_dogecoin: "false",
      disabled_rails_json: '["tron:TRX"]',
      rail_limits_json: JSON.stringify({ "tron:USDT": { minUsd: 10, maxUsd: 5000 }, "bitcoin:BTC": { minUsd: 0.1 } }),
    },
    platform: PLATFORM,
    runtime: runtime(),
    rpcEndpoints: [],
  });
  const row = (key: string) => view.coverage.find((r) => r.rail_key === key)!;

  assert.equal(row("tron:TRX").enabled, false);
  assert.equal(row("tron:TRX").offered, false);
  assert.equal(row("dogecoin:DOGE").network_enabled, false);
  assert.equal(row("dogecoin:DOGE").offered, false);
  assert.equal(view.totals.offered, 20);

  assert.deepEqual(row("tron:USDT").limit, { min_usd: 10, max_usd: 5000 });
  assert.deepEqual(row("tron:USDT").effective, { min_usd: 10, max_usd: 5000 });
  assert.deepEqual(row("bitcoin:BTC").effective, { min_usd: 0.5, max_usd: 1_000_000 }, "the stricter global minimum applies");
  assert.deepEqual(row("base:USDC").limit, { min_usd: null, max_usd: null });

  assert.equal(row("base:USDC").fee_wallet_set, true);
  assert.equal(row("arbitrum:USDC").fee_wallet_set, false, "the seed placeholder is not a fee wallet");
  assert.equal(row("litecoin:LTC").fee_wallet_set, false);
  assert.equal(row("tron:USDT").fee_wallet_set, true);

  assert.equal(row("base:USDC").contract, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
  assert.equal(row("base:USDC").explorer_url, "https://basescan.org/token/0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
  assert.equal(row("base:ETH").contract, null);
  assert.equal(row("base:ETH").explorer_url, null);
  assert.equal(row("tron:USDT").explorer_url, "https://tronscan.org/#/token20/TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t");
  assert.match(row("solana:USDC").explorer_url ?? "", /^https:\/\/solscan\.io\/token\//);
  assert.equal(row("tron:USDT").token_standard, "TRC-20");
  assert.equal(row("bsc:USDT").decimals, 18);
});

test("coverage rows: how the fee is taken on each rail", () => {
  const view = buildAdminNetworksView({ settings: {}, platform: PLATFORM, runtime: runtime(), rpcEndpoints: [] });
  const fee = (key: string) => view.coverage.find((r) => r.rail_key === key)!.fee;
  assert.equal(fee("base:USDC").method, "router");
  assert.equal(fee("base:USDT").method, "router");
  assert.equal(fee("base:ETH").method, "fee_balance");
  assert.equal(fee("base:EURC").method, "router");
  assert.equal(fee("base:EURC").conditional, true, "EURC depends on the router whitelist");
  assert.equal(fee("arbitrum:USDC").method, "fee_balance", "no usable fee wallet: no router split");
  assert.equal(fee("bsc:USDC").method, "fee_balance", "no router on BSC");
  assert.equal(fee("solana:USDC").method, "solana_split");
  assert.equal(fee("solana:SOL").method, "solana_split");
  assert.equal(fee("bitcoin:BTC").method, "fee_balance");
  assert.equal(fee("litecoin:LTC").method, "fee_balance");
  assert.equal(fee("dogecoin:DOGE").method, "fee_balance");
  assert.equal(fee("tron:USDT").method, "fee_balance");
  assert.equal(fee("tron:TRX").method, "fee_balance");

  const atomic = buildAdminNetworksView({
    settings: {},
    platform: PLATFORM,
    runtime: runtime({ btcFeeMode: "atomic_multi_output" }),
    rpcEndpoints: [],
  });
  assert.equal(atomic.coverage.find((r) => r.rail_key === "bitcoin:BTC")!.fee.method, "btc_split");

  const promo = buildAdminNetworksView({
    settings: {},
    platform: PLATFORM,
    runtime: runtime({ platformFeeBps: 0, promoZeroFee: true }),
    rpcEndpoints: [],
  });
  assert.ok(promo.coverage.every((r) => r.fee.method === "none"));
});

test("live reads: router fee and EURC, prices, and plain-words mismatches", () => {
  const view = buildAdminNetworksView({
    settings: {},
    platform: PLATFORM,
    runtime: runtime(),
    rpcEndpoints: [],
    live: {
      loadedAt: "2026-11-30T10:00:00.000Z",
      routers: {
        base: { ok: true, feeBps: 40, treasuryWallet: EVM_ROUTER, owner: EVM_TREASURY, version: "1", acceptsEurc: false },
        polygon: { ok: false },
      },
      prices: { BTC: 90_000, DOGE: null, EURC: 1.08 },
    },
  });
  const base = view.networks.find((n) => n.network === "base")!;
  assert.equal(base.router?.onchain.state, "ok");
  assert.equal(base.router?.onchain.fee_bps, 40);
  assert.equal(base.router?.onchain.notes.length, 3, "rate, treasury and version notes");
  assert.equal(view.networks.find((n) => n.network === "polygon")!.router?.onchain.state, "unreadable");
  assert.equal(view.networks.find((n) => n.network === "arbitrum")!.router?.onchain.state, "not_loaded");
  assert.equal(view.networks.find((n) => n.network === "bsc")!.router?.onchain.state, "no_router");
  const row = (key: string) => view.coverage.find((r) => r.rail_key === key)!;
  assert.equal(row("base:EURC").fee.method, "fee_balance");
  assert.equal(row("base:EURC").fee.conditional, false);
  assert.equal(row("bitcoin:BTC").price.state, "available");
  assert.equal(row("dogecoin:DOGE").price.state, "unavailable");
  assert.equal(row("solana:SOL").price.state, "not_checked");
  assert.equal(row("base:USDC").price.state, "pegged");
  assert.equal(view.live.loaded, true);
});

test("a router that charges 0 bps is skipped: its USDC and USDT fees go on the fee balance", () => {
  const view = buildAdminNetworksView({
    settings: {},
    platform: PLATFORM,
    runtime: runtime(),
    rpcEndpoints: [],
    live: {
      loadedAt: "2026-11-30T10:00:00.000Z",
      routers: { polygon: { ok: true, feeBps: 0, treasuryWallet: EVM_TREASURY, owner: EVM_TREASURY, version: "2" } },
    },
  });
  const polygon = view.networks.find((n) => n.network === "polygon")!;
  assert.equal(polygon.coins.find((c) => c.currency === "USDC")!.fee.method, "fee_balance");
  assert.match(polygon.fee_summary, /charges 0 bps/);
  assert.equal(view.networks.find((n) => n.network === "base")!.coins.find((c) => c.currency === "USDC")!.fee.method, "router");
});

test("network cards: confirmations, fee wallet source and RPC health", () => {
  const view = buildAdminNetworksView({
    settings: { treasury_tron_address: "", confirmations_bitcoin: "2" },
    platform: PLATFORM,
    runtime: runtime(),
    rpcEndpoints: [
      { chain_key: "tron", is_enabled: true, status: "healthy", last_checked_at: "2026-11-30T09:00:00.000Z" },
      { chain_key: "tron", is_enabled: true, status: "cooldown", last_checked_at: "2026-11-30T09:30:00.000Z" },
      { chain_key: "bitcoin", is_enabled: false, status: "healthy", last_checked_at: null },
    ],
  });
  const card = (n: NetworkKey) => view.networks.find((c) => c.network === n)!;
  assert.equal(card("tron").confirmations.editable, false);
  assert.equal(card("solana").confirmations.editable, false);
  assert.equal(card("bitcoin").confirmations.editable, true);
  assert.equal(card("bitcoin").confirmations.saved, "2");
  assert.equal(card("base").confirmations.saved, null);

  // The TRON wallet in use comes from the environment, not from the empty setting.
  assert.equal(card("tron").fee_wallet.source, "env");
  assert.equal(card("tron").fee_wallet.differs, true);
  assert.match(card("tron").fee_wallet.status_label, /TREASURY_WALLET_TRON/);
  assert.match(card("tron").fee_wallet.purpose, /fee-balance payments in USDT/);
  assert.match(card("litecoin").fee_wallet.purpose, /only marks your own store as fee-free/);
  assert.equal(card("polygon").fee_wallet.source, "env", "saved placeholder, env value used");
  assert.equal(card("arbitrum").fee_wallet.source, "placeholder");

  assert.equal(card("tron").rpc.state, "degraded");
  assert.equal(card("tron").rpc.healthy, 1);
  assert.equal(card("tron").rpc.last_checked_at, "2026-11-30T09:30:00.000Z");
  assert.equal(card("bitcoin").rpc.state, "fallback_only");
  assert.equal(card("dogecoin").rpc.state, "fallback_only");
  assert.match(card("dogecoin").rpc.summary, /built-in public endpoints/);
});

test("status pill: on, partial, every coin off, paused", () => {
  const view = buildAdminNetworksView({
    settings: { disabled_rails_json: '["tron:TRX","bitcoin:BTC"]', chain_enabled_litecoin: "false" },
    platform: PLATFORM,
    runtime: runtime(),
    rpcEndpoints: [],
  });
  const status = (n: NetworkKey) => view.networks.find((c) => c.network === n)!.status;
  assert.equal(status("base"), "on");
  assert.equal(status("tron"), "partial");
  assert.equal(status("bitcoin"), "no_coins");
  assert.equal(status("litecoin"), "paused");
});

// ------------------------------------------------------------------ helpers

test("fee wallet checks and address sources", () => {
  assert.equal(isUsableFeeWallet("base", SEED_PLACEHOLDER_EVM_TREASURY), false);
  assert.equal(isUsableFeeWallet("base", EVM_TREASURY), true);
  assert.equal(isUsableFeeWallet("tron", TRON_TREASURY), true);
  assert.equal(isUsableFeeWallet("litecoin", BTC_TREASURY), false, "a Bitcoin address is not a Litecoin wallet");
  assert.equal(describeAddressSource("base", EVM_TREASURY.toLowerCase(), EVM_TREASURY), "saved");
  assert.equal(describeAddressSource("tron", "", TRON_TREASURY), "env");
  assert.equal(describeAddressSource("tron", "", ""), "none");
  assert.equal(tokenExplorerUrl("base", "native_eth"), null);
  assert.equal(tokenExplorerUrl("bitcoin", "native_btc"), null);
});

test("fee method helper matches the settlement rules", () => {
  const base = { feeBps: 50, feeWalletUsable: true, routerValid: true, btcFeeMode: "direct_merchant_verified" as const };
  assert.equal(resolveRailFeeMethod({ ...base, network: "polygon", currency: "POL" }).method, "fee_balance");
  assert.equal(resolveRailFeeMethod({ ...base, network: "polygon", currency: "USDT" }).method, "router");
  assert.equal(resolveRailFeeMethod({ ...base, network: "base", currency: "EURC", routerAcceptsToken: true }).method, "router");
  assert.equal(resolveRailFeeMethod({ ...base, network: "solana", currency: "USDT", feeWalletUsable: false }).method, "fee_balance");
  assert.equal(resolveRailFeeMethod({ ...base, network: "tron", currency: "USDT" }).method, "fee_balance");
});

test("RPC summary with no rows uses the built-in endpoints", () => {
  const s = summarizeRpcEndpoints([], "litecoin");
  assert.equal(s.state, "fallback_only");
  assert.equal(s.configured, 0);
});

// ------------------------------------------------------------------ rendering

const stubRouter = {
  back() {},
  forward() {},
  refresh() {},
  push() {},
  replace() {},
  prefetch() {},
  hmrRefresh() {},
};

function render(element: ReactElement): string {
  const html = renderToStaticMarkup(
    createElement(AppRouterContext.Provider, { value: stubRouter as never }, element)
  );
  return html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, " ");
}

test("the Networks & Coins tab renders the matrix and one card per network", () => {
  const view = buildAdminNetworksView({
    settings: { disabled_rails_json: '["tron:TRX"]' },
    platform: PLATFORM,
    runtime: runtime(),
    rpcEndpoints: [],
  });
  const text = render(createElement(AdminNetworksClient, { initialView: view, active: false }));
  assert.match(text, /Networks & Coins/);
  assert.match(text, /Coverage of all 22 coins/);
  assert.match(text, /USDT on TRON Mainnet/);
  assert.match(text, /Final when the block is solidified, about 1 minute/);
  assert.match(text, /Edit in Wallets & Contracts/);
  assert.match(text, /Open in Multi-RPC Pool/);
  assert.match(text, /On, 1 of 2 coins/);
  assert.match(text, /21 of 22/);
  for (const name of [
    "Base Mainnet",
    "Polygon Mainnet",
    "Arbitrum One",
    "Solana Mainnet",
    "Bitcoin Mainnet",
    "Litecoin Mainnet",
    "Dogecoin Mainnet",
    "TRON Mainnet",
  ]) {
    assert.ok(text.includes(name), `${name} card is shown`);
  }
  assert.match(text, /testnet invoices whatever its switch says/);
  assert.equal(/[\u{1F300}-\u{1FAFF}]/u.test(text), false, "no emoji");

  const failed = render(createElement(AdminNetworksClient, { initialView: null, loadError: "Database timeout." }));
  assert.match(failed, /could not be loaded/);
  assert.match(failed, /Database timeout\./);
});

test("Operations lists every network with its real coins and tells the truth about the fee", () => {
  const chainEnabled = resolveChainToggles({}).chainEnabled;
  const text = render(
    createElement(AdminSettingsClient, {
      initialSettings: { ...PLATFORM, id: 1, fee_percent: 0.5, promo_zero_fee: 0, updated_at: "" },
      initialPolicy: {
        maintenanceCheckoutPaused: false,
        maintenanceMessage: "Paused for maintenance.",
        chainEnabled,
        platformFeeBps: 50,
        promoZeroFee: false,
        invoiceExpiryMinutes: 30,
        minInvoiceUsd: 0.5,
        maxInvoiceUsd: 1_000_000,
        confirmations: CONFIRMATIONS,
        whitelabelSurchargeBps: 50,
        whitelabelFreeThresholdUsd: 20000,
      },
    })
  );
  for (const row of [
    "Base Mainnet USDC / USDT / EURC / ETH",
    "Polygon Mainnet USDC / USDT / POL",
    "Arbitrum One USDC / USDT / ETH",
    "BNB Smart Chain (BSC) USDC / USDT / BNB",
    "Solana Mainnet USDC / USDT / EURC / SOL",
    "Bitcoin Mainnet BTC",
    "Litecoin Mainnet LTC",
    "Dogecoin Mainnet DOGE",
    "TRON Mainnet USDT / TRX",
    "(testnet) USDC / USDT",
  ]) {
    assert.ok(text.includes(row), `toggle row "${row}"`);
  }
  assert.match(text, /The fee applies to every payment/);
  assert.match(text, /On Bitcoin, Litecoin, Dogecoin and TRON/);
  assert.match(
    text,
    /needed to change the platform fee, the 0% promotion, the white-label surcharge and threshold, or the fee balance limit/
  );
  assert.equal(/This setting sets the fee on Solana and Bitcoin/.test(text), false, "the old note is gone");
  assert.match(text, /Confirmations per network are set in Networks & Coins/);
  // The fee balance limit: built-in $5 when no value is passed, and what it does.
  assert.match(text, /Fee balance limit \(USD\)/);
  assert.match(text, /From \$1 to \$100,000\. Built-in default: \$5\./);
  assert.match(text, /When an account's balance reaches this limit, those payment methods pause for that account until the balance is paid/);
  assert.match(text, /A custom limit set on a merchant's profile .* overrides this default for that account/);
  // Public text quotes the platform default through the {{fee_limit}} token, so it follows this setting.
  assert.match(
    text,
    /The public pages, the docs, the integration guides, the guides and the blog quote this default and show a new value on their own within 15 seconds, with no deploy\./
  );
  assert.equal(text.includes("do not change with this setting"), false, "the old note is gone");
  assert.equal(/describe the \$5\s+default/.test(text), false, "no claim that public pages describe $5");
  // What a new value reaches and when, as the gate and the 15-second runtime cache apply it.
  assert.match(text, /and so does its white-label branding/);
  assert.match(
    text,
    /A new value applies within 15 seconds, in both directions, to new invoices, and checkouts already open where the customer has not yet chosen the coin or entered the amount; a checkout whose coin and amount are already set is not affected\./
  );
  assert.match(text, /Lowering it asks you to confirm and says how many accounts it pauses\./);
  assert.equal(text.includes("invoices already created are not affected"), false);
  assert.equal(text.includes("applies to new invoices at once"), false);
  // No repair note while the saved value is usable.
  assert.equal(text.includes("The saved value is not a limit Payvify can use"), false);
});

test("Operations: an unusable saved limit counts as a change, so saving the amount shown repairs it", () => {
  const html = renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: stubRouter as never },
      createElement(AdminSettingsClient, {
        initialSettings: { ...PLATFORM, id: 1, fee_percent: 0.5, promo_zero_fee: 0, updated_at: "" },
        initialPolicy: {
          maintenanceCheckoutPaused: false,
          maintenanceMessage: "Paused for maintenance.",
          chainEnabled: resolveChainToggles({}).chainEnabled,
          platformFeeBps: 50,
          promoZeroFee: false,
          invoiceExpiryMinutes: 30,
          minInvoiceUsd: 0.5,
          maxInvoiceUsd: 1_000_000,
          confirmations: CONFIRMATIONS,
          whitelabelSurchargeBps: 50,
          whitelabelFreeThresholdUsd: 20000,
          feeBalanceLimitUsd: 5,
          feeBalanceLimitSavedUnusable: true,
        },
      })
    )
  );
  const text = html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/\s+/g, " ");
  assert.match(text, /The saved value is not a limit Payvify can use, so \$5\.00 applies\. Save to store the amount shown\./);
  // The field counts as changed: step-up is asked for before anything is sent.
  assert.match(text, /Your change includes the fee, the white-label values or the fee balance limit/);
  assert.match(html, /aria-describedby="admin-fee-limit-note admin-fee-limit-repair admin-fee-limit-help"/);
  assert.match(html, /id="admin-fee-limit-repair"/);
});

test("Operations: the fee balance limit field shows the platform default in force", () => {
  const html = renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: stubRouter as never },
      createElement(AdminSettingsClient, {
        initialSettings: { ...PLATFORM, id: 1, fee_percent: 0.5, promo_zero_fee: 0, updated_at: "" },
        initialPolicy: {
          maintenanceCheckoutPaused: false,
          maintenanceMessage: "Paused for maintenance.",
          chainEnabled: resolveChainToggles({}).chainEnabled,
          platformFeeBps: 50,
          promoZeroFee: false,
          invoiceExpiryMinutes: 30,
          minInvoiceUsd: 0.5,
          maxInvoiceUsd: 1_000_000,
          confirmations: CONFIRMATIONS,
          whitelabelSurchargeBps: 50,
          whitelabelFreeThresholdUsd: 20000,
          feeBalanceLimitUsd: 12.5,
        },
      })
    )
  );
  assert.match(html, /id="admin-fee-limit"[^>]*value="12\.50"|value="12\.50"[^>]*id="admin-fee-limit"/);
  assert.match(html, /data-tour="ops-fee-balance-limit"/);
  // Nothing is changed on a fresh form, so no step-up warning is shown.
  assert.equal(html.includes("Your change includes the fee"), false);
});

test("the RPC tab has groups for Litecoin, Dogecoin and TRON and no stale network count", () => {
  const text = render(createElement(AdminRpcClient, { initialEndpoints: [], initialEnabledChains: ["base", "tron"] }));
  for (const name of ["Litecoin Mainnet", "Dogecoin Mainnet", "TRON Mainnet", "Bitcoin Mainnet", "Base Sepolia"]) {
    assert.ok(text.includes(name), `${name} group`);
  }
  assert.match(text, /Solana, Bitcoin, Litecoin, Dogecoin and TRON/);
  assert.equal(/EVM, Solana, and Bitcoin/.test(text), false);
  assert.equal(/7 networks/.test(text), false);
  assert.match(text, /dogechain\.com v3 interface/);
});

test("Wallets & Contracts has the Litecoin, Dogecoin and TRON fee wallets and shows the address in use", () => {
  const none = (envKey: string) => ({
    saved: "",
    effective: "",
    source: "none" as const,
    env_key: envKey,
    differs: false,
    usable: false,
  });
  const text = render(
    createElement(AdminWalletsClient, {
      initialSettings: { ...PLATFORM, id: 1, fee_percent: 0.5, promo_zero_fee: 0, updated_at: "" },
      initialMultiChainSettings: {
        deployer_wallet_address: "",
        solana_gas_wallet_address: "",
        treasury_solana_address: "",
        treasury_bitcoin_address: "",
        treasury_litecoin_address: "",
        treasury_dogecoin_address: "",
        treasury_tron_address: "",
        btc_fee_mode: "direct_merchant_verified",
        btc_min_confirmations: 1,
        solana_rpc_primary_masked: "",
        solana_rpc_secondary_masked: "",
        solana_rpc_tertiary_masked: "",
        bitcoin_api_primary: "",
        bitcoin_api_secondary: "",
        effective_treasuries: {
          base: { saved: EVM_TREASURY, effective: EVM_TREASURY, source: "saved", env_key: "TREASURY_WALLET_BASE", differs: false, usable: true },
          polygon: {
            saved: SEED_PLACEHOLDER_EVM_TREASURY,
            effective: EVM_TREASURY,
            source: "env",
            env_key: "TREASURY_WALLET_POLYGON",
            differs: true,
            usable: true,
          },
          arbitrum: none("TREASURY_WALLET_ARBITRUM"),
          bsc: none("TREASURY_WALLET_BSC"),
          base_sepolia: none("TREASURY_WALLET_BASE_SEPOLIA"),
          solana: none("TREASURY_WALLET_SOLANA"),
          bitcoin: none("TREASURY_WALLET_BITCOIN"),
          litecoin: none("TREASURY_WALLET_LITECOIN"),
          dogecoin: none("TREASURY_WALLET_DOGECOIN"),
          tron: {
            saved: "",
            effective: TRON_TREASURY,
            source: "env",
            env_key: "TREASURY_WALLET_TRON",
            differs: true,
            usable: true,
            purpose: "Receives fee-balance payments in USDT and marks your own store as fee-free.",
          },
        },
        effective_routers: {
          base: { saved: EVM_ROUTER, effective: EVM_ROUTER, source: "saved", env_key: "ROUTER_BASE", differs: false, usable: true },
          polygon: none("ROUTER_POLYGON"),
          arbitrum: none("ROUTER_ARBITRUM"),
          bsc: none("ROUTER_BSC"),
          base_sepolia: none("ROUTER_BASE_SEPOLIA"),
        },
      },
      initialWarnings: {
        hasWarnings: false,
        placeholderEvmChains: [],
        emptyNonEvmChains: [],
        missingFeeWalletChains: ["Litecoin", "Dogecoin"],
      },
      active: false,
    })
  );
  assert.match(text, /Litecoin fee wallet \(ltc1, L or M\)/);
  assert.match(text, /Dogecoin fee wallet \(D, A or 9\)/);
  assert.match(text, /TRON fee wallet \(T followed by 33 characters\)/);
  assert.match(text, /Base, Polygon, Arbitrum, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON/);
  assert.ok(
    text.includes(`Payments use ${TRON_TREASURY} from the environment variable TREASURY_WALLET_TRON`),
    "the TRON wallet in use is shown"
  );
  assert.ok(
    text.includes(`Payments use ${EVM_TREASURY} from the environment variable TREASURY_WALLET_POLYGON`),
    "the Polygon wallet in use is shown"
  );
  assert.match(text, /No fee wallet on Litecoin, Dogecoin\./);
  assert.match(text, /fee-balance payments in USDT/);
});

test("the API Vault shows the TronGrid key from the server's key list", () => {
  const secret = (key: string, label: string) => ({
    key: key as never,
    label,
    category: "blockchain" as const,
    status: "not_set" as const,
    configured: false,
    masked_preview: "Not Set",
    updated_at: null,
  });
  const text = render(
    createElement(AdminIntegrationsClient, {
      initialIntegrations: {
        secrets: [
          secret("coingecko_api_key", "CoinGecko Pro / Demo API Key"),
          secret("etherscan_api_key", "Etherscan V2 Unified Explorer API Key"),
          secret("external_aml_api_key", "External Sanctions / AML Screening API Key"),
          secret("trongrid_api_key", "TronGrid API Key"),
        ],
        email: { contact_from_email: "", contact_to_email: "", welcome_email_enabled: true },
        telegram: {
          telegram_admin_chat_id: "",
          alert_admin_login: true,
          alert_new_merchant: true,
          alert_large_invoice_paid: true,
          alert_large_invoice_threshold_usd: 1000,
          alert_rpc_failover: true,
          alert_contact_form: true,
          alert_payment_confirmed: false,
          alert_low_gas: true,
          alert_security: true,
        },
      },
    })
  );
  assert.match(text, /TRONGRID_API_KEY/);
  assert.match(text, /COINGECKO_API_KEY/);
  assert.match(text, /TronGrid \(TRON payment checks/);
});

// ------------------------------------------------------------------ F11: coin limits against the global range

const GLOBAL_RANGE = { minUsd: 0.5, maxUsd: 1_000_000 };

test("railLimitConflict: a coin minimum above the global maximum, or a maximum below the global minimum", () => {
  assert.deepEqual(railLimitConflict({ minUsd: 2_000_000 }, GLOBAL_RANGE), {
    kind: "min_above_global_max",
    coin_usd: 2_000_000,
    global_usd: 1_000_000,
  });
  assert.deepEqual(railLimitConflict({ maxUsd: 0.3 }, GLOBAL_RANGE), {
    kind: "max_below_global_min",
    coin_usd: 0.3,
    global_usd: 0.5,
  });
  // Bounds the global range overrides are harmless: they fit.
  assert.equal(railLimitConflict({ minUsd: 0.1, maxUsd: 2_000_000 }, GLOBAL_RANGE), null);
  assert.equal(railLimitConflict({ minUsd: 1_000_000, maxUsd: 0.5 }, GLOBAL_RANGE), null, "the edges themselves fit");
  assert.equal(railLimitConflict(undefined, GLOBAL_RANGE), null);
  assert.equal(railLimitConflict({ minUsd: null, maxUsd: null }, GLOBAL_RANGE), null);
});

test("PATCH: a coin limit outside the global range is refused with the bound that applies", () => {
  const before = state();
  const tooHigh = applyNetworksPatch(before, { network: "tron", coins: { USDT: { min_usd: 2_000_000 } } }, GLOBAL_RANGE);
  assert.equal(tooHigh.ok, false, "USDT on TRON with a $2,000,000 minimum under a $1,000,000 global maximum");
  assert.match(
    (tooHigh as { error: string }).error,
    /minimum for USDT on TRON \(\$2,000,000\.00\) is above the global maximum invoice amount \(\$1,000,000\.00\)/
  );
  const tooLow = applyNetworksPatch(before, { network: "bitcoin", coins: { BTC: { max_usd: 0.3 } } }, GLOBAL_RANGE);
  assert.equal(tooLow.ok, false);
  assert.match(
    (tooLow as { error: string }).error,
    /maximum for BTC on Bitcoin \(\$0\.30\) is below the global minimum invoice amount \(\$0\.50\)/
  );
  // Inside the range, or on bounds the global range overrides: saved.
  const fine = applyNetworksPatch(
    before,
    { network: "solana", coins: { SOL: { min_usd: 0.1 }, USDC: { min_usd: 25, max_usd: 2_000_000 } } },
    GLOBAL_RANGE
  );
  assert.ok(fine.ok);
});

test("PATCH: limits saved earlier never block a switch, but do block a limit edit that leaves the coin unpayable", () => {
  // Saved before the global range was narrowed.
  const before = state({ rail_limits_json: JSON.stringify({ "tron:USDT": { minUsd: 2_000_000 } }) });
  const off = applyNetworksPatch(before, { network: "tron", chain_enabled: false, coins: { USDT: { enabled: false } } }, GLOBAL_RANGE);
  assert.ok(off.ok, "switching the coin or the network off always works");
  const otherBound = applyNetworksPatch(before, { network: "tron", coins: { USDT: { max_usd: 5_000_000 } } }, GLOBAL_RANGE);
  assert.equal(otherBound.ok, false, "the merged limits would still leave no amount");
  const cleared = applyNetworksPatch(before, { network: "tron", coins: { USDT: { min_usd: null } } }, GLOBAL_RANGE);
  assert.ok(cleared.ok);
  assert.equal(cleared.next.railLimits["tron:USDT"], undefined);
});

test("view: limits outside the global range are flagged in plain words, and the hint names the bound that applies", () => {
  const view = buildAdminNetworksView({
    settings: {
      rail_limits_json: JSON.stringify({
        "tron:USDT": { minUsd: 2_000_000 },
        "bitcoin:BTC": { maxUsd: 0.3 },
        "solana:SOL": { minUsd: 0.1 },
        "base:ETH": { maxUsd: 2_000_000 },
        "polygon:USDC": { minUsd: 10, maxUsd: 5000 },
      }),
    },
    platform: PLATFORM,
    runtime: runtime(),
    rpcEndpoints: [],
  });
  const row = (key: string) => view.coverage.find((r) => r.rail_key === key)!;

  assert.equal(row("tron:USDT").limit_conflict?.kind, "min_above_global_max");
  assert.equal(row("tron:USDT").no_amount_fits, true);
  assert.equal(row("tron:USDT").offered, true, "the switch is still on");
  assert.equal(
    row("tron:USDT").limit_note,
    "No invoice can use this coin: its minimum ($2,000,000.00) is above the global maximum ($1,000,000.00)."
  );

  assert.equal(row("bitcoin:BTC").limit_conflict?.kind, "max_below_global_min");
  assert.equal(row("bitcoin:BTC").no_amount_fits, false);
  assert.equal(
    row("bitcoin:BTC").limit_note,
    "Only an invoice of exactly $0.50 can use this coin: its maximum ($0.30) is below the global minimum ($0.50)."
  );
  // The words follow the function invoice creation uses.
  assert.deepEqual(effectiveRailLimits({ globalMinUsd: 0.5, globalMaxUsd: 1_000_000, limit: { maxUsd: 0.3 } }), {
    minUsd: 0.5,
    maxUsd: 0.5,
  });

  assert.equal(row("solana:SOL").limit_conflict, null);
  assert.equal(row("solana:SOL").limit_note, "Coin limit; the global minimum ($0.50) is higher and applies");
  assert.equal(row("base:ETH").limit_note, "Coin limit; the global maximum ($1,000,000.00) is lower and applies");
  assert.equal(row("polygon:USDC").limit_note, "Coin limit");
  assert.equal(row("base:USDC").limit_note, "Global ($0.50 to $1,000,000.00)");
  assert.equal(row("base:USDC").no_amount_fits, false);

  assert.deepEqual(describeCoinLimits({ minUsd: 20, maxUsd: 20 }, GLOBAL_RANGE), {
    conflict: null,
    no_amount_fits: false,
    note: "Coin limit",
  });
});

test("the Networks & Coins tab says which coins no amount can pay, and no longer blames the global maximum", () => {
  const view = buildAdminNetworksView({
    settings: { rail_limits_json: JSON.stringify({ "tron:USDT": { minUsd: 2_000_000 }, "bitcoin:BTC": { maxUsd: 0.3 } }) },
    platform: PLATFORM,
    runtime: runtime(),
    rpcEndpoints: [],
  });
  const text = render(createElement(AdminNetworksClient, { initialView: view, active: false }));
  assert.match(text, /2 coins have limits outside the global invoice range \(\$0\.50 to \$1,000,000\.00\)/);
  assert.match(text, /USDT on TRON Mainnet \(no amount fits\)/);
  assert.match(text, /BTC on Bitcoin Mainnet/);
  assert.match(text, /No amount fits/);
  assert.match(text, /\$0\.50 only/);
  assert.match(text, /No invoice can use this coin: its minimum \(\$2,000,000\.00\)/);
  assert.equal(/the global maximum is lower/.test(text), false, "the old hint blamed the wrong bound");
  assert.equal(/\$2,000,000\.00 to \$2,000,000\.00/.test(text), false, "no range is shown for a coin nothing can pay");

  const clean = render(
    createElement(AdminNetworksClient, {
      initialView: buildAdminNetworksView({ settings: {}, platform: PLATFORM, runtime: runtime(), rpcEndpoints: [] }),
      active: false,
    })
  );
  assert.equal(/limits outside the global invoice range/.test(clean), false);
});

// ------------------------------------------------------------------ F9: the Overview form sends only what changed

const SYSTEM_VALUES: SystemControlsValues = {
  paused: false,
  message: "Paused for maintenance.",
  termsVersion: "1.0",
  privacyVersion: "1.0",
  cookiePolicyVersion: "1.0",
};

test("Overview: a field left alone is never sent, so a stale copy of the pause cannot undo it", () => {
  // Only the cookie policy version was edited: nothing about the pause goes out.
  const bump = planSystemControlsPatch(SYSTEM_VALUES, { ...SYSTEM_VALUES, cookiePolicyVersion: "1.1" });
  assert.ok(bump.ok);
  assert.deepEqual(bump.payload, { cookie_policy_version: "1.1" });
  assert.deepEqual(bump.described, ["cookie policy version 1.1"]);

  const nothing = planSystemControlsPatch(SYSTEM_VALUES, { ...SYSTEM_VALUES, message: "  Paused for maintenance.  " });
  assert.ok(nothing.ok);
  assert.deepEqual(nothing.payload, {}, "spaces around an unchanged message are not a change");

  const pause = planSystemControlsPatch(SYSTEM_VALUES, { ...SYSTEM_VALUES, paused: true });
  assert.ok(pause.ok);
  assert.deepEqual(pause.payload, { maintenance_mode: true, maintenance_checkout_paused: true });
  const resume = planSystemControlsPatch({ ...SYSTEM_VALUES, paused: true }, SYSTEM_VALUES);
  assert.ok(resume.ok);
  assert.deepEqual(resume.payload, { maintenance_mode: false, maintenance_checkout_paused: false });
  assert.deepEqual(resume.described, ["checkout resumed"]);
});

test("Overview: bad edits are refused before anything is sent", () => {
  const short = planSystemControlsPatch(SYSTEM_VALUES, { ...SYSTEM_VALUES, message: "Wait" });
  assert.equal(short.ok, false);
  assert.match((short as { error: string }).error, /at least 5 characters/);
  const empty = planSystemControlsPatch(SYSTEM_VALUES, { ...SYSTEM_VALUES, termsVersion: "  " });
  assert.equal(empty.ok, false);
  assert.match((empty as { error: string }).error, /terms version cannot be empty/);
  const long = planSystemControlsPatch(SYSTEM_VALUES, { ...SYSTEM_VALUES, privacyVersion: "x".repeat(21) });
  assert.equal(long.ok, false);
});

test("Overview: after router.refresh() untouched fields follow the server, edits stay (both directions)", () => {
  // Checkout paused in Kill-Switches & Fees while the Overview had the cookie version edited.
  const baseline = SYSTEM_VALUES;
  const form = { ...SYSTEM_VALUES, cookiePolicyVersion: "1.1" };
  const pausedElsewhere = { ...SYSTEM_VALUES, paused: true, message: "Back at 14:00 UTC." };
  const merged = mergeUntouched(form, baseline, pausedElsewhere);
  assert.deepEqual(merged, { ...pausedElsewhere, cookiePolicyVersion: "1.1" });
  const plan = planSystemControlsPatch(pausedElsewhere, merged);
  assert.ok(plan.ok);
  assert.deepEqual(plan.payload, { cookie_policy_version: "1.1" }, "the pause set elsewhere is not resumed");

  // Paused from the Overview, then resumed in Kill-Switches & Fees: a later
  // Overview save does not pause checkout again.
  const afterOwnPause = { ...SYSTEM_VALUES, paused: true };
  const resumedElsewhere = SYSTEM_VALUES;
  const synced = mergeUntouched(afterOwnPause, afterOwnPause, resumedElsewhere);
  assert.equal(synced.paused, false);
  const later = planSystemControlsPatch(resumedElsewhere, { ...synced, termsVersion: "2.0" });
  assert.ok(later.ok);
  assert.deepEqual(later.payload, { terms_version: "2.0" });

  // The kill-switch form's nested per-network switches merge key by key.
  const ks = mergeUntouched(
    { paused: false, chains: { base: false, tron: true } },
    { paused: false, chains: { base: true, tron: true } },
    { paused: true, chains: { base: true, tron: false } }
  );
  assert.deepEqual(ks, { paused: true, chains: { base: false, tron: false } });
});

test("Overview: the success message lists what the server really changed", () => {
  const saved = { ...SYSTEM_VALUES, paused: true, cookiePolicyVersion: "1.1" };
  assert.deepEqual(
    describeSystemControlsChanges(["maintenance_mode", "maintenance_checkout_paused", "cookie_policy_version"], saved),
    ["checkout paused", "cookie policy version 1.1"]
  );
  assert.deepEqual(describeSystemControlsChanges(["maintenance_checkout_paused"], SYSTEM_VALUES), ["checkout resumed"]);
  assert.deepEqual(describeSystemControlsChanges([], saved), []);
});

function renderHtml(element: ReactElement): string {
  return renderToStaticMarkup(createElement(AppRouterContext.Provider, { value: stubRouter as never }, element));
}

test("the Overview form shows the server's values and says only changed fields are saved", () => {
  const html = renderHtml(
    createElement(AdminOverviewClient, {
      stats: {
        gmvUsd: 0,
        platformFeesEarnedUsd: 0,
        activeFeePercent: 0.5,
        totalUsers: 1,
        totalStores: 1,
        totalInvoices: 0,
        paidInvoices: 0,
        pendingInvoices: 0,
        totalAdImpressions: 0,
      },
      systemState: {
        maintenanceMode: true,
        maintenanceMessage: "Back at 14:00 UTC.",
        termsVersion: "2.0",
        privacyVersion: "1.0",
        cookiePolicyVersion: "1.1",
      },
      merchants: [
        {
          id: "usr_0a1b2c3d4e5f60718293",
          username: "alice",
          role: "merchant",
          status: "active",
          is_verified: 0,
          two_fa_enabled: 0,
          default_payout_wallet: "",
          store_count: 1,
          created_at: "2026-11-01T00:00:00.000Z",
        },
      ],
      recentInvoices: [],
      securityLogs: [],
    })
  );
  assert.match(html, /Maintenance ACTIVE/);
  assert.match(html, /value="Back at 14:00 UTC\."/);
  assert.match(html, /id="overview-cookie-version"[^>]*value="1\.1"|value="1\.1"[^>]*id="overview-cookie-version"/);
  assert.match(html, /only the fields you change here are saved/);
  assert.equal(/Unsaved changes|\(not saved\)/.test(html), false, "a freshly loaded form has nothing unsaved");
  assert.match(html, /href="\/admin\/merchants\/usr_0a1b2c3d4e5f60718293"/);
});

// ------------------------------------------------------------------ F12: fee balances follow the server's gate

test("fee balances: the status uses the gate's rounding and threshold", () => {
  assert.deepEqual(feeBalanceStatus({ balance_usd: 4.996 }), { owedUsd: 5, blocked: true, limitUsd: 5 });
  assert.deepEqual(feeBalanceStatus({ balance_usd: 4.994 }), { owedUsd: 4.99, blocked: false, limitUsd: 5 });
  assert.deepEqual(feeBalanceStatus({ balance_usd: -2 }), { owedUsd: 0, blocked: false, limitUsd: 5 });
  assert.equal(feeBalanceStatus({ balance_usd: 4.996 }).blocked, describeFeeBalance(4.996).blocked);
  assert.equal(feeBalanceStatus({ balance_usd: 4.996, blocked: false }).blocked, false, "the server's own answer wins");
});

test("fee balances: each account is held to its own limit, else the platform default", () => {
  // A custom limit above the balance: not paused, although the balance is over the default.
  assert.deepEqual(feeBalanceStatus({ balance_usd: 7.2, limit_usd: 25 }), { owedUsd: 7.2, blocked: false, limitUsd: 25 });
  // A custom limit below the default: paused at it.
  assert.deepEqual(feeBalanceStatus({ balance_usd: 2.5, limit_usd: 2 }), { owedUsd: 2.5, blocked: true, limitUsd: 2 });
  // No limit sent for the account: the platform default the API sent.
  assert.deepEqual(feeBalanceStatus({ balance_usd: 9.996 }, 10), { owedUsd: 10, blocked: true, limitUsd: 10 });
  assert.deepEqual(feeBalanceStatus({ balance_usd: 9.994 }, 10), { owedUsd: 9.99, blocked: false, limitUsd: 10 });
  // An unusable limit never stops the gate's rule.
  assert.equal(feeBalanceStatus({ balance_usd: 6, limit_usd: Number.NaN }, Number.NaN).limitUsd, 5);
  // The forgive preview uses the account's limit.
  assert.equal(previewForgive(30, 10, 25).after.blocked, false, "$20 left is under a $25 limit");
  assert.equal(previewForgive(30, 4, 25).after.blocked, true, "$26 left is over it");
  assert.deepEqual(previewForgive(30, 10, 25).after, describeFeeBalance(20, 25));
});

test("fee balances: the forgive preview shows the balance the gate will see afterwards", () => {
  const stays = previewForgive(10.006, 5.01);
  assert.equal(stays.forgivesAll, false);
  assert.equal(stays.amountUsd, 5.01);
  assert.deepEqual(stays.after, describeFeeBalance(4.996));
  assert.equal(stays.after.blocked, true, "4.996 left rounds to $5.00: the direct rails stay paused");
  assert.equal(previewForgive(10.004, 5.01).after.blocked, false);
  // The ledger's exact decimal, as the server reads it back.
  assert.deepEqual(previewForgive(10.005, 5.01).after, describeFeeBalance(Number("4.995000")));

  const all = previewForgive(4.996, 5);
  assert.equal(all.forgivesAll, true, "the amount shown clears the fractions of a cent too");
  assert.equal(all.amountUsd, 4.996);
  assert.deepEqual(all.after, describeFeeBalance(0));
});

test("fee balances panel: paused accounts read paused, and account names link to their page", () => {
  const data: FeesResponse = {
    limit_usd: 5,
    balances: [
      { user_id: "usr_a", username: "alice", store_names: "Alice shop", balance_usd: 4.996, accrued_usd: 4.996, paid_usd: 0, last_entry_at: null },
      { user_id: "usr_b", username: "bob", store_names: "Bob shop", balance_usd: 4.994, accrued_usd: 4.994, paid_usd: 0, last_entry_at: null },
      { user_id: "usr_c", username: "(deleted account)", store_names: "", balance_usd: 7, accrued_usd: 7, paid_usd: 0, last_entry_at: null },
    ],
    stores: [
      { id: "mrc_1", name: "Alice shop", owner: "alice", owner_id: "usr_a", allow_direct_settlement: false },
      { id: "mrc_2", name: "Bob shop", owner: "bob", allow_direct_settlement: true },
    ],
  };
  const html = renderHtml(createElement(AdminFeeBalancesPanel, { initialData: data }));
  const text = html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.equal(text.match(/Direct rails paused/g)?.length, 2, "alice ($5.00 after rounding) and the deleted account");
  assert.equal(text.match(/ Active /g)?.length, 1, "only bob is active");
  assert.match(text, /alice Alice shop \$5\.00/, "the amount owed is shown as the gate rounds it");
  assert.equal(html.match(/href="\/admin\/merchants\/usr_a"/g)?.length, 2, "in the balances and as the store owner");
  assert.match(html, /href="\/admin\/merchants\/usr_b"/);
  assert.equal(/href="\/admin\/merchants\/usr_c"/.test(html), false, "a deleted account has no page to open");
  assert.match(html, /href="\/admin\/merchants\?q=mrc_2"/, "without the owner's id the directory finds it by store");
});

test("fee balances panel: each account's limit and its source, with a link to change it on the profile", () => {
  const data: FeesResponse = {
    limit_usd: 5,
    default_limit_usd: 5,
    balances: [
      // Over the default but under its own $25 limit: active.
      { user_id: "usr_v", username: "vip", store_names: "VIP shop", balance_usd: 7.2, accrued_usd: 7.2, paid_usd: 0, last_entry_at: null, limit_usd: 25, limit_source: "custom", blocked: false },
      // At its own $2 limit: paused.
      { user_id: "usr_n", username: "newbie", store_names: "New shop", balance_usd: 2, accrued_usd: 2, paid_usd: 0, last_entry_at: null, limit_usd: 2, limit_source: "custom", blocked: true },
      { user_id: "usr_d", username: "dora", store_names: "Dora shop", balance_usd: 1, accrued_usd: 1, paid_usd: 0, last_entry_at: null, limit_usd: 5, limit_source: "default", blocked: false },
      { user_id: "usr_x", username: "(deleted account)", store_names: "", balance_usd: 3, accrued_usd: 3, paid_usd: 0, last_entry_at: null, limit_usd: 5, limit_source: "default", blocked: false },
    ],
    stores: [],
  };
  const html = renderHtml(createElement(AdminFeeBalancesPanel, { initialData: data }));
  const text = html.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/\s+/g, " ");
  assert.match(text, /vip VIP shop \$7\.20 \$25\.00 Custom Change/);
  assert.match(text, /newbie New shop \$2\.00 \$2\.00 Custom Change/);
  assert.match(text, /dora Dora shop \$1\.00 \$5\.00 Platform default Change/);
  assert.equal(text.match(/Direct rails paused/g)?.length, 1, "only the account at its own limit");
  assert.match(html, /href="\/admin\/merchants\/usr_v#section-fee-ledger"/);
  assert.match(html, /aria-label="Change the fee balance limit of vip"/);
  assert.equal(/usr_x#section-fee-ledger/.test(html), false, "a deleted account has no profile to change");
  assert.match(text, /The limit is \$5\.00 unless the account has its own, set on its merchant profile/);
});
