import React from "react";
import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  Code2,
  FlaskConical,
  Gauge,
  KeyRound,
  Layers,
  ListChecks,
  Terminal,
  TriangleAlert,
  Webhook,
  type LucideIcon,
} from "lucide-react";
import { buildPageMetadata } from "@/lib/schema";
import { applySettingsText, applySettingsTextDeep, formatUsdForText } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { CopyCodeButton } from "@/components/CopyCodeButton";
import { FaqAccordion } from "@/components/FaqAccordion";
import { JsonLd } from "@/components/JsonLd";
import { PAUSED_BADGE_LABEL } from "@/components/integrations/coins";
import {
  INTEGRATIONS_HUB_PATH,
  INTEGRATION_ENTRIES,
  WOOCOMMERCE_DOCS_PATH,
  integrationHref,
} from "@/lib/integrations";
import { getPausedRailKeys } from "@/lib/integrations/rail-status";
import {
  API_BASE_URL,
  API_ERRORS,
  CREATE_INVOICE_FIELDS,
  CURL_CREATE_CUSTOMER_CHOICE,
  CURL_CREATE_FIXED,
  DOCS_FAQS,
  DOCS_META_DESCRIPTION,
  DOCS_META_TITLE,
  DOCS_UPDATED_AT,
  IDEMPOTENCY_MATCH_FIELDS,
  INVOICE_STATUSES,
  METADATA_LIMIT_CHARS,
  NODE_POLL_SAMPLE,
  NODE_WEBHOOK_SAMPLE,
  PHP_WEBHOOK_SAMPLE,
  PYTHON_WEBHOOK_SAMPLE,
  RATE_LIMITS,
  RESPONSE_CUSTOMER_CHOICE_EXAMPLE,
  RESPONSE_FIXED_EXAMPLE,
  STATUS_AWAITING_CHOICE_EXAMPLE,
  STATUS_PAID_EXAMPLE,
  WEBHOOK_BODY_EXAMPLE,
  WEBHOOK_BODY_FIELDS,
  WEBHOOK_HEADERS,
  WEBHOOK_RETRY_WAITS_MINUTES,
  WEBHOOK_SWEEP_EVERY_MINUTES,
  WEBHOOK_TIMEOUT_SECONDS,
  WEBHOOK_TIMESTAMP_WINDOW_MINUTES,
  WEBHOOK_TOTAL_ATTEMPTS,
  apiRailRows,
  feeOnOneDollarText,
  prettyJson,
  railConfirmationsAreDefaults,
} from "@/lib/commercial/api-reference";

/**
 * Rendered on each request: the reference quotes the super admin settings (the
 * fee, the fee balance limit, the invoice window and amounts, the coins and
 * networks switched on, the confirmations), read from the database, which a
 * build never touches.
 */
export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const settingsText = await getSettingsTextValues();
  return buildPageMetadata({
    title: applySettingsText(DOCS_META_TITLE, settingsText),
    description: applySettingsText(DOCS_META_DESCRIPTION, settingsText),
    path: "/docs",
    keywords: [
      "Payvify API documentation",
      "crypto payment REST API",
      "crypto invoice API",
      "HMAC-SHA256 webhook verification",
      "USDC payment API",
      "Bitcoin payment API",
    ],
  });
}

const SECTIONS: Array<{ id: string; label: string }> = [
  { id: "authentication", label: "Authentication" },
  { id: "create-invoice", label: "Create an invoice" },
  { id: "networks-and-coins", label: "Networks and coins" },
  { id: "customer-choice", label: "Customer-choice checkout" },
  { id: "responses", label: "Responses" },
  { id: "repeating-requests", label: "Repeating a request" },
  { id: "invoice-status", label: "Read an invoice" },
  { id: "statuses", label: "Statuses" },
  { id: "webhooks", label: "Webhooks" },
  { id: "verify-webhooks", label: "Verify a webhook" },
  { id: "errors", label: "Errors" },
  { id: "rate-limits", label: "Rate limits" },
  { id: "testing", label: "Testing" },
  { id: "other-endpoints", label: "Other endpoints" },
  { id: "integrations", label: "Integrations" },
];

/** Text with `code` spans: the reference data marks code with backticks. */
function Rich({ text }: { text: string }) {
  const parts = text.split("`");
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <code key={i} className="font-mono text-emerald-300 [overflow-wrap:anywhere]">
            {part}
          </code>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
}

function CodeBlock({ title, code, label }: { title: string; code: string; label: string }) {
  return (
    <div className="rounded-xl overflow-hidden border border-slate-800 bg-carbon-950 min-w-0">
      <div className="px-4 py-2.5 bg-carbon-900 border-b border-slate-800 flex items-center justify-between gap-3">
        <span className="text-xs font-mono text-slate-400 flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
          <span className="truncate">{title}</span>
        </span>
        <CopyCodeButton code={code} label="Copy" />
      </div>
      <pre
        tabIndex={0}
        role="region"
        aria-label={label}
        className="p-4 overflow-x-auto text-xs sm:text-[13px] font-mono text-slate-200 leading-relaxed focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/70"
      >
        <code>{code}</code>
      </pre>
    </div>
  );
}

