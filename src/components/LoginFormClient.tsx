"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Lock,
  Eye,
  EyeOff,
  ShieldCheck,
  Loader2,
  KeyRound,
  Smartphone,
} from "lucide-react";
import type { TranslationDictionary } from "@/i18n/en";
import { PayvifyLogo } from "./PayvifyLogo";

export function LoginFormClient({ dict }: { dict: TranslationDictionary }) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [personalKey, setPersonalKey] = useState("");

  const [requires2Fa, setRequires2Fa] = useState(false);
  const [twoFaMode, setTwoFaMode] = useState<"totp" | "telegram" | "both">(
    "totp"
  );
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [userId, setUserId] = useState("");
  const [challengeId, setChallengeId] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [deliveredTelegram, setDeliveredTelegram] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  const handlePrimaryLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password,
          personal_api_key: personalKey,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Sign-in failed.");
        return;
      }

      if (data.requires_2fa) {
        setRequires2Fa(true);
        setTwoFaMode(
          data.two_fa_mode === "telegram" || data.two_fa_mode === "both"
            ? data.two_fa_mode
            : "totp"
        );
        setUserId(data.user_id);
        setChallengeId(data.challenge_id || "totp_direct");
        setDeliveredTelegram(Boolean(data.delivered_telegram));
        return;
      }

      router.push(
        typeof data.redirect_to === "string" && data.redirect_to.startsWith("/")
          ? data.redirect_to
          : data.role === "super_admin"
            ? "/admin"
            : "/dashboard"
      );
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/verify-2fa", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_id: userId,
          challenge_id: challengeId,
          code: otpCode.trim(),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Invalid 2FA code.");
        return;
      }

      router.push(
        typeof data.redirect_to === "string" && data.redirect_to.startsWith("/")
          ? data.redirect_to
          : data.role === "super_admin"
            ? "/admin"
            : "/dashboard"
      );
      router.refresh();
    } catch {
      setError("Network error during 2FA verification.");
    } finally {
      setSubmitting(false);
    }
  };

  if (requires2Fa) {
    return (
      <div className="p-7 sm:p-8 rounded-2xl bg-carbon-900 border border-emerald-500/40 shadow-2xl space-y-6">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Step-Up Cryptographic Verification</span>
          </div>
          <h1 className="text-2xl font-extrabold text-white">
            {dict.auth.twoFaTitle}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            {useRecoveryCode
              ? "Enter one of your single-use 12-character recovery codes (XXXX-XXXX-XXXX)."
              : twoFaMode === "totp"
                ? "Enter the 6-digit code from your Authenticator app (Google Authenticator, Proton, Authy, 1Password, or Bitwarden)."
                : twoFaMode === "both"
                  ? "Enter your 6-digit Authenticator code or the 6-digit OTP sent to Telegram."
                  : dict.auth.twoFaPrompt}
          </p>
        </div>

        {!useRecoveryCode && (
          <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-start gap-2.5 text-xs text-slate-300">
            <Smartphone className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <div>
              {twoFaMode === "totp"
                ? "RFC 6238 Authenticator App verification active (30-second rotating window)."
                : deliveredTelegram
                  ? "6-digit verification code dispatched to your paired Telegram account (valid for 5 minutes)."
                  : "Enter your active 6-digit verification code."}
            </div>
          </div>
        )}

        <form onSubmit={handleOtpSubmit} className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="otp-code"
                className="block text-xs font-semibold text-slate-300"
              >
                {useRecoveryCode
                  ? "Single-Use Recovery Code *"
                  : "6-Digit Verification Code *"}
              </label>
              <button
                type="button"
                onClick={() => {
                  setUseRecoveryCode((prev) => !prev);
                  setOtpCode("");
                  setError("");
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-amber-300 hover:text-amber-200"
              >
                <KeyRound className="w-3 h-3" />
                <span>
                  {useRecoveryCode
                    ? "Use 6-Digit 2FA Code"
                    : "Use Recovery Code"}
                </span>
              </button>
            </div>

            {useRecoveryCode ? (
              <input
                id="otp-code"
                name="recovery_code"
                type="text"
                autoComplete="off"
                spellCheck={false}
                maxLength={16}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.toUpperCase())}
                placeholder="XXXX-XXXX-XXXX"
                className="w-full px-4 py-3 rounded-xl bg-carbon-950 border border-slate-700 text-center text-lg font-mono tracking-widest text-amber-300 focus:outline-none focus:border-amber-400"
              />
            ) : (
              <input
                id="otp-code"
                name="otp"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={otpCode}
                onChange={(e) =>
                  setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                placeholder="000000"
                className="w-full px-4 py-3 rounded-xl bg-carbon-950 border border-slate-700 text-center text-2xl font-mono tracking-[0.4em] text-emerald-400 focus:outline-none focus:border-emerald-500"
              />
            )}
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full py-3.5 px-5 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying...</span>
              </>
            ) : (
              <span>{dict.auth.verifyOtpButton}</span>
            )}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="p-7 sm:p-8 rounded-2xl bg-carbon-900 border border-slate-800 shadow-2xl space-y-6">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <PayvifyLogo variant="full" size="sm" />
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
            <Lock className="w-3 h-3" />
            <span>Triple-Credential Vault</span>
          </div>
        </div>
        <h1 className="text-2xl font-extrabold text-white">
          {dict.auth.signInTitle}
        </h1>
        <p className="text-xs sm:text-sm text-slate-400">
          {dict.auth.signInSubtitle}
        </p>
      </div>

      <form onSubmit={handlePrimaryLogin} className="space-y-4">
        <div>
          <label
            htmlFor="login-username"
            className="block text-xs font-semibold text-slate-300 mb-1.5"
          >
            {dict.auth.usernameLabel} *
          </label>
          <input
            id="login-username"
            name="username"
            type="text"
            required
            autoComplete="username"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            enterKeyHint="next"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="merchant_ops"
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="current-password"
              className="block text-xs font-semibold text-slate-300"
            >
              {dict.auth.passwordLabel} *
            </label>
            <button
              type="button"
              onClick={() => setShowPassword((p) => !p)}
              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
            >
              {showPassword ? (
                <>
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>Hide password</span>
                </>
              ) : (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>Show password</span>
                </>
              )}
            </button>
          </div>
          <input
            id="current-password"
            name="password"
            type={showPassword ? "text" : "password"}
            required
            autoComplete="current-password"
            enterKeyHint="next"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Enter master password"
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div>
          <label
            htmlFor="personal-access-key"
            className="block text-xs font-semibold text-slate-300 mb-1.5"
          >
            {dict.auth.personalKeyLabel} *
          </label>
          <input
            id="personal-access-key"
            name="personal_api_key"
            type="password"
            required
            autoComplete="off"
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            enterKeyHint="done"
            value={personalKey}
            onChange={(e) => setPersonalKey(e.target.value)}
            placeholder="pvf_user_..."
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs sm:text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        {error && (
          <div
            role="alert"
            className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full py-3.5 px-5 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Verifying Credentials...</span>
            </>
          ) : (
            <span>{dict.auth.signInButton}</span>
          )}
        </button>
      </form>

      <div className="pt-4 border-t border-slate-800 flex items-center justify-between text-xs text-slate-400">
        <span>Need a merchant store?</span>
        <Link
          href="/register"
          className="font-semibold text-emerald-400 hover:text-emerald-300"
        >
          Create Free Account &rarr;
        </Link>
      </div>
    </div>
  );
}
