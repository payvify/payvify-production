"use client";

import { useCallback, useEffect, useId, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ChevronDown, Info, Loader2 } from "lucide-react";
import {
  FEE_LEDGER_KIND_LABELS,
  feeBalanceRailGroups,
  feeLedgerKindRefersToPayment,
  type FeeBalanceLimitSource,
  type FeeLedgerKind,
} from "@/lib/fee-ledger";

interface PaymentOption {
  network: string;
  network_name: string;
  currencies: string[];
}

interface LedgerEntry {
  id: string;
  kind: FeeLedgerKind;
  amount_usd: number;
  invoice_id: string | null;
  network: string | null;
  note: string | null;
  created_at: string;
}

/** GET /api/merchant/fee-balance. */
export interface FeeBalanceResponse {
  balance_usd: number;
  /** This account's limit: its own, or the platform-wide one. */
  limit_usd: number;
  /** "custom" when Payvify set the limit for this account; absent from older responses. */
  limit_source?: FeeBalanceLimitSource;
  blocked: boolean;
  payable: boolean;
  min_payment_usd: number;
  fee_percent: number;
  payment_options?: PaymentOption[];
  payment_networks: string[];
  payment_currencies: string[];
  fee_on_chain?: { bitcoin: boolean; solana: boolean };
  entries?: LedgerEntry[];
}

/** The networks and coins offered, from the current response or its older flat form. */
function paymentOptionsOf(data: FeeBalanceResponse): PaymentOption[] {
  if (Array.isArray(data.payment_options)) return data.payment_options;
  return (data.payment_networks || []).map((network) => ({
    network,
    network_name: network,
    currencies: data.payment_currencies || [],
  }));
}

function formatUsd(value: number): string {
  return `$${Math.abs(value).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  })}`;
}

