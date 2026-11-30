import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  logAdminAudit,
  logSecurityEvent,
  setSystemSetting,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import {
  VAULT_KEY_DEFINITIONS,
  getRuntimeConfig,
  getSafeAdminIntegrationsView,
  invalidateRuntimeConfigCache,
  maskSecretValue,
  type VaultSecretKey,
} from "@/lib/runtime-config";
import { sendTestAdminEmail, sendTransactionalEmail } from "@/lib/mailer";
import { buildWelcomeEmailFor } from "@/lib/welcome-email";
import { testPriceFeedConnection } from "@/lib/price-feed";
import { encryptAesGcm, extractClientIp } from "@/lib/security";
import { verifyAdminStepUp } from "@/lib/totp";
import {
  clearPendingAdminChat,
  createTelegramLink,
  getPendingAdminChat,
  getTelegramWebhookStatus,
  registerTelegramWebhook,
  removeTelegramWebhook,
} from "@/lib/telegram-hub";

const VAULT_SECRET_KEYS = [
  "resend_api_key",
  "telegram_bot_token",
  "coingecko_api_key",
  "etherscan_api_key",
  "external_aml_api_key",
  "trongrid_api_key",
] as const;

const PutIntegrationsSchema = z.object({
  secrets: z
    // partialRecord: only the keys the admin typed are sent. z.record with an
    // enum key requires every key in zod 4, which made every save fail.
    .partialRecord(z.enum(VAULT_SECRET_KEYS), z.string().max(500).nullable())
    .optional(),
  clear_keys: z.array(z.enum(VAULT_SECRET_KEYS)).optional(),
  contact_from_email: z.string().min(3).max(160).optional(),
  contact_to_email: z.string().email("Invalid destination email").max(160).optional(),
  welcome_email_enabled: z.boolean().optional(),
  telegram_admin_chat_id: z.string().max(64).optional(),
  alert_admin_login: z.boolean().optional(),
  alert_new_merchant: z.boolean().optional(),
  alert_large_invoice_paid: z.boolean().optional(),
  alert_large_invoice_threshold_usd: z.number().min(10).max(10000000).optional(),
  alert_rpc_failover: z.boolean().optional(),
  alert_contact_form: z.boolean().optional(),
  alert_payment_confirmed: z.boolean().optional(),
  alert_low_gas: z.boolean().optional(),
  alert_security: z.boolean().optional(),
  master_pin: z.string().optional(),
  two_fa_code: z.string().optional(),
});

const TestIntegrationSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("test_email"),
    recipient: z.string().email().optional(),
  }),
  z.object({
    action: z.literal("test_welcome_email"),
    recipient: z.string().email().optional(),
  }),
  z.object({
    action: z.literal("test_telegram"),
    chat_id: z.string().max(64).optional(),
  }),
  z.object({
    action: z.literal("test_price_feed"),
  }),
  z.object({
    action: z.literal("test_etherscan"),
  }),
  z.object({ action: z.literal("telegram_status") }),
  z.object({ action: z.literal("telegram_register_webhook") }),
  z.object({ action: z.literal("telegram_remove_webhook") }),
  z.object({ action: z.literal("telegram_admin_link") }),
]);

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const integrations = await getSafeAdminIntegrationsView();
  return NextResponse.json(integrations);
}

