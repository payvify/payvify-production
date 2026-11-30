"use client";

import { useMemo } from "react";
import { CheckCircle2, CircleAlert, CirclePause, Plus } from "lucide-react";
import type { PaymentMethod } from "@/lib/payment-methods";

/**
 * What a store's customers can pay with, network by network: active, waiting
 * for a payout address, or paused by the platform, and how the 0.5% fee is
 * taken for each coin. "Add address" opens the payout wallet editor.
 */

export const EDIT_PAYOUT_WALLETS_EVENT = "payvify:edit-payout-wallets";

const FEE_LABEL: Record<PaymentMethod["fee"], string> = {
  on_chain: "fee taken in the payment",
  fee_balance: "fee added to your balance",
  none: "no fee",
};

const ADDRESS_LABEL: Record<PaymentMethod["address_kind"], string> = {
  evm: "an EVM (0x...) payout address",
  solana: "a Solana payout address",
  bitcoin: "a Bitcoin payout address",
  litecoin: "a Litecoin payout address",
  dogecoin: "a Dogecoin payout address",
  tron: "a TRON (T...) payout address",
};

const KIND_NAME: Record<PaymentMethod["address_kind"], string> = {
  evm: "EVM",
  solana: "Solana",
  bitcoin: "Bitcoin",
  litecoin: "Litecoin",
  dogecoin: "Dogecoin",
  tron: "TRON",
};

export function PaymentMethodsPanel({
  methods,
  storeName,
}: {
  methods: PaymentMethod[];
  storeName: string;
}) {
  const networks = useMemo(() => {
    const byNetwork = new Map<string, PaymentMethod[]>();
    for (const method of methods) {
      const list = byNetwork.get(method.network) || [];
      list.push(method);
      byNetwork.set(method.network, list);
    }
    return Array.from(byNetwork.values());
  }, [methods]);

  const active = methods.filter((m) => m.status === "active").length;
  const missingKinds = Array.from(
    new Set(methods.filter((m) => m.status === "needs_address").map((m) => m.address_kind))
  );

  const openWalletEditor = (kind: PaymentMethod["address_kind"]) => {
    window.dispatchEvent(new CustomEvent(EDIT_PAYOUT_WALLETS_EVENT, { detail: { kind } }));
  };

  return (
    <section
      data-tour="payment-methods"
      aria-labelledby="payment-methods-heading"
      className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="payment-methods-heading" className="text-base font-bold text-white">
            Payment methods
          </h2>
          <p className="text-xs text-slate-400 mt-0.5">
            What customers of {storeName} can pay with. An invoice that leaves the choice to the customer offers every
            active method.
          </p>
        </div>
        <span
          className={`px-3 py-1 rounded-full text-xs font-semibold border ${
            active === methods.length
              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
              : "bg-amber-500/10 border-amber-500/40 text-amber-200"
          }`}
        >
          {active} of {methods.length} active
        </span>
      </div>

      {missingKinds.length > 0 && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 text-xs text-amber-100 space-y-2">
          <p>
            {missingKinds.length === 1
              ? `Add ${ADDRESS_LABEL[missingKinds[0]]} to accept every coin on that network.`
              : "Add the missing payout addresses to accept every coin we support."}{" "}
            Payments always go straight to your own wallet.
          </p>
          <div className="flex flex-wrap gap-2">
            {missingKinds.map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => openWalletEditor(kind)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-semibold text-amber-100"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add {KIND_NAME[kind]} address
              </button>
            ))}
          </div>
        </div>
      )}

      <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {networks.map((list) => {
          const first = list[0];
          const status = first.status;
          return (
            <li
              key={first.network}
              className={`p-4 rounded-xl border ${
                status === "active"
                  ? "bg-carbon-950 border-slate-800"
                  : "bg-carbon-950/60 border-slate-800/70"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-white">{first.network_name}</span>
                {status === "active" ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    Active
                  </span>
                ) : status === "paused" ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-400">
                    <CirclePause className="w-3.5 h-3.5" aria-hidden="true" />
                    Paused by Payvify
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => openWalletEditor(first.address_kind)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300 hover:underline"
                  >
                    <CircleAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    Needs {ADDRESS_LABEL[first.address_kind]}
                  </button>
                )}
              </div>
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {list.map((m) => (
                  <li
                    key={m.currency}
                    title={`${m.currency} (${m.token_standard}): ${FEE_LABEL[m.fee]}`}
                    className={`px-2 py-1 rounded-lg border text-[11px] ${
                      m.status === "active"
                        ? "bg-carbon-900 border-slate-700 text-slate-200"
                        : "bg-carbon-900/50 border-slate-800 text-slate-500"
                    }`}
                  >
                    <span className="font-semibold">{m.currency}</span>
                    <span className="ml-1 text-slate-500">{m.token_standard}</span>
                    <span
                      className={`ml-1.5 ${
                        m.fee === "on_chain"
                          ? "text-emerald-400"
                          : m.fee === "fee_balance"
                            ? "text-sky-300"
                            : "text-slate-500"
                      }`}
                    >
                      {m.fee === "on_chain" ? "on-chain fee" : m.fee === "fee_balance" ? "fee balance" : "no fee"}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>

      <p className="text-[11px] text-slate-500 leading-relaxed">
        On-chain fee: the 0.5% is split off inside the customer&apos;s payment. Fee balance: you receive the full amount
        and the 0.5% is added to your balance, settled from this dashboard once it reaches $5.
      </p>
    </section>
  );
}
