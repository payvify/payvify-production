import React from "react";
import { ArrowDown, ArrowRight } from "lucide-react";
import type { IntegrationCategory, IntegrationMethod } from "@/lib/integrations/types";
import { applySettingsText, type SettingsTextValues } from "@/lib/settings-text";

interface FlowNode {
  title: string;
  text: string;
  tone: "neutral" | "payvify" | "wallet" | "signal" | "done";
}

/** The five stages of a payment for one kind of integration. */
export function flowNodesFor(method: IntegrationMethod, category: IntegrationCategory): FlowNode[] {
  const payPage: FlowNode = {
    title: "Payvify payment page",
    text: "The customer picks a coin and pays from their own wallet.",
    tone: "payvify",
  };
  const wallet: FlowNode = {
    title: "Your wallet",
    text: "The payment arrives directly. Payvify never holds it.",
    tone: "wallet",
  };
  if (method === "payment-link") {
    return [
      { title: "Your link or button", text: "The customer opens it on your site, in a message or from a QR code.", tone: "neutral" },
      payPage,
      wallet,
      { title: "Your Payvify dashboard", text: "The payment shows as paid, with the note you set.", tone: "signal" },
      { title: "You complete the sale", text: "Match the payment by its note, then deliver.", tone: "done" },
    ];
  }
  if (method === "api" || method === "sdk") {
    return [
      { title: "Your checkout", text: "Your server creates an invoice with your API key.", tone: "neutral" },
      payPage,
      wallet,
      { title: "Signed webhook", text: "Payvify posts the paid invoice to your callback URL.", tone: "signal" },
      { title: "Order marked paid", text: "Your code checks the signature, the invoice and the amount.", tone: "done" },
    ];
  }
  const billing = category === "billing";
  return [
    {
      title: billing ? "Client invoice" : "Your checkout",
      text: billing ? "The client chooses to pay the invoice in crypto." : "The customer chooses Pay with crypto.",
      tone: "neutral",
    },
    payPage,
    wallet,
    { title: "Signed webhook", text: "Payvify tells your store the invoice is paid.", tone: "signal" },
    {
      title: billing ? "Invoice marked paid" : "Order marked paid",
      text: "The plugin checks the signature and the amount first.",
      tone: "done",
    },
  ];
}

/**
 * The fee sentence under the flow of every plugin and API page. It quotes
 * the platform fee as the {{fee_percent}} settings token: PaymentFlowFigure
 * replaces it with the fee set in the super admin (settings-text.ts).
 */
export const FLOW_FEE_CAPTION =
  "The {{fee_percent}} fee is split off inside the payment for USDC and USDT on the EVM networks and for every Solana coin; on Bitcoin, Litecoin, Dogecoin, TRON and the native coins ETH, POL and BNB you receive the full amount and the fee is added to your fee balance. EURC on Base is split inside the payment only when the Payvify router contract lists EURC; otherwise its fee goes on your fee balance too.";

const TONE_CLASS: Record<FlowNode["tone"], string> = {
  neutral: "border-white/[0.1] bg-carbon-900",
  payvify: "border-cyan-500/35 bg-cyan-950/20",
  wallet: "border-emerald-500/45 bg-emerald-950/30",
  signal: "border-sky-500/30 bg-carbon-900",
  done: "border-emerald-500/30 bg-carbon-900",
};

const NUMBER_CLASS: Record<FlowNode["tone"], string> = {
  neutral: "text-slate-300 border-white/[0.15]",
  payvify: "text-cyan-200 border-cyan-500/40",
  wallet: "text-emerald-200 border-emerald-500/50",
  signal: "text-sky-200 border-sky-500/40",
  done: "text-emerald-200 border-emerald-500/40",
};

/**
 * "How the payment flows": customer, Payvify payment page, the merchant's
 * wallet, the signal back, the order. An ordered list, so the sequence is
 * announced by screen readers; the arrows are decorative. Pure CSS layout:
 * nothing moves after the page loads. `settingsText` holds the current super
 * admin values (getSettingsTextValues on the server) for the fee caption.
 */
export function PaymentFlowFigure({
  name,
  method,
  category,
  settingsText,
}: {
  name: string;
  method: IntegrationMethod;
  category: IntegrationCategory;
  settingsText: SettingsTextValues;
}) {
  const nodes = flowNodesFor(method, category);
  const captionId = `flow-caption-${method}`;
  return (
    <figure aria-labelledby={captionId} className="space-y-4" data-tour="integration-flow">
      <ol className="grid grid-cols-1 lg:grid-cols-5 gap-4 lg:gap-5">
        {nodes.map((node, i) => (
          <li
            key={node.title}
            className={`relative p-4 rounded-2xl border ${TONE_CLASS[node.tone]} flex lg:flex-col gap-3 lg:gap-2`}
          >
            <span
              aria-hidden="true"
              className={`shrink-0 w-7 h-7 rounded-full border bg-carbon-950 flex items-center justify-center font-mono text-xs font-bold ${NUMBER_CLASS[node.tone]}`}
            >
              {i + 1}
            </span>
            <div className="min-w-0 space-y-1">
              <p className="text-sm font-bold text-white leading-snug">{node.title}</p>
              <p className="text-xs text-slate-300 leading-relaxed">{node.text}</p>
            </div>
            {i < nodes.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute z-10 left-1/2 -bottom-5 -translate-x-1/2 lg:left-auto lg:bottom-auto lg:-right-[1.375rem] lg:top-1/2 lg:-translate-y-1/2 lg:translate-x-0 w-6 h-6 rounded-full bg-carbon-950 border border-white/[0.12] flex items-center justify-center text-emerald-400"
              >
                <ArrowDown className="w-3.5 h-3.5 lg:hidden" />
                <ArrowRight className="w-3.5 h-3.5 hidden lg:block" />
              </span>
            )}
          </li>
        ))}
      </ol>
      <figcaption id={captionId} className="text-xs text-slate-400 leading-relaxed max-w-3xl">
        How a payment flows with {name}.{" "}
        {method === "payment-link"
          ? "No message reaches your website with this method, so orders elsewhere are not updated automatically."
          : applySettingsText(FLOW_FEE_CAPTION, settingsText)}
      </figcaption>
    </figure>
  );
}
