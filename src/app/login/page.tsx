import React from "react";
import type { Metadata } from "next";
import { cookies } from "next/headers";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import { buildPageMetadata } from "@/lib/schema";
import { JsonLd } from "@/components/JsonLd";
import { LoginFormClient } from "@/components/LoginFormClient";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title: "Sign In to Merchant Console",
    description:
      "Authenticate to your Payvify Merchant Console using your username, password, and 256-bit Personal Access API Key.",
    path: "/login",
    noindex: true,
  });
}

export default async function LoginPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: "Sign In to Payvify Merchant Console",
          description:
            "Triple-credential authentication gateway for non-custodial Payvify merchant accounts.",
          path: "/login",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Sign In", path: "/login" },
        ]}
      />
      <div className="max-w-lg mx-auto px-4 sm:px-6 py-12 sm:py-16">
        <LoginFormClient dict={dict} />
      </div>
    </>
  );
}
