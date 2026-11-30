"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { GuidedTour } from "@/components/GuidedTour";
import {
  LayoutDashboard,
  ReceiptText,
  Link2,
  FileBarChart,
  Puzzle,
  Code2,
  Webhook,
  ShieldCheck,
} from "lucide-react";

/**
 * The sections of the merchant dashboard. Every page under /dashboard is
 * reachable from here; the order follows a merchant's day: money first,
 * setup and security last.
 */
export const DASHBOARD_SECTIONS = [
  { href: "/dashboard", label: "Home", icon: LayoutDashboard },
  { href: "/dashboard/payments", label: "Payments", icon: ReceiptText },
  { href: "/dashboard/links", label: "Payment links", icon: Link2 },
  { href: "/dashboard/reports", label: "Reports", icon: FileBarChart },
  { href: "/dashboard/integrations", label: "Integrations", icon: Puzzle },
  { href: "/dashboard/developers", label: "Developers", icon: Code2 },
  { href: "/dashboard/webhooks", label: "Webhooks", icon: Webhook },
  { href: "/dashboard/security", label: "Security", icon: ShieldCheck },
] as const;

/** Home is active on /dashboard only; a section also on its sub-pages (/dashboard/payments/inv_...). */
export function isDashboardSectionActive(pathname: string, href: string): boolean {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  if (href === "/dashboard") return path === "/dashboard";
  return path === href || path.startsWith(`${href}/`);
}

/** `tourDismissed` is null when nobody is signed in: the guide is then not offered. */
export function DashboardNav({ tourDismissed = null }: { tourDismissed?: boolean | null } = {}) {
  const pathname = usePathname() || "/dashboard";
  const listRef = useRef<HTMLUListElement>(null);

  // On a narrow screen the list scrolls sideways: keep the current section in view.
  useEffect(() => {
    const list = listRef.current;
    const active = list?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!list || !active || list.scrollWidth <= list.clientWidth) return;
    const item = active.parentElement ?? active;
    const target = item.offsetLeft - (list.clientWidth - item.offsetWidth) / 2;
    list.scrollLeft = Math.max(0, Math.min(target, list.scrollWidth - list.clientWidth));
  }, [pathname]);

  return (
    <nav
      aria-label="Dashboard sections"
      data-tour="dash-nav"
      className="no-print border-b border-white/[0.08] bg-carbon-950/80"
    >
      <div className="max-w-7xl mx-auto px-2.5 sm:px-5 lg:px-7">
        {/* The padding keeps focus rings inside the scrolling list, which would clip them. */}
        <div className="flex items-center gap-2">
        <ul
          ref={listRef}
          className="relative flex flex-1 min-w-0 gap-1 overflow-x-auto overscroll-x-contain px-1.5 py-2 [scrollbar-width:thin]"
        >
          {DASHBOARD_SECTIONS.map(({ href, label, icon: Icon }) => {
            const active = isDashboardSectionActive(pathname, href);
            return (
              <li key={href} className="shrink-0 py-0.5">
                <Link
                  href={href}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex items-center gap-2 min-h-[2.5rem] px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
                    active
                      ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/40"
                      : "text-slate-300 hover:text-white hover:bg-white/[0.05] border border-transparent"
                  }`}
                >
                  <Icon className={`w-4 h-4 ${active ? "text-emerald-300" : "text-slate-400"}`} aria-hidden="true" />
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
        {tourDismissed !== null && (
          <div className="shrink-0 py-2">
            <GuidedTour area="dashboard" initiallyDismissed={tourDismissed} />
          </div>
        )}
        </div>
      </div>
    </nav>
  );
}
