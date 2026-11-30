import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import {
  ShieldAlert,
  LayoutDashboard,
  Activity,
  ChartLine,
  FileText,
  Users,
  type LucideIcon,
} from "lucide-react";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { AdminUnlockGate } from "@/components/AdminUnlockGate";
import { PayvifyLogo } from "@/components/PayvifyLogo";
import { JsonLd } from "@/components/JsonLd";
import { GuidedTour } from "@/components/GuidedTour";
import { MasterControlCenterButton, type ControlCenterStatus } from "@/components/MasterControlCenterButton";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { queryOne } from "@/lib/db";
import { ACCOUNTS_AT_FEE_LIMIT_COUNT_SQL, FEE_BALANCES_SQL } from "@/lib/admin-merchant-detail";
import { isTourDismissed } from "@/lib/tour-state";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Super Admin Control Center",
  robots: { index: false, follow: false },
};

/**
 * Accounts whose fee balance reached their own limit, or the platform default
 * (`defaultLimitUsd`) when they have none. This layout gates every admin page,
 * so if the per-account column cannot be read (a schema change not applied
 * yet) the count falls back to the platform default for every account instead
 * of failing the page.
 */
async function countAccountsAtFeeLimit(defaultLimitUsd: number): Promise<number> {
  try {
    const row = await queryOne<{ at_limit: number }>(ACCOUNTS_AT_FEE_LIMIT_COUNT_SQL, [defaultLimitUsd]);
    return Number(row?.at_limit ?? 0);
  } catch (err) {
    console.error(
      "[Payvify Admin] Per-account fee limits could not be read; counting with the platform default:",
      err instanceof Error ? err.message : err
    );
    const row = await queryOne<{ at_limit: number }>(
      `SELECT COUNT(*)::int AS at_limit FROM (${FEE_BALANCES_SQL}) b WHERE b.balance >= $1`,
      [defaultLimitUsd]
    );
    return Number(row?.at_limit ?? 0);
  }
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    redirect("/login");
  }

  if (auth.user.role !== "super_admin") {
    return (
      <>
        <JsonLd />
        <div className="max-w-xl mx-auto px-4 py-20">
          <div className="p-8 rounded-2xl bg-carbon-900 border border-rose-500/40 space-y-4">
            <div className="flex items-center justify-between gap-2.5">
              <PayvifyLogo variant="full" size="sm" />
              <div className="flex items-center gap-1.5 text-rose-400 text-xs font-bold">
                <ShieldAlert className="w-4 h-4" />
                <span>403 Forbidden</span>
              </div>
            </div>
            <h1 className="text-xl font-extrabold text-white">
              Super Admin Role Required
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              This area is reserved for the platform operator. Your account (
              <strong className="text-white">{auth.user.username}</strong>) does not have access.
            </p>
            <p className="text-xs text-slate-400">
              Go back to your{" "}
              <Link href="/dashboard" className="text-emerald-400 underline">
                dashboard
              </Link>
              .
            </p>
          </div>
        </div>
      </>
    );
  }

  const twoFaRequired =
    Number(auth.user.two_fa_enabled) === 1 && !auth.session.twoFaVerified;

  if (twoFaRequired || !auth.session.adminPinVerified) {
    return (
      <>
        <JsonLd />
        <AdminUnlockGate
          needsOtp={twoFaRequired}
          username={auth.user.username}
        />
      </>
    );
  }

  // The live summary behind the Master Control Center title.
  const runtime = await getRuntimeConfig();
  const [counts, balancesDue] = await Promise.all([
    queryOne<{ open_invoices: number; paid_today: number }>(
      `SELECT
         (SELECT COUNT(*)::int FROM invoices WHERE status IN ('pending', 'confirming')) AS open_invoices,
         (SELECT COUNT(*)::int FROM invoices WHERE status = 'paid' AND paid_at >= $1) AS paid_today`,
      [new Date(new Date().setUTCHours(0, 0, 0, 0)).toISOString()]
    ),
    // Each account against its own limit, rounded to the cent as the invoice gate does.
    countAccountsAtFeeLimit(runtime.feeBalanceLimitUsd),
  ]);
  const controlStatus: ControlCenterStatus = {
    checkoutPaused: runtime.maintenanceCheckoutPaused,
    enabledNetworks: runtime.enabledChainKeys.filter((k) => k !== "base_sepolia").length,
    totalNetworks: Object.keys(runtime.chainEnabled).filter((k) => k !== "base_sepolia").length,
    feePercent: runtime.baseFeeBps / 100,
    promoZeroFee: runtime.promoZeroFee,
    telegramConfigured: Boolean(runtime.telegramBotToken),
    emailConfigured: Boolean(runtime.resendApiKey),
    openInvoices: Number(counts?.open_invoices ?? 0),
    paidToday: Number(counts?.paid_today ?? 0),
    feeBalancesDue: balancesDue,
  };

  const adminNav: Array<{ href: string; label: string; icon: LucideIcon }> = [
    {
      href: "/admin",
      label: "Master Control Center",
      icon: LayoutDashboard,
    },
    {
      href: "/admin/merchants",
      label: "Merchants",
      icon: Users,
    },
    {
      href: "/admin/analytics",
      label: "Visitor Analytics",
      icon: ChartLine,
    },
    {
      href: "/admin/blog",
      label: "Standalone Blog CMS",
      icon: FileText,
    },
    {
      href: "/status",
      label: "Public Network Status",
      icon: Activity,
    },
  ];

  return (
    <>
      <JsonLd />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
        <div data-tour="admin-header" className="p-5 rounded-2xl bg-carbon-900 border border-amber-500/35 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <PayvifyLogo variant="mark" size="md" />
            <h1 className="sr-only">Payvify Master Control Center</h1>
            <MasterControlCenterButton status={controlStatus} operator={auth.user.username} />
          </div>

          <nav
            aria-label="Super Admin Quick Links"
            className="flex flex-wrap items-center gap-2"
          >
            {adminNav.map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 border border-slate-800 hover:border-amber-500/40 text-slate-200 transition-colors"
                >
                  <Icon className="w-3.5 h-3.5 text-amber-400" />
                  {item.label}
                </Link>
              );
            })}
            <GuidedTour area="admin" initiallyDismissed={isTourDismissed(auth.user.guided_tour_state, "admin")} />
          </nav>
        </div>

        {children}
      </div>
    </>
  );
}
