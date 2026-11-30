"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, ExternalLink, ShieldAlert } from "lucide-react";
import {
  DISPLAY_FIATS,
  DISPLAY_FIAT_CODES,
  convertUsd,
  formatFiatAmount,
  isDisplayFiatCode,
  type DisplayFiatCode,
  type UsdRates,
} from "@/lib/fiat-rates";
import { tokenStandardFor } from "@/lib/invoice-rail";

/**
 * Checkout safety pieces: the plain-language payment line with the buyer's
 * currency, the network warning shown above the payment details, and the
 * confirmation a buyer gives before seeing the address for a manual transfer.
 */

const NATIVE_GAS: Record<string, string> = {
  base: "ETH",
  arbitrum: "ETH",
  base_sepolia: "ETH",
  polygon: "POL",
  bsc: "BNB",
  solana: "SOL",
  bitcoin: "BTC",
  litecoin: "LTC",
  dogecoin: "DOGE",
  tron: "TRX",
};

/** How the asset is identified on its network, as wallets and exchanges label it. */
export { tokenStandardFor };

const DISPLAY_FIAT_STORAGE_KEY = "payvify_display_fiat";

/** Shared across the page: fetched once, display only. */
let ratesPromise: Promise<UsdRates | null> | null = null;
function loadRates(): Promise<UsdRates | null> {
  if (!ratesPromise) {
    ratesPromise = fetch("/api/rates/fiat")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { available?: boolean; rates?: UsdRates } | null) =>
        data?.available && data.rates ? data.rates : null
      )
      .catch(() => null);
  }
  return ratesPromise;
}

/** The buyer's display currency: remembered across invoices, with live rates. */
function useDisplayFiat(defaultFiat?: DisplayFiatCode) {
  const [rates, setRates] = useState<UsdRates | null>(null);
  const [fiat, setFiat] = useState<DisplayFiatCode>("USD");

  useEffect(() => {
    let alive = true;
    void loadRates().then((r) => {
      if (alive) setRates(r);
    });
    try {
      const saved = window.localStorage.getItem(DISPLAY_FIAT_STORAGE_KEY);
      if (isDisplayFiatCode(saved)) setFiat(saved);
      else if (defaultFiat) setFiat(defaultFiat);
    } catch {
      if (defaultFiat) setFiat(defaultFiat);
    }
    return () => {
      alive = false;
    };
  }, [defaultFiat]);

  const choose = (next: string) => {
    if (!isDisplayFiatCode(next)) return;
    setFiat(next);
    try {
      window.localStorage.setItem(DISPLAY_FIAT_STORAGE_KEY, next);
    } catch {
      // the choice simply is not remembered
    }
  };

  return { rates, fiat, choose };
}

