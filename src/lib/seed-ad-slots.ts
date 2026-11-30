/**
 * The ad slots a fresh install starts with (seedDatabaseIfNeeded in seed.ts
 * inserts them; the admin edits them in Super Admin > Ad Slots). Pure, so the
 * settings token step (content-settings-tokens.ts) can compare a stored slot
 * with the one this module defines.
 *
 * The header banner and the blog sidebar state admin settings as tokens
 * ({{coin_count}}, {{network_count}}, {{fee_percent,dp2}}, {{fee_percent}}:
 * settings-text.ts), which AdSlotBanner replaces with the current values.
 */

export interface DefaultAdSlot {
  slot_key: "header_banner" | "checkout_top" | "checkout_verifying" | "checkout_bottom" | "blog_sidebar" | "footer_banner";
  label: string;
  dimensions: string;
  is_enabled: number;
  requires_consent: number;
  html_code: string;
}

export function buildDefaultAdHtml(params: {
  badge: string;
  headline: string;
  subtext: string;
  cta: string;
  href: string;
  compact?: boolean;
}): string {
  if (params.compact) {
    return `<div style="font-family:Inter,system-ui,-apple-system,sans-serif;background:linear-gradient(90deg,#0c1322 0%,#111c30 100%);border:1px solid #1e293b;border-radius:10px;padding:10px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;color:#f8fafc;box-sizing:border-box;">
  <div style="display:flex;align-items:center;gap:10px;min-width:0;">
    <span style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;background:#064e3b;color:#34d399;padding:3px 8px;border-radius:999px;white-space:nowrap;">${params.badge}</span>
    <span style="font-size:13px;color:#cbd5e1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;"><strong style="color:#ffffff;">${params.headline}</strong> — ${params.subtext}</span>
  </div>
  <a href="${params.href}" target="_top" style="font-size:12px;font-weight:600;color:#10b981;text-decoration:none;white-space:nowrap;border:1px solid rgba(16,185,129,0.4);padding:5px 12px;border-radius:6px;">${params.cta}</a>
</div>`;
  }

  return `<div style="font-family:Inter,system-ui,-apple-system,sans-serif;background:linear-gradient(135deg,#0b1320 0%,#101f33 100%);border:1px solid #1e293b;border-radius:12px;padding:18px;color:#f8fafc;box-sizing:border-box;">
  <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
    <span style="font-size:10px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;background:#064e3b;color:#34d399;padding:3px 8px;border-radius:999px;">${params.badge}</span>
    <span style="font-size:11px;color:#64748b;">Sponsored Web3 Placement</span>
  </div>
  <div style="font-size:15px;font-weight:700;color:#ffffff;margin-bottom:6px;">${params.headline}</div>
  <div style="font-size:13px;line-height:1.5;color:#94a3b8;margin-bottom:12px;">${params.subtext}</div>
  <a href="${params.href}" target="_top" style="display:inline-block;font-size:12px;font-weight:600;background:#10b981;color:#052e16;text-decoration:none;padding:7px 14px;border-radius:7px;">${params.cta}</a>
</div>`;
}

/** All six configurable slots, as a fresh install stores them. */
export const DEFAULT_AD_SLOTS: readonly DefaultAdSlot[] = [
  {
    slot_key: "header_banner",
    label: "Global Header Leaderboard Banner",
    dimensions: "728x90 / Responsive Bar",
    is_enabled: 1,
    requires_consent: 0,
    html_code: buildDefaultAdHtml({
      badge: "Zero Custody",
      headline: "Accept {{coin_count}} Coins on {{network_count}} Networks at a {{fee_percent,dp2}} Flat Fee",
      subtext:
        "USDC, USDT, BTC, ETH, SOL and more, straight to your own wallet: no custody, no chargebacks.",
      cta: "Launch Merchant Store",
      href: "/register",
      compact: true,
    }),
  },
  {
    slot_key: "checkout_top",
    label: "Checkout Page Top Placement",
    dimensions: "468x60 / Compact Banner",
    is_enabled: 0,
    requires_consent: 0,
    html_code: buildDefaultAdHtml({
      badge: "Merchant Network",
      headline: "Powered by Payvify Atomic Router",
      subtext:
        "Want to accept stablecoins on your site with zero chargebacks?",
      cta: "Explore API",
      href: "/docs",
      compact: true,
    }),
  },
  {
    slot_key: "checkout_verifying",
    label: "Checkout On-Chain Verifying State Slot",
    dimensions: "320x100 / Status Card",
    is_enabled: 0,
    requires_consent: 0,
    html_code: buildDefaultAdHtml({
      badge: "Hardware Security",
      headline: "Protect Your Merchant Revenue with Cold Storage",
      subtext:
        "Route Payvify stablecoin payouts directly to a hardware or multisig treasury address.",
      cta: "Read Security Guide",
      href: "/security",
    }),
  },
  {
    slot_key: "checkout_bottom",
    label: "Checkout Footer Placement",
    dimensions: "468x60 / Responsive Card",
    is_enabled: 0,
    requires_consent: 0,
    html_code: buildDefaultAdHtml({
      badge: "WooCommerce Ready",
      headline:
        "Run a WordPress Store? Add No-KYC USDC Checkout in 5 Minutes",
      subtext:
        "Download our single-file HMAC-signed WooCommerce gateway plugin.",
      cta: "Download Plugin",
      href: "/docs/woocommerce",
      compact: true,
    }),
  },
  {
    slot_key: "blog_sidebar",
    label: "Editorial Blog Sidebar Unit",
    dimensions: "300x250 / Sticky Sidebar Card",
    is_enabled: 1,
    requires_consent: 0,
    html_code: buildDefaultAdHtml({
      badge: "{{fee_percent}} Processing",
      headline: "Stop Losing 2.9% + $0.30 on Every Digital Order",
      subtext:
        "Switch to deterministic smart contract payment routing. Zero rolling reserves, zero custody, instant settlement.",
      cta: "Create Free Merchant Account",
      href: "/register",
    }),
  },
  {
    slot_key: "footer_banner",
    label: "Sitewide Pre-Footer Leaderboard",
    dimensions: "970x90 / Full Width Banner",
    is_enabled: 1,
    requires_consent: 0,
    html_code: buildDefaultAdHtml({
      badge: "Developer API v1",
      headline:
        "Integrate Non-Custodial Stablecoin Invoices with 12 Lines of Code",
      subtext:
        // payvify.io has no test network: the stored slot is corrected by
        // AD_SLOT_TEXT_FIXES (content-settings-tokens.ts).
        "REST API, HMAC-SHA256 webhooks, and open-source Solidity router included.",
      cta: "View API Reference",
      href: "/docs",
      compact: true,
    }),
  },
];
