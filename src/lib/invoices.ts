import { z } from "zod";
import {
  execute,
  allocateDirectP2pMicroAmount,
  expireOverdueInvoices,
  queryOne,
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
import { getRuntimeConfig, type ResolvedRuntimeConfig } from "./runtime-config";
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
  PriceFeedUnavailableError,
  convertUsdToNativeAssetUnits,
  getEurUsdRate,
} from "./price-feed";
import {
  getRouterOnChainFeePercent,
  isTokenWhitelistedOnRouter,
} from "./router-onchain";
import { optionalCallbackUrl } from "./callback-url-schema";
import { isTestnetEnabled } from "./testnet";
import { generateId, sanitizePlainText } from "./security";
import { assertFeeBalanceAllowsRail } from "./fee-ledger-store";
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

export class CheckoutPausedError extends Error {
  public readonly statusCode = 503;
  public readonly code: "CHECKOUT_PAUSED" | "CHAIN_PAUSED" | "PRICE_UNAVAILABLE";

  constructor(
    message: string,
    code:
      | "CHECKOUT_PAUSED"
      | "CHAIN_PAUSED"
      | "PRICE_UNAVAILABLE" = "CHECKOUT_PAUSED"
  ) {
    super(message);
    this.name = "CheckoutPausedError";
    this.code = code;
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
  metadata: z.record(z.string(), z.unknown()).optional(),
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

export async function getPlatformChainConfig(network: NetworkKey) {
  const runtime = await getRuntimeConfig();
  const feePercent = runtime.effectiveFeePercent;

  if (network === "solana") {
    const solTreasury = (runtime.treasuries.solana || "").trim();
    return {
      feePercent,
      treasuryWallet: isValidSolanaAddress(solTreasury) ? solTreasury : "",
      routerAddress: "",
    };
  }

  if (network === "bitcoin") {
    const btcTreasury = (runtime.treasuries.bitcoin || "").trim();
    return {
      feePercent,
      treasuryWallet: isValidBitcoinAddress(btcTreasury) ? btcTreasury : "",
      routerAddress: "",
    };
  }

  // Paid straight to the merchant with no on-chain split: the fee goes on
  // the merchant's fee balance (fee-ledger.ts).
  if (network === "litecoin" || network === "dogecoin" || network === "tron") {
    return { feePercent, treasuryWallet: "", routerAddress: "" };
  }

  const evmKey = network as EvmNetworkKey;
  const rawTreasury = runtime.treasuries[evmKey];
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
    treasuryWallet: isConfiguredNonPlaceholderEvmTreasury(rawTreasury)
      ? normalizeAddress(rawTreasury)
      : "",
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
}): Promise<{
  effectiveMode: "router_split" | "direct_p2p";
  effectiveFeePercent: number;
  microOffset: number;
  payAmount: string;
  payAmountUnits: string;
  feeAmountUsd: string;
  merchantAmountUsd: string;
}> {
  let microOffset = 0;
  let payAmount = "0.00";
  let payAmountUnits = "0";

  if (isPriceQuotedCurrency(params.currency)) {
    // No live price means no invoice: the amount is never guessed.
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
  } else if (
    params.networkKey === "solana" ||
    params.resolvedMode === "router_split"
  ) {
    payAmount = (params.pegAmount ?? params.baseAmountUsd).toFixed(2);
    payAmountUnits = toTokenSmallestUnits(
      payAmount,
      params.decimals
    ).toString();
  } else {
    const allocated = await allocateDirectP2pMicroAmount({
      merchantWallet: params.merchantWallet,
      network: params.networkKey,
      currency: params.currency,
      baseAmount: params.pegAmount ?? params.baseAmountUsd,
    });
    microOffset = allocated.microOffset;
    payAmount = allocated.payAmount;
    payAmountUnits = toTokenSmallestUnits(
      allocated.payAmount,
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
  };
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

const roundCents = (value: number): number => Math.round(value * 100) / 100;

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
}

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
}): Promise<RailSettlement> {
  const { merchant, networkKey, currency, netConfig, assetConfig, runtime, isFeeSettlement } = params;

  if (netConfig.isTestnet && !isTestnetEnabled()) {
    throw new Error("Testnet invoices are disabled in current configuration.");
  }

  let feeSettlementTreasury = "";
  if (isFeeSettlement) {
    if (getChainFamily(networkKey) !== "evm") {
      throw new Error(
        "The fee balance is paid in USDC or USDT on Base, Polygon, Arbitrum or BNB Smart Chain."
      );
    }
    feeSettlementTreasury = (await getPlatformChainConfig(networkKey))
      .treasuryWallet;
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
  } else {
    const hasBtcTreasury =
      runtime.btcFeeMode === "atomic_multi_output" &&
      isValidBitcoinAddress(treasuryWallet) &&
      normalizeAddressForAml(treasuryWallet, "bitcoin") !==
        normalizeAddressForAml(merchantWallet, "bitcoin") &&
      feePercent > 0;
    resolvedMode = hasBtcTreasury ? "router_split" : "direct_p2p";
    normalizedTreasury = hasBtcTreasury ? treasuryWallet.trim() : "";
  }

  if (!isFeeSettlement) {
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
  };
}

