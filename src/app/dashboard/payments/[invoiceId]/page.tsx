import React from "react";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { expireOverdueInvoices } from "@/lib/db";
import { getMerchantContext } from "@/lib/merchant-scope";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { isPlausibleInvoiceId, loadInvoiceDetail } from "@/lib/merchant-analytics";
import { PaymentDetailView, isKnownNetwork } from "@/components/dashboard/payments/PaymentDetailView";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Payment details",
  robots: { index: false, follow: false },
};

/**
 * /dashboard/payments/<invoice id>: a 404 unless the invoice belongs to one of
 * the signed-in merchant's stores (an unknown id and another account's invoice
 * look the same). No loading boundary sits above this route, so the 404 is a
 * real HTTP 404.
 */
export default async function PaymentDetailPage({ params }: { params: Promise<{ invoiceId: string }> }) {
  const ctx = await getMerchantContext();
  if (!ctx) redirect("/login");

  const { invoiceId } = await params;
  const id = (invoiceId || "").trim();
  if (!isPlausibleInvoiceId(id)) notFound();

  await expireOverdueInvoices();
  const detail = await loadInvoiceDetail(ctx.storeIds, id);
  if (!detail) notFound();

  const runtime = await getRuntimeConfig();
  const network = isKnownNetwork(detail.invoice.network) ? detail.invoice.network : null;
  const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/$/, "");

  return (
    <PaymentDetailView
      detail={detail}
      confirmationsRequired={network ? runtime.confirmationsRequired[network] ?? null : null}
      platformFeePercent={runtime.effectiveFeePercent}
      appBaseUrl={appBaseUrl}
    />
  );
}
