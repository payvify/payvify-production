import { randomInt } from "node:crypto";
import { z } from "zod";
import {
  execute,
  expireOverdueInvoices,
  listPayAmountUnitsInUse,
  queryOne,
  rawExecute,
  rawQueryOne,
  withTransaction,
  type MerchantRow,
  type InvoiceRow,
} from "./db";
import {
  ALL_SUPPORTED_NETWORKS,
  BITCOIN_DUST_LIMIT_SATS,
  PUBLIC_WALLET_RPC_LISTS,
  PUBLIC_WALLET_RPC_URLS,
  SEED_PLACEHOLDER_EVM_TREASURY,
  computeAtomicSplitUnits,
  fromTokenSmallestUnits,
  getChainFamily,
  getCurrentBlockNumberSafe,
  getExplorerTxUrl,
  getStablecoinPeg,
  isNativeEvmAsset,
  isPriceQuotedCurrency,
  invoiceIdToBytes32,
  isEvmNetwork,
  isValidBitcoinAddress,
  isValidUtxoAddress,
  isValidTronAddress,
  isValidEvmAddress,
  isValidSolanaAddress,
  normalizeAddress,
  normalizeAddressForAml,
  toTokenSmallestUnits,
  type EvmNetworkKey,
  type MultiChainAssetConfig,
  type NetworkKey,
  type SupportedCurrency,
  type UnifiedNetworkConfig,
} from "./chains";
import {
  getRuntimeConfig,
  isRailEnabledInConfig,
  railLimitsInConfig,
  type ResolvedRuntimeConfig,
} from "./runtime-config";
import {
  candidateRails,
  isCustomerRailInvoice,
  isNetworkKey,
  isRailLocked,
  isSupportedCurrency,
  tokenStandardFor,
  type LockedInvoiceRow,
} from "./invoice-rail";
import {
  CoinAmountTooSmallError,
  PriceFeedUnavailableError,
  convertUsdToNativeAssetUnits,
  getEurUsdRate,
  isBelowCoinMinimum,
  peekSpotPrice,
  quoteStepUnits,
} from "./price-feed";
import {
  getRouterOnChainFeePercent,
  isTokenWhitelistedOnRouter,
} from "./router-onchain";
import { optionalCallbackUrl } from "./callback-url-schema";
import { isTestnetEnabled } from "./testnet";
import { generateId, sanitizePlainText } from "./security";
import { assertFeeBalanceAllowsRail, getFeeBalanceForUser } from "./fee-ledger-store";
import {
  FeeBalanceDueError,
  feeBalanceDueMessage,
  feeBalanceDuePayerMessage,
  isFeeUncollectableRail,
  isSameWallet,
  owedFeePercentIfUncollected,
} from "./fee-ledger";
import { deferTask } from "./defer";
import { notifyInvoiceCreated } from "./telegram-notify";
import {
  SOLANA_RENT_EXEMPT_MIN_LAMPORTS,
  isSolanaAccountRentExempt,
} from "./solana-verifier";
import {
  buildSolanaPaymentMemo,
  deriveSolanaReference,
} from "./solana-binding";
import {
  PRICE_QUOTED_MAX_OFFSET_STEPS,
  RECENTLY_EXPIRED_WINDOW_MS,
  STABLECOIN_START_WINDOW,
  UNIQUE_AMOUNT_MAX_ATTEMPTS,
  formatUnitsFixed,
  isUniqueAmountViolation,
  needsUniqueAmount,
  paymentMatchAmounts,
  pickUniqueOffset,
  stablecoinOffsetPlan,
  type OffsetPlan,
} from "./unique-amounts";

export type CheckoutPausedCode =
  | "CHECKOUT_PAUSED"
  | "CHAIN_PAUSED"
  | "COIN_PAUSED"
  | "PRICE_UNAVAILABLE";

/** Invoices cannot be made right now for a reason on the platform's side (HTTP 503). */
export class CheckoutPausedError extends Error {
  public readonly statusCode = 503;
  public readonly code: CheckoutPausedCode;

  constructor(message: string, code: CheckoutPausedCode = "CHECKOUT_PAUSED") {
    super(message);
    this.name = "CheckoutPausedError";
    this.code = code;
  }
}

export type InvoiceLimitCode =
  | "AMOUNT_BELOW_RAIL_MINIMUM"
  | "AMOUNT_ABOVE_RAIL_MAXIMUM"
  | "AMOUNT_OUTSIDE_RAIL_LIMITS";

/** The amount is outside what a network and coin accepts (HTTP 400). */
export class InvoiceLimitError extends Error {
  public readonly statusCode = 400;
  public readonly code: InvoiceLimitCode;

  constructor(message: string, code: InvoiceLimitCode) {
    super(message);
    this.name = "InvoiceLimitError";
    this.code = code;
  }
}

/** Machine-readable codes the API sends with a refusal (`code` in the JSON body). */
const PUBLIC_ERROR_CODES = new Set<string>([
  "AMOUNT_BELOW_RAIL_MINIMUM",
  "AMOUNT_ABOVE_RAIL_MAXIMUM",
  "AMOUNT_OUTSIDE_RAIL_LIMITS",
  "AMOUNT_BELOW_COIN_MINIMUM",
  "FEE_BALANCE_DUE",
]);

/** A database or network failure: its message describes the server, not the request. */
function isInternalFailure(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const e = err as Record<string, unknown>;
  if (typeof e.syscall === "string" || typeof e.errno === "number") return true;
  return (
    typeof e.severity === "string" &&
    typeof e.code === "string" &&
    /^[0-9A-Z]{5}$/.test(e.code)
  );
}

/**
 * How the API answers an error from creating an invoice or acting on one:
 * 503 with a code when invoices are paused, 400 with the reason (and a code
 * where there is one) for a refusal, 500 without detail for a server failure.
 */
export function invoiceErrorResponse(
  err: unknown,
  fallbackMessage: string
): { status: number; body: { error: string; code?: string } } {
  if (err instanceof CheckoutPausedError) {
    return { status: 503, body: { error: err.message, code: err.code } };
  }
  if (isInternalFailure(err)) {
    console.error(
      "[Payvify invoices] Internal failure:",
      err instanceof Error ? err.message : String(err)
    );
    return {
      status: 500,
      body: { error: "The invoice could not be processed right now. Try again in a moment." },
    };
  }
  const message = err instanceof Error && err.message ? err.message : fallbackMessage;
  const code =
    err && typeof err === "object" && typeof (err as { code?: unknown }).code === "string"
      ? (err as { code: string }).code
      : "";
  return {
    status: 400,
    body: PUBLIC_ERROR_CODES.has(code) ? { error: message, code } : { error: message },
  };
}

/** Metadata is stored as JSON; larger objects are refused, never cut. */
export const METADATA_MAX_CHARS = 4000;
export const METADATA_TOO_LARGE_MESSAGE = `metadata is larger than ${METADATA_MAX_CHARS} characters`;

function metadataJsonLength(value: unknown): number {
  try {
    return (JSON.stringify(value) ?? "").length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export const BaseCreateInvoiceSchema = z.object({
  amount: z
    .number({ error: "amount must be a number" })
    .min(0, "Amount cannot be negative")
    .max(10000000, "Maximum single invoice amount exceeded")
    .default(0),
  allow_open_amount: z.boolean().optional(),
  description: z.string().max(240).optional().or(z.literal("")),
  /**
   * With `network`, fixes how the invoice is paid. Leave either out and the
   * customer chooses at checkout, within what is given.
   */
  currency: z.enum(["USDC", "USDT", "EURC", "SOL", "BTC", "ETH", "POL", "BNB", "LTC", "DOGE", "TRX"]).optional(),
  /**
   * The currency `amount` is expressed in. USD unless stated. With EUR and
   * EURC the payer sends exactly that many euros; in every other combination the
   * amount is converted at the live EUR/USD rate when the invoice is created.
   */
  amount_currency: z.enum(["USD", "EUR"]).optional(),
  network: z
    .enum([
      "base",
      "polygon",
      "arbitrum",
      "bsc",
      "base_sepolia",
      "solana",
      "bitcoin",
      "litecoin",
      "dogecoin",
      "tron",
    ])
    .optional(),
  order_id: z.string().min(1).max(128),
  callback_url: optionalCallbackUrl(),
  success_url: z
    .string()
    .url()
    .refine(
      (u) => u.startsWith("http://") || u.startsWith("https://"),
      "success_url must use http or https protocol"
    )
    .optional()
    .or(z.literal("")),
  settlement_mode: z.enum(["auto", "router_split", "direct_p2p"]).optional(),
  metadata: z
    .record(z.string(), z.unknown())
    .refine((value) => metadataJsonLength(value) <= METADATA_MAX_CHARS, METADATA_TOO_LARGE_MESSAGE)
    .optional(),
});

export const CreateInvoiceSchema = BaseCreateInvoiceSchema.superRefine(
  (val, ctx) => {
    if (!val.allow_open_amount && val.amount < 0.1) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["amount"],
        message:
          "Invoice amount is below minimum threshold (unless allow_open_amount is enabled)",
      });
    }
    const netCfg = val.network ? ALL_SUPPORTED_NETWORKS[val.network] : null;
    if (netCfg && val.currency && !netCfg.supportedCurrencies.includes(val.currency)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["currency"],
        message: `${val.currency} is not supported on ${netCfg.name}. Supported: ${netCfg.supportedCurrencies.join(", ")}.`,
      });
    }
  }
);

export type CreateInvoiceInput = z.infer<typeof CreateInvoiceSchema>;

/** Metadata as stored. Server callers skip the schema, so the size is checked here too. */
function serializeMetadata(metadata: Record<string, unknown> | undefined): string | null {
  if (!metadata) return null;
  const json = JSON.stringify(metadata);
  if (json.length > METADATA_MAX_CHARS) throw new Error(METADATA_TOO_LARGE_MESSAGE);
  return json;
}

const roundCents = (value: number): number => Math.round(value * 100) / 100;

function appBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/$/, "");
}

