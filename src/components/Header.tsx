"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  LayoutDashboard,
  ShieldAlert,
  LogOut,
  Menu,
  X,
  ArrowUpRight,
  ChevronDown,
} from "lucide-react";
import { LanguageSwitcher } from "./LanguageSwitcher";
import { PayvifyLogo } from "./PayvifyLogo";
import { useSettingsText } from "./SettingsTextProvider";
import type { SupportedLocale } from "@/i18n";
import type { TranslationDictionary } from "@/i18n/en";

interface HeaderProps {
  locale: SupportedLocale;
  dict: TranslationDictionary;
  user: {
    username: string;
    role: "merchant" | "super_admin";
  } | null;
}

const SOLUTIONS_MENU_LINKS = [
  {
    href: "/solutions/freelancers",
    label: "Freelancers & /@username",
    desc: "Instant no-code links & PDF QR codes",
  },
  {
    href: "/solutions/saas",
    label: "SaaS & AI Billing API",
    desc: "REST API v1 & HMAC-SHA256 webhooks",
  },
  {
    href: "/solutions/woocommerce",
    label: "WooCommerce Stores",
    desc: "Single-file WordPress checkout gateway",
  },
  {
    href: "/solutions/digital-products",
    label: "Digital Products",
    desc: "Zero-chargeback instant key delivery",
  },
  {
    href: "/solutions/agencies",
    label: "Agencies & B2B Wires",
    desc: "Replace 4.5% SWIFT wires with {{fee_percent}} USDC",
  },
  {
    href: "/solutions/creators",
    label: "Creators & Sponsorships",
    desc: "Direct global payouts without holds",
  },
  {
    href: "/accept/usdc",
    label: "Accept USDC ({{fee_percent}})",
    desc: "Native Circle USDC on EVM & Solana",
  },
  {
    href: "/networks/solana",
    label: "Solana Payment Gateway",
    desc: "400ms finality for USDC, USDT & SOL",
  },
  {
    href: "/networks/bitcoin",
    label: "Bitcoin UTXO Gateway",
    desc: "Direct SegWit & Taproot BTC settlement",
  },
  {
    href: "/networks/tron",
    label: "TRON USDT Gateway",
    desc: "USDT TRC-20 and TRX, final in about a minute",
  },
  {
    href: "/compare/non-custodial-vs-custodial",
    label: "Compare Gateways",
    desc: "Non-custodial vs. custodial economics",
  },
];