function formatSignedUsd(value: number): string {
  if (value > 0) return `+${formatUsd(value)}`;
  if (value < 0) return `-${formatUsd(value)}`;
  return formatUsd(0);
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

const SELECT_CLASS =
  "w-full min-w-0 rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-xs text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 disabled:opacity-60 sm:w-auto";

/**
 * The two figures the notice is about: what is owed and the account's limit,
 * with who set the limit when it is this account's own.
 */
function FeeBalanceFigures({
  balance,
  limit,
  customLimit,
  tone,
}: {
  balance: string;
  limit: string;
  customLimit: boolean;
  tone: "alert" | "info";
}) {
  const label = tone === "alert" ? "text-amber-100" : "text-slate-300";
  const note = tone === "alert" ? "text-amber-200/90" : "text-slate-400";
  return (
    <dl className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-xs sm:text-sm">
      <div className="flex items-baseline gap-1.5">
        <dt className={label}>Fee balance:</dt>
        <dd className="font-bold text-white">{balance}</dd>
      </div>
      <div data-tour="fee-balance-limit" className="flex flex-wrap items-baseline gap-x-1.5">
        <dt className={label}>Your limit:</dt>
        <dd className="font-bold text-white">
          {limit}
          {customLimit && <span className={`font-normal ${note}`}>, set by Payvify for your account</span>}
        </dd>
      </div>
    </dl>
  );
}

function MethodChips({
  label,
  items,
  tone,
}: {
  label: string;
  items: string[];
  tone: "paused" | "working";
}) {
  if (items.length === 0) return null;
  const chip =
    tone === "paused"
      ? "border-amber-400/30 bg-amber-500/10 text-amber-100"
      : "border-emerald-400/30 bg-emerald-500/10 text-emerald-200";
  return (
    <ul aria-label={label} className="mt-2 flex flex-wrap gap-1.5">
      {items.map((item) => (
        <li key={item} className={`rounded-full border px-2 py-0.5 text-[11px] ${chip}`}>
          {item}
        </li>
      ))}
    </ul>
  );
}

/**
 * Tells a merchant what they owe in fees that could not be taken on-chain,
 * the account's limit (and when Payvify set it for this account), which
 * payment methods reaching it pauses, lets them pay it (network first, then
 * the coin) and shows the last 20 ledger entries. Renders nothing for an
 * account that has never owed a fee.
 *
 * `initialData`, when given, is shown until the first refresh from the API.
 */
export function FeeBalanceNotice({ initialData }: { initialData?: FeeBalanceResponse }) {
  const [data, setData] = useState<FeeBalanceResponse | null>(initialData ?? null);
  const [network, setNetwork] = useState("");
  const [currency, setCurrency] = useState("");
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const networkSelectId = useId();
  const coinSelectId = useId();

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/merchant/fee-balance", { cache: "no-store" });
      if (!res.ok) return;
      setData((await res.json()) as FeeBalanceResponse);
    } catch {
      // The notice is informational; the dashboard works without it.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const entries = data?.entries ?? [];
  if (!data || (data.balance_usd <= 0 && entries.length === 0)) return null;

  // The network chosen (the first offered until one is picked), then a coin
  // that network takes: the one chosen if it still applies, else its first.
  const options = paymentOptionsOf(data);
  const selectedOption = options.find((o) => o.network === network) ?? options[0];
  const coins = selectedOption?.currencies ?? [];
  const selectedCoin = coins.includes(currency) ? currency : coins[0] ?? "";

  const balance = formatUsd(data.balance_usd);
  const limit = formatUsd(data.limit_usd);
  const customLimit = data.limit_source === "custom";
  const feeText = `${data.fee_percent}%`;
  const groups = feeBalanceRailGroups(data.fee_on_chain ?? { bitcoin: false, solana: false });

  async function handlePay() {
    if (!selectedOption || !selectedCoin) return;
    setPaying(true);
    setError(null);
    try {
      const res = await fetch("/api/merchant/fee-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ network: selectedOption.network, currency: selectedCoin }),
      });
      const json = (await res.json().catch(() => ({}))) as { payment_url?: string; error?: string };
      if (!res.ok || !json.payment_url) {
        setError(json.error || "Could not open the payment. Try again.");
        setPaying(false);
        return;
      }
      window.location.assign(json.payment_url);
    } catch {
      setError("Could not open the payment. Check your connection and try again.");
      setPaying(false);
    }
  }

  const payControls =
    data.payable &&
    (options.length > 0 ? (
      <div data-tour="fee-balance-pay" className="mt-3 flex flex-wrap items-end gap-2">
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={networkSelectId} className="text-[11px] font-semibold text-slate-300">
            Network
          </label>
          <select
            id={networkSelectId}
            value={selectedOption?.network ?? ""}
            onChange={(e) => setNetwork(e.target.value)}
            disabled={paying}
            className={SELECT_CLASS}
          >
            {options.map((option) => (
              <option key={option.network} value={option.network}>
                {option.network_name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <label htmlFor={coinSelectId} className="text-[11px] font-semibold text-slate-300">
            Coin
          </label>
          <select
            id={coinSelectId}
            value={selectedCoin}
            onChange={(e) => setCurrency(e.target.value)}
            disabled={paying || coins.length === 0}
            className={SELECT_CLASS}
          >
            {coins.map((symbol) => (
              <option key={symbol} value={symbol}>
                {symbol}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          onClick={handlePay}
          disabled={paying || !selectedCoin}
          className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-300 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900 disabled:opacity-60"
        >
          {paying && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
          Pay {balance} now
        </button>
      </div>
    ) : (
      <p className="mt-3 text-xs leading-relaxed text-slate-300">
        The fee balance cannot be paid online right now: no network is available for it.{" "}
        <Link
          href="/contact"
          className="font-semibold text-emerald-300 underline underline-offset-2 hover:text-emerald-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
        >
          Contact support
        </Link>{" "}
        and we will help you settle it.
      </p>
    ));

  const errorLine = error && (
    <p role="status" className="mt-2 text-xs text-red-300">
      {error}
    </p>
  );

  const history = entries.length > 0 && (
    <details
      data-tour="fee-balance-history"
      className="group mt-3 rounded-xl border border-white/10 bg-slate-950/40"
    >
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs font-semibold text-slate-200 hover:text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 [&::-webkit-details-marker]:hidden">
        <span>Fee balance history</span>
        <span className="flex items-center gap-1 text-[11px] font-normal text-slate-400">
          Last {entries.length} {entries.length === 1 ? "entry" : "entries"}
          <ChevronDown
            className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
            aria-hidden="true"
          />
        </span>
      </summary>
      <ul className="divide-y divide-white/5 border-t border-white/10">
        {entries.map((entry) => {
          const owed = entry.amount_usd > 0;
          return (
            <li
              key={entry.id}
              className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 px-3 py-2"
            >
              <div className="min-w-0">
                <p className="text-xs text-slate-200">
                  {FEE_LEDGER_KIND_LABELS[entry.kind] ?? entry.kind}
                </p>
                <p className="break-all text-[11px] text-slate-400">
                  <time dateTime={entry.created_at}>{formatWhen(entry.created_at)}</time>
                  {entry.invoice_id && feeLedgerKindRefersToPayment(entry.kind) && (
                    <>
                      {" "}
                      &middot;{" "}
                      <Link
                        href={`/dashboard/payments/${encodeURIComponent(entry.invoice_id)}`}
                        className="font-mono text-emerald-300 underline-offset-2 hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400"
                      >
                        {entry.invoice_id}
                      </Link>
                    </>
                  )}
                </p>
              </div>
              <p className={`shrink-0 font-mono text-xs ${owed ? "text-amber-200" : "text-emerald-300"}`}>
                <span className="sr-only">{owed ? "Added to the balance: " : "Taken off the balance: "}</span>
                {formatSignedUsd(entry.amount_usd)}
              </p>
            </li>
          );
        })}
      </ul>
    </details>
  );

  if (data.blocked) {
    return (
      <div
        role="alert"
        data-tour="fee-balance"
        className="mb-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 sm:p-5"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-bold text-white">
              Some payment methods are paused until you pay your fee balance
            </h2>
            <div className="mt-1.5">
              <FeeBalanceFigures balance={balance} limit={limit} customLimit={customLimit} tone="alert" />
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-amber-100 sm:text-sm">
              Your balance has reached your limit. Payments that go straight to your wallet cannot
              have the {feeText} platform fee taken on-chain, so it is added to this balance instead.
              These are paused now and turn back on as soon as your fee payment is confirmed:
            </p>
            <MethodChips label="Paused payment methods" items={groups.paused} tone="paused" />
            <p className="mt-3 text-xs leading-relaxed text-amber-200/80">
              These keep working, because their fee is taken on-chain at the moment of payment.
              Customers who choose a paused method are told it is unavailable.
            </p>
            <MethodChips label="Payment methods that keep working" items={groups.unaffected} tone="working" />
            {payControls}
            {errorLine}
            {history}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-tour="fee-balance" className="mb-6 rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="flex items-start gap-3">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <FeeBalanceFigures balance={balance} limit={limit} customLimit={customLimit} tone="info" />
          {data.balance_usd > 0 ? (
            <>
              <p className="mt-1 text-xs leading-relaxed text-slate-200 sm:text-sm">
                The {feeText} platform fee on payments that go straight to your wallet cannot be
                taken on-chain, so it is added here, together with any white-label surcharge. When the
                balance reaches your limit of {limit}, these payment methods pause until you pay it:
              </p>
              <MethodChips label="Payment methods paused at the limit" items={groups.paused} tone="paused" />
            </>
          ) : (
            <p className="mt-1 text-xs leading-relaxed text-slate-200 sm:text-sm">
              Nothing is owed. Fees on payments that cannot carry them on-chain are added here; when
              the balance reaches your limit of {limit}, those payment methods pause until it is paid.
            </p>
          )}
          {payControls}
          {errorLine}
          {history}
        </div>
      </div>
    </div>
  );
}
