import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  logSecurityEvent,
  queryOne,
  withTransaction,
} from "@/lib/db";
import {
  hashPassword,
  encryptAesGcm,
  sha256Hex,
  generatePersonalApiKey,
  generateMerchantApiKey,
  generateWebhookSecret,
  generateId,
  sanitizePlainText,
  extractClientIp,
} from "@/lib/security";
import { isValidEvmAddress, normalizeAddress } from "@/lib/chains";
import { checkAddressAmlRisk } from "@/lib/aml-screening";
import { sendAdminTelegramAlert } from "@/lib/runtime-config";
import { deferTask } from "@/lib/defer";
import { sendWelcomeEmailAfterRegistration } from "@/lib/welcome-email";
import {
  AFFILIATE_REF_COOKIE,
  generateCandidateReferralCode,
  parseCookieValue,
  resolveReferrerForRegistration,
} from "@/lib/affiliates";

const RegisterSchema = z.object({
  username: z
    .string()
    .min(3, "Username must be at least 3 characters")
    .max(40, "Username must be at most 40 characters")
    .regex(
      /^[\p{L}\p{N}_.-]+$/u,
      "Username may contain letters, numbers, underscores, dots, and hyphens"
    ),
  password: z
    .string()
    .min(12, "Password must be at least 12 characters")
    .max(128, "Password must be at most 128 characters"),
  email: z.string().email("Invalid email format").optional().or(z.literal("")),
  payout_wallet: z
    .string()
    .refine(
      (addr) => isValidEvmAddress(addr.trim()),
      "Provide a valid 0x EVM payout wallet address"
    ),
  store_name: z.string().max(80).optional(),
  referral_code: z.string().max(24).optional(),
});

