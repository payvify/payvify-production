import { z } from "zod";
import {
  ALL_SUPPORTED_NETWORKS,
  SEED_PLACEHOLDER_EVM_TREASURY,
  getExplorerAddressUrl,
  isEvmNetwork,
  isNativeEvmAsset,
  isValidBitcoinAddress,
  isValidDogecoinAddress,
  isValidEvmAddress,
  isValidLitecoinAddress,
  isValidSolanaAddress,
  isValidTronAddress,
  type ChainFamily,
  type EvmNetworkKey,
  type NetworkKey,
  type SupportedCurrency,
} from "./chain-constants";
import { ALL_CHAIN_KEYS, chainToggleKey, resolveChainToggles } from "./chain-toggles";
import { CUSTOMER_RAIL_NETWORKS, tokenStandardFor } from "./invoice-rail";
import {
  DISABLED_RAILS_SETTING_KEY,
  MAINNET_RAILS,
  RAIL_LIMITS_SETTING_KEY,
  effectiveRailLimits,
  parseDisabledRails,
  parseRailLimits,
  railKey,
  serializeDisabledRails,
  serializeRailLimits,
  type RailLimit,
} from "./rail-controls";

/**
 * Super admin "Networks & Coins": what every network and every coin (rail)
 * does today, and the rules for changing the per-network and per-coin
 * controls.
 *
 * Pure: no database and no network. The admin page and /api/admin/networks
 * read the settings and the runtime config and pass them in; the client
 * component only renders the view built here. The PATCH rules (validation,
 * before/after diff, the system_settings writes) live here so they can be
 * unit-tested (tests/admin-networks.test.ts), with the rules of
 * PATCH /api/admin/system and of the admin forms that send to it (Overview,
 * Kill-Switches & Fees). Safe to import from client components.
 *
 * Settings written (all through setSystemSetting):
 *   chain_enabled_<net> + enabled_chains_json   network on/off (kept in sync)
 *   disabled_rails_json                          coins switched off
 *   rail_limits_json                             per-coin USD limits
 *   confirmations_<net> (+ btc_min_confirmations) confirmations (step-up)
 */

// ---------------------------------------------------------------- constants

/** Confirmation bounds per network, the same as the runtime config clamps them. */
export interface ConfirmationPolicy {
  min: number;
  max: number;
  editable: boolean;
  /** One sentence on what the number means on this network. */
  note: string;
}

export const CONFIRMATION_POLICY: Record<NetworkKey, ConfirmationPolicy> = {
  base: { min: 1, max: 64, editable: true, note: "Blocks after the payment's block, about 2 seconds each." },
  polygon: { min: 1, max: 128, editable: true, note: "Blocks after the payment's block, about 2 seconds each." },
  arbitrum: { min: 1, max: 64, editable: true, note: "Blocks after the payment's block, well under a second each." },
  bsc: { min: 1, max: 64, editable: true, note: "Blocks after the payment's block, about 3 seconds each." },
  solana: {
    min: 1,
    max: 32,
    editable: false,
    note: "Counted at the \"confirmed\" commitment: a supermajority of validators has voted for the block, about a second after it is sent. The verifier does not wait for more.",
  },
  bitcoin: { min: 1, max: 12, editable: true, note: "Blocks, about 10 minutes each." },
  litecoin: { min: 1, max: 24, editable: true, note: "Blocks, about 2.5 minutes each." },
  dogecoin: { min: 1, max: 60, editable: true, note: "Blocks, about 1 minute each." },
  tron: { min: 1, max: 1, editable: false, note: "Final when the block is solidified, about 1 minute." },
  base_sepolia: { min: 1, max: 12, editable: true, note: "Test network blocks, about 2 seconds each." },
};

/** Environment variables the runtime config falls back to for each fee wallet. */
export const TREASURY_ENV_KEYS: Record<NetworkKey, string> = {
  base: "TREASURY_WALLET_BASE",
  polygon: "TREASURY_WALLET_POLYGON",
  arbitrum: "TREASURY_WALLET_ARBITRUM",
  bsc: "TREASURY_WALLET_BSC",
  base_sepolia: "TREASURY_WALLET_BASE_SEPOLIA",
  solana: "TREASURY_WALLET_SOLANA",
  bitcoin: "TREASURY_WALLET_BITCOIN",
  litecoin: "TREASURY_WALLET_LITECOIN",
  dogecoin: "TREASURY_WALLET_DOGECOIN",
  tron: "TREASURY_WALLET_TRON",
};

export const ROUTER_ENV_KEYS: Record<EvmNetworkKey, string> = {
  base: "ROUTER_BASE",
  polygon: "ROUTER_POLYGON",
  arbitrum: "ROUTER_ARBITRUM",
  bsc: "ROUTER_BSC",
  base_sepolia: "ROUTER_BASE_SEPOLIA",
};

/** system_settings keys of the fee wallets that are not in platform_settings. */
export const NON_EVM_TREASURY_SETTING_KEYS = {
  solana: "treasury_solana_address",
  bitcoin: "treasury_bitcoin_address",
  litecoin: "treasury_litecoin_address",
  dogecoin: "treasury_dogecoin_address",
  tron: "treasury_tron_address",
} as const;

/** Upper bound of a per-coin limit, the same as the global maximum invoice amount allows. */
export const RAIL_LIMIT_MAX_USD = 10_000_000;

const PLACEHOLDER_LOWER = SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase();

// ---------------------------------------------------------------- addresses

/** Whether an address can serve as the platform fee wallet on a network. */
export function isUsableFeeWallet(network: NetworkKey, address: string | null | undefined): boolean {
  const a = (address || "").trim();
  if (!a) return false;
  if (isEvmNetwork(network)) return isValidEvmAddress(a) && a.toLowerCase() !== PLACEHOLDER_LOWER;
  switch (network) {
    case "solana":
      return isValidSolanaAddress(a);
    case "bitcoin":
      return isValidBitcoinAddress(a);
    case "litecoin":
      return isValidLitecoinAddress(a);
    case "dogecoin":
      return isValidDogecoinAddress(a);
    case "tron":
      return isValidTronAddress(a);
  }
  return false;
}

/** Same wallet on a network: EVM and bech32 ignore case, base58 does not. */
export function isSameAddress(network: NetworkKey, a: string, b: string): boolean {
  const left = (a || "").trim();
  const right = (b || "").trim();
  if (!left || !right) return left === right;
  if (isEvmNetwork(network)) return left.toLowerCase() === right.toLowerCase();
  if (/^(bc1|ltc1)/i.test(left) && /^(bc1|ltc1)/i.test(right)) {
    return left.toLowerCase() === right.toLowerCase();
  }
  return left === right;
}

export type AddressSource = "saved" | "env" | "placeholder" | "none";

/**
 * Where the address the platform uses comes from: the saved setting, an
 * environment variable (the saved one is empty, invalid or the seed
 * placeholder), the seed placeholder itself, or nowhere.
 */
export function describeAddressSource(network: NetworkKey, saved: string, effective: string): AddressSource {
  const e = (effective || "").trim();
  if (!e) return "none";
  if (isEvmNetwork(network) && e.toLowerCase() === PLACEHOLDER_LOWER) return "placeholder";
  return isSameAddress(network, saved, e) ? "saved" : "env";
}

/** Explorer page of a token contract or mint, or null for a native coin. */
export function tokenExplorerUrl(network: NetworkKey, address: string): string | null {
  const a = (address || "").trim();
  if (!a || a.startsWith("native_")) return null;
  const explorer = ALL_SUPPORTED_NETWORKS[network].explorerUrl;
  if (network === "solana") return `${explorer}/token/${a}`;
  if (network === "tron") return `${explorer}/#/token20/${a}`;
  if (isEvmNetwork(network)) return `${explorer}/token/${a}`;
  return null;
}

// ---------------------------------------------------------------- fee method