/** "a, b and c", each item shown as code. */
function CodeList({ items }: { items: readonly string[] }) {
  return (
    <>
      {items.map((item, i) => (
        <React.Fragment key={item}>
          {i > 0 && (i === items.length - 1 ? " and " : ", ")}
          <code className="font-mono">{item}</code>
        </React.Fragment>
      ))}
    </>
  );
}

function SectionTitle({ id, icon: Icon, children }: { id: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <h2 id={id} className="flex items-center gap-2.5 text-2xl font-bold text-white scroll-mt-24">
      <Icon className="w-5 h-5 text-emerald-400 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </h2>
  );
}

function Endpoint({ method, path }: { method: "GET" | "POST"; path: string }) {
  const tone =
    method === "GET"
      ? "bg-sky-500/20 text-sky-300 border-sky-500/40"
      : "bg-emerald-500/20 text-emerald-300 border-emerald-500/40";
  return (
    <p className="flex flex-wrap items-center gap-3">
      <span className={`px-2.5 py-1 rounded-md text-xs font-mono font-bold border ${tone}`}>{method}</span>
      <code className="text-base sm:text-lg font-mono font-bold text-white [overflow-wrap:anywhere]">{path}</code>
    </p>
  );
}

// cv-auto: sections below the fold are laid out only when they come near the
// viewport (the reference is long), which keeps the first load light on phones.
const sectionClass = "cv-auto space-y-5 pt-10 border-t border-slate-800 scroll-mt-24";
const proseClass = "text-sm text-slate-300 leading-relaxed max-w-3xl";

/**
 * The reference data and the text below write the super admin settings as
 * settings tokens ({{fee_limit}}, {{fee_percent}}, {{invoice_expiry}}, ...);
 * they are replaced here with the current values, so the page, its FAQ and
 * its structured data follow a change within the 15 seconds the settings are
 * cached. The network table shows the confirmations set in the super admin
 * and marks the pairs switched off as Paused.
 */
