"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Megaphone,
  Save,
  Eye,
  RotateCcw,
  ShieldCheck,
  Lock,
} from "lucide-react";
import type { AdSlotRow } from "@/lib/db";
import { AdSlotClient } from "./AdSlotClient";

export function AdminAdsClient({
  initialSlots,
}: {
  initialSlots: AdSlotRow[];
}) {
  const router = useRouter();
  const [slots, setSlots] = useState<AdSlotRow[]>(initialSlots);
  const [selectedKey, setSelectedKey] = useState<AdSlotRow["slot_key"]>(
    initialSlots[0]?.slot_key || "header_banner"
  );
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string>("");

  const activeSlot =
    slots.find((s) => s.slot_key === selectedKey) || slots[0];

  const updateLocalSlot = (patch: Partial<AdSlotRow>) => {
    setSlots((prev) =>
      prev.map((s) =>
        s.slot_key === activeSlot.slot_key ? { ...s, ...patch } : s
      )
    );
  };

  const handleSaveSlot = async (resetImpressions = false) => {
    if (!activeSlot) return;
    setSaving(true);
    setMessage("");

    try {
      const res = await fetch("/api/admin/ads", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          slot_key: activeSlot.slot_key,
          html_code: activeSlot.html_code,
          is_enabled: activeSlot.is_enabled === 1,
          requires_consent: activeSlot.requires_consent === 1,
          reset_impressions: resetImpressions,
        }),
      });
      if (res.ok) {
        if (resetImpressions) {
          updateLocalSlot({ impressions: 0 });
        }
        setMessage(
          `Saved slot "${activeSlot.slot_key}" (${activeSlot.requires_consent === 1 ? "GDPR Consent Required" : "First-Party House Safe"})${resetImpressions ? " and reset impressions" : ""}.`
        );
        router.refresh();
      }
    } finally {
      setSaving(false);
    }
  };

  if (!activeSlot) return null;

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-2.5">
        <Megaphone className="w-5 h-5 text-amber-400" />
        <div>
          <h2 className="text-xl font-bold text-white">
            Consent-Aware Ad Slots Manager (6 Placements)
          </h2>
          <p className="text-xs text-slate-400">
            Configure privacy-safe house banners or third-party ad network tags (A-ADS, Coinzilla, Adsterra) with strict GDPR ePrivacy cookie consent enforcement.
          </p>
        </div>
      </div>

      {message && (
        <div
          role="status"
          className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-xs text-emerald-200"
        >
          {message}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Slot Selector List */}
        <div className="lg:col-span-4 space-y-2.5">
          {slots.map((slot) => (
            <button
              key={slot.slot_key}
              type="button"
              onClick={() => setSelectedKey(slot.slot_key)}
              className={`w-full text-left p-4 rounded-xl border transition-colors ${
                slot.slot_key === activeSlot.slot_key
                  ? "bg-amber-500/15 border-amber-500/50 text-white"
                  : "bg-carbon-900 border-slate-800 text-slate-300 hover:border-slate-700"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-emerald-300">
                  {slot.slot_key}
                </span>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      slot.requires_consent === 1
                        ? "bg-sky-500/20 text-sky-300"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {slot.requires_consent === 1 ? "Consent-Gated" : "House"}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                      slot.is_enabled === 1
                        ? "bg-emerald-500/20 text-emerald-300"
                        : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {slot.is_enabled === 1 ? "ON" : "OFF"}
                  </span>
                </div>
              </div>
              <div className="text-xs font-medium mt-1">{slot.label}</div>
              <div className="flex items-center justify-between text-[11px] text-slate-400 mt-1.5">
                <span>{slot.dimensions}</span>
                <span className="font-mono">
                  {slot.impressions.toLocaleString("en-US")} views
                </span>
              </div>
            </button>
          ))}
        </div>

        {/* Editor & Safe Preview */}
        <div className="lg:col-span-8 space-y-6">
          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-white">
                  {activeSlot.label}
                </h2>
                <div className="text-xs font-mono text-slate-400">
                  Key: {activeSlot.slot_key} &middot; Dimensions:{" "}
                  {activeSlot.dimensions} &middot; Impressions:{" "}
                  {activeSlot.impressions.toLocaleString("en-US")}
                </div>
              </div>

              <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 cursor-pointer text-xs font-semibold text-white">
                <input
                  type="checkbox"
                  checked={activeSlot.is_enabled === 1}
                  onChange={(e) =>
                    updateLocalSlot({ is_enabled: e.target.checked ? 1 : 0 })
                  }
                  className="w-4 h-4 accent-emerald-500"
                />
                <span>Slot Active</span>
              </label>
            </div>

            {/* GDPR / ePrivacy Advertising Cookie Consent Switch */}
            <label className="p-4 rounded-xl bg-carbon-950 border border-slate-800 flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={activeSlot.requires_consent === 1}
                onChange={(e) =>
                  updateLocalSlot({
                    requires_consent: e.target.checked ? 1 : 0,
                  })
                }
                className="mt-0.5 w-4 h-4 accent-sky-500 rounded"
              />
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-xs font-bold text-white">
                  {activeSlot.requires_consent === 1 ? (
                    <Lock className="w-3.5 h-3.5 text-sky-400" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                  )}
                  <span>Requires Advertising Cookie Consent (GDPR / ePrivacy)</span>
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  Enable when pasting third-party ad network scripts, external iframes, or tracking pixels. When enabled, this slot is strictly blocked from executing or rendering until the visitor explicitly opts into <strong className="text-slate-200">Analytics &amp; Advertising Cookies</strong>. Leave unchecked for zero-tracker first-party house banners.
                </p>
              </div>
            </label>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Ad HTML / Sandboxed Iframe Snippet
              </label>
              <textarea
                rows={9}
                value={activeSlot.html_code}
                onChange={(e) =>
                  updateLocalSlot({ html_code: e.target.value })
                }
                spellCheck={false}
                aria-describedby="ad-slot-settings-hint"
                className="w-full p-3.5 rounded-xl bg-carbon-950 border border-slate-800 font-mono text-xs text-slate-200 focus:outline-none focus:border-emerald-500"
              />
              <p id="ad-slot-settings-hint" className="mt-1.5 text-[11px] text-slate-500 leading-relaxed">
                Settings tokens in the HTML show the current values from the super admin settings on the site, for
                example <code className="font-mono text-slate-300">{"Accept {{coin_count}} Coins on {{network_count}} Networks at a {{fee_percent,dp2}} Flat Fee"}</code>. The
                main tokens: <code className="font-mono text-slate-300">{"{{fee_percent}}"}</code> the platform fee (add <code className="font-mono text-slate-300">,dp2</code> for two
                decimals), <code className="font-mono text-slate-300">{"{{fee_limit}}"}</code> the fee balance limit, <code className="font-mono text-slate-300">{"{{invoice_expiry}}"}</code> the invoice
                window, <code className="font-mono text-slate-300">{"{{min_invoice}}"}</code> the smallest invoice, <code className="font-mono text-slate-300">{"{{wl_surcharge}}"}</code> the white-label
                surcharge, <code className="font-mono text-slate-300">{"{{affiliate_share}}"}</code> the affiliate share, and <code className="font-mono text-slate-300">{"{{network_count}}"}</code>,{" "}
                <code className="font-mono text-slate-300">{"{{coin_count}}"}</code> and <code className="font-mono text-slate-300">{"{{rail_count}}"}</code> the networks, coins and network and coin
                pairs switched on. Write them with no spaces inside the braces.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveSlot(false)}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? "Saving..." : "Save Ad Slot"}
              </button>

              <button
                type="button"
                disabled={saving}
                onClick={() => handleSaveSlot(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-slate-300"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Save &amp; Reset Counter
              </button>
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                <Eye className="w-4 h-4 text-emerald-400" />
                <span>Isolated Admin Sandbox Preview</span>
              </div>
              {activeSlot.requires_consent === 1 && (
                <span className="text-[11px] text-sky-300 font-mono">
                  Hidden on public pages until visitor grants Advertising consent
                </span>
              )}
            </div>
            <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800">
              <AdSlotClient
                slotKey={activeSlot.slot_key}
                htmlCode={activeSlot.html_code}
                trackImpression={false}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
