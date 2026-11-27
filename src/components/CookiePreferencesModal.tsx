"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Lock, SlidersHorizontal, X } from "lucide-react";
import type { TranslationDictionary } from "@/i18n/en";
import { useCookieConsent } from "./CookieConsentProvider";

export function CookiePreferencesModal({
  dict,
}: {
  dict: TranslationDictionary;
}) {
  const {
    consent,
    isModalOpen,
    acceptAll,
    rejectNonEssential,
    saveCustomPreferences,
    closePreferencesModal,
  } = useCookieConsent();

  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [functional, setFunctional] = useState<boolean>(consent.functional);
  const [analyticsAds, setAnalyticsAds] = useState<boolean>(
    consent.analytics_ads
  );

  useEffect(() => {
    if (isModalOpen) {
      setFunctional(consent.functional);
      setAnalyticsAds(consent.analytics_ads);
    }
  }, [isModalOpen, consent.functional, consent.analytics_ads]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isModalOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isModalOpen && dialog.open) {
      dialog.close();
    }
  }, [isModalOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = "";
      closePreferencesModal();
    };

    dialog.addEventListener("close", handleClose);

    // Light-dismiss fallback where native <dialog closedby="any"> is unsupported
    let cleanupLightDismiss: (() => void) | undefined;
    if (
      typeof HTMLDialogElement !== "undefined" &&
      !("closedBy" in HTMLDialogElement.prototype)
    ) {
      let pressedOutside = false;
      const isOutside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        );
      };
      const onPointerDown = (e: PointerEvent) => {
        pressedOutside = isOutside(e);
      };
      const onPointerUp = (e: PointerEvent) => {
        if (pressedOutside && isOutside(e)) {
          dialog.close();
        }
      };
      dialog.addEventListener("pointerdown", onPointerDown);
      dialog.addEventListener("pointerup", onPointerUp);
      cleanupLightDismiss = () => {
        dialog.removeEventListener("pointerdown", onPointerDown);
        dialog.removeEventListener("pointerup", onPointerUp);
      };
    }

    return () => {
      dialog.removeEventListener("close", handleClose);
      cleanupLightDismiss?.();
    };
  }, [closePreferencesModal]);

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="cookie-prefs-title"
      {...({ closedby: "any" } as React.DialogHTMLAttributes<HTMLDialogElement>)}
      className="w-full max-w-xl rounded-2xl bg-carbon-900 border border-slate-700 text-slate-100 p-0 shadow-2xl no-print"
    >
      <div className="p-6 sm:p-7 space-y-6">
        <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>GDPR &amp; ePrivacy Control Center</span>
            </div>
            <h2
              id="cookie-prefs-title"
              className="text-lg sm:text-xl font-extrabold text-white"
            >
              {dict.cookieConsent.modalTitle}
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              {dict.cookieConsent.modalSubtitle}
            </p>
          </div>

          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            aria-label={dict.cookieConsent.closeBtn}
            className="p-2 rounded-lg bg-carbon-950 border border-slate-800 text-slate-400 hover:text-white"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-3.5">
          {/* 1. Strictly Necessary (Locked ON) */}
          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-white">
                <Lock className="w-3.5 h-3.5 text-emerald-400" />
                <span>{dict.cookieConsent.necessaryTitle}</span>
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[11px] font-semibold text-emerald-300">
                {dict.cookieConsent.necessaryBadge}
              </span>
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {dict.cookieConsent.necessaryDesc}
            </p>
          </div>

          {/* 2. Functional & UX Preferences */}
          <label className="p-4 rounded-xl bg-carbon-950 border border-slate-800 flex items-start justify-between gap-4 cursor-pointer hover:border-slate-700 transition-colors">
            <div className="space-y-1">
              <div className="text-xs sm:text-sm font-bold text-white">
                {dict.cookieConsent.functionalTitle}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {dict.cookieConsent.functionalDesc}
              </p>
            </div>
            <input
              type="checkbox"
              checked={functional}
              onChange={(e) => setFunctional(e.target.checked)}
              className="mt-1 w-4 h-4 accent-emerald-500 rounded shrink-0"
            />
          </label>

          {/* 3. Analytics & Advertising */}
          <label className="p-4 rounded-xl bg-carbon-950 border border-slate-800 flex items-start justify-between gap-4 cursor-pointer hover:border-slate-700 transition-colors">
            <div className="space-y-1">
              <div className="text-xs sm:text-sm font-bold text-white">
                {dict.cookieConsent.analyticsAdsTitle}
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                {dict.cookieConsent.analyticsAdsDesc}
              </p>
            </div>
            <input
              type="checkbox"
              checked={analyticsAds}
              onChange={(e) => setAnalyticsAds(e.target.checked)}
              className="mt-1 w-4 h-4 accent-emerald-500 rounded shrink-0"
            />
          </label>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-800">
          <Link
            href="/cookies"
            onClick={() => dialogRef.current?.close()}
            className="text-xs font-semibold text-emerald-400 hover:underline"
          >
            {dict.cookieConsent.policyLinkText} &rarr;
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={rejectNonEssential}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 border border-slate-700 text-slate-200"
            >
              {dict.cookieConsent.rejectNonEssentialBtn}
            </button>
            <button
              type="button"
              onClick={acceptAll}
              className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 border border-slate-700 text-slate-200"
            >
              {dict.cookieConsent.acceptAllBtn}
            </button>
            <button
              type="button"
              autoFocus
              onClick={() =>
                saveCustomPreferences({
                  functional,
                  analytics_ads: analyticsAds,
                })
              }
              className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
            >
              {dict.cookieConsent.savePreferencesBtn}
            </button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