export default async function ApiDocsPage() {
  const [settingsText, pausedRails] = await Promise.all([getSettingsTextValues(), getPausedRailKeys()]);
  const t = (text: string) => applySettingsText(text, settingsText);
  const ref = applySettingsTextDeep(
    {
      fields: CREATE_INVOICE_FIELDS,
      headers: WEBHOOK_HEADERS,
      bodyFields: WEBHOOK_BODY_FIELDS,
      statuses: INVOICE_STATUSES,
      errors: API_ERRORS,
      rateLimits: RATE_LIMITS,
      faqs: DOCS_FAQS,
      metaDescription: DOCS_META_DESCRIPTION,
    },
    settingsText
  );
  const feeLimit = formatUsdForText(settingsText.feeLimitUsd);
  const rails = apiRailRows({ confirmations: settingsText.confirmations, pausedRails });
  const anyPaused = rails.some((row) => row.paused);
  const defaultConfirmations = railConfirmationsAreDefaults(rails);
  const plugins = INTEGRATION_ENTRIES.filter((e) => e.pluginSlug);
  const codeGuides = INTEGRATION_ENTRIES.filter((e) => e.category === "developer");
  const retryWaits = WEBHOOK_RETRY_WAITS_MINUTES.map((m) => (m >= 60 ? `${m / 60} hours` : `${m} minutes`));

  return (
    <>
      <JsonLd
        docsArticle={{
          headline: "Payvify API reference: invoices, statuses and signed webhooks",
          description: ref.metaDescription,
          path: "/docs",
          dateModified: DOCS_UPDATED_AT,
          proficiencyLevel: "Expert",
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "API Documentation", path: "/docs" },
        ]}
        faqs={[...ref.faqs]}
      />

      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-10">
        <header className="space-y-6 pb-8 border-b border-white/[0.08]">
          <div className="space-y-3 max-w-3xl">
            <div className="eyebrow-pill">
              <Code2 className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              <span>Payvify Merchant API v1</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
              Payvify API reference
            </h1>
            <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
              {t(
                "Create an invoice from your server, send the customer to its payment page, and learn that it was paid from a signed webhook or by reading its status. Customers pay in {{coin_count}} coins on {{network_count}} networks straight into your own wallets: Payvify never holds the money."
              )}
            </p>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-sm">
            <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="text-xs text-slate-400">Base URL</dt>
              <dd className="mt-1 font-mono text-white [overflow-wrap:anywhere]">{API_BASE_URL}</dd>
            </div>
            <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="text-xs text-slate-400">Format</dt>
              <dd className="mt-1 text-white">JSON over HTTPS</dd>
            </div>
            <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="text-xs text-slate-400">Authentication</dt>
              <dd className="mt-1 font-mono text-white">X-Payvify-Key</dd>
            </div>
            <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800">
              <dt className="text-xs text-slate-400">Last updated</dt>
              <dd className="mt-1 text-white">
                <time dateTime={DOCS_UPDATED_AT}>30 November 2026</time>
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center gap-3">
            <Link href={INTEGRATIONS_HUB_PATH} className="btn-primary-fintech px-4 py-2.5 rounded-xl text-sm">
              <Layers className="w-4 h-4" aria-hidden="true" />
              <span>Plugins and guides for your platform</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
            <Link href={WOOCOMMERCE_DOCS_PATH} className="btn-secondary-fintech px-4 py-2.5 rounded-xl text-sm">
              <span>WooCommerce plugin</span>
            </Link>
          </div>

          <nav aria-label="On this page">
            <ul className="flex flex-wrap gap-2">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className="inline-flex px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-900 border border-slate-800 text-slate-300 hover:text-white hover:border-emerald-500/40"
                  >
                    {s.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </header>

        {/* Authentication */}
        <section aria-labelledby="authentication" className="space-y-5 scroll-mt-24">
          <SectionTitle id="authentication" icon={KeyRound}>
            Authentication
          </SectionTitle>
          <div className={`${proseClass} space-y-3`}>
            <p>
              Every store has its own API key, <code className="font-mono text-emerald-300">pvf_live_</code>{" "}
              followed by 48 hex characters, and its own webhook secret,{" "}
              <code className="font-mono text-emerald-300">whsec_</code> followed by 48 hex characters. Both are in
              Dashboard &gt; Developers, where you can also rotate them; the old value stops working at once.
            </p>
            <p>
              Send the key in the <code className="font-mono text-emerald-300">X-Payvify-Key</code> header of{" "}
              <code className="font-mono">POST /api/v1/invoices</code>. Call the API from your server only, never
              from a browser or a mobile app: anyone who has the key can create invoices for your store. Reading an
              invoice needs no key.
            </p>
            <p>
              A missing key, a key that does not start with <code className="font-mono">pvf_live_</code> and a key
              that belongs to no store all get <strong className="text-white">401</strong>. When the account that
              owns the store is suspended, the answer is <strong className="text-white">403</strong>.
            </p>
          </div>
        </section>

        {/* Create an invoice */}
        <section aria-labelledby="create-invoice" className={sectionClass} data-tour="docs-create-invoice">
          <SectionTitle id="create-invoice" icon={Code2}>
            Create an invoice
          </SectionTitle>
          <Endpoint method="POST" path="/api/v1/invoices" />
          <p className={proseClass}>
            Creates an invoice and returns its payment page. Send a JSON body with{" "}
            <code className="font-mono">Content-Type: application/json</code>. Leaving out{" "}
            <code className="font-mono text-emerald-300">network</code> and{" "}
            <code className="font-mono text-emerald-300">currency</code> lets the customer choose the coin, which
            is what the store plugins do by default.
          </p>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <CodeBlock
              title="The customer chooses the coin"
              code={CURL_CREATE_CUSTOMER_CHOICE}
              label="cURL request that creates an invoice whose customer chooses the coin"
            />
            <CodeBlock
              title="A fixed network and coin"
              code={CURL_CREATE_FIXED}
              label="cURL request that creates an invoice for USDC on Base"
            />
          </div>

          <h3 id="create-invoice-fields" className="text-lg font-bold text-white pt-2">
            Request fields
          </h3>
          <div tabIndex={0} role="region" aria-labelledby="create-invoice-fields" className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th scope="col">Field</th>
                  <th scope="col">Type</th>
                  <th scope="col">Required</th>
                  <th scope="col">What it does</th>
                </tr>
              </thead>
              <tbody>
                {ref.fields.map((field) => (
                  <tr key={field.name}>
                    <th scope="row" className="font-mono text-xs text-emerald-300 align-top">
                      {field.name}
                    </th>
                    <td className="font-mono text-xs align-top whitespace-nowrap">{field.type}</td>
                    <td className="text-xs align-top">{field.required}</td>
                    <td className="text-xs leading-relaxed min-w-[18rem]">
                      <Rich text={field.description} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={proseClass}>
            {t(
              "An invoice can be paid during the platform's invoice window, {{invoice_expiry}} by default, counted from its creation, or for an open amount from the moment the customer enters it. There is no per-invoice expiry, cancel URL or customer email field; fields not listed above are ignored. The"
            )}{" "}
            <code className="font-mono">metadata</code> limit is {METADATA_LIMIT_CHARS.toLocaleString("en-US")}{" "}
            characters of JSON.
          </p>
        </section>

        {/* Networks and coins */}
        <section aria-labelledby="networks-and-coins" className={sectionClass}>
          <SectionTitle id="networks-and-coins" icon={Layers}>
            Networks and coins
          </SectionTitle>
          <p className={proseClass}>
            The {rails.length} pairs a customer can pay with, in the order the payment page shows them. Use the
            values in the second and third columns for <code className="font-mono">network</code> and{" "}
            <code className="font-mono">currency</code>. Coins with a market price (SOL, BTC, ETH, POL, BNB, LTC,
            DOGE and TRX) are converted at the live rate when the coin is chosen, and the customer sends exactly the
            amount shown.
            {anyPaused
              ? " Pairs marked Paused are switched off by Payvify for now: an invoice for one is refused with 503 COIN_PAUSED, or CHAIN_PAUSED when its whole network is off, until it is switched back on."
              : null}
          </p>
          <div tabIndex={0} role="region" aria-labelledby="networks-and-coins" className="table-wrapper">
            <table>
              <caption className="sr-only">
                {defaultConfirmations
                  ? "Every network and coin pair, with its API values, token standard, how the fee is collected and the default number of confirmations."
                  : "Every network and coin pair, with its API values, token standard, how the fee is collected and the number of confirmations the platform requires."}
              </caption>
              <thead>
                <tr>
                  <th scope="col">Network</th>
                  <th scope="col">network</th>
                  <th scope="col">currency</th>
                  <th scope="col">Standard</th>
                  <th scope="col">Fee collected</th>
                  <th scope="col">Confirmations</th>
                </tr>
              </thead>
              <tbody>
                {rails.map((row) => (
                  <tr key={`${row.network}:${row.currency}`}>
                    <th scope="row" className="text-xs whitespace-nowrap">
                      {row.networkName}
                      {row.paused ? (
                        <span className="ml-2 px-1.5 py-0.5 rounded-md bg-carbon-950 border border-slate-500/50 text-[11px] font-semibold text-slate-200">
                          {PAUSED_BADGE_LABEL}
                        </span>
                      ) : null}
                    </th>
                    <td className="font-mono text-xs text-emerald-300">{row.network}</td>
                    <td className="font-mono text-xs text-emerald-300">{row.currency}</td>
                    <td className="text-xs whitespace-nowrap">{row.standard}</td>
                    <td className={`text-xs ${row.feeCollection === "Fee balance" ? "text-amber-200" : ""}`}>
                      {row.feeCollection}
                    </td>
                    <td className="text-xs font-mono">{row.confirmations}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={`${proseClass} space-y-3`}>
            <p>
              <strong className="text-white">How the fee is collected.</strong>
              {t(
                " USDC and USDT on Base, Polygon, Arbitrum One and BNB Smart Chain go through PayvifyRouter, a contract that sends your share to your address and the platform fee ({{fee_percent}} by default) to Payvify in the same transaction; the contract caps its own fee at 5%. On Solana one transaction carries both transfers. On Bitcoin, Litecoin, Dogecoin and TRON, and for ETH, POL and BNB sent as native coins, the whole payment goes to your address and the fee is added to your fee balance. When the balance reaches its limit, "
              )}
              {feeLimit} by default, those
              coins pause until you pay it in USDC or USDT from the dashboard. Payvify can set a different limit for
              your account; the dashboard always shows the limit that applies to you.
            </p>
            <p>
              EURC on Base goes through PayvifyRouter only when the contract lists the EURC token. Otherwise it is
              paid to your address in full, its fee is added to your fee balance and it pauses with those coins when
              the balance reaches its limit.
            </p>
            <p>
              {defaultConfirmations
                ? "Confirmation counts are the defaults; the platform can require more."
                : "Confirmation counts are the ones the platform requires at the moment."}{" "}
              ETH, POL and BNB payments are matched by their transaction hash: the payment page records it when the
              customer pays from a browser wallet, and asks for it when they pay by QR code or from an exchange.
            </p>
          </div>
        </section>

        {/* Customer choice */}
        <section aria-labelledby="customer-choice" className={sectionClass}>
          <SectionTitle id="customer-choice" icon={ListChecks}>
            Customer-choice checkout
          </SectionTitle>
          <div className={`${proseClass} space-y-3`}>
            <p>
              Leave out <code className="font-mono text-emerald-300">network</code>,{" "}
              <code className="font-mono text-emerald-300">currency</code> or both, and the customer chooses on
              the payment page. Whatever you do send limits the choice:{" "}
              <code className="font-mono">&quot;currency&quot;: &quot;USDC&quot;</code> alone lets the customer
              pick the network for USDC, <code className="font-mono">&quot;network&quot;: &quot;solana&quot;</code>{" "}
              alone lets them pick a coin on Solana.
            </p>
            <p>
              The customer is offered every pair that is switched on, that your store has a payout address for,
              whose limits include the amount and that your fee balance does not pause, in the order of the table
              above. If none qualifies, the request is refused and the answer says why (see Errors).
            </p>
            <p>
              The response has <code className="font-mono">&quot;checkout_mode&quot;: &quot;customer_selects_rail&quot;</code>,
              the pairs on offer in <code className="font-mono">customer_choice.offered</code> and{" "}
              <code className="font-mono">&quot;payment_instructions&quot;: null</code>. Until the customer chooses,
              reading the invoice returns <code className="font-mono">&quot;network&quot;: null</code> and{" "}
              <code className="font-mono">&quot;rail_selected&quot;: false</code>. Each choice prices the invoice as
              a fixed one would be priced (an amount in euros is converted at that moment), and the customer can
              change it until a payment is seen, up to 12 times an hour. The webhook is the same as for a fixed
              invoice.
            </p>
          </div>
        </section>

        {/* Responses */}
        <section aria-labelledby="responses" className={sectionClass}>
          <SectionTitle id="responses" icon={Code2}>
            Responses
          </SectionTitle>
          <div className={`${proseClass} space-y-3`}>
            <p>
              <strong className="text-white">201 Created</strong> for a new invoice,{" "}
              <strong className="text-white">200 OK</strong> when an open invoice for the same order is returned
              instead (see Repeating a request). The body has one of two shapes, told apart by{" "}
              <code className="font-mono">checkout_mode</code>. Both begin with the same fields.
            </p>
            <p>
              Rely on <code className="font-mono text-emerald-300">invoice_id</code>,{" "}
              <code className="font-mono text-emerald-300">payment_url</code> and{" "}
              <code className="font-mono text-emerald-300">expires_at</code>: store the invoice id with the order,
              send the customer to the payment URL, and treat the rest as information that may grow.
            </p>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <CodeBlock
              title='checkout_mode "customer_selects_rail"'
              code={prettyJson(RESPONSE_CUSTOMER_CHOICE_EXAMPLE)}
              label="Example response for an invoice whose customer chooses the coin"
            />
            <CodeBlock
              title='checkout_mode "fixed"'
              code={prettyJson(RESPONSE_FIXED_EXAMPLE)}
              label="Example response for an invoice with a fixed network and coin"
            />
          </div>
          <p className={proseClass}>
            <code className="font-mono">payment_instructions</code> holds what the payment page needs to build the
            transaction: amounts in coin units (<code className="font-mono">pay_amount_units</code> is the exact
            integer amount in the token&apos;s smallest unit), the token contract and, when the fee is split, the
            router. An integration does not need to read it.
          </p>
        </section>

        {/* Idempotency */}
        <section aria-labelledby="repeating-requests" className={sectionClass}>
          <SectionTitle id="repeating-requests" icon={ListChecks}>
            Repeating a request
          </SectionTitle>
          <div className={`${proseClass} space-y-3`}>
            <p>
              Retrying a request after a timeout is safe when you send exactly the same body. If the store already
              has an invoice for the same <code className="font-mono">order_id</code> that is still pending and not
              expired, that invoice is returned with <strong className="text-white">HTTP 200</strong> instead of a
              second one being created, but only when the whole request matches it: the same{" "}
              <CodeList items={IDEMPOTENCY_MATCH_FIELDS} />. For <code className="font-mono">network</code> and{" "}
              <code className="font-mono">currency</code>, leaving them out matches an earlier request that also
              left them out. Two identical requests at the same moment also produce one invoice.
            </p>
            <p>
              Anything else creates a new invoice with 201: a change to any of those fields, such as another amount,
              coin, <code className="font-mono">callback_url</code> or <code className="font-mono">metadata</code>, or
              an earlier invoice that has expired or whose payment is already being confirmed. Keep reusing the
              stored invoice yourself while it is open, as the store plugins do.
            </p>
          </div>
        </section>

        {/* GET */}
        <section aria-labelledby="invoice-status" className={sectionClass}>
          <SectionTitle id="invoice-status" icon={Gauge}>
            Read an invoice
          </SectionTitle>
          <Endpoint method="GET" path="/api/v1/invoices/{invoice_id}" />
          <div className={`${proseClass} space-y-3`}>
            <p>
              No key is needed. Each request first checks the blockchain for this invoice, so polling it detects a
              payment even when webhooks cannot reach you, and moves a confirming invoice to paid once it has enough
              confirmations. An unknown id gets 404 with{" "}
              <code className="font-mono">{`{"error": "Invoice not found."}`}</code>.
            </p>
            <p>
              Poll every 30 to 60 seconds while an order waits and stop when the invoice is paid or expired. If
              customers may pay late, check expired invoices now and then for 26 hours (see Statuses). Once a coin
              is chosen, the answer also carries the chain, token and router fields the payment page uses.
            </p>
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <CodeBlock
              title="Before the customer has chosen (complete)"
              code={prettyJson(STATUS_AWAITING_CHOICE_EXAMPLE)}
              label="Example status of an invoice waiting for the customer to choose a coin"
            />
            <CodeBlock
              title="Paid (the fields an integration reads)"
              code={prettyJson(STATUS_PAID_EXAMPLE)}
              label="Example status of a paid invoice, main fields"
            />
          </div>
          <CodeBlock title="Polling in Node.js" code={NODE_POLL_SAMPLE} label="Node.js example that reads an invoice" />
        </section>

        {/* Statuses */}
        <section aria-labelledby="statuses" className={sectionClass}>
          <SectionTitle id="statuses" icon={ListChecks}>
            Statuses
          </SectionTitle>
          <div tabIndex={0} role="region" aria-labelledby="statuses" className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th scope="col">status</th>
                  <th scope="col">What it means</th>
                </tr>
              </thead>
              <tbody>
                {ref.statuses.map((s) => (
                  <tr key={s.status}>
                    <th scope="row" className="font-mono text-xs text-emerald-300 align-top">
                      {s.status}
                    </th>
                    <td className="text-xs leading-relaxed">
                      <Rich text={s.meaning} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={proseClass}>
            There is no underpaid, overpaid or cancelled status. An underpayment never matches an invoice: it stays
            pending and then expires, and nothing is marked paid. Whatever the customer sent is already in your
            wallet, so a refund is sent by you. Ask customers to send exactly the amount shown; Payvify does not
            return differences.
          </p>
        </section>

        {/* Webhooks */}
        <section aria-labelledby="webhooks" className={sectionClass} data-tour="docs-webhooks">
          <SectionTitle id="webhooks" icon={Webhook}>
            Webhooks
          </SectionTitle>
          <div className={`${proseClass} space-y-3`}>
            <h3 className="text-lg font-bold text-white">When they are sent</h3>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                <code className="font-mono text-emerald-300">invoice.paid</code>, when an invoice becomes paid.
                This is the only event sent on its own; expiry sends none.
              </li>
              <li>
                Resend in your dashboard delivery log sends the invoice&apos;s current status, so{" "}
                <code className="font-mono">invoice.pending</code>, <code className="font-mono">invoice.confirming</code>{" "}
                or <code className="font-mono">invoice.expired</code> can arrive that way. Act only on paid.
              </li>
              <li>
                Send test webhook in Dashboard &gt; Developers sends a signed sample{" "}
                <code className="font-mono">invoice.paid</code> to the store&apos;s webhook URL. It carries{" "}
                <code className="font-mono">&quot;test&quot;: true</code> as its last key and an{" "}
                <code className="font-mono">invoice_id</code> starting with{" "}
                <code className="font-mono">inv_test_</code>. Answer it with 2xx and change no order.
              </li>
              <li>A payment of your own fee balance never sends a webhook.</li>
            </ul>

            <h3 className="text-lg font-bold text-white pt-2">How they are delivered</h3>
            <ul className="list-disc pl-5 space-y-1.5">
              <li>
                A POST to the invoice&apos;s <code className="font-mono">callback_url</code>, or the store&apos;s
                webhook URL when the invoice has none. Only public hosts are called.
              </li>
              <li>
                Your endpoint must answer with a 2xx status within {WEBHOOK_TIMEOUT_SECONDS} seconds. Redirects are
                not followed: a 3xx counts as a failure, so use the final URL.
              </li>
              <li>
                Up to {WEBHOOK_TOTAL_ATTEMPTS} attempts in total. After a failure the next attempt waits about{" "}
                {retryWaits.join(", ").replace(/, ([^,]*)$/, " and $1")} after the previous one. Retries run every{" "}
                {WEBHOOK_SWEEP_EVERY_MINUTES} minutes, so each happens at the first run after its wait; the first
                two usually come 15 to 30 minutes after the failure.
              </li>
              <li>
                Retries stop once a delivery of that event succeeds. Manual resends count towards the{" "}
                {WEBHOOK_TOTAL_ATTEMPTS}. Each attempt is signed with the store&apos;s secret at that moment, so
                after a rotation retries use the new secret.
              </li>
            </ul>
          </div>

          <h3 id="webhook-headers" className="text-lg font-bold text-white pt-2">
            Headers
          </h3>
          <div tabIndex={0} role="region" aria-labelledby="webhook-headers" className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th scope="col">Header</th>
                  <th scope="col">Value</th>
                  <th scope="col">Meaning</th>
                </tr>
              </thead>
              <tbody>
                {ref.headers.map((h) => (
                  <tr key={h.name}>
                    <th scope="row" className="font-mono text-xs text-emerald-300 whitespace-nowrap align-top">
                      {h.name}
                    </th>
                    <td className="font-mono text-xs whitespace-nowrap align-top">{h.value}</td>
                    <td className="text-xs leading-relaxed min-w-[16rem]">
                      <Rich text={h.description} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 id="webhook-body" className="text-lg font-bold text-white pt-2">
            Body
          </h3>
          <p className={proseClass}>
            One JSON object with these {ref.bodyFields.length} keys, always in this order. New keys may be
            added at the end; ignore keys you do not know.
          </p>
          <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
            <div tabIndex={0} role="region" aria-labelledby="webhook-body" className="table-wrapper lg:col-span-3">
              <table>
                <thead>
                  <tr>
                    <th scope="col">Key</th>
                    <th scope="col">Type</th>
                    <th scope="col">Meaning</th>
                  </tr>
                </thead>
                <tbody>
                  {ref.bodyFields.map((f) => (
                    <tr key={f.name}>
                      <th scope="row" className="font-mono text-xs text-emerald-300 align-top">
                        {f.name}
                      </th>
                      <td className="font-mono text-xs whitespace-nowrap align-top">{f.type}</td>
                      <td className="text-xs leading-relaxed min-w-[14rem]">
                        <Rich text={f.description} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="lg:col-span-2 min-w-0">
              <CodeBlock
                title="invoice.paid"
                code={prettyJson(WEBHOOK_BODY_EXAMPLE)}
                label="Example body of an invoice.paid webhook"
              />
            </div>
          </div>
        </section>

        {/* Verification */}
        <section aria-labelledby="verify-webhooks" className={sectionClass}>
          <SectionTitle id="verify-webhooks" icon={Webhook}>
            Verify a webhook
          </SectionTitle>
          <ol className={`${proseClass} list-decimal pl-5 space-y-1.5`}>
            <li>
              Refuse to verify without the secret. When the variable is missing or does not start with{" "}
              <code className="font-mono">whsec_</code>, stop: an HMAC keyed with an empty value can be computed by
              anyone, so a check that runs without the secret accepts forged webhooks. The samples below refuse to
              start, or answer 500. PHP-FPM clears the environment by default: pass the secret with{" "}
              <code className="font-mono">env[PAYVIFY_WEBHOOK_SECRET]</code> in the pool file.
            </li>
            <li>Read the raw body before any JSON parsing; a re-encoded body has a different signature.</li>
            <li>
              Compute <code className="font-mono">sha256=</code> plus the hex HMAC-SHA256 of the raw body, keyed with
              the full <code className="font-mono">whsec_...</code> secret, and compare it with{" "}
              <code className="font-mono">X-Payvify-Signature</code> in constant time. Compare bytes, and check that
              the lengths are equal first: some constant-time functions, such as Node&apos;s{" "}
              <code className="font-mono">timingSafeEqual</code>, throw on inputs of different lengths. Answer 401
              when they differ.
            </li>
            <li>
              Refuse the delivery when <code className="font-mono">timestamp</code> is missing or more than{" "}
              {WEBHOOK_TIMESTAMP_WINDOW_MINUTES} minutes from your clock, so an old delivery cannot be replayed.
            </li>
            <li>
              Answer 200 to a test (<code className="font-mono">&quot;test&quot;: true</code>) and to any status
              other than <code className="font-mono">paid</code>, changing nothing.
            </li>
            <li>
              Find the order by <code className="font-mono">order_id</code> and require that{" "}
              <code className="font-mono">invoice_id</code> is the invoice you stored for it.
            </li>
            <li>
              Check the amount: <code className="font-mono">requested_amount</code> in{" "}
              <code className="font-mono">amount_currency</code> when it is set, otherwise{" "}
              <code className="font-mono">base_amount</code> in US dollars, against the order total.
            </li>
            <li>
              Mark the order paid once. Deliveries can repeat, so change it only while it is still awaiting payment,
              then answer 2xx quickly and do slow work afterwards.
            </li>
          </ol>
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
            <CodeBlock title="Node.js (Express)" code={NODE_WEBHOOK_SAMPLE} label="Node.js webhook verification example" />
            <CodeBlock title="PHP" code={PHP_WEBHOOK_SAMPLE} label="PHP webhook verification example" />
            <CodeBlock title="Python (Flask)" code={PYTHON_WEBHOOK_SAMPLE} label="Python webhook verification example" />
          </div>
        </section>

        {/* Errors */}
        <section aria-labelledby="errors" className={sectionClass}>
          <SectionTitle id="errors" icon={TriangleAlert}>
            Errors
          </SectionTitle>
          <p className={proseClass}>
            Errors are JSON: <code className="font-mono">error</code> is a sentence you can log or show,{" "}
            <code className="font-mono">code</code> is present where a program should tell cases apart, and{" "}
            <code className="font-mono">issues</code> comes with validation errors. These are the answers of{" "}
            <code className="font-mono">POST /api/v1/invoices</code>.
          </p>
          <div tabIndex={0} role="region" aria-labelledby="errors" className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th scope="col">HTTP</th>
                  <th scope="col">code</th>
                  <th scope="col">When</th>
                </tr>
              </thead>
              <tbody>
                {ref.errors.map((e, i) => (
                  <tr key={`${e.status}-${e.code}-${i}`}>
                    <th scope="row" className="font-mono text-xs align-top">
                      {e.status}
                    </th>
                    <td className="font-mono text-xs text-emerald-300 align-top whitespace-nowrap">
                      {e.code || <span className="text-slate-400">none</span>}
                    </td>
                    <td className="text-xs leading-relaxed min-w-[16rem]">
                      <Rich text={e.when} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={proseClass}>
            A 503 means nothing is wrong with your request: offer another payment method or try again later. A 400
            with <code className="font-mono">FEE_BALANCE_DUE</code> clears as soon as the fee balance is paid.
          </p>
        </section>

        {/* Rate limits */}
        <section aria-labelledby="rate-limits" className={sectionClass}>
          <SectionTitle id="rate-limits" icon={Gauge}>
            Rate limits
          </SectionTitle>
          <div tabIndex={0} role="region" aria-labelledby="rate-limits" className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th scope="col">Endpoint</th>
                  <th scope="col">Limit</th>
                  <th scope="col">Notes</th>
                </tr>
              </thead>
              <tbody>
                {ref.rateLimits.map((r) => (
                  <tr key={r.endpoint}>
                    <th scope="row" className="font-mono text-xs whitespace-nowrap align-top">
                      {r.endpoint}
                    </th>
                    <td className="text-xs whitespace-nowrap align-top">{r.limit}</td>
                    <td className="text-xs leading-relaxed min-w-[14rem]">{r.note}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={proseClass}>Over the limit, the answer is 429. Wait and retry rather than retrying at once.</p>
        </section>

        {/* Testing */}
        <section aria-labelledby="testing" className={sectionClass} data-tour="docs-testing">
          <SectionTitle id="testing" icon={FlaskConical}>
            Testing
          </SectionTitle>
          <p className={proseClass}>
            payvify.io has no testnet: an invoice for <code className="font-mono">base_sepolia</code> is refused.
            Test the real thing, for a few cents:
          </p>
          <ol className={`${proseClass} list-decimal pl-5 space-y-1.5`}>
            <li>
              {t(
                `Create a $1 invoice, with the API or as a payment link in the dashboard, and pay it yourself with USDC on Base or Solana. The network fee is under a cent and the {{fee_percent}} fee ${feeOnOneDollarText(settingsText.feePercent)}, and the payment page, the on-chain checks and the webhook behave exactly as they will for your customers.`
              )}
            </li>
            <li>
              Save your endpoint as the webhook URL in Dashboard &gt; Developers, then use Send test webhook there to
              exercise your handler without paying: the test goes to the saved URL. The dashboard shows the HTTP
              status and the start of what your endpoint answered.
            </li>
            <li>Resend a real delivery from the delivery log after you change your handler.</li>
            <li>Sign bodies of your own with your secret and the code above to unit-test the handler.</li>
          </ol>
        </section>

        {/* Other endpoints */}
        <section aria-labelledby="other-endpoints" className={sectionClass}>
          <SectionTitle id="other-endpoints" icon={Code2}>
            Other endpoints
          </SectionTitle>
          <div className="space-y-4">
            <Endpoint method="POST" path="/api/v1/invoices/{invoice_id}" />
            <p className={proseClass}>
              The actions of the payment page: submit a transaction hash, enter an open amount, choose or reset the
              coin. No key is needed and an integration does not need them.
            </p>
            <Endpoint method="POST" path="/api/verify-payment" />
            <p className={proseClass}>
              Checks a transaction hash on-chain for an invoice. The JSON body has{" "}
              <code className="font-mono">invoice_id</code>, <code className="font-mono">tx_hash</code>,{" "}
              <code className="font-mono">network</code> and, optionally,{" "}
              <code className="font-mono">payer_wallet</code>. The payment page calls it; an integration does not
              need it. It refuses a malformed hash (<code className="font-mono">MALFORMED_TX_HASH</code>), a hash on
              another network (<code className="font-mono">WRONG_NETWORK</code>), a transaction that already paid
              another invoice (<code className="font-mono">TX_REPLAY_REJECTED</code>) and an invoice that is already
              paid (<code className="font-mono">INVOICE_ALREADY_PAID</code>).
            </p>
          </div>
        </section>

        {/* Integrations */}
        <section aria-labelledby="integrations" className={sectionClass}>
          <SectionTitle id="integrations" icon={Layers}>
            Integrations
          </SectionTitle>
          <p className={proseClass}>
            The store plugins do all of this for you, including the status check when webhooks are blocked. The
            code guides have complete samples for each language.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
              <h3 className="text-sm font-bold text-white">Store plugins</h3>
              <ul className="flex flex-wrap gap-2">
                {plugins.map((e) => (
                  <li key={e.slug}>
                    <Link
                      href={integrationHref(e)}
                      className="inline-flex px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-950 border border-slate-800 text-slate-200 hover:text-white hover:border-emerald-500/40"
                    >
                      {e.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
            <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
              <h3 className="text-sm font-bold text-white">Code guides</h3>
              <ul className="flex flex-wrap gap-2">
                {codeGuides.map((e) => (
                  <li key={e.slug}>
                    <Link
                      href={integrationHref(e)}
                      className="inline-flex px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-950 border border-slate-800 text-slate-200 hover:text-white hover:border-emerald-500/40"
                    >
                      {e.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <Link
            href={INTEGRATIONS_HUB_PATH}
            className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-400 hover:text-emerald-300"
          >
            <span>Every integration, including payment links and website builders</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </section>

        <FaqAccordion title="Developer questions" items={[...ref.faqs]} />
      </div>
    </>
  );
}
