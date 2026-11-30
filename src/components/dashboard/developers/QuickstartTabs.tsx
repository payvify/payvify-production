"use client";

import React, { useId, useRef, useState } from "react";
import { CopyValueButton } from "./CopyValueButton";
import type { QuickstartSnippet } from "./quickstart-snippets";

function CodeBlock({ title, code }: { title: string; code: string }) {
  return (
    <div className="space-y-2 min-w-0">
      <div className="flex items-center justify-between gap-2">
        <h4 className="text-xs font-bold text-slate-200">{title}</h4>
        <CopyValueButton value={code} label="Copy code" />
      </div>
      <pre
        tabIndex={0}
        aria-label={`${title}, code`}
        className="max-h-[28rem] overflow-auto p-4 rounded-xl bg-carbon-950 border border-slate-800 text-[11px] sm:text-xs leading-relaxed font-mono text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

/** curl / Node.js / PHP tabs (arrow keys move between them, as in the ARIA tabs pattern). */
export function QuickstartTabs({ snippets }: { snippets: QuickstartSnippet[] }) {
  const [active, setActive] = useState(0);
  const tabs = useRef<Array<HTMLButtonElement | null>>([]);
  const baseId = useId();

  const focusTab = (index: number) => {
    const next = (index + snippets.length) % snippets.length;
    setActive(next);
    tabs.current[next]?.focus();
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      focusTab(active + 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      focusTab(active - 1);
    } else if (e.key === "Home") {
      e.preventDefault();
      focusTab(0);
    } else if (e.key === "End") {
      e.preventDefault();
      focusTab(snippets.length - 1);
    }
  };

  const current = snippets[active];

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="Language" className="flex flex-wrap gap-1.5" onKeyDown={onKeyDown}>
        {snippets.map((s, i) => (
          <button
            key={s.id}
            ref={(el) => {
              tabs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`${baseId}-tab-${s.id}`}
            aria-selected={i === active}
            aria-controls={`${baseId}-panel`}
            tabIndex={i === active ? 0 : -1}
            onClick={() => setActive(i)}
            className={`px-3.5 py-2 rounded-lg text-xs font-semibold border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
              i === active
                ? "bg-emerald-500/15 border-emerald-500/45 text-emerald-200"
                : "bg-carbon-950 border-slate-800 text-slate-300 hover:text-white"
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>
      {current && (
        <div
          role="tabpanel"
          id={`${baseId}-panel`}
          aria-labelledby={`${baseId}-tab-${current.id}`}
          className="grid grid-cols-1 xl:grid-cols-2 gap-4"
        >
          <CodeBlock title={current.create.title} code={current.create.code} />
          <CodeBlock title={current.verify.title} code={current.verify.code} />
        </div>
      )}
    </div>
  );
}
