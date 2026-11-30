import { NextResponse } from "next/server";
import { z } from "zod";
import { optionalCallbackUrl } from "@/lib/callback-url-schema";
import {
  checkRateLimit,
  execute,
  logSecurityEvent,
  queryOne,
  type MerchantRow,
} from "@/lib/db";
import {
  getAuthenticatedUser,
  verifyOtpChallenge,
} from "@/lib/auth-server";
import {
  decryptAesGcm,
  encryptAesGcm,
  generateId,
  generateMerchantApiKey,
  generateWebhookSecret,
  sha256Hex,
  sanitizePlainText,
  extractClientIp,
} from "@/lib/security";
import {
  isValidBitcoinAddress,
  isValidDogecoinAddress,
  isValidEvmAddress,
  isValidLitecoinAddress,
  isValidSolanaAddress,
  isValidTronAddress,
  normalizeAddress,
} from "@/lib/chains";
import { checkAddressAmlRisk } from "@/lib/aml-screening";
import { deferTask } from "@/lib/defer";
import { notifyPayoutWalletsChanged } from "@/lib/telegram-notify";
import {
  accountSecurityNoticeLines,
  sendAccountSecurityNotice,
} from "@/app/api/merchant/account/security-notice";

/**
 * A merchant's stores: create (POST), update the configuration (PATCH, the
 * full form or the webhook URL alone) and the API key / webhook secret
 * actions (PUT: reveal, rotate).
 *
 * Every method is rate limited per account. Showing or rotating a secret
 * needs a fresh one-time code (request_wallet_lock_otp) on accounts with
 * two-factor authentication, as changing a payout wallet does, and is written
 * to security_logs without the value.
 */

/** Responses that carry a key or secret must never be stored by a cache. */
const NO_STORE = { "Cache-Control": "no-store" };

const optionalSolanaSchema = z
  .string()
  .optional()
  .or(z.literal(""))
  .refine(
    (v) => !v || !v.trim() || isValidSolanaAddress(v.trim()),
    "Invalid Solana Base58 payout address (expected 32-byte Ed25519 address)."
  );

const optionalBitcoinSchema = z
  .string()
  .optional()
  .or(z.literal(""))
  .refine(
    (v) => !v || !v.trim() || isValidBitcoinAddress(v.trim()),
    "Invalid Bitcoin Mainnet address (expected bc1q..., bc1p..., 1..., or 3...)."
  );

/** An optional payout address that must pass its chain's checksum when given. */
function optionalAddressSchema(valid: (a: string) => boolean, message: string) {
  return z
    .string()
    .optional()
    .or(z.literal(""))
    .refine((v) => !v || !v.trim() || valid(v.trim()), message);
}
const optionalLitecoinSchema = optionalAddressSchema(
  isValidLitecoinAddress,
  "Invalid Litecoin address (expected ltc1..., L... or M...; a typo fails the checksum)."
);
const optionalDogecoinSchema = optionalAddressSchema(
  isValidDogecoinAddress,
  "Invalid Dogecoin address (expected D..., A... or 9...; a typo fails the checksum)."
);
const optionalTronSchema = optionalAddressSchema(
  isValidTronAddress,
  "Invalid TRON address (expected T... with 34 characters; a typo fails the checksum)."
);

function tooManyRequests(resetAt: number, message: string): NextResponse {
  const retryAfter = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
  return NextResponse.json(
    { error: message },
    { status: 429, headers: { "Retry-After": String(retryAfter) } }
  );
}