export function Header({ locale, dict, user }: HeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  // The menu quotes the fee as a settings token; the root layout's provider
  // holds the value set in the super admin.
  const { tDeep } = useSettingsText();
  const solutionsMenuLinks = tDeep(SOLUTIONS_MENU_LINKS);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [solutionsOpen, setSolutionsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement | null>(null);

  const navExtra = dict.nav as TranslationDictionary["nav"] & {
    solutions?: string;
    noKyc?: string;
    contact?: string;
  };

  useEffect(() => {
    setSolutionsOpen(false);
    setMobileOpen(false);
  }, [pathname]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSolutionsOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  // The WooCommerce plugin page lives at /docs/woocommerce but belongs to
  // the integrations, so it lights up Integrations rather than Docs.
  const isIntegrationsSection =
    pathname === "/integrations" ||
    pathname.startsWith("/integrations/") ||
    pathname === "/docs/woocommerce";

  // `desktop: false` keeps a link out of the desktop bar (it stays in the
  // menu and the footer): the bar has room for eight entries in every language.
  const navLinks: Array<{ href: string; label: string; active?: boolean; tourId?: string; desktop?: boolean }> = [
    {
      href: "/integrations",
      label: dict.nav.integrations || "Integrations",
      active: isIntegrationsSection,
      tourId: "nav-integrations",
    },
    {
      href: "/guides",
      label:
        (dict.nav as TranslationDictionary["nav"] & { guides?: string })
          .guides || "Guides",
    },
    {
      href: "/no-kyc-compliance",
      label: navExtra.noKyc || "No-KYC & AML",
    },
    {
      href: "/docs",
      label: dict.nav.docs,
      active: (pathname === "/docs" || pathname.startsWith("/docs/")) && !isIntegrationsSection,
    },
    { href: "/blog", label: dict.nav.blog },
    { href: "/security", label: dict.nav.security },
    { href: "/contact", label: navExtra.contact || "Contact", desktop: false },
  ];

  const isLinkActive = (item: (typeof navLinks)[number]) =>
    item.active ??
    (pathname === item.href ||
      (item.href !== "/" && pathname.startsWith(`${item.href}/`)));

  const isSolutionsSection =
    pathname.startsWith("/solutions/") ||
    pathname.startsWith("/accept/") ||
    pathname.startsWith("/networks/") ||
    pathname.startsWith("/compare/");

  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.08] bg-carbon-950/80 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between min-h-16 py-2.5 gap-4">
          <Link
            href="/"
            className="flex items-center gap-2.5 group focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded-lg"
          >
            <PayvifyLogo variant="full" size="md" />
          </Link>

          {/* The full bar needs about 1200px; narrower screens use the menu. */}
          <nav
            aria-label="Primary Navigation"
            className="hidden xl:flex items-center gap-4"
          >
            {/* Solutions Accessible Disclosure Menu */}
            <div
              ref={dropdownRef}
              className="relative"
              onBlur={(e) => {
                if (
                  dropdownRef.current &&
                  e.relatedTarget instanceof Node &&
                  !dropdownRef.current.contains(e.relatedTarget)
                ) {
                  setSolutionsOpen(false);
                }
              }}
            >
              <button
                type="button"
                aria-expanded={solutionsOpen}
                aria-controls="header-solutions-submenu"
                onClick={() => setSolutionsOpen((prev) => !prev)}
                className={`inline-flex items-center gap-1 py-1 text-sm font-medium transition-colors border-b-2 ${
                  isSolutionsSection
                    ? "text-emerald-400 border-emerald-400"
                    : "text-slate-300 hover:text-white border-transparent"
                }`}
              >
                <span>{navExtra.solutions || "Solutions"}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${
                    solutionsOpen ? "rotate-180" : ""
                  }`}
                  aria-hidden="true"
                />
              </button>

              {solutionsOpen && (
                <ul
                  id="header-solutions-submenu"
                  className="absolute left-0 top-full mt-3 w-[34rem] p-2.5 rounded-2xl surface-glass grid grid-cols-2 gap-1.5 z-50"
                >
                  {solutionsMenuLinks.map((sub) => {
                    const active = pathname === sub.href;
                    return (
                      <li key={sub.href}>
                        <Link
                          href={sub.href}
                          aria-current={active ? "page" : undefined}
                          onClick={() => setSolutionsOpen(false)}
                          className={`block px-3.5 py-2.5 rounded-xl transition-colors ${
                            active
                              ? "bg-emerald-500/15 border border-emerald-500/30 text-emerald-300"
                              : "border border-transparent hover:bg-white/[0.04] hover:border-white/[0.08] text-slate-200 hover:text-white"
                          }`}
                        >
                          <div className="text-xs font-semibold leading-snug">
                            {sub.label}
                          </div>
                          <div className="text-[11px] text-slate-400 mt-0.5 leading-snug">
                            {sub.desc}
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {navLinks.filter((item) => item.desktop !== false).map((item) => {
              const isActive = isLinkActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  data-tour={item.tourId}
                  aria-current={isActive ? "page" : undefined}
                  className={`py-1 text-sm font-medium whitespace-nowrap transition-colors border-b-2 ${
                    isActive
                      ? "text-emerald-400 border-emerald-400"
                      : "text-slate-300 hover:text-white border-transparent"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="hidden md:flex items-center gap-2.5">
            <LanguageSwitcher currentLocale={locale} />

            {user ? (
              <div className="flex items-center gap-2">
                {user.role === "super_admin" && (
                  <Link
                    href="/admin"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/35 hover:bg-amber-500/25 transition-colors"
                  >
                    <ShieldAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    {dict.nav.admin}
                  </Link>
                )}
                <Link
                  href="/dashboard"
                  className="btn-primary-fintech !min-h-0 px-3.5 py-1.5 rounded-xl text-xs"
                >
                  <LayoutDashboard className="w-3.5 h-3.5" aria-hidden="true" />
                  {dict.nav.dashboard}
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  title={dict.nav.logout}
                  aria-label={dict.nav.logout}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium text-slate-400 hover:text-white border border-white/[0.1] hover:border-white/[0.2] bg-carbon-900 transition-colors"
                >
                  <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  className="btn-secondary-fintech !min-h-0 px-3.5 py-1.5 rounded-xl text-xs"
                >
                  {dict.nav.login}
                </Link>
                <Link
                  href="/register"
                  className="btn-primary-fintech !min-h-0 px-4 py-1.5 rounded-xl text-xs"
                >
                  <span>{dict.nav.register}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                </Link>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-controls="header-mobile-menu"
            aria-label="Toggle Menu"
            className="xl:hidden p-2 rounded-xl border border-white/[0.1] bg-carbon-900 text-slate-300 hover:text-white"
          >
            {mobileOpen ? (
              <X className="w-5 h-5" aria-hidden="true" />
            ) : (
              <Menu className="w-5 h-5" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {mobileOpen && (
        <div
          id="header-mobile-menu"
          className="xl:hidden border-t border-white/[0.08] bg-carbon-900/95 backdrop-blur-xl px-4 py-4 space-y-3"
        >
          <div className="flex flex-col space-y-1">
            {navLinks.map((item) => {
              const isActive = isLinkActive(item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setMobileOpen(false)}
                  className={`px-3 py-2 rounded-lg text-sm font-medium hover:bg-carbon-800 ${
                    isActive ? "text-emerald-300 bg-carbon-800/60" : "text-slate-200"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
            <div className="pt-2 mt-1 border-t border-slate-800/80 grid grid-cols-2 gap-1">
              {solutionsMenuLinks.slice(0, 6).map((sub) => (
                <Link
                  key={sub.href}
                  href={sub.href}
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 hover:bg-carbon-800 hover:text-emerald-300"
                >
                  {sub.label}
                </Link>
              ))}
            </div>
          </div>
          <div className="pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <LanguageSwitcher currentLocale={locale} />
            {user ? (
              <div className="flex items-center gap-2">
                {user.role === "super_admin" && (
                  <Link
                    href="/admin"
                    onClick={() => setMobileOpen(false)}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/40"
                  >
                    {dict.nav.admin}
                  </Link>
                )}
                <Link
                  href="/dashboard"
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-slate-950"
                >
                  {dict.nav.dashboard}
                </Link>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-300 border border-slate-700"
                >
                  {dict.nav.logout}
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-200 border border-slate-700"
                >
                  {dict.nav.login}
                </Link>
                <Link
                  href="/register"
                  onClick={() => setMobileOpen(false)}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-slate-950"
                >
                  {dict.nav.register}
                </Link>
              </div>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
