"use client";

import React from "react";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import type { TranslationDictionary } from "@/i18n/en";
import { useCookieConsent } from "./CookieConsentProvider";

export function CookieBanner({ dict }: { dict: TranslationDictionary }) {
  const { acceptAll, rejectNonEssential, openPreferencesModal } =
    useCookieConsent();

  return (
    <aside
      aria-label={dict.cookieConsent.bannerTitle}
      className="fixed bottom-0 inset-x-0 z-50 p-3 sm:p-4 pointer-events-none no-print"
    >
      <div className="max-w-6xl mx-auto rounded-2xl bg-carbon-900/95 backdrop-blur-md border border-slate-700/90 shadow-2xl p-4 sm:p-5 pointer-events-auto flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
            <span>{dict.cookieConsent.bannerTitle}</span>
          </div>
          <p className="text-xs text-slate-300 leading-relaxed">
            {dict.cookieConsent.bannerDescription}{" "}
            <Link
              href="/cookies"
              className="text-emerald-400 hover:text-emerald-300 underline font-medium"
            >
              {dict.cookieConsent.policyLinkText}
            </Link>
            .
          </p>
        </div>

        {/* Zero Dark Patterns: 3 Equal-Weight, Equal-Prominence Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 shrink-0">
          <button
            type="button"
            onClick={acceptAll}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 text-white border border-slate-600 hover:border-emerald-400 transition-colors text-center"
          >
            {dict.cookieConsent.acceptAllBtn}
          </button>

          <button
            type="button"
            onClick={rejectNonEssential}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 text-white border border-slate-600 hover:border-emerald-400 transition-colors text-center"
          >
            {dict.cookieConsent.rejectNonEssentialBtn}
          </button>

          <button
            type="button"
            onClick={openPreferencesModal}
            className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 text-white border border-slate-600 hover:border-emerald-400 transition-colors text-center"
          >
            {dict.cookieConsent.customizeBtn}
          </button>
        </div>
      </div>
    </aside>
  );
}
