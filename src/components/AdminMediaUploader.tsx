"use client";

import React, { useRef, useState } from "react";
import { Check, Copy, ImageUp, Loader2 } from "lucide-react";

/**
 * Uploads an image for ad banners or articles. The server converts it to a
 * stripped, resized WebP and answers with its /media URL (lib/image-assets.ts).
 */
export function AdminMediaUploader() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ url: string; info: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const upload = async (file: File) => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const form = new FormData();
      form.set("file", file);
      const res = await fetch("/api/admin/media", { method: "POST", body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "The image was not uploaded.");
        return;
      }
      setResult({
        url: `${window.location.origin}${data.url}`,
        info: `${data.width}x${data.height}, ${Math.round(Number(data.size_bytes) / 1024)} KB WebP (from ${(file.size / 1024).toFixed(0)} KB)`,
      });
    } catch {
      setError("Network error: the image was not uploaded.");
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  };

  return (
    <section className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3" aria-labelledby="media-upload-heading">
      <div>
        <h2 id="media-upload-heading" className="text-sm font-bold text-white">
          Image upload
        </h2>
        <p className="text-xs text-slate-400 mt-0.5">
          Any image (JPEG, PNG, GIF, AVIF, TIFF, HEIF, BMP or WebP) is converted to a stripped, resized WebP. Use the
          address in banner HTML or articles.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input
          ref={fileRef}
          id="admin-media-file"
          type="file"
          accept="image/*"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
        <label
          htmlFor="admin-media-file"
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-carbon-800 border border-slate-700 text-xs font-semibold text-white cursor-pointer"
        >
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ImageUp className="w-3.5 h-3.5" />}
          Upload image
        </label>
        {result && <span className="text-[11px] text-slate-400">{result.info}</span>}
      </div>
      {result && (
        <div className="flex items-center gap-2">
          <code className="flex-1 px-3 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-300 break-all">
            {result.url}
          </code>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(result.url).then(() => {
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              });
            }}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-carbon-800 border border-slate-700 text-xs text-white"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-xs text-rose-300">
          {error}
        </p>
      )}
    </section>
  );
}
