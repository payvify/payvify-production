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
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import { applySettingsText } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import {
  CheckoutClient,
  type CheckoutInvoiceData,
} from "@/components/CheckoutClient";
import { AdSlotBanner } from "@/components/AdSlotBanner";
import { getWhiteLabelStatus } from "@/lib/whitelabel";
import { CheckoutBrandHeader, type CheckoutBranding } from "@/components/CheckoutBrandHeader";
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

  const merchant = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );
  // A white-label store's own branding replaces Payvify's (whitelabel.ts);
  // its customers see no Payvify name, logo, link or ad.
  const whiteLabel = merchant ? await getWhiteLabelStatus(merchant) : null;
  const branding: CheckoutBranding | null =
    merchant && whiteLabel?.active
      ? {
          brandName: whiteLabel.brandName || merchant.name,
          logoUrl: whiteLabel.logoUrl,
          accentColor: whiteLabel.accentColor,
          supportEmail: whiteLabel.supportEmail,
        }
      : null;

  const verifyingSlot = await queryOne<AdSlotRow>(
    "SELECT * FROM ad_slots WHERE slot_key = 'checkout_verifying'"
  );

  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

  // The merchant left the network and coin to the customer, who has not chosen yet.
  if (!isRailLocked(invoice)) {
    const options =
      invoice.status === "pending" ? await listCustomerRailOptions(invoice) : [];
    return (
      <>
        {!branding && <JsonLd />}
        <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 space-y-5">
          {!branding && <AdSlotBanner slotKey="checkout_top" />}
          {branding && <CheckoutBrandHeader branding={branding} />}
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
          {!branding && <AdSlotBanner slotKey="checkout_bottom" />}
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
      {!branding && <JsonLd />}
      <div className="max-w-2xl mx-auto px-4 sm:px-6 py-10 space-y-5">
        {!branding && <AdSlotBanner slotKey="checkout_top" />}

        <CheckoutClient
          initialInvoice={initialData}
          dict={dict}
          branding={branding}
          verifyingAdHtml={
            // Replaced here, so a settings token the admin wrote in the slot
            // never travels raw in the page data.
            !branding && verifyingSlot && Number(verifyingSlot.is_enabled) === 1
              ? applySettingsText(verifyingSlot.html_code, await getSettingsTextValues())
              : null
          }
          verifyingAdRequiresConsent={
            Number(verifyingSlot?.requires_consent ?? 0) === 1
          }
        />

        {!branding && <AdSlotBanner slotKey="checkout_bottom" />}
      </div>
    </>
  );
}
