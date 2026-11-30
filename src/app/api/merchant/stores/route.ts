import { NextResponse } from "next/server";
import { z } from "zod";
import { optionalCallbackUrl } from "@/lib/callback-url-schema";
import {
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

const CreateStoreSchema = z.object({
  name: z.string().min(2).max(80),
  website_url: z.string().url().optional().or(z.literal("")),
  callback_url: optionalCallbackUrl(),
  default_settlement_mode: z
    .enum(["auto", "router_split", "direct_p2p"])
    .optional(),
  payout_wallet: z
    .string()
    .refine((a) => isValidEvmAddress(a.trim()), "Valid 0x wallet required"),
  solana_payout_address: optionalSolanaSchema,
  bitcoin_payout_address: optionalBitcoinSchema,
});

export async function POST(request: Request) {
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

  const screenList: Array<{ addr: string; scope: string }> = [
    { addr: wallet, scope: "evm" },
  ];
  if (solWallet) screenList.push({ addr: solWallet, scope: "solana" });
  if (btcWallet) screenList.push({ addr: btcWallet, scope: "bitcoin" });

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
      created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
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
      now,
      now,
    ]
  );

  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "MERCHANT_STORE_CREATED",
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
    severity: "info",
    details: `Created merchant store "${parsed.data.name}" (${storeId}).`,
  });

  return NextResponse.json(
    {
      store_id: storeId,
      api_key: apiKey,
      webhook_secret: webhookSecret,
    },
    { status: 201 }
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

export async function PATCH(request: Request) {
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
      parsed.data.callback_url?.trim() || null,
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
});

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
    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  }

  const store = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1 AND user_id = $2",
    [parsed.data.store_id, auth.user.id]
  );

  if (!store) {
    return NextResponse.json({ error: "Store not found." }, { status: 404 });
  }

  if (parsed.data.action === "reveal_secrets") {
    const apiKey = decryptAesGcm(store.api_key_encrypted);
    const webhookSecret = decryptAesGcm(store.webhook_secret_encrypted);
    return NextResponse.json({
      api_key: apiKey,
      webhook_secret: webhookSecret,
    });
  }

  const now = new Date().toISOString();
  if (parsed.data.action === "rotate_api_key") {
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
      ipAddress: extractClientIp(request.headers),
      userAgent: request.headers.get("user-agent"),
      severity: "warning",
      details: `Rotated Merchant API Key for store "${store.name}" (${store.id}).`,
    });

    return NextResponse.json({ api_key: newApiKey });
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
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
    severity: "warning",
    details: `Rotated Webhook HMAC Secret for store "${store.name}" (${store.id}).`,
  });

  return NextResponse.json({ webhook_secret: newSecret });
}
