import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
  getPlatformSettings,
  getSystemSettingsMap,
  logAdminAudit,
  logSecurityEvent,
  queryOne,
  setSystemSetting,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { issueOtpChallenge } from "@/lib/auth-server";
import {
  isValidBitcoinAddress,
  isValidEvmAddress,
  isValidSolanaAddress,
  normalizeAddress,
} from "@/lib/chains";
import {
  isValidDogecoinAddress,
  isValidLitecoinAddress,
  isValidTronAddress,
} from "@/lib/chain-constants";
import { invalidateRpcPoolCache } from "@/lib/rpc-manager";
import { getMultiChainAdminSettingsView } from "@/lib/admin-multichain-settings";
import {
  detectTreasuryWarnings,
  getRuntimeConfig,
  invalidateRuntimeConfigCache,
  type ResolvedRuntimeConfig,
} from "@/lib/runtime-config";
import { encryptAesGcm, extractClientIp } from "@/lib/security";
import { verifyAdminStepUp } from "@/lib/totp";
import {
  DEFAULT_FEE_LIMIT_PREVIEW_SQL,
  FeeBalanceLimitUsdSchema,
  planPlatformFeeLimitSave,
  roundLimitUsd,
} from "@/lib/admin-merchant-detail";
import { FEE_BALANCE_LIMIT_SETTING_KEY } from "@/lib/fee-ledger";

/** The policy values the Kill-Switches & Fees form reads back. */
function policyFromRuntime(runtime: ResolvedRuntimeConfig) {
  return {
    platform_fee_bps: runtime.baseFeeBps,
    invoice_expiry_minutes: runtime.invoiceExpiryMinutes,
    min_invoice_usd: runtime.minInvoiceUsd,
    max_invoice_usd: runtime.maxInvoiceUsd,
    confirmations: runtime.confirmationsRequired,
    fee_balance_limit_usd: runtime.feeBalanceLimitUsd,
  };
}

/**
 * Warnings about the fee wallets the platform really uses (runtime config,
 * with environment fallbacks), the same ones the admin page shows.
 */
function warningsFromRuntime(runtime: ResolvedRuntimeConfig) {
  return detectTreasuryWarnings({
    treasury_base: runtime.treasuries.base,
    treasury_polygon: runtime.treasuries.polygon,
    treasury_arbitrum: runtime.treasuries.arbitrum,
    treasury_bsc: runtime.treasuries.bsc,
    treasury_solana_address: runtime.treasuries.solana,
    treasury_bitcoin_address: runtime.treasuries.bitcoin,
    treasury_litecoin_address: runtime.treasuries.litecoin,
    treasury_dogecoin_address: runtime.treasuries.dogecoin,
    treasury_tron_address: runtime.treasuries.tron,
  });
}

const NO_STORE = { "Cache-Control": "no-store" };

/**
 * GET ?fee_limit_preview=<amount>: of the accounts that follow the platform
 * default fee balance limit (no limit of their own), how many are at the
 * default in force now and how many would be at `amount`. Read only: the
 * confirmation shown before a lower default is saved uses it.
 */
async function feeLimitPreviewResponse(raw: string): Promise<NextResponse> {
  const text = raw.trim();
  const parsed = FeeBalanceLimitUsdSchema.safeParse(text === "" ? Number.NaN : Number(text));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Give the limit in US dollars." },
      { status: 400, headers: NO_STORE }
    );
  }
  try {
    const runtime = await getRuntimeConfig({ bypassCache: true });
    const proposedUsd = roundLimitUsd(parsed.data);
    const row = await queryOne<{ at_limit_now: number; at_limit_after: number }>(
      DEFAULT_FEE_LIMIT_PREVIEW_SQL,
      [runtime.feeBalanceLimitUsd, proposedUsd]
    );
    return NextResponse.json(
      {
        fee_limit_preview: {
          current_limit_usd: runtime.feeBalanceLimitUsd,
          proposed_limit_usd: proposedUsd,
          at_limit_now: Number(row?.at_limit_now ?? 0),
          at_limit_after: Number(row?.at_limit_after ?? 0),
        },
      },
      { headers: NO_STORE }
    );
  } catch (err) {
    console.error(
      "[Payvify Admin] Fee balance limit preview failed:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "The accounts at the limit could not be counted just now." },
      { status: 500, headers: NO_STORE }
    );
  }
}