export async function createInvoiceForMerchant(
  merchant: MerchantRow,
  input: CreateInvoiceInput,
  /**
   * Set by server code only, never from a request. `feeSettlement` creates the
   * invoice a merchant uses to pay their fee balance: it is paid straight into
   * the platform treasury and carries no fee of its own.
   */
  options?: { feeSettlement?: boolean }
) {
  await expireOverdueInvoices();
  const runtime = await getRuntimeConfig();

  if (runtime.maintenanceCheckoutPaused) {
    throw new CheckoutPausedError(
      runtime.maintenanceMessage,
      "CHECKOUT_PAUSED"
    );
  }

  if (!input.network || !input.currency) {
    if (options?.feeSettlement) {
      throw new Error("A fee payment needs a network and a coin.");
    }
    return createCustomerRailInvoice(merchant, input, runtime);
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

  // Euros enter in two ways: the amount may be stated in EUR, and EURC is paid
  // in euros. Either needs the live rate; without one there is no invoice.
  const amountCurrency = input.amount_currency ?? "USD";
  let eurUsdRate: number | null = null;
  if (amountCurrency === "EUR" || currency === "EURC") {
    eurUsdRate = await getEurUsdRateOrPause();
  }
  const amounts = resolveInvoiceAmounts({
    currency,
    amount: input.amount,
    amountCurrency,
    eurUsdRate,
  });

  const isOpenAmountCheck = Boolean(input.allow_open_amount);
  if (!isOpenAmountCheck) {
    if (amounts.baseAmountUsd < runtime.minInvoiceUsd) {
      throw new Error(
        `Minimum invoice amount is $${runtime.minInvoiceUsd.toFixed(2)}.`
      );
    }
    if (amounts.baseAmountUsd > runtime.maxInvoiceUsd) {
      throw new Error(
        `Maximum single invoice amount is $${runtime.maxInvoiceUsd.toLocaleString("en-US")}.`
      );
    }
  }

  const isFeeSettlement = Boolean(options?.feeSettlement);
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
  let { resolvedMode, normalizedTreasury, normalizedRouter } = rail;

  const invoiceId = generateId("inv");
  const invoiceBytes32 = invoiceIdToBytes32(invoiceId);
  const isOpenAmount = Boolean(input.allow_open_amount);

  let baseAmount = 0;
  let microOffset = 0;
  let payAmount = "0.00";
  let payAmountUnits = "0";
  let effectiveFeePercent = resolvedMode === "router_split" ? feePercent : 0;
  let feeAmount = "0.00";
  let merchantAmount = "0.00";

  if (!isOpenAmount) {
    baseAmount = amounts.baseAmountUsd;
    const locked = await computeLockedAmountsForChain({
      networkKey,
      currency,
      decimals: assetConfig.decimals,
      baseAmountUsd: baseAmount,
      pegAmount: amounts.pegAmount,
      feePercent,
      resolvedMode,
      merchantWallet,
      treasuryWallet: normalizedTreasury,
      routerAddress: normalizedRouter,
      btcFeeMode: runtime.btcFeeMode,
    });
    resolvedMode = locked.effectiveMode;
    if (resolvedMode === "direct_p2p") {
      normalizedTreasury = "";
      normalizedRouter = null;
    }
    effectiveFeePercent = locked.effectiveFeePercent;
    microOffset = locked.microOffset;
    payAmount = locked.payAmount;
    payAmountUnits = locked.payAmountUnits;
    feeAmount = locked.feeAmountUsd;
    merchantAmount = locked.merchantAmountUsd;
  } else {
    effectiveFeePercent = 0;
  }

  const createdBlock = await getCurrentBlockNumberSafe(networkKey);
  const now = new Date();
  const ttlMs = isOpenAmount
    ? 30 * 24 * 60 * 60 * 1000
    : runtime.invoiceExpiryMinutes * 60 * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs);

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

  await execute(
    `INSERT INTO invoices (
      id, merchant_id, order_id, base_amount, pay_amount, pay_amount_units,
      fee_percent, fee_amount, merchant_amount, currency, network, payment_family,
      token_address, token_decimals, settlement_mode, merchant_wallet,
      treasury_wallet, router_address, invoice_bytes32, micro_offset,
      status, tx_hash, payer_wallet, confirmations, callback_url,
      success_url, metadata_json, allow_open_amount, description,
      paid_at, expires_at, created_at, created_block, kind
    ) VALUES (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9, $10, $11, $12,
      $13, $14, $15, $16,
      $17, $18, $19, $20,
      'pending', NULL, NULL, 0, $21,
      $22, $23, $24, $25,
      NULL, $26, $27, $28, $29
    )`,
    [
      invoiceId,
      merchant.id,
      sanitizePlainText(input.order_id, 128),
      baseAmount,
      payAmount,
      payAmountUnits,
      effectiveFeePercent,
      feeAmount,
      merchantAmount,
      currency,
      networkKey,
      family,
      assetConfig.address,
      assetConfig.decimals,
      resolvedMode,
      merchantWallet,
      normalizedTreasury,
      normalizedRouter,
      invoiceBytes32,
      microOffset,
      callbackUrl,
      successUrl,
      input.metadata ? JSON.stringify(input.metadata).slice(0, 4000) : null,
      isOpenAmount ? 1 : 0,
      cleanDescription,
      expiresAt.toISOString(),
      now.toISOString(),
      createdBlock,
      isFeeSettlement ? "fee_settlement" : "payment",
    ]
  );

  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io"
  ).replace(/\/$/, "");

  const createdRow = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoiceId]
  );
  if (!createdRow || !isRailLocked(createdRow)) {
    throw new Error("Failed to read back created invoice.");
  }
  if (!isFeeSettlement) {
    deferTask("notify-invoice-created", () => notifyInvoiceCreated(createdRow.id));
  }

  const publicSerialized = await serializeInvoicePublic(
    createdRow,
    merchant.name
  );

  return {
    invoice: createdRow,
    responsePayload: {
      invoice_id: createdRow.id,
      order_id: createdRow.order_id,
      description: createdRow.description,
      allow_open_amount: Number(createdRow.allow_open_amount) === 1,
      status: createdRow.status,
      payment_url: `${baseUrl}/pay/${createdRow.id}`,
      expires_at: createdRow.expires_at,
      created_at: createdRow.created_at,
      checkout_mode: "fixed" as const,
      payment_instructions: {
        settlement_mode: createdRow.settlement_mode,
        payment_family: publicSerialized.payment_family,
        network: createdRow.network,
        network_name: netConfig.name,
        chain_id: netConfig.chainId,
        currency: createdRow.currency,
        token_address: createdRow.token_address,
        token_decimals: Number(createdRow.token_decimals),
        base_amount: Number(createdRow.base_amount),
        pay_amount: createdRow.pay_amount,
        pay_amount_units: createdRow.pay_amount_units,
        fee_percent: Number(createdRow.fee_percent),
        fee_amount: createdRow.fee_amount,
        merchant_amount: createdRow.merchant_amount,
        merchant_pay_amount: publicSerialized.merchant_pay_amount,
        fee_pay_amount: publicSerialized.fee_pay_amount,
        merchant_amount_units: publicSerialized.merchant_amount_units,
        fee_amount_units: publicSerialized.fee_amount_units,
        merchant_wallet: createdRow.merchant_wallet,
        treasury_wallet: publicSerialized.treasury_wallet,
        router_address: createdRow.router_address,
        invoice_bytes32: createdRow.invoice_bytes32,
        solana_reference: publicSerialized.solana_reference,
        payment_memo: publicSerialized.payment_memo,
      },
    },
  };
}

