"use client";

import { useEffect, useMemo, useState } from "react";
import { ArrowRight, Clock, Loader2, Network } from "lucide-react";
import type { CustomerRailOption } from "@/lib/invoices";
import { isPriceQuotedCurrency } from "@/lib/chain-constants";
import { AmountDueLine } from "./CheckoutSafety";
import { PayvifyLogo } from "./PayvifyLogo";

/**
 * The first part of the checkout for an invoice that leaves the network and
 * coin to the customer: step 1 picks the network, step 2 the coin. The choice
 * prices the invoice on the server; the page then reloads into the normal
 * checkout, where the choice can still be changed until a payment is made.
 */

export interface RailChoiceInvoice {
  invoice_id: string;
  order_id: string;
  description: string | null;
  merchant_name: string;
  status: "pending" | "confirming" | "paid" | "expired";
  base_amount: number;
  amount_currency: "USD" | "EUR";
  requested_amount: number | null;
  allow_open_amount: boolean;
  expires_at: string;
}

function useCountdown(expiresAt: string): number {
  const [now, setNow] = useState<number>(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return Math.max(0, Math.floor((Date.parse(expiresAt) - now) / 1000));
}

function formatRemaining(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  if (days >= 1) return `${days} day${days === 1 ? "" : "s"}`;
  const h = Math.floor(seconds / 3600);
  const m = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const s = String(seconds % 60).padStart(2, "0");
  return h > 0 ? `${h}:${m}:${s}` : `${m}:${s}`;
}

export function RailSelector({
  invoice,
  options,
}: {
  invoice: RailChoiceInvoice;
  options: CustomerRailOption[];
}) {
  const networks = useMemo(() => {
    const byNetwork = new Map<string, CustomerRailOption[]>();
    for (const option of options) {
      const list = byNetwork.get(option.network) || [];
      list.push(option);
      byNetwork.set(option.network, list);
    }
    return Array.from(byNetwork.entries()).map(([network, list]) => ({
      network,
      name: list[0].network_name,
      standards: Array.from(new Set(list.map((o) => o.token_standard))),
      gas: list[0].gas_symbol,
      finality: list[0].finality_label,
      fee: list[0].network_fee_label,
      coins: list,
      available: list.some((o) => o.available),
      reason: list.find((o) => !o.available)?.reason || null,
    }));
  }, [options]);

  const [selectedNetwork, setSelectedNetwork] = useState<string | null>(
    networks.length === 1 && networks[0].available ? networks[0].network : null
  );
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<string>("");
  const remaining = useCountdown(invoice.expires_at);
  const expired = invoice.status === "expired" || remaining === 0;

  const amountEur =
    invoice.amount_currency === "EUR" && invoice.requested_amount !== null
      ? invoice.requested_amount
      : null;

  const choose = async (option: CustomerRailOption) => {
    if (!option.available || busyKey) return;
    setBusyKey(`${option.network}:${option.currency}`);
    setError("");
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.invoice_id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "select_rail",
          network: option.network,
          currency: option.currency,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "This option could not be selected. Choose another one.");
        setBusyKey(null);
        return;
      }
      window.location.reload();
    } catch {
      setError("Network error. Check your connection and try again.");
      setBusyKey(null);
    }
  };

  const active = networks.find((n) => n.network === selectedNetwork) || null;

  return (
    <div className="rounded-2xl bg-carbon-900 border border-slate-800 overflow-hidden">
      <div className="p-5 sm:p-6 space-y-4 border-b border-slate-800">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">Pay</p>
            <h1 className="text-lg font-bold text-white truncate">{invoice.merchant_name}</h1>
            <p className="text-xs text-slate-400 font-mono">Order {invoice.order_id}</p>
            {invoice.description && (
              <p className="mt-1 text-xs text-slate-300">{invoice.description}</p>
            )}
          </div>
          {!expired && (
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-carbon-950 border border-slate-800 text-[11px] font-mono text-slate-300">
              <Clock className="w-3.5 h-3.5" aria-hidden="true" />
              Expires in {formatRemaining(remaining)}
            </span>
          )}
        </div>
        {invoice.allow_open_amount ? (
          <p className="text-sm text-slate-200">
            <span className="font-semibold text-white">You enter the amount</span> after choosing how to pay.
          </p>
        ) : (
          <AmountDueLine amountUsd={invoice.base_amount} amountEur={amountEur} />
        )}
        <p className="text-[10px] font-mono text-slate-500">Invoice {invoice.invoice_id}</p>
      </div>

      {expired ? (
        <div className="p-6 text-sm text-slate-300">
          This invoice has expired without a payment. Ask {invoice.merchant_name} for a new one.
        </div>
      ) : options.length === 0 ? (
        <div className="p-6 text-sm text-slate-300">
          No payment network is available for this invoice at the moment. Please try again later or contact{" "}
          {invoice.merchant_name}.
        </div>
      ) : (
        <div className="p-5 sm:p-6 space-y-6">
          <section aria-labelledby="rail-step-network" className="space-y-3">
            <h2 id="rail-step-network" className="text-sm font-bold text-white">
              1. Choose a network
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {networks.map((n) => {
                const selected = n.network === selectedNetwork;
                return (
                  <button
                    key={n.network}
                    type="button"
                    disabled={!n.available}
                    aria-pressed={selected}
                    onClick={() => {
                      setSelectedNetwork(n.network);
                      setError("");
                    }}
                    className={`text-left p-4 rounded-xl border transition-colors ${
                      selected
                        ? "bg-emerald-500/10 border-emerald-500/60"
                        : "bg-carbon-950 border-slate-800 hover:border-slate-600"
                    } disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    <span className="flex items-center gap-2 text-sm font-bold text-white">
                      <Network className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden="true" />
                      {n.name}
                    </span>
                    <span className="mt-1.5 block text-[11px] text-slate-400 leading-relaxed">
                      {n.standards.join(" / ")} &middot; network fee paid in {n.gas}
                      <br />
                      Confirms in {n.finality} &middot; typical fee {n.fee}
                    </span>
                    {!n.available && n.reason && (
                      <span className="mt-1.5 block text-[11px] text-amber-300">{n.reason}</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          {active && (
            <section aria-labelledby="rail-step-coin" className="space-y-3">
              <h2 id="rail-step-coin" className="text-sm font-bold text-white">
                2. Choose a coin on {active.name}
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {active.coins.map((coin) => {
                  const key = `${coin.network}:${coin.currency}`;
                  return (
                    <button
                      key={key}
                      type="button"
                      disabled={!coin.available || Boolean(busyKey)}
                      onClick={() => choose(coin)}
                      className="text-left p-4 rounded-xl bg-carbon-950 border border-slate-800 hover:border-emerald-500/60 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-sm font-bold text-white">
                          {coin.currency}
                          <span className="ml-1.5 text-[11px] font-normal text-slate-400">
                            {coin.token_standard}
                          </span>
                        </span>
                        {busyKey === key ? (
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-400" aria-hidden="true" />
                        ) : (
                          <ArrowRight className="w-4 h-4 text-slate-500" aria-hidden="true" />
                        )}
                      </span>
                      <span className="mt-1.5 block text-xs font-mono text-slate-200">
                        {coin.pay_amount === null
                          ? "Amount entered on the next step"
                          : coin.pay_amount_exact
                            ? `Send ${coin.pay_amount} ${coin.currency}`
                            : `About ${coin.pay_amount} ${coin.currency}`}
                      </span>
                      {coin.pay_amount !== null && !coin.pay_amount_exact && (
                        <span className="mt-0.5 block text-[10px] text-slate-500">
                          {isPriceQuotedCurrency(coin.currency)
                            ? "At the current price; fixed when you choose it."
                            : "The exact amount is shown on the next step."}
                        </span>
                      )}
                      {!coin.available && coin.reason && (
                        <span className="mt-1 block text-[11px] text-amber-300">{coin.reason}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {error && (
            <p role="alert" className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
              {error}
            </p>
          )}

          <p className="text-[11px] text-slate-500 leading-relaxed">
            The payment address and the exact amount appear on the next step. Until you pay, you can still go back and
            choose another network or coin.
          </p>
        </div>
      )}

      <div className="px-5 sm:px-6 py-4 border-t border-slate-800 flex items-center justify-center">
        <PayvifyLogo variant="full" size="sm" className="opacity-90" />
      </div>
    </div>
  );
}
