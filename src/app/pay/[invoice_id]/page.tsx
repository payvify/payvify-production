import React from "react";
import { notFound } from "next/navigation";
import { cookies } from "next/headers";
import {
  expireOverdueInvoices,
  queryOne,
  type InvoiceRow,
  type MerchantRow,
  type AdSlotRow,
} from "@/lib/db";
import { serializeInvoicePublic } from "@/lib/invoices";
import { LOCALE_COOKIE_NAME, resolveLocale, getDictionary } from "@/i18n";
import {
  CheckoutClient,
  type CheckoutInvoiceData,
} from "@/components/CheckoutClient";
import { AdSlotBanner } from "@/components/AdSlotBanner";
import { JsonLd } from "@/components/JsonLd";

export const dynamic = "force-dynamic";

export default async function HostedCheckoutPage({
  params,
}: {
  params: Promise<{ invoice_id: string }>;
}) {
  const { invoice_id } = await params;
  await expireOverdueInvoices();

  const invoice = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoice_id]
  );

  if (!invoice) {
    notFound();
  }

  const merchant = await queryOne<Pick<MerchantRow, "name">>(
    "SELECT name FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );

  const verifyingSlot = await queryOne<AdSlotRow>(
    "SELECT * FROM ad_slots WHERE slot_key = 'checkout_verifying'"
  );

  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = getDictionary(locale);

  const initialData: CheckoutInvoiceData = await serializeInvoicePublic(
    invoice,
    merchant?.name || "Verified Merchant"
  );

  return (
    <>
      <JsonLd />
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 space-y-5">
        <AdSlotBanner slotKey="checkout_top" />

        <CheckoutClient
          initialInvoice={initialData}
          dict={dict}
          verifyingAdHtml={
            verifyingSlot && Number(verifyingSlot.is_enabled) === 1
              ? verifyingSlot.html_code
              : null
          }
          verifyingAdRequiresConsent={
            Number(verifyingSlot?.requires_consent ?? 0) === 1
          }
        />

        <AdSlotBanner slotKey="checkout_bottom" />
      </div>
    </>
  );
}
