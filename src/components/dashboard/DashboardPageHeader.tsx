import React from "react";

/**
 * Title block of a dashboard section page. `actions` sits on the right on
 * wide screens and under the text on phones.
 */
export function DashboardPageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4 pb-5 border-b border-white/[0.08]">
      <div className="space-y-1.5 min-w-0">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">{title}</h1>
        {description ? (
          <p className="text-sm text-slate-400 max-w-2xl leading-relaxed">{description}</p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/** Standard page frame for the section pages (same width as the dashboard home). */
export function DashboardPageFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 space-y-8">{children}</div>
  );
}
