import { getAddress } from "viem";
import {
  getPlatformSettings,
  getSystemSettingsMap,
  maskRpcUrl,
  query,
  type PlatformSettingsRow,
} from "./db";
import { decryptAesGcm } from "./security";
import {
  ALL_SUPPORTED_NETWORKS,
  SEED_PLACEHOLDER_EVM_TREASURY,
  isValidBitcoinAddress,
  isValidEvmAddress,
  isValidSolanaAddress,
  type NetworkKey,
} from "./chain-constants";

export { SEED_PLACEHOLDER_EVM_TREASURY };

const RUNTIME_CONFIG_TTL_MS = 15_000;

export type VaultSecretKey =
  | "resend_api_key"
  | "telegram_bot_token"
  | "coingecko_api_key"
  | "etherscan_api_key"
  | "external_aml_api_key";

export interface VaultKeyDefinition {
  key: VaultSecretKey;
  dbKey: string;
  envKeys: string[];
  label: string;
  category: "email" | "telegram" | "blockchain";
}

export const VAULT_KEY_DEFINITIONS: VaultKeyDefinition[] = [
  {
    key: "resend_api_key",
    dbKey: "vault_resend_api_key_enc",
    envKeys: ["RESEND_API_KEY"],
    label: "Resend Email API Key",
    category: "email",
  },
  {
    key: "telegram_bot_token",
    dbKey: "vault_telegram_bot_token_enc",
    envKeys: ["TELEGRAM_BOT_TOKEN"],
    label: "Telegram Bot API Token",
    category: "telegram",
  },
  {
    key: "coingecko_api_key",
    dbKey: "vault_coingecko_api_key_enc",
    envKeys: ["COINGECKO_API_KEY"],
    label: "CoinGecko Pro / Demo API Key",
    category: "blockchain",
  },
  {
    key: "etherscan_api_key",
    dbKey: "vault_etherscan_api_key_enc",
    envKeys: [
      "ETHERSCAN_API_KEY",
      "BASESCAN_API_KEY",
      "POLYGONSCAN_API_KEY",
      "ARBISCAN_API_KEY",
      "BSCSCAN_API_KEY",
    ],
    label: "Etherscan V2 Unified Explorer API Key",
    category: "blockchain",
  },
  {
    key: "external_aml_api_key",
    dbKey: "vault_external_aml_api_key_enc",
    envKeys: ["EXTERNAL_AML_API_KEY"],
    label: "External Sanctions / AML Screening API Key",
    category: "blockchain",
  },
];

export interface ResolvedRuntimeConfig {
  resendApiKey: string;
  contactFromEmail: string;
  contactToEmail: string;
  /** Welcome email to merchants who register with an address. On unless switched off. */
  welcomeEmailEnabled: boolean;
  telegramBotToken: string;
  telegramAdminChatId: string;
  alerts: {
    adminLogin: boolean;
    newMerchant: boolean;
    largeInvoicePaid: boolean;
    largeInvoiceThresholdUsd: number;
    rpcFailover: boolean;
    /** Every message sent through the /contact form. */
    contactForm: boolean;
    /** Every confirmed payment on the platform. Off by default: it can be many. */
    paymentConfirmed: boolean;
    /** Gas wallets running low, checked by the maintenance run. */
    lowGas: boolean;
    /** Payout wallet changes and sign-ins from a new address. */
    securityAlerts: boolean;
  };
  coingeckoApiKey: string;
  /** White-label surcharge recorded per paid invoice under the free threshold, in bps. */
  whitelabelSurchargeBps: number;
  /** Settled volume (USD) from which white-label is free. */
  whitelabelFreeThresholdUsd: number;
  etherscanApiKey: string;
  externalAmlApiKey: string;
  maintenanceCheckoutPaused: boolean;
  maintenanceMessage: string;
  chainEnabled: Record<NetworkKey, boolean>;
  enabledChainKeys: NetworkKey[];
  platformFeeBps: number;
  /** The configured fee in bps, also while a zero-fee promotion is on. */
  baseFeeBps: number;
  effectiveFeePercent: number;
  promoZeroFee: boolean;
  invoiceExpiryMinutes: number;
  minInvoiceUsd: number;
  maxInvoiceUsd: number;
  confirmationsRequired: Record<NetworkKey, number>;
  treasuries: {
    base: string;
    polygon: string;
    arbitrum: string;
    bsc: string;
    base_sepolia: string;
    solana: string;
    bitcoin: string;
  };
  deployerWalletAddress: string;
  /** Public Solana address the operator keeps SOL in for fees; never the treasury. */
  solanaGasWalletAddress: string;
  routers: {
    base: string;
    polygon: string;
    arbitrum: string;
    bsc: string;
    base_sepolia: string;
  };
  btcFeeMode: "direct_merchant_verified" | "atomic_multi_output";
  amlEnforcementMode: "strict" | "flag_only" | "disabled";
}