/**
 * Locks a client-entered USD amount onto an open-amount invoice (`allow_open_amount === 1`)
 * and starts the 30-minute deterministic payment window.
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

  const invoice = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoiceId]
  );

  if (!invoice) {
    throw new Error("Invoice not found.");
  }

  if (invoice.status !== "pending" || Number(invoice.allow_open_amount) !== 1) {
    throw new Error("Invoice amount is already locked or settled.");
  }
  if (!isRailLocked(invoice)) {
    throw new Error("Choose a network and coin before entering the amount.");
  }

  const baseAmount = Math.round(clientAmount * 100) / 100;
  const { feePercent, treasuryWallet, routerAddress } =
    await getPlatformChainConfig(invoice.network);

  // A payment link opened before the fee balance reached its limit must not
  // keep taking payments on a paused rail.
  const owner = await queryOne<{ user_id: string }>(
    "SELECT user_id FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );
  if (owner && invoice.kind !== "fee_settlement") {
    await assertFeeBalanceAllowsRail({
      userId: owner.user_id,
      network: invoice.network,
      family: getChainFamily(invoice.network),
      resolvedMode: invoice.settlement_mode,
      platformFeePercent: runtime.effectiveFeePercent,
      merchantWallet: invoice.merchant_wallet,
      treasuryWallet,
    });
  }

  const locked = await computeLockedAmountsForChain({
    networkKey: invoice.network,
    currency: invoice.currency,
    decimals: Number(invoice.token_decimals),
    baseAmountUsd: baseAmount,
    // The payer of an open-amount link enters dollars; for EURC that is turned
    // into euros at the live rate.
    pegAmount:
      invoice.currency === "EURC"
        ? resolveInvoiceAmounts({
            currency: invoice.currency,
            amount: baseAmount,
            amountCurrency: "USD",
            eurUsdRate: await getEurUsdRateOrPause(),
          }).pegAmount
        : undefined,
    feePercent,
    resolvedMode: invoice.settlement_mode,
    merchantWallet: invoice.merchant_wallet,
    treasuryWallet: invoice.treasury_wallet || treasuryWallet,
    routerAddress: invoice.router_address || routerAddress || null,
    btcFeeMode: runtime.btcFeeMode,
  });

  const createdBlock = await getCurrentBlockNumberSafe(invoice.network);
  const expiresAt = new Date(
    Date.now() + runtime.invoiceExpiryMinutes * 60 * 1000
  ).toISOString();

  await execute(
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
         created_block = COALESCE($12, created_block)
     WHERE id = $13 AND status = 'pending' AND allow_open_amount = 1`,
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

  const updated = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoice.id]
  );
  if (!updated) {
    throw new Error("Invoice disappeared during lock.");
  }
  return updated;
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
  const btcFeeModeSetting = runtime.btcFeeMode;

  const hasConfiguredEvmSplit =
    family === "evm" &&
    invoice.settlement_mode === "router_split" &&
    Boolean(invoice.router_address && isValidEvmAddress(invoice.router_address)) &&
    isConfiguredNonPlaceholderEvmTreasury(treasuryClean) &&
    normalizeAddress(treasuryClean) !== normalizeAddress(invoice.merchant_wallet) &&
    feePercentNum > 0;

  const splitActive =
    family === "evm"
      ? hasConfiguredEvmSplit
      : family === "solana"
        ? hasDistinctNonEvmTreasury && invoice.settlement_mode === "router_split"
        : hasDistinctNonEvmTreasury &&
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

/** The networks and coins a store can be paid with now, within the given limits. */
function railsOfferedByStore(
  merchant: MerchantRow,
  runtime: ResolvedRuntimeConfig,
  filters: { network?: string | null; currency?: string | null }
): Array<{ network: NetworkKey; currency: SupportedCurrency }> {
  return candidateRails(filters).filter(
    ({ network }) =>
      Boolean(runtime.chainEnabled[network]) &&
      isValidPayoutAddressForNetwork(getMerchantWalletForNetwork(merchant, network), network)
  );
}

