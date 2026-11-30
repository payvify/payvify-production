"use client";

import React, { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

/** Copies a value to the clipboard. `label` is the accessible name of the button. */
export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1800);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <button
      type="button"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
        } catch {
          setCopied(false);
        }
      }}
      aria-label={copied ? "Copied" : label}
      title={label}
      className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-carbon-800 border border-slate-700 text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
    >
      {copied ? (
        <Check className="w-3 h-3 text-emerald-400" aria-hidden="true" />
      ) : (
        <Copy className="w-3 h-3" aria-hidden="true" />
      )}
    </button>
  );
}
