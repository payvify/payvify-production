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
    title: bundle.cookies.metaTitle,
    description: bundle.cookies.metaDescription,
    path: "/cookies",
    keywords: [
      "Payvify cookie policy",
      "ePrivacy storage inventory",
      "NEXT_LOCALE cookie",
      "GDPR consent management",
    ],
  });
}

export default async function CookiesPolicyPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const bundle = getLegalBundle(locale);
  const cookieVersion = await getSystemSetting("cookie_policy_version", "1.0");

  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: bundle.cookies.title,
          description: bundle.cookies.metaDescription,
          path: "/cookies",
        }}
        breadcrumbs={[
          { name: bundle.ui.homeBreadcrumb, path: "/" },
          { name: bundle.cookies.title, path: "/cookies" },
        ]}
      />
      <LegalDocumentLayout
        ui={bundle.ui}
        document={bundle.cookies}
        policyVersion={cookieVersion}
        activePath="/cookies"
        showCookieTrigger
      />
    </>
  );
}
