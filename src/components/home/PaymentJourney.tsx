import React from "react";
import { applySettingsTextDeep, type SettingsTextValues } from "@/lib/settings-text";

// Settings tokens ({{coin_count}}, {{network_count}}) count the coins and
// networks switched on in the super admin.
const STEPS: Array<{ title: string; body: string; detail: string }> = [
  {
    title: "You create an invoice",
    body:
      "Set the amount in dollars or euros from a payment link in your dashboard, a store plugin such as WooCommerce, or the REST API. Payvify gives the invoice its own hosted payment page.",
    detail: "POST /api/v1/invoices",
  },
  {
    title: "Your customer picks a coin",
    body:
      "They choose from the coins and networks you accept. Coins with a market price, such as BTC or SOL, are converted at the live rate, and the page shows the exact amount, the address and a QR code.",
    detail: "{{coin_count}} assets on {{network_count}} networks",
  },
  {
    title: "The money goes straight to you",
    body:
      "The customer pays from their own wallet to yours. Payvify never holds the money, so there is no balance to withdraw, no payout schedule and nothing that can be frozen.",
    detail: "Held by Payvify: $0.00",
  },
  {
    title: "Payvify confirms and notifies you",
    body:
      "Payvify checks the transaction on-chain: the right token, the exact amount, your address and enough confirmations. Then it marks the invoice paid and sends your server a signed webhook.",
    detail: "invoice.paid, signed HMAC-SHA256",
  },
];

/**
 * The four steps of a payment, joined by a line that fills in as the section
 * scrolls through the viewport (a CSS scroll-driven animation; static where
 * unsupported or when reduced motion is preferred). `settingsText` holds the
 * values set in the super admin (getSettingsTextValues).
 */
export function PaymentJourney({ settingsText }: { settingsText: SettingsTextValues }) {
  const steps = applySettingsTextDeep(STEPS, settingsText);
  return (
    <section aria-labelledby="journey-heading" className="cv-auto scroll-mt-24">
      <div className="max-w-3xl">
        <h2 id="journey-heading" className="pv-h2">
          How a payment reaches your wallet
        </h2>
        <p className="pv-lead">
          The same four steps on every network. At no point does the money wait in a Payvify
          account between your customer and you.
        </p>
      </div>

      <div className="pv-journey">
        <span className="pv-journey-track" aria-hidden="true">
          <span className="pv-journey-fill" />
        </span>
        <ol className="pv-journey-steps">
          {steps.map((step, index) => (
            <li key={step.title} className="pv-journey-step">
              <span className="pv-journey-marker" aria-hidden="true">
                {index + 1}
              </span>
              <h3 className="text-lg font-bold text-white">{step.title}</h3>
              <p className="mt-2 text-sm text-slate-300 leading-relaxed">{step.body}</p>
              <p className="mt-3 text-xs text-emerald-300/90">
                <code className="font-mono">{step.detail}</code>
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
