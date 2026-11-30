import React from "react";
import { CheckCircle2, Circle, CircleDot, XCircle } from "lucide-react";
import { formatUtcDateTime, type TimelineStep } from "@/lib/merchant-analytics";

const STATE_ICON = {
  done: { Icon: CheckCircle2, className: "text-emerald-400", text: "Done" },
  current: { Icon: CircleDot, className: "text-sky-300", text: "In progress" },
  upcoming: { Icon: Circle, className: "text-slate-600", text: "Not yet" },
  failed: { Icon: XCircle, className: "text-rose-400", text: "Did not happen" },
} as const;

/** The steps of one invoice, oldest first. A step without a recorded time says so. */
export function InvoiceTimeline({ steps }: { steps: TimelineStep[] }) {
  return (
    <ol className="relative space-y-4" data-tour="payment-timeline">
      {steps.map((step, i) => {
        const { Icon, className, text } = STATE_ICON[step.state];
        const last = i === steps.length - 1;
        return (
          <li key={`${step.key}-${i}`} className="relative flex gap-3">
            {!last && (
              <span aria-hidden="true" className="absolute left-[9px] top-6 bottom-[-1rem] w-px bg-slate-800" />
            )}
            <Icon className={`w-[19px] h-[19px] shrink-0 mt-0.5 ${className}`} aria-hidden="true" />
            <div className="min-w-0 space-y-0.5">
              <p className={`text-sm font-semibold ${step.state === "upcoming" ? "text-slate-400" : "text-white"}`}>
                <span className="sr-only">{text}: </span>
                {step.label}
              </p>
              {step.at ? (
                <p className="text-xs text-slate-400">
                  <time dateTime={step.at}>{formatUtcDateTime(step.at, { seconds: true })}</time>
                </p>
              ) : null}
              {step.detail ? <p className="text-xs text-slate-400 leading-relaxed">{step.detail}</p> : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