export type FeeMethod = "router" | "solana_split" | "btc_split" | "fee_balance" | "none";

export const FEE_METHOD_LABELS: Record<FeeMethod, string> = {
  router: "On-chain router split",
  solana_split: "Solana split",
  btc_split: "Bitcoin two-output split",
  fee_balance: "Fee balance",
  none: "No fee",
};

export interface RailFeeView {
  method: FeeMethod;
  label: string;
  /** True when the method depends on something not read yet (EURC on the router). */
  conditional: boolean;
  note: string | null;
}

export type BtcFeeMode = "direct_merchant_verified" | "atomic_multi_output";

/**
 * How the platform fee is taken on one rail, for a store whose payout wallet
 * is not the fee wallet. Mirrors resolveRailSettlement in invoices.ts.
 */
export function resolveRailFeeMethod(p: {
  network: NetworkKey;
  currency: SupportedCurrency;
  /** Effective platform fee in bps (0 during a zero-fee promotion). */
  feeBps: number;
  feeWalletUsable: boolean;
  routerValid: boolean;
  btcFeeMode: BtcFeeMode;
  /** Whether the EVM router accepts a token other than USDC/USDT; undefined when not read. */
  routerAcceptsToken?: boolean | null;
  /** The router's own fee read from the contract; undefined or null when not read. */
  routerFeeBps?: number | null;
}): RailFeeView {
  const out = (method: FeeMethod, note: string | null, conditional = false): RailFeeView => ({
    method,
    label: conditional ? `${FEE_METHOD_LABELS[method]} (if accepted)` : FEE_METHOD_LABELS[method],
    conditional,
    note,
  });
  if (!(p.feeBps > 0)) return out("none", "The platform fee is 0% at the moment, so nothing is taken or recorded.");
  const net = ALL_SUPPORTED_NETWORKS[p.network];
  if (net.family === "evm") {
    const asset = net.assets[p.currency];
    if (!asset || isNativeEvmAsset(asset.address)) {
      return out("fee_balance", "Native coins are paid straight to the merchant; the router contract moves tokens only.");
    }
    if (!p.routerValid) return out("fee_balance", "No router contract is set on this network.");
    if (!p.feeWalletUsable) {
      return out("fee_balance", "The router is not used while the fee wallet is missing or the seed placeholder.");
    }
    // Invoices are priced with the contract's own rate; at 0 they skip the router.
    if (p.routerFeeBps === 0) {
      return out("fee_balance", "The router contract charges 0 bps, so payments skip it and the fee goes on the fee balance.");
    }
    if (p.currency === "USDC" || p.currency === "USDT") return out("router", null);
    if (p.routerAcceptsToken === true) return out("router", null);
    if (p.routerAcceptsToken === false) {
      return out("fee_balance", `The router contract does not accept ${p.currency}, so it is paid by direct transfer.`);
    }
    return out(
      "router",
      `Only if the router contract accepts ${p.currency}; otherwise it is paid by direct transfer and the fee goes on the fee balance. Load live data to check.`,
      true
    );
  }
  if (net.family === "solana") {
    if (!p.feeWalletUsable) return out("fee_balance", "No Solana fee wallet is set, so payments go straight to the merchant.");
    return out(
      "solana_split",
      p.currency === "SOL"
        ? "A payment whose fee is below the amount a new Solana account needs (about 0.00089 SOL) puts the fee on the fee balance instead."
        : null
    );
  }
  if (p.network === "bitcoin") {
    if (p.btcFeeMode === "atomic_multi_output" && p.feeWalletUsable) {
      return out(
        "btc_split",
        "Atomic mode: a payment that includes the fee output pays the fee on-chain; one without it (from a QR code or an exchange) settles to the merchant and the fee goes on the fee balance. Bitcoin pauses at the fee balance limit in both modes."
      );
    }
    return out("fee_balance", "Customers pay the merchant directly.");
  }
  return out("fee_balance", "Customers pay the merchant directly.");
}

/** One sentence on how the fee is taken on a whole network, for its card. */
export function describeNetworkFee(p: {
  network: NetworkKey;
  feeBps: number;
  feeWalletUsable: boolean;
  routerValid: boolean;
  btcFeeMode: BtcFeeMode;
  routerFeeBps?: number | null;
}): string {
  if (!(p.feeBps > 0)) return "The platform fee is 0% at the moment, so no fee is taken or recorded on any payment.";
  const net = ALL_SUPPORTED_NETWORKS[p.network];
  if (net.family === "evm") {
    if (!p.routerValid) {
      return "No router contract is set, so every payment goes straight to the merchant and the fee goes on the merchant's fee balance.";
    }
    if (!p.feeWalletUsable) {
      return "The router is not used while the fee wallet is missing or the seed placeholder, so payments go straight to the merchant and the fee goes on the merchant's fee balance.";
    }
    if (p.routerFeeBps === 0) {
      return "The router contract charges 0 bps, so payments skip it: they go straight to the merchant and the fee at the platform rate goes on the merchant's fee balance.";
    }
    const tokenNote = net.supportedCurrencies.includes("EURC")
      ? " EURC uses the router only if the contract accepts it."
      : "";
    return `USDC and USDT go through the PayvifyRouter contract, which takes the fee inside the customer's transaction at the contract's own rate; ${net.nativeSymbol} and direct transfers put the fee on the merchant's fee balance.${tokenNote}`;
  }
  if (net.family === "solana") {
    if (!p.feeWalletUsable) {
      return "No fee wallet is set, so Solana payments go straight to the merchant and the fee goes on the merchant's fee balance.";
    }
    return "The checkout adds a second transfer of the fee to the fee wallet in the same transaction; a payment sent by hand without it puts the fee on the merchant's fee balance.";
  }
  if (p.network === "bitcoin") {
    if (p.btcFeeMode === "atomic_multi_output" && p.feeWalletUsable) {
      return "Atomic mode: a payment that also pays the fee wallet as a second output carries the fee on-chain; most wallets, QR codes and exchanges send one output, which settles to the merchant with the fee on the fee balance. Bitcoin pauses at the fee balance limit in both modes.";
    }
    return "Customers pay the merchant directly and the fee goes on the merchant's fee balance.";
  }
  if (p.network === "tron") {
    return "Customers pay the merchant directly in USDT or TRX and the fee goes on the merchant's fee balance.";
  }
  return "Customers always pay the merchant directly and the fee goes on the merchant's fee balance.";
}

/** What the fee wallet does on a network, in one or two sentences. */
export function describeFeeWalletPurpose(network: NetworkKey): string {
  const net = ALL_SUPPORTED_NETWORKS[network];
  if (net.family === "evm") {
    return "Turns on the router split for USDC and USDT, receives fee-balance payments and marks your own store as fee-free. The router itself pays its fee to the treasury stored in the contract.";
  }
  if (network === "solana") {
    return "Receives the fee transfer of each Solana checkout payment and fee-balance payments, and marks your own store as fee-free.";
  }
  if (network === "bitcoin") {
    return "Marks your own store as fee-free. Only in atomic mode does it also receive a fee output of each payment; otherwise Bitcoin fees go on the merchant's fee balance.";
  }
  if (network === "tron") {
    return "Receives fee-balance payments in USDT and marks your own store as fee-free. Customer payments on TRON go straight to the merchant.";
  }
  return `Customers always pay the merchant directly, so this wallet only marks your own store as fee-free. Fees on ${net.shortName} go on the merchant's fee balance.`;
}

// ---------------------------------------------------------------- RPC health

/** The fields of an rpc_endpoints row (safe view) the summary needs. */
export interface RpcEndpointSummaryInput {
  chain_key: string;
  is_enabled: boolean;
  status: string;
  last_checked_at: string | null;
}

export interface RpcHealthView {
  configured: number;
  enabled: number;
  healthy: number;
  failing: number;
  last_checked_at: string | null;
  state: "healthy" | "degraded" | "fallback_only";
  summary: string;
}

