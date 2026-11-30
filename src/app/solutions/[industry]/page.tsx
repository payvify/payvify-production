import React from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  Briefcase,
  CheckCircle2,
  XCircle,
  ArrowRight,
  ShieldCheck,
} from "lucide-react";
import {
  SOLUTIONS_INDUSTRY_DATA,
  SOLUTIONS_INDUSTRY_LIST,
  savingsAtFee,
  type SolutionIndustryEntry,
} from "@/lib/commercial/solutions-data";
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
  return SOLUTIONS_INDUSTRY_LIST.map((s) => ({ industry: s.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ industry: string }>;
}): Promise<Metadata> {
  const { industry } = await params;
  const entry =
    SOLUTIONS_INDUSTRY_DATA[industry as SolutionIndustryEntry["slug"]];
  if (!entry) {
    return buildPageMetadata({
      title: "Solution Not Found | Payvify",
      description: "Requested industry payment solution was not found.",
      path: `/solutions/${industry}`,
    });
  }

  const settingsText = await getSettingsTextValues();
  return buildPageMetadata({
    title: applySettingsText(entry.metaTitle, settingsText),
    description: applySettingsText(entry.metaDescription, settingsText),
    path: `/solutions/${entry.slug}`,
    keywords: [
      `crypto payments for ${entry.slug}`,
      `${entry.name} USDC gateway`,
      `no KYC payment processor ${entry.slug}`,
      `non-custodial invoicing ${entry.slug}`,
    ],
  });
}

/**
 * Settings tokens in the text ({{fee_percent}}, {{rail_count}}, ...; see
 * settings-text.ts) are replaced here with the values set in the super
 * admin, in the page and in its structured data. The unit economics card
 * works out the Payvify cost and the saving at the fee set there.
 */