export async function GET(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const feeLimitPreview = new URL(request.url).searchParams.get("fee_limit_preview");
  if (feeLimitPreview !== null) return feeLimitPreviewResponse(feeLimitPreview);

  const [settings, runtime] = await Promise.all([
    getPlatformSettings(),
    getRuntimeConfig({ bypassCache: true }),
  ]);
  const multichain = await getMultiChainAdminSettingsView({ platform: settings, runtime });
  const warnings = warningsFromRuntime(runtime);

  return NextResponse.json({
    ...settings,
    multichain,
    warnings,
    policy: policyFromRuntime(runtime),
  });
}

export async function POST() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const challenge = await issueOtpChallenge({
    user: guard.auth.user,
    purpose: "wallet_lock",
  });

  return NextResponse.json({
    challenge_id: challenge.challengeId,
    delivered_telegram: challenge.deliveredTelegram,
    message: challenge.deliveredTelegram
      ? "6-digit Wallet-Lock OTP sent to Telegram."
      : "Use your ADMIN_MASTER_PIN, Authenticator 6-digit code, or Recovery Code to confirm changes.",
  });
}

const optionalRouterSchema = z
  .string()
  .refine(
    (v) => v.trim() === "" || isValidEvmAddress(v.trim()),
    "Router contract must be empty or a valid 0x EVM address"
  );

const optionalHttpUrlSchema = z
  .string()
  .optional()
  .refine(
    (v) =>
      v === undefined ||
      v.trim() === "" ||
      /^https?:\/\/.+/i.test(v.trim()),
    "Must be empty or a valid http(s):// endpoint URL"
  );

