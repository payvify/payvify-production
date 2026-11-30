import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getUnlockedSuperAdmin } from "@/lib/admin-guard";
import type { MerchantDetail, SearchParamsRecord } from "@/lib/admin-merchant-detail";
import { loadMerchantDetail } from "../_lib/detail-data";
import { AdminActionProvider } from "@/components/admin-merchants/AdminActionProvider";
import { MerchantHeader, MerchantSectionNav } from "@/components/admin-merchants/detail/MerchantHeader";
import { OverviewSection, RevenueSection } from "@/components/admin-merchants/detail/OverviewSections";
import { StoresSection } from "@/components/admin-merchants/detail/StoresSection";
import { FeeLedgerSection, InvoicesSection } from "@/components/admin-merchants/detail/LedgerSections";
import { SecuritySection, WebhooksSection } from "@/components/admin-merchants/detail/ActivitySections";
import {
  AdminHistorySection,
  AffiliatesSection,
  AmlSection,
  ContactSection,
  NotesSection,
  TelegramSection,
} from "@/components/admin-merchants/detail/RelationsSections";

export const dynamic = "force-dynamic";

// A fixed title: the account is loaded only after the access check below.
export const metadata: Metadata = {
  title: "Merchant Detail",
  robots: { index: false, follow: false },
};

export default async function MerchantDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<SearchParamsRecord>;
}) {
  // Must run before any data is loaded; the layout alone does not protect this page.
  const admin = await getUnlockedSuperAdmin();
  if (!admin) return null;

  const [{ userId }, sp] = await Promise.all([params, searchParams]);

  // A failed read shows a notice instead of an error page.
  let detail: MerchantDetail | null = null;
  let failed = false;
  try {
    detail = await loadMerchantDetail(userId, { invoiceParams: sp });
  } catch (err) {
    failed = true;
    console.error("[Payvify Admin] Merchant detail failed:", err instanceof Error ? err.message : err);
  }
  if (failed) {
    return (
      <p role="status" className="p-4 rounded-xl border border-rose-500/40 bg-rose-950/40 text-xs text-rose-200">
        This account could not be loaded just now. Reload the page to try again.
      </p>
    );
  }
  if (!detail) notFound();

  const isSelf = detail.account.id === admin.user.id;
  const counts: Partial<Record<string, number>> = {
    "section-stores": detail.stores.length,
    "section-invoices": detail.invoices.total,
    "section-fee-ledger": detail.feeLedger.totalEntries,
    "section-webhooks": detail.webhooks.attempts,
    "section-contact": detail.contact.messages.length,
    "section-aml": detail.aml.events.length,
    "section-notes": detail.notes.length,
  };

  return (
    <AdminActionProvider>
      <div className="space-y-6 min-w-0">
        <MerchantHeader detail={detail} isSelf={isSelf} />
        <MerchantSectionNav counts={counts} />
        {detail.sectionErrors.length > 0 ? (
          <p role="status" className="p-3 rounded-xl border border-amber-500/40 bg-amber-950/30 text-xs text-amber-200">
            Some parts of this page could not be loaded ({detail.sectionErrors.join(", ")}). Everything shown is
            current; reload to try the rest again.
          </p>
        ) : null}
        <OverviewSection detail={detail} />
        <RevenueSection detail={detail} />
        <StoresSection detail={detail} />
        <InvoicesSection detail={detail} />
        <FeeLedgerSection detail={detail} />
        <WebhooksSection detail={detail} />
        <SecuritySection detail={detail} />
        <AffiliatesSection detail={detail} />
        <TelegramSection detail={detail} />
        <ContactSection detail={detail} />
        <AmlSection detail={detail} />
        <AdminHistorySection detail={detail} />
        <NotesSection detail={detail} />
        <p className="text-[11px] text-slate-500">
          Read at {detail.generatedAt.slice(0, 16).replace("T", " ")} UTC. Nothing on this page changes the account
          until you confirm an action.
        </p>
      </div>
    </AdminActionProvider>
  );
}
