"use client";

import React, { useId, useMemo, useState } from "react";
import Link from "next/link";
import { Link2, Loader2, Lock, PencilLine } from "lucide-react";
import { ShareLinkPanel } from "./ShareLinkPanel";
import {
  NETWORK_LABELS,
  PAY_BUTTON_STYLE,
  buildPayButtonHtml,
  formatLinkAmount,
  payButtonLabel,
} from "./link-format";

export interface BuilderRail {
  key: string;
  network: string;
  label: string;
  available: boolean;
  reason: string | null;
}

interface CreatedLink {
  url: string;
  locked: boolean;
  amount: number | null;
  currency: "USD" | "EUR";
  note: string;
  coin: string;
  coin_label: string;
}

const NOTE_MAX = 180;

/**
 * "Create payment link": the amount, currency, note and coin a link to the
 * merchant's public page carries. Labels are fixed by contract C7 (the
 * integration guides quote them word for word).
 */
export function PaymentLinkBuilder({
  username,
  rails,
  storeName,
}: {
  username: string;
  rails: BuilderRail[];
  /** The store the public page is paid into; null when there is none. */
  storeName: string | null;
}) {
  const uid = useId();
  const ids = {
    amount: `${uid}-amount`,
    currency: `${uid}-currency`,
    custom: `${uid}-custom`,
    customHint: `${uid}-custom-hint`,
    note: `${uid}-note`,
    coins: `${uid}-coins`,
    coin: `${uid}-coin`,
    error: `${uid}-error`,
    result: `${uid}-result`,
  };

  const available = useMemo(() => rails.filter((r) => r.available), [rails]);
  const unavailable = useMemo(() => rails.filter((r) => !r.available), [rails]);
  const grouped = useMemo(() => {
    const groups = new Map<string, BuilderRail[]>();
    for (const rail of rails) {
      const list = groups.get(rail.network) || [];
      list.push(rail);
      groups.set(rail.network, list);
    }
    return Array.from(groups.entries());
  }, [rails]);

  const [amount, setAmount] = useState<string>("");
  const [currency, setCurrency] = useState<"USD" | "EUR">("USD");
  const [allowCustom, setAllowCustom] = useState(false);
  const [note, setNote] = useState<string>("");
  const [coinsMode, setCoinsMode] = useState<"all" | "one">("all");
  const [coin, setCoin] = useState<string>(available[0]?.key ?? "");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>("");
  const [result, setResult] = useState<CreatedLink | null>(null);

  const noCoins = available.length === 0;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const trimmed = amount.trim();
    const numeric = trimmed ? Number(trimmed) : null;
    if (numeric !== null && (!Number.isFinite(numeric) || numeric <= 0)) {
      setError("Enter the amount as a number above zero, for example 49 or 49.50.");
      return;
    }
    if (!allowCustom && numeric === null) {
      setError('Enter an amount, or tick "Let the customer change the amount".');
      return;
    }
    if (coinsMode === "one" && !coin) {
      setError("Choose the coin, or pick All coins on my store.");
      return;
    }
    setCreating(true);
    try {
      const res = await fetch("/api/merchant/payment-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: numeric,
          currency,
          allow_custom_amount: allowCustom,
          note: note.trim(),
          coin: coinsMode === "one" ? coin : "",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "The link could not be created. Try again in a moment.");
        return;
      }
      setResult(data as CreatedLink);
    } catch {
      setError("Network error: the link was not created. Check your connection and try again.");
    } finally {
      setCreating(false);
    }
  };

  if (!storeName) {
    return (
      <p className="p-4 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-slate-300">
        Your account has no store yet. Create one with a payout wallet (Developers, Stores) and
        your payment links will be paid into it.
      </p>
    );
  }

  const buttonLabel = result
    ? payButtonLabel({ amount: result.locked ? result.amount : null, currency: result.currency })
    : "";
  const buttonHtml = result ? buildPayButtonHtml({ url: result.url, label: buttonLabel }) : "";

  return (
    <div className="space-y-6">
      <form onSubmit={handleSubmit} className="space-y-5" noValidate aria-describedby={error ? ids.error : undefined}>
        <div className="grid grid-cols-1 sm:grid-cols-[1fr_10rem] gap-4">
          <div>
            <label htmlFor={ids.amount} className="block text-xs font-semibold text-slate-300 mb-1.5">
              Amount
            </label>
            <input
              id={ids.amount}
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0.01"
              max="10000000"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder={allowCustom ? "Optional" : "49.00"}
              aria-describedby={ids.customHint}
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
          <div>
            <label htmlFor={ids.currency} className="block text-xs font-semibold text-slate-300 mb-1.5">
              Currency
            </label>
            <select
              id={ids.currency}
              value={currency}
              onChange={(e) => setCurrency(e.target.value === "EUR" ? "EUR" : "USD")}
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
            >
              <option value="USD">USD</option>
              <option value="EUR">EUR</option>
            </select>
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor={ids.custom} className="inline-flex items-center gap-2.5 text-sm text-white cursor-pointer">
            <input
              id={ids.custom}
              type="checkbox"
              checked={allowCustom}
              onChange={(e) => setAllowCustom(e.target.checked)}
              aria-describedby={ids.customHint}
              className="w-4 h-4 accent-emerald-500"
            />
            Let the customer change the amount
          </label>
          <p id={ids.customHint} className="text-[11px] text-slate-400 leading-relaxed">
            {allowCustom
              ? "The amount, note and coin are only filled in: the customer can change them before paying. The amount can be left empty."
              : `Payvify signs the amount, note and coin into the link, and your payment page shows them as set by you. The signature cannot stop anyone from opening your page without it and paying a different amount, so check the amount of each payment in Payments before you deliver: payments made through the signed link are marked "amount_locked": true there.`}
          </p>
        </div>

        <div>
          <label htmlFor={ids.note} className="block text-xs font-semibold text-slate-300 mb-1.5">
            What is it for?
          </label>
          <input
            id={ids.note}
            type="text"
            maxLength={NOTE_MAX}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="For example: Logo design, invoice 204"
            className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
          />
          <p className="text-[11px] text-slate-500 mt-1">
            Shown to the customer and saved on every payment, so you can tell payments apart.
            Optional, up to {NOTE_MAX} characters.
          </p>
        </div>

        <fieldset className="space-y-2.5">
          <legend id={ids.coins} className="text-xs font-semibold text-slate-300 mb-1">
            Coins
          </legend>
          <div className="flex flex-wrap gap-2">
            <label
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-sm cursor-pointer ${
                coinsMode === "all"
                  ? "bg-emerald-500/10 border-emerald-500/50 text-white"
                  : "bg-carbon-950 border-slate-800 text-slate-300"
              }`}
            >
              <input
                type="radio"
                name={`${uid}-coins`}
                value="all"
                checked={coinsMode === "all"}
                onChange={() => setCoinsMode("all")}
                className="accent-emerald-500"
              />
              All coins on my store
            </label>
            <label
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border text-sm ${
                noCoins ? "opacity-60 cursor-not-allowed" : "cursor-pointer"
              } ${
                coinsMode === "one"
                  ? "bg-emerald-500/10 border-emerald-500/50 text-white"
                  : "bg-carbon-950 border-slate-800 text-slate-300"
              }`}
            >
              <input
                type="radio"
                name={`${uid}-coins`}
                value="one"
                checked={coinsMode === "one"}
                disabled={noCoins}
                onChange={() => setCoinsMode("one")}
                className="accent-emerald-500"
              />
              One coin
            </label>
          </div>
          {coinsMode === "all" ? (
            <p className="text-[11px] text-slate-400 leading-relaxed">
              The customer chooses on the next page among the {available.length} coin
              {available.length === 1 ? "" : "s"} your store &ldquo;{storeName}&rdquo; can take
              right now.
            </p>
          ) : (
            <div>
              <label htmlFor={ids.coin} className="sr-only">
                Coin
              </label>
              <select
                id={ids.coin}
                value={coin}
                onChange={(e) => setCoin(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
              >
                {grouped.map(([network, list]) => (
                  <optgroup key={network} label={NETWORK_LABELS[network] || network}>
                    {list.map((rail) => (
                      <option key={rail.key} value={rail.key} disabled={!rail.available}>
                        {rail.label}
                        {rail.available ? "" : " (not available)"}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>
          )}
          {noCoins && (
            <p role="status" className="text-xs text-amber-200">
              Your store &ldquo;{storeName}&rdquo; cannot take any coin yet. Add a payout wallet on
              the dashboard home, then come back.
            </p>
          )}
          {unavailable.length > 0 && (
            <details className="text-[11px] text-slate-400">
              <summary className="cursor-pointer text-slate-300 hover:text-white">
                Why {unavailable.length} coin{unavailable.length === 1 ? " is" : "s are"} not available
              </summary>
              <ul className="mt-2 space-y-1 pl-4 list-disc">
                {unavailable.map((rail) => (
                  <li key={rail.key}>
                    <span className="text-slate-200">{rail.label}</span>: {rail.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </fieldset>

        {error && (
          <div
            id={ids.error}
            role="alert"
            className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200"
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={creating}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
        >
          {creating ? (
            <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          ) : (
            <Link2 className="w-4 h-4" aria-hidden="true" />
          )}
          Create payment link
        </button>
      </form>

      {result && (
        <section
          data-tour="links-result"
          aria-labelledby={ids.result}
          className="p-5 rounded-2xl bg-emerald-950/20 border border-emerald-500/40 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <h3 id={ids.result} className="text-sm font-bold text-white">
                Your payment link
              </h3>
              <p className="text-xs text-slate-300 break-words">
                {result.amount !== null
                  ? `${formatLinkAmount(result.amount, result.currency)} ${result.currency}`
                  : "Amount chosen by the customer"}
                {result.note ? ` for "${result.note}"` : ""}, in{" "}
                {result.coin ? result.coin_label : "any coin your store accepts"}. It never expires
                and can be paid any number of times.
              </p>
              {result.locked && (
                <p className="text-xs text-amber-200 break-words">
                  Check the amount of each payment in{" "}
                  <Link href="/dashboard/payments" className="font-semibold underline hover:text-amber-100">
                    Payments
                  </Link>
                  : anyone who removes the signature from this link can pay a different amount.
                </p>
              )}
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                result.locked ? "bg-emerald-500/20 text-emerald-300" : "bg-sky-500/20 text-sky-300"
              }`}
            >
              {result.locked ? (
                <Lock className="w-3 h-3" aria-hidden="true" />
              ) : (
                <PencilLine className="w-3 h-3" aria-hidden="true" />
              )}
              {result.locked ? "Locked" : "Editable"}
            </span>
          </div>

          <ShareLinkPanel
            url={result.url}
            qrFileName={`payvify-payment-link-${username}.png`}
            buttonHtml={buttonHtml}
            openLabel="Open the link"
            qrAlt={`QR code of the payment link to @${username}`}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-white space-y-2">
              <p className="text-[11px] font-semibold text-slate-600">Button preview</p>
              <a href={result.url} target="_blank" rel="noopener" style={PAY_BUTTON_STYLE}>
                {buttonLabel}
              </a>
            </div>
            <div className="space-y-1.5">
              <label htmlFor={`${uid}-button-code`} className="block text-[11px] font-semibold text-slate-300">
                Button code (paste it into Wix, Squarespace, Webflow, WordPress or any HTML page)
              </label>
              <textarea
                id={`${uid}-button-code`}
                readOnly
                rows={5}
                value={buttonHtml}
                onFocus={(e) => e.currentTarget.select()}
                className="w-full p-3 rounded-xl bg-carbon-950 border border-slate-800 text-[11px] font-mono text-slate-200"
              />
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
