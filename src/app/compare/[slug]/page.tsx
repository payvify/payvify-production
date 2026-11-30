import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  Scale,
  CheckCircle2,
  ArrowRight,
  Info,
} from "lucide-react";
import {
  COMPARE_PAGES_DATA,
  COMPARE_PAGES_LIST,
  type ComparisonPageEntry,
} from "@/lib/commercial/compare-data";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText, applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { JsonLd } from "@/components/JsonLd";
import { FaqAccordion } from "@/components/FaqAccordion";
import { RevealOnScroll } from "@/components/RevealOnScroll";

export const dynamicParams = false;

/**
 * Rendered on each request: the page passes its text through the super admin
 * settings, read from the database, which a build never touches.
 */
export const dynamic = "force-dynamic";

export function generateStaticParams() {
  return COMPARE_PAGES_LIST.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const entry = COMPARE_PAGES_DATA[slug as ComparisonPageEntry["slug"]];
  if (!entry) {
    return buildPageMetadata({
      title: "Comparison Not Found | Payvify",
      description: "Requested payment architecture comparison was not found.",
      path: `/compare/${slug}`,
    });
  }

  const settingsText = await getSettingsTextValues();
  return buildPageMetadata({
    title: applySettingsText(entry.metaTitle, settingsText),
    description: applySettingsText(entry.metaDescription, settingsText),
    path: `/compare/${entry.slug}`,
    keywords: [
      entry.slug.replace(/-/g, " "),
      "crypto payment gateway comparison",
      "non-custodial vs custodial gateway",
      "stablecoin fees vs credit cards",
    ],
  });
}

/**
 * Settings tokens in the text ({{fee_percent}}, {{rail_count}}, ...; see
 * settings-text.ts) are replaced here with the values set in the super
 * admin, in the page and in its structured data.
 */
export default async function ComparePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const rawEntry = COMPARE_PAGES_DATA[slug as ComparisonPageEntry["slug"]];
  if (!rawEntry) {
    notFound();
  }
  const settingsText = await getSettingsTextValues();
  const entry = applySettingsTextDeep(rawEntry, settingsText);

  return (
    <>
      <JsonLd
        settingsText={settingsText}
        webPage={{
          type: "WebPage",
          name: entry.heroTitle,
          description: entry.metaDescription,
          path: `/compare/${entry.slug}`,
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: entry.heroTitle, path: `/compare/${entry.slug}` },
        ]}
        faqs={entry.faqs}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-14">
        <header className="space-y-5 max-w-3xl">
          <div className="eyebrow-pill">
            <Scale className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{entry.badge}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.14]">
            {entry.heroTitle}
          </h1>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {entry.heroSubtitle}
          </p>
        </header>

        {/* Full 12-13 Criteria Responsive Comparison Matrix */}
        <section className="space-y-4">
          <h2 id="compare-matrix-heading" className="text-2xl font-bold text-white">
            Side-by-Side Technical &amp; Financial Matrix ({entry.rows.length} Criteria)
          </h2>

          <div
            tabIndex={0}
            role="region"
            aria-labelledby="compare-matrix-heading"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Evaluation Criterion</th>
                  <th>{entry.columnALabel}</th>
                  <th>{entry.columnBLabel}</th>
                </tr>
              </thead>
              <tbody>
                {entry.rows.map((row) => (
                  <tr key={row.criterion}>
                    <th scope="row" className="text-xs sm:text-sm">
                      {row.criterion}
                    </th>
                    <td
                      data-label={entry.columnALabel}
                      className={`text-xs ${
                        row.advantage === "payvify"
                          ? "text-emerald-200 font-semibold"
                          : "text-slate-300"
                      }`}
                    >
                      {row.optionAValue}
                    </td>
                    <td
                      data-label={entry.columnBLabel}
                      className={`text-xs ${
                        row.advantage === "alternative"
                          ? "text-sky-200 font-semibold"
                          : "text-slate-400"
                      }`}
                    >
                      {row.optionBValue}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Honest "When to Choose Which" E-E-A-T / YMYL Guidance */}
        <RevealOnScroll as="section" className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-6 rounded-2xl bg-emerald-950/20 border border-emerald-500/35 space-y-4">
            <h2 className="text-lg font-bold text-white">
              {entry.whenToChoosePayvify.heading}
            </h2>
            <ul className="space-y-2.5 text-xs sm:text-sm text-slate-200">
              {entry.whenToChoosePayvify.points.map((pt) => (
                <li key={pt} className="flex items-start gap-2.5">
                  <CheckCircle2
                    className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
            <h2 className="text-lg font-bold text-white">
              {entry.whenToChooseAlternative.heading}
            </h2>
            <ul className="space-y-2.5 text-xs sm:text-sm text-slate-300">
              {entry.whenToChooseAlternative.points.map((pt) => (
                <li key={pt} className="flex items-start gap-2.5">
                  <Info
                    className="w-4 h-4 text-sky-400 shrink-0 mt-0.5"
                    aria-hidden="true"
                  />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>
        </RevealOnScroll>

        {/* CTA + Cross-Compare Switcher */}
        <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-base font-bold text-white">
              {applySettingsText("Try Non-Custodial {{fee_percent}} Settlement With a $1 Payment", settingsText)}
            </h2>
            <p className="text-xs text-slate-400">
              Pay yourself a $1 invoice in USDC on Base or Solana, where the network fee is under a cent, then share your first payment link.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Link
              href="/register"
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
            >
              <span>Create Merchant Account</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <Link
              href="/no-kyc-compliance"
              className="px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-950 border border-slate-800 text-slate-200 hover:border-slate-600"
            >
              No-KYC &amp; AML Details
            </Link>
          </div>
        </section>

        <section className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400 font-medium mr-1">
            More Architecture Comparisons:
          </span>
          {COMPARE_PAGES_LIST.map((other) => (
            <Link
              key={other.slug}
              href={`/compare/${other.slug}`}
              aria-current={other.slug === entry.slug ? "page" : undefined}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors ${
                other.slug === entry.slug
                  ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                  : "bg-carbon-900 border-slate-800 text-slate-300 hover:text-white"
              }`}
            >
              {other.columnALabel.split(" ")[0]} vs. {other.columnBLabel.split(" ")[0]}
            </Link>
          ))}
        </section>

        <FaqAccordion
          title="Gateway Architecture Comparison FAQs"
          items={entry.faqs}
        />
      </div>
    </>
  );
}
