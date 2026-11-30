import React from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import { BookOpen, ArrowRight, Calculator } from "lucide-react";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { renderSettingsDictionary } from "@/i18n/server";
import { GLOSSARY_TERMS } from "@/lib/glossary-data";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText, applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { JsonLd } from "@/components/JsonLd";
import { GlossaryClient } from "@/components/GlossaryClient";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "Crypto Payments & Non-Custodial Web3 Glossary (25 A-Z Definitions)",
    description:
      "Authoritative A-Z glossary of 25 non-custodial crypto payment terms: Atomic Split Settlement, Stablecoins, USDC/USDT/EURC, EVM Addresses, Layer-2 Rollups, HMAC-SHA256 Webhooks, and Multi-RPC Failover.",
    path: "/glossary",
    keywords: [
      "crypto payment glossary",
      "non-custodial payment definitions",
      "atomic split settlement meaning",
      "USDC Layer-2 glossary",
      "Web3 merchant terminology",
    ],
  });
}

export default async function GlossaryPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  // The fee and the merchant's share in the definitions are the ones set in
  // the super admin.
  const settingsText = await getSettingsTextValues();
  const dict = renderSettingsDictionary(locale, settingsText);
  const terms = applySettingsTextDeep(GLOSSARY_TERMS, settingsText);

  return (
    <>
      <JsonLd
        settingsText={settingsText}
        webPage={{
          type: "WebPage",
          name: "Payvify Non-Custodial Crypto Payments Glossary (A-Z)",
          description:
            "25 concise, technically verified definitions spanning Beginner stablecoin concepts to Expert Solidity routing and cryptographic webhook security.",
          path: "/glossary",
        }}
        definedTermSet={{
          name: "Payvify Non-Custodial Crypto Payments Glossary",
          description:
            "Structured knowledge graph of 25 essential Web3 payment, stablecoin, smart contract routing, and cryptographic security definitions.",
          path: "/glossary",
          terms: terms.map((t) => ({
            term: t.term,
            slug: t.slug,
            definition: t.definition,
            level: t.difficulty,
          })),
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Crypto Payments Glossary", path: "/glossary" },
        ]}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-10">
        <header className="max-w-3xl space-y-4">
          <div className="eyebrow-pill">
            <BookOpen className="w-3.5 h-3.5 text-emerald-400" />
            <span>{dict.glossary.badge}</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            {dict.glossary.heading}
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {dict.glossary.subheading}
          </p>
        </header>

        <GlossaryClient terms={terms} dict={dict} />

        {/* Bottom Internal CTA */}
        <section className="p-7 rounded-3xl surface-bento flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-white">
              Put Non-Custodial Settlement Into Production
            </h2>
            <p className="text-xs text-slate-300 max-w-xl leading-relaxed">
              {applySettingsText(
                "Model your monthly savings with our interactive {{fee_percent}} comparator or deploy a free merchant account in 30 seconds.",
                settingsText
              )}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              href="/#fee-calculator-heading"
              className="btn-secondary-fintech !min-h-0 px-4 py-2.5 rounded-xl text-xs"
            >
              <Calculator className="w-3.5 h-3.5 text-emerald-400" />
              <span>Fee Comparator</span>
            </Link>
            <Link
              href="/register"
              className="btn-primary-fintech !min-h-0 px-4 py-2.5 rounded-xl text-xs"
            >
              <span>Create Free Account</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </section>
      </div>
    </>
  );
}
