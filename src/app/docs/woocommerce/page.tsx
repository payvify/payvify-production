import React from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileCode2 } from "lucide-react";
import { WOOCOMMERCE_PLUGIN_PHP } from "@/lib/woocommerce-plugin";
import { WOOCOMMERCE_DOCS_PATH, getIntegration, pluginReleaseFor } from "@/lib/integrations";
import { getPausedRailKeys } from "@/lib/integrations/rail-status";
import { MAINNET_RAILS } from "@/lib/rail-controls";
import { buildPageMetadata } from "@/lib/schema";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { IntegrationGuide } from "@/components/integrations/IntegrationGuide";

/**
 * The WooCommerce plugin page. It kept its original address (guides, the
 * dashboard and other sites link here) and renders the WooCommerce entry
 * with the same template as /integrations/[platform]. Besides the zip, it
 * still offers the single PHP file served by /api/docs/woocommerce-plugin.
 */

/**
 * Rendered on each request: the guide quotes the super admin settings (the
 * fee, the fee balance limit, the invoice window, the pairs switched on),
 * read from the database, which a build never touches.
 */
export const dynamic = "force-dynamic";

/** "2.0" for version 2.0.0: the release line named in the title, read from the plugin manifest. */
function releaseLine(version: string | undefined): string {
  const match = /^(\d+)\.(\d+)/.exec(version ?? "");
  return match ? `${match[1]}.${match[2]}` : "";
}

/**
 * The search title and description describe the plugin as it is shipped: a
 * zip WordPress installs as it is, for stores priced in USD or EUR, every
 * network and coin pair, the Checkout block. The version comes from the
 * manifest and the pair count from MAINNET_RAILS, so neither goes stale.
 * The count is the plugin's own list of pairs (its Coins offered setting),
 * like the release notes, so it stays the same when the super admin switches
 * a pair off; the page body says which pairs are on.
 * Title at most 50 characters (" | Payvify" still fits), description at most 155.
 */
export function generateMetadata(): Metadata {
  const entry = getIntegration("woocommerce");
  const line = releaseLine(entry ? pluginReleaseFor(entry)?.version : undefined);
  return buildPageMetadata({
    title: line ? `WooCommerce Crypto Payment Plugin ${line}` : "WooCommerce Crypto Payment Plugin",
    description: `Free WooCommerce plugin: upload the zip and accept USDC, USDT, BTC and more (${MAINNET_RAILS.length} network and coin pairs) in USD or EUR stores. Works with block checkout.`,
    path: WOOCOMMERCE_DOCS_PATH,
    keywords: [
      "WooCommerce crypto plugin",
      "WooCommerce crypto payment gateway",
      "WooCommerce USDC payments",
      "WooCommerce Bitcoin payments",
      "WooCommerce EUR crypto payments",
      "WooCommerce Checkout block crypto",
      "Payvify WooCommerce",
    ],
  });
}

/** The plugin's version, as written in its WordPress header. */
function phpPluginVersion(source: string): string | null {
  const match = /^\s*\*\s*Version:\s*([0-9][0-9A-Za-z.\-]*)/m.exec(source);
  return match ? match[1] : null;
}

/** The guide quotes the super admin settings as they are right now. */
export default async function WooCommerceDocsPage() {
  const entry = getIntegration("woocommerce");
  if (!entry) notFound();
  const [settingsText, pausedRails] = await Promise.all([getSettingsTextValues(), getPausedRailKeys()]);
  const release = pluginReleaseFor(entry);
  const phpVersion = phpPluginVersion(WOOCOMMERCE_PLUGIN_PHP);
  const sourceLines = WOOCOMMERCE_PLUGIN_PHP.split("\n").length;

  const singleFile = (
    <div className="pt-5 border-t border-white/[0.08] space-y-3">
      <p className="text-sm font-semibold text-white">Prefer a single file?</p>
      <p className="text-sm text-slate-300 leading-relaxed">
        The plugin is one PHP file{phpVersion ? ` (version ${phpVersion})` : ""}. WordPress&apos;s Upload Plugin screen only
        accepts the zip; to install by FTP or with your host&apos;s file manager, put{" "}
        <code className="font-mono text-emerald-200">payvify-woocommerce.php</code> in{" "}
        <code className="font-mono text-emerald-200 [overflow-wrap:anywhere]">wp-content/plugins/payvify-woocommerce/</code>,
        then activate it under Plugins.
      </p>
      <a
        href="/api/docs/woocommerce-plugin"
        download="payvify-woocommerce.php"
        className="btn-secondary-fintech px-4 py-2.5 rounded-xl text-sm"
      >
        <FileCode2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        <span>Download payvify-woocommerce.php</span>
      </a>
    </div>
  );

  const source = (
    <details className="pv-details">
      <summary>Read the plugin source before you install ({sourceLines} lines of PHP)</summary>
      <div className="pv-code mt-4">
        <div className="pv-code-title">payvify-woocommerce.php</div>
        <pre tabIndex={0} role="region" aria-label="payvify-woocommerce.php source" className="max-h-[40rem]">
          <code>{WOOCOMMERCE_PLUGIN_PHP}</code>
        </pre>
      </div>
    </details>
  );

  return (
    <IntegrationGuide
      entry={entry}
      release={release}
      path={WOOCOMMERCE_DOCS_PATH}
      settingsText={settingsText}
      pausedRails={pausedRails}
      extraDownload={singleFile}
      afterDownload={source}
    />
  );
}