export default async function IndustrySolutionPage({
  params,
}: {
  params: Promise<{ industry: string }>;
}) {
  const { industry } = await params;
  const rawEntry =
    SOLUTIONS_INDUSTRY_DATA[industry as SolutionIndustryEntry["slug"]];
  if (!rawEntry) {
    notFound();
  }
  const settingsText = await getSettingsTextValues();
  const entry = applySettingsTextDeep(rawEntry, settingsText);

  const sc = entry.savingsScenario;
  const live = savingsAtFee(sc, settingsText.feePercent);

  return (
    <>
      <JsonLd
        settingsText={settingsText}
        service={{
          name: `Payvify Non-Custodial Crypto Payments for ${entry.name}`,
          description: entry.metaDescription,
          serviceType: `Stablecoin Payment Processing for ${entry.name}`,
          path: `/solutions/${entry.slug}`,
        }}
        webPage={{
          type: "WebPage",
          name: entry.heroTitle,
          description: entry.metaDescription,
          path: `/solutions/${entry.slug}`,
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: entry.name, path: `/solutions/${entry.slug}` },
        ]}
        faqs={entry.faqs}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-14">
        <header className="space-y-5 max-w-3xl">
          <div className="eyebrow-pill">
            <Briefcase className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>{entry.badge}</span>
          </div>

          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            {entry.heroTitle}
          </h1>

          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {entry.heroSubtitle}
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link
              href="/register"
              className="btn-primary-fintech px-5 py-3 rounded-xl text-sm"
            >
              <span>Launch {entry.name.split(" ")[0]} Workspace</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </Link>
            <Link
              href={
                entry.slug === "woocommerce" ? "/docs/woocommerce" : "/docs"
              }
              className="btn-secondary-fintech px-5 py-3 rounded-xl text-sm"
            >
              <span>
                {entry.slug === "woocommerce"
                  ? "Download WooCommerce Plugin"
                  : "Explore Integration Docs"}
              </span>
            </Link>
          </div>
        </header>

        {/* Pain Points Solved */}
        <RevealOnScroll as="section" className="space-y-6">
          <h2 className="text-2xl font-bold text-white">
            Bottlenecks Eliminated for {entry.name}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {entry.painPointsSolved.map((item) => (
              <article
                key={item.problem}
                className="p-6 rounded-2xl surface-card flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-300">
                    <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Legacy Friction</span>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    {item.problem}
                  </p>
                </div>

                <div className="pt-3 border-t border-slate-800/80 space-y-2">
                  <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <CheckCircle2
                      className="w-4 h-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>Payvify Non-Custodial Fix</span>
                  </div>
                  <p className="text-xs text-slate-200 leading-relaxed font-medium">
                    {item.solution}
                  </p>
                </div>
              </article>
            ))}
          </div>
        </RevealOnScroll>

        {/* 3-Step Workflow + Industry Economics Card */}
        <RevealOnScroll as="section" className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
            <h2 className="text-xl font-bold text-white">
              End-to-End Settlement Workflow
            </h2>
            <div className="space-y-4">
              {entry.workflowSteps.map((st) => (
                <div
                  key={st.stepTitle}
                  className="p-4 rounded-xl bg-carbon-950 border border-slate-800/90 space-y-1"
                >
                  <h3 className="text-sm font-bold text-emerald-300">
                    {st.stepTitle}
                  </h3>
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {st.stepDetail}
                  </p>
                </div>
              ))}
            </div>
          </div>

          <div className="p-6 rounded-2xl bg-emerald-950/25 border border-emerald-500/40 flex flex-col justify-between space-y-5">
            <div className="space-y-3">
              <div className="inline-flex items-center gap-1.5 text-xs font-mono uppercase tracking-wider text-emerald-300">
                <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Unit Economics</span>
              </div>
              <h3 className="text-base font-bold text-white leading-snug">
                {sc.label}
              </h3>

              <div className="space-y-2 text-xs pt-1">
                <div className="flex justify-between py-2 border-b border-slate-800/80 text-slate-300">
                  <span>{sc.legacyFeeNote}:</span>
                  <span className="font-mono text-rose-300">
                    ${sc.legacyMonthlyCostUsd.toLocaleString("en-US")}/mo
                  </span>
                </div>
                <div className="flex justify-between py-2 border-b border-slate-800/80 text-white font-semibold">
                  <span>{applySettingsText("Payvify ({{fee_percent}} Flat):", settingsText)}</span>
                  <span className="font-mono text-emerald-400">
                    ${live.payvifyMonthlyCostUsd.toLocaleString("en-US")}/mo
                  </span>
                </div>
              </div>

              <div className="pt-2">
                <div className="text-xs text-slate-400">
                  Net Margin Retained Annually
                </div>
                <div className="text-3xl font-extrabold font-mono text-emerald-400 mt-0.5">
                  +${live.annualSavedUsd.toLocaleString("en-US")}/yr
                </div>
              </div>
            </div>

            <Link
              href="/register"
              className="inline-flex items-center justify-center gap-1.5 w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
            >
              <span>Create Free Account</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          </div>
        </RevealOnScroll>

        {/* Cross-Browse Industries */}
        <section className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-400 font-medium mr-1">
            Industry Solutions:
          </span>
          {SOLUTIONS_INDUSTRY_LIST.map((other) => (
            <Link
              key={other.slug}
              href={`/solutions/${other.slug}`}
              aria-current={other.slug === entry.slug ? "page" : undefined}
              className={`px-3 py-1.5 rounded-lg border font-semibold transition-colors ${
                other.slug === entry.slug
                  ? "bg-emerald-500/20 border-emerald-500/45 text-emerald-300"
                  : "bg-carbon-900 border-slate-800 text-slate-300 hover:text-white"
              }`}
            >
              {other.name.split(" & ")[0].split(",")[0]}
            </Link>
          ))}
        </section>

        <FaqAccordion
          title={`${entry.name} — Payment & Compliance FAQs`}
          items={entry.faqs}
        />
      </div>
    </>
  );
}
