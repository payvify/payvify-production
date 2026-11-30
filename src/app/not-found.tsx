import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, ArrowLeft } from "lucide-react";

// A missing page is never indexed and never claims another URL as its own.
export const metadata: Metadata = {
  title: "Page not found",
  robots: { index: false, follow: true },
  alternates: { canonical: null },
};

export default function NotFound() {
  return (
    <div className="max-w-lg mx-auto px-4 py-24 text-center space-y-5">
      <div className="w-12 h-12 rounded-2xl bg-carbon-900 border border-slate-800 flex items-center justify-center mx-auto">
        <AlertCircle className="w-6 h-6 text-emerald-400" />
      </div>
      <h1 className="text-3xl font-extrabold text-white">
        404 — Resource Not Found
      </h1>
      <p className="text-sm text-slate-400 leading-relaxed">
        The requested invoice, documentation page, or research article could not be found on this Payvify node.
      </p>
      <div>
        <Link
          href="/"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
        >
          <ArrowLeft className="w-4 h-4" />
          Return to Homepage
        </Link>
      </div>
    </div>
  );
}
