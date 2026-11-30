"use client";

import React, { useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { fileNameFromContentDisposition } from "./download-name";

/**
 * Downloads the CSV for the filters on screen. A plain link (it works without
 * JavaScript); with JavaScript the file is fetched first, so a refusal (too
 * many exports, signed out) is shown here instead of replacing the page.
 */
export function ExportCsvButton({ href, label = "Export CSV" }: { href: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const onClick = async (event: React.MouseEvent<HTMLAnchorElement>) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await fetch(href, { headers: { Accept: "text/csv" }, cache: "no-store" });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setMessage(
          res.status === 401
            ? "Your session has ended. Sign in again to export."
            : data.error || `The export failed (HTTP ${res.status}). Try again in a minute.`
        );
        return;
      }
      const blob = await res.blob();
      // The UTF-8 name (filename*) keeps a username in any script; the plain name is ASCII only.
      const name = fileNameFromContentDisposition(res.headers.get("Content-Disposition"), "payvify-payments.csv");
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
      const truncated = res.headers.get("X-Payvify-Export-Truncated") === "true";
      setMessage(
        truncated
          ? "Downloaded the first 50,000 invoices. Narrow the dates to export the rest."
          : "Download started."
      );
    } catch {
      setMessage("The export failed: check your connection and try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <a
        href={href}
        onClick={onClick}
        aria-disabled={busy || undefined}
        data-tour="payments-export"
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Download className="w-4 h-4" aria-hidden="true" />}
        {label}
      </a>
      <span role="status" aria-live="polite" className="text-[11px] text-slate-400 max-w-xs">
        {message}
      </span>
    </span>
  );
}
