import React from "react";
import Link from "next/link";
import { DashboardPageFrame, DashboardPageHeader } from "@/components/dashboard/DashboardPageHeader";

/** Shown for an unknown invoice id and for an invoice of another account alike. */
export default function PaymentNotFound() {
  return (
    <DashboardPageFrame>
      <DashboardPageHeader
        title="Payment not found"
        description="There is no invoice with this ID in your stores. Check the link, or find the payment by its order ID, transaction hash or payer wallet."
      />
      <div className="flex flex-wrap gap-2">
        <Link
          href="/dashboard/payments"
          className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          Search payments
        </Link>
        <Link
          href="/dashboard"
          className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-semibold bg-carbon-900 border border-slate-700 text-slate-200 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          Dashboard home
        </Link>
      </div>
    </DashboardPageFrame>
  );
}