const UpdateSettingsSchema = z.object({
  fee_percent: z
    .number()
    .min(0, "Minimum fee is 0.00%")
    .max(5.0, "Maximum platform fee cap is 5.00%")
    .optional(),
  platform_fee_bps: z
    .number()
    .int()
    .min(0, "Minimum fee is 0 bps")
    .max(500, "Maximum fee cap is 500 bps (5.00%)")
    .optional(),
  promo_zero_fee: z.boolean().optional(),
  invoice_expiry_minutes: z.number().int().min(5).max(1440).optional(),
  min_invoice_usd: z.number().min(0.1).max(100000).optional(),
  max_invoice_usd: z.number().min(1).max(10000000).optional(),
  whitelabel_surcharge_bps: z.number().int().min(0).max(200).optional(),
  whitelabel_free_threshold_usd: z.number().min(0).max(10000000).optional(),
  /**
   * The platform default fee balance limit: $1 to $100,000 in whole cents.
   * An account with a limit of its own (its merchant profile) is not affected.
   */
  fee_balance_limit_usd: FeeBalanceLimitUsdSchema.optional(),
  confirmations_base: z.number().int().min(1).max(64).optional(),
  confirmations_polygon: z.number().int().min(1).max(128).optional(),
  confirmations_arbitrum: z.number().int().min(1).max(64).optional(),
  confirmations_bsc: z.number().int().min(1).max(64).optional(),
  confirmations_solana: z.number().int().min(1).max(32).optional(),
  confirmations_bitcoin: z.number().int().min(1).max(12).optional(),
  confirmations_litecoin: z.number().int().min(1).max(24).optional(),
  confirmations_dogecoin: z.number().int().min(1).max(60).optional(),
  confirmations_base_sepolia: z.number().int().min(1).max(12).optional(),
  treasury_base: z
    .string()
    .refine(
      (v) => isValidEvmAddress(v.trim()),
      "Invalid Base EVM Treasury address"
    )
    .optional(),
  treasury_polygon: z
    .string()
    .refine(
      (v) => isValidEvmAddress(v.trim()),
      "Invalid Polygon EVM Treasury address"
    )
    .optional(),
  treasury_arbitrum: z
    .string()
    .refine(
      (v) => isValidEvmAddress(v.trim()),
      "Invalid Arbitrum EVM Treasury address"
    )
    .optional(),
  treasury_bsc: z
    .string()
    .refine(
      (v) => isValidEvmAddress(v.trim()),
      "Invalid BSC EVM Treasury address"
    )
    .optional(),
  treasury_base_sepolia: z
    .string()
    .refine(
      (v) => isValidEvmAddress(v.trim()),
      "Invalid Base Sepolia EVM Treasury address"
    )
    .optional(),
  router_base: optionalRouterSchema.optional(),
  router_polygon: optionalRouterSchema.optional(),
  router_arbitrum: optionalRouterSchema.optional(),
  router_bsc: optionalRouterSchema.optional(),
  router_base_sepolia: optionalRouterSchema.optional(),
  deployer_wallet_address: z
    .string()
    .optional()
    .refine(
      (v) =>
        v === undefined ||
        !/^(0x)?[a-fA-F0-9]{64}$/.test(v.trim()),
      "Private keys are strictly prohibited. Enter only a 42-character public 0x EVM address."
    )
    .refine(
      (v) =>
        v === undefined ||
        v.trim() === "" ||
        /^0x[a-fA-F0-9]{40}$/.test(v.trim()),
      "Gas / Deployer Wallet must be empty or a valid 0x EVM public address"
    ),
  solana_gas_wallet_address: z
    .string()
    .optional()
    .refine(
      (v) =>
        v === undefined || v.trim() === "" || isValidSolanaAddress(v.trim()),
      "Solana Gas Wallet must be empty or a valid public Solana address (never a private key)"
    ),
  treasury_solana_address: z
    .string()
    .optional()
    .refine(
      (v) =>
        v === undefined || v.trim() === "" || isValidSolanaAddress(v.trim()),
      "Solana Treasury Address must be empty or a valid 32-byte Base58 address"
    ),
  treasury_bitcoin_address: z
    .string()
    .optional()
    .refine(
      (v) =>
        v === undefined || v.trim() === "" || isValidBitcoinAddress(v.trim()),
      "Bitcoin Treasury Address must be empty or a valid Mainnet BTC address (bc1q / bc1p / 1 / 3)"
    ),
  treasury_litecoin_address: z
    .string()
    .max(120)
    .optional()
    .refine(
      (v) => v === undefined || v.trim() === "" || isValidLitecoinAddress(v.trim()),
      "The Litecoin fee wallet must be empty or a valid Litecoin address (ltc1, L or M)"
    ),
  treasury_dogecoin_address: z
    .string()
    .max(120)
    .optional()
    .refine(
      (v) => v === undefined || v.trim() === "" || isValidDogecoinAddress(v.trim()),
      "The Dogecoin fee wallet must be empty or a valid Dogecoin address (D, A or 9)"
    ),
  treasury_tron_address: z
    .string()
    .max(120)
    .optional()
    .refine(
      (v) => v === undefined || v.trim() === "" || isValidTronAddress(v.trim()),
      "The TRON fee wallet must be empty or a valid TRON address (T followed by 33 characters)"
    ),
  btc_fee_mode: z
    .enum(["direct_merchant_verified", "atomic_multi_output"])
    .optional(),
  btc_min_confirmations: z.number().int().min(1).max(12).optional(),
  solana_rpc_primary: optionalHttpUrlSchema,
  solana_rpc_secondary: optionalHttpUrlSchema,
  solana_rpc_tertiary: optionalHttpUrlSchema,
  bitcoin_api_primary: optionalHttpUrlSchema,
  bitcoin_api_secondary: optionalHttpUrlSchema,
  wallet_lock_otp: z.string().optional(),
  master_pin: z.string().optional(),
  two_fa_code: z.string().optional(),
});

