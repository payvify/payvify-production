import React from "react";
import { DashboardNav } from "@/components/dashboard/DashboardNav";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { isTourDismissed } from "@/lib/tour-state";

/**
 * Shared frame of every merchant page. Access is checked by each page
 * (getMerchantContext / getAuthenticatedUser), never here: a layout is not
 * re-run on client navigation, so it cannot be the access check. The signed-in
 * user is read only to know whether the guided tour was dismissed.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  let tourDismissed: boolean | null = null;
  try {
    const auth = await getAuthenticatedUser();
    if (auth) tourDismissed = isTourDismissed(auth.user.guided_tour_state, "dashboard");
  } catch {
    // The page itself reports a database problem; the nav just leaves the guide out.
  }

  return (
    <>
      <a
        href="#dashboard-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-20 focus:left-4 focus:z-50 focus:px-4 focus:py-2 focus:rounded-lg focus:bg-emerald-500 focus:text-slate-950 focus:text-xs focus:font-bold"
      >
        Skip to content
      </a>
      <DashboardNav tourDismissed={tourDismissed} />
      <div id="dashboard-content" tabIndex={-1} className="focus:outline-none">
        {children}
      </div>
    </>
  );
}
