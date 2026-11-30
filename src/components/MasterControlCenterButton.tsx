"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Activity, CircleCheck, CircleAlert, X } from "lucide-react";
import { TOUR_ACTIVATE_EVENT } from "./GuidedTour";

export interface ControlCenterStatus {
  checkoutPaused: boolean;
  enabledNetworks: number;
  totalNetworks: number;
  feePercent: number;
  promoZeroFee: boolean;
  telegramConfigured: boolean;
  emailConfigured: boolean;
  openInvoices: number;
  paidToday: number;
  feeBalancesDue: number;
}

/**
 * The admin title as a button: it returns to the overview and opens a short
 * live summary of the platform.
 */
export function MasterControlCenterButton({ status, operator }: { status: ControlCenterStatus; operator: string }) {
  const [open, setOpen] = useState(false);
  const router = useRouter();
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const rows: Array<{ ok: boolean; label: string; value: string }> = [
    { ok: !status.checkoutPaused, label: "Checkout", value: status.checkoutPaused ? "Paused" : "Live" },
    {
      ok: status.enabledNetworks > 0,
      label: "Networks on",
      value: `${status.enabledNetworks} of ${status.totalNetworks}`,
    },
    {
      ok: true,
      label: "Platform fee",
      value: status.promoZeroFee ? "0% (promotion)" : `${status.feePercent.toFixed(2)}%`,
    },
    { ok: status.telegramConfigured, label: "Telegram alerts", value: status.telegramConfigured ? "Connected" : "Not set up" },
    { ok: status.emailConfigured, label: "Email (Resend)", value: status.emailConfigured ? "Configured" : "Not set up" },
    { ok: true, label: "Open invoices", value: String(status.openInvoices) },
    { ok: true, label: "Paid today", value: String(status.paidToday) },
    {
      ok: status.feeBalancesDue === 0,
      label: "Fee balances at limit",
      value: String(status.feeBalancesDue),
    },
  ];

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((v) => !v);
          window.dispatchEvent(new CustomEvent(TOUR_ACTIVATE_EVENT, { detail: { area: "admin", tab: "overview" } }));
          if (window.location.pathname !== "/admin") router.push("/admin?tab=overview");
        }}
        aria-expanded={open}
        className="text-left group cursor-pointer"
      >
        <span className="block text-base font-extrabold text-white group-hover:text-amber-200 transition-colors">
          Payvify Master Control Center
        </span>
        <span className="block text-xs text-slate-400">
          Operator <strong className="text-amber-300">{operator}</strong> &middot; click for live system status
        </span>
      </button>
      {open && (
        <div
          role="dialog"
          aria-label="Live system status"
          className="absolute left-0 mt-3 w-80 p-4 rounded-2xl bg-carbon-900 border border-amber-500/40 shadow-2xl z-50 space-y-3"
        >
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold text-white">
              <Activity className="w-4 h-4 text-amber-400" aria-hidden="true" />
              Live system status
            </span>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="p-1 text-slate-400 hover:text-white">
              <X className="w-4 h-4" />
            </button>
          </div>
          <ul className="space-y-1.5">
            {rows.map((r) => (
              <li key={r.label} className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-300">
                  {r.ok ? (
                    <CircleCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <CircleAlert className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                  )}
                  {r.label}
                </span>
                <span className={`font-mono ${r.ok ? "text-slate-200" : "text-amber-200"}`}>{r.value}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