export async function PUT(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = UpdateSettingsSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid settings payload.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  if (
    parsed.data.min_invoice_usd !== undefined &&
    parsed.data.max_invoice_usd !== undefined &&
    parsed.data.min_invoice_usd > parsed.data.max_invoice_usd
  ) {
    return NextResponse.json(
      { error: "min_invoice_usd cannot exceed max_invoice_usd." },
      { status: 400 }
    );
  }

  const [current, currentSys, runtimeBefore] = await Promise.all([
    getPlatformSettings(),
    getSystemSettingsMap(),
    getRuntimeConfig({ bypassCache: true }),
  ]);
  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");

  // A minimum sent alone must still fit under the maximum in force (and the
  // other way round); the runtime config would otherwise quietly raise the
  // maximum to the minimum.
  const nextMinUsd = parsed.data.min_invoice_usd ?? runtimeBefore.minInvoiceUsd;
  const nextMaxUsd = parsed.data.max_invoice_usd ?? runtimeBefore.maxInvoiceUsd;
  if (
    (parsed.data.min_invoice_usd !== undefined || parsed.data.max_invoice_usd !== undefined) &&
    nextMinUsd > nextMaxUsd
  ) {
    return NextResponse.json(
      {
        error: `The minimum invoice amount ($${nextMinUsd}) cannot be above the maximum ($${nextMaxUsd}).`,
      },
      { status: 400 }
    );
  }

  let resolvedBps =
    parsed.data.platform_fee_bps !== undefined
      ? parsed.data.platform_fee_bps
      : parsed.data.fee_percent !== undefined
        ? Math.round(parsed.data.fee_percent * 100)
        : Number(
            currentSys.platform_fee_bps || Math.round(current.fee_percent * 100)
          );

  const nextPromoZero =
    parsed.data.promo_zero_fee !== undefined
      ? parsed.data.promo_zero_fee
      : Number(current.promo_zero_fee) === 1;
  // During a zero-fee promotion the fee control used to show 0: a 0 sent
  // while the promotion stays on keeps the configured rate, so ending the
  // promotion brings the real fee back.
  const storedBaseBps = Number(
    currentSys.platform_fee_bps || Math.round(current.fee_percent * 100)
  );
  if (nextPromoZero && Math.round(resolvedBps) === 0 && storedBaseBps > 0) {
    resolvedBps = storedBaseBps;
  }
  const roundedFee = Math.round(resolvedBps) / 100;

  const normalizeOptional = (v: string | undefined, fallback: string) =>
    v === undefined ? fallback : v.trim() ? normalizeAddress(v.trim()) : "";

  const nextTreasuries = {
    treasury_base: parsed.data.treasury_base
      ? normalizeAddress(parsed.data.treasury_base.trim())
      : current.treasury_base,
    treasury_polygon: parsed.data.treasury_polygon
      ? normalizeAddress(parsed.data.treasury_polygon.trim())
      : current.treasury_polygon,
    treasury_arbitrum: parsed.data.treasury_arbitrum
      ? normalizeAddress(parsed.data.treasury_arbitrum.trim())
      : current.treasury_arbitrum,
    treasury_bsc: parsed.data.treasury_bsc
      ? normalizeAddress(parsed.data.treasury_bsc.trim())
      : current.treasury_bsc,
    treasury_base_sepolia: parsed.data.treasury_base_sepolia
      ? normalizeAddress(parsed.data.treasury_base_sepolia.trim())
      : current.treasury_base_sepolia,
    treasury_solana:
      parsed.data.treasury_solana_address !== undefined
        ? parsed.data.treasury_solana_address.trim()
        : currentSys.treasury_solana_address || "",
    treasury_bitcoin:
      parsed.data.treasury_bitcoin_address !== undefined
        ? parsed.data.treasury_bitcoin_address.trim()
        : currentSys.treasury_bitcoin_address || "",
    treasury_litecoin:
      parsed.data.treasury_litecoin_address !== undefined
        ? parsed.data.treasury_litecoin_address.trim()
        : currentSys.treasury_litecoin_address || "",
    treasury_dogecoin:
      parsed.data.treasury_dogecoin_address !== undefined
        ? parsed.data.treasury_dogecoin_address.trim()
        : currentSys.treasury_dogecoin_address || "",
    treasury_tron:
      parsed.data.treasury_tron_address !== undefined
        ? parsed.data.treasury_tron_address.trim()
        : currentSys.treasury_tron_address || "",
  };

  const nextRouters = {
    router_base: normalizeOptional(parsed.data.router_base, current.router_base),
    router_polygon: normalizeOptional(
      parsed.data.router_polygon,
      current.router_polygon
    ),
    router_arbitrum: normalizeOptional(
      parsed.data.router_arbitrum,
      current.router_arbitrum
    ),
    router_bsc: normalizeOptional(parsed.data.router_bsc, current.router_bsc),
    router_base_sepolia: normalizeOptional(
      parsed.data.router_base_sepolia,
      current.router_base_sepolia
    ),
  };

  const feeChanged =
    Math.abs(roundedFee - Number(current.fee_percent)) > 0.0001 ||
    (nextPromoZero ? 1 : 0) !== Number(current.promo_zero_fee);

  // Old and new address per network, for the audit trail. Addresses are
  // public; recording them is what makes a wallet change traceable.
  const treasuryChanges: Record<string, { from: string; to: string }> = {};
  const noteEvmChange = (
    target: Record<string, { from: string; to: string }>,
    network: string,
    from: string,
    to: string
  ) => {
    if ((from || "").toLowerCase() !== (to || "").toLowerCase()) {
      target[network] = { from: from || "", to: to || "" };
    }
  };
  noteEvmChange(treasuryChanges, "base", current.treasury_base, nextTreasuries.treasury_base);
  noteEvmChange(treasuryChanges, "polygon", current.treasury_polygon, nextTreasuries.treasury_polygon);
  noteEvmChange(treasuryChanges, "arbitrum", current.treasury_arbitrum, nextTreasuries.treasury_arbitrum);
  noteEvmChange(treasuryChanges, "bsc", current.treasury_bsc, nextTreasuries.treasury_bsc);
  noteEvmChange(
    treasuryChanges,
    "base_sepolia",
    current.treasury_base_sepolia,
    nextTreasuries.treasury_base_sepolia
  );
  for (const [network, settingKey, next] of [
    ["solana", "treasury_solana_address", nextTreasuries.treasury_solana],
    ["bitcoin", "treasury_bitcoin_address", nextTreasuries.treasury_bitcoin],
    ["litecoin", "treasury_litecoin_address", nextTreasuries.treasury_litecoin],
    ["dogecoin", "treasury_dogecoin_address", nextTreasuries.treasury_dogecoin],
    ["tron", "treasury_tron_address", nextTreasuries.treasury_tron],
  ] as const) {
    const before = (currentSys[settingKey] || "").trim();
    const after = next.trim();
    if (before !== after) treasuryChanges[network] = { from: before, to: after };
  }
  const treasuryChanged = Object.keys(treasuryChanges).length > 0;

  const nextDeployerWallet =
    parsed.data.deployer_wallet_address !== undefined
      ? parsed.data.deployer_wallet_address.trim()
        ? normalizeAddress(parsed.data.deployer_wallet_address.trim())
        : ""
      : currentSys.deployer_wallet_address || "";

  const deployerWalletChanged =
    nextDeployerWallet.toLowerCase() !==
    (currentSys.deployer_wallet_address || "").toLowerCase();

  const nextSolanaGasWallet =
    parsed.data.solana_gas_wallet_address !== undefined
      ? parsed.data.solana_gas_wallet_address.trim()
      : currentSys.solana_gas_wallet_address || "";
  const solanaGasWalletChanged =
    nextSolanaGasWallet !== (currentSys.solana_gas_wallet_address || "");
  // The treasury only receives fees; the gas wallet is the one that pays for
  // transactions. Keeping them apart is the point of having both.
  if (nextSolanaGasWallet && nextSolanaGasWallet === nextTreasuries.treasury_solana) {
    return NextResponse.json(
      {
        error:
          "The Solana gas wallet must be a different address from the Solana treasury.",
      },
      { status: 400 }
    );
  }

  const routerChanges: Record<string, { from: string; to: string }> = {};
  noteEvmChange(routerChanges, "base", current.router_base, nextRouters.router_base);
  noteEvmChange(routerChanges, "polygon", current.router_polygon, nextRouters.router_polygon);
  noteEvmChange(routerChanges, "arbitrum", current.router_arbitrum, nextRouters.router_arbitrum);
  noteEvmChange(routerChanges, "bsc", current.router_bsc, nextRouters.router_bsc);
  noteEvmChange(
    routerChanges,
    "base_sepolia",
    current.router_base_sepolia,
    nextRouters.router_base_sepolia
  );
  const routerChanged = Object.keys(routerChanges).length > 0;

  // These decide how payments are verified: fewer confirmations, another
  // Bitcoin fee mode or other RPC endpoints need the same step-up.
  const btcFeeModeChanged =
    parsed.data.btc_fee_mode !== undefined &&
    parsed.data.btc_fee_mode !== (currentSys.btc_fee_mode || "direct_merchant_verified");
  const confirmationKeys = [
    "confirmations_base",
    "confirmations_polygon",
    "confirmations_arbitrum",
    "confirmations_bsc",
    "confirmations_solana",
    "confirmations_base_sepolia",
    "confirmations_bitcoin",
    "confirmations_litecoin",
    "confirmations_dogecoin",
  ] as const;
  const confirmationChanges: Record<string, { from: string | null; to: number }> = {};
  for (const key of confirmationKeys) {
    const value = parsed.data[key];
    if (value !== undefined && String(value) !== String(currentSys[key] ?? "")) {
      confirmationChanges[key] = { from: currentSys[key] ?? null, to: value };
    }
  }
  if (
    parsed.data.btc_min_confirmations !== undefined &&
    String(parsed.data.btc_min_confirmations) !== String(currentSys.btc_min_confirmations ?? "")
  ) {
    confirmationChanges.btc_min_confirmations = {
      from: currentSys.btc_min_confirmations ?? null,
      to: parsed.data.btc_min_confirmations,
    };
  }
  const confirmationsChanged = Object.keys(confirmationChanges).length > 0;
  // The white-label surcharge is a fee: changing it needs the same step-up.
  const whitelabelChanged =
    (parsed.data.whitelabel_surcharge_bps !== undefined &&
      String(parsed.data.whitelabel_surcharge_bps) !== String(currentSys.whitelabel_surcharge_bps ?? "50")) ||
    (parsed.data.whitelabel_free_threshold_usd !== undefined &&
      String(parsed.data.whitelabel_free_threshold_usd) !== String(currentSys.whitelabel_free_threshold_usd ?? "20000"));
  const rpcEndpointsChanged = (
    [
      "solana_rpc_primary",
      "solana_rpc_secondary",
      "solana_rpc_tertiary",
      "bitcoin_api_primary",
      "bitcoin_api_secondary",
    ] as const
  ).some((key) => (parsed.data[key] ?? "").trim() !== "");

  // The platform default fee balance limit decides when merchants' direct
  // rails pause, so changing it needs the same step-up as the fee itself.
  const feeLimitBeforeUsd = runtimeBefore.feeBalanceLimitUsd;
  const feeLimitPlan = planPlatformFeeLimitSave({
    sentUsd: parsed.data.fee_balance_limit_usd,
    effectiveBeforeUsd: feeLimitBeforeUsd,
    savedRaw: currentSys[FEE_BALANCE_LIMIT_SETTING_KEY],
  });
  const nextFeeLimitUsd = feeLimitPlan.nextUsd;
  const feeBalanceLimitChanged = feeLimitPlan.changed;

  if (
    feeChanged ||
    whitelabelChanged ||
    feeBalanceLimitChanged ||
    treasuryChanged ||
    routerChanged ||
    deployerWalletChanged ||
    solanaGasWalletChanged ||
    btcFeeModeChanged ||
    confirmationsChanged ||
    rpcEndpointsChanged
  ) {
    const stepUp = await verifyAdminStepUp({
      user: guard.auth.user,
      masterPin: parsed.data.master_pin,
      twoFaCode: parsed.data.two_fa_code || parsed.data.wallet_lock_otp,
      purpose: "wallet_lock",
    });

    if (!stepUp.valid) {
      await logSecurityEvent({
        userId: guard.auth.user.id,
        eventType: "ADMIN_SETTINGS_STEP_UP_FAILED",
        ipAddress: ip,
        userAgent,
        severity: "critical",
        details: `Rejected Treasury/Router/Fee modification: ${stepUp.error}`,
      });
      await logAdminAudit({
        adminUserId: guard.auth.user.id,
        adminUsername: guard.auth.user.username,
        action: "WALLET_STEP_UP_REJECTED",
        target: "platform_settings",
        details: { reason: stepUp.error || "missing_step_up" },
        ipAddress: ip,
        userAgent,
      });
      return NextResponse.json(
        {
          error:
            stepUp.error ||
            "Step-up verification required: provide ADMIN_MASTER_PIN or active 2FA code.",
          requires_step_up: true,
        },
        { status: 403 }
      );
    }
  }

  await execute(
    `UPDATE platform_settings
     SET fee_percent = $1,
         promo_zero_fee = $2,
         treasury_base = $3,
         treasury_polygon = $4,
         treasury_arbitrum = $5,
         treasury_bsc = $6,
         treasury_base_sepolia = $7,
         router_base = $8,
         router_polygon = $9,
         router_arbitrum = $10,
         router_bsc = $11,
         router_base_sepolia = $12,
         updated_at = $13
     WHERE id = 1`,
    [
      roundedFee,
      nextPromoZero ? 1 : 0,
      nextTreasuries.treasury_base,
      nextTreasuries.treasury_polygon,
      nextTreasuries.treasury_arbitrum,
      nextTreasuries.treasury_bsc,
      nextTreasuries.treasury_base_sepolia,
      nextRouters.router_base,
      nextRouters.router_polygon,
      nextRouters.router_arbitrum,
      nextRouters.router_bsc,
      nextRouters.router_base_sepolia,
      new Date().toISOString(),
    ]
  );

  await setSystemSetting("platform_fee_bps", String(Math.round(resolvedBps)));

  if (parsed.data.deployer_wallet_address !== undefined) {
    await setSystemSetting("deployer_wallet_address", nextDeployerWallet);
  }
  if (parsed.data.solana_gas_wallet_address !== undefined) {
    await setSystemSetting("solana_gas_wallet_address", nextSolanaGasWallet);
  }
  if (parsed.data.treasury_solana_address !== undefined) {
    await setSystemSetting(
      "treasury_solana_address",
      nextTreasuries.treasury_solana
    );
  }
  if (parsed.data.treasury_bitcoin_address !== undefined) {
    await setSystemSetting(
      "treasury_bitcoin_address",
      nextTreasuries.treasury_bitcoin
    );
  }
  if (parsed.data.treasury_litecoin_address !== undefined) {
    await setSystemSetting("treasury_litecoin_address", nextTreasuries.treasury_litecoin);
  }
  if (parsed.data.treasury_dogecoin_address !== undefined) {
    await setSystemSetting("treasury_dogecoin_address", nextTreasuries.treasury_dogecoin);
  }
  if (parsed.data.treasury_tron_address !== undefined) {
    await setSystemSetting("treasury_tron_address", nextTreasuries.treasury_tron);
  }
  if (parsed.data.btc_fee_mode !== undefined) {
    await setSystemSetting("btc_fee_mode", parsed.data.btc_fee_mode);
  }
  if (feeBalanceLimitChanged) {
    // Stored in dollars and cents; the runtime config reads it within 15 seconds
    // on every server (at once on this one, see invalidateRuntimeConfigCache below).
    await setSystemSetting(FEE_BALANCE_LIMIT_SETTING_KEY, nextFeeLimitUsd.toFixed(2));
  }

  const nextBtcConf =
    parsed.data.confirmations_bitcoin ?? parsed.data.btc_min_confirmations;
  if (nextBtcConf !== undefined) {
    await setSystemSetting("btc_min_confirmations", String(nextBtcConf));
    await setSystemSetting("confirmations_bitcoin", String(nextBtcConf));
  }

  const numericPolicyKeys = [
    "invoice_expiry_minutes",
    "min_invoice_usd",
    "max_invoice_usd",
    "confirmations_base",
    "confirmations_polygon",
    "confirmations_arbitrum",
    "confirmations_bsc",
    "confirmations_solana",
    "confirmations_base_sepolia",
    "confirmations_litecoin",
    "confirmations_dogecoin",
    "whitelabel_surcharge_bps",
    "whitelabel_free_threshold_usd",
  ] as const;

  for (const pk of numericPolicyKeys) {
    if (parsed.data[pk] !== undefined) {
      await setSystemSetting(pk, String(parsed.data[pk]));
    }
  }

  for (const solKey of [
    "solana_rpc_primary",
    "solana_rpc_secondary",
    "solana_rpc_tertiary",
  ] as const) {
    const val = parsed.data[solKey];
    if (val !== undefined && val.trim() !== "") {
      await setSystemSetting(solKey, encryptAesGcm(val.trim()));
      invalidateRpcPoolCache("solana");
    }
  }

  for (const btcKey of [
    "bitcoin_api_primary",
    "bitcoin_api_secondary",
  ] as const) {
    const val = parsed.data[btcKey];
    if (val !== undefined && val.trim() !== "") {
      await setSystemSetting(btcKey, val.trim().replace(/\/$/, ""));
      invalidateRpcPoolCache("bitcoin");
    }
  }

  invalidateRuntimeConfigCache();

  // One row per save, named after its most sensitive change; every changed
  // value is in policy_changes with its old and new value.
  const auditAction =
    treasuryChanged ||
    routerChanged ||
    deployerWalletChanged ||
    solanaGasWalletChanged
      ? "UPDATE_WALLET_OR_ROUTER"
      : feeChanged || whitelabelChanged
        ? "UPDATE_FEE_POLICY"
        : feeBalanceLimitChanged
          ? "UPDATE_FEE_BALANCE_LIMIT"
          : "UPDATE_INVOICE_POLICY";

  // Every changed policy value with its old and new value.
  const policyChanges: Record<string, { from: unknown; to: unknown }> = {};
  if (feeChanged) {
    policyChanges.platform_fee_bps = {
      from: Math.round(storedBaseBps),
      to: Math.round(resolvedBps),
    };
    policyChanges.promo_zero_fee = {
      from: Number(current.promo_zero_fee) === 1,
      to: nextPromoZero,
    };
  }
  for (const [key, from] of [
    ["invoice_expiry_minutes", runtimeBefore.invoiceExpiryMinutes],
    ["min_invoice_usd", runtimeBefore.minInvoiceUsd],
    ["max_invoice_usd", runtimeBefore.maxInvoiceUsd],
    ["whitelabel_surcharge_bps", runtimeBefore.whitelabelSurchargeBps],
    ["whitelabel_free_threshold_usd", runtimeBefore.whitelabelFreeThresholdUsd],
  ] as const) {
    const to = parsed.data[key];
    if (to !== undefined && Number(to) !== Number(from)) policyChanges[key] = { from, to };
  }
  if (btcFeeModeChanged) {
    policyChanges.btc_fee_mode = {
      from: currentSys.btc_fee_mode || "direct_merchant_verified",
      to: parsed.data.btc_fee_mode,
    };
  }
  if (feeBalanceLimitChanged) {
    policyChanges.fee_balance_limit_usd = { from: feeLimitBeforeUsd, to: nextFeeLimitUsd };
  }

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: auditAction,
    target: "platform_settings",
    details: {
      fee_percent: roundedFee,
      platform_fee_bps: Math.round(resolvedBps),
      promo_zero_fee: nextPromoZero,
      treasury_changed: treasuryChanged,
      router_changed: routerChanged,
      treasury_changes: treasuryChanged ? treasuryChanges : undefined,
      router_changes: routerChanged ? routerChanges : undefined,
      confirmation_changes: confirmationsChanged ? confirmationChanges : undefined,
      policy_changes: Object.keys(policyChanges).length > 0 ? policyChanges : undefined,
      deployer_wallet_changed: deployerWalletChanged,
      deployer_wallet_address: nextDeployerWallet || null,
      deployer_wallet_previous: deployerWalletChanged
        ? currentSys.deployer_wallet_address || null
        : undefined,
      solana_gas_wallet_changed: solanaGasWalletChanged,
      solana_gas_wallet_address: nextSolanaGasWallet || null,
      solana_gas_wallet_previous: solanaGasWalletChanged
        ? currentSys.solana_gas_wallet_address || null
        : undefined,
      invoice_expiry_minutes: parsed.data.invoice_expiry_minutes,
      min_invoice_usd: parsed.data.min_invoice_usd,
      max_invoice_usd: parsed.data.max_invoice_usd,
      whitelabel_surcharge_bps: parsed.data.whitelabel_surcharge_bps,
      whitelabel_free_threshold_usd: parsed.data.whitelabel_free_threshold_usd,
      fee_balance_limit_usd: feeBalanceLimitChanged ? nextFeeLimitUsd : undefined,
      // A saved value the runtime could not use (it fell back to the default), kept on record.
      fee_balance_limit_saved_value_replaced: feeLimitPlan.replacedSavedValue ?? undefined,
      btc_fee_mode: parsed.data.btc_fee_mode,
    },
    ipAddress: ip,
    userAgent,
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_PLATFORM_SETTINGS_UPDATED",
    ipAddress: ip,
    userAgent,
    severity: "critical",
    details: `Updated platform settings (${auditAction}: fee=${roundedFee.toFixed(2)}%, promo=${nextPromoZero}${
      treasuryChanged ? `, fee wallets changed on ${Object.keys(treasuryChanges).join(", ")}` : ""
    }${routerChanged ? `, routers changed on ${Object.keys(routerChanges).join(", ")}` : ""}${
      feeBalanceLimitChanged
        ? `, fee balance limit $${feeLimitBeforeUsd.toFixed(2)} to $${nextFeeLimitUsd.toFixed(2)}`
        : ""
    }).`,
  });

  const [settings, runtime] = await Promise.all([
    getPlatformSettings(),
    getRuntimeConfig({ bypassCache: true }),
  ]);
  const multichain = await getMultiChainAdminSettingsView({ platform: settings, runtime });

  return NextResponse.json({
    updated: true,
    settings,
    multichain,
    warnings: warningsFromRuntime(runtime),
    policy: policyFromRuntime(runtime),
  });
}