export function summarizeRpcEndpoints(
  rows: readonly RpcEndpointSummaryInput[],
  network: NetworkKey
): RpcHealthView {
  const own = rows.filter((r) => r.chain_key === network);
  const enabled = own.filter((r) => r.is_enabled);
  const healthy = enabled.filter((r) => r.status === "healthy");
  const failing = enabled.length - healthy.length;
  let last: string | null = null;
  for (const r of own) {
    if (r.last_checked_at && (!last || r.last_checked_at > last)) last = r.last_checked_at;
  }
  const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  let state: RpcHealthView["state"];
  let summary: string;
  if (enabled.length === 0) {
    state = "fallback_only";
    summary =
      own.length === 0
        ? "No endpoints added. The built-in public endpoints are used."
        : `${plural(own.length, "endpoint")}, all switched off. The built-in public endpoints are used.`;
  } else if (healthy.length === 0) {
    state = "degraded";
    summary = `${plural(enabled.length, "endpoint")}, none healthy at the last check. The built-in public endpoints are tried after them.`;
  } else {
    state = failing > 0 ? "degraded" : "healthy";
    summary = `${plural(enabled.length, "endpoint")} on, ${healthy.length} healthy${failing > 0 ? `, ${failing} failing or in cooldown` : ""}.`;
  }
  return {
    configured: own.length,
    enabled: enabled.length,
    healthy: healthy.length,
    failing,
    last_checked_at: last,
    state,
    summary,
  };
}

// ---------------------------------------------------------------- per-coin limits

/** The global invoice range (minInvoiceUsd to maxInvoiceUsd) every invoice must fit. */
export interface GlobalInvoiceRange {
  minUsd: number;
  maxUsd: number;
}

/**
 * A coin limit outside the global range. Invoice creation checks the global
 * range and the coin's range separately, so a coin minimum above the global
 * maximum leaves no amount at all, and a coin maximum below the global
 * minimum can never apply.
 */
export interface RailLimitConflict {
  kind: "min_above_global_max" | "max_below_global_min";
  /** The coin's own bound. */
  coin_usd: number;
  /** The global bound it conflicts with. */
  global_usd: number;
}

/** How a coin's own limits sit against the global range: null when they fit. */
export function railLimitConflict(
  limit: { minUsd?: number | null; maxUsd?: number | null } | null | undefined,
  global: GlobalInvoiceRange
): RailLimitConflict | null {
  const min = limit?.minUsd;
  const max = limit?.maxUsd;
  if (typeof min === "number" && Number.isFinite(min) && min > global.maxUsd) {
    return { kind: "min_above_global_max", coin_usd: min, global_usd: global.maxUsd };
  }
  if (typeof max === "number" && Number.isFinite(max) && max < global.minUsd) {
    return { kind: "max_below_global_min", coin_usd: max, global_usd: global.minUsd };
  }
  return null;
}

export interface CoinLimitsSummary {
  conflict: RailLimitConflict | null;
  /** No invoice amount passes both the global check and the coin's own check. */
  no_amount_fits: boolean;
  /** One line: whose limits apply, or what the conflict does to the coin. */
  note: string;
}

/**
 * Plain words for a coin's limits, naming the bound that really applies. The
 * range is worked out with effectiveRailLimits, the function invoice creation
 * uses, and then checked against the global range the way invoice creation
 * checks it, so the words cannot drift from what checkout does.
 */
export function describeCoinLimits(limit: RailLimit | undefined, global: GlobalInvoiceRange): CoinLimitsSummary {
  const eff = effectiveRailLimits({ globalMinUsd: global.minUsd, globalMaxUsd: global.maxUsd, limit });
  const low = Math.max(global.minUsd, eff.minUsd);
  const high = Math.min(global.maxUsd, eff.maxUsd);
  const noAmountFits = !(low <= high);
  const conflict = railLimitConflict(limit, global);
  if (conflict) {
    const why =
      conflict.kind === "min_above_global_max"
        ? `its minimum (${formatUsd(conflict.coin_usd)}) is above the global maximum (${formatUsd(conflict.global_usd)})`
        : `its maximum (${formatUsd(conflict.coin_usd)}) is below the global minimum (${formatUsd(conflict.global_usd)})`;
    const outcome = noAmountFits
      ? "No invoice can use this coin"
      : low === high
        ? `Only an invoice of exactly ${formatUsd(low)} can use this coin`
        : `Only invoices from ${formatUsd(low)} to ${formatUsd(high)} can use this coin`;
    return { conflict, no_amount_fits: noAmountFits, note: `${outcome}: ${why}.` };
  }
  const min = limit?.minUsd;
  const max = limit?.maxUsd;
  if (min === undefined && max === undefined) {
    return {
      conflict: null,
      no_amount_fits: noAmountFits,
      note: `Global (${formatUsd(global.minUsd)} to ${formatUsd(global.maxUsd)})`,
    };
  }
  const parts = ["Coin limit"];
  if (min !== undefined && min < global.minUsd) {
    parts.push(`the global minimum (${formatUsd(global.minUsd)}) is higher and applies`);
  }
  if (max !== undefined && max > global.maxUsd) {
    parts.push(`the global maximum (${formatUsd(global.maxUsd)}) is lower and applies`);
  }
  return { conflict: null, no_amount_fits: noAmountFits, note: parts.join("; ") };
}

// ---------------------------------------------------------------- view types

export interface FeeWalletView {
  /** The saved setting (platform_settings or system_settings). */
  saved: string;
  /** The address payments use (runtime config, with environment fallbacks). */
  effective: string;
  source: AddressSource;
  env_key: string;
  /** The effective address can serve as the fee wallet. */
  usable: boolean;
  /** Saved and used addresses differ: show both. */
  differs: boolean;
  status_label: string;
  purpose: string;
  explorer_url: string | null;
}

export interface RouterOnChainView {
  state: "not_loaded" | "ok" | "unreadable" | "no_router";
  fee_bps: number | null;
  treasury: string | null;
  owner: string | null;
  version: string | null;
  notes: string[];
}

export interface RouterView {
  saved: string;
  effective: string;
  source: "saved" | "env" | "none";
  env_key: string;
  valid: boolean;
  explorer_url: string | null;
  onchain: RouterOnChainView;
}

export interface PriceView {
  state: "pegged" | "available" | "unavailable" | "not_checked";
  usd: number | null;
  label: string;
}

export interface CoinControlView {
  network: NetworkKey;
  currency: SupportedCurrency;
  rail_key: string;
  name: string;
  token_standard: string;
  /** Token contract or mint; null for a native coin. */
  contract: string | null;
  explorer_url: string | null;
  decimals: number;
  /** The coin is not switched off. */
  enabled: boolean;
  /** Network on and coin on: customers can be offered it. */
  offered: boolean;
  /** The coin's own limits; null means the global limit. */
  limit: { min_usd: number | null; max_usd: number | null };
  /** The range an invoice must fall in: the stricter of global and per-coin. */
  effective: { min_usd: number; max_usd: number };
  /**
   * The coin's own limits do not fit inside the global invoice range (saved
   * before the range changed, for example); null when they fit.
   */
  limit_conflict: RailLimitConflict | null;
  /** No invoice amount can be paid in this coin because of the limits, whatever its switch says. */
  no_amount_fits: boolean;
  /** One line on which limits apply, or what a conflict does to the coin. */
  limit_note: string;
  fee: RailFeeView;
  price: PriceView;
}

export interface ConfirmationsView {
  value: number;
  /** Raw saved value, null when the default applies. */
  saved: string | null;
  min: number;
  max: number;
  editable: boolean;
  note: string;
}

