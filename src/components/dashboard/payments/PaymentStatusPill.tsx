import React from "react";
import { INVOICE_STATUS_META, isInvoiceStatus } from "@/lib/merchant-analytics";

const SIZE_CLASS = {
  sm: "px-2.5 py-0.5 text-[11px]",
  md: "px-3 py-1 text-xs",
} as const;

/**
 * Invoice status: pending amber, confirming sky, paid emerald, expired slate.
 * Server component (it reads merchant-analytics, which imports the database
 * module): use it from server components only.
 */
export function PaymentStatusPill({ status, size = "sm" }: { status: string; size?: keyof typeof SIZE_CLASS }) {
  const meta = isInvoiceStatus(status)
    ? INVOICE_STATUS_META[status]
    : { label: status || "Unknown", className: "bg-slate-500/15 border-slate-500/40 text-slate-300" };
  return (
    <span
      className={`inline-flex items-center rounded-full border font-semibold whitespace-nowrap ${SIZE_CLASS[size]} ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}
