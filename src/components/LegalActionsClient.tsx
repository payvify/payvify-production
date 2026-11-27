"use client";

import React from "react";
import { Printer, SlidersHorizontal } from "lucide-react";
import { useCookieConsent } from "./CookieConsentProvider";

export function LegalActionsClient({
  printLabel,
  cookieSettingsLabel,
  showCookieTrigger = false,
}: {
  printLabel: string;
  cookieSettingsLabel: string;
  showCookieTrigger?: boolean;
}) {
  const { openPreferencesModal } = useCookieConsent();

  return (
    <div className="flex flex-wrap items-center gap-2.5 no-print">
      {showCookieTrigger && (
        <button
          type="button"
          onClick={openPreferencesModal}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 transition-colors"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>{cookieSettingsLabel}</span>
        </button>
      )}
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 border border-slate-700 text-slate-200 transition-colors"
      >
        <Printer className="w-3.5 h-3.5 text-emerald-400" />
        <span>{printLabel}</span>
      </button>
    </div>
  );
}
