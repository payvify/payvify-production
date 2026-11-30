import React from "react";
import { cookies } from "next/headers";
import type { Metadata } from "next";
import {
  Mail,
  ShieldAlert,
  Lock,
  Clock,
  Headphones,
} from "lucide-react";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { getSettingsDictionary } from "@/i18n/server";
import { buildPageMetadata } from "@/lib/schema";
import { JsonLd } from "@/components/JsonLd";
import { ProtectedEmail } from "@/components/ProtectedEmail";
import {
  ContactFormClient,
  type ContactFormLabels,
} from "@/components/ContactFormClient";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "Contact Payvify Engineering, Merchant Support & Security Desk",
    description:
      "Reach Payvify's technical integration team, responsible vulnerability disclosure desk, or GDPR privacy officer. Every message is stored in our support queue.",
    path: "/contact",
    keywords: [
      "contact Payvify",
      "crypto payment gateway support",
      "Payvify security disclosure",
      "merchant API integration help",
    ],
  });
}

const FALLBACK_CONTACT_LABELS: ContactFormLabels = {
  formTitle: "Send a Direct Message to Our Team",
  formSubtitle:
    "Every inquiry is persisted directly to our encrypted support desk and routed to the appropriate engineering or compliance specialist.",
  nameLabel: "Your Name or Organization",
  emailLabel: "Reply Email Address",
  emailHint: "Format: name@domain.com — used strictly to reply to your ticket",
  categoryLabel: "Department / Category",
  catTechnical: "Technical Support & Checkout Troubleshooting",
  catIntegration: "Merchant API & WooCommerce Integration",
  catSecurity: "Security & Responsible Vulnerability Disclosure",
  catPrivacy: "Privacy, GDPR & Data Protection",
  catPartnership: "Enterprise Volume & Ecosystem Partnerships",
  subjectLabel: "Subject",
  messageLabel: "Message Details",
  messageHint:
    "Include relevant network, invoice ID, or integration context (never share private keys or seed phrases).",
  submitBtn: "Submit Inquiry",
  submittingBtn: "Sending...",
  successTitle: "Inquiry Logged Successfully",
  successDesc:
    "Your message has been recorded in our support queue. Our team will reply to your email address.",
  sendAnotherBtn: "Send Another Inquiry",
  errorRequiredName: "Please enter your name (at least 2 characters).",
  errorInvalidEmail: "Enter a valid email address in the format you@example.com.",
  errorRequiredSubject: "Please enter a brief subject (at least 3 characters).",
  errorRequiredMessage:
    "Please include at least 10 characters describing your request.",
};

export default async function ContactPage() {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = await getSettingsDictionary(locale);

  const dictContact = (
    dict as unknown as {
      contact?: Partial<ContactFormLabels> & {
        badge?: string;
        heading?: string;
        subheading?: string;
      };
    }
  ).contact;

  const formLabels: ContactFormLabels = {
    ...FALLBACK_CONTACT_LABELS,
    ...dictContact,
  };

  return (
    <>
      <JsonLd
        webPage={{
          type: "ContactPage",
          name: "Contact Payvify Engineering, Support & Compliance",
          description:
            "Direct support and responsible security disclosure channels for Payvify non-custodial payment infrastructure.",
          path: "/contact",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Contact", path: "/contact" },
        ]}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-12">
        <header className="space-y-4 max-w-3xl">
          <div className="eyebrow-pill">
            <Headphones className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span>
              {dictContact?.badge || "Direct Engineering & Compliance Desk"}
            </span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            {dictContact?.heading ||
              "Contact Payvify Support, Integration & Security"}
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            {dictContact?.subheading ||
              "Connect directly with protocol engineers for REST API v1 and WooCommerce onboarding, responsible security disclosures, or GDPR inquiries. Never include wallet seed phrases or Personal Access Keys in support messages."}
          </p>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
          <div className="lg:col-span-2">
            <ContactFormClient labels={formLabels} />
          </div>

          {/* Direct Department Cards & SLA Expectations */}
          <aside className="space-y-4">
            <article className="p-5 rounded-2xl surface-card space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-emerald-400">
                <Mail className="w-4 h-4" aria-hidden="true" />
                <span>Merchant &amp; API Support</span>
              </div>
              <div className="text-sm font-mono font-bold text-white">
                <ProtectedEmail address="support@payvify.io" className="text-white hover:text-emerald-300" />
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Invoice troubleshooting, REST API v1 webhooks, and WooCommerce plugin assistance.
              </p>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-metric text-slate-300 pt-1">
                <Clock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Target response: within 12 business hours</span>
              </div>
            </article>

            <article className="p-5 rounded-2xl surface-card space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-300">
                <ShieldAlert className="w-4 h-4" aria-hidden="true" />
                <span>Security &amp; Safe Harbor</span>
              </div>
              <div className="text-sm font-mono font-bold text-white">
                <ProtectedEmail address="security@payvify.io" className="text-white hover:text-amber-200" />
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Vulnerability reports, cryptographic disclosures, and urgent sanctions/exploit alerts.
              </p>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-metric text-amber-200 pt-1">
                <Clock className="w-3.5 h-3.5 text-amber-400" aria-hidden="true" />
                <span>Target first response: within 24 hours</span>
              </div>
            </article>

            <article className="p-5 rounded-2xl surface-card space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
                <Lock className="w-4 h-4" aria-hidden="true" />
                <span>GDPR &amp; Data Protection</span>
              </div>
              <div className="text-sm font-mono font-bold text-white">
                <ProtectedEmail address="privacy@payvify.io" className="text-white hover:text-cyan-200" />
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                Data subject access/erasure requests, cookie governance, and legal compliance inquiries.
              </p>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-mono tabular-metric text-slate-300 pt-1">
                <Clock className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
                <span>Statutory Response: &lt; 72 Hours</span>
              </div>
            </article>
          </aside>
        </div>
      </div>
    </>
  );
}
