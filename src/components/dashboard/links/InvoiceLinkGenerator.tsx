"use client";

import React, { useEffect, useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import {
  QrCode,
  Download,
  Copy,
  Check,
  ExternalLink,
  Loader2,
  Clock,
} from "lucide-react";
import { isTestnetEnabled } from "@/lib/testnet";
import {
  ALL_SUPPORTED_NETWORKS,
  type NetworkKey,
  type SupportedCurrency,
} from "@/lib/chain-constants";
import type { TranslationDictionary } from "@/i18n/en";
import {
  INVOICE_LINK_SUBMIT_LABEL,
  coinLabel,
  formatLinkAmount,
  formatMinutes,
  formatUtcDateTime,
} from "./link-format";

/**
 * One-off invoice links: one invoice, one payment, with a deadline. The
 * generator used on the dashboard home (Freelancer mode) and on
 * /dashboard/links. It calls POST /api/merchant/invoices.
 */

export interface InvoiceLinkStore {
  id: string;
  name: string;
  solana_payout_address?: string | null;
  bitcoin_payout_address?: string | null;
  litecoin_payout_address?: string | null;
  dogecoin_payout_address?: string | null;
  tron_payout_address?: string | null;
}

/** The coins offered when the customer chooses the network. */
const ANY_NETWORK_COINS = ["any", "USDC", "USDT", "EURC", "ETH"] as const;
/** Open-amount links stay open this long (invoices.ts). */
const OPEN_AMOUNT_LINK_DAYS = 30;

function coinOptionLabel(sym: string, anyNetwork: boolean): string {
  if (sym === "any") return "Any coin (customer chooses)";
  const label = coinLabel(sym);
  if (!anyNetwork) return label;
  if (sym === "EURC") return `${label}, on Base or Solana`;
  if (sym === "ETH") return `${label}, on Base or Arbitrum`;
  return `${label}, any network`;
}

function payoutAddressMissing(store: InvoiceLinkStore | undefined, network: string): boolean {
  if (!store) return false;
  const pick =
    network === "solana"
      ? store.solana_payout_address
      : network === "bitcoin"
        ? store.bitcoin_payout_address
        : network === "litecoin"
          ? store.litecoin_payout_address
          : network === "dogecoin"
            ? store.dogecoin_payout_address
            : network === "tron"
              ? store.tron_payout_address
              : "set";
  return !(pick || "").trim();
}

interface CreatedInvoice {
  invoice_id: string;
  payment_url: string;
  allow_open_amount: boolean;
  pay_amount: string;
  currency: string;
  network_name: string;
  description: string | null;
  expires_at: string | null;
}

export function InvoiceLinkGenerator({
  dict,
  stores,
  successUrl,
  invoiceExpiryMinutes,
  onConfigureWallet,
  walletSettingsHref = "/dashboard",
  activeFeePercent,
  submitLabel,
}: {
  /** Text of the create button; "Create invoice link" when omitted. */
  submitLabel?: string;
  dict: TranslationDictionary;
  stores: InvoiceLinkStore[];
  /** Where the customer can return after paying (the public page). */
  successUrl: string;
  /** The platform's payment window for fixed-amount invoices, in minutes. */
  invoiceExpiryMinutes?: number;
  /** Shown as a fee preview under a fixed amount. */
  activeFeePercent?: number;
  /** Opens the payout wallet editor when it is on the same page. */
  onConfigureWallet?: () => void;
  /** Otherwise, where payout wallets are edited. */
  walletSettingsHref?: string;
}) {
  const router = useRouter();
  const uid = useId();
  const ids = {
    store: `${uid}-store`,
    amount: `${uid}-amount`,
    currency: `${uid}-currency`,
    network: `${uid}-network`,
    memo: `${uid}-memo`,
    expiry: `${uid}-expiry`,
  };

  const [storeId, setStoreId] = useState<string>(stores[0]?.id ?? "");
  const store = stores.find((s) => s.id === storeId) ?? stores[0];

  const [pricingType, setPricingType] = useState<"fixed" | "open">("fixed");
  const [amount, setAmount] = useState<string>("150.00");
  // "any": the customer chooses on the payment page (universal checkout).
  const [currency, setCurrency] = useState<SupportedCurrency | "any">("any");
  const [network, setNetwork] = useState<NetworkKey | "any">("any");
  const [memo, setMemo] = useState<string>("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>("");
  const [created, setCreated] = useState<CreatedInvoice | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!created) {
      setQrDataUrl("");
      return;
    }
    // Print-ready high-contrast QR for PDF invoices (black on white).
    QRCode.toDataURL(created.payment_url, {
      width: 360,
      margin: 2,
      color: { dark: "#090d16", light: "#ffffff" },
    })
      .then(setQrDataUrl)
      .catch(() => setQrDataUrl(""));
  }, [created]);

  const copyLink = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.payment_url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!store) return;
    setError("");
    setCreating(true);
    try {
      const isOpen = pricingType === "open";
      const res = await fetch("/api/merchant/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchant_id: store.id,
          amount: isOpen ? 0 : Number(amount),
          // EURC is billed in euros: the client pays exactly this amount.
          amount_currency: currency === "EURC" ? "EUR" : "USD",
          allow_open_amount: isOpen,
          description: memo.trim() || undefined,
          currency: currency === "any" ? undefined : currency,
          network: network === "any" ? undefined : network,
          order_id: `INV-${Date.now().toString(36).toUpperCase()}`,
          success_url: successUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error || "The invoice link could not be created.");
        return;
      }
      // A link that leaves the choice to the customer has no payment instructions yet.
      const fixed = data.payment_instructions;
      const statedInEur = data.amount_currency === "EUR";
      setCreated({
        invoice_id: data.invoice_id,
        payment_url: data.payment_url,
        allow_open_amount: Boolean(data.allow_open_amount),
        pay_amount: fixed
          ? fixed.pay_amount
          : Number(statedInEur ? data.requested_amount : data.base_amount).toFixed(2),
        currency: fixed ? fixed.currency : statedInEur ? "EUR" : "USD",
        network_name: fixed ? fixed.network_name : "Network and coin chosen by the customer",
        description: data.description || null,
        expires_at: typeof data.expires_at === "string" ? data.expires_at : null,
      });
      setMemo("");
      router.refresh();
    } catch {
      setError("Network error: the invoice link was not created.");
    } finally {
      setCreating(false);
    }
  };

  const windowText = invoiceExpiryMinutes ? formatMinutes(invoiceExpiryMinutes) : null;
  const expiryNote =
    pricingType === "fixed"
      ? windowText
        ? `This invoice link is for one payment and expires ${windowText} after you create it. For a link that never expires, create a payment link.`
        : "This invoice link is for one payment and expires after the payment window set by Payvify; the exact time is shown once it is created. For a link that never expires, create a payment link."
      : `An open-amount link is for one payment and stays open for ${OPEN_AMOUNT_LINK_DAYS} days. Once your client enters the amount, they have ${windowText ?? "the platform's payment window"} to pay.`;

  const addressHint =
    network !== "any" && payoutAddressMissing(store, network) ? (
      <p className="text-xs text-amber-300 mt-1.5">
        Add your {ALL_SUPPORTED_NETWORKS[network].shortName} payout address first:{" "}
        {onConfigureWallet ? (
          <button
            type="button"
            onClick={onConfigureWallet}
            className="underline font-semibold text-emerald-400"
          >
            Configure {ALL_SUPPORTED_NETWORKS[network].shortName} wallet
          </button>
        ) : (
          <Link href={walletSettingsHref} className="underline font-semibold text-emerald-400">
            Payout wallets
          </Link>
        )}
      </p>
    ) : null;

  if (!store) {
    return (
      <p className="p-4 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-slate-300">
        Create a store with a payout wallet first (Developers, Stores), then come back to create
        invoice links.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <form onSubmit={handleGenerate} className="space-y-4">
        {stores.length > 1 && (
          <div>
            <label htmlFor={ids.store} className="block text-xs font-semibold text-slate-300 mb-1.5">
              Store
            </label>
            <select
              id={ids.store}
              value={store.id}
              onChange={(e) => setStoreId(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Fixed vs open amount */}
        <div
          role="tablist"
          aria-label="Invoice pricing mode"
          className="payvify-tablist grid grid-cols-2 gap-2 p-1 rounded-xl bg-carbon-950 border border-slate-800"
        >
          <button
            type="button"
            role="tab"
            aria-selected={pricingType === "fixed"}
            onClick={() => setPricingType("fixed")}
            className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
              pricingType === "fixed" ? "bg-carbon-850 text-emerald-300" : "text-slate-400 hover:text-white"
            }`}
          >
            {dict.dashboard.fixedAmountTab}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={pricingType === "open"}
            onClick={() => setPricingType("open")}
            className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
              pricingType === "open" ? "bg-carbon-850 text-emerald-300" : "text-slate-400 hover:text-white"
            }`}
          >
            {dict.dashboard.openAmountTab}
          </button>
        </div>

        <p
          id={ids.expiry}
          className="flex gap-2 p-3 rounded-xl bg-amber-950/20 border border-amber-500/30 text-[11px] leading-relaxed text-amber-100"
        >
          <Clock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-300" aria-hidden="true" />
          <span>
            {expiryNote}{" "}
            <Link href="/dashboard/links" className="underline font-semibold text-emerald-300">
              Payment links
            </Link>
          </span>
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {pricingType === "fixed" ? (
            <div>
              <label htmlFor={ids.amount} className="block text-xs font-semibold text-slate-300 mb-1.5">
                Invoice amount ({currency === "EURC" ? "EUR" : "USD"}) *
              </label>
              <input
                id={ids.amount}
                type="number"
                step="0.01"
                min="0.50"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                aria-describedby={ids.expiry}
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
              />
              {activeFeePercent !== undefined && (
                <div className="text-[11px] text-slate-500 mt-1 font-mono">
                  Payvify fee at {activeFeePercent.toFixed(2)}%:{" "}
                  {formatLinkAmount(
                    ((Number(amount) || 0) * activeFeePercent) / 100,
                    currency === "EURC" ? "EUR" : "USD"
                  )}
                </div>
              )}
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex flex-col justify-center">
              <div className="text-xs font-semibold text-emerald-300">Open-amount link</div>
              <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                Your client enters the amount in USD on the payment page, then gets exact payment
                instructions.
              </p>
            </div>
          )}

          <div>
            <label htmlFor={ids.currency} className="block text-xs font-semibold text-slate-300 mb-1.5">
              Coin
            </label>
            <select
              id={ids.currency}
              value={currency}
              onChange={(e) => setCurrency(e.target.value as SupportedCurrency | "any")}
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
            >
              {(network === "any"
                ? [...ANY_NETWORK_COINS]
                : ALL_SUPPORTED_NETWORKS[network]?.supportedCurrencies || ["USDC", "USDT"]
              ).map((sym) => (
                <option key={sym} value={sym}>
                  {coinOptionLabel(sym, network === "any")}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={ids.network} className="block text-xs font-semibold text-slate-300 mb-1.5">
              Network
            </label>
            <select
              id={ids.network}
              value={network}
              onChange={(e) => {
                const nextNet = e.target.value as NetworkKey | "any";
                setNetwork(nextNet);
                const allowed: ReadonlyArray<SupportedCurrency | "any"> =
                  nextNet === "any"
                    ? ANY_NETWORK_COINS
                    : ALL_SUPPORTED_NETWORKS[nextNet]?.supportedCurrencies || ["USDC"];
                if (!allowed.includes(currency)) setCurrency(allowed[0]);
              }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
            >
              <option value="any">Customer chooses (universal checkout)</option>
              <option value="base">Base (USDC, USDT, EURC, ETH)</option>
              <option value="solana">Solana (USDC, USDT, EURC, SOL)</option>
              <option value="bitcoin">Bitcoin (BTC)</option>
              <option value="tron">TRON (USDT TRC-20, TRX)</option>
              <option value="litecoin">Litecoin (LTC)</option>
              <option value="dogecoin">Dogecoin (DOGE)</option>
              <option value="polygon">Polygon (USDC, USDT, POL)</option>
              <option value="arbitrum">Arbitrum One (USDC, USDT, ETH)</option>
              <option value="bsc">BNB Smart Chain (USDC, USDT, BNB)</option>
              {isTestnetEnabled() && <option value="base_sepolia">Base Sepolia (local testing only)</option>}
            </select>
            {addressHint}
          </div>

          <div className="sm:col-span-2">
            <label htmlFor={ids.memo} className="block text-xs font-semibold text-slate-300 mb-1.5">
              {dict.dashboard.serviceMemoLabel} (optional)
            </label>
            <input
              id={ids.memo}
              type="text"
              maxLength={200}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder="For example: brand design retainer, November milestone"
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={creating}
          className="w-full py-3.5 px-5 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
        >
          {creating ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
              <span>Creating the invoice link...</span>
            </>
          ) : (
            <>
              <QrCode className="w-4 h-4" aria-hidden="true" />
              {/* Not dict.dashboard.createPaymentLinkBtn: that label says "Payment Link", the never-expiring kind. */}
              <span>{submitLabel || INVOICE_LINK_SUBMIT_LABEL}</span>
            </>
          )}
        </button>
      </form>

      {created && (
        <div
          className="p-5 rounded-2xl bg-emerald-950/25 border border-emerald-500/40 space-y-4"
          aria-live="polite"
        >
          <div className="flex flex-col sm:flex-row items-center gap-5">
            {qrDataUrl && (
              <div className="p-2 rounded-xl bg-white shrink-0 shadow-md">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={qrDataUrl}
                  alt={`QR code of the invoice link ${created.invoice_id}`}
                  width={140}
                  height={140}
                  className="rounded"
                />
              </div>
            )}

            <div className="flex-1 w-full min-w-0 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                  Invoice link ready
                </span>
                <span className="text-xs font-mono text-slate-300">{created.network_name}</span>
              </div>

              <div className="text-xl font-extrabold font-mono text-white break-words">
                {created.allow_open_amount
                  ? `Open amount (${created.currency})`
                  : `${created.pay_amount} ${created.currency}`}
              </div>

              {created.description && (
                <div className="text-xs text-slate-300 break-words">Memo: {created.description}</div>
              )}

              {created.expires_at && (
                <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-200">
                  <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                  {created.allow_open_amount ? "Open until" : "Expires"}{" "}
                  {formatUtcDateTime(created.expires_at)}
                </p>
              )}

              <div className="flex items-center gap-2">
                <code className="flex-1 min-w-0 p-2.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-300 break-all">
                  {created.payment_url}
                </code>
                <button
                  type="button"
                  onClick={copyLink}
                  aria-label={copied ? "Invoice link copied" : "Copy invoice link"}
                  className="p-2.5 rounded-lg bg-carbon-800 border border-slate-700 text-white shrink-0 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
                >
                  {copied ? (
                    <Check className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Copy className="w-4 h-4" aria-hidden="true" />
                  )}
                </button>
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {qrDataUrl && (
                  <a
                    href={qrDataUrl}
                    download={`payvify-qr-${created.invoice_id}.png`}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-white text-slate-950 hover:bg-slate-200 transition-colors"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    {dict.dashboard.downloadQrPngBtn}
                  </a>
                )}
                <a
                  href={created.payment_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
                >
                  Open checkout
                  <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
