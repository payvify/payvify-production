"use client";

import React, { useMemo, useState } from "react";
import {
  ShieldCheck,
  CheckCircle2,
  ArrowRight,
  RotateCcw,
  ExternalLink,
  Loader2,
  Lock,
  AlertTriangle,
} from "lucide-react";
import Link from "next/link";
import { CheckoutClient, type CheckoutInvoiceData } from "./CheckoutClient";
import type { NetworkKey, SupportedCurrency } from "@/lib/chain-constants";
import type { TranslationDictionary } from "@/i18n/en";
import { PayvifyLogo } from "./PayvifyLogo";
import {
  NETWORK_LABELS,
  formatLinkAmount,
  railLabel,
} from "@/components/dashboard/links/link-format";

/** A coin the merchant's store accepts right now (computed on the server). */
export interface PublicProfileRail {
  /** "network:CURRENCY". */
  key: string;
  network: NetworkKey;
  currency: SupportedCurrency;
  label: string;
}

type Fiat = "USD" | "EUR";

interface PublicProfileClientProps {
  dict: TranslationDictionary;
  freelancer: {
    username: string;
    bio: string | null;
    isVerified: boolean;
    /** False when the account has no store, so nothing can be paid. */
    hasStore?: boolean;
  };
  activeFeePercent: number;
  /** Every coin the payer may choose; empty when the store cannot be paid now. */
  rails?: PublicProfileRail[];
  /** Values from a payment link (?amount=&cur=&note=&coin=&sig=). */
  link?: {
    amount: number | null;
    currency: Fiat;
    note: string;
    /** "" for any coin. */
    coin: string;
    /** True only when the server verified the link's signature. */
    locked: boolean;
    /** The verified signature, sent back with the payment; "" when not locked. */
    sig: string;
    /** A signature was present but did not match the values. */
    tampered: boolean;
  };
  /** The platform's smallest invoice, in USD. */
  minAmountUsd?: number;
}

const PRESETS = [10, 25, 50, 100, 250];
const NOTE_MAX = 180;

