import React from "react";

/** A white-label store's branding on its payment pages (see lib/whitelabel.ts). */
export interface CheckoutBranding {
  brandName: string;
  logoUrl: string | null;
  accentColor: string | null;
  supportEmail: string | null;
}

const SAFE_COLOR = /^#[0-9a-fA-F]{6}$/;

/** The store's logo, or its initial in its accent colour when it has no logo. */
export function CheckoutBrandMark({ branding }: { branding: CheckoutBranding }) {
  const color = branding.accentColor && SAFE_COLOR.test(branding.accentColor) ? branding.accentColor : "#10B981";
  if (branding.logoUrl) {
    return (
      <span className="inline-flex h-9 items-center rounded-lg bg-white/95 px-2">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={branding.logoUrl} alt={`${branding.brandName} logo`} className="max-h-7 max-w-[120px] object-contain" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-sm font-extrabold text-white"
      style={{ backgroundColor: color }}
    >
      {branding.brandName.trim().charAt(0).toUpperCase() || "S"}
    </span>
  );
}

/** The header above a white-label checkout: the store's name and mark. */
export function CheckoutBrandHeader({ branding }: { branding: CheckoutBranding }) {
  const color = branding.accentColor && SAFE_COLOR.test(branding.accentColor) ? branding.accentColor : "#10B981";
  return (
    <header className="flex items-center gap-3 pb-1">
      <CheckoutBrandMark branding={branding} />
      <div className="min-w-0">
        <p className="text-base font-bold text-white truncate">{branding.brandName}</p>
        <p className="text-[11px] text-slate-400">Secure crypto payment</p>
      </div>
      <span aria-hidden="true" className="ml-auto h-1.5 w-16 rounded-full" style={{ backgroundColor: color }} />
    </header>
  );
}