export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`auth_register:${ip}`, 10, 15 * 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many registration attempts. Try again later." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = RegisterSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid registration fields.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const cleanUsername = sanitizePlainText(parsed.data.username, 40);
  const existing = await queryOne<{ id: string }>(
    "SELECT id FROM users WHERE LOWER(username) = LOWER($1) LIMIT 1",
    [cleanUsername]
  );

  if (existing) {
    return NextResponse.json(
      { error: "Username is already registered." },
      { status: 409 }
    );
  }

  const normalizedWallet = normalizeAddress(parsed.data.payout_wallet.trim());
  const amlCheck = await checkAddressAmlRisk(normalizedWallet, {
    logContext: "merchant_wallet_save",
  });
  if (amlCheck.blocked) {
    await logSecurityEvent({
      eventType: "REGISTER_AML_WALLET_BLOCKED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "critical",
      details: `Blocked merchant registration with screened payout address ${normalizedWallet} (${amlCheck.match?.risk_category}).`,
    });
    return NextResponse.json(
      {
        error:
          "This payout wallet address is restricted under automated AML/sanctions screening and cannot be registered.",
        code: "AML_ADDRESS_BLOCKED",
        risk_category: amlCheck.match?.risk_category,
      },
      { status: 403 }
    );
  }

  const passwordHash = await hashPassword(parsed.data.password);
  const personalApiKey = generatePersonalApiKey();
  const personalKeyHash = sha256Hex(personalApiKey);
  const personalKeyEncrypted = encryptAesGcm(personalApiKey);

  const emailTrimmed = parsed.data.email?.trim() || "";
  const emailEncrypted = emailTrimmed ? encryptAesGcm(emailTrimmed) : null;

  const explicitRefCode = parsed.data.referral_code?.trim() || "";
  const cookieRefCode =
    parseCookieValue(request.headers.get("cookie"), AFFILIATE_REF_COOKIE) || "";
  const activeRefCode = explicitRefCode || cookieRefCode;

  let referredByUserId: string | null = null;
  if (activeRefCode) {
    const refResolution = await resolveReferrerForRegistration({
      referralCode: activeRefCode,
      newEmail: emailTrimmed,
      newPayoutWallet: normalizedWallet,
    });

    if (refResolution.selfReferralBlocked) {
      await logSecurityEvent({
        eventType: "REGISTER_SELF_REFERRAL_BLOCKED",
        ipAddress: ip,
        userAgent: request.headers.get("user-agent"),
        severity: "warning",
        details: `Blocked self-referral attempt on signup "${cleanUsername}" (${refResolution.reason}).`,
      });
      return NextResponse.json(
        {
          error:
            "Self-referral is prohibited: you cannot use a referral code tied to your own email or payout wallet.",
          code: "SELF_REFERRAL_BLOCKED",
        },
        { status: 400 }
      );
    }

    if (refResolution.invalidCode && explicitRefCode) {
      return NextResponse.json(
        {
          error: "Referral code is invalid or inactive.",
          code: "INVALID_REFERRAL_CODE",
        },
        { status: 400 }
      );
    }

    referredByUserId = refResolution.referrerUserId;
  }

  let newUserReferralCode = generateCandidateReferralCode();
  for (let i = 0; i < 15; i++) {
    const existsCode = await queryOne<{ id: string }>(
      "SELECT id FROM users WHERE referral_code = $1 LIMIT 1",
      [newUserReferralCode]
    );
    if (!existsCode) break;
    newUserReferralCode = generateCandidateReferralCode();
  }

  const userId = generateId("usr");
  const storeId = generateId("mrc");
  const storeApiKey = generateMerchantApiKey();
  const storeWebhookSecret = generateWebhookSecret();
  const now = new Date().toISOString();
  const storeName =
    sanitizePlainText(parsed.data.store_name || "", 80) ||
    `${cleanUsername} Primary Store`;

  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO users (
        id, username, password_hash, email_encrypted,
        personal_key_hash, personal_key_encrypted,
        default_payout_wallet, role, status, is_verified,
        two_fa_enabled, telegram_chat_id,
        referral_code, referred_by_user_id,
        created_at, updated_at
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'merchant', 'active', 0, 0, NULL, $8, $9, $10, $11)`,
      [
        userId,
        cleanUsername,
        passwordHash,
        emailEncrypted,
        personalKeyHash,
        personalKeyEncrypted,
        normalizedWallet,
        newUserReferralCode,
        referredByUserId,
        now,
        now,
      ]
    );

    await client.query(
      `INSERT INTO merchants (
        id, user_id, name, website_url, api_key_prefix, api_key_hash,
        api_key_encrypted, webhook_secret_encrypted, callback_url,
        default_settlement_mode,
        wallet_base, wallet_polygon, wallet_arbitrum, wallet_bsc, wallet_base_sepolia,
        created_at, updated_at
      ) VALUES ($1, $2, $3, NULL, $4, $5, $6, $7, NULL, 'auto', $8, $9, $10, $11, $12, $13, $14)`,
      [
        storeId,
        userId,
        storeName,
        `${storeApiKey.slice(0, 14)}...`,
        sha256Hex(storeApiKey),
        encryptAesGcm(storeApiKey),
        encryptAesGcm(storeWebhookSecret),
        normalizedWallet,
        normalizedWallet,
        normalizedWallet,
        normalizedWallet,
        normalizedWallet,
        now,
        now,
      ]
    );
  });

  await logSecurityEvent({
    userId,
    eventType: "USER_REGISTERED",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: "info",
    details: `Registered merchant account "${cleanUsername}" and provisioned default store.`,
  });

  deferTask("alert-new-merchant", () => sendAdminTelegramAlert("newMerchant", [
    `New Merchant Registered: ${cleanUsername}`,
    `Store: ${storeName}`,
    `User ID: ${userId}`,
  ]));

  // After the response: registration never waits for, or fails because of, the email.
  if (emailTrimmed) {
    deferTask("welcome-email", () =>
      sendWelcomeEmailAfterRegistration({
        to: emailTrimmed,
        username: cleanUsername,
        userId,
        storeId,
        registeredAt: now,
        ipAddress: ip,
        userAgent: request.headers.get("user-agent"),
      })
    );
  }

  return NextResponse.json(
    {
      user_id: userId,
      username: cleanUsername,
      personal_api_key: personalApiKey,
      default_store_id: storeId,
      message:
        "Account created. Back up your Personal Access API Key immediately — it is required on every login and will not be shown again.",
    },
    { status: 201 }
  );
}