function FiatSelect({
  rates,
  fiat,
  onChange,
}: {
  rates: UsdRates;
  fiat: DisplayFiatCode;
  onChange: (next: string) => void;
}) {
  return (
    <label className="inline-flex items-center gap-2 text-[11px] text-slate-400">
      Show equivalent in
      <select
        value={fiat}
        onChange={(e) => onChange(e.target.value)}
        className="px-2 py-1 rounded-lg bg-carbon-900 border border-slate-700 text-[11px] text-white"
      >
        {DISPLAY_FIAT_CODES.filter((code) => code === "USD" || typeof rates[code] === "number").map((code) => (
          <option key={code} value={code}>
            {code} - {DISPLAY_FIATS[code].name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function PaymentSummaryLine({
  payAmount,
  currency,
  baseAmountUsd,
  status,
  defaultFiat,
}: {
  payAmount: string;
  currency: string;
  baseAmountUsd: number;
  status: string;
  /** Preselected display currency when the buyer has not chosen one (EUR for EURC). */
  defaultFiat?: DisplayFiatCode;
}) {
  const { rates, fiat, choose } = useDisplayFiat(defaultFiat);

  const usdText = formatFiatAmount(baseAmountUsd, "USD");
  const converted = fiat === "USD" ? null : convertUsd(baseAmountUsd, fiat, rates);
  const equivalent =
    converted === null
      ? `${usdText} USD`
      : `${usdText} USD / ${formatFiatAmount(converted, fiat)} ${fiat}`;
  const verb = status === "paid" ? "Paid" : status === "pending" ? "Send" : "Amount:";

  return (
    <div className="mt-2 space-y-1.5">
      <p className="text-sm text-slate-200 leading-snug">
        <span className="font-semibold text-white">
          {verb} {payAmount} {currency}
        </span>{" "}
        <span className="text-slate-300">(equivalent of {equivalent})</span>
      </p>
      {rates && <FiatSelect rates={rates} fiat={fiat} onChange={choose} />}
      {converted !== null && (
        <p className="text-[10px] text-slate-500">
          Converted at a live market rate for information only. The amount to send is the {currency} amount above.
        </p>
      )}
    </div>
  );
}

/**
 * The amount due before the coin is chosen: in the currency the merchant used,
 * with the dollar value and the buyer's own currency alongside.
 */
export function AmountDueLine({
  amountUsd,
  amountEur,
}: {
  amountUsd: number;
  /** Set when the merchant stated the amount in euros. */
  amountEur: number | null;
}) {
  const { rates, fiat, choose } = useDisplayFiat(amountEur !== null ? "EUR" : undefined);
  const main =
    amountEur !== null
      ? `${formatFiatAmount(amountEur, "EUR")} EUR`
      : `${formatFiatAmount(amountUsd, "USD")} USD`;
  const extras: string[] = [];
  if (amountEur !== null) extras.push(`${formatFiatAmount(amountUsd, "USD")} USD`);
  const converted =
    fiat === "USD" || (amountEur !== null && fiat === "EUR")
      ? null
      : convertUsd(amountUsd, fiat, rates);
  if (converted !== null) extras.push(`${formatFiatAmount(converted, fiat)} ${fiat}`);

  return (
    <div className="space-y-1.5">
      <p className="text-sm text-slate-200 leading-snug">
        <span className="font-semibold text-white">Amount due: {main}</span>
        {extras.length > 0 && (
          <span className="text-slate-300"> (equivalent of {extras.join(" / ")})</span>
        )}
      </p>
      {rates && <FiatSelect rates={rates} fiat={fiat} onChange={choose} />}
      {converted !== null && (
        <p className="text-[10px] text-slate-500">
          Converted at a live market rate for information only.
        </p>
      )}
    </div>
  );
}

export function NetworkSafetyWarning({
  network,
  networkName,
  currency,
  payAmount,
  routerOnly,
  routerAddress,
  explorerUrl,
  matchByHashOnly = false,
}: {
  network: string;
  networkName: string;
  currency: string;
  payAmount: string;
  /** A native EVM coin: found by its transaction hash only, never by scanning. */
  matchByHashOnly?: boolean;
  /** EVM router invoices are paid from a connected wallet, never by a plain transfer. */
  routerOnly: boolean;
  routerAddress: string | null;
  explorerUrl: string;
}) {
  const standard = tokenStandardFor(network, currency);
  const gas = NATIVE_GAS[network] || "";
  const isUtxo = network === "bitcoin" || network === "litecoin" || network === "dogecoin";
  const isTron = network === "tron";
  const coinName = networkName.replace(/ Mainnet$/, "");
  const isSolana = network === "solana";

  return (
    <div
      role="note"
      aria-label="Network and amount warning"
      className="p-4 sm:p-5 rounded-xl bg-amber-500/10 border-2 border-amber-500/50 space-y-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <ShieldAlert className="w-5 h-5 text-amber-300 shrink-0" />
        <span className="text-sm font-bold text-white">
          Selected network: {networkName} ({standard})
        </span>
      </div>
      <p className="text-xs sm:text-sm text-amber-50 leading-relaxed">
        <strong className="text-white">Important:</strong> send only{" "}
        <strong className="text-white">{currency}</strong> on{" "}
        <strong className="text-white">
          {networkName} ({standard})
        </strong>
        . A payment sent on another network (for example {isTron ? "Ethereum or BNB Chain" : "Ethereum, Tron or Optimism"}), or in another token, cannot be
        credited to this invoice and may be lost.
      </p>
      {routerOnly ? (
        <p className="text-xs text-amber-100/90 leading-relaxed">
          Pay this invoice from a wallet you control (MetaMask, Rabby, Coinbase Wallet) with the button below. A
          withdrawal from an exchange cannot pay it: the payment goes through a contract call that exchanges do not make.
        </p>
      ) : (
        <p className="text-xs text-amber-100/90 leading-relaxed">
          Send exactly <strong className="text-white">{payAmount} {currency}</strong>.{" "}
          {isUtxo
            ? `Your wallet adds the ${coinName} network fee on top; the amount that arrives must still be exactly this.`
            : "If you pay from an exchange (Binance, Kraken, Coinbase), add the exchange's withdrawal fee so the amount that arrives is exactly this."}
          {isTron &&
            " Exchanges label this network TRC20 or TRON. The payment is confirmed about a minute after it is sent; from an exchange, paste the transaction ID in the field below if it is not found by itself."}
          {isSolana &&
            " After paying from an exchange, paste the transaction signature in the field below so the payment can be matched."}
          {matchByHashOnly &&
            " Paying from a browser wallet with the button below is matched automatically. After paying by QR code or from an exchange, paste the transaction hash in the field below: without it the payment cannot be matched to this invoice."}
        </p>
      )}
      {gas && !isUtxo && (
        <p className="text-[11px] text-amber-100/80">
          {isTron
            ? `Keep some TRX (or energy) in the sending wallet: a USDT transfer on TRON costs network resources, paid in TRX.`
            : `Keep a little ${gas} in the sending wallet: it pays the ${networkName} network fee.`}
        </p>
      )}
      {routerOnly && routerAddress && (
        <a
          href={`${explorerUrl.replace(/\/$/, "")}/address/${routerAddress}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-carbon-950/70 border border-slate-700 text-[11px] font-mono text-sky-200 hover:text-white"
        >
          Non-custodial router contract {routerAddress.slice(0, 8)}...{routerAddress.slice(-6)}
          <ExternalLink className="w-3 h-3" />
        </a>
      )}
    </div>
  );
}

const confirmationKey = (invoiceId: string) => `payvify_network_confirmed_${invoiceId}`;

/**
 * Hides the address, amount and QR code of a manual transfer until the buyer
 * confirms the network they are about to use.
 */
export function ManualTransferGate({
  enabled = true,
  invoiceId,
  currency,
  networkName,
  children,
}: {
  /** False when the panel holds no manual transfer (a router invoice's QR only opens this page). */
  enabled?: boolean;
  invoiceId: string;
  currency: string;
  networkName: string;
  children: ReactNode;
}) {
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    try {
      if (window.sessionStorage.getItem(confirmationKey(invoiceId)) === "1") setConfirmed(true);
    } catch {
      // not remembered: the buyer ticks the box again
    }
  }, [invoiceId]);

  if (!enabled) return <>{children}</>;

  return (
    <div className="space-y-3">
      <label className="flex items-start gap-2.5 p-3 rounded-xl bg-carbon-900 border border-slate-700 cursor-pointer text-xs text-slate-200">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => {
            setConfirmed(e.target.checked);
            try {
              if (e.target.checked) window.sessionStorage.setItem(confirmationKey(invoiceId), "1");
              else window.sessionStorage.removeItem(confirmationKey(invoiceId));
            } catch {
              // ignore
            }
          }}
          className="w-4 h-4 mt-0.5 accent-emerald-500"
        />
        <span>
          I confirm I am sending <strong className="text-white">{currency}</strong> on{" "}
          <strong className="text-white">{networkName}</strong>.
        </span>
      </label>
      <div className="relative">
        <div
          aria-hidden={!confirmed}
          className={confirmed ? "" : "blur-sm select-none pointer-events-none opacity-60"}
        >
          {children}
        </div>
        {!confirmed && (
          <div className="absolute inset-0 flex items-center justify-center p-4">
            <p className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-carbon-950/95 border border-amber-500/40 text-xs text-amber-100 text-center">
              <AlertTriangle className="w-4 h-4 text-amber-300 shrink-0" />
              Tick the confirmation above to show the payment details.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
