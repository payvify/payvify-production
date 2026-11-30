"use client";

import React from "react";
import { Printer } from "lucide-react";

/** Opens the browser's print dialog; the page's print CSS prints the statement only. */
export function PrintStatementButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-carbon-800 border border-slate-700 text-white hover:bg-carbon-700 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
    >
      <Printer className="w-4 h-4" aria-hidden="true" />
      Print or save as PDF
    </button>
  );
}