/**
 * Creates an invoice without a network and coin: the customer picks them on the
 * checkout page. The amount, limits, links and lifetime are set as for any
 * invoice; everything that depends on the network stays empty until then.
 */
async function createCustomerRailInvoice(
  merchant: MerchantRow,
  input: CreateInvoiceInput,
  runtime: ResolvedRuntimeConfig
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
  // An open amount is typed by the customer, in dollars, on the checkout page.
  const amountCurrency: "USD" | "EUR" =
    !isOpenAmount && input.amount_currency === "EUR" ? "EUR" : "USD";
  let baseAmountUsd = 0;
  let requestedAmount: number | null = null;
  if (!isOpenAmount) {
    const eurUsdRate = amountCurrency === "EUR" ? await getEurUsdRateOrPause() : null;
    baseAmountUsd = resolveInvoiceAmounts({
      currency: "USDC",
      amount: input.amount,
      amountCurrency,
      eurUsdRate,
    }).baseAmountUsd;
    requestedAmount = roundCents(Number(input.amount) || 0);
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

  const offered = railsOfferedByStore(merchant, runtime, {
    network: networkFilter,
    currency: currencyFilter,
  });
  if (offered.length === 0) {
    throw new Error(
      networkFilter || currencyFilter
        ? "This store cannot be paid with the network or coin chosen: add the matching payout address in Store Settings, or leave the choice to the customer."
        : "This store has no payout address on a network that is open right now. Add one in Store Settings."
    );
  }

  const invoiceId = generateId("inv");
  const now = new Date();
  const ttlMs = isOpenAmount
    ? 30 * 24 * 60 * 60 * 1000
    : runtime.invoiceExpiryMinutes * 60 * 1000;
  const expiresAt = new Date(now.getTime() + ttlMs);
  const callbackUrl =
    (input.callback_url && input.callback_url.trim()) ||
    merchant.callback_url ||
    null;
  const successUrl =
    (input.success_url && input.success_url.trim()) || null;
  const cleanDescription = input.description?.trim()
    ? sanitizePlainText(input.description, 240)
    : null;

  // payment_family keeps its column default until the network is known; nothing
  // reads it from the row (the family is always derived from the network).
  await execute(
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
      sanitizePlainText(input.order_id, 128),
      baseAmountUsd,
      invoiceIdToBytes32(invoiceId),
      callbackUrl,
      successUrl,
      input.metadata ? JSON.stringify(input.metadata).slice(0, 4000) : null,
      isOpenAmount ? 1 : 0,
      cleanDescription,
      expiresAt.toISOString(),
      now.toISOString(),
      networkFilter,
      currencyFilter,
      amountCurrency,
      requestedAmount,
    ]
  );

  const createdRow = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoiceId]
  );
  if (!createdRow) {
    throw new Error("Failed to read back created invoice.");
  }
  deferTask("notify-invoice-created", () => notifyInvoiceCreated(createdRow.id));

  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io"
  ).replace(/\/$/, "");

  return {
    invoice: createdRow,
    responsePayload: {
      invoice_id: createdRow.id,
      order_id: createdRow.order_id,
      description: createdRow.description,
      allow_open_amount: isOpenAmount,
      status: createdRow.status,
      payment_url: `${baseUrl}/pay/${createdRow.id}`,
      expires_at: createdRow.expires_at,
      created_at: createdRow.created_at,
      checkout_mode: "customer_selects_rail" as const,
      base_amount: Number(createdRow.base_amount),
      amount_currency: amountCurrency,
      requested_amount: requestedAmount,
      customer_choice: {
        network: networkFilter,
        currency: currencyFilter,
        offered,
      },
      // Known once the customer chooses; read the invoice again to get them.
      payment_instructions: null,
    },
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

  const invoice = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoiceId]
  );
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
  if (!runtime.chainEnabled[networkKey]) {
    throw new CheckoutPausedError(
      `Payments on ${netConfig.name} are paused at the moment. Choose another network.`,
      "CHAIN_PAUSED"
    );
  }

  const merchant = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );
  if (!merchant) {
    throw new Error("Merchant store not found.");
  }

  const rail = await resolveRailSettlement({
    merchant,
    networkKey,
    currency,
    netConfig,
    assetConfig,
    runtime,
    isFeeSettlement: false,
  });

  const isOpenAmount = Number(invoice.allow_open_amount) === 1;
  let resolvedMode = rail.resolvedMode;
  let normalizedTreasury = rail.normalizedTreasury;
  let normalizedRouter = rail.normalizedRouter;
  let baseAmount = Number(invoice.base_amount);
  let payAmount = "0.00";
  let payAmountUnits = "0";
  let effectiveFeePercent = 0;
  let feeAmount = "0.00";
  let merchantAmount = "0.00";
  let microOffset = 0;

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
    const locked = await computeLockedAmountsForChain({
      networkKey,
      currency,
      decimals: assetConfig.decimals,
      baseAmountUsd: baseAmount,
      pegAmount: amounts.pegAmount,
      feePercent: rail.feePercent,
      resolvedMode: rail.resolvedMode,
      merchantWallet: rail.merchantWallet,
      treasuryWallet: rail.normalizedTreasury,
      routerAddress: rail.normalizedRouter,
      btcFeeMode: runtime.btcFeeMode,
    });
    resolvedMode = locked.effectiveMode;
    if (resolvedMode === "direct_p2p") {
      normalizedTreasury = "";
      normalizedRouter = null;
    }
    effectiveFeePercent = locked.effectiveFeePercent;
    payAmount = locked.payAmount;
    payAmountUnits = locked.payAmountUnits;
    feeAmount = locked.feeAmountUsd;
    merchantAmount = locked.merchantAmountUsd;
    microOffset = locked.microOffset;
  }

  const createdBlock = await getCurrentBlockNumberSafe(networkKey);
  // A priced invoice gets a full payment window from now. An open amount keeps
  // the link's lifetime until the customer enters the amount.
  const windowEnd = Date.now() + runtime.invoiceExpiryMinutes * 60 * 1000;
  const expiresAt = isOpenAmount
    ? invoice.expires_at
    : new Date(Math.max(Date.parse(invoice.expires_at), windowEnd)).toISOString();

  const updated = await queryOne<InvoiceRow>(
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
      normalizedTreasury,
      normalizedRouter,
      baseAmount,
      payAmount,
      payAmountUnits,
      effectiveFeePercent,
      feeAmount,
      merchantAmount,
      microOffset,
      createdBlock,
      expiresAt,
      invoice.id,
    ]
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
    if (!runtime.chainEnabled[network]) {
      options.push({ ...option, available: false, reason: "Paused at the moment" });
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
            rail.family === "evm" && rail.resolvedMode === "direct_p2p"
          );
        }
      } catch {
        options.push({ ...option, available: false, reason: "Price not available at the moment" });
        continue;
      }
    }
    options.push(option);
  }
  return options;
}
