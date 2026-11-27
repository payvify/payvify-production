import React, { useId } from "react";
import type { FaqSchemaItem } from "./JsonLd";

interface FaqAccordionProps {
  title?: string;
  items: FaqSchemaItem[];
}

export function FaqAccordion({
  title = "Frequently Asked Technical Questions",
  items,
}: FaqAccordionProps) {
  const headingId = useId();

  if (!items || items.length === 0) {
    return null;
  }

  return (
    <section className="faq-accordion my-10" aria-labelledby={headingId}>
      <h2
        id={headingId}
        className="text-2xl font-bold tracking-tight text-white mb-5"
      >
        {title}
      </h2>
      {items.map((item, idx) => (
        <details key={idx} open={idx === 0}>
          <summary>{item.question}</summary>
          <div className="px-5 pb-4 pt-1 text-sm leading-relaxed text-slate-300 border-t border-slate-800/60">
            {item.answer}
          </div>
        </details>
      ))}
    </section>
  );
}
