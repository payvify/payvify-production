import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { Download, Layers, CheckCircle2, ArrowLeft } from "lucide-react";
import { WOOCOMMERCE_PLUGIN_PHP } from "@/lib/woocommerce-plugin";
import { buildPageMetadata } from "@/lib/schema";
import { CopyCodeButton } from "@/components/CopyCodeButton";
import { JsonLd } from "@/components/JsonLd";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title: "WooCommerce Crypto Payment Gateway Plugin (Download PHP)",
    description:
      "Download the official single-file Payvify WooCommerce payment gateway plugin (payvify-woocommerce.php) to accept non-custodial USDC and USDT in WordPress.",
    path: "/docs/woocommerce",
    keywords: [
      "WooCommerce crypto plugin",
      "WooCommerce USDC gateway",
      "WordPress non-custodial payments",
      "Payvify WooCommerce",
    ],
  });
}

export default function WooCommerceDocsPage() {
  return (
    <>
      <JsonLd
        docsArticle={{
          headline: "Payvify WooCommerce Stablecoin Gateway Plugin Documentation",
          description:
            "Install payvify-woocommerce.php to accept non-custodial USDC and USDT payments in WooCommerce with HMAC-SHA256 webhook fulfillment.",
          path: "/docs/woocommerce",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "API Documentation", path: "/docs" },
          { name: "WooCommerce Plugin", path: "/docs/woocommerce" },
        ]}
        howTo={{
          name: "How to Install the Payvify WooCommerce Crypto Gateway Plugin",
          description:
            "Connect any WordPress/WooCommerce store to Payvify non-custodial stablecoin checkout in 4 steps.",
          totalTimeIso: "PT5M",
          steps: [
            {
              name: "Download payvify-woocommerce.php",
              text: "Click Download Plugin File to save payvify-woocommerce.php to your computer.",
            },
            {
              name: "Upload to WordPress Plugins Directory",
              text: "Place payvify-woocommerce.php inside wp-content/plugins/payvify-woocommerce/ (or zip and upload via WP Admin > Plugins > Add New).",
            },
            {
              name: "Activate and Configure API Credentials",
              text: "Open WooCommerce > Settings > Payments > Payvify Crypto Gateway and paste your Merchant Store API Key (pvf_live_...) and Webhook Secret (whsec_...).",
            },
            {
              name: "Test Checkout on Base Sepolia & Switch to Mainnet",
              text: "Place a test order using Base Sepolia Testnet, verify automatic HMAC webhook order completion, and switch Default Network to Base Mainnet.",
            },
          ],
        }}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-10">
        <div>
          <Link
            href="/docs"
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-emerald-400"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to API Documentation
          </Link>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-6 p-7 rounded-2xl bg-carbon-900 border border-emerald-500/35">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-xs font-semibold">
              <Layers className="w-3.5 h-3.5" />
              <span>WordPress & WooCommerce 7.0 – 9.x Compatible</span>
            </div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white">
              Official Payvify WooCommerce Gateway Plugin
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Zero external Composer dependencies. Single-file audited PHP gateway class with customer network/token selectors, server-to-server invoice creation, and constant-time{" "}
              <code className="font-mono text-emerald-300">hash_equals()</code> HMAC-SHA256 webhook verification.
            </p>
            <p className="text-xs text-amber-200/90 leading-relaxed">
              Requires a store priced in US dollars. Payvify invoices are
              denominated in USD, so the gateway hides itself at checkout when
              the WooCommerce store currency is anything else.
            </p>
          </div>

          <a
            href="/api/docs/woocommerce-plugin"
            download="payvify-woocommerce.php"
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors shrink-0"
          >
            <Download className="w-4 h-4" />
            Download payvify-woocommerce.php
          </a>
        </div>

        {/* Installation Steps */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            {
              step: "Step 1",
              title: "Download Single-File Plugin",
              desc: "Save payvify-woocommerce.php or copy the source code below.",
            },
            {
              step: "Step 2",
              title: "Install in WordPress",
              desc: "Copy into wp-content/plugins/payvify-woocommerce/payvify-woocommerce.php and activate.",
            },
            {
              step: "Step 3",
              title: "Paste Store Keys",
              desc: "Enter your Gateway URL (https://payvify.io), pvf_live_... key, and whsec_... secret.",
            },
            {
              step: "Step 4",
              title: "Verify Auto-Fulfillment",
              desc: "Paid invoices automatically trigger WC-API HMAC callbacks and mark orders Processing/Completed.",
            },
          ].map((item) => (
            <div
              key={item.step}
              className="p-5 rounded-xl bg-carbon-900 border border-slate-800 space-y-2"
            >
              <div className="text-xs font-mono font-bold text-emerald-400">
                {item.step}
              </div>
              <h2 className="text-sm font-bold text-white">{item.title}</h2>
              <p className="text-xs text-slate-400 leading-relaxed">
                {item.desc}
              </p>
            </div>
          ))}
        </div>

        {/* Security Checklist */}
        <div className="p-6 rounded-2xl bg-carbon-900/70 border border-slate-800 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-300">
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>Verifies raw php://input HMAC-SHA256 before JSON parsing</span>
          </div>
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>Binds _payvify_invoice_id and wc_order_key to prevent cross-order spoofing</span>
          </div>
          <div className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
            <span>Idempotent order-&gt;is_paid() guard safe for manual webhook retries</span>
          </div>
        </div>

        {/* Complete Copyable PHP Plugin Source */}
        <div className="rounded-2xl overflow-hidden border border-slate-800 bg-carbon-950">
          <div className="px-5 py-3 bg-carbon-900 border-b border-slate-800 flex items-center justify-between">
            <span className="text-xs font-mono font-semibold text-slate-300">
              payvify-woocommerce.php (Complete Single-File Plugin)
            </span>
            <CopyCodeButton
              code={WOOCOMMERCE_PLUGIN_PHP}
              label="Copy Full PHP Plugin"
            />
          </div>
          <pre className="p-5 overflow-x-auto max-h-[640px] text-xs font-mono text-slate-200 leading-relaxed">
            <code>{WOOCOMMERCE_PLUGIN_PHP}</code>
          </pre>
        </div>
      </div>
    </>
  );
}
