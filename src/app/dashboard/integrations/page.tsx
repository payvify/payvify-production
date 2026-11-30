import React from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, BookOpen, Download, KeyRound, Package, Store } from "lucide-react";
import { getMerchantContext } from "@/lib/merchant-scope";
import { INTEGRATION_ENTRIES, integrationHref } from "@/lib/integrations";
import { PLUGIN_RELEASES } from "@/lib/integrations/plugin-manifest";
import {
  DashboardPageFrame,
  DashboardPageHeader,
} from "@/components/dashboard/DashboardPageHeader";
import { CopyCodeButton } from "@/components/CopyCodeButton";
import {
  METHOD_LABELS,
  formatBytes,
  formatSetupTime,
  groupIntegrations,
  guideForPlugin,
  isPublishedIntegration,
} from "@/components/dashboard/integrations/integration-groups";
import { formatUtcDateTime } from "@/components/dashboard/links/link-format";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Integrations",
  robots: { index: false, follow: false },
};

function formatReleaseDate(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });
}

function SectionHeader({
  id,
  icon,
  title,
  description,
}: {
  id: string;
  icon: React.ReactNode;
  title: string;
  description: React.ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start gap-3 pb-4 border-b border-slate-800">
      <span className="mt-0.5 text-emerald-400" aria-hidden="true">
        {icon}
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <h2 id={id} className="text-base font-bold text-white">
          {title}
        </h2>
        <p className="text-xs text-slate-400 leading-relaxed max-w-3xl">{description}</p>
      </div>
    </div>
  );
}

