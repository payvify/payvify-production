"use client";

import React from "react";
import { SlidersHorizontal } from "lucide-react";
import { useCookieConsent } from "./CookieConsentProvider";

export function FooterCookieButton({ label }: { label: string }) {
  const { openPreferencesModal } = useCookieConsent();

  return (
    <button
      type="button"
      onClick={openPreferencesModal}
      className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-emerald-400 transition-colors text-left"
    >
      <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
      <span>{label}</span>
    </button>
  );
}
