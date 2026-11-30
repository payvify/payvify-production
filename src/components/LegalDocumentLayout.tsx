import React from "react";
import Link from "next/link";
import { withProtectedEmails } from "@/components/ProtectedEmail";
import { ChevronRight, ListTree, ShieldCheck } from "lucide-react";
import type {
  LegalLocaleBundle,
  LocalizedCookiePolicyDocument,
  LocalizedLegalDocument,
} from "@/lib/legal";
import { LegalActionsClient } from "./LegalActionsClient";

interface LegalDocumentLayoutProps {
  ui: LegalLocaleBundle["ui"];
  document: LocalizedLegalDocument | LocalizedCookiePolicyDocument;
  policyVersion: string;
  activePath: "/terms" | "/privacy" | "/cookies";
  showCookieTrigger?: boolean;
}

function isCookiePolicy(
  doc: LocalizedLegalDocument | LocalizedCookiePolicyDocument
): doc is LocalizedCookiePolicyDocument {
  return "inventoryRows" in doc && Array.isArray(doc.inventoryRows);
}

export function LegalDocumentLayout({
  ui,
  document: doc,
  policyVersion,
  activePath,
  showCookieTrigger = false,
}: LegalDocumentLayoutProps) {
  const hasInventory = isCookiePolicy(doc);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-16 legal-print-surface">
      {/* Breadcrumb */}
      <nav
        aria-label="Breadcrumb"
        className="mb-8 flex flex-wrap items-center gap-1.5 text-xs text-slate-400 no-print"
      >
        <Link href="/" className="hover:text-emerald-400 transition-colors">
          {ui.homeBreadcrumb}
        </Link>
        <ChevronRight className="w-3.5 h-3.5 text-slate-600" />
        <span className="text-emerald-300 font-medium">{doc.title}</span>
      </nav>

      {/* Document Header */}
      <header className="p-6 sm:p-8 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5 mb-10 legal-print-surface">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold no-print">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>{ui.nonCustodialBadge}</span>
          </div>

          <LegalActionsClient
            printLabel={ui.printButtonLabel}
            cookieSettingsLabel={ui.openCookieSettingsButton}
            showCookieTrigger={showCookieTrigger}
          />
        </div>

        <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
          {doc.title}
        </h1>

        <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-slate-400">
          <span>
            {ui.effectiveDateLabel}:{" "}
            <strong className="text-slate-200">{doc.effectiveDateValue}</strong>
          </span>
          <span>&middot;</span>
          <span>
            {ui.policyVersionLabel}:{" "}
            <strong className="text-emerald-400">v{policyVersion}</strong>
          </span>
        </div>

        <p className="text-sm sm:text-base text-slate-300 leading-relaxed pt-2 border-t border-slate-800/80">
          {doc.intro}
        </p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
        {/* Sticky Table of Contents */}
        <aside className="lg:col-span-4 space-y-6 lg:sticky lg:top-24 no-print">
          <nav
            aria-label={ui.tocHeading}
            className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3"
          >
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
              <ListTree className="w-4 h-4 text-emerald-400" />
              <span>{ui.tocHeading}</span>
            </div>
            <ol className="space-y-2 text-xs border-l border-slate-800 pl-3">
              {hasInventory && (
                <li>
                  <a
                    href="#cookie-inventory"
                    className="text-emerald-300 font-semibold hover:underline block py-0.5 leading-snug"
                  >
                    {doc.inventoryHeading}
                  </a>
                </li>
              )}
              {doc.sections.map((sec) => (
                <li key={sec.id}>
                  <a
                    href={`#${sec.id}`}
                    className="text-slate-400 hover:text-emerald-400 transition-colors block py-0.5 leading-snug"
                  >
                    {sec.heading}
                  </a>
                </li>
              ))}
            </ol>
          </nav>

          {/* Related Legal Pages Switcher */}
          <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-300">
              {ui.relatedPoliciesHeading}
            </div>
            <div className="flex flex-col space-y-1.5 text-xs">
              <Link
                href="/terms"
                className={`px-3 py-2 rounded-lg border transition-colors ${
                  activePath === "/terms"
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold"
                    : "bg-carbon-950 border-slate-800 text-slate-300 hover:text-white"
                }`}
              >
                {ui.termsLinkLabel}
              </Link>
              <Link
                href="/privacy"
                className={`px-3 py-2 rounded-lg border transition-colors ${
                  activePath === "/privacy"
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold"
                    : "bg-carbon-950 border-slate-800 text-slate-300 hover:text-white"
                }`}
              >
                {ui.privacyLinkLabel}
              </Link>
              <Link
                href="/cookies"
                className={`px-3 py-2 rounded-lg border transition-colors ${
                  activePath === "/cookies"
                    ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold"
                    : "bg-carbon-950 border-slate-800 text-slate-300 hover:text-white"
                }`}
              >
                {ui.cookiesLinkLabel}
              </Link>
            </div>
          </div>
        </aside>

        {/* Main Document Sections */}
        <div className="lg:col-span-8 space-y-8">
          {hasInventory && (
            <section
              id="cookie-inventory"
              className="p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4 scroll-mt-24 legal-print-surface"
            >
              <h2 className="text-xl font-bold text-white">
                {doc.inventoryHeading}
              </h2>
              <div
                tabIndex={0}
                role="region"
                aria-label={doc.inventoryHeading}
                className="table-wrapper"
              >
                <table className="responsive-stack">
                  <thead>
                    <tr>
                      <th>{doc.inventoryColumns.name}</th>
                      <th>{doc.inventoryColumns.storageType}</th>
                      <th>{doc.inventoryColumns.category}</th>
                      <th>{doc.inventoryColumns.purpose}</th>
                      <th>{doc.inventoryColumns.duration}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.inventoryRows.map((row) => (
                      <tr key={row.name}>
                        <th scope="row" className="font-mono text-xs text-emerald-300">
                          {row.name}
                        </th>
                        <td
                          data-label={doc.inventoryColumns.storageType}
                          className="font-mono text-xs"
                        >
                          {row.storageType}
                        </td>
                        <td data-label={doc.inventoryColumns.category}>
                          <span className="px-2 py-0.5 rounded bg-slate-800 text-[11px] font-semibold text-slate-200">
                            {row.category}
                          </span>
                        </td>
                        <td
                          data-label={doc.inventoryColumns.purpose}
                          className="text-xs text-slate-300 leading-relaxed"
                        >
                          {row.purpose}
                        </td>
                        <td
                          data-label={doc.inventoryColumns.duration}
                          className="text-xs text-slate-400"
                        >
                          {row.duration}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {doc.sections.map((section) => (
            <section
              key={section.id}
              id={section.id}
              className="p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4 scroll-mt-24 legal-print-surface"
            >
              <h2 className="text-lg sm:text-xl font-bold text-white">
                {section.heading}
              </h2>
              <div className="space-y-3 text-sm text-slate-300 leading-relaxed">
                {section.paragraphs.map((para, idx) => (
                  <p key={idx}>{withProtectedEmails(para)}</p>
                ))}
              </div>
              {section.bullets && section.bullets.length > 0 && (
                <ul className="space-y-2 text-xs sm:text-sm text-slate-300 list-disc pl-5 marker:text-emerald-400 pt-1">
                  {section.bullets.map((bullet, bIdx) => (
                    <li key={bIdx} className="leading-relaxed">
                      {bullet}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
