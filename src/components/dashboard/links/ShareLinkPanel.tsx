"use client";

import React, { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Code2, Copy, Download, ExternalLink } from "lucide-react";

/**
 * A finished link with its actions: "Copy link", optionally "Copy button
 * code", "Download QR code" (PNG made in the browser with the qrcode
 * package) and an "Open" link. Copy results are announced to screen readers.
 */
export function ShareLinkPanel({
  url,
  qrFileName,
  buttonHtml,
  openLabel = "Open",
  qrAlt,
}: {
  url: string;
  /** File name of the downloaded PNG, e.g. "payvify-payment-link.png". */
  qrFileName: string;
  /** When given, "Copy button code" copies it. */
  buttonHtml?: string;
  openLabel?: string;
  qrAlt: string;
}) {
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [announcement, setAnnouncement] = useState<string>("");
  const [copied, setCopied] = useState<"link" | "button" | null>(null);

  useEffect(() => {
    let cancelled = false;
    QRCode.toDataURL(url, {
      width: 512,
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then((dataUrl) => {
        if (!cancelled) setQrDataUrl(dataUrl);
      })
      .catch(() => {
        if (!cancelled) setQrDataUrl("");
      });
    return () => {
      cancelled = true;
    };
  }, [url]);

  const copy = async (value: string, which: "link" | "button") => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(which);
      setAnnouncement(which === "link" ? "Link copied." : "Button code copied.");
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      setAnnouncement("Copying did not work: select the text and copy it by hand.");
    }
  };

  const buttonClass =
    "inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400";

  return (
    <div className="flex flex-col sm:flex-row gap-5 items-start">
      <div className="p-2 rounded-xl bg-white shrink-0 w-[152px] h-[152px] flex items-center justify-center">
        {qrDataUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qrDataUrl} alt={qrAlt} width={136} height={136} className="rounded" />
        ) : (
          <span className="text-[11px] text-slate-500">QR code</span>
        )}
      </div>
      <div className="flex-1 min-w-0 w-full space-y-3">
        <code className="block p-3 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-300 break-all">
          {url}
        </code>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => copy(url, "link")}
            className={`${buttonClass} bg-emerald-500 text-slate-950 hover:bg-emerald-400`}
          >
            {copied === "link" ? (
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            Copy link
          </button>
          {buttonHtml !== undefined && (
            <button
              type="button"
              onClick={() => copy(buttonHtml, "button")}
              className={`${buttonClass} bg-carbon-800 border border-slate-700 text-white hover:bg-carbon-700`}
            >
              {copied === "button" ? (
                <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              ) : (
                <Code2 className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Copy button code
            </button>
          )}
          {qrDataUrl ? (
            <a
              href={qrDataUrl}
              download={qrFileName}
              className={`${buttonClass} bg-white text-slate-950 hover:bg-slate-200`}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download QR code
            </a>
          ) : (
            <span className={`${buttonClass} bg-white/60 text-slate-700 cursor-wait`} aria-disabled="true">
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download QR code
            </span>
          )}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className={`${buttonClass} bg-carbon-800 border border-slate-700 text-slate-200 hover:bg-carbon-700`}
          >
            {openLabel}
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
        </div>
        <p className="sr-only" role="status" aria-live="polite">
          {announcement}
        </p>
      </div>
    </div>
  );
}
