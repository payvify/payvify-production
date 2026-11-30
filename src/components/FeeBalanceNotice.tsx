"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Info, Loader2 } from "lucide-react";

interface FeeBalanceResponse {
  balance_usd: number;
  limit_usd: number;
  blocked: boolean;
  payable: boolean;
  min_payment_usd: number;
  fee_percent: number;
  payment_networks: string[];
  payment_currencies: string[];
}

const NETWORK_LABELS: Record<string, string> = {
  base: "Base",
  polygon: "Polygon",
  arbitrum: "Arbitrum One",
  bsc: "BNB Smart Chain",
};

/**
 * Tells a merchant what they owe in fees that could not be taken on-chain, and
 * lets them pay it. Renders nothing while the balance is zero.
 */
export function FeeBalanceNotice() {
  const [data, setData] = useState<FeeBalanceResponse | null>(null);
  const [network, setNetwork] = useState("base");
  const [currency, setCurrency] = useState("USDC");
  const [paying, setPaying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/merchant/fee-balance", { cache: "no-store" });
      if (!res.ok) return;
      const json = (await res.json()) as FeeBalanceResponse;
      setData(json);
      if (json.payment_networks.length > 0) {
        setNetwork((current) =>
          json.payment_networks.includes(current) ? current : json.payment_networks[0]
        );
      }
    } catch {
      // The notice is informational; the dashboard works without it.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!data || data.balance_usd <= 0) return null;

  const balance = `$${data.balance_usd.toFixed(2)}`;
  const limit = `$${data.limit_usd.toFixed(2)}`;
  const feeText = `${data.fee_percent}%`;

  async function handlePay() {
    setPaying(true);
    setError(null);
    try {
      const res = await fetch("/api/merchant/fee-balance", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ network, currency }),
      });
      const json = (await res.json()) as { payment_url?: string; error?: string };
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

  const payControls = data.payable && data.payment_networks.length > 0 && (
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <select
        aria-label="Network to pay on"
        value={network}
        onChange={(e) => setNetwork(e.target.value)}
        disabled={paying}
        className="rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-xs text-white"
      >
        {data.payment_networks.map((key) => (
          <option key={key} value={key}>
            {NETWORK_LABELS[key] || key}
          </option>
        ))}
      </select>
      <select
        aria-label="Currency to pay in"
        value={currency}
        onChange={(e) => setCurrency(e.target.value)}
        disabled={paying}
        className="rounded-lg border border-white/15 bg-slate-900 px-3 py-2 text-xs text-white"
      >
        {data.payment_currencies.map((symbol) => (
          <option key={symbol} value={symbol}>
            {symbol}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={handlePay}
        disabled={paying}
        className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
      >
        {paying && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        Pay {balance} now
      </button>
    </div>
  );

  if (data.blocked) {
    return (
      <div
        role="alert"
        data-tour="fee-balance"
        className="mb-6 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 sm:p-5"
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-white">
              Bitcoin and other direct payments are paused
            </h2>
            <p className="mt-1 text-xs sm:text-sm leading-relaxed text-amber-100">
              To use BTC payments you have to pay your Payvify fee balance. A
              Bitcoin payment goes straight to your wallet, so the {feeText}{" "}
              platform fee cannot be taken from it automatically; it is added to
              a fee balance instead. Your balance is{" "}
              <strong className="text-white">{balance}</strong> and the limit is{" "}
              {limit}. Pay it in USDC or USDT and Bitcoin, Litecoin, Dogecoin,
              TRON and native-coin payments turn back on as soon as the payment
              is confirmed.
            </p>
            <p className="mt-2 text-xs leading-relaxed text-amber-200/80">
              Payments in USDC and USDT are not affected: their fee is taken
              on-chain at the moment of payment. Customers who try to pay with
              a paused method are told it is unavailable.
            </p>
            {payControls}
            {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div data-tour="fee-balance" className="mb-6 rounded-2xl border border-white/10 bg-white/5 p-4">
      <div className="flex items-start gap-3">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-400" />
        <div className="min-w-0">
          <p className="text-xs sm:text-sm leading-relaxed text-slate-200">
            <strong className="text-white">Fee balance: {balance}</strong> of{" "}
            {limit}. The {feeText} platform fee on payments that go straight to
            your wallet (Bitcoin, Litecoin, Dogecoin, TRON and native coins)
            cannot be taken on-chain, so it is added here, together with any
            white-label surcharge. When the balance reaches {limit}, those
            payment methods pause until you pay it.
          </p>
          {payControls}
          {error && <p className="mt-2 text-xs text-red-300">{error}</p>}
        </div>
      </div>
    </div>
  );
}
