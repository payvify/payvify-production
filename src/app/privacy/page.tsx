import React from "react";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSystemSetting } from "@/lib/db";
import { getLegalBundle } from "@/lib/legal";
import { buildPageMetadata } from "@/lib/schema";
import { JsonLd } from "@/components/JsonLd";
import { LegalDocumentLayout } from "@/components/LegalDocumentLayout";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const bundle = getLegalBundle(locale);

  return buildPageMetadata({
    title: bundle.privacy.metaTitle,
    description: bundle.privacy.metaDescription,
    path: "/privacy",
    keywords: [
      "Payvify GDPR privacy policy",
      "non-custodial crypto privacy",
      "AES-256-GCM data minimization",
    ],
  });
}

export default async function PrivacyPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const bundle = getLegalBundle(locale);
  const privacyVersion = await getSystemSetting("privacy_version", "1.0");

  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: bundle.privacy.title,
          description: bundle.privacy.metaDescription,
          path: "/privacy",
        }}
        breadcrumbs={[
          { name: bundle.ui.homeBreadcrumb, path: "/" },
          { name: bundle.privacy.title, path: "/privacy" },
        ]}
      />
      <LegalDocumentLayout
        ui={bundle.ui}
        document={bundle.privacy}
        policyVersion={privacyVersion}
        activePath="/privacy"
        showCookieTrigger
      />
    </>
  );
}