export interface NetworkCardView {
  network: NetworkKey;
  name: string;
  short_name: string;
  family: ChainFamily;
  chain_label: string;
  native_symbol: string;
  enabled: boolean;
  status: "on" | "partial" | "no_coins" | "paused";
  status_label: string;
  coins_enabled: number;
  coins_total: number;
  confirmations: ConfirmationsView;
  fee_summary: string;
  fee_wallet: FeeWalletView;
  router: RouterView | null;
  rpc: RpcHealthView;
  coins: CoinControlView[];
}

export interface CoverageRow extends CoinControlView {
  network_name: string;
  network_enabled: boolean;
  fee_wallet_set: boolean;
}

export interface AdminNetworksView {
  generated_at: string;
  live: { loaded: boolean; loaded_at: string | null };
  fee: { platform_fee_bps: number; base_fee_bps: number; promo_zero_fee: boolean };
  global_limits: { min_usd: number; max_usd: number };
  totals: { rails: number; offered: number; networks: number; networks_on: number };
  networks: NetworkCardView[];
  coverage: CoverageRow[];
  testnet: { enabled: boolean };
}

// ---------------------------------------------------------------- view builder

export interface NetworksRuntimeInput {
  confirmationsRequired: Record<NetworkKey, number>;
  treasuries: Partial<Record<NetworkKey, string>>;
  routers: Partial<Record<EvmNetworkKey, string>>;
  platformFeeBps: number;
  baseFeeBps: number;
  promoZeroFee: boolean;
  minInvoiceUsd: number;
  maxInvoiceUsd: number;
  btcFeeMode: BtcFeeMode;
}

/** What the router contract answered; ok false when it could not be read. */
export interface RouterOnChainInput {
  ok: boolean;
  feeBps?: number;
  treasuryWallet?: string;
  owner?: string;
  version?: string;
  /** Whether the router accepts EURC (Base only); null when the read failed. */
  acceptsEurc?: boolean | null;
}

export interface NetworksLiveInput {
  loadedAt: string;
  routers?: Partial<Record<EvmNetworkKey, RouterOnChainInput>>;
  /** USD price per coin; null when no feed could give one. */
  prices?: Partial<Record<SupportedCurrency, number | null>>;
}

export function savedTreasuryFor(
  network: NetworkKey,
  settings: Readonly<Record<string, string | undefined>>,
  platform: Readonly<Record<string, unknown>>
): string {
  if (isEvmNetwork(network)) return String(platform[`treasury_${network}`] ?? "").trim();
  return String(settings[NON_EVM_TREASURY_SETTING_KEYS[network]] ?? "").trim();
}

export function savedRouterFor(network: EvmNetworkKey, platform: Readonly<Record<string, unknown>>): string {
  return String(platform[`router_${network}`] ?? "").trim();
}

function feeWalletStatusLabel(view: Omit<FeeWalletView, "status_label" | "purpose">): string {
  if (view.source === "placeholder") return "Seed placeholder: replace it";
  if (view.source === "none" || !view.usable) {
    return view.saved ? "Saved value is not a valid address" : "Missing";
  }
  if (view.source === "env") return `Set by the environment variable ${view.env_key}`;
  return "Set";
}

function buildFeeWalletView(
  network: NetworkKey,
  settings: Readonly<Record<string, string | undefined>>,
  platform: Readonly<Record<string, unknown>>,
  runtime: NetworksRuntimeInput
): FeeWalletView {
  const saved = savedTreasuryFor(network, settings, platform);
  const effective = String(runtime.treasuries[network] ?? "").trim();
  const source = describeAddressSource(network, saved, effective);
  const usable = isUsableFeeWallet(network, effective);
  const base = {
    saved,
    effective,
    source,
    env_key: TREASURY_ENV_KEYS[network],
    usable,
    differs: !isSameAddress(network, saved, effective),
    explorer_url: usable ? getExplorerAddressUrl(network, effective) : null,
  };
  return {
    ...base,
    status_label: feeWalletStatusLabel(base),
    purpose: describeFeeWalletPurpose(network),
  };
}

function buildRouterView(
  network: EvmNetworkKey,
  platform: Readonly<Record<string, unknown>>,
  runtime: NetworksRuntimeInput,
  feeWallet: FeeWalletView,
  live: NetworksLiveInput | null | undefined
): RouterView {
  const saved = savedRouterFor(network, platform);
  const effective = String(runtime.routers[network] ?? "").trim();
  const valid = isValidEvmAddress(effective);
  const source: RouterView["source"] = !effective
    ? "none"
    : saved && saved.toLowerCase() === effective.toLowerCase()
      ? "saved"
      : "env";
  let onchain: RouterOnChainView = {
    state: valid ? "not_loaded" : "no_router",
    fee_bps: null,
    treasury: null,
    owner: null,
    version: null,
    notes: [],
  };
  const read = live?.routers?.[network];
  if (valid && read) {
    if (!read.ok || typeof read.feeBps !== "number") {
      onchain = { ...onchain, state: "unreadable" };
    } else {
      const notes: string[] = [];
      if (!runtime.promoZeroFee && read.feeBps !== runtime.baseFeeBps) {
        notes.push(
          `The contract charges ${read.feeBps} bps; the platform fee setting is ${runtime.baseFeeBps} bps. Router payments pay the contract's rate.`
        );
      }
      if (read.treasuryWallet && feeWallet.usable && !isSameAddress(network, read.treasuryWallet, feeWallet.effective)) {
        notes.push(`The contract pays fees to ${read.treasuryWallet}, not to the fee wallet set here.`);
      }
      if (read.version === "1") {
        notes.push(
          "Version 1 contract: an invoice can be blocked by a third party and tokens sent to it by mistake cannot be returned. Deploy version 2 and enter its address."
        );
      }
      onchain = {
        state: "ok",
        fee_bps: read.feeBps,
        treasury: read.treasuryWallet ?? null,
        owner: read.owner ?? null,
        version: read.version ?? null,
        notes,
      };
    }
  }
  return {
    saved,
    effective,
    source,
    env_key: ROUTER_ENV_KEYS[network],
    valid,
    explorer_url: valid ? getExplorerAddressUrl(network, effective) : null,
    onchain,
  };
}

function buildPriceView(currency: SupportedCurrency, live: NetworksLiveInput | null | undefined): PriceView {
  if (currency === "USDC" || currency === "USDT") {
    return { state: "pegged", usd: 1, label: "Pegged to the US dollar" };
  }
  const value = live?.prices?.[currency];
  if (value === undefined) {
    return {
      state: "not_checked",
      usd: null,
      label: currency === "EURC" ? "EUR/USD rate not checked" : "Price not checked",
    };
  }
  if (value === null || !Number.isFinite(value) || value <= 0) {
    return {
      state: "unavailable",
      usd: null,
      label:
        currency === "EURC"
          ? "No EUR/USD rate: USD invoices in EURC are refused"
          : "No price: invoices in this coin are refused",
    };
  }
  return {
    state: "available",
    usd: value,
    label: currency === "EURC" ? `EUR/USD ${value.toFixed(4)}` : `$${formatUsdPrice(value)}`,
  };
}

function formatUsdPrice(value: number): string {
  if (value >= 1000) return value.toLocaleString("en-US", { maximumFractionDigits: 0 });
  if (value >= 1) return value.toFixed(2);
  return value.toPrecision(3);
}

