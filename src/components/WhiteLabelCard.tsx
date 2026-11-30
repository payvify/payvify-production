"use client";

import React, { useRef, useState } from "react";
import { BadgeCheck, ImageUp, Loader2, Palette, ShieldAlert, Trash2 } from "lucide-react";
import type { WhiteLabelStatus } from "@/lib/whitelabel";

/**
 * White-label checkout settings for a store: its own name, logo, colour and
 * support address on the payment pages, with the surcharge and the progress to
 * the free tier spelled out (see lib/whitelabel.ts).
 */
export function WhiteLabelCard({
  storeId,
  storeName,
  initialStatus,
  surchargeBps,
}: {
  storeId: string;
  storeName: string;
  initialStatus: WhiteLabelStatus;
  surchargeBps: number;
}) {
  const [status, setStatus] = useState<WhiteLabelStatus>(initialStatus);
  const [enabled, setEnabled] = useState(initialStatus.enabled);
  const [brandName, setBrandName] = useState(initialStatus.brandName || "");
  const [accent, setAccent] = useState(initialStatus.accentColor || "#10B981");
  const [supportEmail, setSupportEmail] = useState(initialStatus.supportEmail || "");
  const [accepted, setAccepted] = useState(initialStatus.enabled);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const surchargePct = (surchargeBps / 100).toFixed(2);
  const progress = Math.min(100, (status.settledVolumeUsd / Math.max(1, status.thresholdUsd)) * 100);
  const usd = (v: number) => `$${v.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

  const save = async (patch?: { remove_logo?: boolean }) => {
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/merchant/whitelabel", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          store_id: storeId,
          enabled,
          brand_name: brandName.trim(),
          accent_color: accent,
          support_email: supportEmail.trim(),
          accept_surcharge: accepted,
          ...patch,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ ok: false, text: data.error || "The settings were not saved." });
        return;
      }
      setStatus(data.whitelabel);
      setMessage({ ok: true, text: "White-label settings saved." });
    } catch {
      setMessage({ ok: false, text: "Network error: the settings were not saved." });
    } finally {
      setSaving(false);
    }
  };

  const upload = async (file: File) => {
    setUploading(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.set("store_id", storeId);
      form.set("file", file);
      const res = await fetch("/api/merchant/whitelabel/logo", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessage({ ok: false, text: data.error || "The logo was not uploaded." });
        return;
      }
      setStatus((prev) => ({ ...prev, logoUrl: data.logo_url }));
      setMessage({
        ok: true,
        text: `Logo uploaded and converted to WebP (${Math.round(Number(data.size_bytes) / 1024)} KB, ${data.width}x${data.height}).`,
      });
    } catch {
      setMessage({ ok: false, text: "Network error: the logo was not uploaded." });
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <section
      aria-labelledby="whitelabel-heading"
      data-tour="whitelabel"
      className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="whitelabel-heading" className="text-base font-bold text-white flex items-center gap-2">
            <Palette className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            White-label checkout
          </h2>
          <p className="text-xs text-slate-400 mt-0.5 max-w-2xl">
            Show {storeName}&apos;s own name, logo and colour on your payment pages instead of Payvify&apos;s. Payments still
            go straight to your wallets.
          </p>
        </div>
        {status.enabled && (
          <span
            className={`px-3 py-1 rounded-full text-xs font-semibold border ${
              status.suspended
                ? "bg-amber-500/10 border-amber-500/40 text-amber-200"
                : status.freeTierUnlocked
                  ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                  : "bg-sky-500/10 border-sky-500/40 text-sky-200"
            }`}
          >
            {status.suspended
              ? "Paused: fee balance due"
              : status.freeTierUnlocked
                ? "Free white-label tier unlocked"
                : `Active (+${surchargePct}%)`}
          </span>
        )}
      </div>

      <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
        <div className="flex items-center justify-between text-xs">
          <span className="text-slate-300">
            {usd(status.settledVolumeUsd)} / {usd(status.thresholdUsd)} settled toward free white-label
          </span>
          <span className="font-mono text-slate-400">{progress.toFixed(0)}%</span>
        </div>
        <div
          className="h-2 rounded-full bg-slate-800 overflow-hidden"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress)}
          aria-label="Settled volume toward the free white-label tier"
        >
          <div className="h-full bg-gradient-to-r from-emerald-500 to-cyan-400" style={{ width: `${progress}%` }} />
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Under {usd(status.thresholdUsd)} of settled payments, white-label adds {surchargePct}% per paid invoice,
          recorded on your fee balance (the standard fee taken in the payment is unchanged). From{" "}
          {usd(status.thresholdUsd)} on, white-label is free. While your fee balance is at its limit, the checkout
          shows Payvify&apos;s branding until the balance is paid; payments are never blocked.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <label className="flex items-start gap-3 sm:col-span-2 cursor-pointer">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-emerald-500"
          />
          <span className="text-sm text-white font-semibold">Enable white-label checkout</span>
        </label>

        <div>
          <label htmlFor="wl-brand" className="block text-[11px] text-slate-400 mb-1">
            Brand name shown to customers
          </label>
          <input
            id="wl-brand"
            value={brandName}
            maxLength={60}
            onChange={(e) => setBrandName(e.target.value)}
            placeholder={storeName}
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
          />
        </div>
        <div>
          <label htmlFor="wl-support" className="block text-[11px] text-slate-400 mb-1">
            Support email for customers
          </label>
          <input
            id="wl-support"
            type="email"
            value={supportEmail}
            maxLength={254}
            onChange={(e) => setSupportEmail(e.target.value)}
            placeholder="support@yourstore.com"
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
          />
        </div>
        <div>
          <label htmlFor="wl-accent" className="block text-[11px] text-slate-400 mb-1">
            Accent colour
          </label>
          <div className="flex items-center gap-2">
            <input
              id="wl-accent"
              type="color"
              value={accent}
              onChange={(e) => setAccent(e.target.value.toUpperCase())}
              className="w-10 h-10 rounded-lg bg-carbon-950 border border-slate-800"
            />
            <span className="font-mono text-xs text-slate-300">{accent}</span>
          </div>
        </div>
        <div>
          <span className="block text-[11px] text-slate-400 mb-1">Logo (any image; converted to WebP)</span>
          <div className="flex items-center gap-3">
            <div className="h-12 min-w-12 px-2 rounded-lg bg-white/95 border border-slate-700 flex items-center justify-center">
              {status.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={status.logoUrl} alt={`${brandName || storeName} logo`} className="max-h-10 max-w-[140px] object-contain" />
              ) : (
                <span className="text-[11px] text-slate-500">No logo</span>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="sr-only"
              id="wl-logo"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void upload(f);
              }}
            />
            <label
              htmlFor="wl-logo"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-carbon-800 border border-slate-700 text-xs font-semibold text-white cursor-pointer"
            >
              {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageUp className="w-3.5 h-3.5" />}
              Upload logo
            </label>
            {status.logoUrl && (
              <button
                type="button"
                onClick={() => void save({ remove_logo: true })}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-rose-300"
              >
                <Trash2 className="w-3.5 h-3.5" /> Remove
              </button>
            )}
          </div>
        </div>
      </div>

      {enabled && !status.enabled && (
        <label className="flex items-start gap-3 p-3 rounded-xl bg-amber-500/10 border border-amber-500/40 cursor-pointer">
          <input
            type="checkbox"
            checked={accepted}
            onChange={(e) => setAccepted(e.target.checked)}
            className="mt-0.5 w-4 h-4 accent-amber-400"
          />
          <span className="text-xs text-amber-100 leading-relaxed">
            I understand that white-label adds {surchargePct}% per paid invoice to my fee balance until{" "}
            {usd(status.thresholdUsd)} of payments are settled, and is free after that.
          </span>
        </label>
      )}

      {message && (
        <p
          role={message.ok ? "status" : "alert"}
          className={`text-xs flex items-center gap-1.5 ${message.ok ? "text-emerald-300" : "text-rose-300"}`}
        >
          {message.ok ? <BadgeCheck className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
          {message.text}
        </p>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || (enabled && !status.enabled && !accepted)}
          className="btn-primary-fintech !min-h-0 px-5 py-2.5 rounded-xl text-xs disabled:opacity-50"
        >
          {saving ? "Saving..." : "Save white-label settings"}
        </button>
      </div>
    </section>
  );
}
