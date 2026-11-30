import React from "react";
import Link from "next/link";
import { Download, PackageCheck, ShieldCheck } from "lucide-react";
import type { PluginRelease } from "@/lib/integrations/types";
import { formatFileSize } from "@/lib/integrations";
import { CopyCodeButton } from "@/components/CopyCodeButton";

function formatDate(iso: string): string {
  const d = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/**
 * The download box of a plugin page: version, size, SHA-256 (with copy),
 * requirements, tested versions, changelog, the files in the package and the
 * button. Before scripts/build-plugins.mjs has produced the package it says
 * so plainly instead of showing an empty or broken link.
 */
export function PluginDownloadCard({
  platformName,
  release,
  children,
}: {
  platformName: string;
  release?: PluginRelease;
  /** Extra download options (the single PHP file for WooCommerce). */
  children?: React.ReactNode;
}) {
  if (!release) {
    return (
      <div className="p-6 rounded-2xl bg-carbon-900 border border-amber-500/35 space-y-3" role="status">
        <p className="text-sm font-semibold text-amber-200">The {platformName} package for this version is not published yet.</p>
        <p className="text-sm text-slate-300 leading-relaxed">
          This box will show its version, size and SHA-256 checksum with the download button. Until then, the steps
          below explain the setup, and you can{" "}
          <Link href="/contact" className="text-emerald-300 underline underline-offset-2 hover:text-emerald-200">
            ask the Payvify team
          </Link>{" "}
          for the package.
        </p>
        {children}
      </div>
    );
  }

  const size = formatFileSize(release.sizeBytes);
  return (
    <div className="p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-emerald-500/35 space-y-6" data-tour="integration-download">
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-5">
        <div className="space-y-2 min-w-0">
          <p className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-300">
            <PackageCheck className="w-4 h-4" aria-hidden="true" />
            {release.name}
          </p>
          <p className="text-sm text-slate-300 leading-relaxed">
            Version {release.version}, released {formatDate(release.releasedAt)}. Free, under the MIT license.
          </p>
        </div>
        <a
          href={release.downloadPath}
          download={release.fileName}
          className="btn-primary-fintech px-5 py-3 rounded-xl text-sm shrink-0 self-start"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>
            Download {release.fileName}
            <span className="sr-only"> (version {release.version}, {size})</span>
          </span>
        </a>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
        <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800">
          <dt className="text-xs text-slate-400">Version</dt>
          <dd className="mt-1 font-mono font-semibold text-white">{release.version}</dd>
        </div>
        <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800">
          <dt className="text-xs text-slate-400">File size</dt>
          <dd className="mt-1 font-mono font-semibold text-white">{size}</dd>
        </div>
        <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800">
          <dt className="text-xs text-slate-400">Requires</dt>
          <dd className="mt-1 text-slate-200">{release.requires.length ? release.requires.join(", ") : "See the requirements above"}</dd>
        </div>
        <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800">
          <dt className="text-xs text-slate-400">Tested up to</dt>
          <dd className="mt-1 text-slate-200">{release.testedUpTo.length ? release.testedUpTo.join(", ") : "Not stated"}</dd>
        </div>
        <div className="sm:col-span-2 p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
          <dt className="text-xs text-slate-400 inline-flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            SHA-256 checksum of {release.fileName}
          </dt>
          <dd className="flex flex-col sm:flex-row sm:items-center gap-2">
            <code className="flex-1 min-w-0 font-mono text-xs text-emerald-200 [overflow-wrap:anywhere]">{release.sha256}</code>
            <CopyCodeButton code={release.sha256} label="Copy SHA-256" />
          </dd>
        </div>
      </dl>

      <p className="text-xs text-slate-400 leading-relaxed">
        To check the file after downloading, run{" "}
        <code className="font-mono text-slate-200 [overflow-wrap:anywhere]">shasum -a 256 {release.fileName}</code> on macOS or
        Linux, or <code className="font-mono text-slate-200 [overflow-wrap:anywhere]">certutil -hashfile {release.fileName} SHA256</code>{" "}
        on Windows. The result must match the checksum above.
      </p>

      {release.changelog.length > 0 && (
        <details className="pv-details">
          <summary>What changed in {release.version}</summary>
          <ul className="mt-3 space-y-1.5 pl-5 list-disc marker:text-emerald-500 text-sm text-slate-300">
            {release.changelog.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </details>
      )}

      {release.files.length > 0 && (
        <details className="pv-details">
          <summary>
            Files in the package ({release.files.length})
          </summary>
          <ul className="mt-3 space-y-1 font-mono text-xs text-slate-300 [overflow-wrap:anywhere]">
            {release.files.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
        </details>
      )}

      {children}
    </div>
  );
}
