import React from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import { AFFILIATE_REF_COOKIE, normalizeReferralCode } from "@/lib/affiliates";
import { buildPageMetadata } from "@/lib/schema";
import { JsonLd } from "@/components/JsonLd";
import { RegisterFormClient } from "@/components/RegisterFormClient";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title: "Create Non-Custodial Merchant Account",
    description:
      "Deploy a non-custodial Payvify merchant account in 60 seconds to accept USDC, USDT, SOL, and BTC across Base, Solana, Bitcoin, Polygon, Arbitrum, and BNB Chain.",
    path: "/register",
  });
}

export default async function RegisterPage({
  searchParams,
}: {
  searchParams: Promise<{ ref?: string }>;
}) {
  const sp = await searchParams;
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);
  const initialRef = normalizeReferralCode(
    sp?.ref || cookieStore.get(AFFILIATE_REF_COOKIE)?.value || ""
  );

  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: "Create Non-Custodial Payvify Merchant Account",
          description:
            "Register a self-custodial multi-chain merchant account in 60 seconds with zero custody lockups.",
          path: "/register",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Register", path: "/register" },
        ]}
      />
      <div className="max-w-xl mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <RegisterFormClient dict={dict} initialReferralCode={initialRef} />
      </div>
    </>
  );
}
