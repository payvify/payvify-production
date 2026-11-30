import React from "react";
import type { LucideIcon } from "lucide-react";

/** Server-rendered building blocks shared by the merchant directory and detail pages. */

export function SectionCard({
  id,
  title,
  icon: Icon,
  description,
  actions,
  "data-tour": tour,
  children,
}: {
  id: string;
  title: string;
  icon?: LucideIcon;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  /** Guided tour target, passed through to the section. */
  "data-tour"?: string;
  children: React.ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      data-tour={tour}
      className="scroll-mt-36 p-4 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5 min-w-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-800">
        <div className="flex items-start gap-2.5 min-w-0">
          {Icon ? <Icon className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" /> : null}
          <div className="min-w-0">
            <h2 id={`${id}-title`} className="text-base font-bold text-white">
              {title}
            </h2>
            {description ? <p className="text-xs text-slate-400 mt-0.5 leading-relaxed">{description}</p> : null}
          </div>
        </div>
        {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}

export function Kpi({
  label,
  value,
  hint,
  tone = "default",
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  tone?: "default" | "good" | "warn" | "bad";
}) {
  const border =
    tone === "bad"
      ? "border-rose-500/40"
      : tone === "warn"
        ? "border-amber-500/40"
        : tone === "good"
          ? "border-emerald-500/35"
          : "border-slate-800";
  return (
    <div className={`p-4 rounded-xl bg-carbon-950 border ${border} min-w-0`}>
      <dt className="text-[11px] text-slate-400">{label}</dt>
      <dd className="text-lg font-extrabold font-mono text-white tabular-metric mt-0.5 break-words">{value}</dd>
      {hint ? <dd className="text-[11px] text-slate-500 mt-0.5">{hint}</dd> : null}
    </div>
  );
}

const PILL_TONES = {
  good: "bg-emerald-500/20 text-emerald-300",
  bad: "bg-rose-500/20 text-rose-300",
  warn: "bg-amber-500/20 text-amber-300",
  info: "bg-sky-500/20 text-sky-300",
  muted: "bg-slate-800 text-slate-300",
} as const;

export type PillTone = keyof typeof PILL_TONES;

export function Pill({ tone = "muted", children }: { tone?: PillTone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${PILL_TONES[tone]}`}>
      {children}
    </span>
  );
}

export function EmptyState({ children }: { children: React.ReactNode }) {
  return (
    <p className="text-xs text-slate-400 rounded-xl border border-dashed border-slate-700 p-4 leading-relaxed">{children}</p>
  );
}

export function SectionError({ what }: { what: string }) {
  return (
    <p role="status" className="p-3 rounded-xl border border-amber-500/40 bg-amber-950/30 text-xs text-amber-200">
      {what} could not be loaded just now. The rest of the page is current; reload to try again.
    </p>
  );
}

/** A scrollable, keyboard-focusable table frame (the site's responsive table pattern). */
export function TableFrame({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div tabIndex={0} role="region" aria-label={label} className="table-wrapper">
      <table className="responsive-stack text-xs">{children}</table>
    </div>
  );
}

/** A label and value pair inside a description list. */
export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] text-slate-500">{label}</dt>
      <dd className="text-xs text-slate-200 mt-0.5 break-words">{children}</dd>
    </div>
  );
}

export function ExternalA({ href, children, className }: { href: string; children: React.ReactNode; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`text-emerald-400 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded ${className ?? ""}`}
    >
      {children}
    </a>
  );
}
