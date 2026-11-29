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
import { listCustomerRailOptions, serializeInvoicePublic } from "@/lib/invoices";
import { isRailLocked } from "@/lib/invoice-rail";
import { RailSelector } from "@/components/RailSelector";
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

  // The merchant left the network and coin to the customer, who has not chosen yet.
  if (!isRailLocked(invoice)) {
    const options =
      invoice.status === "pending" ? await listCustomerRailOptions(invoice) : [];
    return (
      <>
        <JsonLd />
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 space-y-5">
          <AdSlotBanner slotKey="checkout_top" />
          <RailSelector
            invoice={{
              invoice_id: invoice.id,
              order_id: invoice.order_id,
              description: invoice.description ?? null,
              merchant_name: merchant?.name || "Merchant",
              status: invoice.status,
              base_amount: Number(invoice.base_amount),
              amount_currency: invoice.amount_currency === "EUR" ? "EUR" : "USD",
              requested_amount:
                invoice.requested_amount === null || invoice.requested_amount === undefined
                  ? null
                  : Number(invoice.requested_amount),
              allow_open_amount: Number(invoice.allow_open_amount) === 1,
              expires_at: invoice.expires_at,
            }}
            options={options}
          />
          <AdSlotBanner slotKey="checkout_bottom" />
        </div>
      </>
    );
  }

  const initialData: CheckoutInvoiceData = await serializeInvoicePublic(
    invoice,
    merchant?.name || "Merchant"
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