/** "$10.00", "$50,000.00". */
export function formatUsdLimit(value: number): string {
  return `$${value.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/** What a payer or merchant is told when a single coin is switched off by the operator. */
export function coinPausedMessage(currency: string, networkName: string): string {
  return `${currency} on ${networkName} is paused by the platform. Choose another coin.`;
}

/**
 * The refusal for an amount outside a rail's range (the stricter of the global
 * limits and the rail's own), or null when the amount fits. Pure.
 */
export function railLimitViolation(params: {
  amountUsd: number;
  minUsd: number;
  maxUsd: number;
  currency: string;
  networkName: string;
}): InvoiceLimitError | null {
  if (params.amountUsd < params.minUsd) {
    return new InvoiceLimitError(
      `This amount is below the ${formatUsdLimit(params.minUsd)} minimum for ${params.currency} on ${params.networkName}.`,
      "AMOUNT_BELOW_RAIL_MINIMUM"
    );
  }
  if (params.amountUsd > params.maxUsd) {
    return new InvoiceLimitError(
      `This amount is above the ${formatUsdLimit(params.maxUsd)} maximum for ${params.currency} on ${params.networkName}.`,
      "AMOUNT_ABOVE_RAIL_MAXIMUM"
    );
  }
  return null;
}

/**
 * The refusal when an amount fits none of the networks and coins on offer: the
 * rail's own message when there is one rail, otherwise a summary. Pure.
 */
export function noRailFitsAmount(violations: InvoiceLimitError[]): InvoiceLimitError {
  if (violations.length === 1) return violations[0];
  if (violations.length > 0 && violations.every((v) => v.code === "AMOUNT_BELOW_RAIL_MINIMUM")) {
    return new InvoiceLimitError(
      "This amount is below the minimum of every network and coin this store can be paid with.",
      "AMOUNT_BELOW_RAIL_MINIMUM"
    );
  }
  if (violations.length > 0 && violations.every((v) => v.code === "AMOUNT_ABOVE_RAIL_MAXIMUM")) {
    return new InvoiceLimitError(
      "This amount is above the maximum of every network and coin this store can be paid with.",
      "AMOUNT_ABOVE_RAIL_MAXIMUM"
    );
  }
  return new InvoiceLimitError(
    "This amount is outside the limits of every network and coin this store can be paid with.",
    "AMOUNT_OUTSIDE_RAIL_LIMITS"
  );
}

function railLimitViolationInConfig(
  runtime: ResolvedRuntimeConfig,
  network: NetworkKey,
  currency: SupportedCurrency,
  amountUsd: number
): InvoiceLimitError | null {
  const { minUsd, maxUsd } = railLimitsInConfig(runtime, network, currency);
  return railLimitViolation({
    amountUsd,
    minUsd,
    maxUsd,
    currency,
    networkName: ALL_SUPPORTED_NETWORKS[network].name,
  });
}

/** Refuses a network or a coin the operator switched off (HTTP 503). */
function assertRailOpen(
  runtime: ResolvedRuntimeConfig,
  network: NetworkKey,
  currency: SupportedCurrency,
  chainPausedMessage: string
): void {
  if (!runtime.chainEnabled[network]) {
    throw new CheckoutPausedError(chainPausedMessage, "CHAIN_PAUSED");
  }
  if (!isRailEnabledInConfig(runtime, network, currency)) {
    throw new CheckoutPausedError(
      coinPausedMessage(currency, ALL_SUPPORTED_NETWORKS[network].name),
      "COIN_PAUSED"
    );
  }
}

/**
 * Whether the fee-balance limit pauses this rail for the account: the same
 * rule as assertFeeBalanceAllowsRail (fee-ledger-store.ts), for a balance that
 * has already been read. Pure.
 */
export function isRailPausedByFeeBalance(params: {
  blocked: boolean;
  network: string;
  family: "evm" | "solana" | "bitcoin" | "tron";
  resolvedMode: "router_split" | "direct_p2p";
  platformFeePercent: number;
  merchantWallet: string;
  treasuryWallet: string;
}): boolean {
  if (!params.blocked) return false;
  if (
    !isFeeUncollectableRail({
      network: params.network,
      family: params.family,
      resolvedMode: params.resolvedMode,
    })
  ) {
    return false;
  }
  return (
    owedFeePercentIfUncollected({
      kind: "payment",
      platformFeePercent: params.platformFeePercent,
      merchantIsTreasury: isSameWallet(
        params.network,
        params.merchantWallet,
        params.treasuryWallet
      ),
    }) > 0
  );
}

function getMerchantWalletForNetwork(
  merchant: MerchantRow,
  network: NetworkKey
): string {
  switch (network) {
    case "base":
      return merchant.wallet_base;
    case "polygon":
      return merchant.wallet_polygon;
    case "arbitrum":
      return merchant.wallet_arbitrum;
    case "bsc":
      return merchant.wallet_bsc;
    case "base_sepolia":
      return merchant.wallet_base_sepolia;
    case "solana":
      return merchant.solana_payout_address || "";
    case "bitcoin":
      return merchant.bitcoin_payout_address || "";
    case "litecoin":
      return merchant.litecoin_payout_address || "";
    case "dogecoin":
      return merchant.dogecoin_payout_address || "";
    case "tron":
      return merchant.tron_payout_address || "";
  }
}

export function isConfiguredNonPlaceholderEvmTreasury(
  address: string | null | undefined
): boolean {
  const clean = (address || "").trim();
  return (
    isValidEvmAddress(clean) &&
    clean.toLowerCase() !== SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase()
  );
}

/**
 * The platform's own address on a network, "" when none is set, it is not a
 * valid address for that network, or it is still the seed placeholder.
 */
function platformTreasuryFromRuntime(
  runtime: ResolvedRuntimeConfig,
  network: NetworkKey
): string {
  switch (network) {
    case "solana": {
      const value = (runtime.treasuries.solana || "").trim();
      return isValidSolanaAddress(value) ? value : "";
    }
    case "bitcoin": {
      const value = (runtime.treasuries.bitcoin || "").trim();
      return isValidBitcoinAddress(value) ? value : "";
    }
    case "litecoin":
    case "dogecoin": {
      const value = (runtime.treasuries[network] || "").trim();
      return isValidUtxoAddress(network, value) ? value : "";
    }
    case "tron": {
      const value = (runtime.treasuries.tron || "").trim();
      return isValidTronAddress(value) ? value : "";
    }
    default: {
      const raw = runtime.treasuries[network as EvmNetworkKey];
      return isConfiguredNonPlaceholderEvmTreasury(raw) ? normalizeAddress(raw) : "";
    }
  }
}

export async function getPlatformChainConfig(network: NetworkKey) {
  const runtime = await getRuntimeConfig();
  const feePercent = runtime.effectiveFeePercent;

  // Litecoin, Dogecoin and TRON are paid straight to the merchant with no
  // on-chain split: the fee goes on the merchant's fee balance (fee-ledger.ts).
  // Their platform address receives fee-balance payments (TRON) and tells the
  // platform's own store, which owes no fee, apart.
  if (getChainFamily(network) !== "evm") {
    return {
      feePercent,
      treasuryWallet: platformTreasuryFromRuntime(runtime, network),
      routerAddress: "",
    };
  }

  const evmKey = network as EvmNetworkKey;
  const routerAddress = runtime.routers[evmKey].trim();

  // On EVM the fee is taken by the router contract, at the rate stored in the
  // contract. The admin setting cannot change that, so an invoice that will
  // settle through the router is priced with the contract's own rate. If the
  // contract cannot be read, the configured rate is used as before.
  let evmFeePercent = feePercent;
  if (feePercent > 0 && isValidEvmAddress(routerAddress)) {
    const onChainFeePercent = await getRouterOnChainFeePercent(
      evmKey,
      routerAddress
    );
    if (onChainFeePercent !== null) {
      evmFeePercent = onChainFeePercent;
    }
  }

  return {
    feePercent: evmFeePercent,
    treasuryWallet: platformTreasuryFromRuntime(runtime, network),
    routerAddress,
  };
}

function formatCleanDecimal(val: number): string {
  return val.toFixed(6).replace(/0+$/, "").replace(/\.$/, "") || "0";
}

function evaluateActiveTreasurySplit(params: {
  networkKey: NetworkKey;
  resolvedMode: "router_split" | "direct_p2p";
  feePercent: number;
  payAmountUnits: string;
  merchantWallet: string;
  treasuryWallet: string;
  routerAddress: string | null;
  btcFeeMode: "direct_merchant_verified" | "atomic_multi_output";
  currency?: SupportedCurrency;
  /** Whether the Solana treasury account already holds the rent-exempt minimum. */
  solanaTreasuryFunded?: boolean;
}): boolean {
  if (params.resolvedMode !== "router_split" || params.feePercent <= 0) {
    return false;
  }

  const family = getChainFamily(params.networkKey);
  if (family === "evm") {
    return (
      Boolean(params.routerAddress && isValidEvmAddress(params.routerAddress)) &&
      isConfiguredNonPlaceholderEvmTreasury(params.treasuryWallet) &&
      normalizeAddress(params.treasuryWallet) !==
        normalizeAddress(params.merchantWallet)
    );
  }

  if (family === "solana") {
    const cleanTreas = (params.treasuryWallet || "").trim();
    if (
      !isValidSolanaAddress(cleanTreas) ||
      cleanTreas === params.merchantWallet.trim()
    ) {
      return false;
    }
    if (params.currency === "SOL") {
      // Solana rejects a transfer that leaves the recipient with less than the
      // rent-exempt minimum, and it rejects the whole transaction with it. A
      // small fee sent to a treasury account that holds nothing would therefore
      // make the invoice impossible to pay. Such an invoice is priced without a
      // split; the fee is recorded as owed instead (see fee-ledger.ts).
      const { feeUnits } = computeAtomicSplitUnits(
        BigInt(params.payAmountUnits || "0"),
        params.feePercent
      );
      return (
        feeUnits >= SOLANA_RENT_EXEMPT_MIN_LAMPORTS ||
        params.solanaTreasuryFunded === true
      );
    }
    return true;
  }

  // Only Bitcoin has a split-output mode; Litecoin, Dogecoin and TRON always
  // pay the merchant directly.
  if (params.networkKey !== "bitcoin") return false;

  const cleanBtcTreas = (params.treasuryWallet || "").trim();
  if (
    params.btcFeeMode !== "atomic_multi_output" ||
    !isValidBitcoinAddress(cleanBtcTreas) ||
    normalizeAddressForAml(cleanBtcTreas, "bitcoin") ===
      normalizeAddressForAml(params.merchantWallet, "bitcoin")
  ) {
    return false;
  }

  const totalUnits = BigInt(params.payAmountUnits || "0");
  const { feeUnits } = computeAtomicSplitUnits(totalUnits, params.feePercent);
  return feeUnits >= BITCOIN_DUST_LIMIT_SATS;
}

interface LockedAmounts {
  effectiveMode: "router_split" | "direct_p2p";
  effectiveFeePercent: number;
  /** Steps added to make the amount unique (0 when none was needed). */
  microOffset: number;
  payAmount: string;
  payAmountUnits: string;
  feeAmountUsd: string;
  merchantAmountUsd: string;
  /** True when the amount was made unique; the open-amount index then guards it. */
  uniqueAmount: boolean;
}

const AMOUNT_BUSY_MESSAGE =
  "Too many open invoices ask for this amount on this payout address right now. Try again in a few minutes, or change the amount or the coin.";

async function computeLockedAmountsForChain(params: {
  networkKey: NetworkKey;
  currency: SupportedCurrency;
  decimals: number;
  baseAmountUsd: number;
  /**
   * What the payer sends, in the stablecoin's own currency: the same as the
   * USD amount for USDC and USDT, the euro amount for EURC.
   */
  pegAmount?: number;
  feePercent: number;
  resolvedMode: "router_split" | "direct_p2p";
  merchantWallet: string;
  treasuryWallet: string;
  routerAddress: string | null;
  btcFeeMode: "direct_merchant_verified" | "atomic_multi_output";
  /** The invoice's kind: a fee-balance payment pays the platform's shared address. */
  kind: "payment" | "fee_settlement";
  /** Amounts an earlier attempt lost to a concurrent invoice. */
  excludeUnits?: ReadonlySet<string>;
  /** The invoice being priced, when it exists already: its own amount does not count. */
  invoiceId?: string | null;
}): Promise<LockedAmounts> {
  let payAmount = "0.00";
  let payAmountUnits = "0";
  // How the amount can be moved to make it unique, and how it is then shown.
  let offsetPlan: OffsetPlan | null = null;
  let formatUnique: ((units: bigint) => string) | null = null;
  const priceQuoted = isPriceQuotedCurrency(params.currency);

  if (isPriceQuotedCurrency(params.currency)) {
    // No live price means no invoice: the amount is never guessed. An amount
    // below the coin's minimum is refused (CoinAmountTooSmallError), never
    // rounded up.
    let converted: Awaited<ReturnType<typeof convertUsdToNativeAssetUnits>>;
    try {
      converted = await convertUsdToNativeAssetUnits({
        usdAmount: params.baseAmountUsd,
        currency: params.currency,
      });
    } catch (err) {
      if (err instanceof PriceFeedUnavailableError) {
        throw new CheckoutPausedError(err.message, "PRICE_UNAVAILABLE");
      }
      throw err;
    }
    payAmount = converted.payAmountFormatted;
    payAmountUnits = converted.payAmountUnits.toString();
    offsetPlan = {
      baseUnits: converted.payAmountUnits,
      stepUnits: quoteStepUnits(params.currency),
      maxSteps: PRICE_QUOTED_MAX_OFFSET_STEPS,
      startStep: 1,
    };
    formatUnique = (units) => fromTokenSmallestUnits(units, params.decimals);
  } else {
    // A stablecoin, in cents of its own currency. A transfer found by its
    // amount gets four decimals below, once the settlement is known.
    payAmount = (params.pegAmount ?? params.baseAmountUsd).toFixed(2);
    payAmountUnits = toTokenSmallestUnits(
      payAmount,
      params.decimals
    ).toString();
  }

  // Only asked when it can change the answer: a SOL invoice whose fee is
  // smaller than the rent-exempt minimum.
  let solanaTreasuryFunded = false;
  if (
    params.currency === "SOL" &&
    params.resolvedMode === "router_split" &&
    params.feePercent > 0
  ) {
    const { feeUnits } = computeAtomicSplitUnits(
      BigInt(payAmountUnits || "0"),
      params.feePercent
    );
    if (feeUnits < SOLANA_RENT_EXEMPT_MIN_LAMPORTS) {
      solanaTreasuryFunded = await isSolanaAccountRentExempt(
        params.treasuryWallet
      );
    }
  }

  const splitActive = evaluateActiveTreasurySplit({
    networkKey: params.networkKey,
    resolvedMode: params.resolvedMode,
    feePercent: params.feePercent,
    currency: params.currency,
    solanaTreasuryFunded,
    payAmountUnits,
    merchantWallet: params.merchantWallet,
    treasuryWallet: params.treasuryWallet,
    routerAddress: params.routerAddress,
    btcFeeMode: params.btcFeeMode,
  });

  const effectiveMode: "router_split" | "direct_p2p" = splitActive
    ? "router_split"
    : "direct_p2p";
  const effectiveFeePercent = splitActive ? params.feePercent : 0;

  // A payment to a static address that is found by its amount: no other open
  // invoice may ask for the same one (see unique-amounts.ts).
  const matchedByAmount = needsUniqueAmount({
    network: params.networkKey,
    settlementMode: effectiveMode,
    kind: params.kind,
  });
  if (matchedByAmount && !priceQuoted) {
    // A stablecoin transfer: four decimals, moved by +0.0001 to +0.9998.
    offsetPlan = stablecoinOffsetPlan({
      pegAmount: params.pegAmount ?? params.baseAmountUsd,
      decimals: params.decimals,
      startStep: randomInt(STABLECOIN_START_WINDOW.min, STABLECOIN_START_WINDOW.max + 1),
    });
    payAmountUnits = offsetPlan.baseUnits.toString();
    payAmount = formatUnitsFixed(offsetPlan.baseUnits, params.decimals, 4);
    formatUnique = (units) => formatUnitsFixed(units, params.decimals, 4);
  }

  let microOffset = 0;
  let uniqueAmount = false;
  if (offsetPlan && formatUnique && matchedByAmount) {
    // Every amount a payment can be recognised by: for a Bitcoin split
    // invoice, the store's share beside the fee output as well.
    const matchAmountsAt = (
      units: bigint,
      settlementMode: string,
      feePercent: number
    ): bigint[] =>
      paymentMatchAmounts({
        network: params.networkKey,
        settlementMode: settlementMode === "router_split" ? "router_split" : "direct_p2p",
        feePercent,
        units,
      });
    const inUse = await listPayAmountUnitsInUse({
      network: params.networkKey,
      merchantWallet: params.merchantWallet,
      currency: params.currency,
      recentlyExpiredSinceIso: new Date(Date.now() - RECENTLY_EXPIRED_WINDOW_MS).toISOString(),
      excludeInvoiceId: params.invoiceId ?? null,
      matchAmounts: (row) => {
        let units: bigint;
        try {
          units = BigInt(row.pay_amount_units);
        } catch {
          return [row.pay_amount_units];
        }
        return matchAmountsAt(units, row.settlement_mode, row.fee_percent).map(String);
      },
    });
    const taken = new Set<string>(inUse.open);
    for (const units of params.excludeUnits ?? []) taken.add(units);
    const choice = pickUniqueOffset(
      {
        ...offsetPlan,
        matchAmounts: (units) => matchAmountsAt(units, effectiveMode, effectiveFeePercent),
      },
      taken,
      inUse.recentlyExpired
    );
    if (!choice) {
      throw new Error(AMOUNT_BUSY_MESSAGE);
    }
    microOffset = choice.step;
    payAmountUnits = choice.units.toString();
    payAmount = formatUnique(choice.units);
    uniqueAmount = true;
  }

  const feeVal = splitActive
    ? (params.baseAmountUsd * effectiveFeePercent) / 100
    : 0;
  const merchVal = params.baseAmountUsd - feeVal;

  return {
    effectiveMode,
    effectiveFeePercent,
    microOffset,
    payAmount,
    payAmountUnits,
    feeAmountUsd: splitActive ? formatCleanDecimal(feeVal) : "0.00",
    merchantAmountUsd: formatCleanDecimal(merchVal),
    uniqueAmount,
  };
}

/**
 * The fee-balance limit for the settlement an invoice was priced with. Pricing
 * can drop a split for the amount (Solana's rent-exempt minimum, Bitcoin's
 * dust limit), and a payment without the split carries no fee on-chain: the
 * limit then applies as for any direct payment, although the rail itself
 * would take the fee. Nothing to check when the settlement is unchanged; the
 * rail's own check (resolveRailSettlement) has run.
 */
async function assertFeeBalanceAllowsPricedRail(params: {
  userId: string;
  network: NetworkKey;
  /** The settlement before pricing, which the rail's check used. */
  railMode: "router_split" | "direct_p2p";
  locked: LockedAmounts | null;
  runtime: ResolvedRuntimeConfig;
  merchantWallet: string;
  treasuryWallet: string;
}): Promise<void> {
  if (!params.locked || params.locked.effectiveMode === params.railMode) return;
  await assertFeeBalanceAllowsRail({
    userId: params.userId,
    network: params.network,
    family: getChainFamily(params.network),
    resolvedMode: params.locked.effectiveMode,
    platformFeePercent: params.runtime.effectiveFeePercent,
    merchantWallet: params.merchantWallet,
    treasuryWallet: params.treasuryWallet,
  });
}

/**
 * Runs a fee-balance check on one of the checkout's own actions (the payer
 * choosing the coin or entering the amount), which anyone with the invoice
 * link can call. A refusal keeps its FEE_BALANCE_DUE code, but its message
 * becomes the payer's (feeBalanceDuePayerMessage): the store's own message
 * names its balance and the limit Payvify set for the account.
 */
async function checkFeeBalanceForPayer<T>(
  canChooseAnotherCoin: boolean,
  check: () => Promise<T>
): Promise<T> {
  try {
    return await check();
  } catch (err) {
    if (err instanceof FeeBalanceDueError) {
      throw new FeeBalanceDueError(feeBalanceDuePayerMessage({ canChooseAnotherCoin }));
    }
    throw err;
  }
}

/**
 * Prices an invoice and writes it, retrying with the next free amount when a
 * concurrent invoice took the chosen one first (the unique index refuses the
 * write). `compute` returns null when there is nothing to price yet (an open
 * amount), in which case `write` runs once.
 */
async function writeWithUniqueAmount<T>(
  compute: (excludeUnits: ReadonlySet<string>) => Promise<LockedAmounts | null>,
  write: (locked: LockedAmounts | null) => Promise<T>
): Promise<{ locked: LockedAmounts | null; result: T }> {
  const excluded = new Set<string>();
  for (let attempt = 1; ; attempt++) {
    const locked = await compute(excluded);
    try {
      return { locked, result: await write(locked) };
    } catch (err) {
      if (!locked?.uniqueAmount || !isUniqueAmountViolation(err)) throw err;
      if (attempt >= UNIQUE_AMOUNT_MAX_ATTEMPTS) throw new Error(AMOUNT_BUSY_MESSAGE);
      excluded.add(locked.payAmountUnits);
    }
  }
}

async function getEurUsdRateOrPause(): Promise<number> {
  try {
    return await getEurUsdRate();
  } catch (err) {
    if (err instanceof PriceFeedUnavailableError) {
      throw new CheckoutPausedError(err.message, "PRICE_UNAVAILABLE");
    }
    throw err;
  }
}

/**
 * Turns the amount a merchant asked for into the two figures an invoice needs:
 * its value in USD (used for limits, fees and reporting) and, for a stablecoin,
 * the amount in that coin's own currency that the payer will send.
 *
 * An amount stated in euros and paid in EURC is charged exactly; every other
 * mix of currencies is converted once, here, at the rate passed in.
 */
export function resolveInvoiceAmounts(params: {
  currency: string;
  amount: number;
  amountCurrency: "USD" | "EUR";
  /** USD per euro. Required when the amount is in EUR or the coin is EURC. */
  eurUsdRate: number | null;
}): { baseAmountUsd: number; pegAmount: number } {
  const amount = Number(params.amount) || 0;
  const peg = getStablecoinPeg(params.currency);
  const needsRate = params.amountCurrency === "EUR" || peg === "EUR";
  const rate = params.eurUsdRate;
  if (needsRate && !(typeof rate === "number" && rate > 0)) {
    throw new Error("A EUR/USD rate is required for this invoice.");
  }

  const baseAmountUsd =
    params.amountCurrency === "EUR"
      ? roundCents(amount * (rate as number))
      : roundCents(amount);

  let pegAmount = baseAmountUsd;
  if (peg === "EUR") {
    pegAmount =
      params.amountCurrency === "EUR"
        ? roundCents(amount)
        : roundCents(baseAmountUsd / (rate as number));
  }
  return { baseAmountUsd, pegAmount };
}

interface RailSettlement {
  family: "evm" | "solana" | "bitcoin" | "tron";
  merchantWallet: string;
  feePercent: number;
  resolvedMode: "router_split" | "direct_p2p";
  normalizedTreasury: string;
  normalizedRouter: string | null;
  /** The platform's address on this network ("" when none), as the fee gate sees it. */
  platformTreasury: string;
}

/**
 * The networks and coins a merchant's fee balance can be paid with, in the
 * order they are shown. Each is a plain transfer into the platform's address
 * on that network, so the network needs a valid platform address.
 */
export const FEE_SETTLEMENT_RAILS: ReadonlyArray<{
  network: NetworkKey;
  currencies: readonly SupportedCurrency[];
}> = [
  { network: "base", currencies: ["USDC", "USDT"] },
  { network: "polygon", currencies: ["USDC", "USDT"] },
  { network: "arbitrum", currencies: ["USDC", "USDT"] },
  { network: "bsc", currencies: ["USDC", "USDT"] },
  { network: "solana", currencies: ["USDC", "USDT"] },
  { network: "tron", currencies: ["USDT"] },
];

const FEE_SETTLEMENT_COINS_MESSAGE =
  "The fee balance is paid in USDC or USDT on Base, Polygon, Arbitrum, BNB Smart Chain or Solana, or in USDT on TRON.";

/**
 * Where a payment on this network and coin goes, and whether the platform fee
 * can be taken on-chain: the store's payout address, the settlement mode, the
 * treasury and the router. Throws when the store cannot be paid this way.
 * Used for invoices with a fixed network and for the customer's choice at
 * checkout, so both follow the same rules.
 */
async function resolveRailSettlement(params: {
  merchant: MerchantRow;
  networkKey: NetworkKey;
  currency: SupportedCurrency;
  netConfig: UnifiedNetworkConfig;
  assetConfig: MultiChainAssetConfig;
  runtime: ResolvedRuntimeConfig;
  requestedSettlementMode?: "auto" | "router_split" | "direct_p2p";
  isFeeSettlement: boolean;
  /** Set when the caller applies the fee-balance rule itself (offers). */
  skipFeeGate?: boolean;
}): Promise<RailSettlement> {
  const { merchant, networkKey, currency, netConfig, assetConfig, runtime, isFeeSettlement } = params;

  if (netConfig.isTestnet && !isTestnetEnabled()) {
    throw new Error("Testnet invoices are disabled in current configuration.");
  }

  // A fee payment goes straight into the platform's address on that network.
  let feeSettlementTreasury = "";
  if (isFeeSettlement) {
    const allowed = FEE_SETTLEMENT_RAILS.find((r) => r.network === networkKey);
    if (!allowed || !allowed.currencies.includes(currency)) {
      throw new Error(FEE_SETTLEMENT_COINS_MESSAGE);
    }
    feeSettlementTreasury = platformTreasuryFromRuntime(runtime, networkKey);
    if (!feeSettlementTreasury) {
      throw new Error(
        `Fee payments are not available on ${netConfig.name} right now. Choose another network.`
      );
    }
  }

  const merchantWalletRaw = (
    isFeeSettlement
      ? feeSettlementTreasury
      : getMerchantWalletForNetwork(merchant, networkKey)
  ).trim();
  let merchantWallet = merchantWalletRaw;

  if (networkKey === "solana") {
    if (!isValidSolanaAddress(merchantWalletRaw)) {
      throw new Error(
        "Merchant store does not have a valid Solana Payout Address (Base58) configured yet. Add your Solana address in Store Settings."
      );
    }
  } else if (networkKey === "bitcoin") {
    if (!isValidBitcoinAddress(merchantWalletRaw)) {
      throw new Error(
        "Merchant store does not have a valid Bitcoin Payout Address (bc1q / bc1p / 1 / 3) configured yet. Add your Bitcoin address in Store Settings."
      );
    }
  } else if (networkKey === "litecoin" || networkKey === "dogecoin") {
    if (!isValidUtxoAddress(networkKey, merchantWalletRaw)) {
      throw new Error(
        `Merchant store does not have a valid ${netConfig.shortName} payout address configured yet. Add it in Store Settings.`
      );
    }
  } else if (networkKey === "tron") {
    if (!isValidTronAddress(merchantWalletRaw)) {
      throw new Error(
        "Merchant store does not have a valid TRON payout address (T...) configured yet. Add it in Store Settings."
      );
    }
  } else {
    if (!isValidEvmAddress(merchantWalletRaw)) {
      throw new Error(
        `Merchant store does not have a valid payout wallet configured for ${netConfig.name}.`
      );
    }
    merchantWallet = normalizeAddress(merchantWalletRaw);
  }

  const { feePercent, treasuryWallet, routerAddress } =
    await getPlatformChainConfig(networkKey);

  const family = getChainFamily(networkKey);
  let resolvedMode: "router_split" | "direct_p2p" = "direct_p2p";
  let normalizedTreasury = "";
  let normalizedRouter: string | null = null;

  if (family === "evm") {
    const hasValidRouter = isValidEvmAddress(routerAddress);
    const hasValidTreasury =
      isConfiguredNonPlaceholderEvmTreasury(treasuryWallet) &&
      normalizeAddress(treasuryWallet) !== merchantWallet;
    // The router only moves tokens on its whitelist. USDC and USDT are put
    // there when a router is deployed; any other token has to be confirmed on
    // the contract, or the payer's transaction would revert.
    const tokenOnRouterWhitelist =
      isNativeEvmAsset(assetConfig.address)
        ? false
        : currency === "USDC" || currency === "USDT"
        ? true
        : hasValidRouter &&
          (await isTokenWhitelistedOnRouter(
            networkKey as EvmNetworkKey,
            routerAddress,
            assetConfig.address
          )) === true;
    const canSplitOnEvm =
      hasValidRouter &&
      hasValidTreasury &&
      feePercent > 0 &&
      tokenOnRouterWhitelist;
    const requestedMode =
      params.requestedSettlementMode || merchant.default_settlement_mode || "auto";

    // Skipping the router means skipping the on-chain fee, so it is the
    // operator's decision per store, not a setting the merchant controls.
    const mayRequestDirect =
      Number(merchant.allow_direct_settlement ?? 0) === 1;
    if (requestedMode === "direct_p2p" && mayRequestDirect) {
      resolvedMode = "direct_p2p";
    } else {
      resolvedMode = canSplitOnEvm ? "router_split" : "direct_p2p";
    }

    normalizedTreasury =
      resolvedMode === "router_split" ? normalizeAddress(treasuryWallet) : "";
    normalizedRouter =
      resolvedMode === "router_split" ? normalizeAddress(routerAddress) : null;
  } else if (family === "solana") {
    const hasSolTreasury =
      isValidSolanaAddress(treasuryWallet) &&
      treasuryWallet.trim() !== merchantWallet &&
      feePercent > 0;
    resolvedMode = hasSolTreasury ? "router_split" : "direct_p2p";
    normalizedTreasury = hasSolTreasury ? treasuryWallet.trim() : "";
  } else if (networkKey === "bitcoin") {
    // The split-output mode: one transaction pays the merchant and the
    // treasury. Only when the operator chose it and a distinct, valid Bitcoin
    // treasury is set.
    const hasBtcTreasury =
      runtime.btcFeeMode === "atomic_multi_output" &&
      isValidBitcoinAddress(treasuryWallet) &&
      normalizeAddressForAml(treasuryWallet, "bitcoin") !==
        normalizeAddressForAml(merchantWallet, "bitcoin") &&
      feePercent > 0;
    resolvedMode = hasBtcTreasury ? "router_split" : "direct_p2p";
    normalizedTreasury = hasBtcTreasury ? treasuryWallet.trim() : "";
  } else {
    // Litecoin, Dogecoin and TRON: always straight to the merchant. An ordinary
    // wallet cannot split such a payment, so the fee goes on the fee balance.
    resolvedMode = "direct_p2p";
    normalizedTreasury = "";
  }

  if (!isFeeSettlement && !params.skipFeeGate) {
    await assertFeeBalanceAllowsRail({
      userId: merchant.user_id,
      network: networkKey,
      family,
      resolvedMode,
      platformFeePercent: runtime.effectiveFeePercent,
      merchantWallet,
      treasuryWallet,
    });
  }

  return {
    family,
    merchantWallet,
    feePercent,
    resolvedMode,
    normalizedTreasury,
    normalizedRouter,
    platformTreasury: treasuryWallet,
  };
}

/**
 * The networks and coins a fee balance can be paid with right now: networks
 * that are on, have a valid platform address (never the seed placeholder),
 * and coins that are not switched off.
 */
export async function listFeeSettlementOptions(): Promise<
  Array<{ network: NetworkKey; network_name: string; currencies: SupportedCurrency[] }>
> {
  const runtime = await getRuntimeConfig();
  const options: Array<{
    network: NetworkKey;
    network_name: string;
    currencies: SupportedCurrency[];
  }> = [];
  for (const { network, currencies } of FEE_SETTLEMENT_RAILS) {
    if (!runtime.chainEnabled[network]) continue;
    if (!platformTreasuryFromRuntime(runtime, network)) continue;
    const open = currencies.filter((currency) => isRailEnabledInConfig(runtime, network, currency));
    if (open.length === 0) continue;
    options.push({
      network,
      network_name: ALL_SUPPORTED_NETWORKS[network].name,
      currencies: [...open],
    });
  }
  return options;
}

// ---------------------------------------------------------------------------
// One invoice per open order (API v1 and dashboard)
// ---------------------------------------------------------------------------

/**
 * What makes a request the same as an open invoice of the store: the whole
 * request, as it would be stored. Two shops that share one API key send their
 * own callback and return URLs, descriptions and metadata for the same order
 * number, so they never get each other's invoice; a retry of one request
 * matches on every field.
 */
interface OrderInvoiceMatch {
  merchantId: string;
  orderId: string;
  customerRail: boolean;
  /** The network (fixed invoice) or the network filter (customer's choice). */
  network: string | null;
  /** The coin (fixed invoice) or the coin filter (customer's choice). */
  currency: string | null;
  amountCurrency: "USD" | "EUR";
  openAmount: boolean;
  /** The amount as stated, in amountCurrency; not compared for open amounts. */
  requestedAmount: number;
  /** Where the order's webhook goes: the request's, else the store's default. */
  callbackUrl: string | null;
  successUrl: string | null;
  /** The description as stored (cleaned), or null. */
  description: string | null;
  /** The metadata as stored (its JSON text), or null. */
  metadataJson: string | null;
}

const REUSABLE_FIXED_ORDER_INVOICE_SQL = `SELECT * FROM invoices
     WHERE merchant_id = $1
       AND order_id = $2
       AND status = 'pending'
       AND expires_at > $3
       AND COALESCE(kind, 'payment') = 'payment'
       AND COALESCE(customer_rail, 0) = 0
       AND network = $4
       AND currency = $5
       AND COALESCE(amount_currency, 'USD') = $6
       AND allow_open_amount = $7
       AND ($7 = 1 OR ABS(COALESCE(requested_amount, base_amount) - $8) < 0.005)
       AND callback_url IS NOT DISTINCT FROM $9::text
       AND success_url IS NOT DISTINCT FROM $10::text
       AND description IS NOT DISTINCT FROM $11::text
       AND metadata_json IS NOT DISTINCT FROM $12::text
     ORDER BY created_at DESC
     LIMIT 1`;

const REUSABLE_CHOICE_ORDER_INVOICE_SQL = `SELECT * FROM invoices
     WHERE merchant_id = $1
       AND order_id = $2
       AND status = 'pending'
       AND expires_at > $3
       AND COALESCE(kind, 'payment') = 'payment'
       AND customer_rail = 1
       AND rail_network_filter IS NOT DISTINCT FROM $4
       AND rail_currency_filter IS NOT DISTINCT FROM $5
       AND COALESCE(amount_currency, 'USD') = $6
       AND allow_open_amount = $7
       AND ($7 = 1 OR ABS(COALESCE(requested_amount, base_amount) - $8) < 0.005)
       AND callback_url IS NOT DISTINCT FROM $9::text
       AND success_url IS NOT DISTINCT FROM $10::text
       AND description IS NOT DISTINCT FROM $11::text
       AND metadata_json IS NOT DISTINCT FROM $12::text
     ORDER BY created_at DESC
     LIMIT 1`;

function orderMatchParams(match: OrderInvoiceMatch): unknown[] {
  return [
    match.merchantId,
    match.orderId,
    new Date().toISOString(),
    match.network,
    match.currency,
    match.amountCurrency,
    match.openAmount ? 1 : 0,
    match.openAmount ? 0 : roundCents(match.requestedAmount),
    match.callbackUrl,
    match.successUrl,
    match.description,
    match.metadataJson,
  ];
}

async function findReusableOrderInvoice(
  match: OrderInvoiceMatch,
  client?: Parameters<typeof rawQueryOne>[2]
): Promise<InvoiceRow | null> {
  const sql = match.customerRail
    ? REUSABLE_CHOICE_ORDER_INVOICE_SQL
    : REUSABLE_FIXED_ORDER_INVOICE_SQL;
  if (client) return rawQueryOne<InvoiceRow>(sql, orderMatchParams(match), client);
  return queryOne<InvoiceRow>(sql, orderMatchParams(match));
}

/**
 * Writes a new invoice row. With `reuse`, the store's open invoice for the same
 * order is looked up again under a lock held for the order, so two identical
 * requests at the same moment still make one invoice; that invoice is returned
 * instead of writing a second.
 */
async function insertInvoiceRow(
  sql: string,
  values: unknown[],
  reuse: OrderInvoiceMatch | null
): Promise<InvoiceRow | null> {
  if (!reuse) {
    await execute(sql, values);
    return null;
  }
  return withTransaction(async (client) => {
    await rawQueryOne(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [`invoice-order:${reuse.merchantId}:${reuse.orderId}`],
      client
    );
    const existing = await findReusableOrderInvoice(reuse, client);
    if (existing) return existing;
    await rawExecute(sql, values, client);
    return null;
  });
}

// ---------------------------------------------------------------------------
// Create responses
// ---------------------------------------------------------------------------

/**
 * The metadata stored on the invoice, as an object. Plugins compare it with
 * their own order (store_url, order_ref) before binding a returned invoice,
 * which matters when an earlier open invoice is returned (HTTP 200).
 */
function storedMetadataObject(metadataJson: string | null | undefined): Record<string, unknown> {
  if (!metadataJson) return {};
  try {
    const parsed: unknown = JSON.parse(metadataJson);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function fixedCreateResponse(row: LockedInvoiceRow, merchantName: string) {
  const netConfig = ALL_SUPPORTED_NETWORKS[row.network];
  const publicSerialized = await serializeInvoicePublic(row, merchantName);
  return {
    invoice_id: row.id,
    order_id: row.order_id,
    description: row.description,
    allow_open_amount: Number(row.allow_open_amount) === 1,
    status: row.status,
    payment_url: `${appBaseUrl()}/pay/${row.id}`,
    expires_at: row.expires_at,
    created_at: row.created_at,
    checkout_mode: "fixed" as const,
    base_amount: Number(row.base_amount),
    amount_currency: publicSerialized.amount_currency,
    requested_amount: publicSerialized.requested_amount,
    metadata: storedMetadataObject(row.metadata_json),
    payment_instructions: {
      settlement_mode: row.settlement_mode,
      payment_family: publicSerialized.payment_family,
      network: row.network,
      network_name: netConfig.name,
      chain_id: netConfig.chainId,
      currency: row.currency,
      token_address: row.token_address,
      token_decimals: Number(row.token_decimals),
      base_amount: Number(row.base_amount),
      pay_amount: row.pay_amount,
      pay_amount_units: row.pay_amount_units,
      fee_percent: Number(row.fee_percent),
      fee_amount: row.fee_amount,
      merchant_amount: row.merchant_amount,
      merchant_pay_amount: publicSerialized.merchant_pay_amount,
      fee_pay_amount: publicSerialized.fee_pay_amount,
      merchant_amount_units: publicSerialized.merchant_amount_units,
      fee_amount_units: publicSerialized.fee_amount_units,
      merchant_wallet: row.merchant_wallet,
      treasury_wallet: publicSerialized.treasury_wallet,
      router_address: row.router_address,
      invoice_bytes32: row.invoice_bytes32,
      solana_reference: publicSerialized.solana_reference,
      payment_memo: publicSerialized.payment_memo,
    },
  };
}

function customerChoiceCreateResponse(
  row: InvoiceRow,
  offered: Array<{ network: NetworkKey; currency: SupportedCurrency }>
) {
  return {
    invoice_id: row.id,
    order_id: row.order_id,
    description: row.description,
    allow_open_amount: Number(row.allow_open_amount) === 1,
    status: row.status,
    payment_url: `${appBaseUrl()}/pay/${row.id}`,
    expires_at: row.expires_at,
    created_at: row.created_at,
    checkout_mode: "customer_selects_rail" as const,
    base_amount: Number(row.base_amount),
    amount_currency: (row.amount_currency === "EUR" ? "EUR" : "USD") as "USD" | "EUR",
    requested_amount:
      row.requested_amount === null || row.requested_amount === undefined
        ? null
        : Number(row.requested_amount),
    metadata: storedMetadataObject(row.metadata_json),
    customer_choice: {
      network: (row.rail_network_filter ?? null) as NetworkKey | null,
      currency: (row.rail_currency_filter ?? null) as SupportedCurrency | null,
      offered,
    },
    // Known once the customer chooses; read the invoice again to get them.
    payment_instructions: null,
  };
}

async function readInvoice(invoiceId: string): Promise<InvoiceRow | null> {
  return queryOne<InvoiceRow>("SELECT * FROM invoices WHERE id = $1", [invoiceId]);
}

export async function createInvoiceForMerchant(
  merchant: MerchantRow,
  input: CreateInvoiceInput,
  options?: {
    /**
     * Set by server code only, never from a request. `feeSettlement` creates
     * the invoice a merchant uses to pay their fee balance: it is paid straight
     * into the platform treasury and carries no fee of its own.
     */
    feeSettlement?: boolean;
    /**
     * API v1 and dashboard: when the store already has an open invoice
     * (pending, not expired) made by the same request, return it instead of
     * creating a second one. The whole request must match: order_id, amount
     * and amount_currency, network and coin (or the customer-choice limits),
     * callback_url (the store's default when none is sent), success_url,
     * description and metadata (see OrderInvoiceMatch). `reused` in the
     * result says which happened.
     */
    reuseOpenOrderInvoice?: boolean;
  }
) {
  await expireOverdueInvoices();
  const runtime = await getRuntimeConfig();

  if (runtime.maintenanceCheckoutPaused) {
    throw new CheckoutPausedError(
      runtime.maintenanceMessage,
      "CHECKOUT_PAUSED"
    );
  }

  const isFeeSettlement = Boolean(options?.feeSettlement);
  const reuseRequested = Boolean(options?.reuseOpenOrderInvoice) && !isFeeSettlement;
  // Refused before anything else is done: metadata is stored whole or not at all.
  const metadataJson = serializeMetadata(input.metadata);

  if (!input.network || !input.currency) {
    if (isFeeSettlement) {
      throw new Error("A fee payment needs a network and a coin.");
    }
    return createCustomerRailInvoice(merchant, input, runtime, reuseRequested, metadataJson);
  }

  const networkKey = input.network as NetworkKey;
  const netConfig = ALL_SUPPORTED_NETWORKS[networkKey];

  if (!runtime.chainEnabled[networkKey]) {
    throw new CheckoutPausedError(
      `New invoice creation on ${netConfig?.name || networkKey} is temporarily paused by platform operations.`,
      "CHAIN_PAUSED"
    );
  }

  const currency = input.currency as SupportedCurrency;
  const assetConfig = netConfig?.assets[currency];

  if (!netConfig || !assetConfig) {
    throw new Error(`${currency} is not supported on ${networkKey}.`);
  }

  if (!isRailEnabledInConfig(runtime, networkKey, currency)) {
    throw new CheckoutPausedError(coinPausedMessage(currency, netConfig.name), "COIN_PAUSED");
  }

  const isOpenAmount = Boolean(input.allow_open_amount);
  const orderId = sanitizePlainText(input.order_id, 128);
  // Euros enter in two ways: the amount may be stated in EUR, and EURC is paid
  // in euros. An open amount is entered by the payer, in dollars.
  const amountCurrency: "USD" | "EUR" =
    !isOpenAmount && input.amount_currency === "EUR" ? "EUR" : "USD";
  const requestedAmount = isOpenAmount ? null : roundCents(Number(input.amount) || 0);

  // A fee payment is between the merchant and the platform; the store's order
  // webhook is not told about it.
  const callbackUrl = isFeeSettlement
    ? null
    : (input.callback_url && input.callback_url.trim()) ||
      merchant.callback_url ||
      null;
  const successUrl =
    (input.success_url && input.success_url.trim()) || null;
  const cleanDescription = input.description?.trim()
    ? sanitizePlainText(input.description, 240)
    : null;

  const reuse: OrderInvoiceMatch | null =
    reuseRequested && orderId
      ? {
          merchantId: merchant.id,
          orderId,
          customerRail: false,
          network: networkKey,
          currency,
          amountCurrency,
          openAmount: isOpenAmount,
          requestedAmount: requestedAmount ?? 0,
          callbackUrl,
          successUrl,
          description: cleanDescription,
          metadataJson,
        }
      : null;
  if (reuse) {
    const existing = await findReusableOrderInvoice(reuse);
    if (existing && isRailLocked(existing)) {
      return {
        invoice: existing,
        responsePayload: await fixedCreateResponse(existing, merchant.name),
        reused: true,
      };
    }
  }

  let amounts = { baseAmountUsd: 0, pegAmount: 0 };
  if (!isOpenAmount) {
    // An amount in EUR, and EURC itself, need the live rate; without one there
    // is no invoice. (An open amount is priced when the payer enters it.)
    let eurUsdRate: number | null = null;
    if (amountCurrency === "EUR" || currency === "EURC") {
      eurUsdRate = await getEurUsdRateOrPause();
    }
    amounts = resolveInvoiceAmounts({
      currency,
      amount: input.amount,
      amountCurrency,
      eurUsdRate,
    });

    // A fee payment is the balance the platform computed; the minimum for
    // customer invoices must not stop a merchant from paying it.
    if (!isFeeSettlement && amounts.baseAmountUsd < runtime.minInvoiceUsd) {
      throw new Error(
        `Minimum invoice amount is $${runtime.minInvoiceUsd.toFixed(2)}.`
      );
    }
    if (amounts.baseAmountUsd > runtime.maxInvoiceUsd) {
      throw new Error(
        `Maximum single invoice amount is $${runtime.maxInvoiceUsd.toLocaleString("en-US")}.`
      );
    }
    if (!isFeeSettlement) {
      const outside = railLimitViolationInConfig(runtime, networkKey, currency, amounts.baseAmountUsd);
      if (outside) throw outside;
    }
  }

  const rail = await resolveRailSettlement({
    merchant,
    networkKey,
    currency,
    netConfig,
    assetConfig,
    runtime,
    requestedSettlementMode: input.settlement_mode,
    isFeeSettlement,
  });
  const { family, merchantWallet, feePercent } = rail;

  const invoiceId = generateId("inv");
  const invoiceBytes32 = invoiceIdToBytes32(invoiceId);

  const createdBlock = await getCurrentBlockNumberSafe(networkKey);
  const now = new Date();
  const ttlMs = isOpenAmount
    ? 30 * 24 * 60 * 60 * 1000
    : runtime.invoiceExpiryMinutes * 60 * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs);

  const { result: reusedRow } = await writeWithUniqueAmount(
    async (excludeUnits) => {
      if (isOpenAmount) return null;
      const locked = await computeLockedAmountsForChain({
        networkKey,
        currency,
        decimals: assetConfig.decimals,
        baseAmountUsd: amounts.baseAmountUsd,
        pegAmount: amounts.pegAmount,
        feePercent,
        resolvedMode: rail.resolvedMode,
        merchantWallet,
        treasuryWallet: rail.normalizedTreasury,
        routerAddress: rail.normalizedRouter,
        btcFeeMode: runtime.btcFeeMode,
        kind: isFeeSettlement ? "fee_settlement" : "payment",
        excludeUnits,
      });
      if (!isFeeSettlement) {
        await assertFeeBalanceAllowsPricedRail({
          userId: merchant.user_id,
          network: networkKey,
          railMode: rail.resolvedMode,
          locked,
          runtime,
          merchantWallet,
          treasuryWallet: rail.platformTreasury,
        });
      }
      return locked;
    },
    async (locked) => {
      const resolvedMode = locked ? locked.effectiveMode : rail.resolvedMode;
      const splitKept = resolvedMode === "router_split";
      return insertInvoiceRow(
        `INSERT INTO invoices (
          id, merchant_id, order_id, base_amount, pay_amount, pay_amount_units,
          fee_percent, fee_amount, merchant_amount, currency, network, payment_family,
          token_address, token_decimals, settlement_mode, merchant_wallet,
          treasury_wallet, router_address, invoice_bytes32, micro_offset,
          status, tx_hash, payer_wallet, confirmations, callback_url,
          success_url, metadata_json, allow_open_amount, description,
          paid_at, expires_at, created_at, created_block, kind,
          amount_currency, requested_amount
        ) VALUES (
          $1, $2, $3, $4, $5, $6,
          $7, $8, $9, $10, $11, $12,
          $13, $14, $15, $16,
          $17, $18, $19, $20,
          'pending', NULL, NULL, 0, $21,
          $22, $23, $24, $25,
          NULL, $26, $27, $28, $29,
          $30, $31
        )`,
        [
          invoiceId,
          merchant.id,
          orderId,
          locked ? amounts.baseAmountUsd : 0,
          locked ? locked.payAmount : "0.00",
          locked ? locked.payAmountUnits : "0",
          locked ? locked.effectiveFeePercent : 0,
          locked ? locked.feeAmountUsd : "0.00",
          locked ? locked.merchantAmountUsd : "0.00",
          currency,
          networkKey,
          family,
          assetConfig.address,
          assetConfig.decimals,
          resolvedMode,
          merchantWallet,
          splitKept ? rail.normalizedTreasury : "",
          splitKept ? rail.normalizedRouter : null,
          invoiceBytes32,
          locked ? locked.microOffset : 0,
          callbackUrl,
          successUrl,
          metadataJson,
          isOpenAmount ? 1 : 0,
          cleanDescription,
          expiresAt.toISOString(),
          now.toISOString(),
          createdBlock,
          isFeeSettlement ? "fee_settlement" : "payment",
          amountCurrency,
          requestedAmount,
        ],
        reuse
      );
    }
  );

  if (reusedRow && isRailLocked(reusedRow)) {
    return {
      invoice: reusedRow,
      responsePayload: await fixedCreateResponse(reusedRow, merchant.name),
      reused: true,
    };
  }

  const createdRow = await readInvoice(invoiceId);
  if (!createdRow || !isRailLocked(createdRow)) {
    throw new Error("Failed to read back created invoice.");
  }
  if (!isFeeSettlement) {
    deferTask("notify-invoice-created", () => notifyInvoiceCreated(createdRow.id));
  }

  return {
    invoice: createdRow,
    responsePayload: await fixedCreateResponse(createdRow, merchant.name),
    reused: false,
  };
}

/**
 * Locks a client-entered USD amount onto an open-amount invoice (`allow_open_amount === 1`)
 * and starts the deterministic payment window (the invoice window set in the super admin,
 * 30 minutes by default).
 */
export async function lockOpenInvoiceAmount(
  invoiceId: string,
  clientAmount: number
): Promise<InvoiceRow> {
  const runtime = await getRuntimeConfig();
  if (
    !Number.isFinite(clientAmount) ||
    clientAmount < runtime.minInvoiceUsd ||
    clientAmount > runtime.maxInvoiceUsd
  ) {
    throw new Error(
      `Enter a valid payment amount between $${runtime.minInvoiceUsd.toFixed(2)} and $${runtime.maxInvoiceUsd.toLocaleString("en-US")}.`
    );
  }

  const invoice = await readInvoice(invoiceId);

  if (!invoice) {
    throw new Error("Invoice not found.");
  }

  if (invoice.status !== "pending" || Number(invoice.allow_open_amount) !== 1) {
    throw new Error("Invoice amount is already locked or settled.");
  }
  if (!isRailLocked(invoice)) {
    throw new Error("Choose a network and coin before entering the amount.");
  }

  const network = invoice.network;
  const currency = invoice.currency;
  const netConfig = ALL_SUPPORTED_NETWORKS[network];
  // Entering the amount starts a new payment: a network or coin switched off
  // since the link was made takes none.
  assertRailOpen(
    runtime,
    network,
    currency,
    isCustomerRailInvoice(invoice)
      ? `Payments on ${netConfig.name} are paused at the moment. Choose another network.`
      : `Payments on ${netConfig.name} are paused at the moment. Try again later.`
  );

  const baseAmount = Math.round(clientAmount * 100) / 100;
  const outside = railLimitViolationInConfig(runtime, network, currency, baseAmount);
  if (outside) throw outside;

  const { feePercent, treasuryWallet, routerAddress } =
    await getPlatformChainConfig(network);

  // A payment link opened before the fee balance reached its limit must not
  // keep taking payments on a paused rail. The payer entering the amount is
  // told what to do, never the store's balance or limit.
  const owner = await queryOne<{ user_id: string }>(
    "SELECT user_id FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );
  const payerCanChooseCoin = isCustomerRailInvoice(invoice);
  if (owner && invoice.kind !== "fee_settlement") {
    await checkFeeBalanceForPayer(payerCanChooseCoin, () =>
      assertFeeBalanceAllowsRail({
        userId: owner.user_id,
        network,
        family: getChainFamily(network),
        resolvedMode: invoice.settlement_mode,
        platformFeePercent: runtime.effectiveFeePercent,
        merchantWallet: invoice.merchant_wallet,
        treasuryWallet,
      })
    );
  }

  // The payer of an open-amount link enters dollars; for EURC that is turned
  // into euros at the live rate.
  const pegAmount =
    currency === "EURC"
      ? resolveInvoiceAmounts({
          currency,
          amount: baseAmount,
          amountCurrency: "USD",
          eurUsdRate: await getEurUsdRateOrPause(),
        }).pegAmount
      : undefined;

  const createdBlock = await getCurrentBlockNumberSafe(network);
  const expiresAt = new Date(
    Date.now() + runtime.invoiceExpiryMinutes * 60 * 1000
  ).toISOString();

  const invoiceKind = invoice.kind === "fee_settlement" ? "fee_settlement" : "payment";
  const { result: updated } = await writeWithUniqueAmount(
    async (excludeUnits) => {
      const locked = await computeLockedAmountsForChain({
        networkKey: network,
        currency,
        decimals: Number(invoice.token_decimals),
        baseAmountUsd: baseAmount,
        pegAmount,
        feePercent,
        resolvedMode: invoice.settlement_mode,
        merchantWallet: invoice.merchant_wallet,
        treasuryWallet: invoice.treasury_wallet || treasuryWallet,
        routerAddress: invoice.router_address || routerAddress || null,
        btcFeeMode: runtime.btcFeeMode,
        kind: invoiceKind,
        excludeUnits,
        invoiceId: invoice.id,
      });
      if (owner && invoiceKind !== "fee_settlement") {
        await checkFeeBalanceForPayer(payerCanChooseCoin, () =>
          assertFeeBalanceAllowsPricedRail({
            userId: owner.user_id,
            network,
            railMode: invoice.settlement_mode,
            locked,
            runtime,
            merchantWallet: invoice.merchant_wallet,
            treasuryWallet,
          })
        );
      }
      return locked;
    },
    async (locked) => {
      if (!locked) throw new Error("The amount could not be priced.");
      return queryOne<InvoiceRow>(
        `UPDATE invoices
         SET base_amount = $1,
             pay_amount = $2,
             pay_amount_units = $3,
             fee_percent = $4,
             fee_amount = $5,
             merchant_amount = $6,
             micro_offset = $7,
             settlement_mode = $8,
             treasury_wallet = $9,
             router_address = $10,
             allow_open_amount = 0,
             expires_at = $11,
             created_block = COALESCE($12, created_block),
             amount_currency = 'USD',
             requested_amount = $1
         WHERE id = $13 AND status = 'pending' AND allow_open_amount = 1
         RETURNING *`,
        [
          baseAmount,
          locked.payAmount,
          locked.payAmountUnits,
          locked.effectiveFeePercent,
          locked.feeAmountUsd,
          locked.merchantAmountUsd,
          locked.microOffset,
          locked.effectiveMode,
          locked.effectiveMode === "router_split" ? invoice.treasury_wallet : "",
          locked.effectiveMode === "router_split" ? invoice.router_address : null,
          expiresAt,
          createdBlock,
          invoice.id,
        ]
      );
    }
  );

  if (updated) return updated;
  const reloaded = await readInvoice(invoice.id);
  if (!reloaded) {
    throw new Error("Invoice disappeared during lock.");
  }
  return reloaded;
}

/**
 * An invoice as the public sees it: the checkout page, the status endpoint,
 * API responses. Works on any invoice; one still waiting for the customer to
 * choose a network and coin comes back in the shorter form below.
 */
export async function serializeInvoiceForApi(
  invoice: InvoiceRow,
  merchantName: string
) {
  if (isRailLocked(invoice)) {
    return serializeInvoicePublic(invoice, merchantName);
  }
  return serializeInvoiceAwaitingRail(invoice, merchantName);
}

export function serializeInvoiceAwaitingRail(
  invoice: InvoiceRow,
  merchantName: string
) {
  return {
    invoice_id: invoice.id,
    order_id: invoice.order_id,
    description: invoice.description ?? null,
    allow_open_amount: Number(invoice.allow_open_amount) === 1,
    merchant_name: merchantName,
    status: invoice.status,
    checkout_mode: "customer_selects_rail" as const,
    customer_rail: true,
    rail_selected: false,
    customer_choice: {
      network: invoice.rail_network_filter ?? null,
      currency: invoice.rail_currency_filter ?? null,
    },
    base_amount: Number(invoice.base_amount),
    amount_currency: invoice.amount_currency === "EUR" ? "EUR" : "USD",
    requested_amount:
      invoice.requested_amount === null || invoice.requested_amount === undefined
        ? null
        : Number(invoice.requested_amount),
    network: null,
    currency: null,
    pay_amount: null,
    tx_hash: null,
    paid_at: invoice.paid_at,
    expires_at: invoice.expires_at,
    created_at: invoice.created_at,
  };
}

export async function serializeInvoicePublic(
  invoice: LockedInvoiceRow,
  merchantName: string
) {
  const netConfig = ALL_SUPPORTED_NETWORKS[invoice.network];
  const family = getChainFamily(invoice.network);
  const totalUnits = BigInt(invoice.pay_amount_units || "0");
  const feePercentNum = Number(invoice.fee_percent);

  const treasuryClean = (invoice.treasury_wallet || "").trim();
  const hasDistinctNonEvmTreasury =
    family !== "evm" &&
    Boolean(treasuryClean) &&
    treasuryClean !== invoice.merchant_wallet &&
    feePercentNum > 0;

  const runtime = await getRuntimeConfig();
  // What the payer is shown follows the invoice as it was created, never the
  // live btc_fee_mode: a Bitcoin invoice created with the two-output split
  // (stored as router_split) keeps it even if the admin switches the mode
  // afterwards, and the verifier checks the stored mode too.
  const btcFeeModeSetting: "direct_merchant_verified" | "atomic_multi_output" =
    invoice.network === "bitcoin" && invoice.settlement_mode === "router_split"
      ? "atomic_multi_output"
      : "direct_merchant_verified";

  const hasConfiguredEvmSplit =
    family === "evm" &&
    invoice.settlement_mode === "router_split" &&
    Boolean(invoice.router_address && isValidEvmAddress(invoice.router_address)) &&
    isConfiguredNonPlaceholderEvmTreasury(treasuryClean) &&
    normalizeAddress(treasuryClean) !== normalizeAddress(invoice.merchant_wallet) &&
    feePercentNum > 0;

  // Only Bitcoin has a split-output mode; Litecoin, Dogecoin and TRON pay the
  // merchant directly.
  const splitActive =
    family === "evm"
      ? hasConfiguredEvmSplit
      : family === "solana"
        ? hasDistinctNonEvmTreasury && invoice.settlement_mode === "router_split"
        : invoice.network === "bitcoin" &&
          hasDistinctNonEvmTreasury &&
          invoice.settlement_mode === "router_split" &&
          btcFeeModeSetting === "atomic_multi_output" &&
          computeAtomicSplitUnits(totalUnits, feePercentNum).feeUnits >=
            BITCOIN_DUST_LIMIT_SATS;

  const { merchantUnits, feeUnits } = computeAtomicSplitUnits(
    totalUnits,
    splitActive ? feePercentNum : 0
  );

  const confirmationsRequired =
    runtime.confirmationsRequired[invoice.network] ??
    netConfig.confirmationsRequired;

  // The split-output fee mode is a Bitcoin setting; Litecoin and Dogecoin always
  // pay the merchant directly.
  const btcFeeMode =
    invoice.network === "bitcoin" ? btcFeeModeSetting : undefined;

  const tokenDecimals = Number(invoice.token_decimals);

  return {
    invoice_id: invoice.id,
    order_id: invoice.order_id,
    description: invoice.description ?? null,
    allow_open_amount: Number(invoice.allow_open_amount) === 1,
    merchant_name: merchantName,
    status: invoice.status,
    checkout_mode: isCustomerRailInvoice(invoice)
      ? ("customer_selects_rail" as const)
      : ("fixed" as const),
    customer_rail: isCustomerRailInvoice(invoice),
    rail_selected: true,
    base_amount: Number(invoice.base_amount),
    /** The currency the amount was stated in (USD or EUR). */
    amount_currency: (invoice.amount_currency === "EUR" ? "EUR" : "USD") as "USD" | "EUR",
    /** The amount as stated, in amount_currency; null when it was entered by the payer and is not set yet. */
    requested_amount:
      invoice.requested_amount === null || invoice.requested_amount === undefined
        ? null
        : Number(invoice.requested_amount),
    pay_amount: invoice.pay_amount,
    pay_amount_units: invoice.pay_amount_units,
    fee_percent: feePercentNum,
    fee_amount: invoice.fee_amount,
    merchant_amount: invoice.merchant_amount,
    merchant_amount_units: merchantUnits.toString(),
    fee_amount_units: feeUnits.toString(),
    merchant_pay_amount: fromTokenSmallestUnits(merchantUnits, tokenDecimals),
    fee_pay_amount: fromTokenSmallestUnits(feeUnits, tokenDecimals),
    currency: invoice.currency,
    network: invoice.network,
    payment_family: family,
    network_name: netConfig.name,
    chain_id: netConfig.chainId,
    chain_id_hex: netConfig.chainIdHex,
    chain_label: netConfig.chainLabel,
    // Public endpoint only: the server's own RPC URLs may carry provider keys.
    rpc_url: isEvmNetwork(invoice.network)
      ? PUBLIC_WALLET_RPC_URLS[invoice.network]
      : "",
    rpc_urls: isEvmNetwork(invoice.network)
      ? [...PUBLIC_WALLET_RPC_LISTS[invoice.network]]
      : [],
    explorer_url: netConfig.explorerUrl,
    is_testnet: netConfig.isTestnet,
    confirmations_required: confirmationsRequired,
    token_address: invoice.token_address,
    token_decimals: tokenDecimals,
    settlement_mode: invoice.settlement_mode,
    merchant_wallet: invoice.merchant_wallet,
    treasury_wallet: family === "evm" ? "" : treasuryClean,
    // Solana Pay markers that tie a payment to this invoice (see solana-binding.ts)
    solana_reference:
      family === "solana" ? deriveSolanaReference(invoice.id) : null,
    payment_memo:
      family === "solana" ? buildSolanaPaymentMemo(invoice.id) : null,
    btc_fee_mode: btcFeeMode,
    router_address: invoice.router_address,
    invoice_bytes32: invoice.invoice_bytes32,
    tx_hash: invoice.tx_hash,
    tx_explorer_url: invoice.tx_hash
      ? getExplorerTxUrl(invoice.network, invoice.tx_hash)
      : null,
    payer_wallet: invoice.payer_wallet,
    confirmations: Number(invoice.confirmations),
    success_url: invoice.success_url,
    paid_at: invoice.paid_at,
    expires_at: invoice.expires_at,
    created_at: invoice.created_at,
  };
}

// ---------------------------------------------------------------------------
// Invoices whose customer chooses the network and coin (see invoice-rail.ts)
// ---------------------------------------------------------------------------

function isValidPayoutAddressForNetwork(address: string, network: NetworkKey): boolean {
  const clean = (address || "").trim();
  if (network === "solana") return isValidSolanaAddress(clean);
  if (network === "bitcoin") return isValidBitcoinAddress(clean);
  if (network === "litecoin" || network === "dogecoin") return isValidUtxoAddress(network, clean);
  if (network === "tron") return isValidTronAddress(clean);
  return isValidEvmAddress(clean);
}

type OfferedRail = { network: NetworkKey; currency: SupportedCurrency };

/**
 * The networks and coins a customer is offered on a new invoice: those the
 * store has a payout address for, that are switched on, whose limits include
 * the amount (when it is known), that the fee-balance limit does not pause,
 * and whose price is not known to be unavailable or too high for the amount.
 * Prices are read from the cache only. When nothing is left, `refusal` says
 * why.
 */
async function offeredRailsForStore(params: {
  merchant: MerchantRow;
  runtime: ResolvedRuntimeConfig;
  filters: { network?: string | null; currency?: string | null };
  /** The invoice's value in USD, or null for an amount the customer enters. */
  amountUsd: number | null;
}): Promise<{ offered: OfferedRail[]; refusal: Error | null }> {
  const { merchant, runtime, filters, amountUsd } = params;
  const filtered = Boolean(filters.network || filters.currency);

  const withAddress = candidateRails(filters).filter(({ network }) =>
    isValidPayoutAddressForNetwork(getMerchantWalletForNetwork(merchant, network), network)
  );
  const switchedOn = withAddress.filter(
    ({ network, currency }) => isRailEnabledInConfig(runtime, network, currency)
  );
  if (switchedOn.length === 0) {
    if (withAddress.length > 0 && filters.currency) {
      return {
        offered: [],
        refusal: new CheckoutPausedError(
          `${filters.currency} is paused by the platform on every network this store can be paid on. Choose another coin.`,
          "COIN_PAUSED"
        ),
      };
    }
    if (withAddress.length > 0 && filters.network && isNetworkKey(filters.network)) {
      return {
        offered: [],
        refusal: new CheckoutPausedError(
          `Every coin on ${ALL_SUPPORTED_NETWORKS[filters.network].name} is paused by the platform right now. Choose another network.`,
          "COIN_PAUSED"
        ),
      };
    }
    return {
      offered: [],
      refusal: new Error(
        filtered
          ? "This store cannot be paid with the network or coin chosen: add the matching payout address in Store Settings, or leave the choice to the customer."
          : "This store has no payout address on a network that is open right now. Add one in Store Settings."
      ),
    };
  }

  let rails = switchedOn;
  if (amountUsd !== null) {
    const inLimits: OfferedRail[] = [];
    const violations: InvoiceLimitError[] = [];
    for (const rail of rails) {
      const violation = railLimitViolationInConfig(runtime, rail.network, rail.currency, amountUsd);
      if (violation) violations.push(violation);
      else inLimits.push(rail);
    }
    if (inLimits.length === 0) {
      return { offered: [], refusal: noRailFitsAmount(violations) };
    }
    rails = inLimits;
  }

  // The fee-balance limit (the account's own, or the platform-wide one) pauses
  // the rails that cannot take the fee on-chain.
  const balance = await getFeeBalanceForUser(merchant.user_id);
  if (balance.blocked) {
    const kept: OfferedRail[] = [];
    let gated: OfferedRail | null = null;
    for (const rail of rails) {
      const netConfig = ALL_SUPPORTED_NETWORKS[rail.network];
      const assetConfig = netConfig.assets[rail.currency];
      if (!assetConfig) continue;
      let settlement: RailSettlement;
      try {
        settlement = await resolveRailSettlement({
          merchant,
          networkKey: rail.network,
          currency: rail.currency,
          netConfig,
          assetConfig,
          runtime,
          isFeeSettlement: false,
          skipFeeGate: true,
        });
      } catch {
        continue;
      }
      if (
        isRailPausedByFeeBalance({
          blocked: true,
          network: rail.network,
          family: settlement.family,
          resolvedMode: settlement.resolvedMode,
          platformFeePercent: runtime.effectiveFeePercent,
          merchantWallet: settlement.merchantWallet,
          treasuryWallet: settlement.platformTreasury,
        })
      ) {
        gated ??= rail;
        continue;
      }
      kept.push(rail);
    }
    if (kept.length === 0) {
      return {
        offered: [],
        refusal: new FeeBalanceDueError(
          feeBalanceDueMessage({
            network: (gated ?? rails[0]).network,
            balanceUsd: balance.balanceUsd,
            limitUsd: balance.limitUsd,
          })
        ),
      };
    }
    rails = kept;
  }

  // Prices, from the cache only: a coin whose price just failed is left out,
  // and so is one the amount is too small for.
  const priced: OfferedRail[] = [];
  let priceRefusal: Error | null = null;
  for (const rail of rails) {
    const needsPrice = isPriceQuotedCurrency(rail.currency) || rail.currency === "EURC";
    if (!needsPrice) {
      priced.push(rail);
      continue;
    }
    const peek = peekSpotPrice(rail.currency);
    if (peek.status === "unavailable") {
      priceRefusal ??= new CheckoutPausedError(
        new PriceFeedUnavailableError(
          isPriceQuotedCurrency(rail.currency) ? rail.currency : "EUR"
        ).message,
        "PRICE_UNAVAILABLE"
      );
      continue;
    }
    if (
      peek.status === "known" &&
      amountUsd !== null &&
      isPriceQuotedCurrency(rail.currency) &&
      isBelowCoinMinimum(amountUsd, peek.usdPrice, rail.currency)
    ) {
      priceRefusal ??= new CoinAmountTooSmallError(rail.currency, peek.usdPrice);
      continue;
    }
    priced.push(rail);
  }
  if (priced.length === 0) {
    return { offered: [], refusal: priceRefusal };
  }
  return { offered: priced, refusal: null };
}

/**
 * Creates an invoice without a network and coin: the customer picks them on the
 * checkout page. The amount, limits, links and lifetime are set as for any
 * invoice; everything that depends on the network stays empty until then.
 */
async function createCustomerRailInvoice(
  merchant: MerchantRow,
  input: CreateInvoiceInput,
  runtime: ResolvedRuntimeConfig,
  reuseRequested: boolean,
  metadataJson: string | null
) {
  const networkFilter = input.network ? (input.network as NetworkKey) : null;
  const currencyFilter = input.currency ? (input.currency as SupportedCurrency) : null;

  if (networkFilter) {
    const netConfig = ALL_SUPPORTED_NETWORKS[networkFilter];
    if (netConfig.isTestnet) {
      throw new Error(
        "Customers are only offered mainnet networks. Set both network and currency for a testnet invoice."
      );
    }
    if (!runtime.chainEnabled[networkFilter]) {
      throw new CheckoutPausedError(
        `New invoice creation on ${netConfig.name} is temporarily paused by platform operations.`,
        "CHAIN_PAUSED"
      );
    }
  }

  const isOpenAmount = Boolean(input.allow_open_amount);
  const orderId = sanitizePlainText(input.order_id, 128);
  // An open amount is typed by the customer, in dollars, on the checkout page.
  const amountCurrency: "USD" | "EUR" =
    !isOpenAmount && input.amount_currency === "EUR" ? "EUR" : "USD";
  const requestedAmount: number | null = isOpenAmount
    ? null
    : roundCents(Number(input.amount) || 0);
  const callbackUrl =
    (input.callback_url && input.callback_url.trim()) ||
    merchant.callback_url ||
    null;
  const successUrl =
    (input.success_url && input.success_url.trim()) || null;
  const cleanDescription = input.description?.trim()
    ? sanitizePlainText(input.description, 240)
    : null;

  const reuse: OrderInvoiceMatch | null =
    reuseRequested && orderId
      ? {
          merchantId: merchant.id,
          orderId,
          customerRail: true,
          network: networkFilter,
          currency: currencyFilter,
          amountCurrency,
          openAmount: isOpenAmount,
          requestedAmount: requestedAmount ?? 0,
          callbackUrl,
          successUrl,
          description: cleanDescription,
          metadataJson,
        }
      : null;
  const reusedResponse = async (row: InvoiceRow) => {
    const { offered } = await offeredRailsForStore({
      merchant,
      runtime,
      filters: { network: networkFilter, currency: currencyFilter },
      amountUsd: isOpenAmount ? null : Number(row.base_amount),
    });
    return {
      invoice: row,
      responsePayload: customerChoiceCreateResponse(row, offered),
      reused: true,
    };
  };
  if (reuse) {
    const existing = await findReusableOrderInvoice(reuse);
    if (existing) return reusedResponse(existing);
  }

  let baseAmountUsd = 0;
  if (!isOpenAmount) {
    const eurUsdRate = amountCurrency === "EUR" ? await getEurUsdRateOrPause() : null;
    baseAmountUsd = resolveInvoiceAmounts({
      currency: "USDC",
      amount: input.amount,
      amountCurrency,
      eurUsdRate,
    }).baseAmountUsd;
    if (baseAmountUsd < runtime.minInvoiceUsd) {
      throw new Error(
        `Minimum invoice amount is $${runtime.minInvoiceUsd.toFixed(2)}.`
      );
    }
    if (baseAmountUsd > runtime.maxInvoiceUsd) {
      throw new Error(
        `Maximum single invoice amount is $${runtime.maxInvoiceUsd.toLocaleString("en-US")}.`
      );
    }
  }

  const { offered, refusal } = await offeredRailsForStore({
    merchant,
    runtime,
    filters: { network: networkFilter, currency: currencyFilter },
    amountUsd: isOpenAmount ? null : baseAmountUsd,
  });
  if (offered.length === 0) {
    throw refusal ?? new Error("No network or coin can be offered for this invoice right now.");
  }

  const invoiceId = generateId("inv");
  const now = new Date();
  const ttlMs = isOpenAmount
    ? 30 * 24 * 60 * 60 * 1000
    : runtime.invoiceExpiryMinutes * 60 * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs);

  // payment_family keeps its column default until the network is known; nothing
  // reads it from the row (the family is always derived from the network).
  const reusedRow = await insertInvoiceRow(
    `INSERT INTO invoices (
      id, merchant_id, order_id, base_amount, pay_amount, pay_amount_units,
      fee_percent, fee_amount, merchant_amount, currency, network, payment_family,
      token_address, token_decimals, settlement_mode, merchant_wallet,
      treasury_wallet, router_address, invoice_bytes32, micro_offset,
      status, tx_hash, payer_wallet, confirmations, callback_url,
      success_url, metadata_json, allow_open_amount, description,
      paid_at, expires_at, created_at, created_block, kind,
      customer_rail, rail_network_filter, rail_currency_filter,
      amount_currency, requested_amount
    ) VALUES (
      $1, $2, $3, $4, '0.00', '0',
      0, '0.00', '0.00', NULL, NULL, 'evm',
      '', 0, 'direct_p2p', '',
      '', NULL, $5, 0,
      'pending', NULL, NULL, 0, $6,
      $7, $8, $9, $10,
      NULL, $11, $12, NULL, 'payment',
      1, $13, $14,
      $15, $16
    )`,
    [
      invoiceId,
      merchant.id,
      orderId,
      baseAmountUsd,
      invoiceIdToBytes32(invoiceId),
      callbackUrl,
      successUrl,
      metadataJson,
      isOpenAmount ? 1 : 0,
      cleanDescription,
      expiresAt.toISOString(),
      now.toISOString(),
      networkFilter,
      currencyFilter,
      amountCurrency,
      requestedAmount,
    ],
    reuse
  );
  if (reusedRow) return reusedResponse(reusedRow);

  const createdRow = await readInvoice(invoiceId);
  if (!createdRow) {
    throw new Error("Failed to read back created invoice.");
  }
  deferTask("notify-invoice-created", () => notifyInvoiceCreated(createdRow.id));

  return {
    invoice: createdRow,
    responsePayload: customerChoiceCreateResponse(createdRow, offered),
    reused: false,
  };
}

/**
 * The customer's choice of network and coin. Prices the invoice exactly as a
 * fixed invoice on that network would be priced. It can be made again, to
 * change the choice, until a payment has been seen.
 */
export async function lockInvoiceRail(
  invoiceId: string,
  networkInput: string,
  currencyInput: string
): Promise<InvoiceRow> {
  const runtime = await getRuntimeConfig();
  if (runtime.maintenanceCheckoutPaused) {
    throw new CheckoutPausedError(
      runtime.maintenanceMessage,
      "CHECKOUT_PAUSED"
    );
  }
  if (!isNetworkKey(networkInput) || !isSupportedCurrency(currencyInput)) {
    throw new Error("Choose one of the networks and coins offered.");
  }

  const invoice = await readInvoice(invoiceId);
  if (!invoice) {
    throw new Error("Invoice not found.");
  }
  if (!isCustomerRailInvoice(invoice)) {
    throw new Error("The merchant set the network and coin of this invoice.");
  }
  if (invoice.status !== "pending" || invoice.tx_hash) {
    throw new Error(
      "A payment for this invoice is already being processed, so its network and coin can no longer change."
    );
  }
  if (!(Date.parse(invoice.expires_at) > Date.now())) {
    throw new Error("This invoice has expired.");
  }

  const networkKey = networkInput;
  const currency = currencyInput;
  const allowed = candidateRails({
    network: invoice.rail_network_filter,
    currency: invoice.rail_currency_filter,
  });
  if (!allowed.some((r) => r.network === networkKey && r.currency === currency)) {
    throw new Error("This invoice cannot be paid with that network and coin.");
  }
  const netConfig = ALL_SUPPORTED_NETWORKS[networkKey];
  const assetConfig = netConfig.assets[currency];
  if (!assetConfig) {
    throw new Error(`${currency} is not supported on ${netConfig.name}.`);
  }
  assertRailOpen(
    runtime,
    networkKey,
    currency,
    `Payments on ${netConfig.name} are paused at the moment. Choose another network.`
  );

  const merchant = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );
  if (!merchant) {
    throw new Error("Merchant store not found.");
  }

  // The fee-balance limit is checked here and again once the amount is priced;
  // the payer is told to choose another coin, never the store's balance or limit.
  const rail = await checkFeeBalanceForPayer(true, () =>
    resolveRailSettlement({
      merchant,
      networkKey,
      currency,
      netConfig,
      assetConfig,
      runtime,
      isFeeSettlement: false,
    })
  );

  const isOpenAmount = Number(invoice.allow_open_amount) === 1;
  let baseAmount = Number(invoice.base_amount);
  let pegAmount: number | undefined;
  if (!isOpenAmount) {
    const amountCurrency: "USD" | "EUR" =
      invoice.amount_currency === "EUR" ? "EUR" : "USD";
    const requested = Number(invoice.requested_amount ?? invoice.base_amount);
    const eurUsdRate =
      amountCurrency === "EUR" || currency === "EURC"
        ? await getEurUsdRateOrPause()
        : null;
    const amounts = resolveInvoiceAmounts({
      currency,
      amount: requested,
      amountCurrency,
      eurUsdRate,
    });
    baseAmount = amounts.baseAmountUsd;
    pegAmount = amounts.pegAmount;
    // The chosen coin's own limits apply to the amount as it is now valued.
    const outside = railLimitViolationInConfig(runtime, networkKey, currency, baseAmount);
    if (outside) throw outside;
  }

  const createdBlock = await getCurrentBlockNumberSafe(networkKey);
  // A priced invoice gets a full payment window from now. An open amount keeps
  // the link's lifetime until the customer enters the amount.
  const windowEnd = Date.now() + runtime.invoiceExpiryMinutes * 60 * 1000;
  const expiresAt = isOpenAmount
    ? invoice.expires_at
    : new Date(Math.max(Date.parse(invoice.expires_at), windowEnd)).toISOString();

  const { result: updated } = await writeWithUniqueAmount(
    async (excludeUnits) => {
      if (isOpenAmount) return null;
      const locked = await computeLockedAmountsForChain({
        networkKey,
        currency,
        decimals: assetConfig.decimals,
        baseAmountUsd: baseAmount,
        pegAmount,
        feePercent: rail.feePercent,
        resolvedMode: rail.resolvedMode,
        merchantWallet: rail.merchantWallet,
        treasuryWallet: rail.normalizedTreasury,
        routerAddress: rail.normalizedRouter,
        btcFeeMode: runtime.btcFeeMode,
        kind: "payment",
        excludeUnits,
        invoiceId: invoice.id,
      });
      await checkFeeBalanceForPayer(true, () =>
        assertFeeBalanceAllowsPricedRail({
          userId: merchant.user_id,
          network: networkKey,
          railMode: rail.resolvedMode,
          locked,
          runtime,
          merchantWallet: rail.merchantWallet,
          treasuryWallet: rail.platformTreasury,
        })
      );
      return locked;
    },
    async (locked) => {
      const resolvedMode = locked ? locked.effectiveMode : rail.resolvedMode;
      const splitKept = resolvedMode === "router_split";
      return queryOne<InvoiceRow>(
        `UPDATE invoices
         SET network = $1, currency = $2, payment_family = $3,
             token_address = $4, token_decimals = $5, settlement_mode = $6,
             merchant_wallet = $7, treasury_wallet = $8, router_address = $9,
             base_amount = $10, pay_amount = $11, pay_amount_units = $12,
             fee_percent = $13, fee_amount = $14, merchant_amount = $15,
             micro_offset = $16, created_block = $17, expires_at = $18
         WHERE id = $19 AND customer_rail = 1 AND status = 'pending' AND tx_hash IS NULL
         RETURNING *`,
        [
          networkKey,
          currency,
          rail.family,
          assetConfig.address,
          assetConfig.decimals,
          resolvedMode,
          rail.merchantWallet,
          splitKept ? rail.normalizedTreasury : "",
          splitKept ? rail.normalizedRouter : null,
          baseAmount,
          locked ? locked.payAmount : "0.00",
          locked ? locked.payAmountUnits : "0",
          locked ? locked.effectiveFeePercent : 0,
          locked ? locked.feeAmountUsd : "0.00",
          locked ? locked.merchantAmountUsd : "0.00",
          locked ? locked.microOffset : 0,
          createdBlock,
          expiresAt,
          invoice.id,
        ]
      );
    }
  );
  if (!updated) {
    throw new Error(
      "The invoice changed while you were choosing. Reload the page and try again."
    );
  }
  return updated;
}

/**
 * Clears the customer's choice so another network and coin can be picked. Only
 * while nothing has been paid: once a transaction is seen the choice is final.
 */
export async function resetInvoiceRail(invoiceId: string): Promise<InvoiceRow> {
  const row = await queryOne<InvoiceRow>(
    `UPDATE invoices
     SET network = NULL, currency = NULL, payment_family = 'evm',
         token_address = '', token_decimals = 0, settlement_mode = 'direct_p2p',
         merchant_wallet = '', treasury_wallet = '', router_address = NULL,
         pay_amount = '0.00', pay_amount_units = '0', fee_percent = 0,
         fee_amount = '0.00', merchant_amount = '0.00', micro_offset = 0,
         created_block = NULL
     WHERE id = $1 AND customer_rail = 1 AND status = 'pending' AND tx_hash IS NULL
     RETURNING *`,
    [invoiceId]
  );
  if (!row) {
    throw new Error("The network and coin of this invoice can no longer change.");
  }
  return row;
}

export interface CustomerRailOption {
  network: NetworkKey;
  currency: SupportedCurrency;
  network_name: string;
  token_standard: string;
  gas_symbol: string;
  finality_label: string;
  network_fee_label: string;
  /** What the customer would send, or null when they enter the amount later. */
  pay_amount: string | null;
  /**
   * False when the figure is not final: a price quote for SOL or BTC, or a
   * transfer whose exact, unique amount is set on the next step.
   */
  pay_amount_exact: boolean;
  available: boolean;
  /** Why an option cannot be chosen now. Never says anything about the store's account. */
  reason: string | null;
}

/**
 * What the customer is offered on the checkout page: every network and coin
 * this store has a payout address for, within the invoice's limits, each with
 * the amount to send and whether it can be chosen right now.
 */
export async function listCustomerRailOptions(
  invoice: InvoiceRow
): Promise<CustomerRailOption[]> {
  const runtime = await getRuntimeConfig();
  const merchant = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );
  if (!merchant) return [];

  const isOpenAmount = Number(invoice.allow_open_amount) === 1;
  const amountCurrency: "USD" | "EUR" =
    invoice.amount_currency === "EUR" ? "EUR" : "USD";
  const requested = Number(invoice.requested_amount ?? invoice.base_amount);
  let eurUsdRate: number | null = null;
  const eurRate = async () => (eurUsdRate ??= await getEurUsdRate());

  // The invoice's value in USD, for the coins' limits: the stated dollars, or
  // the euros at the current rate (the value recorded at creation without one).
  let amountUsd: number | null = null;
  if (!isOpenAmount) {
    if (amountCurrency === "EUR") {
      try {
        amountUsd = roundCents(requested * (await eurRate()));
      } catch {
        amountUsd = Number(invoice.base_amount);
      }
    } else {
      amountUsd = roundCents(requested);
    }
  }

  const options: CustomerRailOption[] = [];
  for (const { network, currency } of candidateRails({
    network: invoice.rail_network_filter,
    currency: invoice.rail_currency_filter,
  })) {
    const netConfig = ALL_SUPPORTED_NETWORKS[network];
    const assetConfig = netConfig.assets[currency];
    // A network the store has no payout address for is not offered at all.
    if (
      !assetConfig ||
      !isValidPayoutAddressForNetwork(getMerchantWalletForNetwork(merchant, network), network)
    ) {
      continue;
    }
    const option: CustomerRailOption = {
      network,
      currency,
      network_name: netConfig.name,
      token_standard: tokenStandardFor(network, currency),
      gas_symbol: netConfig.nativeSymbol,
      finality_label: netConfig.avgFinalityLabel,
      network_fee_label: netConfig.avgGasUsd,
      pay_amount: null,
      pay_amount_exact: true,
      available: true,
      reason: null,
    };
    if (!isRailEnabledInConfig(runtime, network, currency)) {
      options.push({ ...option, available: false, reason: "Paused at the moment" });
      continue;
    }
    if (
      amountUsd !== null &&
      railLimitViolationInConfig(runtime, network, currency, amountUsd)
    ) {
      options.push({ ...option, available: false, reason: "Not available for this amount" });
      continue;
    }
    let rail: RailSettlement;
    try {
      rail = await resolveRailSettlement({
        merchant,
        networkKey: network,
        currency,
        netConfig,
        assetConfig,
        runtime,
        isFeeSettlement: false,
      });
    } catch {
      options.push({ ...option, available: false, reason: "Not available at the moment" });
      continue;
    }
    if (!isOpenAmount) {
      try {
        if (isPriceQuotedCurrency(currency)) {
          const usd =
            amountCurrency === "EUR"
              ? roundCents(requested * (await eurRate()))
              : roundCents(requested);
          const converted = await convertUsdToNativeAssetUnits({
            usdAmount: usd,
            currency,
          });
          option.pay_amount = converted.payAmountFormatted;
          option.pay_amount_exact = false;
        } else {
          const rate =
            amountCurrency === "EUR" || currency === "EURC" ? await eurRate() : null;
          option.pay_amount = resolveInvoiceAmounts({
            currency,
            amount: requested,
            amountCurrency,
            eurUsdRate: rate,
          }).pegAmount.toFixed(2);
          // A transfer without the router is given a unique amount on the next step.
          option.pay_amount_exact = !(
            rail.resolvedMode === "direct_p2p" && network !== "solana"
          );
        }
      } catch (err) {
        options.push({
          ...option,
          available: false,
          reason:
            err instanceof CoinAmountTooSmallError
              ? "Amount too small for this coin"
              : "Price not available at the moment",
        });
        continue;
      }
    }
    options.push(option);
  }
  return options;
}