/** Builds everything the Networks & Coins tab shows. Throws nothing for odd settings. */
export function buildAdminNetworksView(input: {
  settings: Readonly<Record<string, string | undefined>>;
  platform: Readonly<Record<string, unknown>>;
  runtime: NetworksRuntimeInput;
  rpcEndpoints: readonly RpcEndpointSummaryInput[];
  live?: NetworksLiveInput | null;
  now?: Date;
}): AdminNetworksView {
  const { settings, platform, runtime, live } = input;
  const { chainEnabled } = resolveChainToggles(settings);
  const disabled = parseDisabledRails(settings[DISABLED_RAILS_SETTING_KEY]);
  const limits = parseRailLimits(settings[RAIL_LIMITS_SETTING_KEY]);
  const feeBps = Number(runtime.platformFeeBps) || 0;

  const networks: NetworkCardView[] = CUSTOMER_RAIL_NETWORKS.map((network) => {
    const net = ALL_SUPPORTED_NETWORKS[network];
    const feeWallet = buildFeeWalletView(network, settings, platform, runtime);
    const router = isEvmNetwork(network) ? buildRouterView(network, platform, runtime, feeWallet, live) : null;
    const routerRead = isEvmNetwork(network) ? live?.routers?.[network] : undefined;
    const routerFeeBps =
      router?.valid && routerRead?.ok && typeof routerRead.feeBps === "number" ? routerRead.feeBps : null;
    const coins: CoinControlView[] = net.supportedCurrencies.map((currency) => {
      const key = railKey(network, currency);
      const asset = net.assets[currency];
      const address = asset?.address ?? "";
      const native = !address || address.startsWith("native_");
      const limit = limits[key];
      const enabled = !disabled.has(key);
      const eff = effectiveRailLimits({
        globalMinUsd: runtime.minInvoiceUsd,
        globalMaxUsd: runtime.maxInvoiceUsd,
        limit,
      });
      const limitSummary = describeCoinLimits(limit, {
        minUsd: runtime.minInvoiceUsd,
        maxUsd: runtime.maxInvoiceUsd,
      });
      return {
        network,
        currency,
        rail_key: key,
        name: asset?.name ?? currency,
        token_standard: tokenStandardFor(network, currency),
        contract: native ? null : address,
        explorer_url: native ? null : tokenExplorerUrl(network, address),
        decimals: asset?.decimals ?? 0,
        enabled,
        offered: Boolean(chainEnabled[network]) && enabled,
        limit: { min_usd: limit?.minUsd ?? null, max_usd: limit?.maxUsd ?? null },
        effective: { min_usd: eff.minUsd, max_usd: eff.maxUsd },
        limit_conflict: limitSummary.conflict,
        no_amount_fits: limitSummary.no_amount_fits,
        limit_note: limitSummary.note,
        fee: resolveRailFeeMethod({
          network,
          currency,
          feeBps,
          feeWalletUsable: feeWallet.usable,
          routerValid: Boolean(router?.valid),
          btcFeeMode: runtime.btcFeeMode,
          routerAcceptsToken: currency === "EURC" && routerRead?.ok ? routerRead.acceptsEurc : undefined,
          routerFeeBps,
        }),
        price: buildPriceView(currency, live),
      };
    });
    const coinsEnabled = coins.filter((c) => c.enabled).length;
    const enabledNet = Boolean(chainEnabled[network]);
    const status: NetworkCardView["status"] = !enabledNet
      ? "paused"
      : coinsEnabled === 0
        ? "no_coins"
        : coinsEnabled < coins.length
          ? "partial"
          : "on";
    const policy = CONFIRMATION_POLICY[network];
    const savedConf = settings[`confirmations_${network}`];
    return {
      network,
      name: net.name,
      short_name: net.shortName,
      family: net.family,
      chain_label: net.chainLabel,
      native_symbol: net.nativeSymbol,
      enabled: enabledNet,
      status,
      status_label:
        status === "paused"
          ? "Paused"
          : status === "no_coins"
            ? "On, every coin off"
            : status === "partial"
              ? `On, ${coinsEnabled} of ${coins.length} coins`
              : "On",
      coins_enabled: coinsEnabled,
      coins_total: coins.length,
      confirmations: {
        value: Number(runtime.confirmationsRequired[network]) || policy.min,
        saved: savedConf === undefined || savedConf === "" ? null : String(savedConf),
        min: policy.min,
        max: policy.max,
        editable: policy.editable,
        note: policy.note,
      },
      fee_summary: describeNetworkFee({
        network,
        feeBps,
        feeWalletUsable: feeWallet.usable,
        routerValid: Boolean(router?.valid),
        btcFeeMode: runtime.btcFeeMode,
        routerFeeBps,
      }),
      fee_wallet: feeWallet,
      router,
      rpc: summarizeRpcEndpoints(input.rpcEndpoints, network),
      coins,
    };
  });

  const coverage: CoverageRow[] = [];
  for (const card of networks) {
    for (const coin of card.coins) {
      coverage.push({
        ...coin,
        network_name: card.name,
        network_enabled: card.enabled,
        fee_wallet_set: card.fee_wallet.usable,
      });
    }
  }

  return {
    generated_at: (input.now ?? new Date()).toISOString(),
    live: { loaded: Boolean(live), loaded_at: live?.loadedAt ?? null },
    fee: {
      platform_fee_bps: feeBps,
      base_fee_bps: Number(runtime.baseFeeBps) || 0,
      promo_zero_fee: Boolean(runtime.promoZeroFee),
    },
    global_limits: { min_usd: runtime.minInvoiceUsd, max_usd: runtime.maxInvoiceUsd },
    totals: {
      rails: coverage.length,
      offered: coverage.filter((r) => r.offered).length,
      networks: networks.length,
      networks_on: networks.filter((n) => n.enabled).length,
    },
    networks,
    coverage,
    testnet: { enabled: Boolean(chainEnabled.base_sepolia) },
  };
}

// ---------------------------------------------------------------- controls state

/** The per-network and per-coin controls, as the PATCH route reads and writes them. */
export interface NetworkControlsState {
  chainEnabled: Record<NetworkKey, boolean>;
  /** Sorted rail keys ("network:CURRENCY") that are switched off. */
  disabledRails: string[];
  railLimits: Record<string, RailLimit>;
  confirmations: Record<NetworkKey, number>;
}

/** Reads the controls from system_settings; confirmations come from the runtime config (clamped). */
export function readNetworkControls(
  settings: Readonly<Record<string, string | undefined>>,
  confirmations: Readonly<Record<NetworkKey, number>>
): NetworkControlsState {
  return {
    chainEnabled: { ...resolveChainToggles(settings).chainEnabled },
    disabledRails: [...parseDisabledRails(settings[DISABLED_RAILS_SETTING_KEY])].sort(),
    railLimits: parseRailLimits(settings[RAIL_LIMITS_SETTING_KEY]),
    confirmations: { ...confirmations },
  };
}

/** The networks that are on, in display order: the value written to enabled_chains_json. */
export function enabledChainsListFor(chainEnabled: Readonly<Partial<Record<NetworkKey, boolean>>>): NetworkKey[] {
  return ALL_CHAIN_KEYS.filter((network) => Boolean(chainEnabled[network]));
}

export interface SettingWrite {
  key: string;
  value: string;
}

/**
 * Turning networks on or off: writes chain_enabled_<net> for the networks
 * whose state really changes and rewrites enabled_chains_json as the list of
 * networks that are on afterwards, so the saved list and the toggles never
 * disagree ("true" adds the network to the list, "false" removes it).
 */
export function planChainToggleWrites(
  before: Readonly<Record<NetworkKey, boolean>>,
  requested: Readonly<Partial<Record<NetworkKey, boolean>>>
): { after: Record<NetworkKey, boolean>; changed: NetworkKey[]; writes: SettingWrite[] } {
  const after = { ...before } as Record<NetworkKey, boolean>;
  const changed: NetworkKey[] = [];
  for (const network of ALL_CHAIN_KEYS) {
    const want = requested[network];
    if (want === undefined || Boolean(before[network]) === want) continue;
    after[network] = want;
    changed.push(network);
  }
  if (changed.length === 0) return { after, changed, writes: [] };
  const writes: SettingWrite[] = changed.map((network) => ({
    key: chainToggleKey(network),
    value: after[network] ? "true" : "false",
  }));
  writes.push({ key: "enabled_chains_json", value: JSON.stringify(enabledChainsListFor(after)) });
  return { after, changed, writes };
}

// ---------------------------------------------------------------- PATCH /api/admin/networks