export function PublicProfileClient({
  dict,
  freelancer,
  activeFeePercent,
  rails = [],
  link,
  minAmountUsd,
}: PublicProfileClientProps) {
  const locked = Boolean(link?.locked && link.amount !== null);
  const railKeys = useMemo(() => new Set(rails.map((r) => r.key)), [rails]);

  const [amount, setAmount] = useState<string>(
    link?.amount !== null && link?.amount !== undefined ? link.amount.toFixed(2) : ""
  );
  const [fiat, setFiat] = useState<Fiat>(link?.currency === "EUR" ? "EUR" : "USD");
  const [coin, setCoin] = useState<string>(
    link?.coin && railKeys.has(link.coin) ? link.coin : ""
  );
  const [note, setNote] = useState<string>(link?.note ?? "");

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [activeInvoice, setActiveInvoice] = useState<CheckoutInvoiceData | null>(null);

  // What is actually sent: the link's values when it is locked.
  const payAmount = locked ? (link?.amount ?? 0) : Number(amount) || 0;
  const payFiat: Fiat = locked ? (link?.currency ?? "USD") : fiat;
  const payNote = locked ? (link?.note ?? "") : note.trim();
  const payCoin = locked ? (link?.coin ?? "") : coin;

  const canBePaid = freelancer.hasStore !== false && rails.length > 0;
  const lockedCoinUnavailable = locked && payCoin !== "" && !railKeys.has(payCoin);
  const blocked = !canBePaid || lockedCoinUnavailable;

  const railsByNetwork = useMemo(() => {
    const groups = new Map<string, PublicProfileRail[]>();
    for (const rail of rails) {
      const list = groups.get(rail.network) || [];
      list.push(rail);
      groups.set(rail.network, list);
    }
    return Array.from(groups.entries());
  }, [rails]);

  const handleStartCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (blocked) return;
    setError("");
    if (!(payAmount > 0)) {
      setError("Enter the amount you want to pay.");
      return;
    }
    setSubmitting(true);

    const [network, coinCurrency] = payCoin ? payCoin.split(":") : [undefined, undefined];
    let navigating = false;
    try {
      const res = await fetch(
        `/api/public/pay/${encodeURIComponent(freelancer.username)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            amount: payAmount,
            amount_currency: payFiat,
            note: payNote,
            ...(network && coinCurrency ? { network, currency: coinCurrency } : {}),
            ...(locked && link?.sig ? { sig: link.sig } : {}),
          }),
        }
      );

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "The payment could not be started. Try again in a moment.");
        return;
      }

      const invoice = data.invoice as (CheckoutInvoiceData & { rail_selected?: boolean }) | undefined;
      if (!invoice?.invoice_id) {
        setError("The payment could not be started. Try again in a moment.");
        return;
      }
      // Any coin: the payer chooses the coin and network on the payment page.
      if (invoice.rail_selected === false || !invoice.network) {
        navigating = true;
        window.location.assign(`/pay/${encodeURIComponent(invoice.invoice_id)}`);
        return;
      }
      setActiveInvoice(invoice);
    } catch {
      setError("Network error: the payment was not started. Check your connection and try again.");
    } finally {
      if (!navigating) setSubmitting(false);
    }
  };

  const feeSentence =
    activeFeePercent > 0
      ? `You pay this amount plus the small network fee your wallet charges. The Payvify fee (${activeFeePercent.toFixed(2)}%) is paid by @${freelancer.username}, not added to your payment.`
      : "You pay this amount plus the small network fee your wallet charges.";

  return (
    <div className="max-w-2xl mx-auto px-4 sm:px-6 py-12 space-y-6">
      {/* Identity */}
      <div className="p-6 sm:p-8 rounded-3xl surface-card space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className="w-12 h-12 shrink-0 rounded-2xl bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-lg font-extrabold font-mono text-emerald-400 uppercase"
              aria-hidden="true"
            >
              {freelancer.username.slice(0, 2)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-2xl font-extrabold text-white break-all">
                  @{freelancer.username}
                </h1>
                {freelancer.isVerified && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    {dict.publicProfile.verifiedBadge}
                  </span>
                )}
              </div>
            </div>
          </div>

          <span className="eyebrow-pill">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            Paid straight to their own wallet
          </span>
        </div>

        <p className="text-sm text-slate-300 leading-relaxed pt-2 border-t border-white/[0.08]">
          {freelancer.bio ||
            `Pay @${freelancer.username} in USDC, USDT, Bitcoin, Ether, Solana and more. The payment goes straight to their own wallet; Payvify never holds the money.`}
        </p>
      </div>

      {activeInvoice ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
            <button
              type="button"
              onClick={() => setActiveInvoice(null)}
              className="inline-flex items-center gap-1.5 text-slate-400 hover:text-white font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              {locked ? "Back" : "Change the amount or coin"}
            </button>
            <a
              href={`/pay/${activeInvoice.invoice_id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-mono text-emerald-400 hover:underline"
            >
              Open this payment on its own page
              <ExternalLink className="w-3 h-3" aria-hidden="true" />
            </a>
          </div>

          <CheckoutClient initialInvoice={activeInvoice} dict={dict} />
        </div>
      ) : (
        <form
          onSubmit={handleStartCheckout}
          className="p-6 sm:p-8 rounded-3xl surface-bento space-y-5"
          aria-labelledby="pub-pay-title"
        >
          <h2 id="pub-pay-title" className="text-lg font-bold text-white">
            Pay @{freelancer.username}
          </h2>

          {!canBePaid && (
            <div
              role="status"
              className="p-4 rounded-xl border bg-amber-950/30 border-amber-500/40 text-xs text-amber-200 flex gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                @{freelancer.username} cannot receive payments here right now. Ask them for
                another way to pay.
              </span>
            </div>
          )}

          {link?.tampered && !locked && (
            <div
              role="status"
              className="p-4 rounded-xl border bg-amber-950/30 border-amber-500/40 text-xs text-amber-200 flex gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>
                This link was changed after @{freelancer.username} created it, so the details
                below are only a suggestion. Check the amount with @{freelancer.username} before
                you pay.
              </span>
            </div>
          )}

          {locked ? (
            <div className="p-5 rounded-2xl bg-carbon-950/90 border border-emerald-500/35 space-y-3">
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                Amount set by @{freelancer.username}
              </p>
              <dl className="grid grid-cols-1 sm:grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-slate-400">Amount</dt>
                <dd className="font-mono font-bold text-white text-lg">
                  {formatLinkAmount(payAmount, payFiat)} {payFiat}
                </dd>
                {payNote && (
                  <>
                    <dt className="text-slate-400">For</dt>
                    <dd className="text-white break-words">{payNote}</dd>
                  </>
                )}
                <dt className="text-slate-400">Coin</dt>
                <dd className="text-white">
                  {payCoin ? railLabel(payCoin) : "Any coin (choose on the next page)"}
                </dd>
              </dl>
              {lockedCoinUnavailable && (
                <p role="status" className="text-xs text-amber-200">
                  Payments in {railLabel(payCoin)} are not available for @{freelancer.username}{" "}
                  right now. Ask them for a new link.
                </p>
              )}
            </div>
          ) : (
            <>
              <div>
                <span id="pub-pay-presets" className="sr-only">
                  Suggested amounts
                </span>
                <div
                  role="group"
                  aria-labelledby="pub-pay-presets"
                  className="grid grid-cols-5 gap-2"
                >
                  {PRESETS.map((preset) => {
                    const value = preset.toFixed(2);
                    const active = amount === value;
                    return (
                      <button
                        key={preset}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setAmount(value)}
                        className={`py-2 px-1 rounded-lg text-xs font-mono font-semibold border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                          active
                            ? "bg-emerald-500/20 border-emerald-500 text-emerald-300"
                            : "bg-carbon-950 border-slate-800 text-slate-300 hover:text-white"
                        }`}
                      >
                        {fiat === "EUR" ? "€" : "$"}
                        {preset}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-[1fr_9rem] gap-4">
                <div>
                  <label
                    htmlFor="pub-pay-amount"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Amount
                  </label>
                  <div className="relative">
                    <span
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-400 font-mono font-bold"
                      aria-hidden="true"
                    >
                      {fiat === "EUR" ? "€" : "$"}
                    </span>
                    <input
                      id="pub-pay-amount"
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0.10"
                      max="1000000"
                      required
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      aria-describedby={minAmountUsd ? "pub-pay-amount-hint" : undefined}
                      className="w-full pl-9 pr-4 py-3 rounded-xl bg-carbon-950 border border-slate-800 text-xl font-bold font-mono text-white focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  {minAmountUsd ? (
                    <p id="pub-pay-amount-hint" className="text-[11px] text-slate-500 mt-1">
                      The smallest payment is {formatLinkAmount(minAmountUsd, "USD")}.
                    </p>
                  ) : null}
                </div>
                <div>
                  <label
                    htmlFor="pub-pay-fiat"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Currency
                  </label>
                  <select
                    id="pub-pay-fiat"
                    value={fiat}
                    onChange={(e) => setFiat(e.target.value === "EUR" ? "EUR" : "USD")}
                    className="w-full px-3.5 py-3 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
                  >
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                  </select>
                </div>
              </div>

              <div>
                <label
                  htmlFor="pub-pay-coin"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Coin
                </label>
                <select
                  id="pub-pay-coin"
                  value={coin}
                  onChange={(e) => setCoin(e.target.value)}
                  disabled={!canBePaid}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white disabled:opacity-60"
                >
                  <option value="">Any coin (choose on the next page)</option>
                  {railsByNetwork.map(([network, list]) => (
                    <optgroup key={network} label={NETWORK_LABELS[network] || network}>
                      {list.map((rail) => (
                        <option key={rail.key} value={rail.key}>
                          {rail.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="pub-pay-note"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  {dict.publicProfile.noteLabel}
                </label>
                <input
                  id="pub-pay-note"
                  type="text"
                  maxLength={NOTE_MAX}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="For example: invoice 204, logo design"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </>
          )}

          <div className="p-4 rounded-2xl bg-carbon-950/90 border border-white/[0.08] space-y-2 text-xs">
            <div className="flex justify-between gap-3 font-mono tabular-metric">
              <span className="text-slate-400">You pay</span>
              <span className="text-white font-bold">
                {formatLinkAmount(payAmount, payFiat)} {payFiat}
              </span>
            </div>
            <p className="text-slate-400 leading-relaxed">{feeSentence}</p>
            <p className="text-slate-500 leading-relaxed">
              USDC and USDT are paid one to one for amounts in dollars, EURC for amounts in euros.
              Every other combination is converted at the live rate on the next step.
            </p>
          </div>

          {error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting || blocked}
            className="w-full py-3.5 px-5 rounded-xl text-sm btn-primary-fintech disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                <span>Starting your payment...</span>
              </>
            ) : (
              <>
                <span>{dict.publicProfile.payNowBtn}</span>
                <ArrowRight className="w-4 h-4" aria-hidden="true" />
              </>
            )}
          </button>
          <p className="text-[11px] text-slate-500 text-center">
            The payment goes straight to @{freelancer.username}&apos;s own wallet. Payvify never
            holds the money.
          </p>
        </form>
      )}

      <div className="flex items-center justify-center gap-2 pt-2 text-xs text-slate-400">
        <span>Routed non-custodially by</span>
        <Link href="/" className="hover:opacity-90 transition-opacity">
          <PayvifyLogo variant="full" size="sm" />
        </Link>
      </div>
    </div>
  );
}
