"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { ShieldAlert, Lock, Smartphone, Loader2 } from "lucide-react";
import { PayvifyLogo } from "./PayvifyLogo";

export function AdminUnlockGate({
  needsOtp,
  username,
}: {
  needsOtp: boolean;
  username: string;
}) {
  const router = useRouter();
  const [masterPin, setMasterPin] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleRequestOtp = async () => {
    setError("");
    setStatusMsg("");
    const res = await fetch("/api/admin/unlock", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "request_admin_otp" }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setStatusMsg(data.message);
    } else {
      setError(data.error || "Failed to dispatch Admin OTP.");
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/admin/unlock", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "unlock",
          master_pin: masterPin,
          otp_code: needsOtp ? otpCode.trim() : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "Unlock denied.");
        return;
      }

      router.refresh();
    } catch {
      setError("Network error verifying Super Admin PIN.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-16">
      <div className="p-7 rounded-2xl bg-carbon-900 border border-amber-500/40 shadow-2xl space-y-6">
        <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-800">
          <PayvifyLogo variant="full" size="sm" />
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/35 text-[11px] font-semibold text-amber-300">
            <ShieldAlert className="w-3 h-3" />
            <span>Admin Gate</span>
          </span>
        </div>
        <div>
          <h1 className="text-xl font-extrabold text-white">
            Super Admin Security Gate
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Operator: <strong className="text-white">{username}</strong>
          </p>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">
          Enter your secondary <code className="font-mono text-amber-300">ADMIN_MASTER_PIN</code> to unlock the Encrypted API Vault, Treasury Wallets, Dual 2FA, Kill-Switches, and Audit Center.
        </p>

        {needsOtp && (
          <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 space-y-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-amber-300 font-semibold flex items-center gap-1.5">
                <Smartphone className="w-3.5 h-3.5" />
                2FA Verification Required
              </span>
              <button
                type="button"
                onClick={handleRequestOtp}
                className="px-2.5 py-1 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 font-semibold"
              >
                Send Telegram OTP
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Enter your 6-digit Authenticator code, Telegram OTP, or a 12-character Recovery Code.
            </p>
            {statusMsg && <p className="text-emerald-300">{statusMsg}</p>}
          </div>
        )}

        <form onSubmit={handleUnlock} className="space-y-4">
          {needsOtp && (
            <div>
              <label
                htmlFor="admin-gate-otp"
                className="block text-xs font-semibold text-slate-300 mb-1.5"
              >
                6-Digit 2FA Code or Recovery Code *
              </label>
              <input
                id="admin-gate-otp"
                type="text"
                autoComplete="one-time-code"
                maxLength={16}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="000000 or XXXX-XXXX-XXXX"
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-center font-mono text-base tracking-widest text-emerald-400"
              />
            </div>
          )}

          <div>
            <label
              htmlFor="admin-master-pin"
              className="block text-xs font-semibold text-slate-300 mb-1.5"
            >
              Secondary ADMIN_MASTER_PIN *
            </label>
            <input
              id="admin-master-pin"
              type="password"
              required
              autoComplete="off"
              value={masterPin}
              onChange={(e) => setMasterPin(e.target.value)}
              placeholder="Enter ADMIN_MASTER_PIN"
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-amber-400"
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
            disabled={loading}
            className="w-full py-3 px-5 rounded-xl text-sm font-bold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Verifying Security Gate...</span>
              </>
            ) : (
              <>
                <Lock className="w-4 h-4" />
                <span>Unlock Super Admin Control Center</span>
              </>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
