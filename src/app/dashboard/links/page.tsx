import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { Clock, FileText, Link2, UserCheck } from "lucide-react";
import { getMerchantContext } from "@/lib/merchant-scope";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import {
  DashboardPageFrame,
  DashboardPageHeader,
} from "@/components/dashboard/DashboardPageHeader";
import { PaymentLinkBuilder } from "@/components/dashboard/links/PaymentLinkBuilder";
import { ShareLinkPanel } from "@/components/dashboard/links/ShareLinkPanel";
import { InvoiceLinkGenerator } from "@/components/dashboard/links/InvoiceLinkGenerator";
import {
  INVOICE_LINK_SUBMIT_LABEL,
  formatMinutes,
} from "@/components/dashboard/links/link-format";
import { listStoreRails, type StoreRail } from "./store-rails";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Payment links",
  robots: { index: false, follow: false },
};

function SectionCard({
  id,
  tour,
  icon,
  title,
  description,
  children,
}: {
  id: string;
  tour: string;
  icon: React.ReactNode;
  title: string;
  description: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section
      data-tour={tour}
      aria-labelledby={id}
      className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
    >
      <div className="flex flex-wrap items-start gap-3 pb-4 border-b border-slate-800">
        <span className="mt-0.5 text-emerald-400" aria-hidden="true">
          {icon}
        </span>
        <div className="min-w-0 flex-1 space-y-1">
          <h2 id={id} className="text-base font-bold text-white">
            {title}
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed max-w-3xl">{description}</p>
        </div>
      </div>
      {children}
    </section>
  );
}

export default async function PaymentLinksPage() {
  const ctx = await getMerchantContext();
  if (!ctx) redirect("/login");

  const runtime = await getRuntimeConfig();
  const primaryStore = ctx.stores[0];
  let rails: StoreRail[] = [];
  if (primaryStore) {
    try {
      rails = await listStoreRails(primaryStore, ctx.auth.user.id);
    } catch {
      rails = [];
    }
  }

  const cookieStore = await cookies();
  const dict = await getSettingsDictionary(resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value));
  const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/+$/, "");
  const username = ctx.auth.user.username;
  const profileUrl = `${appBaseUrl}/@${encodeURIComponent(username)}`;
  const windowText = formatMinutes(runtime.invoiceExpiryMinutes);

  return (
    <DashboardPageFrame>
      <DashboardPageHeader
        title="Payment links"
        description={
          <>
            Links to your public payment page with the amount, note and coin filled in. They never
            expire and can be paid any number of times, so they work as pay buttons on your website,
            in your social bio or in an email. Every payment shows up under{" "}
            <Link href="/dashboard/payments" className="text-emerald-300 font-semibold hover:underline">
              Payments
            </Link>
            .
          </>
        }
      />

      <SectionCard
        id="links-builder-title"
        tour="links-builder"
        icon={<Link2 className="w-5 h-5" />}
        title="Create payment link"
        description={
          primaryStore ? (
            <>
              Payments go straight to the wallets of your store &ldquo;{primaryStore.name}&rdquo;.
              Leave &ldquo;Let the customer change the amount&rdquo; off to sign the amount, note
              and coin into the link: your payment page then shows them as set by you. Anyone can
              still pay your page without the link, so check the amount of each payment in{" "}
              <Link href="/dashboard/payments" className="text-emerald-300 font-semibold hover:underline">
                Payments
              </Link>
              .
            </>
          ) : (
            "Create a store first: payment links are paid into your first store."
          )
        }
      >
        <PaymentLinkBuilder
          username={username}
          storeName={primaryStore ? primaryStore.name : null}
          rails={rails.map((rail) => ({
            key: rail.key,
            network: rail.network,
            label: rail.label,
            available: rail.available,
            reason: rail.reason,
          }))}
        />
      </SectionCard>

      <SectionCard
        id="links-profile-title"
        tour="links-profile"
        icon={<UserCheck className="w-5 h-5" />}
        title="Your public payment page"
        description="The page every payment link opens. Without any amount in the link, anyone can pay you any amount in any coin your store accepts. It never expires."
      >
        <ShareLinkPanel
          url={profileUrl}
          qrFileName={`payvify-${username}.png`}
          openLabel="Open your page"
          qrAlt={`QR code of the payment page of @${username}`}
        />
        <p className="text-[11px] text-slate-400">
          Change the text on the page (your bio) on the{" "}
          <Link href="/dashboard?tab=freelancer" className="text-emerald-300 font-semibold hover:underline">
            dashboard home
          </Link>
          , Freelancer mode.
        </p>
      </SectionCard>

      <SectionCard
        id="links-invoice-title"
        tour="links-invoice"
        icon={<FileText className="w-5 h-5" />}
        title="One-off invoice links"
        description={
          <>
            One invoice for one payment, with a deadline. A fixed-amount invoice link expires{" "}
            <strong className="text-amber-200">{windowText}</strong> after you create it (the
            payment window set by Payvify); an open-amount one stays open for 30 days. Use a payment
            link above when the link must keep working.
          </>
        }
      >
        <InvoiceLinkGenerator
          dict={dict}
          stores={ctx.stores.map((store) => ({
            id: store.id,
            name: store.name,
            solana_payout_address: store.solana_payout_address,
            bitcoin_payout_address: store.bitcoin_payout_address,
            litecoin_payout_address: store.litecoin_payout_address,
            dogecoin_payout_address: store.dogecoin_payout_address,
            tron_payout_address: store.tron_payout_address,
          }))}
          successUrl={profileUrl}
          invoiceExpiryMinutes={runtime.invoiceExpiryMinutes}
          activeFeePercent={runtime.effectiveFeePercent}
          walletSettingsHref="/dashboard"
          submitLabel={INVOICE_LINK_SUBMIT_LABEL}
        />
      </SectionCard>

      <section
        aria-labelledby="links-compare-title"
        className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
      >
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          <h2 id="links-compare-title" className="text-base font-bold text-white">
            Which link should I send?
          </h2>
        </div>
        <div className="table-wrapper" tabIndex={0} role="region" aria-labelledby="links-compare-title">
          <table className="responsive-stack">
            <thead>
              <tr>
                <th scope="col">&nbsp;</th>
                <th scope="col">Payment link</th>
                <th scope="col">Invoice link</th>
              </tr>
            </thead>
            <tbody className="text-xs">
              <tr>
                <th scope="row">Expires</th>
                <td data-label="Payment link">Never</td>
                <td data-label="Invoice link">
                  Fixed amount: {windowText} after it is created. Open amount: after 30 days.
                </td>
              </tr>
              <tr>
                <th scope="row">Payments</th>
                <td data-label="Payment link">As many as you like; each one is its own invoice</td>
                <td data-label="Invoice link">One</td>
              </tr>
              <tr>
                <th scope="row">Amount</th>
                <td data-label="Payment link">
                  Set and signed by you, or changeable by the customer. Either way, check what was
                  paid.
                </td>
                <td data-label="Invoice link">Fixed, or entered once by the customer</td>
              </tr>
              <tr>
                <th scope="row">Best for</th>
                <td data-label="Payment link">Pay buttons on a website, social bios, the same price again and again</td>
                <td data-label="Invoice link">One bill for one client, with a deadline</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="text-[11px] text-slate-400">
          Shops with a cart should use a plugin instead, so orders update by themselves:{" "}
          <Link href="/dashboard/integrations" className="text-emerald-300 font-semibold hover:underline">
            Integrations
          </Link>
          .
        </p>
      </section>
    </DashboardPageFrame>
  );
}
