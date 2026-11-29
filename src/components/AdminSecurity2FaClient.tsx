"use client";

import React, { useState } from "react";
import { useAdminStepUp } from "./AdminStepUpDialog";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Lock,
  QrCode,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import type { SafeAdmin2FaStatus } from "@/lib/totp";

export function AdminSecurity2FaClient({
  initialStatus,
  telegramBotConfigured,
  defaultChatId,
}: {
  initialStatus: SafeAdmin2FaStatus;
  telegramBotConfigured: boolean;
  defaultChatId: string;
}) {
  const router = useRouter();
  const [status, setStatus] = useState<SafeAdmin2FaStatus>(initialStatus);
  const { stepUpFetch, stepUpDialog } = useAdminStepUp();

  // TOTP Enrollment state
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [totpBusy, setTotpBusy] = useState(false);

  // Telegram Enrollment state
  const [tgChatId, setTgChatId] = useState(
    initialStatus.telegram_chat_id || defaultChatId || ""
  );
  const [tgChallengeId, setTgChallengeId] = useState<string | null>(null);
  const [tgOtpCode, setTgOtpCode] = useState("");
  const [tgBusy, setTgBusy] = useState(false);

  // One-Time Recovery Codes Display (shown ONCE after activation or regeneration)
  const [freshRecoveryCodes, setFreshRecoveryCodes] = useState<string[] | null>(
    null
  );
  const [regenCode, setRegenCode] = useState("");
  const [regenBusy, setRegenBusy] = useState(false);

  // Mode Switch & Disable state
  const [selectedMode, setSelectedMode] = useState<"totp" | "telegram" | "both">(
    initialStatus.active_mode === "none" ? "totp" : initialStatus.active_mode
  );
  const [modeStepUpPin, setModeStepUpPin] = useState("");
  const [modeStepUpCode, setModeStepUpCode] = useState("");
  const [modeBusy, setModeBusy] = useState(false);

  const [disableTarget, setDisableTarget] = useState<
    "totp" | "telegram" | "all"
  >("all");
  const [disablePin, setDisablePin] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [disableBusy, setDisableBusy] = useState(false);

  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleBeginTotp = async () => {
    setTotpBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "totp_begin" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to generate TOTP secret.",
        });
        return;
      }
      setQrDataUrl(data.qr_data_url);
      setManualSecret(data.manual_secret);
      setStatus(data.status);
    } finally {
      setTotpBusy(false);
    }
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setTotpBusy(true);
    setBanner(null);
    try {
      // With a factor already active, enrolling another needs the step-up.
      const send = status.totp_enabled || status.telegram_enabled ? stepUpFetch : fetch;
      const res = await send("/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "totp_verify", code: totpCode }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Invalid Authenticator code.",
        });
        return;
      }
      setStatus(data.status);
      setQrDataUrl(null);
      setManualSecret(null);
      setTotpCode("");
      if (Array.isArray(data.recovery_codes)) {
        setFreshRecoveryCodes(data.recovery_codes);
      }
      setBanner({
        type: "success",
        text: "RFC 6238 Authenticator (TOTP) verified and encrypted in Supabase PostgreSQL.",
      });
      router.refresh();
    } finally {
      setTotpBusy(false);
    }
  };

  const handleSendTelegramOtp = async () => {
    setTgBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "telegram_send_code",
          chat_id: tgChatId.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to send Telegram verification OTP.",
        });
        return;
      }
      setTgChallengeId(data.challenge_id);
      setBanner({
        type: "success",
        text: `6-digit verification code sent to Telegram Chat ID ${data.chat_id}. Valid for 5 minutes.`,
      });
    } finally {
      setTgBusy(false);
    }
  };

  const handleVerifyTelegramOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setTgBusy(true);
    setBanner(null);
    try {
      const send = status.totp_enabled || status.telegram_enabled ? stepUpFetch : fetch;
      const res = await send("/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "telegram_verify",
          code: tgOtpCode,
          challenge_id: tgChallengeId || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Telegram OTP verification failed.",
        });
        return;
      }
      setStatus(data.status);
      setTgChallengeId(null);
      setTgOtpCode("");
      if (Array.isArray(data.recovery_codes)) {
        setFreshRecoveryCodes(data.recovery_codes);
      }
      setBanner({
        type: "success",
        text: "Telegram Bot 2FA verified and activated.",
      });
      router.refresh();
    } finally {
      setTgBusy(false);
    }
  };

  const handleRegenerateCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegenBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "regenerate_recovery_codes",
          two_fa_code: regenCode.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Could not regenerate recovery codes.",
        });
        return;
      }
      setFreshRecoveryCodes(data.recovery_codes);
      setStatus(data.status);
      setRegenCode("");
      setBanner({
        type: "success",
        text: "Generated 10 new single-use recovery codes (all prior codes invalidated).",
      });
      router.refresh();
    } finally {
      setRegenBusy(false);
    }
  };

  const handleUpdateMode = async (e: React.FormEvent) => {
    e.preventDefault();
    setModeBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_mode",
          mode: selectedMode,
          master_pin: modeStepUpPin || undefined,
          two_fa_code: modeStepUpCode || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to update active 2FA mode.",
        });
        return;
      }
      setStatus(data.status);
      setModeStepUpPin("");
      setModeStepUpCode("");
      setBanner({
        type: "success",
        text: `Active 2FA enforcement mode updated to "${data.status.active_mode}".`,
      });
      router.refresh();
    } finally {
      setModeBusy(false);
    }
  };

  const handleDisable2Fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setDisableBusy(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/security/2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "disable",
          target: disableTarget,
          master_pin: disablePin,
          two_fa_code: disableCode.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to disable 2FA.",
        });
        return;
      }
      setStatus(data.status);
      setDisablePin("");
      setDisableCode("");
      setFreshRecoveryCodes(null);
      setBanner({
        type: "success",
        text: `Disabled ${disableTarget} 2FA configuration cleanly.`,
      });
      router.refresh();
    } finally {
      setDisableBusy(false);
    }
  };

  const copyRecoveryCodes = async () => {
    if (!freshRecoveryCodes) return;
    await navigator.clipboard.writeText(freshRecoveryCodes.join("\n"));
    setBanner({
      type: "success",
      text: "Copied all 10 single-use recovery codes to clipboard.",
    });
  };

  const downloadRecoveryCodesTxt = () => {
    if (!freshRecoveryCodes) return;
    const content = [
      "PAYVIFY.IO SUPER ADMIN SINGLE-USE RECOVERY CODES",
      `Generated: ${new Date().toISOString()}`,
      "Each code can be used ONCE if you lose access to your Authenticator or Telegram.",
      "--------------------------------------------------",
      ...freshRecoveryCodes,
    ].join("\n");
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "payvify-admin-recovery-codes.txt";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      {stepUpDialog}
    <div className="space-y-6">
      {/* Status Header */}
      <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">
              Dual Admin 2FA (TOTP Authenticator + Telegram OTP) &amp; Recovery Codes
            </h2>
          </div>
          <p className="text-xs text-slate-400 max-w-3xl">
            Protect Super Admin sign-in and Vault/Wallet step-up actions with RFC 6238 Authenticator apps (Google Authenticator, Proton, Authy, 1Password, Bitwarden), Telegram Bot OTPs, or both, backed by 10 salted SHA-256 recovery codes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span
            className={`px-3 py-1 rounded-full text-xs font-mono font-bold ${
              status.active_mode !== "none"
                ? "bg-emerald-500/20 border border-emerald-500/40 text-emerald-300"
                : "bg-amber-500/20 border border-amber-500/40 text-amber-300"
            }`}
          >
            Mode: {status.active_mode.toUpperCase()}
          </span>
          <span className="px-3 py-1 rounded-full bg-carbon-950 border border-slate-800 text-xs font-mono text-slate-300">
            Recovery Codes: {status.unused_recovery_codes} /{" "}
            {status.total_recovery_codes || 10} unused
          </span>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-xs sm:text-sm ${
            banner.type === "success"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* One-Time Recovery Codes Vault Display */}
      {freshRecoveryCodes && (
        <section className="p-6 rounded-2xl bg-amber-950/30 border-2 border-amber-400/60 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-amber-300 text-sm font-extrabold">
                <KeyRound className="w-4 h-4" />
                <span>Save Your 10 Single-Use Recovery Codes Immediately</span>
              </div>
              <p className="text-xs text-amber-100/90">
                These plaintext codes are shown ONCE. Only salted SHA-256 hashes are stored in Supabase PostgreSQL.
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={copyRecoveryCodes}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-carbon-950 border border-amber-400/40 text-xs font-bold text-amber-300 hover:bg-carbon-900"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Copy All</span>
              </button>
              <button
                type="button"
                onClick={downloadRecoveryCodesTxt}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold hover:bg-amber-300"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download .txt</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
            {freshRecoveryCodes.map((code) => (
              <div
                key={code}
                className="p-2.5 rounded-lg bg-carbon-950 border border-slate-800 text-center font-mono text-xs font-bold text-emerald-300"
              >
                {code}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Enrollment Grid: TOTP + Telegram */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Card 1: TOTP Authenticator */}
        <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <QrCode className="w-5 h-5 text-emerald-400" />
              <div>
                <h2 className="text-base font-bold text-white">
                  1. Authenticator App (RFC 6238 TOTP)
                </h2>
                <p className="text-xs text-slate-400">
                  Google Authenticator, Proton, Authy, 1Password, Bitwarden
                </p>
              </div>
            </div>
            {status.totp_enabled ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Active
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 text-xs">
                Not Enrolled
              </span>
            )}
          </div>

          {!qrDataUrl ? (
            <div className="space-y-3">
              <p className="text-xs text-slate-300 leading-relaxed">
                Generate a 160-bit Base32 TOTP secret (SHA-1, 6 digits, 30s period). Your secret is encrypted with <code className="font-mono text-emerald-300">AES-256-GCM</code> once verified.
              </p>
              <button
                type="button"
                disabled={totpBusy}
                onClick={handleBeginTotp}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                {totpBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <QrCode className="w-4 h-4" />
                )}
                <span>
                  {status.totp_enabled
                    ? "Rotate TOTP Authenticator Secret"
                    : "Generate QR Code & Secret"}
                </span>
              </button>
            </div>
          ) : (
            <form onSubmit={handleVerifyTotp} className="space-y-4">
              <div className="flex flex-col sm:flex-row items-center gap-4 p-4 rounded-xl bg-carbon-950 border border-slate-800">
                <img
                  src={qrDataUrl}
                  alt="TOTP Authenticator QR Code"
                  width={168}
                  height={168}
                  className="rounded-xl border border-slate-700 shrink-0"
                />
                <div className="space-y-2 min-w-0 w-full">
                  <div className="text-xs font-semibold text-slate-300">
                    Manual Base32 Setup Key:
                  </div>
                  <div className="p-2.5 rounded-lg bg-carbon-900 border border-slate-800 font-mono text-xs text-emerald-300 break-all">
                    {manualSecret}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (manualSecret) {
                        void navigator.clipboard.writeText(manualSecret);
                      }
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-300 hover:underline"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Copy Manual Secret</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={totpCode}
                  onChange={(e) =>
                    setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                  }
                  placeholder="Enter 6-digit app code"
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 font-mono text-sm text-center tracking-widest text-emerald-400"
                />
                <button
                  type="submit"
                  disabled={totpBusy}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  {totpBusy ? "Verifying..." : "Verify & Activate"}
                </button>
              </div>
            </form>
          )}
        </section>

        {/* Card 2: Telegram 2FA */}
        <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800">
            <div className="flex items-center gap-2.5">
              <Smartphone className="w-5 h-5 text-emerald-400" />
              <div>
                <h2 className="text-base font-bold text-white">
                  2. Telegram Bot 2FA (6-Digit OTP)
                </h2>
                <p className="text-xs text-slate-400">
                  5-minute TTL, hashed challenge storage, max 5 attempts / 15m
                </p>
              </div>
            </div>
            {status.telegram_enabled ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-xs font-semibold">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Active
              </span>
            ) : (
              <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 text-xs">
                Not Enrolled
              </span>
            )}
          </div>

          {!telegramBotConfigured && (
            <div className="p-3 rounded-xl bg-amber-950/30 border border-amber-500/35 text-xs text-amber-200">
              Configure <code className="font-mono">TELEGRAM_BOT_TOKEN</code> in the <strong>API Keys &amp; Integrations</strong> tab first before enrolling Telegram 2FA.
            </div>
          )}

          <div className="space-y-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Admin Telegram Chat ID
              </label>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  spellCheck={false}
                  value={tgChatId}
                  onChange={(e) => setTgChatId(e.target.value)}
                  placeholder="Enter Telegram Chat ID"
                  className="flex-1 px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                />
                <button
                  type="button"
                  disabled={tgBusy}
                  onClick={handleSendTelegramOtp}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-sky-500/20 border border-sky-500/40 text-sky-300 hover:bg-sky-500/30"
                >
                  {tgBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  <span>Send Verification Code to Telegram</span>
                </button>
              </div>
            </div>

            <form
              onSubmit={handleVerifyTelegramOtp}
              className="flex flex-col sm:flex-row gap-2.5"
            >
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={tgOtpCode}
                onChange={(e) =>
                  setTgOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="Enter 6-digit Telegram OTP"
                className="flex-1 px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 font-mono text-sm text-center tracking-widest text-emerald-400"
              />
              <button
                type="submit"
                disabled={tgBusy}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
              >
                Activate Telegram 2FA
              </button>
            </form>
          </div>
        </section>
      </div>

      {/* Mode Selection & Recovery Code Regeneration */}
      {(status.totp_enabled || status.telegram_enabled) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleUpdateMode}
            className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
          >
            <div className="flex items-center gap-2 text-white text-sm font-bold">
              <Lock className="w-4 h-4 text-emerald-400" />
              <span>Active 2FA Enforcement Mode</span>
            </div>
            <select
              value={selectedMode}
              onChange={(e) =>
                setSelectedMode(
                  e.target.value as "totp" | "telegram" | "both"
                )
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
            >
              <option value="totp" disabled={!status.totp_enabled}>
                Authenticator App Only (TOTP)
              </option>
              <option value="telegram" disabled={!status.telegram_enabled}>
                Telegram Bot OTP Only
              </option>
              <option
                value="both"
                disabled={!status.totp_enabled || !status.telegram_enabled}
              >
                Both Enrolled (Either Authenticator or Telegram Accepted)
              </option>
            </select>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="password"
                autoComplete="off"
                value={modeStepUpPin}
                onChange={(e) => setModeStepUpPin(e.target.value)}
                placeholder="ADMIN_MASTER_PIN"
                className="px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
              <input
                type="text"
                value={modeStepUpCode}
                onChange={(e) => setModeStepUpCode(e.target.value)}
                placeholder="OR 6-digit 2FA code"
                className="px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-400"
              />
            </div>

            <button
              type="submit"
              disabled={modeBusy}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
            >
              {modeBusy ? "Saving..." : "Update Active 2FA Mode"}
            </button>
          </form>

          <form
            onSubmit={handleRegenerateCodes}
            className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
          >
            <div className="flex items-center gap-2 text-white text-sm font-bold">
              <RefreshCw className="w-4 h-4 text-amber-400" />
              <span>Regenerate 10 Single-Use Recovery Codes</span>
            </div>
            <p className="text-xs text-slate-400">
              Invalidates all existing recovery codes and issues 10 fresh <code className="font-mono">XXXX-XXXX-XXXX</code> codes. Requires a valid current 2FA code.
            </p>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                required
                value={regenCode}
                onChange={(e) => setRegenCode(e.target.value)}
                placeholder="Current 6-digit 2FA code"
                className="flex-1 px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-400"
              />
              <button
                type="submit"
                disabled={regenBusy}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-400 text-slate-950 hover:bg-amber-300"
              >
                {regenBusy ? "Regenerating..." : "Regenerate 10 Codes"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Safe Disable / Reset 2FA */}
      {(status.totp_enabled || status.telegram_enabled) && (
        <form
          onSubmit={handleDisable2Fa}
          className="p-6 rounded-2xl bg-carbon-900 border border-rose-500/35 space-y-4"
        >
          <div className="flex items-center gap-2 text-rose-300 text-sm font-bold">
            <ShieldAlert className="w-4 h-4" />
            <span>
              Disable or Reset 2FA (Requires BOTH Current 2FA / Recovery Code + ADMIN_MASTER_PIN)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <select
              value={disableTarget}
              onChange={(e) =>
                setDisableTarget(
                  e.target.value as "totp" | "telegram" | "all"
                )
              }
              className="px-3 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
            >
              <option value="all">Disable All 2FA Methods</option>
              {status.totp_enabled && (
                <option value="totp">Disable TOTP Authenticator Only</option>
              )}
              {status.telegram_enabled && (
                <option value="telegram">Disable Telegram OTP Only</option>
              )}
            </select>

            <input
              type="password"
              required
              autoComplete="off"
              value={disablePin}
              onChange={(e) => setDisablePin(e.target.value)}
              placeholder="ADMIN_MASTER_PIN *"
              className="px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
            />

            <input
              type="text"
              required
              value={disableCode}
              onChange={(e) => setDisableCode(e.target.value)}
              placeholder="Current 2FA or Recovery Code *"
              className="px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-amber-300"
            />

            <button
              type="submit"
              disabled={disableBusy}
              className="px-4 py-2.5 rounded-xl text-xs font-bold bg-rose-500 text-white hover:bg-rose-400 disabled:opacity-60"
            >
              {disableBusy ? "Disabling..." : "Confirm Disable 2FA"}
            </button>
          </div>
        </form>
      )}
    </div>
    </>
  );
}
