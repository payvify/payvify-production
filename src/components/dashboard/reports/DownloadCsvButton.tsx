"use client";

import React, { useState } from "react";
import { Download, Loader2 } from "lucide-react";

function fileNameFrom(disposition: string | null, fallback: string): string {
  const header = disposition || "";
  const extended = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (extended) {
    try {
      return decodeURIComponent(extended[1].trim());
    } catch {
      // fall back to the plain name
    }
  }
  const match = /filename="([^"]+)"/i.exec(header);
  return match?.[1] || fallback;
}

/**
 * Downloads the statement CSV. Errors (too many downloads, signed out) are
 * shown next to the button instead of being saved as a file.
 */
export function DownloadCsvButton({ href, fallbackName }: { href: string; fallbackName: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const download = async () => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch(href, { headers: { Accept: "text/csv" } });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || "The CSV could not be downloaded. Try again in a moment.");
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileNameFrom(res.headers.get("Content-Disposition"), fallbackName);
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      setError("Network error: the CSV was not downloaded.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={download}
        disabled={busy}
        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
      >
        {busy ? (
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
        ) : (
          <Download className="w-4 h-4" aria-hidden="true" />
        )}
        Download CSV
      </button>
      {error && (
        <p role="alert" className="text-[11px] text-rose-300 max-w-xs">
          {error}
        </p>
      )}
    </div>
  );
}
