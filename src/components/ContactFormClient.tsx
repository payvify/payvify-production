"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  Send,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import type { ContactMessageCategory } from "@/lib/db";
import { withProtectedEmails } from "@/components/ProtectedEmail";

export interface ContactFormLabels {
  formTitle: string;
  formSubtitle: string;
  nameLabel: string;
  emailLabel: string;
  emailHint: string;
  categoryLabel: string;
  catTechnical: string;
  catIntegration: string;
  catSecurity: string;
  catPrivacy: string;
  catPartnership: string;
  subjectLabel: string;
  messageLabel: string;
  messageHint: string;
  submitBtn: string;
  submittingBtn: string;
  successTitle: string;
  successDesc: string;
  sendAnotherBtn: string;
  errorRequiredName: string;
  errorInvalidEmail: string;
  errorRequiredSubject: string;
  errorRequiredMessage: string;
}

interface ContactFormClientProps {
  labels: ContactFormLabels;
  initialCategory?: ContactMessageCategory;
}

export function ContactFormClient({
  labels,
  initialCategory = "technical_support",
}: ContactFormClientProps) {
  const formRef = useRef<HTMLFormElement | null>(null);
  const mountedAtRef = useRef<number>(Date.now());

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [category, setCategory] =
    useState<ContactMessageCategory>(initialCategory);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [websiteHp, setWebsiteHp] = useState("");

  const [submitting, setSubmitting] = useState(false);
  const [submittedTicketId, setSubmittedTicketId] = useState<string | null>(
    null
  );
  const [serverError, setServerError] = useState<string | null>(null);

  useEffect(() => {
    mountedAtRef.current = Date.now();
  }, []);

  // Synchronize aria-invalid and dynamic aria-describedby with :user-invalid (Modern Web Guidance)
  useEffect(() => {
    const form = formRef.current;
    if (!form) return;

    const linkError = (el: HTMLElement, shown: boolean) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const current = (el.getAttribute("aria-describedby") || "")
        .split(/\s+/)
        .filter((id) => id && id !== errorId);
      if (shown) current.push(errorId);
      if (current.length > 0) {
        el.setAttribute("aria-describedby", current.join(" "));
      } else {
        el.removeAttribute("aria-describedby");
      }
    };

    const supportsUserInvalid =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("selector(:user-invalid)");

    const dirtyMap = new WeakMap<
      Element,
      { interacted: boolean; blurred: boolean }
    >();

    const syncField = (target: EventTarget | null) => {
      if (
        !(
          target instanceof HTMLInputElement ||
          target instanceof HTMLTextAreaElement ||
          target instanceof HTMLSelectElement
        )
      ) {
        return;
      }
      if (target.name === "website_hp") return;

      let invalid = false;
      if (supportsUserInvalid) {
        invalid = target.matches(":user-invalid");
      } else {
        const st = dirtyMap.get(target);
        if (st?.interacted && st?.blurred) {
          invalid = !target.validity.valid;
          target.classList.toggle("user-invalid-fallback", invalid);
          target.classList.toggle("user-valid-fallback", !invalid);
        }
      }

      target.setAttribute("aria-invalid", invalid ? "true" : "false");
      linkError(target, invalid);
    };

    form
      .querySelectorAll("input, select, textarea")
      .forEach((el) => el.setAttribute("aria-invalid", "false"));

    const onBlur = (e: Event) => {
      if (e.target instanceof Element) {
        const st = dirtyMap.get(e.target) || {
          interacted: false,
          blurred: false,
        };
        st.blurred = true;
        dirtyMap.set(e.target, st);
      }
      syncField(e.target);
    };

    const onInput = (e: Event) => {
      if (e.target instanceof Element) {
        const st = dirtyMap.get(e.target) || {
          interacted: false,
          blurred: false,
        };
        st.interacted = true;
        dirtyMap.set(e.target, st);
      }
      syncField(e.target);
    };

    const onInvalid = (e: Event) => {
      if (e.target instanceof Element) {
        dirtyMap.set(e.target, { interacted: true, blurred: true });
      }
      syncField(e.target);
    };

    form.addEventListener("blur", onBlur, true);
    form.addEventListener("input", onInput);
    form.addEventListener("change", onBlur, true);
    form.addEventListener("invalid", onInvalid, true);

    return () => {
      form.removeEventListener("blur", onBlur, true);
      form.removeEventListener("input", onInput);
      form.removeEventListener("change", onBlur, true);
      form.removeEventListener("invalid", onInvalid, true);
    };
  }, [submittedTicketId]);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setServerError(null);

    const form = e.currentTarget;
    if (!form.checkValidity()) {
      const firstInvalid = form.querySelector<HTMLElement>(":invalid");
      firstInvalid?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const elapsedMs = Math.max(0, Date.now() - mountedAtRef.current);
      const res = await fetch("/api/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          category,
          subject,
          message,
          website_hp: websiteHp,
          elapsed_ms: elapsedMs,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setServerError(
          data.error || "Unable to submit message. Please try again."
        );
        return;
      }

      setSubmittedTicketId(data.id || "PVF-RECEIVED");
      setName("");
      setEmail("");
      setSubject("");
      setMessage("");
      setWebsiteHp("");
    } catch {
      setServerError("Network error while sending inquiry. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  if (submittedTicketId) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="p-8 rounded-2xl bg-carbon-900 border border-emerald-500/40 space-y-4 text-center"
      >
        <div className="w-12 h-12 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mx-auto">
          <CheckCircle2
            className="w-6 h-6 text-emerald-400"
            aria-hidden="true"
          />
        </div>
        <h2 className="text-xl font-bold text-white">{labels.successTitle}</h2>
        <p className="text-sm text-slate-300 max-w-md mx-auto leading-relaxed">
          {labels.successDesc}
        </p>
        <div className="inline-block px-3.5 py-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-300">
          Ticket ID: {submittedTicketId}
        </div>
        <div className="pt-2">
          <button
            type="button"
            onClick={() => {
              mountedAtRef.current = Date.now();
              setSubmittedTicketId(null);
            }}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-carbon-950 border border-slate-700 text-slate-200 hover:text-white transition-colors"
          >
            {labels.sendAnotherBtn}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form
      ref={formRef}
      action="/api/contact"
      method="POST"
      aria-labelledby="contact-form-heading"
      onSubmit={handleSubmit}
      className="p-6 sm:p-8 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
    >
      <div className="space-y-1">
        <h2 id="contact-form-heading" className="text-xl font-bold text-white">
          {labels.formTitle}
        </h2>
        <p className="text-xs sm:text-sm text-slate-400">
          {labels.formSubtitle}
        </p>
      </div>

      {/* Invisible Accessible Honeypot Trap (hidden from screen readers & Tab order) */}
      <div className="honeypot-field" aria-hidden="true">
        <label htmlFor="contact-website-hp">Company Website URL</label>
        <input
          id="contact-website-hp"
          name="website_hp"
          type="text"
          tabIndex={-1}
          autoComplete="off"
          value={websiteHp}
          onChange={(e) => setWebsiteHp(e.target.value)}
        />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div className="space-y-1.5">
          <label
            htmlFor="contact-name"
            className="block text-xs font-semibold text-slate-200"
          >
            {labels.nameLabel} <span aria-hidden="true">*</span>
          </label>
          <input
            id="contact-name"
            name="name"
            type="text"
            required
            minLength={2}
            maxLength={100}
            autoComplete="name"
            enterKeyHint="next"
            data-error="contact-name-error"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="payvify-validated-input w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-700 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
          />
          <div
            id="contact-name-error"
            className="payvify-field-error items-center gap-1.5 text-xs text-rose-300 pt-1"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{labels.errorRequiredName}</span>
          </div>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="contact-email"
            className="block text-xs font-semibold text-slate-200"
          >
            {labels.emailLabel} <span aria-hidden="true">*</span>
          </label>
          <span
            id="contact-email-hint"
            className="block text-[11px] text-slate-400"
          >
            {withProtectedEmails(labels.emailHint, undefined, false)}
          </span>
          <input
            id="contact-email"
            name="email"
            type="email"
            required
            maxLength={160}
            autoComplete="email"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="next"
            aria-describedby="contact-email-hint"
            data-error="contact-email-error"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="payvify-validated-input w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-700 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
          />
          <div
            id="contact-email-error"
            className="payvify-field-error items-center gap-1.5 text-xs text-rose-300 pt-1"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{withProtectedEmails(labels.errorInvalidEmail, undefined, false)}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div className="space-y-1.5">
          <label
            htmlFor="contact-category"
            className="block text-xs font-semibold text-slate-200"
          >
            {labels.categoryLabel} <span aria-hidden="true">*</span>
          </label>
          <select
            id="contact-category"
            name="category"
            required
            value={category}
            onChange={(e) =>
              setCategory(e.target.value as ContactMessageCategory)
            }
            className="w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-700 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
          >
            <option value="technical_support">{labels.catTechnical}</option>
            <option value="merchant_integration">
              {labels.catIntegration}
            </option>
            <option value="security_vulnerability">{labels.catSecurity}</option>
            <option value="privacy_gdpr">{labels.catPrivacy}</option>
            <option value="business_partnership">
              {labels.catPartnership}
            </option>
          </select>
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="contact-subject"
            className="block text-xs font-semibold text-slate-200"
          >
            {labels.subjectLabel} <span aria-hidden="true">*</span>
          </label>
          <input
            id="contact-subject"
            name="subject"
            type="text"
            required
            minLength={3}
            maxLength={160}
            enterKeyHint="next"
            data-error="contact-subject-error"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            className="payvify-validated-input w-full min-h-[48px] px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-700 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
          />
          <div
            id="contact-subject-error"
            className="payvify-field-error items-center gap-1.5 text-xs text-rose-300 pt-1"
          >
            <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{labels.errorRequiredSubject}</span>
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <label
          htmlFor="contact-message"
          className="block text-xs font-semibold text-slate-200"
        >
          {labels.messageLabel} <span aria-hidden="true">*</span>
        </label>
        <span
          id="contact-message-hint"
          className="block text-[11px] text-slate-400"
        >
          {labels.messageHint}
        </span>
        <textarea
          id="contact-message"
          name="message"
          rows={5}
          required
          minLength={10}
          maxLength={4000}
          aria-describedby="contact-message-hint"
          data-error="contact-message-error"
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          className="payvify-validated-input w-full p-3.5 rounded-xl bg-carbon-950 border border-slate-700 text-base sm:text-sm text-white focus:outline-none focus:border-emerald-500"
        />
        <div
          id="contact-message-error"
          className="payvify-field-error items-center gap-1.5 text-xs text-rose-300 pt-1"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{labels.errorRequiredMessage}</span>
        </div>
      </div>

      {serverError && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200 flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{serverError}</span>
        </div>
      )}

      <div className="pt-1 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="inline-flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck
            className="w-4 h-4 text-emerald-400 shrink-0"
            aria-hidden="true"
          />
          <span>
            Zero CAPTCHAs or third-party trackers. Protected by server-side rate limiting.
          </span>
        </div>

        <button
          type="submit"
          disabled={submitting}
          className="min-h-[48px] px-6 py-3 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>{labels.submittingBtn}</span>
            </>
          ) : (
            <>
              <Send className="w-4 h-4" aria-hidden="true" />
              <span>{labels.submitBtn}</span>
            </>
          )}
        </button>
      </div>
    </form>
  );
}