/** A webhook URL as it is written to the logs: no query string or fragment, which can hold a token. */
function callbackUrlForLog(raw: string | null | undefined): string {
  const value = (raw || "").trim();
  if (!value) return "none";
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`.slice(0, 200);
  } catch {
    return "an invalid URL";
  }
}

async function logCallbackUrlChange(params: {
  request: Request;
  userId: string;
  store: Pick<MerchantRow, "id" | "name" | "callback_url">;
  next: string | null;
}): Promise<void> {
  const before = (params.store.callback_url || "").trim();
  const after = (params.next || "").trim();
  if (before === after) return;
  const details = !after
    ? `Removed the webhook URL of store "${params.store.name}" (${params.store.id}); it was ${callbackUrlForLog(before)}.`
    : !before
      ? `Set the webhook URL of store "${params.store.name}" (${params.store.id}) to ${callbackUrlForLog(after)}.`
      : `Changed the webhook URL of store "${params.store.name}" (${params.store.id}) from ${callbackUrlForLog(before)} to ${callbackUrlForLog(after)}.`;
  await logSecurityEvent({
    userId: params.userId,
    eventType: "MERCHANT_CALLBACK_URL_UPDATED",
    ipAddress: extractClientIp(params.request.headers),
    userAgent: params.request.headers.get("user-agent"),
    severity: "warning",
    details,
  });
}

const CreateStoreSchema = z.object({
  name: z.string().min(2).max(80),
  website_url: z
    .string()
    .max(500)
    .url()
    .refine(
      (v) => /^https?:\/\//i.test(v.trim()),
      "The website address must start with https:// or http://."
    )
    .optional()
    .or(z.literal("")),
  callback_url: optionalCallbackUrl(),
  default_settlement_mode: z
    .enum(["auto", "router_split", "direct_p2p"])
    .optional(),
  payout_wallet: z
    .string()
    .refine((a) => isValidEvmAddress(a.trim()), "Valid 0x wallet required"),
  solana_payout_address: optionalSolanaSchema,
  bitcoin_payout_address: optionalBitcoinSchema,
  litecoin_payout_address: optionalLitecoinSchema,
  dogecoin_payout_address: optionalDogecoinSchema,
  tron_payout_address: optionalTronSchema,
});

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limiter = await checkRateLimit(`merchant_store_create:${auth.user.id}`, 10, 60 * 60_000);
  if (!limiter.allowed) {
    return tooManyRequests(limiter.resetAt, "Too many stores created. You can create 10 per hour; try again later.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = CreateStoreSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error:
          Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
          "Invalid store fields.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const countRow = await queryOne<{ c: number }>(
    "SELECT COUNT(*)::int AS c FROM merchants WHERE user_id = $1",
    [auth.user.id]
  );
  const count = Number(countRow?.c ?? 0);

  if (count >= 20) {
    return NextResponse.json(
      { error: "Maximum 20 stores per merchant account." },
      { status: 400 }
    );
  }

  const wallet = normalizeAddress(parsed.data.payout_wallet.trim());
  const solWallet = (parsed.data.solana_payout_address || "").trim();
  const btcWallet = (parsed.data.bitcoin_payout_address || "").trim();
  const ltcWallet = (parsed.data.litecoin_payout_address || "").trim();
  const dogeWallet = (parsed.data.dogecoin_payout_address || "").trim();
  const tronWallet = (parsed.data.tron_payout_address || "").trim();

  const screenList: Array<{ addr: string; scope: string }> = [
    { addr: wallet, scope: "evm" },
  ];
  if (solWallet) screenList.push({ addr: solWallet, scope: "solana" });
  if (btcWallet) screenList.push({ addr: btcWallet, scope: "bitcoin" });
  if (ltcWallet) screenList.push({ addr: ltcWallet, scope: "litecoin" });
  if (dogeWallet) screenList.push({ addr: dogeWallet, scope: "dogecoin" });
  if (tronWallet) screenList.push({ addr: tronWallet, scope: "tron" });

  for (const item of screenList) {
    const createAml = await checkAddressAmlRisk(item.addr, {
      chainScope: item.scope,
      logContext: "merchant_wallet_save",
    });
    if (createAml.blocked) {
      await logSecurityEvent({
        userId: auth.user.id,
        eventType: "MERCHANT_STORE_AML_WALLET_BLOCKED",
        ipAddress: extractClientIp(request.headers),
        userAgent: request.headers.get("user-agent"),
        severity: "critical",
        details: `Blocked store creation with screened payout address ${item.addr} on ${item.scope} (${createAml.match?.risk_category}).`,
      });
      return NextResponse.json(
        {
          error:
            "Payout wallet rejected by automated AML/sanctions compliance screening.",
          code: "AML_ADDRESS_BLOCKED",
          risk_category: createAml.match?.risk_category,
        },
        { status: 403 }
      );
    }
  }

  const storeId = generateId("mrc");
  const apiKey = generateMerchantApiKey();
  const webhookSecret = generateWebhookSecret();
  const now = new Date().toISOString();

  await execute(
    `INSERT INTO merchants (
      id, user_id, name, website_url, api_key_prefix, api_key_hash,
      api_key_encrypted, webhook_secret_encrypted, callback_url,
      default_settlement_mode,
      wallet_base, wallet_polygon, wallet_arbitrum, wallet_bsc, wallet_base_sepolia,
      solana_payout_address, bitcoin_payout_address,
      litecoin_payout_address, dogecoin_payout_address, tron_payout_address,
      created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22)`,
    [
      storeId,
      auth.user.id,
      sanitizePlainText(parsed.data.name, 80),
      parsed.data.website_url?.trim() || null,
      `${apiKey.slice(0, 14)}...`,
      sha256Hex(apiKey),
      encryptAesGcm(apiKey),
      encryptAesGcm(webhookSecret),
      parsed.data.callback_url?.trim() || null,
      // A new store cannot opt out of the router; see allow_direct_settlement.
      parsed.data.default_settlement_mode === "router_split"
        ? "router_split"
        : "auto",
      wallet,
      wallet,
      wallet,
      wallet,
      wallet,
      solWallet,
      btcWallet,
      ltcWallet,
      dogeWallet,
      tronWallet,
      now,
      now,
    ]
  );

  const extraChains = [
    solWallet && "Solana",
    btcWallet && "Bitcoin",
    ltcWallet && "Litecoin",
    dogeWallet && "Dogecoin",
    tronWallet && "TRON",
  ].filter(Boolean);
  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "MERCHANT_STORE_CREATED",
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
    severity: "info",
    details: `Created merchant store "${parsed.data.name}" (${storeId})${
      extraChains.length ? ` with payout addresses for EVM, ${extraChains.join(", ")}` : ""
    }.`,
  });

  return NextResponse.json(
    {
      store_id: storeId,
      api_key: apiKey,
      webhook_secret: webhookSecret,
    },
    { status: 201, headers: NO_STORE }
  );
}

const UpdateStoreSchema = z.object({
  store_id: z.string().min(4),
  name: z.string().min(2).max(80),
  callback_url: optionalCallbackUrl(),
  default_settlement_mode: z.enum(["auto", "router_split", "direct_p2p"]),
  wallet_base: z.string().refine((a) => isValidEvmAddress(a.trim())),
  wallet_polygon: z.string().refine((a) => isValidEvmAddress(a.trim())),
  wallet_arbitrum: z.string().refine((a) => isValidEvmAddress(a.trim())),
  wallet_bsc: z.string().refine((a) => isValidEvmAddress(a.trim())),
  wallet_base_sepolia: z.string().refine((a) => isValidEvmAddress(a.trim())),
  solana_payout_address: optionalSolanaSchema,
  bitcoin_payout_address: optionalBitcoinSchema,
  litecoin_payout_address: optionalLitecoinSchema,
  dogecoin_payout_address: optionalDogecoinSchema,
  tron_payout_address: optionalTronSchema,
  wallet_lock_otp: z.string().optional(),
});

/**
 * PATCH with only {store_id, callback_url} changes the webhook URL and
 * nothing else. Sending the full form from a page loaded earlier could put
 * back payout wallets that were changed since; this form cannot.
 */
const UpdateCallbackOnlySchema = z.object({
  store_id: z.string().min(4),
  callback_url: optionalCallbackUrl(),
});

function isCallbackOnlyBody(body: unknown): boolean {
  if (!body || typeof body !== "object" || Array.isArray(body)) return false;
  const keys = Object.keys(body);
  return (
    keys.includes("callback_url") &&
    keys.every((key) => key === "store_id" || key === "callback_url")
  );
}

export async function PATCH(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limiter = await checkRateLimit(`merchant_store_update:${auth.user.id}`, 30, 10 * 60_000);
  if (!limiter.allowed) {
    return tooManyRequests(limiter.resetAt, "Too many store updates. Wait a few minutes and try again.");
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (isCallbackOnlyBody(body)) {
    const parsedCallback = UpdateCallbackOnlySchema.safeParse(body);
    if (!parsedCallback.success) {
      return NextResponse.json(
        {
          error:
            Object.values(parsedCallback.error.flatten().fieldErrors).flat()[0] ||
            "Enter a valid https:// webhook URL, or leave it empty.",
        },
        { status: 400 }
      );
    }
    const target = await queryOne<MerchantRow>(
      "SELECT * FROM merchants WHERE id = $1 AND user_id = $2",
      [parsedCallback.data.store_id, auth.user.id]
    );
    if (!target) {
      return NextResponse.json({ error: "Store not found." }, { status: 404 });
    }
    const nextCallback = parsedCallback.data.callback_url?.trim() || null;
    if ((target.callback_url || "").trim() !== (nextCallback || "")) {
      await execute(
        "UPDATE merchants SET callback_url = $1, updated_at = $2 WHERE id = $3 AND user_id = $4",
        [nextCallback, new Date().toISOString(), target.id, auth.user.id]
      );
      await logCallbackUrlChange({ request, userId: auth.user.id, store: target, next: nextCallback });
    }
    return NextResponse.json({ updated: true, callback_url: nextCallback });
  }

  const parsed = UpdateStoreSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Validation failed. Check your payout addresses (EVM 0x..., Solana, Bitcoin, Litecoin, Dogecoin, TRON).";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const store = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1 AND user_id = $2",
    [parsed.data.store_id, auth.user.id]
  );

  if (!store) {
    return NextResponse.json({ error: "Store not found." }, { status: 404 });
  }

  const nextSolana =
    parsed.data.solana_payout_address !== undefined
      ? parsed.data.solana_payout_address.trim()
      : store.solana_payout_address || "";
  const nextBitcoin =
    parsed.data.bitcoin_payout_address !== undefined
      ? parsed.data.bitcoin_payout_address.trim()
      : store.bitcoin_payout_address || "";
  // Left out of the request: the stored address stays as it is.
  const keepOrSet = (given: string | undefined, stored: string | undefined) =>
    given !== undefined ? given.trim() : stored || "";
  const nextLitecoin = keepOrSet(parsed.data.litecoin_payout_address, store.litecoin_payout_address);
  const nextDogecoin = keepOrSet(parsed.data.dogecoin_payout_address, store.dogecoin_payout_address);
  const nextTron = keepOrSet(parsed.data.tron_payout_address, store.tron_payout_address);

  const nextWallets = {
    wallet_base: normalizeAddress(parsed.data.wallet_base.trim()),
    wallet_polygon: normalizeAddress(parsed.data.wallet_polygon.trim()),
    wallet_arbitrum: normalizeAddress(parsed.data.wallet_arbitrum.trim()),
    wallet_bsc: normalizeAddress(parsed.data.wallet_bsc.trim()),
    wallet_base_sepolia: normalizeAddress(
      parsed.data.wallet_base_sepolia.trim()
    ),
    solana_payout_address: nextSolana,
    bitcoin_payout_address: nextBitcoin,
    litecoin_payout_address: nextLitecoin,
    dogecoin_payout_address: nextDogecoin,
    tron_payout_address: nextTron,
  };

  const walletsChanged =
    nextWallets.wallet_base.toLowerCase() !== store.wallet_base.toLowerCase() ||
    nextWallets.wallet_polygon.toLowerCase() !==
      store.wallet_polygon.toLowerCase() ||
    nextWallets.wallet_arbitrum.toLowerCase() !==
      store.wallet_arbitrum.toLowerCase() ||
    nextWallets.wallet_bsc.toLowerCase() !== store.wallet_bsc.toLowerCase() ||
    nextWallets.wallet_base_sepolia.toLowerCase() !==
      store.wallet_base_sepolia.toLowerCase() ||
    nextWallets.solana_payout_address !==
      (store.solana_payout_address || "") ||
    nextWallets.bitcoin_payout_address !==
      (store.bitcoin_payout_address || "") ||
    nextWallets.litecoin_payout_address !== (store.litecoin_payout_address || "") ||
    nextWallets.dogecoin_payout_address !== (store.dogecoin_payout_address || "") ||
    nextWallets.tron_payout_address !== (store.tron_payout_address || "");

  if (walletsChanged) {
    const candidateScopes: Array<{ addr: string; chain: string }> = [
      { addr: nextWallets.wallet_base, chain: "base" },
      { addr: nextWallets.wallet_polygon, chain: "polygon" },
      { addr: nextWallets.wallet_arbitrum, chain: "arbitrum" },
      { addr: nextWallets.wallet_bsc, chain: "bsc" },
      { addr: nextWallets.wallet_base_sepolia, chain: "base_sepolia" },
    ];
    if (nextWallets.solana_payout_address) {
      candidateScopes.push({
        addr: nextWallets.solana_payout_address,
        chain: "solana",
      });
    }
    if (nextWallets.bitcoin_payout_address) {
      candidateScopes.push({
        addr: nextWallets.bitcoin_payout_address,
        chain: "bitcoin",
      });
    }
    for (const [addr, chain] of [
      [nextWallets.litecoin_payout_address, "litecoin"],
      [nextWallets.dogecoin_payout_address, "dogecoin"],
      [nextWallets.tron_payout_address, "tron"],
    ] as const) {
      if (addr) candidateScopes.push({ addr, chain });
    }

    const checkedPairs = new Set<string>();
    for (const item of candidateScopes) {
      const key = `${item.addr}:${item.chain}`;
      if (checkedPairs.has(key)) continue;
      checkedPairs.add(key);

      const amlRes = await checkAddressAmlRisk(item.addr, {
        chainScope: item.chain,
        logContext: "merchant_wallet_save",
      });
      if (amlRes.blocked) {
        await logSecurityEvent({
          userId: auth.user.id,
          eventType: "MERCHANT_PAYOUT_AML_BLOCKED",
          ipAddress: extractClientIp(request.headers),
          userAgent: request.headers.get("user-agent"),
          severity: "critical",
          details: `Blocked payout wallet update on store ${store.id} (${item.chain}): ${item.addr} matched ${amlRes.match?.risk_category}.`,
        });
        return NextResponse.json(
          {
            error: `Payout wallet ${item.addr} on ${item.chain} is restricted under automated AML/sanctions screening.`,
            code: "AML_ADDRESS_BLOCKED",
            risk_category: amlRes.match?.risk_category,
          },
          { status: 403 }
        );
      }
    }
  }

  if (
    walletsChanged &&
    (Number(auth.user.two_fa_enabled) === 1 ||
      auth.user.role === "super_admin")
  ) {
    if (!parsed.data.wallet_lock_otp) {
      return NextResponse.json(
        {
          error:
            "2FA Wallet-Lock Active: Modifying payout wallet addresses requires a fresh 6-digit OTP code.",
          requires_wallet_otp: true,
        },
        { status: 403 }
      );
    }

    const otpCheck = await verifyOtpChallenge({
      userId: auth.user.id,
      purpose: "wallet_lock",
      code: parsed.data.wallet_lock_otp,
    });

    if (!otpCheck.valid) {
      await logSecurityEvent({
        userId: auth.user.id,
        eventType: "MERCHANT_WALLET_LOCK_REJECTED",
        ipAddress: extractClientIp(request.headers),
        userAgent: request.headers.get("user-agent"),
        severity: "warning",
        details: `Rejected payout wallet update on store ${store.id}: ${otpCheck.error}`,
      });
      return NextResponse.json(
        { error: otpCheck.error || "Invalid Wallet-Lock OTP." },
        { status: 403 }
      );
    }
  }

  const nextCallbackUrl = parsed.data.callback_url?.trim() || null;
  await execute(
    `UPDATE merchants
     SET name = $1,
         callback_url = $2,
         default_settlement_mode = $3,
         wallet_base = $4,
         wallet_polygon = $5,
         wallet_arbitrum = $6,
         wallet_bsc = $7,
         wallet_base_sepolia = $8,
         solana_payout_address = $9,
         bitcoin_payout_address = $10,
         updated_at = $11,
         litecoin_payout_address = $14,
         dogecoin_payout_address = $15,
         tron_payout_address = $16
     WHERE id = $12 AND user_id = $13`,
    [
      sanitizePlainText(parsed.data.name, 80),
      nextCallbackUrl,
      // Direct transfers skip the on-chain fee, so only the platform operator
      // can turn them on for a store.
      parsed.data.default_settlement_mode === "direct_p2p" &&
      Number(store.allow_direct_settlement ?? 0) !== 1
        ? "auto"
        : parsed.data.default_settlement_mode,
      nextWallets.wallet_base,
      nextWallets.wallet_polygon,
      nextWallets.wallet_arbitrum,
      nextWallets.wallet_bsc,
      nextWallets.wallet_base_sepolia,
      nextWallets.solana_payout_address,
      nextWallets.bitcoin_payout_address,
      new Date().toISOString(),
      store.id,
      auth.user.id,
      nextWallets.litecoin_payout_address,
      nextWallets.dogecoin_payout_address,
      nextWallets.tron_payout_address,
    ]
  );

  await logCallbackUrlChange({ request, userId: auth.user.id, store, next: nextCallbackUrl });

  if (walletsChanged) {
    const changeIp = extractClientIp(request.headers);
    const changeAgent = request.headers.get("user-agent");
    deferTask("notify-wallets-changed", () =>
      notifyPayoutWalletsChanged({
        userId: auth.user.id,
        storeName: store.name,
        ip: changeIp,
        userAgent: changeAgent,
      })
    );
    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "MERCHANT_PAYOUT_WALLET_UPDATED",
      ipAddress: extractClientIp(request.headers),
      userAgent: request.headers.get("user-agent"),
      severity: "warning",
      details: `Updated multi-chain payout wallet addresses for store "${store.name}" (${store.id}).`,
    });
  }

  return NextResponse.json({ updated: true });
}

const KeyActionSchema = z.object({
  store_id: z.string().min(4),
  action: z.enum([
    "reveal_secrets",
    "rotate_api_key",
    "rotate_webhook_secret",
  ]),
  /**
   * reveal_secrets only: which value to return. Left out, both are returned,
   * as this action always did.
   */
  secret: z.enum(["api_key", "webhook_secret", "both"]).optional(),
  /** A fresh code from request_wallet_lock_otp; required on 2FA accounts. */
  otp_code: z
    .string()
    .trim()
    .regex(/^(?:\d{6})?$/, "The code has 6 digits.")
    .optional(),
});

/** Showing or rotating a secret needs a code where changing a payout wallet does. */
function secretActionsNeedCode(user: { two_fa_enabled: number; role: string }): boolean {
  return Number(user.two_fa_enabled) === 1 || user.role === "super_admin";
}

export async function PUT(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = KeyActionSchema.safeParse(body);
  if (!parsed.success) {
    const codeIssue = parsed.error.issues.find((issue) => issue.path[0] === "otp_code");
    return NextResponse.json({ error: codeIssue?.message || "Invalid action" }, { status: 400 });
  }
  const action = parsed.data.action;
  const isReveal = action === "reveal_secrets";
  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");

  const limiter = isReveal
    ? await checkRateLimit(`merchant_secret_reveal:${auth.user.id}`, 10, 60 * 60_000)
    : await checkRateLimit(`merchant_secret_rotate:${auth.user.id}`, 10, 60 * 60_000);
  if (!limiter.allowed) {
    return tooManyRequests(
      limiter.resetAt,
      isReveal
        ? "Keys and secrets can be shown 10 times per hour. Try again later."
        : "Keys and secrets can be rotated 10 times per hour. Try again later."
    );
  }

  const store = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1 AND user_id = $2",
    [parsed.data.store_id, auth.user.id]
  );

  if (!store) {
    return NextResponse.json({ error: "Store not found." }, { status: 404 });
  }

  const which = parsed.data.secret ?? "both";
  const subject = isReveal
    ? which === "api_key"
      ? "the API key"
      : which === "webhook_secret"
        ? "the webhook secret"
        : "the API key and webhook secret"
    : action === "rotate_api_key"
      ? "the API key"
      : "the webhook secret";

  if (secretActionsNeedCode(auth.user)) {
    const code = (parsed.data.otp_code || "").trim();
    if (!code) {
      return NextResponse.json(
        {
          error: `Your account uses two-factor authentication: send a code to your Telegram chat and enter it to ${
            isReveal ? "show" : "rotate"
          } ${subject}.`,
          code: "OTP_REQUIRED",
          requires_otp: true,
        },
        { status: 403 }
      );
    }
    const check = await verifyOtpChallenge({
      userId: auth.user.id,
      purpose: "wallet_lock",
      code,
    });
    if (!check.valid) {
      await logSecurityEvent({
        userId: auth.user.id,
        eventType: isReveal ? "MERCHANT_API_SECRET_REVEAL_REJECTED" : "MERCHANT_API_SECRET_ROTATE_REJECTED",
        ipAddress: ip,
        userAgent,
        severity: "warning",
        details: `Refused to ${isReveal ? "show" : "rotate"} ${subject} of store "${store.name}" (${store.id}): ${
          check.error || "the one-time code was not valid"
        }`,
      });
      return NextResponse.json(
        { error: check.error || "The code is not valid. Send a new one and try again.", code: "OTP_INVALID" },
        { status: 403 }
      );
    }
  }

  if (isReveal) {
    let apiKey: string | undefined;
    let webhookSecret: string | undefined;
    try {
      if (which !== "webhook_secret") apiKey = decryptAesGcm(store.api_key_encrypted);
      if (which !== "api_key") webhookSecret = decryptAesGcm(store.webhook_secret_encrypted);
    } catch {
      return NextResponse.json(
        { error: `${subject.charAt(0).toUpperCase()}${subject.slice(1)} could not be read. Rotate it to get a new one.` },
        { status: 500 }
      );
    }

    // Never the value: only which secret, of which store.
    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "MERCHANT_API_SECRET_REVEALED",
      ipAddress: ip,
      userAgent,
      severity: "info",
      details: `Showed ${subject} of store "${store.name}" (${store.id}).`,
    });
    sendAccountSecurityNotice(
      auth.user.id,
      accountSecurityNoticeLines({
        title: `${which === "webhook_secret" ? "webhook secret" : which === "api_key" ? "API key" : "API key and webhook secret"} shown`,
        username: auth.user.username,
        detail: `Store: ${store.name}`,
        ip,
        userAgent,
      })
    );

    const out: { api_key?: string; webhook_secret?: string } = {};
    if (apiKey !== undefined) out.api_key = apiKey;
    if (webhookSecret !== undefined) out.webhook_secret = webhookSecret;
    return NextResponse.json(out, { headers: NO_STORE });
  }

  const now = new Date().toISOString();
  if (action === "rotate_api_key") {
    const newApiKey = generateMerchantApiKey();
    await execute(
      `UPDATE merchants
       SET api_key_prefix = $1, api_key_hash = $2, api_key_encrypted = $3, updated_at = $4
       WHERE id = $5 AND user_id = $6`,
      [
        `${newApiKey.slice(0, 14)}...`,
        sha256Hex(newApiKey),
        encryptAesGcm(newApiKey),
        now,
        store.id,
        auth.user.id,
      ]
    );

    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "MERCHANT_API_KEY_ROTATED",
      ipAddress: ip,
      userAgent,
      severity: "warning",
      details: `Rotated Merchant API Key for store "${store.name}" (${store.id}).`,
    });
    sendAccountSecurityNotice(
      auth.user.id,
      accountSecurityNoticeLines({
        title: "API key rotated",
        username: auth.user.username,
        detail: `Store: ${store.name}. The previous key no longer works.`,
        ip,
        userAgent,
        nowIso: now,
      })
    );

    return NextResponse.json(
      { api_key: newApiKey, api_key_prefix: `${newApiKey.slice(0, 14)}...` },
      { headers: NO_STORE }
    );
  }

  const newSecret = generateWebhookSecret();
  await execute(
    `UPDATE merchants
     SET webhook_secret_encrypted = $1, updated_at = $2
     WHERE id = $3 AND user_id = $4`,
    [encryptAesGcm(newSecret), now, store.id, auth.user.id]
  );

  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "MERCHANT_WEBHOOK_SECRET_ROTATED",
    ipAddress: ip,
    userAgent,
    severity: "warning",
    details: `Rotated Webhook HMAC Secret for store "${store.name}" (${store.id}).`,
  });
  sendAccountSecurityNotice(
    auth.user.id,
    accountSecurityNoticeLines({
      title: "webhook secret rotated",
      username: auth.user.username,
      detail: `Store: ${store.name}. Webhooks are now signed with the new secret only.`,
      ip,
      userAgent,
      nowIso: now,
    })
  );

  return NextResponse.json({ webhook_secret: newSecret }, { headers: NO_STORE });
}