export function invalidateRuntimeConfigCache(): void {
  globalThis.__payvifyRuntimeConfigCache = undefined;
  if (globalThis.__payvifyRpcPoolCache) {
    globalThis.__payvifyRpcPoolCache.clear();
  }
}

export function decryptStoredSecret(rawCipherOrPlain: string | undefined): string {
  const trimmed = (rawCipherOrPlain || "").trim();
  if (!trimmed) return "";
  const parts = trimmed.split(":");
  if (parts.length === 3 && /^[0-9a-fA-F]+$/.test(parts[0])) {
    try {
      return decryptAesGcm(trimmed).trim();
    } catch {
      return "";
    }
  }
  return trimmed;
}

export function maskSecretValue(rawSecret: string): string {
  const clean = (rawSecret || "").trim();
  if (!clean) return "";
  if (clean.startsWith("http://") || clean.startsWith("https://")) {
    return maskRpcUrl(clean);
  }
  if (clean.length <= 6) {
    return "****";
  }
  return `****${clean.slice(-4)}`;
}

function resolveEnvFallback(envKeys: string[]): string {
  for (const k of envKeys) {
    const val = process.env[k]?.trim();
    if (val) return val;
  }
  return "";
}

function resolveSecretPriority(
  sysMap: Record<string, string>,
  dbKey: string,
  envKeys: string[],
  defaultVal = ""
): string {
  const fromDb = decryptStoredSecret(sysMap[dbKey]);
  if (fromDb) return fromDb;
  const fromEnv = resolveEnvFallback(envKeys);
  if (fromEnv) return fromEnv;
  return defaultVal;
}

function resolvePlainPriority(
  sysMap: Record<string, string>,
  dbKey: string,
  envKeys: string[],
  defaultVal: string
): string {
  const fromDb = (sysMap[dbKey] || "").trim();
  if (fromDb) return fromDb;
  const fromEnv = resolveEnvFallback(envKeys);
  if (fromEnv) return fromEnv;
  return defaultVal;
}

