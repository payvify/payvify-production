import React from "react";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSystemSetting } from "@/lib/db";
import { getSettingsLegalBundle } from "@/lib/legal/server";
import { buildPageMetadata } from "@/lib/schema";
import { JsonLd } from "@/components/JsonLd";
import { LegalDocumentLayout } from "@/components/LegalDocumentLayout";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const bundle = await getSettingsLegalBundle(locale);

  return buildPageMetadata({
    title: bundle.terms.metaTitle,
    description: bundle.terms.metaDescription,
    path: "/terms",
    keywords: [
      "Payvify terms of service",
      "non-custodial software agreement",
      "smart contract payment router terms",
    ],
  });
}

export default async function TermsPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  // The terms state the platform fee set in the super admin.
  const bundle = await getSettingsLegalBundle(locale);
  const termsVersion = await getSystemSetting("terms_version", "1.0");

  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: bundle.terms.title,
          description: bundle.terms.metaDescription,
          path: "/terms",
        }}
        breadcrumbs={[
          { name: bundle.ui.homeBreadcrumb, path: "/" },
          { name: bundle.terms.title, path: "/terms" },
        ]}
      />
      <LegalDocumentLayout
        ui={bundle.ui}
        document={bundle.terms}
        policyVersion={termsVersion}
        activePath="/terms"
      />
    </>
  );
}
