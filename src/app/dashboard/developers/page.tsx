import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { BookOpen, Code2, ExternalLink, Puzzle, ShieldAlert, Webhook } from "lucide-react";
import { getMerchantContext } from "@/lib/merchant-scope";
import { WEBHOOK_MAX_ATTEMPTS } from "@/lib/webhooks";
import { DashboardPageFrame, DashboardPageHeader } from "@/components/dashboard/DashboardPageHeader";
import { StoreCredentialsCard } from "@/components/dashboard/developers/StoreCredentialsCard";
import { QuickstartTabs } from "@/components/dashboard/developers/QuickstartTabs";
import { buildQuickstartSnippets } from "@/components/dashboard/developers/quickstart-snippets";
import { loadLastDeliveryByStore } from "@/app/dashboard/webhooks/deliveries-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Developers",
  robots: { index: false, follow: false },
};

const CARD = "p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4";
const ACTION =
  "inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-950 border border-slate-700 text-slate-200 hover:text-white hover:border-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400";

export default async function DevelopersPage() {
  const ctx = await getMerchantContext();
  if (!ctx) redirect("/login");

  const user = ctx.auth.user;
  const twoFaOn = Number(user.two_fa_enabled) === 1;
  // The server asks for a code where it does for payout wallet changes.
  const requiresCode = twoFaOn || user.role === "super_admin";
  const lastDeliveries = await loadLastDeliveryByStore(ctx.storeIds);
  const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/+$/, "");
  const snippets = buildQuickstartSnippets(appBaseUrl);
  const nowMs = Date.now();

  return (
    <DashboardPageFrame>
      <DashboardPageHeader
        title="Developers"
        description="The API key, webhook secret and webhook URL of each store, a signed test webhook for your endpoint, and code to create your first invoice. Dates are UTC."
        actions={
          <>
            <Link href="/docs" className={ACTION}>
              <BookOpen className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              API reference
            </Link>
            <Link href="/integrations" className={ACTION}>
              <Puzzle className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              Integration guides
            </Link>
            <Link href="/dashboard/webhooks" className={ACTION}>
              <Webhook className="w-4 h-4 text-emerald-400" aria-hidden="true" />
              Webhook deliveries
            </Link>
          </>
        }
      />

      {!twoFaOn && user.role !== "super_admin" && (
        <div role="note" className="p-4 rounded-xl border text-xs bg-amber-950/40 border-amber-500/40 text-amber-100 flex gap-2.5">
          <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <p className="leading-relaxed">
            Two-factor authentication is off, so anyone signed in to your account can show these keys without a code.{" "}
            <Link href="/dashboard/security" className="font-semibold text-amber-50 underline underline-offset-2">
              Turn it on in Security
            </Link>
            .
          </p>
        </div>
      )}

      <section aria-labelledby="stores-heading" className="space-y-4">
        <div className="space-y-1">
          <h2 id="stores-heading" className="text-lg font-bold text-white">
            Stores and keys
          </h2>
          <p className="text-sm text-slate-400 max-w-3xl leading-relaxed">
            Each store has its own API key and webhook secret. Plugins ask for both: paste them into the plugin settings,
            and the plugin sends its own webhook URL with each invoice.
          </p>
        </div>

        {ctx.stores.length === 0 ? (
          <div className="p-6 rounded-2xl bg-carbon-900 border border-dashed border-slate-700 space-y-3">
            <h3 className="text-base font-bold text-white">You have no store yet</h3>
            <p className="text-sm text-slate-300">
              A store holds your payout wallets, API key and webhook secret. Create one in Developer mode, then come back
              here for its keys.
            </p>
            <Link
              href="/dashboard?tab=developer"
              className="inline-flex items-center px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
            >
              Create a store
            </Link>
          </div>
        ) : (
          <div className="space-y-6">
            {ctx.stores.map((store, index) => (
              <StoreCredentialsCard
                key={store.id}
                store={{
                  id: store.id,
                  name: store.name,
                  apiKeyPrefix: store.api_key_prefix,
                  callbackUrl: store.callback_url,
                  createdAt: store.created_at,
                }}
                requiresCode={requiresCode}
                lastDelivery={lastDeliveries[store.id] ?? null}
                nowMs={nowMs}
                withTour={index === 0}
              />
            ))}
          </div>
        )}
      </section>

      <section aria-labelledby="quickstart-heading" className={CARD} data-tour="dev-page-quickstart">
        <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-start gap-2.5">
            <Code2 className="w-5 h-5 text-emerald-400 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <h2 id="quickstart-heading" className="text-base font-bold text-white">
                API quickstart
              </h2>
              <p className="text-xs text-slate-400 max-w-2xl leading-relaxed">
                Replace the placeholders with your store&apos;s values and keep them in environment variables on your
                server. Invoices created through the API are real: anyone with the payment link can pay them.
              </p>
            </div>
          </div>
          <Link href="/docs" className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:underline">
            Full API reference
            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        </div>
        <QuickstartTabs snippets={snippets} />
      </section>

      <section aria-labelledby="reference-heading" className={CARD}>
        <h2 id="reference-heading" className="text-base font-bold text-white">
          How the API and webhooks work
        </h2>
        <dl className="grid grid-cols-1 lg:grid-cols-2 gap-x-8 gap-y-4 text-sm">
          <div className="space-y-1">
            <dt className="text-xs font-semibold text-slate-400">Create an invoice</dt>
            <dd className="text-slate-200 leading-relaxed">
              <code className="font-mono text-xs text-emerald-300">POST {appBaseUrl}/api/v1/invoices</code> with the
              store&apos;s key in the <code className="font-mono text-xs">X-Payvify-Key</code> header. Up to 120 requests
              per minute from one address.
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-xs font-semibold text-slate-400">Read an invoice</dt>
            <dd className="text-slate-200 leading-relaxed">
              <code className="font-mono text-xs text-emerald-300">GET {appBaseUrl}/api/v1/invoices/&#123;invoice_id&#125;</code>{" "}
              needs no key. Up to 180 requests per minute from one address. Statuses: pending, confirming, paid, expired.
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-xs font-semibold text-slate-400">Webhooks</dt>
            <dd className="text-slate-200 leading-relaxed">
              A JSON POST to the webhook URL with <code className="font-mono text-xs">X-Payvify-Signature</code> (sha256=
              HMAC of the raw body, keyed with the webhook secret), <code className="font-mono text-xs">X-Payvify-Event</code>{" "}
              and <code className="font-mono text-xs">X-Payvify-Delivery</code>. Answer with a 2xx status within 8 seconds,
              from the final URL: redirects are not followed.
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-xs font-semibold text-slate-400">Retries</dt>
            <dd className="text-slate-200 leading-relaxed">
              Up to {WEBHOOK_MAX_ATTEMPTS} delivery attempts per event in total, manual resends included. After a failure
              Payvify tries again 2 minutes, 10 minutes, 30 minutes and 2 hours after the previous attempt; retries are
              sent by a sweep that runs every 15 minutes. After attempt {WEBHOOK_MAX_ATTEMPTS} it stops; only a resend by
              hand sends the event again.{" "}
              <Link href="/dashboard/webhooks" className="text-emerald-300 font-semibold hover:underline">
                Follow every delivery
              </Link>
              .
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-xs font-semibold text-slate-400">Test webhooks</dt>
            <dd className="text-slate-200 leading-relaxed">
              A test carries <code className="font-mono text-xs">&quot;test&quot;: true</code> and an invoice_id starting
              with <code className="font-mono text-xs">inv_test_</code>, inside the signed body. Answer it with a 2xx and
              fulfil nothing.
            </dd>
          </div>
          <div className="space-y-1">
            <dt className="text-xs font-semibold text-slate-400">Testing a payment</dt>
            <dd className="text-slate-200 leading-relaxed">
              payvify.io has no test network. To try the whole flow, pay a real $1 invoice in USDC on Base or Solana; the
              payment goes to your own wallet, less the platform fee.
            </dd>
          </div>
        </dl>
        <p className="text-xs text-slate-400">
          Using a shop system instead of your own code?{" "}
          <Link href="/dashboard/integrations" className="text-emerald-300 font-semibold hover:underline">
            Download a plugin
          </Link>{" "}
          or read the{" "}
          <Link href="/integrations" className="text-emerald-300 font-semibold hover:underline">
            integration guides
          </Link>
          .
        </p>
      </section>
    </DashboardPageFrame>
  );
}
