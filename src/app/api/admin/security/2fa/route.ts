import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  execute,
  logAdminAudit,
  logSecurityEvent,
} from "@/lib/db";
import { requireAdminStepUp } from "@/lib/admin-step-up";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { issueOtpChallenge, verifyOtpChallenge } from "@/lib/auth-server";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { decryptAesGcm, extractClientIp } from "@/lib/security";
import {
  buildTotpOtpAuthUri,
  encryptTotpSecret,
  generateAndPersistRecoveryCodes,
  generateTotpBase32Secret,
  generateTotpQrDataUrl,
  getAdmin2FaRecord,
  getSafeAdmin2FaStatus,
  upsertAdmin2FaRecord,
  verifyAdminStepUp,
  verifyTotpCode,
  verifyUser2FaFactor,
} from "@/lib/totp";

const PostActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("totp_begin"),
  }),
  z.object({
    action: z.literal("totp_verify"),
    code: z.string().regex(/^\d{6}$/, "Enter the 6-digit Authenticator code."),
  }),
  z.object({
    action: z.literal("telegram_send_code"),
    chat_id: z.string().max(64).optional(),
  }),
  z.object({
    action: z.literal("telegram_verify"),
    code: z.string().regex(/^\d{6}$/, "Enter the 6-digit Telegram OTP code."),
    challenge_id: z.string().optional(),
  }),
  z.object({
    action: z.literal("set_mode"),
    mode: z.enum(["totp", "telegram", "both"]),
    master_pin: z.string().optional(),
    two_fa_code: z.string().optional(),
  }),
  z.object({
    action: z.literal("regenerate_recovery_codes"),
    master_pin: z.string().optional(),
    two_fa_code: z.string().min(4),
  }),
  z.object({
    action: z.literal("disable"),
    target: z.enum(["totp", "telegram", "all"]),
    master_pin: z.string().min(4),
    two_fa_code: z.string().min(4),
  }),
]);

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const [status, runtime] = await Promise.all([
    getSafeAdmin2FaStatus(guard.auth.user.id),
    getRuntimeConfig(),
  ]);

  return NextResponse.json({
    status,
    telegram_bot_configured: Boolean(runtime.telegramBotToken),
    vault_admin_chat_id: runtime.telegramAdminChatId || "",
  });
}

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const ip = extractClientIp(request.headers);
  const userAgent = request.headers.get("user-agent");
  const user = guard.auth.user;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = PostActionSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid 2FA action payload.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const current = await getAdmin2FaRecord(user.id);

  if (parsed.data.action === "totp_begin") {
    const base32Secret = generateTotpBase32Secret();
    const otpAuthUri = buildTotpOtpAuthUri({
      accountName: user.username,
      base32Secret,
      issuer: "Payvify",
    });
    const qrDataUrl = await generateTotpQrDataUrl(otpAuthUri);
    const pendingEnc = encryptTotpSecret(base32Secret);

    await upsertAdmin2FaRecord({
      userId: user.id,
      totpEnabled: Boolean(current && Number(current.totp_enabled) === 1),
      totpSecretEncrypted: current?.totp_secret_encrypted ?? null,
      totpPendingSecretEncrypted: pendingEnc,
      telegramEnabled: Boolean(
        current && Number(current.telegram_enabled) === 1
      ),
      telegramChatId: current?.telegram_chat_id ?? user.telegram_chat_id ?? null,
      activeMode: current?.active_mode ?? "none",
    });

    await logAdminAudit({
      adminUserId: user.id,
      adminUsername: user.username,
      action: "2FA_TOTP_ENROLL_STARTED",
      target: "admin_2fa_settings",
      details: { issuer: "Payvify", digits: 6, period_seconds: 30 },
      ipAddress: ip,
      userAgent,
    });

    return NextResponse.json({
      manual_secret: base32Secret,
      otpauth_uri: otpAuthUri,
      qr_data_url: qrDataUrl,
      status: await getSafeAdmin2FaStatus(user.id),
    });
  }

  if (parsed.data.action === "totp_verify") {
    // Replacing or adding a factor while one is active: a stolen session must
    // not be able to enrol its own. The master PIN or a current code is needed.
    if (
      current &&
      (Number(current.totp_enabled) === 1 || Number(current.telegram_enabled) === 1)
    ) {
      const stepUpDenied = await requireAdminStepUp({
        request,
        body,
        user,
        action: "ADMIN_2FA_TOTP_ENROLL",
        target: "admin_2fa_settings",
        ip,
      });
      if (stepUpDenied) return stepUpDenied;
    }

    const rl = await checkRateLimit(
      `admin_totp_verify:${user.id}`,
      5,
      15 * 60_000
    );
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error:
            "Maximum 5 TOTP verification attempts per 15 minutes exceeded.",
        },
        { status: 429 }
      );
    }

    if (!current?.totp_pending_secret_encrypted) {
      return NextResponse.json(
        {
          error:
            "No pending TOTP secret found. Generate a new QR code first.",
        },
        { status: 400 }
      );
    }

    let pendingSecret = "";
    try {
      pendingSecret = decryptAesGcm(current.totp_pending_secret_encrypted);
    } catch {
      return NextResponse.json(
        { error: "Pending TOTP secret could not be decrypted." },
        { status: 500 }
      );
    }

    if (!verifyTotpCode(pendingSecret, parsed.data.code)) {
      await logAdminAudit({
        adminUserId: user.id,
        adminUsername: user.username,
        action: "2FA_TOTP_VERIFY_FAILED",
        target: "admin_2fa_settings",
        details: { status: "invalid_code" },
        ipAddress: ip,
        userAgent,
      });
      return NextResponse.json(
        {
          error:
            "Invalid 6-digit Authenticator code. Verify your device clock is synced and try again.",
        },
        { status: 400 }
      );
    }

    const telegramActive = Number(current.telegram_enabled) === 1;
    const nextMode = telegramActive ? "both" : "totp";

    await upsertAdmin2FaRecord({
      userId: user.id,
      totpEnabled: true,
      totpSecretEncrypted: current.totp_pending_secret_encrypted,
      totpPendingSecretEncrypted: null,
      telegramEnabled: telegramActive,
      telegramChatId: current.telegram_chat_id ?? null,
      activeMode: nextMode,
    });

    const beforeStatus = await getSafeAdmin2FaStatus(user.id);
    let recoveryCodes: string[] | undefined;
    if (beforeStatus.unused_recovery_codes === 0) {
      recoveryCodes = await generateAndPersistRecoveryCodes(user.id);
    }

    await logAdminAudit({
      adminUserId: user.id,
      adminUsername: user.username,
      action: "2FA_TOTP_ENABLED",
      target: "admin_2fa_settings",
      details: {
        active_mode: nextMode,
        generated_recovery_codes: Boolean(recoveryCodes),
      },
      ipAddress: ip,
      userAgent,
    });

    await logSecurityEvent({
      userId: user.id,
      eventType: "ADMIN_2FA_TOTP_ENABLED",
      ipAddress: ip,
      userAgent,
      severity: "critical",
      details: `Enabled RFC 6238 TOTP Authenticator 2FA (mode=${nextMode}).`,
    });

    return NextResponse.json({
      activated: true,
      recovery_codes: recoveryCodes,
      status: await getSafeAdmin2FaStatus(user.id),
    });
  }

  if (parsed.data.action === "telegram_send_code") {
    const rl = await checkRateLimit(
      `admin_tg_send:${user.id}`,
      5,
      15 * 60_000
    );
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error:
            "Maximum 5 Telegram verification requests per 15 minutes exceeded.",
        },
        { status: 429 }
      );
    }

    const runtime = await getRuntimeConfig();
    if (!runtime.telegramBotToken) {
      return NextResponse.json(
        {
          error:
            "TELEGRAM_BOT_TOKEN is not configured. Save your bot token in /admin?tab=integrations first.",
        },
        { status: 400 }
      );
    }

    const targetChatId =
      parsed.data.chat_id?.trim() ||
      current?.telegram_chat_id ||
      runtime.telegramAdminChatId ||
      user.telegram_chat_id ||
      "";

    if (!targetChatId) {
      return NextResponse.json(
        {
          error:
            "Telegram Admin Chat ID is required. Set TELEGRAM_ADMIN_CHAT_ID in Integrations Vault or enter your Chat ID.",
        },
        { status: 400 }
      );
    }

    const challenge = await issueOtpChallenge({
      user,
      purpose: "admin_telegram_enroll",
      overrideTelegramChatId: targetChatId,
      maxAttempts: 5,
      metadata: { chat_id: targetChatId },
    });

    if (!challenge.deliveredTelegram) {
      return NextResponse.json(
        {
          error:
            "Telegram Bot API rejected message delivery. Confirm you clicked Start on your Telegram bot and verify your Chat ID.",
        },
        { status: 502 }
      );
    }

    await logAdminAudit({
      adminUserId: user.id,
      adminUsername: user.username,
      action: "2FA_TELEGRAM_CHALLENGE_SENT",
      target: "admin_2fa_settings",
      details: { chat_id: targetChatId },
      ipAddress: ip,
      userAgent,
    });

    return NextResponse.json({
      sent: true,
      challenge_id: challenge.challengeId,
      chat_id: targetChatId,
      expires_in: challenge.expiresInSeconds,
    });
  }

  if (parsed.data.action === "telegram_verify") {
    // Replacing or adding a factor while one is active: a stolen session must
    // not be able to enrol its own. The master PIN or a current code is needed.
    if (
      current &&
      (Number(current.totp_enabled) === 1 || Number(current.telegram_enabled) === 1)
    ) {
      const stepUpDenied = await requireAdminStepUp({
        request,
        body,
        user,
        action: "ADMIN_2FA_TELEGRAM_ENROLL",
        target: "admin_2fa_settings",
        ip,
      });
      if (stepUpDenied) return stepUpDenied;
    }

    const rl = await checkRateLimit(
      `admin_tg_verify:${user.id}`,
      5,
      15 * 60_000
    );
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error:
            "Maximum 5 Telegram OTP verification attempts per 15 minutes exceeded.",
        },
        { status: 429 }
      );
    }

    const otpRes = await verifyOtpChallenge({
      userId: user.id,
      purpose: "admin_telegram_enroll",
      code: parsed.data.code,
      challengeId: parsed.data.challenge_id,
    });

    if (!otpRes.valid) {
      await logAdminAudit({
        adminUserId: user.id,
        adminUsername: user.username,
        action: "2FA_TELEGRAM_VERIFY_FAILED",
        target: "admin_2fa_settings",
        details: { reason: otpRes.error || "invalid_otp" },
        ipAddress: ip,
        userAgent,
      });
      return NextResponse.json(
        { error: otpRes.error || "Invalid 6-digit Telegram OTP." },
        { status: 400 }
      );
    }

    const runtime = await getRuntimeConfig();
    const verifiedChatId =
      (typeof otpRes.metadata?.chat_id === "string"
        ? otpRes.metadata.chat_id
        : "") ||
      current?.telegram_chat_id ||
      runtime.telegramAdminChatId ||
      null;

    const totpActive = Boolean(current && Number(current.totp_enabled) === 1);
    const nextMode = totpActive ? "both" : "telegram";

    await upsertAdmin2FaRecord({
      userId: user.id,
      totpEnabled: totpActive,
      totpSecretEncrypted: current?.totp_secret_encrypted ?? null,
      totpPendingSecretEncrypted:
        current?.totp_pending_secret_encrypted ?? null,
      telegramEnabled: true,
      telegramChatId: verifiedChatId,
      activeMode: nextMode,
    });

    const beforeStatus = await getSafeAdmin2FaStatus(user.id);
    let recoveryCodes: string[] | undefined;
    if (beforeStatus.unused_recovery_codes === 0) {
      recoveryCodes = await generateAndPersistRecoveryCodes(user.id);
    }

    await logAdminAudit({
      adminUserId: user.id,
      adminUsername: user.username,
      action: "2FA_TELEGRAM_ENABLED",
      target: "admin_2fa_settings",
      details: {
        active_mode: nextMode,
        chat_id: verifiedChatId,
        generated_recovery_codes: Boolean(recoveryCodes),
      },
      ipAddress: ip,
      userAgent,
    });

    return NextResponse.json({
      activated: true,
      recovery_codes: recoveryCodes,
      status: await getSafeAdmin2FaStatus(user.id),
    });
  }

  if (parsed.data.action === "set_mode") {
    if (!current) {
      return NextResponse.json(
        { error: "Enroll at least one 2FA method first." },
        { status: 400 }
      );
    }

    const totpOn = Number(current.totp_enabled) === 1;
    const tgOn = Number(current.telegram_enabled) === 1;

    if (parsed.data.mode === "totp" && !totpOn) {
      return NextResponse.json(
        { error: "TOTP Authenticator is not enrolled yet." },
        { status: 400 }
      );
    }
    if (parsed.data.mode === "telegram" && !tgOn) {
      return NextResponse.json(
        { error: "Telegram 2FA is not enrolled yet." },
        { status: 400 }
      );
    }
    if (parsed.data.mode === "both" && (!totpOn || !tgOn)) {
      return NextResponse.json(
        { error: "Enroll both TOTP Authenticator and Telegram 2FA to enable Both mode." },
        { status: 400 }
      );
    }

    const stepUp = await verifyAdminStepUp({
      user,
      masterPin: parsed.data.master_pin,
      twoFaCode: parsed.data.two_fa_code,
      purpose: "admin_gate",
    });
    if (!stepUp.valid) {
      return NextResponse.json({ error: stepUp.error }, { status: 403 });
    }

    await upsertAdmin2FaRecord({
      userId: user.id,
      totpEnabled: totpOn,
      totpSecretEncrypted: current.totp_secret_encrypted,
      totpPendingSecretEncrypted: current.totp_pending_secret_encrypted,
      telegramEnabled: tgOn,
      telegramChatId: current.telegram_chat_id,
      activeMode: parsed.data.mode,
    });

    await logAdminAudit({
      adminUserId: user.id,
      adminUsername: user.username,
      action: "2FA_MODE_UPDATED",
      target: "admin_2fa_settings",
      details: { active_mode: parsed.data.mode, verified_by: stepUp.verifiedBy },
      ipAddress: ip,
      userAgent,
    });

    return NextResponse.json({
      updated: true,
      status: await getSafeAdmin2FaStatus(user.id),
    });
  }

  if (parsed.data.action === "regenerate_recovery_codes") {
    const factorCheck = await verifyUser2FaFactor({
      user,
      code: parsed.data.two_fa_code,
      purpose: "admin_gate",
    });
    if (!factorCheck.valid) {
      return NextResponse.json(
        {
          error:
            factorCheck.error ||
            "Valid current 2FA code is required to regenerate recovery codes.",
        },
        { status: 403 }
      );
    }

    const recoveryCodes = await generateAndPersistRecoveryCodes(user.id);
    await logAdminAudit({
      adminUserId: user.id,
      adminUsername: user.username,
      action: "2FA_RECOVERY_CODES_REGENERATED",
      target: "admin_recovery_codes",
      details: { count: recoveryCodes.length, verified_by: factorCheck.method },
      ipAddress: ip,
      userAgent,
    });

    return NextResponse.json({
      regenerated: true,
      recovery_codes: recoveryCodes,
      status: await getSafeAdmin2FaStatus(user.id),
    });
  }

  // action === "disable"
  const stepUp = await verifyAdminStepUp({
    user,
    masterPin: parsed.data.master_pin,
    twoFaCode: parsed.data.two_fa_code,
    purpose: "admin_gate",
    requireBoth: true,
  });

  if (!stepUp.valid) {
    return NextResponse.json({ error: stepUp.error }, { status: 403 });
  }

  const prevTotp = Boolean(current && Number(current.totp_enabled) === 1);
  const prevTg = Boolean(current && Number(current.telegram_enabled) === 1);

  const nextTotp =
    parsed.data.target === "totp" || parsed.data.target === "all"
      ? false
      : prevTotp;
  const nextTg =
    parsed.data.target === "telegram" || parsed.data.target === "all"
      ? false
      : prevTg;

  const nextMode: "none" | "totp" | "telegram" | "both" =
    nextTotp && nextTg
      ? "both"
      : nextTotp
        ? "totp"
        : nextTg
          ? "telegram"
          : "none";

  await upsertAdmin2FaRecord({
    userId: user.id,
    totpEnabled: nextTotp,
    totpSecretEncrypted: nextTotp ? current?.totp_secret_encrypted ?? null : null,
    totpPendingSecretEncrypted: null,
    telegramEnabled: nextTg,
    telegramChatId: nextTg ? current?.telegram_chat_id ?? null : null,
    activeMode: nextMode,
  });

  if (nextMode === "none") {
    await execute("DELETE FROM admin_recovery_codes WHERE user_id = $1", [
      user.id,
    ]);
  }

  await logAdminAudit({
    adminUserId: user.id,
    adminUsername: user.username,
    action: "2FA_DISABLED",
    target: "admin_2fa_settings",
    details: {
      disabled_target: parsed.data.target,
      remaining_mode: nextMode,
      verified_by: stepUp.verifiedBy,
    },
    ipAddress: ip,
    userAgent,
  });

  await logSecurityEvent({
    userId: user.id,
    eventType: "ADMIN_2FA_DISABLED",
    ipAddress: ip,
    userAgent,
    severity: "critical",
    details: `Disabled 2FA target="${parsed.data.target}" (remaining_mode=${nextMode}).`,
  });

  return NextResponse.json({
    disabled: true,
    status: await getSafeAdmin2FaStatus(user.id),
  });
}
