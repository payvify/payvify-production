"use client";

import { useMemo } from "react";
import { CheckCircle2, CircleAlert, CirclePause, Plus } from "lucide-react";
import type { PaymentMethod, PaymentMethodStatus } from "@/lib/payment-methods";
import {
  FEE_BALANCE_LIMIT_USD,
  FEE_BALANCE_MIN_PAYMENT_USD,
  type FeeBalanceLimit,
} from "@/lib/fee-ledger";

/**
 * What a store's customers can pay with, network by network: active, waiting
 * for a payout address, paused by the platform (a whole network or a single
 * coin), or paused until the fee balance is paid, and how the platform fee is
 * taken for each coin. "Add a payout address" opens the payout wallet editor.
 * The fee-balance limit named is the account's own (`feeBalanceLimit`, from
 * getFeeBalanceForUser); the platform default only when it is not given.
 */

export const EDIT_PAYOUT_WALLETS_EVENT = "payvify:edit-payout-wallets";

const STATUS_LABEL: Record<PaymentMethodStatus, string> = {
  active: "Active",
  needs_address: "Add a payout address",
  paused: "Paused by the platform",
  coin_paused: "Coin paused by the platform",
  fee_balance_due: "Paused until the fee balance is paid",
};

const FEE_SHORT: Record<PaymentMethod["fee"], string> = {
  on_chain: "on-chain fee",
  fee_balance: "fee balance",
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

const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-carbon-900";

/** "0.5%", "0.25%", "1%". */
function formatFeePercent(percent: number): string {
  return `${Number((Number(percent) || 0).toFixed(2))}%`;
}

function formatUsd(value: number): string {
  return `$${value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** The fee rate shown for a group of methods, or null when they differ. */
function sharedRate(methods: PaymentMethod[]): number | null {
  const rates = Array.from(new Set(methods.map((m) => Number(m.fee_percent) || 0)));
  return rates.length === 1 ? rates[0] : null;
}

/** The status shown for a whole network: Active while any coin is, otherwise the first reason. */
function networkStatus(list: PaymentMethod[]): PaymentMethodStatus {
  if (list.some((m) => m.status === "active")) return "active";
  for (const status of ["paused", "needs_address", "coin_paused", "fee_balance_due"] as const) {
    if (list.some((m) => m.status === status)) return status;
  }
  return list[0]?.status ?? "active";
}

/** "your limit of $5.00", and who set it when it is this account's own. */
function limitPhrase(limit: FeeBalanceLimit): string {
  return `your limit of ${formatUsd(limit.limitUsd)}${
    limit.source === "custom" ? ", set by Payvify for your account" : ""
  }`;
}

export function PaymentMethodsPanel({
  methods,
  storeName,
  feeBalanceLimit = { limitUsd: FEE_BALANCE_LIMIT_USD, source: "default" },
}: {
  methods: PaymentMethod[];
  storeName: string;
  /** The account's fee-balance limit and where it comes from. */
  feeBalanceLimit?: FeeBalanceLimit;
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
  const feeBalanceDue = methods.some((m) => m.status === "fee_balance_due");

  const onChain = methods.filter((m) => m.fee === "on_chain");
  const onBalance = methods.filter((m) => m.fee === "fee_balance");
  const onChainRate = sharedRate(onChain);
  const balanceRate = sharedRate(onBalance);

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
        <div className="min-w-0">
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
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-xs font-semibold text-amber-100 ${FOCUS_RING}`}
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add {KIND_NAME[kind]} address
              </button>
            ))}
          </div>
        </div>
      )}

      {feeBalanceDue && (
        <p
          role="status"
          data-tour="payment-methods-fee-due"
          className="p-3.5 rounded-xl bg-sky-950/40 border border-sky-500/40 text-xs text-sky-100"
        >
          Coins that cannot take the fee inside the payment are paused: the fee balance has reached{" "}
          {limitPhrase(feeBalanceLimit)}. They turn back on as soon as the balance is paid.
        </p>
      )}

      <ul className="grid grid-cols-1 lg:grid-cols-2 gap-3">
        {networks.map((list) => {
          const first = list[0];
          const status = networkStatus(list);
          const needsAddress = list.find((m) => m.status === "needs_address");
          return (
            <li
              key={first.network}
              className={`p-4 rounded-xl border ${
                status === "active"
                  ? "bg-carbon-950 border-slate-800"
                  : "bg-carbon-950/60 border-slate-800/70"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-bold text-white">{first.network_name}</span>
                {status === "active" ? (
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {STATUS_LABEL.active}
                  </span>
                ) : status === "needs_address" && needsAddress ? (
                  <button
                    type="button"
                    onClick={() => openWalletEditor(needsAddress.address_kind)}
                    aria-label={`Add ${ADDRESS_LABEL[needsAddress.address_kind]} for ${first.network_name}`}
                    className={`inline-flex items-center gap-1 rounded text-[11px] font-semibold text-amber-300 hover:underline ${FOCUS_RING}`}
                  >
                    <CircleAlert className="w-3.5 h-3.5" aria-hidden="true" />
                    {STATUS_LABEL.needs_address}
                  </button>
                ) : (
                  <span
                    className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                      status === "fee_balance_due" ? "text-sky-300" : "text-slate-400"
                    }`}
                  >
                    <CirclePause className="w-3.5 h-3.5" aria-hidden="true" />
                    {STATUS_LABEL[status]}
                  </span>
                )}
              </div>
              <ul className="mt-2.5 flex flex-wrap gap-1.5">
                {list.map((m) => {
                  const feeText =
                    m.fee === "none" ? FEE_SHORT.none : `${FEE_SHORT[m.fee]} ${formatFeePercent(m.fee_percent)}`;
                  // A coin's own reason, when the network header does not already say it.
                  const ownReason =
                    m.status !== "active" && m.status !== status ? STATUS_LABEL[m.status] : null;
                  return (
                    <li
                      key={m.currency}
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
                        {feeText}
                      </span>
                      {m.custom_limits && (
                        <span className="ml-1.5 text-slate-400">
                          {formatUsd(m.min_usd)} to {formatUsd(m.max_usd)}
                        </span>
                      )}
                      {ownReason && <span className="ml-1.5 text-amber-200">{ownReason}</span>}
                    </li>
                  );
                })}
              </ul>
            </li>
          );
        })}
      </ul>

      <p data-tour="payment-methods-fees" className="text-[11px] text-slate-500 leading-relaxed">
        {onChain.length === 0 && onBalance.length === 0 ? (
          <>No platform fee is charged on these coins at the moment.</>
        ) : (
          <>
            {onChain.length > 0 && (
              <>
                On-chain fee: {onChainRate !== null ? `the ${formatFeePercent(onChainRate)}` : "the fee"} is split off
                inside the customer&apos;s payment.{" "}
              </>
            )}
            {onBalance.length > 0 && (
              <>
                Fee balance: you receive the full amount and{" "}
                {balanceRate !== null ? `the ${formatFeePercent(balanceRate)}` : "the fee"} is added to your balance,
                which you pay from this dashboard (from {formatUsd(FEE_BALANCE_MIN_PAYMENT_USD)}). When it reaches{" "}
                {limitPhrase(feeBalanceLimit)}, those coins pause until it is paid.
              </>
            )}
          </>
        )}
      </p>
    </section>
  );
}