export default async function DashboardIntegrationsPage() {
  const ctx = await getMerchantContext();
  if (!ctx) redirect("/login");

  const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/+$/, "");
  const releases = [...PLUGIN_RELEASES].sort((a, b) => a.platform.localeCompare(b.platform));
  const groups = groupIntegrations(INTEGRATION_ENTRIES);

  return (
    <DashboardPageFrame>
      <DashboardPageHeader
        title="Integrations"
        description={
          <>
            Plugins for your shop, the keys they need, and a guide for every way to connect
            Payvify. The same guides are public at{" "}
            <Link href="/integrations" className="text-emerald-300 font-semibold hover:underline">
              payvify.io/integrations
            </Link>
            .
          </>
        }
      />

      <section
        data-tour="integrations-plugins"
        aria-labelledby="int-plugins-title"
        className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
      >
        <SectionHeader
          id="int-plugins-title"
          icon={<Package className="w-5 h-5" />}
          title="Plugins"
          description="Install the plugin for your platform, paste your API key and webhook secret into its settings, and orders turn paid by themselves once the payment is confirmed on-chain."
        />
        {releases.length === 0 ? (
          <div className="p-5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-slate-300 space-y-2">
            <p>Plugin downloads are not published yet.</p>
            <p className="text-xs text-slate-400">
              You can take payments today with a{" "}
              <Link href="/dashboard/links" className="text-emerald-300 font-semibold hover:underline">
                payment link or pay button
              </Link>
              , or connect your own code with the API (guides below).
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {releases.map((release) => {
              const guide = guideForPlugin(release, INTEGRATION_ENTRIES);
              return (
                <li key={release.slug}>
                  <article
                    aria-labelledby={`plugin-${release.slug}`}
                    className="h-full p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h3 id={`plugin-${release.slug}`} className="text-sm font-bold text-white">
                          {release.name}
                        </h3>
                        <p className="text-[11px] text-slate-400">
                          {release.platform} &middot; Released {formatReleaseDate(release.releasedAt)}
                        </p>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-[11px]">
                        v{release.version}
                      </span>
                    </div>
                    <dl className="grid grid-cols-1 sm:grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-xs">
                      <dt className="text-slate-500">File</dt>
                      <dd className="text-slate-200 font-mono break-all">
                        {release.fileName} ({formatBytes(release.sizeBytes)})
                      </dd>
                      {release.requires.length > 0 && (
                        <>
                          <dt className="text-slate-500">Requires</dt>
                          <dd className="text-slate-200">{release.requires.join(", ")}</dd>
                        </>
                      )}
                      {release.testedUpTo.length > 0 && (
                        <>
                          <dt className="text-slate-500">Tested with</dt>
                          <dd className="text-slate-200">{release.testedUpTo.join(", ")}</dd>
                        </>
                      )}
                      <dt className="text-slate-500">SHA-256</dt>
                      <dd className="space-y-1.5">
                        <code className="block text-[11px] font-mono text-slate-300 break-all">
                          {release.sha256}
                        </code>
                        <CopyCodeButton code={release.sha256} label="Copy SHA-256" />
                      </dd>
                    </dl>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <a
                        href={release.downloadPath}
                        download
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                      >
                        <Download className="w-3.5 h-3.5" aria-hidden="true" />
                        Download v{release.version}
                      </a>
                      {guide && isPublishedIntegration(guide) && (
                        <Link
                          href={integrationHref(guide)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-carbon-800 border border-slate-700 text-white hover:bg-carbon-700 transition-colors"
                        >
                          <BookOpen className="w-3.5 h-3.5" aria-hidden="true" />
                          Installation guide
                        </Link>
                      )}
                    </div>
                  </article>
                </li>
              );
            })}
          </ul>
        )}
        {releases.length > 0 && (
          <p className="text-[11px] text-slate-500 leading-relaxed">
            To check a download, compare its SHA-256 with the one above: on macOS or Linux run{" "}
            <code className="font-mono text-slate-300">shasum -a 256 file.zip</code>, on Windows{" "}
            <code className="font-mono text-slate-300">Get-FileHash file.zip</code>.
          </p>
        )}
      </section>

      <section
        data-tour="integrations-stores"
        aria-labelledby="int-stores-title"
        className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
      >
        <SectionHeader
          id="int-stores-title"
          icon={<KeyRound className="w-5 h-5" />}
          title="What to paste into a plugin"
          description={
            <>
              Each store has its own API key and webhook secret. A plugin needs both; leave its
              Payvify URL at <span className="font-mono text-slate-300">{appBaseUrl}</span>. Plugins
              send their own webhook URL with every invoice, so nothing has to be set here for them.
              The callback URL below is only used when your own code creates invoices through the API
              without one.
            </>
          }
        />
        {ctx.stores.length === 0 ? (
          <p className="p-4 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-slate-300">
            You have no store yet. Create one under{" "}
            <Link href="/dashboard/developers" className="text-emerald-300 font-semibold hover:underline">
              Developers
            </Link>{" "}
            to get an API key.
          </p>
        ) : (
          <ul className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {ctx.stores.map((store) => (
              <li key={store.id}>
                <article
                  aria-labelledby={`store-${store.id}`}
                  className="h-full p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-3"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Store className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                    <h3 id={`store-${store.id}`} className="text-sm font-bold text-white truncate">
                      {store.name}
                    </h3>
                  </div>
                  <dl className="grid grid-cols-1 sm:grid-cols-[9rem_1fr] gap-x-3 gap-y-2 text-xs">
                    <dt className="text-slate-500">API key</dt>
                    <dd className="text-slate-200">
                      <span className="font-mono break-all">{store.api_key_prefix || "pvf_live_..."}</span>
                      <span className="block text-[11px] text-slate-500">
                        Starts like this. Reveal the full key under Developers.
                      </span>
                    </dd>
                    <dt className="text-slate-500">Webhook secret</dt>
                    <dd className="text-slate-200">
                      Starts with <span className="font-mono">whsec_</span>. Reveal it under Developers.
                    </dd>
                    <dt className="text-slate-500">Callback URL (API)</dt>
                    <dd className="text-slate-200">
                      {store.callback_url ? (
                        <span className="font-mono break-all">{store.callback_url}</span>
                      ) : (
                        <span className="text-slate-400">Not set</span>
                      )}
                    </dd>
                    <dt className="text-slate-500">Store ID</dt>
                    <dd className="font-mono text-slate-400 break-all">{store.id}</dd>
                    <dt className="text-slate-500">Created</dt>
                    <dd className="text-slate-400">{formatUtcDateTime(store.created_at)}</dd>
                  </dl>
                  <Link
                    href="/dashboard/developers"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300 hover:underline"
                  >
                    Open Developers for the key and secret
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </Link>
                </article>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section
        data-tour="integrations-guides"
        aria-labelledby="int-guides-title"
        className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6"
      >
        <SectionHeader
          id="int-guides-title"
          icon={<BookOpen className="w-5 h-5" />}
          title="Guides"
          description="Step-by-step setup for every platform and language, with checks after each step."
        />
        {groups.length === 0 ? (
          <p className="p-4 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-slate-300">
            The guides are being written. Until then, the{" "}
            <Link href="/docs" className="text-emerald-300 font-semibold hover:underline">
              API documentation
            </Link>{" "}
            covers invoices and webhooks, and{" "}
            <Link href="/dashboard/links" className="text-emerald-300 font-semibold hover:underline">
              Payment links
            </Link>{" "}
            work on any website without code.
          </p>
        ) : (
          groups.map(({ group, entries }) => (
            <div key={group.id} className="space-y-3">
              <div>
                <h3 className="text-sm font-bold text-white">{group.title}</h3>
                <p className="text-[11px] text-slate-400">{group.description}</p>
              </div>
              <ul className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
                {entries.map((entry) => (
                  <li key={entry.slug}>
                    <Link
                      href={integrationHref(entry)}
                      className="group block h-full p-4 rounded-xl bg-carbon-950 border border-slate-800 hover:border-emerald-500/50 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-white">{entry.name}</span>
                        <ArrowRight
                          className="w-3.5 h-3.5 text-slate-500 group-hover:text-emerald-300"
                          aria-hidden="true"
                        />
                      </span>
                      <span className="mt-1 block text-[11px] text-slate-400">
                        {METHOD_LABELS[entry.method]} &middot; {entry.difficulty}
                        {formatSetupTime(entry.timeMinutes) ? ` \u{b7} ${formatSetupTime(entry.timeMinutes)}` : ""}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))
        )}
      </section>
    </DashboardPageFrame>
  );
}
