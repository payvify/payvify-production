"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  KeyRound,
  Eye,
  EyeOff,
  Copy,
  Check,
  AlertTriangle,
  ArrowRight,
  Loader2,
} from "lucide-react";
import type { TranslationDictionary } from "@/i18n/en";
import { PayvifyLogo } from "./PayvifyLogo";

export function RegisterFormClient({
  dict,
  initialReferralCode = "",
}: {
  dict: TranslationDictionary;
  initialReferralCode?: string;
}) {
  const router = useRouter();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [email, setEmail] = useState("");
  const [payoutWallet, setPayoutWallet] = useState("");
  const [storeName, setStoreName] = useState("");
  const [referralCode, setReferralCode] = useState(initialReferralCode);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  // One-time Personal Access Key display state
  const [generatedKey, setGeneratedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [backupConfirmed, setBackupConfirmed] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);

    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username,
          password,
          email,
          payout_wallet: payoutWallet,
          store_name: storeName,
          referral_code: referralCode.trim() || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Registration failed.");
        return;
      }

      setGeneratedKey(data.personal_api_key);
    } catch {
      setError("Network error while creating account.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyKey = async () => {
    if (!generatedKey) return;
    try {
      await navigator.clipboard.writeText(generatedKey);
      setCopiedKey(true);
      setTimeout(() => setCopiedKey(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  if (generatedKey) {
    return (
      <div className="p-7 sm:p-8 rounded-2xl bg-carbon-900 border border-emerald-500/45 shadow-2xl space-y-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center">
            <KeyRound className="w-5 h-5 text-emerald-400" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-white">
              Back Up Your Personal Access API Key
            </h1>
            <p className="text-xs text-slate-400">
              Account <strong className="text-white">{username}</strong> created successfully.
            </p>
          </div>
        </div>

        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/35 flex items-start gap-3 text-xs text-amber-200 leading-relaxed">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <strong className="text-amber-300">Shown Once Only:</strong> Payvify requires your{" "}
            <code className="font-mono">username</code>,{" "}
            <code className="font-mono">password</code>, AND this 256-bit{" "}
            <code className="font-mono">Personal Access API Key</code> on every sign-in. Save it in your password manager before continuing.
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-300">
            Personal Access API Key
          </div>
          <div className="flex items-center gap-2">
            <code className="flex-1 p-3.5 rounded-xl bg-carbon-950 border border-emerald-500/40 font-mono text-xs sm:text-sm text-emerald-300 break-all select-all">
              {generatedKey}
            </code>
            <button
              type="button"
              onClick={handleCopyKey}
              className="px-4 py-3.5 rounded-xl bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-xs font-semibold text-white shrink-0 inline-flex items-center gap-1.5"
            >
              {copiedKey ? (
                <>
                  <Check className="w-4 h-4 text-emerald-400" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-4 h-4" />
                  <span>Copy</span>
                </>
              )}
            </button>
          </div>
        </div>

        <label className="flex items-start gap-3 p-3.5 rounded-xl bg-carbon-950 border border-slate-800 cursor-pointer">
          <input
            type="checkbox"
            checked={backupConfirmed}
            onChange={(e) => setBackupConfirmed(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-emerald-500 rounded"
          />
          <span className="text-xs text-slate-300 leading-relaxed">
            I have securely saved my Personal Access API Key (<code className="font-mono">pvf_user_...</code>) offline or in a password manager and understand it is required at login.
          </span>
        </label>

        <button
          type="button"
          disabled={!backupConfirmed}
          onClick={() => router.push("/login")}
          className="w-full py-3.5 px-5 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
        >
          <span>Proceed to Sign In</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    );
  }

  return (
    <div className="p-7 sm:p-8 rounded-2xl bg-carbon-900 border border-slate-800 shadow-2xl space-y-6">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <PayvifyLogo variant="full" size="sm" />
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
            <ShieldCheck className="w-3 h-3" />
            <span>Zero-Custody Onboarding</span>
          </div>
        </div>
        <h1 className="text-2xl font-extrabold text-white">
          {dict.auth.registerTitle}
        </h1>
        <p className="text-xs sm:text-sm text-slate-400">
          {dict.auth.registerSubtitle}
        </p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="register-username"
            className="block text-xs font-semibold text-slate-300 mb-1.5"
          >
            {dict.auth.usernameLabel} *
          </label>
          <input
            id="register-username"
            name="username"
            type="text"
            required
            minLength={3}
            maxLength={40}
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
              htmlFor="new-password"
              className="block text-xs font-semibold text-slate-300"
            >
              {dict.auth.passwordLabel} (Min. 10 characters) *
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
            id="new-password"
            name="new-password"
            type={showPassword ? "text" : "password"}
            required
            minLength={10}
            maxLength={128}
            autoComplete="new-password"
            enterKeyHint="next"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 10 characters"
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>

        <div>
          <label
            htmlFor="register-wallet"
            className="block text-xs font-semibold text-slate-300 mb-1.5"
          >
            {dict.auth.payoutWalletLabel} *
          </label>
          <input
            id="register-wallet"
            name="payout_wallet"
            type="text"
            required
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            enterKeyHint="next"
            value={payoutWallet}
            onChange={(e) => setPayoutWallet(e.target.value)}
            placeholder="0x71C7656EC7ab88b098defB751B7401B5f6d8976F"
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs sm:text-sm font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
          <p className="text-[11px] text-slate-500 mt-1">
            Used as initial payout destination across Base, Polygon, Arbitrum & BSC (editable per chain in /dashboard).
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="register-store-name"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              Initial Store Name (Optional)
            </label>
            <input
              id="register-store-name"
              name="organization"
              type="text"
              autoComplete="organization"
              enterKeyHint="next"
              value={storeName}
              onChange={(e) => setStoreName(e.target.value)}
              placeholder="Acme Digital SaaS"
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>

          <div>
            <label
              htmlFor="register-email"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              Optional Email (AES-256-GCM)
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              enterKeyHint="next"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="ops@yourdomain.io"
              aria-describedby="register-email-hint"
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
            <p id="register-email-hint" className="mt-1.5 text-[11px] text-slate-500">
              If you add it, we send you a welcome email with your account details and setup steps.
            </p>
          </div>
        </div>

        <div>
          <label
            htmlFor="register-referral-code"
            className="block text-xs font-semibold text-slate-300 mb-1.5"
          >
            {dict.affiliates.referralCodeOptionalLabel}
          </label>
          <input
            id="register-referral-code"
            name="referral_code"
            type="text"
            maxLength={16}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="characters"
            enterKeyHint="done"
            value={referralCode}
            onChange={(e) => setReferralCode(e.target.value.toUpperCase())}
            placeholder="PVF8X2K9"
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs sm:text-sm font-mono uppercase text-emerald-300 placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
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
              <span>Encrypting & Generating Access Key...</span>
            </>
          ) : (
            <span>{dict.auth.createAccountButton}</span>
          )}
        </button>
      </form>

      <div className="pt-4 border-t border-slate-800 text-center text-xs text-slate-400">
        Already registered?{" "}
        <Link
          href="/login"
          className="font-semibold text-emerald-400 hover:text-emerald-300"
        >
          {dict.nav.login}
        </Link>
      </div>
    </div>
  );
}
