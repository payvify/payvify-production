"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { Globe } from "lucide-react";
import {
  LOCALE_COOKIE_NAME,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from "@/i18n";

interface LanguageSwitcherProps {
  currentLocale: SupportedLocale;
}

export function LanguageSwitcher({ currentLocale }: LanguageSwitcherProps) {
  const router = useRouter();

  const handleChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const nextLocale = e.target.value as SupportedLocale;
    document.cookie = `${LOCALE_COOKIE_NAME}=${nextLocale}; path=/; max-age=31536000; SameSite=Lax`;
    router.refresh();
  };

  return (
    <div className="relative inline-flex items-center">
      <Globe
        className="w-3.5 h-3.5 text-emerald-400 pointer-events-none absolute left-2.5"
        aria-hidden="true"
      />
      <label htmlFor="payvify-locale-select" className="sr-only">
        Select Language
      </label>
      <select
        id="payvify-locale-select"
        value={currentLocale}
        onChange={handleChange}
        className="bg-carbon-850/90 border border-white/[0.1] hover:border-emerald-500/40 text-xs font-semibold text-slate-200 rounded-xl pl-7 pr-6 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)] focus:outline-none focus:ring-2 focus:ring-emerald-500/50 transition-colors cursor-pointer"
      >
        {SUPPORTED_LOCALES.map((loc) => (
          <option key={loc.code} value={loc.code} className="bg-carbon-900 text-slate-100">
            {loc.label}
          </option>
        ))}
      </select>
    </div>
  );
}