export interface CoinPatch {
  enabled?: boolean;
  /** A positive amount, or null to use the global limit again. */
  min_usd?: number | null;
  max_usd?: number | null;
}

export interface NetworksPatch {
  network: NetworkKey;
  chain_enabled?: boolean;
  confirmations?: number;
  coins?: Partial<Record<SupportedCurrency, CoinPatch>>;
}

const LimitSchema = z.union([z.number(), z.null()]);

const CoinPatchSchema = z
  .object({
    enabled: z.boolean().optional(),
    min_usd: LimitSchema.optional(),
    max_usd: LimitSchema.optional(),
  })
  .strict();

const NetworksPatchSchema = z
  .object({
    network: z.string().min(1).max(32),
    chain_enabled: z.boolean().optional(),
    confirmations: z.number().optional(),
    coins: z.record(z.string(), CoinPatchSchema).optional(),
    // Step-up credentials may come in the body (API use) or in headers (admin UI).
    master_pin: z.string().max(128).optional(),
    two_fa_code: z.string().max(32).optional(),
  })
  .strict();

function isNetworkKeyValue(value: string): value is NetworkKey {
  return Object.prototype.hasOwnProperty.call(ALL_SUPPORTED_NETWORKS, value);
}

function hasAtMostTwoDecimals(value: number): boolean {
  return Math.abs(value * 100 - Math.round(value * 100)) < 1e-6;
}