export async function PUT(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = PutIntegrationsSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid integrations payload.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const stepUp = await verifyAdminStepUp({
    user: guard.auth.user,
    masterPin: parsed.data.master_pin,
    twoFaCode: parsed.data.two_fa_code,
    purpose: "admin_gate",
  });

  if (!stepUp.valid) {
    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "VAULT_STEP_UP_REJECTED",
      target: "system_settings:vault",
      details: { reason: stepUp.error || "failed_step_up" },
      ipAddress: ip,
      userAgent,
    });
    return NextResponse.json(
      { error: stepUp.error, requires_step_up: true },
      { status: 403 }
    );
  }

  const updatedKeys: string[] = [];
  const clearedKeys: string[] = [];
  const maskedPreviews: Record<string, string> = {};

  if (parsed.data.clear_keys) {
    for (const key of parsed.data.clear_keys) {
      const def = VAULT_KEY_DEFINITIONS.find((d) => d.key === key);
      if (def) {
        await setSystemSetting(def.dbKey, "");
        clearedKeys.push(key);
      }
    }
  }

  if (parsed.data.secrets) {
    for (const [rawKey, rawVal] of Object.entries(parsed.data.secrets)) {
      const key = rawKey as VaultSecretKey;
      const def = VAULT_KEY_DEFINITIONS.find((d) => d.key === key);
      if (!def) continue;

      if (rawVal === null) {
        await setSystemSetting(def.dbKey, "");
        clearedKeys.push(key);
      } else if (typeof rawVal === "string" && rawVal.trim().length > 0) {
        const cleanSecret = rawVal.trim();
        await setSystemSetting(def.dbKey, encryptAesGcm(cleanSecret));
        updatedKeys.push(key);
        maskedPreviews[key] = maskSecretValue(cleanSecret);
      }
    }
  }

  if (parsed.data.contact_from_email !== undefined) {
    await setSystemSetting(
      "contact_from_email",
      parsed.data.contact_from_email.trim()
    );
    updatedKeys.push("contact_from_email");
  }
  if (parsed.data.contact_to_email !== undefined) {
    await setSystemSetting(
      "contact_to_email",
      parsed.data.contact_to_email.trim()
    );
    updatedKeys.push("contact_to_email");
  }
  if (parsed.data.telegram_admin_chat_id !== undefined) {
    const nextAdminChat = parsed.data.telegram_admin_chat_id.trim();
    await setSystemSetting("telegram_admin_chat_id", nextAdminChat);
    updatedKeys.push("telegram_admin_chat_id");
    // A chat offered through the one-click link is used once it is saved.
    const pendingAdmin = await getPendingAdminChat();
    if (pendingAdmin && pendingAdmin.chatId === nextAdminChat) {
      await clearPendingAdminChat();
    }
  }
  for (const [field, settingKey] of [
    ["alert_contact_form", "alert_contact_form"],
    ["alert_payment_confirmed", "alert_payment_confirmed"],
    ["alert_low_gas", "alert_low_gas"],
    ["alert_security", "alert_security"],
    ["welcome_email_enabled", "welcome_email_enabled"],
  ] as const) {
    const value = parsed.data[field];
    if (value !== undefined) {
      await setSystemSetting(settingKey, value ? "true" : "false");
      updatedKeys.push(settingKey);
    }
  }
  if (parsed.data.alert_admin_login !== undefined) {
    await setSystemSetting(
      "alert_admin_login",
      parsed.data.alert_admin_login ? "true" : "false"
    );
    updatedKeys.push("alert_admin_login");
  }
  if (parsed.data.alert_new_merchant !== undefined) {
    await setSystemSetting(
      "alert_new_merchant",
      parsed.data.alert_new_merchant ? "true" : "false"
    );
    updatedKeys.push("alert_new_merchant");
  }
  if (parsed.data.alert_large_invoice_paid !== undefined) {
    await setSystemSetting(
      "alert_large_invoice_paid",
      parsed.data.alert_large_invoice_paid ? "true" : "false"
    );
    updatedKeys.push("alert_large_invoice_paid");
  }
  if (parsed.data.alert_large_invoice_threshold_usd !== undefined) {
    await setSystemSetting(
      "alert_large_invoice_threshold_usd",
      String(parsed.data.alert_large_invoice_threshold_usd)
    );
    updatedKeys.push("alert_large_invoice_threshold_usd");
  }
  if (parsed.data.alert_rpc_failover !== undefined) {
    await setSystemSetting(
      "alert_rpc_failover",
      parsed.data.alert_rpc_failover ? "true" : "false"
    );
    updatedKeys.push("alert_rpc_failover");
  }

  invalidateRuntimeConfigCache();

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "UPDATE_INTEGRATION_VAULT",
    target: "system_settings:vault",
    details: {
      updated_keys: updatedKeys,
      cleared_keys: clearedKeys,
      masked_previews: maskedPreviews,
      verified_by: stepUp.verifiedBy,
    },
    ipAddress: ip,
    userAgent,
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_VAULT_UPDATED",
    ipAddress: ip,
    userAgent,
    severity: "critical",
    details: `Updated encrypted Integrations Vault (${[...updatedKeys, ...clearedKeys].join(", ") || "no-op"}).`,
  });

  return NextResponse.json({
    updated: true,
    integrations: await getSafeAdminIntegrationsView(),
  });
}

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = TestIntegrationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid integration test action." },
      { status: 400 }
    );
  }

  if (parsed.data.action === "test_email") {
    const res = await sendTestAdminEmail(parsed.data.recipient);
    const ok = res.status === "sent";
    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "TEST_INTEGRATION_EMAIL",
      target: "resend_api",
      details: {
        ok,
        status: res.status,
        provider_id: res.providerId ?? null,
      },
      ipAddress: ip,
      userAgent,
    });

    return NextResponse.json({
      ok,
      status: res.status,
      provider_id: res.providerId ?? null,
      message: ok
        ? `Test email delivered via Resend (ID: ${res.providerId || "ok"}).`
        : res.error || "Resend email delivery failed.",
    });
  }

  if (parsed.data.action === "test_welcome_email") {
    const limit = await checkRateLimit(
      `admin_welcome_preview:${guard.auth.user.id}`,
      5,
      10 * 60_000
    );
    if (!limit.allowed) {
      return NextResponse.json(
        { ok: false, message: "Too many previews. Try again in a few minutes." },
        { status: 429 }
      );
    }
    const runtime = await getRuntimeConfig();
    const recipient = (parsed.data.recipient || "").trim() || runtime.contactToEmail;
    const content = await buildWelcomeEmailFor({
      username: guard.auth.user.username,
      userId: guard.auth.user.id,
      storeId: "mrc_example",
      email: recipient,
      registeredAt: new Date().toISOString(),
      preview: true,
    });
    const res = await sendTransactionalEmail({
      to: recipient,
      ...content,
      category: "welcome_preview",
    });
    const ok = res.status === "sent";
    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "TEST_WELCOME_EMAIL",
      target: "resend_api",
      details: { ok, status: res.status, provider_id: res.providerId ?? null },
      ipAddress: ip,
      userAgent,
    });
    return NextResponse.json({
      ok,
      status: res.status,
      provider_id: res.providerId ?? null,
      message: ok
        ? `Welcome email preview sent to ${recipient} (Resend ID: ${res.providerId || "ok"}).`
        : res.status === "skipped_no_api_key"
          ? "RESEND_API_KEY is not configured in the Encrypted Vault or environment."
          : res.error || "Resend email delivery failed.",
    });
  }

  if (parsed.data.action === "telegram_status") {
    const [status, pendingAdminChat] = await Promise.all([
      getTelegramWebhookStatus(),
      getPendingAdminChat(),
    ]);
    return NextResponse.json({
      ok: true,
      status,
      pending_admin_chat: pendingAdminChat,
    });
  }

  if (parsed.data.action === "telegram_register_webhook") {
    const res = await registerTelegramWebhook();
    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "TELEGRAM_WEBHOOK_REGISTER",
      target: "telegram_bot_api",
      details: { ok: res.ok },
      ipAddress: ip,
      userAgent,
    });
    return NextResponse.json({ ok: res.ok, message: res.message, status: await getTelegramWebhookStatus() });
  }

  if (parsed.data.action === "telegram_remove_webhook") {
    const res = await removeTelegramWebhook();
    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "TELEGRAM_WEBHOOK_REMOVE",
      target: "telegram_bot_api",
      details: { ok: res.ok },
      ipAddress: ip,
      userAgent,
    });
    return NextResponse.json({ ok: res.ok, message: res.message, status: await getTelegramWebhookStatus() });
  }

  if (parsed.data.action === "telegram_admin_link") {
    const link = await createTelegramLink(guard.auth.user, "admin");
    if (!link.ok) {
      return NextResponse.json({ ok: false, message: link.error });
    }
    return NextResponse.json({ ok: true, url: link.url, expires_at: link.expiresAt });
  }

  if (parsed.data.action === "test_telegram") {
    const runtime = await getRuntimeConfig({ bypassCache: true });
    const chatId =
      parsed.data.chat_id?.trim() || runtime.telegramAdminChatId || "";

    if (!runtime.telegramBotToken) {
      return NextResponse.json({
        ok: false,
        message: "TELEGRAM_BOT_TOKEN is not set in Vault or environment.",
      });
    }
    if (!chatId) {
      return NextResponse.json({
        ok: false,
        message:
          "TELEGRAM_ADMIN_CHAT_ID is empty. Enter your numeric Telegram Chat ID and save first.",
      });
    }

    try {
      const nowIso = new Date().toISOString();
      const tgRes = await fetch(
        `https://api.telegram.org/bot${runtime.telegramBotToken}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: chatId,
            text: `[Payvify Admin Vault]\nLive Telegram Bot & Alerting connection verified.\nOperator: ${guard.auth.user.username}\nTimestamp: ${nowIso}`,
          }),
          signal: AbortSignal.timeout(6000),
        }
      );

      const tgJson = (await tgRes.json().catch(() => ({}))) as {
        ok?: boolean;
        description?: string;
      };
      const ok = Boolean(tgRes.ok && tgJson.ok);

      await logAdminAudit({
        adminUserId: guard.auth.user.id,
        adminUsername: guard.auth.user.username,
        action: "TEST_INTEGRATION_TELEGRAM",
        target: "telegram_bot_api",
        details: { ok, chat_id: chatId },
        ipAddress: ip,
        userAgent,
      });

      return NextResponse.json({
        ok,
        message: ok
          ? `Test Telegram alert delivered to chat ${chatId}.`
          : `Telegram API HTTP ${tgRes.status}: ${tgJson.description || "Rejected"}`,
      });
    } catch (err) {
      return NextResponse.json({
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : "Telegram API connection timed out.",
      });
    }
  }

  if (parsed.data.action === "test_price_feed") {
    const pf = await testPriceFeedConnection();
    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "TEST_INTEGRATION_PRICE_FEED",
      target: "price_feed",
      details: {
        ok: pf.ok,
        used_coingecko_key: pf.usedCoinGeckoKey,
        btc_usd: pf.btcUsd,
        sol_usd: pf.solUsd,
      },
      ipAddress: ip,
      userAgent,
    });

    return NextResponse.json({
      ok: pf.ok,
      btc_usd: pf.btcUsd,
      sol_usd: pf.solUsd,
      used_coingecko_key: pf.usedCoinGeckoKey,
      message: pf.ok
        ? `Spot feed active (${pf.usedCoinGeckoKey ? "CoinGecko Vault Key" : "Public Multi-Feed"}): BTC $${pf.btcUsd?.toLocaleString("en-US")}, SOL $${pf.solUsd?.toFixed(2)}`
        : pf.error || "Price feed check failed.",
    });
  }

  // action === "test_etherscan"
  const runtime = await getRuntimeConfig({ bypassCache: true });
  if (!runtime.etherscanApiKey) {
    return NextResponse.json({
      ok: false,
      message: "Etherscan V2 API key is not configured in Vault.",
    });
  }

  try {
    const url = `https://api.etherscan.io/v2/api?chainid=8453&module=proxy&action=eth_blockNumber&apikey=${encodeURIComponent(runtime.etherscanApiKey)}`;
    const esRes = await fetch(url, { signal: AbortSignal.timeout(6000) });
    const esJson = (await esRes.json()) as {
      status?: string;
      result?: string;
      message?: string;
    };
    const isHexBlock =
      typeof esJson.result === "string" && /^0x[0-9a-fA-F]+$/.test(esJson.result);

    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "TEST_INTEGRATION_EXPLORER",
      target: "etherscan_v2",
      details: { ok: isHexBlock },
      ipAddress: ip,
      userAgent,
    });

    return NextResponse.json({
      ok: isHexBlock,
      message: isHexBlock
        ? `Etherscan V2 verified on Base (Block ${parseInt(esJson.result as string, 16).toLocaleString("en-US")}).`
        : `Etherscan V2 error: ${String(esJson.result || esJson.message || "Invalid API key").slice(0, 160)}`,
    });
  } catch {
    return NextResponse.json({
      ok: false,
      message: "Etherscan V2 API request timed out.",
    });
  }
}