function clampNumber(
  raw: string | number | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function resolveEvmTreasury(
  dbValue: string | undefined,
  envKey: string
): string {
  const dbClean = (dbValue || "").trim();
  if (
    dbClean &&
    isValidEvmAddress(dbClean) &&
    dbClean.toLowerCase() !== SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase()
  ) {
    return dbClean;
  }
  const envClean = (process.env[envKey] || "").trim();
  if (
    envClean &&
    isValidEvmAddress(envClean) &&
    envClean.toLowerCase() !== SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase()
  ) {
    return envClean;
  }
  if (dbClean && isValidEvmAddress(dbClean)) {
    return dbClean;
  }
  if (envClean && isValidEvmAddress(envClean)) {
    return envClean;
  }
  return SEED_PLACEHOLDER_EVM_TREASURY;
}

function buildResolvedConfig(
  platform: PlatformSettingsRow,
  sysMap: Record<string, string>
): ResolvedRuntimeConfig {
  const resendApiKey = resolveSecretPriority(
    sysMap,
    "vault_resend_api_key_enc",
    ["RESEND_API_KEY"]
  );
  const contactFromEmail = resolvePlainPriority(
    sysMap,
    "contact_from_email",
    ["CONTACT_FROM_EMAIL", "RESEND_FROM_EMAIL"],
    "Payvify Support <noreply@payvify.io>"
  );
  const contactToEmail = resolvePlainPriority(
    sysMap,
    "contact_to_email",
    ["CONTACT_TO_EMAIL"],
    "support@payvify.io"
  );

  const telegramBotToken = resolveSecretPriority(
    sysMap,
    "vault_telegram_bot_token_enc",
    ["TELEGRAM_BOT_TOKEN"]
  );
  const telegramAdminChatId = resolvePlainPriority(
    sysMap,
    "telegram_admin_chat_id",
    ["TELEGRAM_ADMIN_CHAT_ID"],
    ""
  );

  const coingeckoApiKey = resolveSecretPriority(
    sysMap,
    "vault_coingecko_api_key_enc",
    ["COINGECKO_API_KEY"]
  );
  const etherscanApiKey = resolveSecretPriority(
    sysMap,
    "vault_etherscan_api_key_enc",
    [
      "ETHERSCAN_API_KEY",
      "BASESCAN_API_KEY",
      "POLYGONSCAN_API_KEY",
      "ARBISCAN_API_KEY",
      "BSCSCAN_API_KEY",
    ]
  );
  const externalAmlApiKey = resolveSecretPriority(
    sysMap,
    "vault_external_aml_api_key_enc",
    ["EXTERNAL_AML_API_KEY"]
  );

  const maintenanceCheckoutPaused =
    sysMap.maintenance_checkout_paused === "true" ||
    sysMap.maintenance_mode === "true";

  const maintenanceMessage =
    (sysMap.maintenance_message || "").trim() ||
    "New checkout invoice generation is temporarily paused for scheduled maintenance. Existing payments and receipts remain unaffected.";

  let jsonEnabledSet = new Set<string>([
    "base",
    "polygon",
    "arbitrum",
    "bsc",
    "solana",
    "bitcoin",
    "base_sepolia",
  ]);
  if (sysMap.enabled_chains_json) {
    try {
      const parsed = JSON.parse(sysMap.enabled_chains_json);
      if (Array.isArray(parsed)) {
        jsonEnabledSet = new Set(
          parsed.filter((v): v is string => typeof v === "string")
        );
      }
    } catch {
      // Keep default set
    }
  }

  const allChains: NetworkKey[] = [
    "base",
    "polygon",
    "arbitrum",
    "bsc",
    "solana",
    "bitcoin",
    "litecoin",
    "dogecoin",
    "tron",
    "base_sepolia",
  ];
  // Networks added after the saved list of enabled networks was written are
  // on until the admin turns them off (which writes chain_enabled_<key>).
  const ADDED_LATER = new Set<NetworkKey>(["litecoin", "dogecoin", "tron"]);
  for (const chain of ADDED_LATER) {
    if (sysMap[`chain_enabled_${chain}`] === undefined) jsonEnabledSet.add(chain);
  }

  const chainEnabled = {} as Record<NetworkKey, boolean>;
  const enabledChainKeys: NetworkKey[] = [];
  for (const chain of allChains) {
    const toggleVal = sysMap[`chain_enabled_${chain}`];
    const isOn =
      toggleVal === "false"
        ? false
        : toggleVal === "true"
          ? jsonEnabledSet.has(chain)
          : jsonEnabledSet.has(chain);
    chainEnabled[chain] = isOn;
    if (isOn) {
      enabledChainKeys.push(chain);
    }
  }

  const promoZeroFee = Number(platform.promo_zero_fee) === 1;
  const fallbackBps = Math.round(
    clampNumber(platform.fee_percent, 0.5, 0, 5) * 100
  );
  const rawFeeBps = sysMap.platform_fee_bps
    ? clampNumber(sysMap.platform_fee_bps, fallbackBps, 0, 500)
    : fallbackBps;
  const platformFeeBps = promoZeroFee ? 0 : Math.round(rawFeeBps);
  const effectiveFeePercent = promoZeroFee
    ? 0
    : Math.max(0, Math.min(5.0, platformFeeBps / 100));

  const invoiceExpiryMinutes = Math.round(
    clampNumber(sysMap.invoice_expiry_minutes, 30, 5, 1440)
  );
  const minInvoiceUsd = clampNumber(sysMap.min_invoice_usd, 0.5, 0.1, 100000);
  const maxInvoiceUsd = Math.max(
    minInvoiceUsd,
    clampNumber(sysMap.max_invoice_usd, 1000000, 1, 10000000)
  );

  const btcConfFallback = clampNumber(sysMap.btc_min_confirmations, 1, 1, 12);
  const confirmationsRequired: Record<NetworkKey, number> = {
    base: Math.round(
      clampNumber(
        sysMap.confirmations_base,
        ALL_SUPPORTED_NETWORKS.base.confirmationsRequired,
        1,
        64
      )
    ),
    polygon: Math.round(
      clampNumber(
        sysMap.confirmations_polygon,
        ALL_SUPPORTED_NETWORKS.polygon.confirmationsRequired,
        1,
        128
      )
    ),
    arbitrum: Math.round(
      clampNumber(
        sysMap.confirmations_arbitrum,
        ALL_SUPPORTED_NETWORKS.arbitrum.confirmationsRequired,
        1,
        64
      )
    ),
    bsc: Math.round(
      clampNumber(
        sysMap.confirmations_bsc,
        ALL_SUPPORTED_NETWORKS.bsc.confirmationsRequired,
        1,
        64
      )
    ),
    solana: Math.round(clampNumber(sysMap.confirmations_solana, 1, 1, 32)),
    bitcoin: Math.round(
      clampNumber(sysMap.confirmations_bitcoin, btcConfFallback, 1, 12)
    ),
    litecoin: Math.round(
      clampNumber(sysMap.confirmations_litecoin, ALL_SUPPORTED_NETWORKS.litecoin.confirmationsRequired, 1, 24)
    ),
    dogecoin: Math.round(
      clampNumber(sysMap.confirmations_dogecoin, ALL_SUPPORTED_NETWORKS.dogecoin.confirmationsRequired, 1, 60)
    ),
    // TRON payments count once their block is solidified (final), about a
    // minute after inclusion; there is no further depth to wait for.
    tron: 1,
    base_sepolia: Math.round(
      clampNumber(sysMap.confirmations_base_sepolia, 1, 1, 12)
    ),
  };

  const solTreasuryRaw = resolvePlainPriority(
    sysMap,
    "treasury_solana_address",
    ["TREASURY_WALLET_SOLANA"],
    ""
  );
  const btcTreasuryRaw = resolvePlainPriority(
    sysMap,
    "treasury_bitcoin_address",
    ["TREASURY_WALLET_BITCOIN"],
    ""
  );
  const deployerWalletRaw = resolvePlainPriority(
    sysMap,
    "deployer_wallet_address",
    ["DEPLOYER_WALLET_ADDRESS"],
    ""
  );
  const deployerWalletAddress = isValidEvmAddress(deployerWalletRaw)
    ? getAddress(deployerWalletRaw.trim())
    : "";
  const solanaGasWalletRaw = (sysMap.solana_gas_wallet_address || "").trim();
  const solanaGasWalletAddress = isValidSolanaAddress(solanaGasWalletRaw)
    ? solanaGasWalletRaw
    : "";

  const amlModeRaw = (sysMap.aml_enforcement_mode || "strict")
    .trim()
    .toLowerCase();
  const amlEnforcementMode: "strict" | "flag_only" | "disabled" =
    amlModeRaw === "flag_only" || amlModeRaw === "disabled"
      ? amlModeRaw
      : "strict";

  return {
    resendApiKey,
    contactFromEmail,
    contactToEmail,
    welcomeEmailEnabled: sysMap.welcome_email_enabled !== "false",
    telegramBotToken,
    telegramAdminChatId,
    alerts: {
      adminLogin: sysMap.alert_admin_login !== "false",
      newMerchant: sysMap.alert_new_merchant !== "false",
      largeInvoicePaid: sysMap.alert_large_invoice_paid !== "false",
      largeInvoiceThresholdUsd: clampNumber(
        sysMap.alert_large_invoice_threshold_usd,
        1000,
        10,
        10000000
      ),
      rpcFailover: sysMap.alert_rpc_failover !== "false",
      contactForm: sysMap.alert_contact_form !== "false",
      paymentConfirmed: sysMap.alert_payment_confirmed === "true",
      lowGas: sysMap.alert_low_gas !== "false",
      securityAlerts: sysMap.alert_security !== "false",
    },
    coingeckoApiKey,
    whitelabelSurchargeBps: Math.round(clampNumber(sysMap.whitelabel_surcharge_bps, 50, 0, 200)),
    whitelabelFreeThresholdUsd: clampNumber(sysMap.whitelabel_free_threshold_usd, 20000, 0, 10000000),
    etherscanApiKey,
    externalAmlApiKey,
    maintenanceCheckoutPaused,
    maintenanceMessage,
    chainEnabled,
    enabledChainKeys,
    platformFeeBps,
    baseFeeBps: Math.round(rawFeeBps),
    effectiveFeePercent,
    promoZeroFee,
    invoiceExpiryMinutes,
    minInvoiceUsd,
    maxInvoiceUsd,
    confirmationsRequired,
    treasuries: {
      base: resolveEvmTreasury(platform.treasury_base, "TREASURY_WALLET_BASE"),
      polygon: resolveEvmTreasury(
        platform.treasury_polygon,
        "TREASURY_WALLET_POLYGON"
      ),
      arbitrum: resolveEvmTreasury(
        platform.treasury_arbitrum,
        "TREASURY_WALLET_ARBITRUM"
      ),
      bsc: resolveEvmTreasury(platform.treasury_bsc, "TREASURY_WALLET_BSC"),
      base_sepolia: resolveEvmTreasury(
        platform.treasury_base_sepolia,
        "TREASURY_WALLET_BASE_SEPOLIA"
      ),
      solana: isValidSolanaAddress(solTreasuryRaw) ? solTreasuryRaw : "",
      bitcoin: isValidBitcoinAddress(btcTreasuryRaw) ? btcTreasuryRaw : "",
    },
    deployerWalletAddress,
    solanaGasWalletAddress,
    routers: {
      base:
        (platform.router_base || "").trim() ||
        (process.env.ROUTER_BASE || "").trim(),
      polygon:
        (platform.router_polygon || "").trim() ||
        (process.env.ROUTER_POLYGON || "").trim(),
      arbitrum:
        (platform.router_arbitrum || "").trim() ||
        (process.env.ROUTER_ARBITRUM || "").trim(),
      bsc:
        (platform.router_bsc || "").trim() ||
        (process.env.ROUTER_BSC || "").trim(),
      base_sepolia:
        (platform.router_base_sepolia || "").trim() ||
        (process.env.ROUTER_BASE_SEPOLIA || "").trim(),
    },
    btcFeeMode:
      sysMap.btc_fee_mode === "atomic_multi_output"
        ? "atomic_multi_output"
        : "direct_merchant_verified",
    amlEnforcementMode,
  };
}

export async function getRuntimeConfig(options?: {
  bypassCache?: boolean;
}): Promise<ResolvedRuntimeConfig> {
  const now = Date.now();
  const cached = globalThis.__payvifyRuntimeConfigCache as
    | { expiresAt: number; data: ResolvedRuntimeConfig }
    | undefined;

  if (!options?.bypassCache && cached && cached.expiresAt > now) {
    return cached.data;
  }

  const [platform, sysMap] = await Promise.all([
    getPlatformSettings(),
    getSystemSettingsMap(),
  ]);

  const resolved = buildResolvedConfig(platform, sysMap);
  globalThis.__payvifyRuntimeConfigCache = {
    expiresAt: now + RUNTIME_CONFIG_TTL_MS,
    data: resolved,
  };

  return resolved;
}

export interface SafeVaultKeyStatus {
  key: VaultSecretKey;
  label: string;
  category: "email" | "telegram" | "blockchain";
  status: "configured_db" | "env_fallback" | "not_set";
  configured: boolean;
  masked_preview: string;
  updated_at: string | null;
}

export interface SafeAdminIntegrationsView {
  secrets: SafeVaultKeyStatus[];
  email: {
    contact_from_email: string;
    contact_to_email: string;
    welcome_email_enabled: boolean;
  };
  telegram: {
    telegram_admin_chat_id: string;
    alert_admin_login: boolean;
    alert_new_merchant: boolean;
    alert_large_invoice_paid: boolean;
    alert_large_invoice_threshold_usd: number;
    alert_rpc_failover: boolean;
    alert_contact_form: boolean;
    alert_payment_confirmed: boolean;
    alert_low_gas: boolean;
    alert_security: boolean;
  };
}

export async function getSafeAdminIntegrationsView(): Promise<SafeAdminIntegrationsView> {
  const [rows, runtime] = await Promise.all([
    query<{ key: string; value: string; updated_at: string }>(
      "SELECT key, value, updated_at FROM system_settings"
    ),
    getRuntimeConfig({ bypassCache: true }),
  ]);

  const byKey = new Map<string, { value: string; updated_at: string }>();
  for (const r of rows) {
    byKey.set(r.key, { value: r.value, updated_at: r.updated_at });
  }

  const secrets: SafeVaultKeyStatus[] = VAULT_KEY_DEFINITIONS.map((def) => {
    const dbEntry = byKey.get(def.dbKey);
    const dbDecrypted = decryptStoredSecret(dbEntry?.value);
    if (dbDecrypted) {
      return {
        key: def.key,
        label: def.label,
        category: def.category,
        status: "configured_db",
        configured: true,
        masked_preview: maskSecretValue(dbDecrypted),
        updated_at: dbEntry?.updated_at ?? null,
      };
    }

    const envVal = resolveEnvFallback(def.envKeys);
    if (envVal) {
      return {
        key: def.key,
        label: def.label,
        category: def.category,
        status: "env_fallback",
        configured: true,
        masked_preview: `${maskSecretValue(envVal)} (env)`,
        updated_at: null,
      };
    }

    return {
      key: def.key,
      label: def.label,
      category: def.category,
      status: "not_set",
      configured: false,
      masked_preview: "Not Set",
      updated_at: null,
    };
  });

  return {
    secrets,
    email: {
      contact_from_email: runtime.contactFromEmail,
      contact_to_email: runtime.contactToEmail,
      welcome_email_enabled: runtime.welcomeEmailEnabled,
    },
    telegram: {
      telegram_admin_chat_id: runtime.telegramAdminChatId,
      alert_admin_login: runtime.alerts.adminLogin,
      alert_new_merchant: runtime.alerts.newMerchant,
      alert_large_invoice_paid: runtime.alerts.largeInvoicePaid,
      alert_large_invoice_threshold_usd:
        runtime.alerts.largeInvoiceThresholdUsd,
      alert_rpc_failover: runtime.alerts.rpcFailover,
      alert_contact_form: runtime.alerts.contactForm,
      alert_payment_confirmed: runtime.alerts.paymentConfirmed,
      alert_low_gas: runtime.alerts.lowGas,
      alert_security: runtime.alerts.securityAlerts,
    },
  };
}

export interface TreasuryMisconfigurationWarning {
  hasWarnings: boolean;
  placeholderEvmChains: string[];
  emptyNonEvmChains: string[];
}

export function detectTreasuryWarnings(config: {
  treasury_base: string;
  treasury_polygon: string;
  treasury_arbitrum: string;
  treasury_bsc: string;
  treasury_solana_address: string;
  treasury_bitcoin_address: string;
}): TreasuryMisconfigurationWarning {
  const placeholderLower = SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase();
  const placeholderEvmChains: string[] = [];

  const evmChecks: Array<[string, string]> = [
    ["Base Mainnet", config.treasury_base],
    ["Polygon Mainnet", config.treasury_polygon],
    ["Arbitrum One", config.treasury_arbitrum],
    ["BNB Smart Chain", config.treasury_bsc],
  ];
  for (const [label, addr] of evmChecks) {
    if (!addr || addr.trim().toLowerCase() === placeholderLower) {
      placeholderEvmChains.push(label);
    }
  }

  const emptyNonEvmChains: string[] = [];
  if (!config.treasury_solana_address?.trim()) {
    emptyNonEvmChains.push("Solana Mainnet");
  }
  if (!config.treasury_bitcoin_address?.trim()) {
    emptyNonEvmChains.push("Bitcoin Mainnet");
  }

  return {
    hasWarnings:
      placeholderEvmChains.length > 0 || emptyNonEvmChains.length > 0,
    placeholderEvmChains,
    emptyNonEvmChains,
  };
}

/**
 * Non-blocking operational Telegram alert dispatcher backed by DB-first Runtime Config.
 */
export type AdminAlertCategory =
  | "adminLogin"
  | "newMerchant"
  | "largeInvoicePaid"
  | "rpcFailover"
  | "contactForm"
  | "paymentConfirmed"
  | "lowGas"
  | "securityAlerts";

export async function sendAdminTelegramAlert(
  category: AdminAlertCategory,
  lines: string[]
): Promise<boolean> {
  try {
    const cfg = await getRuntimeConfig();
    if (!cfg.telegramBotToken || !cfg.telegramAdminChatId) {
      return false;
    }
    if (!cfg.alerts[category]) {
      return false;
    }

    const text = ["[Payvify Ops Alert]", ...lines].join("\n");
    const res = await fetch(
      `https://api.telegram.org/bot${cfg.telegramBotToken}/sendMessage`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          chat_id: cfg.telegramAdminChatId,
          text,
        }),
        signal: AbortSignal.timeout(4500),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}