function formatUsd(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function railLabel(network: NetworkKey, currency: string): string {
  return `${currency} on ${ALL_SUPPORTED_NETWORKS[network].shortName}`;
}

function checkLimitValue(value: number | null | undefined, label: string): string | null {
  if (value === undefined || value === null) return null;
  if (!Number.isFinite(value) || value <= 0) return `The ${label} must be a positive amount in USD, or empty for the global limit.`;
  if (value > RAIL_LIMIT_MAX_USD) return `The ${label} cannot be above ${formatUsd(RAIL_LIMIT_MAX_USD)}.`;
  if (!hasAtMostTwoDecimals(value)) return `The ${label} can have at most 2 decimals.`;
  return null;
}

/** Validates a PATCH body. Error messages are meant for the admin. */
export function parseNetworksPatch(body: unknown): { ok: true; patch: NetworksPatch } | { ok: false; error: string } {
  const parsed = NetworksPatchSchema.safeParse(body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue?.path?.length ? ` (${issue.path.join(".")})` : "";
    return { ok: false, error: `Invalid request${where}: ${issue?.message ?? "unexpected value"}.` };
  }
  const data = parsed.data;
  if (!isNetworkKeyValue(data.network)) {
    return { ok: false, error: `Unknown network "${data.network.slice(0, 32)}".` };
  }
  const network = data.network;
  const net = ALL_SUPPORTED_NETWORKS[network];
  const patch: NetworksPatch = { network };

  if (data.chain_enabled !== undefined) patch.chain_enabled = data.chain_enabled;

  if (data.confirmations !== undefined) {
    const policy = CONFIRMATION_POLICY[network];
    if (!policy.editable) {
      return {
        ok: false,
        error: `Confirmations on ${net.shortName} cannot be changed. ${policy.note}`,
      };
    }
    if (!Number.isInteger(data.confirmations) || data.confirmations < policy.min || data.confirmations > policy.max) {
      return {
        ok: false,
        error: `Confirmations on ${net.shortName} must be a whole number from ${policy.min} to ${policy.max}.`,
      };
    }
    patch.confirmations = data.confirmations;
  }

  if (data.coins !== undefined) {
    if (!(CUSTOMER_RAIL_NETWORKS as readonly string[]).includes(network)) {
      return { ok: false, error: `Coins can be controlled on the mainnet networks only, not on ${net.name}.` };
    }
    const coins: Partial<Record<SupportedCurrency, CoinPatch>> = {};
    for (const [rawCurrency, entry] of Object.entries(data.coins)) {
      const currency = rawCurrency as SupportedCurrency;
      if (!net.supportedCurrencies.includes(currency)) {
        return { ok: false, error: `${rawCurrency.slice(0, 12)} is not a coin on ${net.shortName}.` };
      }
      if (entry.enabled === undefined && entry.min_usd === undefined && entry.max_usd === undefined) {
        return { ok: false, error: `Nothing to change for ${railLabel(network, currency)}.` };
      }
      const minError = checkLimitValue(entry.min_usd, `minimum for ${railLabel(network, currency)}`);
      if (minError) return { ok: false, error: minError };
      const maxError = checkLimitValue(entry.max_usd, `maximum for ${railLabel(network, currency)}`);
      if (maxError) return { ok: false, error: maxError };
      if (typeof entry.min_usd === "number" && typeof entry.max_usd === "number" && entry.min_usd > entry.max_usd) {
        return {
          ok: false,
          error: `The minimum for ${railLabel(network, currency)} (${formatUsd(entry.min_usd)}) is above its maximum (${formatUsd(entry.max_usd)}).`,
        };
      }
      const clean: CoinPatch = {};
      if (entry.enabled !== undefined) clean.enabled = entry.enabled;
      if (entry.min_usd !== undefined) clean.min_usd = entry.min_usd;
      if (entry.max_usd !== undefined) clean.max_usd = entry.max_usd;
      coins[currency] = clean;
    }
    if (Object.keys(coins).length > 0) patch.coins = coins;
  }

  if (patch.chain_enabled === undefined && patch.confirmations === undefined && !patch.coins) {
    return { ok: false, error: "Nothing to change: send chain_enabled, confirmations or coins." };
  }
  return { ok: true, patch };
}

export type NetworkControlChange =
  | { field: "chain_enabled"; network: NetworkKey; from: boolean; to: boolean }
  | { field: "confirmations"; network: NetworkKey; from: number; to: number }
  | { field: "coin_enabled"; network: NetworkKey; currency: SupportedCurrency; from: boolean; to: boolean }
  | {
      field: "min_usd" | "max_usd";
      network: NetworkKey;
      currency: SupportedCurrency;
      from: number | null;
      to: number | null;
    };

/** Every difference between two control states, in a stable order. */
export function diffNetworkControls(before: NetworkControlsState, after: NetworkControlsState): NetworkControlChange[] {
  const changes: NetworkControlChange[] = [];
  for (const network of ALL_CHAIN_KEYS) {
    const from = Boolean(before.chainEnabled[network]);
    const to = Boolean(after.chainEnabled[network]);
    if (from !== to) changes.push({ field: "chain_enabled", network, from, to });
  }
  for (const network of ALL_CHAIN_KEYS) {
    const from = Number(before.confirmations[network]);
    const to = Number(after.confirmations[network]);
    if (from !== to) changes.push({ field: "confirmations", network, from, to });
  }
  const beforeOff = new Set(before.disabledRails);
  const afterOff = new Set(after.disabledRails);
  for (const rail of MAINNET_RAILS) {
    const from = !beforeOff.has(rail.key);
    const to = !afterOff.has(rail.key);
    if (from !== to) {
      changes.push({ field: "coin_enabled", network: rail.network, currency: rail.currency, from, to });
    }
    const lb = before.railLimits[rail.key];
    const la = after.railLimits[rail.key];
    const minFrom = lb?.minUsd ?? null;
    const minTo = la?.minUsd ?? null;
    if (minFrom !== minTo) {
      changes.push({ field: "min_usd", network: rail.network, currency: rail.currency, from: minFrom, to: minTo });
    }
    const maxFrom = lb?.maxUsd ?? null;
    const maxTo = la?.maxUsd ?? null;
    if (maxFrom !== maxTo) {
      changes.push({ field: "max_usd", network: rail.network, currency: rail.currency, from: maxFrom, to: maxTo });
    }
  }
  return changes;
}

/** The refusal for a coin limit outside the global range, in words for the admin. */
function railLimitConflictError(network: NetworkKey, currency: string, conflict: RailLimitConflict): string {
  const coin = railLabel(network, currency);
  if (conflict.kind === "min_above_global_max") {
    return `The minimum for ${coin} (${formatUsd(conflict.coin_usd)}) is above the global maximum invoice amount (${formatUsd(conflict.global_usd)}), so no invoice could be paid in this coin. Use a lower minimum, or raise the global maximum in Kill-Switches & Fees first.`;
  }
  return `The maximum for ${coin} (${formatUsd(conflict.coin_usd)}) is below the global minimum invoice amount (${formatUsd(conflict.global_usd)}), so no invoice can be that small. Use a higher maximum, or lower the global minimum in Kill-Switches & Fees first.`;
}

/**
 * Applies a validated patch to the current controls. Limits are merged with
 * the coin's existing ones before the minimum is compared with the maximum
 * and, when `global` is given (the PATCH route always gives the range in
 * force), with the global invoice range: a coin minimum above the global
 * maximum, or a coin maximum below the global minimum, is refused. Only the
 * coins whose limits the patch sets are checked, so a coin or network switch
 * is never refused because of a limit saved earlier.
 */
export function applyNetworksPatch(
  before: NetworkControlsState,
  patch: NetworksPatch,
  global?: GlobalInvoiceRange
): { ok: true; next: NetworkControlsState; changes: NetworkControlChange[] } | { ok: false; error: string } {
  const next: NetworkControlsState = {
    chainEnabled: { ...before.chainEnabled },
    disabledRails: [...before.disabledRails],
    railLimits: Object.fromEntries(
      Object.entries(before.railLimits).map(([k, v]) => [k, { ...v }])
    ) as Record<string, RailLimit>,
    confirmations: { ...before.confirmations },
  };
  const { network } = patch;
  if (patch.chain_enabled !== undefined) next.chainEnabled[network] = patch.chain_enabled;
  if (patch.confirmations !== undefined) next.confirmations[network] = patch.confirmations;

  if (patch.coins) {
    const off = new Set(next.disabledRails);
    for (const [rawCurrency, entry] of Object.entries(patch.coins)) {
      if (!entry) continue;
      const currency = rawCurrency as SupportedCurrency;
      const key = railKey(network, currency);
      if (entry.enabled === true) off.delete(key);
      if (entry.enabled === false) off.add(key);
      if (entry.min_usd !== undefined || entry.max_usd !== undefined) {
        const merged: RailLimit = { ...(next.railLimits[key] ?? {}) };
        if (entry.min_usd === null) delete merged.minUsd;
        else if (entry.min_usd !== undefined) merged.minUsd = Math.round(entry.min_usd * 100) / 100;
        if (entry.max_usd === null) delete merged.maxUsd;
        else if (entry.max_usd !== undefined) merged.maxUsd = Math.round(entry.max_usd * 100) / 100;
        if (merged.minUsd !== undefined && merged.maxUsd !== undefined && merged.minUsd > merged.maxUsd) {
          return {
            ok: false,
            error: `The minimum for ${railLabel(network, currency)} (${formatUsd(merged.minUsd)}) would be above its maximum (${formatUsd(merged.maxUsd)}).`,
          };
        }
        const conflict = global ? railLimitConflict(merged, global) : null;
        if (conflict) return { ok: false, error: railLimitConflictError(network, currency, conflict) };
        if (merged.minUsd === undefined && merged.maxUsd === undefined) delete next.railLimits[key];
        else next.railLimits[key] = merged;
      }
    }
    next.disabledRails = [...off].sort();
  }
  return { ok: true, next, changes: diffNetworkControls(before, next) };
}

/** True when a change needs the master PIN or a 2FA code (confirmations decide when a payment counts). */
export function changesNeedStepUp(changes: readonly NetworkControlChange[]): boolean {
  return changes.some((c) => c.field === "confirmations");
}

/** The system_settings writes that put `after` in place, for the given changes only. */
export function planNetworkControlWrites(
  before: NetworkControlsState,
  after: NetworkControlsState,
  changes: readonly NetworkControlChange[]
): SettingWrite[] {
  const writes: SettingWrite[] = [];
  const toggles: Partial<Record<NetworkKey, boolean>> = {};
  for (const c of changes) if (c.field === "chain_enabled") toggles[c.network] = c.to;
  writes.push(...planChainToggleWrites(before.chainEnabled, toggles).writes);
  if (changes.some((c) => c.field === "coin_enabled")) {
    writes.push({ key: DISABLED_RAILS_SETTING_KEY, value: serializeDisabledRails(after.disabledRails) });
  }
  if (changes.some((c) => c.field === "min_usd" || c.field === "max_usd")) {
    writes.push({ key: RAIL_LIMITS_SETTING_KEY, value: serializeRailLimits(after.railLimits) });
  }
  for (const c of changes) {
    if (c.field !== "confirmations") continue;
    writes.push({ key: `confirmations_${c.network}`, value: String(c.to) });
    // The Bitcoin verifier still reads the older key as its fallback.
    if (c.network === "bitcoin") writes.push({ key: "btc_min_confirmations", value: String(c.to) });
  }
  return writes;
}

/** A short sentence per change, for the success message and the security log. */
export function describeNetworkControlChange(change: NetworkControlChange): string {
  const netName = ALL_SUPPORTED_NETWORKS[change.network].shortName;
  switch (change.field) {
    case "chain_enabled":
      return `${netName} turned ${change.to ? "on" : "off"}`;
    case "confirmations":
      return `${netName} confirmations ${change.from} to ${change.to}`;
    case "coin_enabled":
      return `${railLabel(change.network, change.currency)} turned ${change.to ? "on" : "off"}`;
    case "min_usd":
    case "max_usd": {
      const what = change.field === "min_usd" ? "minimum" : "maximum";
      const show = (v: number | null) => (v === null ? "global" : formatUsd(v));
      return `${railLabel(change.network, change.currency)} ${what} ${show(change.from)} to ${show(change.to)}`;
    }
  }
}

// ---------------------------------------------------------------- PATCH /api/admin/system

export interface SystemPatchInput {
  maintenance_mode?: boolean;
  maintenance_checkout_paused?: boolean;
  maintenance_message?: string;
  enabled_chains?: readonly NetworkKey[];
  chain_toggles?: Partial<Record<NetworkKey, boolean>>;
  invoice_expiry_minutes?: number;
  min_invoice_usd?: number;
  max_invoice_usd?: number;
  terms_version?: string;
  privacy_version?: string;
  cookie_policy_version?: string;
}

export interface SystemPatchEffective {
  maintenanceMessage: string;
  invoiceExpiryMinutes: number;
  minInvoiceUsd: number;
  maxInvoiceUsd: number;
}

export type SettingChange = { from: string | number | boolean | null; to: string | number | boolean | null };

/**
 * Turns a PATCH /api/admin/system body into the writes that really change
 * something, with the old and new value of each changed key for the audit.
 * Values equal to the current ones are neither written nor reported, so a
 * form that sends a stale copy of a switch cannot undo a change by accident
 * as long as it only sends what the admin changed.
 */
export function planSystemSettingsPatch(
  settings: Readonly<Record<string, string | undefined>>,
  effective: SystemPatchEffective,
  patch: SystemPatchInput
): { ok: true; writes: SettingWrite[]; changes: Record<string, SettingChange>; killSwitch: boolean } | { ok: false; error: string } {
  const writes: SettingWrite[] = [];
  const changes: Record<string, SettingChange> = {};
  let killSwitch = false;

  for (const key of ["maintenance_mode", "maintenance_checkout_paused"] as const) {
    const want = patch[key];
    if (want === undefined) continue;
    const current = settings[key] === "true";
    if (current === want) continue;
    writes.push({ key, value: want ? "true" : "false" });
    changes[key] = { from: current, to: want };
    killSwitch = true;
  }

  if (patch.maintenance_message !== undefined) {
    const next = patch.maintenance_message.trim();
    if (next.length < 5) return { ok: false, error: "The pause message must be at least 5 characters." };
    if (next !== effective.maintenanceMessage.trim()) {
      writes.push({ key: "maintenance_message", value: next });
      changes.maintenance_message = { from: effective.maintenanceMessage.slice(0, 200), to: next.slice(0, 200) };
    }
  }

  const before = resolveChainToggles(settings).chainEnabled;
  let chainState: Record<NetworkKey, boolean> = { ...before };
  if (patch.enabled_chains !== undefined) {
    const list = new Set<string>(patch.enabled_chains);
    const fromList = {} as Record<NetworkKey, boolean>;
    for (const network of ALL_CHAIN_KEYS) fromList[network] = list.has(network);
    chainState = fromList;
  }
  if (patch.chain_toggles) {
    for (const network of ALL_CHAIN_KEYS) {
      const want = patch.chain_toggles[network];
      if (want !== undefined) chainState[network] = want;
    }
  }
  if (patch.enabled_chains !== undefined) {
    // A full list sets every network: an explicit toggle for each, and the
    // saved list. Only values that differ from the stored ones are written.
    const listValue = JSON.stringify(enabledChainsListFor(chainState));
    if (settings.enabled_chains_json !== listValue) writes.push({ key: "enabled_chains_json", value: listValue });
    for (const network of ALL_CHAIN_KEYS) {
      const value = chainState[network] ? "true" : "false";
      if (settings[chainToggleKey(network)] !== value) writes.push({ key: chainToggleKey(network), value });
    }
    if (writes.some((w) => w.key === "enabled_chains_json" || w.key.startsWith("chain_enabled_"))) killSwitch = true;
  } else if (patch.chain_toggles) {
    const planned = planChainToggleWrites(before, chainState);
    writes.push(...planned.writes);
    if (planned.writes.length > 0) killSwitch = true;
  }
  for (const network of ALL_CHAIN_KEYS) {
    if (Boolean(before[network]) !== Boolean(chainState[network])) {
      changes[chainToggleKey(network)] = { from: Boolean(before[network]), to: Boolean(chainState[network]) };
    }
  }

  const nextMin = patch.min_invoice_usd ?? effective.minInvoiceUsd;
  const nextMax = patch.max_invoice_usd ?? effective.maxInvoiceUsd;
  if ((patch.min_invoice_usd !== undefined || patch.max_invoice_usd !== undefined) && nextMin > nextMax) {
    return {
      ok: false,
      error: `The minimum invoice amount (${formatUsd(nextMin)}) cannot be above the maximum (${formatUsd(nextMax)}).`,
    };
  }
  const numeric: Array<[keyof SystemPatchInput & string, number | undefined, number]> = [
    ["invoice_expiry_minutes", patch.invoice_expiry_minutes, effective.invoiceExpiryMinutes],
    ["min_invoice_usd", patch.min_invoice_usd, effective.minInvoiceUsd],
    ["max_invoice_usd", patch.max_invoice_usd, effective.maxInvoiceUsd],
  ];
  for (const [key, want, current] of numeric) {
    if (want === undefined || Number(want) === Number(current)) continue;
    writes.push({ key, value: String(want) });
    changes[key] = { from: current, to: want };
  }

  for (const key of ["terms_version", "privacy_version", "cookie_policy_version"] as const) {
    const want = patch[key];
    if (want === undefined) continue;
    const next = want.trim();
    const current = (settings[key] || "1.0").trim();
    if (!next || next === current) continue;
    writes.push({ key, value: next });
    changes[key] = { from: current, to: next };
  }

  return { ok: true, writes, changes, killSwitch };
}

// ---------------------------------------------------------------- admin forms on the system switches

/**
 * New server values for every field the admin has not touched; the admin's
 * own unsaved edits stay. Every admin tab stays mounted, so a form that does
 * not do this keeps a stale copy of a switch changed on another tab after
 * router.refresh(). Nested objects (per-network switches) merge key by key.
 */
export function mergeUntouched<T extends object>(form: T, baseline: T, incoming: T): T {
  const out = { ...form } as Record<string, unknown>;
  const f = form as Record<string, unknown>;
  const b = baseline as Record<string, unknown>;
  const n = incoming as Record<string, unknown>;
  for (const key of Object.keys(n)) {
    if (n[key] && typeof n[key] === "object" && !Array.isArray(n[key])) {
      out[key] = mergeUntouched((f[key] ?? {}) as object, (b[key] ?? {}) as object, n[key] as object);
    } else if (f[key] === b[key]) {
      out[key] = n[key];
    }
  }
  return out as T;
}

/** The Overview form: the checkout pause it shares with Kill-Switches & Fees, and the policy versions. */
export interface SystemControlsValues {
  /** Checkout is paused: maintenance_mode or maintenance_checkout_paused is on. */
  paused: boolean;
  message: string;
  termsVersion: string;
  privacyVersion: string;
  cookiePolicyVersion: string;
}

/** The PATCH /api/admin/system fields the Overview form can send. */
export interface SystemControlsPayload {
  maintenance_mode?: boolean;
  maintenance_checkout_paused?: boolean;
  maintenance_message?: string;
  terms_version?: string;
  privacy_version?: string;
  cookie_policy_version?: string;
}

const POLICY_VERSION_FIELDS = [
  { field: "termsVersion", key: "terms_version", label: "terms version" },
  { field: "privacyVersion", key: "privacy_version", label: "privacy version" },
  { field: "cookiePolicyVersion", key: "cookie_policy_version", label: "cookie policy version" },
] as const;

/**
 * The PATCH /api/admin/system body for what the admin changed on the form,
 * compared with the server values the form last synced to. A field left
 * alone is never sent, so a form showing a stale copy of the pause can
 * neither resume nor pause checkout. Both pause flags follow the switch,
 * because checkout is paused while either of them is on.
 */
export function planSystemControlsPatch(
  baseline: SystemControlsValues,
  form: SystemControlsValues
): { ok: true; payload: SystemControlsPayload; described: string[] } | { ok: false; error: string } {
  const payload: SystemControlsPayload = {};
  const described: string[] = [];
  if (form.paused !== baseline.paused) {
    payload.maintenance_mode = form.paused;
    payload.maintenance_checkout_paused = form.paused;
    described.push(form.paused ? "checkout paused" : "checkout resumed");
  }
  const message = form.message.trim();
  if (message !== baseline.message.trim()) {
    if (message.length < 5) return { ok: false, error: "The pause message must be at least 5 characters." };
    if (message.length > 500) return { ok: false, error: "The pause message can be at most 500 characters." };
    payload.maintenance_message = message;
    described.push("pause message");
  }
  for (const { field, key, label } of POLICY_VERSION_FIELDS) {
    const next = form[field].trim();
    if (next === baseline[field].trim()) continue;
    if (!next) return { ok: false, error: `The ${label} cannot be empty.` };
    if (next.length > 20) return { ok: false, error: `The ${label} can be at most 20 characters.` };
    payload[key] = next;
    described.push(`${label} ${next}`);
  }
  return { ok: true, payload, described };
}

/**
 * What a save really changed, from the server's `changed_keys` and the values
 * it answered with. A key another tab had already set is not in the list, so
 * the admin is never told a change happened that did not.
 */
export function describeSystemControlsChanges(
  changedKeys: readonly string[],
  saved: SystemControlsValues
): string[] {
  const changed = new Set(changedKeys);
  const out: string[] = [];
  if (changed.has("maintenance_mode") || changed.has("maintenance_checkout_paused")) {
    out.push(saved.paused ? "checkout paused" : "checkout resumed");
  }
  if (changed.has("maintenance_message")) out.push("pause message");
  for (const { field, key, label } of POLICY_VERSION_FIELDS) {
    if (changed.has(key)) out.push(`${label} ${saved[field].trim()}`);
  }
  return out;
}
