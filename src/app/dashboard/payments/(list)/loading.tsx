import React from "react";
import { DashboardPageFrame } from "@/components/dashboard/DashboardPageHeader";

/**
 * Shown at once while the payments list is rendered on the server (a new
 * filter or page). It sits in the (list) route group on purpose: a loading
 * boundary above the detail page would stream its 404 with status 200.
 */
export default function PaymentsLoading() {
  return (
    <DashboardPageFrame>
      <div role="status" aria-live="polite" className="space-y-6 animate-pulse">
        <span className="sr-only">Loading payments</span>
        <div className="space-y-2 pb-5 border-b border-white/[0.08]">
          <div className="h-8 w-48 rounded-lg bg-carbon-800" />
          <div className="h-4 w-full max-w-xl rounded bg-carbon-850" />
        </div>
        <div className="h-40 rounded-2xl bg-carbon-900 border border-slate-800" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-carbon-900 border border-slate-800" />
          ))}
        </div>
        <div className="h-72 rounded-2xl bg-carbon-900 border border-slate-800" />
      </div>
    </DashboardPageFrame>
  );
}
