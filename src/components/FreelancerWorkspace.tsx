"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { isTestnetEnabled } from "@/lib/testnet";

/** The coins offered when the customer chooses the network, and how they are labelled. */
const ANY_NETWORK_COINS = ["any", "USDC", "USDT", "EURC", "ETH"] as const;
const COIN_LABELS: Record<string, string> = {
  USDC: "USDC (USD Coin)",
  USDT: "USDT (Tether USD)",
  EURC: "EURC (Euro Coin)",
  SOL: "SOL (Native Solana)",
  BTC: "BTC (Native Bitcoin)",
  ETH: "ETH (Native Ether)",
  POL: "POL (Native Polygon)",
  BNB: "BNB (Native BNB Chain)",
};
function coinOptionLabel(sym: string, anyNetwork: boolean): string {
  if (sym === "any") return "Any coin (customer chooses)";
  const label = COIN_LABELS[sym] || sym;
  if (!anyNetwork) return label;
  if (sym === "EURC") return `${label}, on Base or Solana`;
  if (sym === "ETH") return `${label}, on Base or Arbitrum`;
  return `${label}, any network`;
}
import {
  Zap,
  QrCode,
  Download,
  Copy,
  Check,
  ExternalLink,
  UserCheck,
  FileSpreadsheet,
  ShieldCheck,
  Wallet,
  Lock,
  Loader2,
} from "lucide-react";
import {
  ALL_SUPPORTED_NETWORKS,
  getExplorerTxUrl,
  isValidBitcoinAddress,
  isValidLitecoinAddress,
  isValidDogecoinAddress,
  isValidTronAddress,
  isValidSolanaAddress,
  type NetworkKey,
  type SupportedCurrency,
} from "@/lib/chain-constants";
import type { MerchantRow, InvoiceRow } from "@/lib/db";
import type { TranslationDictionary } from "@/i18n/en";

type SafeStore = Omit<
  MerchantRow,
  "api_key_hash" | "api_key_encrypted" | "webhook_secret_encrypted"
>;

interface FreelancerWorkspaceProps {
  dict: TranslationDictionary;
  user: {
    id: string;
    username: string;
    role: "merchant" | "super_admin";
    is_verified: boolean;
    two_fa_enabled: boolean;
    bio: string | null;
  };
  primaryStore: SafeStore | undefined;
  invoices: InvoiceRow[];
  activeFeePercent: number;
  appBaseUrl: string;
  /** Totals over the whole history, computed on the server. */
  earnings?: { paidCount: number; grossUsd: number; feesUsd: number; netUsd: number };
}

export function FreelancerWorkspace({
  dict,
  user,
  primaryStore,
  invoices,
  activeFeePercent,
  appBaseUrl,
  earnings,
}: FreelancerWorkspaceProps) {
  const router = useRouter();

  // 10-Second Link Generator State
  const [pricingType, setPricingType] = useState<"fixed" | "open">("fixed");
  const [amount, setAmount] = useState<string>("150.00");
  // "any": the customer chooses on the payment page (universal checkout).
  const [currency, setCurrency] = useState<SupportedCurrency | "any">("any");
  const [network, setNetwork] = useState<NetworkKey | "any">("any");
  const [memo, setMemo] = useState<string>("");
  const [creating, setCreating] = useState(false);

  const [createdInvoice, setCreatedInvoice] = useState<{
    invoice_id: string;
    payment_url: string;
    allow_open_amount: boolean;
    pay_amount: string;
    currency: string;
    network_name: string;
    description: string | null;
  } | null>(null);
  const [pdfQrDataUrl, setPdfQrDataUrl] = useState<string>("");

  // Public Profile & Bio State
  const [bio, setBio] = useState<string>(user.bio || "");
  const [savingBio, setSavingBio] = useState(false);
  const [profileQrUrl, setProfileQrUrl] = useState<string>("");

  // Quick Wallet / 2FA Drawer State
  const [showWalletEditor, setShowWalletEditor] = useState(false);
  useEffect(() => {
    const open = () => {
      setShowWalletEditor(true);
      window.setTimeout(() => {
        document.getElementById("payout-wallet-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
    };
    window.addEventListener("payvify:edit-payout-wallets", open);
    return () => window.removeEventListener("payvify:edit-payout-wallets", open);
  }, []);
  const [payoutWalletInput, setPayoutWalletInput] = useState<string>(
    primaryStore?.wallet_base || ""
  );
  const [solanaWalletInput, setSolanaWalletInput] = useState<string>(
    primaryStore?.solana_payout_address || ""
  );
  const [bitcoinWalletInput, setBitcoinWalletInput] = useState<string>(
    primaryStore?.bitcoin_payout_address || ""
  );
  const [litecoinWalletInput, setLitecoinWalletInput] = useState<string>(
    primaryStore?.litecoin_payout_address || ""
  );
  const [dogecoinWalletInput, setDogecoinWalletInput] = useState<string>(
    primaryStore?.dogecoin_payout_address || ""
  );
  const [tronWalletInput, setTronWalletInput] = useState<string>(
    primaryStore?.tron_payout_address || ""
  );
  const [walletOtp, setWalletOtp] = useState<string>("");
  const [savingWallet, setSavingWallet] = useState(false);

  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const publicProfileUrl = `${appBaseUrl}/@${encodeURIComponent(user.username)}`;

  useEffect(() => {
    QRCode.toDataURL(publicProfileUrl, {
      width: 200,
      margin: 1,
      color: { dark: "#0f172a", light: "#ffffff" },
    })
      .then(setProfileQrUrl)
      .catch(() => {});
  }, [publicProfileUrl]);

  useEffect(() => {
    if (!createdInvoice) {
      setPdfQrDataUrl("");
      return;
    }
    // Print-ready high-contrast QR for PDF invoices (black on white, 360px)
    QRCode.toDataURL(createdInvoice.payment_url, {
      width: 360,
      margin: 2,
      color: { dark: "#090d16", light: "#ffffff" },
    })
      .then(setPdfQrDataUrl)
      .catch(() => {});
  }, [createdInvoice]);

  const copyText = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleGenerateLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryStore) return;
    setFeedback(null);
    setCreating(true);

    try {
      const isOpen = pricingType === "open";
      const orderRef = `INV-${Date.now().toString(36).toUpperCase()}`;

      const res = await fetch("/api/merchant/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchant_id: primaryStore.id,
          amount: isOpen ? 0 : Number(amount),
          // EURC is billed in euros: the client pays exactly this amount.
          amount_currency: currency === "EURC" ? "EUR" : "USD",
          allow_open_amount: isOpen,
          description: memo.trim() || undefined,
          currency: currency === "any" ? undefined : currency,
          network: network === "any" ? undefined : network,
          order_id: orderRef,
          success_url: publicProfileUrl,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Could not create payment link.",
        });
        return;
      }

      // A link that leaves the choice to the customer has no payment instructions yet.
      const fixed = data.payment_instructions;
      const statedInEur = data.amount_currency === "EUR";
      setCreatedInvoice({
        invoice_id: data.invoice_id,
        payment_url: data.payment_url,
        allow_open_amount: Boolean(data.allow_open_amount),
        pay_amount: fixed
          ? fixed.pay_amount
          : Number(statedInEur ? data.requested_amount : data.base_amount).toFixed(2),
        currency: fixed ? fixed.currency : statedInEur ? "EUR" : "USD",
        network_name: fixed
          ? fixed.network_name
          : "Network and coin chosen by the customer",
        description: data.description || null,
      });
      setMemo("");
      router.refresh();
    } catch {
      setFeedback({
        type: "error",
        text: "Network error while creating link.",
      });
    } finally {
      setCreating(false);
    }
  };

  const handleSaveBio = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBio(true);
    setFeedback(null);

    try {
      const res = await fetch("/api/user/mode", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bio }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Failed to update bio.",
        });
        return;
      }
      setFeedback({
        type: "success",
        text: `Saved public bio on /@${user.username}.`,
      });
      router.refresh();
    } finally {
      setSavingBio(false);
    }
  };

  const handleRequestWalletOtp = async () => {
    try {
      const res = await fetch("/api/merchant/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_wallet_lock_otp" }),
      });
      const data = await res.json().catch(() => ({}));
      setFeedback({
        type: res.ok ? "success" : "error",
        text: data.message || data.error || (res.ok ? "Code sent." : "The code could not be sent."),
      });
    } catch {
      setFeedback({ type: "error", text: "Network error: the code was not sent." });
    }
  };

  const handleUpdateAllNetworkWallets = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!primaryStore) return;
    setSavingWallet(true);
    setFeedback(null);
    const previousBase = (primaryStore.wallet_base || "").toLowerCase();
    const followBase = (current: string | undefined) =>
      !current || current.toLowerCase() === previousBase ? payoutWalletInput : current;

    try {
      const res = await fetch("/api/merchant/stores", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          store_id: primaryStore.id,
          name: primaryStore.name,
          callback_url: primaryStore.callback_url || "",
          default_settlement_mode: primaryStore.default_settlement_mode,
          wallet_base: payoutWalletInput,
          // A network that was set to its own address (in Developer mode) keeps it;
          // only networks that followed the Base wallet follow the new one.
          wallet_polygon: followBase(primaryStore.wallet_polygon),
          wallet_arbitrum: followBase(primaryStore.wallet_arbitrum),
          wallet_bsc: followBase(primaryStore.wallet_bsc),
          wallet_base_sepolia: followBase(primaryStore.wallet_base_sepolia),
          solana_payout_address: solanaWalletInput,
          bitcoin_payout_address: bitcoinWalletInput,
          litecoin_payout_address: litecoinWalletInput,
          dogecoin_payout_address: dogecoinWalletInput,
          tron_payout_address: tronWalletInput,
          wallet_lock_otp: walletOtp || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "error",
          text: data.error || "Failed to update payout wallet.",
        });
        return;
      }
      setWalletOtp("");
      setShowWalletEditor(false);
      setFeedback({
        type: "success",
        text: "Payout wallets saved.",
      });
      router.refresh();
    } catch {
      setFeedback({ type: "error", text: "Network error: the payout wallets were not saved." });
    } finally {
      setSavingWallet(false);
    }
  };

  // The full history, built on the server (the list shows the latest only).
  const handleExportCsv = () => {
    window.location.href = "/api/merchant/invoices/export";
  };

  // Net Income KPIs
  const paidInvoices = invoices.filter((i) => i.status === "paid");
  // The server's totals cover the whole history; the list holds the latest only.
  const paidCount = earnings?.paidCount ?? paidInvoices.length;
  const grossSettled =
    earnings?.grossUsd ?? paidInvoices.reduce((s, i) => s + Number(i.base_amount), 0);
  const totalPlatformFees =
    earnings?.feesUsd ??
    paidInvoices.reduce((s, i) => s + Number(i.fee_amount || 0), 0);
  const netReceived =
    earnings?.netUsd ??
    paidInvoices.reduce((s, i) => s + Number(i.merchant_amount || 0), 0);

  const previewNumeric = pricingType === "fixed" ? Number(amount) || 0 : 0;
  const previewFee = (previewNumeric * activeFeePercent) / 100;
  const previewNet = Math.max(0, previewNumeric - previewFee);

  return (
    <div className="space-y-8">
      {feedback && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-xs sm:text-sm ${
            feedback.type === "success"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Net Income & Wallet KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-2xl bg-carbon-900 border border-emerald-500/35">
          <div className="text-xs text-slate-400">
            {dict.dashboard.colNetReceived} (Settled)
          </div>
          <div className="text-2xl font-extrabold font-mono text-emerald-400 mt-1">
            ${netReceived.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Direct to self-custody wallet
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800">
          <div className="text-xs text-slate-400">
            {dict.dashboard.colGross}
          </div>
          <div className="text-2xl font-extrabold font-mono text-white mt-1">
            ${grossSettled.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {paidCount} paid invoice(s)
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800">
          <div className="text-xs text-slate-400">
            Platform Routing Fees ({activeFeePercent.toFixed(2)}%)
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-200 mt-1">
            ${totalPlatformFees.toFixed(2)}
          </div>
          <div className="text-[11px] text-emerald-400 mt-1">
            Zero monthly subscription
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">Receiving Wallet</span>
            <button
              type="button"
              onClick={() => setShowWalletEditor((v) => !v)}
              className="text-xs font-semibold text-emerald-400 hover:underline"
            >
              {showWalletEditor ? "Close" : "Change"}
            </button>
          </div>
          <div className="font-mono text-xs text-white truncate mt-1">
            {primaryStore?.wallet_base || "Not configured"}
          </div>
          <div className="text-[11px] text-slate-500 mt-1 flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            <span>100% Non-Custodial</span>
          </div>
        </div>
      </div>

      {/* Collapsible Wallet Editor (2FA Protected) */}
      {showWalletEditor && primaryStore && (
        <form
          id="payout-wallet-editor"
          onSubmit={handleUpdateAllNetworkWallets}
          className="p-5 rounded-2xl bg-carbon-900 border border-emerald-500/35 space-y-4"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Wallet className="w-4 h-4 text-emerald-400" />
            <span>
              Update Multi-Chain Receiving Wallets (EVM, Solana &amp; Bitcoin)
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                EVM Wallet (Base, Polygon, Arbitrum, BSC) *
              </label>
              <input
                type="text"
                required
                spellCheck={false}
                value={payoutWalletInput}
                onChange={(e) => setPayoutWalletInput(e.target.value)}
                placeholder="0x..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Solana Wallet (Base58 — Optional)
              </label>
              <input
                type="text"
                spellCheck={false}
                value={solanaWalletInput}
                onChange={(e) => setSolanaWalletInput(e.target.value)}
                placeholder="Base58 Solana Address"
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
              {solanaWalletInput.trim() &&
                !isValidSolanaAddress(solanaWalletInput) && (
                  <p className="text-[11px] text-rose-400 mt-1">
                    Enter a valid 32-byte Base58 Solana address.
                  </p>
                )}
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">
                Bitcoin Wallet (bc1q / bc1p / 1 / 3 — Optional)
              </label>
              <input
                type="text"
                spellCheck={false}
                value={bitcoinWalletInput}
                onChange={(e) => setBitcoinWalletInput(e.target.value)}
                placeholder="bc1q... or bc1p..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
              {bitcoinWalletInput.trim() &&
                !isValidBitcoinAddress(bitcoinWalletInput) && (
                  <p className="text-[11px] text-rose-400 mt-1">
                    Enter a valid Mainnet Bitcoin address.
                  </p>
                )}
            </div>
            <div>
              <label htmlFor="payout-litecoin" className="block text-[11px] text-slate-400 mb-1">
                Litecoin Wallet (ltc1 / L / M — Optional)
              </label>
              <input
                id="payout-litecoin"
                type="text"
                spellCheck={false}
                value={litecoinWalletInput}
                onChange={(e) => setLitecoinWalletInput(e.target.value)}
                placeholder="ltc1q... or L..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
              {litecoinWalletInput.trim() &&
                !isValidLitecoinAddress(litecoinWalletInput) && (
                  <p className="text-[11px] text-rose-400 mt-1">
                    Enter a valid Litecoin address (the checksum did not match).
                  </p>
                )}
            </div>
            <div>
              <label htmlFor="payout-dogecoin" className="block text-[11px] text-slate-400 mb-1">
                Dogecoin Wallet (D / A / 9 — Optional)
              </label>
              <input
                id="payout-dogecoin"
                type="text"
                spellCheck={false}
                value={dogecoinWalletInput}
                onChange={(e) => setDogecoinWalletInput(e.target.value)}
                placeholder="D..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
              {dogecoinWalletInput.trim() &&
                !isValidDogecoinAddress(dogecoinWalletInput) && (
                  <p className="text-[11px] text-rose-400 mt-1">
                    Enter a valid Dogecoin address (the checksum did not match).
                  </p>
                )}
            </div>
            <div>
              <label htmlFor="payout-tron" className="block text-[11px] text-slate-400 mb-1">
                TRON Wallet for USDT TRC-20 and TRX (T... — Optional)
              </label>
              <input
                id="payout-tron"
                type="text"
                spellCheck={false}
                value={tronWalletInput}
                onChange={(e) => setTronWalletInput(e.target.value)}
                placeholder="T..."
                className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
              {tronWalletInput.trim() &&
                !isValidTronAddress(tronWalletInput) && (
                  <p className="text-[11px] text-rose-400 mt-1">
                    Enter a valid TRON address (T..., 34 characters).
                  </p>
                )}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-3">
            {(user.two_fa_enabled || user.role === "super_admin") && (
              <div className="flex gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={walletOtp}
                  onChange={(e) =>
                    setWalletOtp(e.target.value.replace(/\D/g, ""))
                  }
                  placeholder="6-digit OTP"
                  className="w-36 px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-400"
                />
                <button
                  type="button"
                  onClick={handleRequestWalletOtp}
                  className="px-3 py-2 rounded-xl bg-carbon-800 border border-slate-700 text-xs font-semibold text-amber-300 whitespace-nowrap"
                >
                  <Lock className="w-3.5 h-3.5 inline mr-1" />
                  OTP
                </button>
              </div>
            )}
            <button
              type="submit"
              disabled={savingWallet}
              className="py-2.5 px-5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
            >
              {savingWallet ? "Saving..." : "Save Wallets"}
            </button>
          </div>
        </form>
      )}

      {/* Main Two-Column Freelancer Grid: 10-Sec Generator + Public @username Profile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* LEFT: 10-Second Payment Link & PDF QR Generator */}
        <div data-tour="fl-quick-invoice" className="lg:col-span-7 p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold mb-2">
              <Zap className="w-3.5 h-3.5" />
              <span>Zero-Code Client Billing</span>
            </div>
            <h2 className="text-xl font-bold text-white">
              {dict.dashboard.quickGeneratorTitle}
            </h2>
            <p className="text-xs text-slate-400 mt-1">
              {dict.dashboard.quickGeneratorSubtitle}
            </p>
          </div>

          <form onSubmit={handleGenerateLink} className="space-y-4">
            {/* Fixed vs Open Amount Toggle */}
            <div
              role="tablist"
              aria-label="Invoice Pricing Mode"
              className="payvify-tablist grid grid-cols-2 gap-2 p-1 rounded-xl bg-carbon-950 border border-slate-800"
            >
              <button
                type="button"
                role="tab"
                aria-selected={pricingType === "fixed"}
                onClick={() => setPricingType("fixed")}
                className={`py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                  pricingType === "fixed"
                    ? "bg-carbon-850 text-emerald-300"
                    : "text-slate-400 hover:text-white"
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
                  pricingType === "open"
                    ? "bg-carbon-850 text-emerald-300"
                    : "text-slate-400 hover:text-white"
                }`}
              >
                {dict.dashboard.openAmountTab}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {pricingType === "fixed" ? (
                <div>
                  <label
                    htmlFor="fl-amount"
                    className="block text-xs font-semibold text-slate-300 mb-1.5"
                  >
                    Invoice Amount ({currency === "EURC" ? "EUR" : "USD"}) *
                  </label>
                  <input
                    id="fl-amount"
                    type="number"
                    step="0.01"
                    min="0.50"
                    required
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm font-mono text-white focus:outline-none focus:border-emerald-500"
                  />
                  <div className="text-[11px] text-slate-500 mt-1 font-mono">
                    Fee ({activeFeePercent.toFixed(2)}%): ${previewFee.toFixed(2)} &middot; Net: ${previewNet.toFixed(2)}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex flex-col justify-center">
                  <div className="text-xs font-semibold text-emerald-300">
                    Open-Amount Link Active
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 leading-relaxed">
                    Your client enters the USD amount on checkout before locking exact stablecoin instructions.
                  </p>
                </div>
              )}

              <div>
                <label
                  htmlFor="fl-currency"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Settlement Asset
                </label>
                <select
                  id="fl-currency"
                  value={currency}
                  onChange={(e) =>
                    setCurrency(e.target.value as SupportedCurrency | "any")
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
                >
                  {(network === "any"
                    ? [...ANY_NETWORK_COINS]
                    : ALL_SUPPORTED_NETWORKS[network]?.supportedCurrencies || [
                        "USDC",
                        "USDT",
                      ]
                  ).map((sym) => (
                    <option key={sym} value={sym}>
                      {coinOptionLabel(sym, network === "any")}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="fl-network"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  Blockchain Network
                </label>
                <select
                  id="fl-network"
                  value={network}
                  onChange={(e) => {
                    const nextNet = e.target.value as NetworkKey | "any";
                    setNetwork(nextNet);
                    const allowed: ReadonlyArray<SupportedCurrency | "any"> =
                      nextNet === "any"
                        ? ANY_NETWORK_COINS
                        : ALL_SUPPORTED_NETWORKS[nextNet]?.supportedCurrencies || ["USDC"];
                    if (!allowed.includes(currency)) {
                      setCurrency(allowed[0]);
                    }
                  }}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white"
                >
                  <option value="any">
                    Customer chooses (universal checkout)
                  </option>
                  <option value="base">Base Mainnet (~$0.004 gas, 2s)</option>
                  <option value="solana">
                    Solana Mainnet (~$0.0005 fee, ~0.4s — USDC / USDT / SOL)
                  </option>
                  <option value="bitcoin">
                    Bitcoin Mainnet (Direct UTXO BTC — Zero Custody)
                  </option>
                  <option value="tron">TRON (USDT TRC-20 or TRX)</option>
                  <option value="litecoin">Litecoin Mainnet (LTC, ~2.5 min blocks)</option>
                  <option value="dogecoin">Dogecoin Mainnet (DOGE, ~1 min blocks)</option>
                  <option value="polygon">Polygon Mainnet (~$0.008 gas, 2s)</option>
                  <option value="arbitrum">Arbitrum One (~$0.01 gas, 1s)</option>
                  <option value="bsc">BNB Smart Chain / BSC</option>
                  {isTestnetEnabled() && (
                    <option value="base_sepolia">
                      Base Sepolia Testnet (Free Local Sandbox)
                    </option>
                  )}
                </select>
                {network === "solana" &&
                  !primaryStore?.solana_payout_address?.trim() && (
                    <p className="text-xs text-amber-300 mt-1.5">
                      Add your Solana Base58 payout address first:{" "}
                      <button
                        type="button"
                        onClick={() => setShowWalletEditor(true)}
                        className="underline font-semibold text-emerald-400"
                      >
                        Configure Solana Wallet
                      </button>
                    </p>
                  )}
                {(network === "litecoin" || network === "dogecoin" || network === "tron") &&
                  !(network === "litecoin"
                    ? primaryStore?.litecoin_payout_address
                    : network === "dogecoin"
                      ? primaryStore?.dogecoin_payout_address
                      : primaryStore?.tron_payout_address)?.trim() && (
                    <p className="text-xs text-amber-300 mt-1.5">
                      Add your {ALL_SUPPORTED_NETWORKS[network].shortName} payout address first:{" "}
                      <button
                        type="button"
                        onClick={() => setShowWalletEditor(true)}
                        className="underline font-semibold text-emerald-400"
                      >
                        Configure {ALL_SUPPORTED_NETWORKS[network].shortName} Wallet
                      </button>
                    </p>
                  )}
                {network === "bitcoin" &&
                  !primaryStore?.bitcoin_payout_address?.trim() && (
                    <p className="text-xs text-amber-300 mt-1.5">
                      Add your Bitcoin Mainnet payout address first:{" "}
                      <button
                        type="button"
                        onClick={() => setShowWalletEditor(true)}
                        className="underline font-semibold text-emerald-400"
                      >
                        Configure Bitcoin Wallet
                      </button>
                    </p>
                  )}
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="fl-memo"
                  className="block text-xs font-semibold text-slate-300 mb-1.5"
                >
                  {dict.dashboard.serviceMemoLabel} (Optional)
                </label>
                <input
                  id="fl-memo"
                  type="text"
                  maxLength={200}
                  value={memo}
                  onChange={(e) => setMemo(e.target.value)}
                  placeholder="e.g., Brand Design Retainer — November Milestone"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={creating}
              className="w-full py-3.5 px-5 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors flex items-center justify-center gap-2"
            >
              {creating ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Generating Link & QR...</span>
                </>
              ) : (
                <>
                  <QrCode className="w-4 h-4" />
                  <span>{dict.dashboard.createPaymentLinkBtn}</span>
                </>
              )}
            </button>
          </form>

          {/* Instant Shareable Link & Printable PDF QR Result */}
          {createdInvoice && (
            <div className="p-5 rounded-2xl bg-emerald-950/25 border border-emerald-500/40 space-y-4">
              <div className="flex flex-col sm:flex-row items-center gap-5">
                {pdfQrDataUrl && (
                  <div className="p-2 rounded-xl bg-white shrink-0 shadow-md">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={pdfQrDataUrl}
                      alt="Printable Invoice QR Code"
                      width={140}
                      height={140}
                      className="rounded"
                    />
                  </div>
                )}

                <div className="flex-1 w-full space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-mono uppercase tracking-wider text-emerald-400">
                      Shareable Invoice Ready
                    </span>
                    <span className="text-xs font-mono text-slate-300">
                      {createdInvoice.network_name}
                    </span>
                  </div>

                  <div className="text-xl font-extrabold font-mono text-white">
                    {createdInvoice.allow_open_amount
                      ? `Open Amount (${createdInvoice.currency})`
                      : `${createdInvoice.pay_amount} ${createdInvoice.currency}`}
                  </div>

                  {createdInvoice.description && (
                    <div className="text-xs text-slate-300">
                      Memo: {createdInvoice.description}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <code className="flex-1 p-2.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-300 break-all">
                      {createdInvoice.payment_url}
                    </code>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(createdInvoice.payment_url, "fl_inv_url")
                      }
                      className="p-2.5 rounded-lg bg-carbon-800 border border-slate-700 text-white shrink-0"
                    >
                      {copiedKey === "fl_inv_url" ? (
                        <Check className="w-4 h-4 text-emerald-400" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    {pdfQrDataUrl && (
                      <a
                        href={pdfQrDataUrl}
                        download={`payvify-qr-${createdInvoice.invoice_id}.png`}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-white text-slate-950 hover:bg-slate-200 transition-colors"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {dict.dashboard.downloadQrPngBtn}
                      </a>
                    )}
                    <a
                      href={createdInvoice.payment_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
                    >
                      Open Checkout
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT: Public Freelancer Profile (https://payvify.io/@username) */}
        <div data-tour="fl-public-profile" className="lg:col-span-5 p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 mb-1">
                <UserCheck className="w-3.5 h-3.5" />
                <span>Permanent Payment & Tipping Handle</span>
              </div>
              <h2 className="text-lg font-bold text-white">
                {dict.dashboard.publicProfileTitle}
              </h2>
            </div>
            {profileQrUrl && (
              <div className="p-1.5 rounded-lg bg-white shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={profileQrUrl}
                  alt={`@${user.username} QR`}
                  width={68}
                  height={68}
                />
              </div>
            )}
          </div>

          <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
            <div className="text-[11px] text-slate-400">
              Shareable Public URL
            </div>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono text-emerald-300 break-all">
                {publicProfileUrl}
              </code>
              <button
                type="button"
                onClick={() => copyText(publicProfileUrl, "pub_profile")}
                className="p-2 rounded-lg bg-carbon-800 border border-slate-700 text-white"
              >
                {copiedKey === "pub_profile" ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
              </button>
              <a
                href={`/@${encodeURIComponent(user.username)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                title="Open Public Profile"
              >
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <form onSubmit={handleSaveBio} className="space-y-3">
            <label
              htmlFor="freelancer-bio"
              className="block text-xs font-semibold text-slate-300"
            >
              {dict.dashboard.bioLabel}
            </label>
            <textarea
              id="freelancer-bio"
              rows={3}
              maxLength={400}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Full-Stack Engineer & Product Designer. Pay retainers, milestones, or tips directly in USDC/USDT with instant on-chain confirmation."
              className="w-full p-3 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500 leading-relaxed"
            />
            <button
              type="submit"
              disabled={savingBio}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-white transition-colors"
            >
              {savingBio ? "Saving..." : dict.dashboard.saveBioBtn}
            </button>
          </form>
        </div>
      </div>

      {/* NET INCOME & ACCOUNTING LEDGER WITH 1-CLICK EXPORT CSV */}
      <section data-tour="fl-ledger" className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-white">
              {dict.dashboard.accountingTitle}
            </h2>
            <p className="text-xs text-slate-400">
              Transparent reconciliation of gross client payments, {activeFeePercent.toFixed(2)}% platform routing fees, and net stablecoins settled in your wallet.
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors self-start sm:self-auto"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {dict.dashboard.exportCsvBtn}
          </button>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label={dict.dashboard.accountingTitle}
          className="table-wrapper"
        >
          <table className="responsive-stack">
            <thead>
              <tr>
                <th>{dict.dashboard.colDateMemo}</th>
                <th>Network</th>
                <th>{dict.dashboard.colGross}</th>
                <th>{dict.dashboard.colPlatformFee}</th>
                <th>{dict.dashboard.colNetReceived}</th>
                <th>Status</th>
                <th>{dict.dashboard.colTxExplorer}</th>
              </tr>
            </thead>
            <tbody>
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-slate-400">
                    No client payments recorded yet. Create a link above or share your /@{user.username} page.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => {
                  const explorerUrl =
                    inv.tx_hash && inv.network
                      ? getExplorerTxUrl(inv.network, inv.tx_hash)
                      : null;
                  // Left to the customer, who has not chosen yet: amounts are in USD.
                  const awaitingChoice = !inv.network;
                  const coin = inv.currency ?? "USD";

                  return (
                    <tr key={inv.id}>
                      <th scope="row" className="text-xs">
                        <div className="font-semibold text-white">
                          {inv.description || inv.order_id}
                        </div>
                        <div className="text-[11px] font-mono text-slate-400 mt-0.5">
                          {new Date(inv.created_at).toLocaleDateString("en-US", {
                            year: "numeric",
                            month: "short",
                            day: "numeric",
                          })}{" "}
                          &middot; {inv.id}
                        </div>
                      </th>
                      <td
                        data-label="Network"
                        className="font-mono text-xs uppercase text-slate-300"
                      >
                        {inv.network
                          ? ALL_SUPPORTED_NETWORKS[inv.network]?.shortName || inv.network
                          : "Customer choice"}
                      </td>
                      <td
                        data-label={dict.dashboard.colGross}
                        className="font-mono text-xs text-white"
                      >
                        {inv.allow_open_amount === 1
                          ? `Open (${coin})`
                          : `$${Number(inv.base_amount).toFixed(2)}`}
                        {inv.allow_open_amount !== 1 && inv.network && (
                          <span className="block text-[10px] text-slate-500">
                            {inv.pay_amount} {inv.currency}
                          </span>
                        )}
                      </td>
                      <td
                        data-label={dict.dashboard.colPlatformFee}
                        className="font-mono text-xs text-slate-400"
                      >
                        {inv.allow_open_amount === 1
                          ? `${inv.fee_percent.toFixed(2)}%`
                          : awaitingChoice
                            ? "-"
                            : Number(inv.fee_amount) > 0
                              ? `-$${Number(inv.fee_amount).toFixed(2)}`
                              : "$0.00"}
                      </td>
                      <td
                        data-label={dict.dashboard.colNetReceived}
                        className="font-mono text-xs font-bold text-emerald-400"
                      >
                        {inv.allow_open_amount === 1
                          ? "Pending Client Input"
                          : awaitingChoice
                            ? "Customer choosing"
                            : `$${Number(inv.merchant_amount).toFixed(2)}`}
                      </td>
                      <td data-label="Status">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            inv.status === "paid"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : inv.status === "confirming"
                                ? "bg-sky-500/20 text-sky-300"
                                : inv.status === "expired"
                                  ? "bg-rose-500/20 text-rose-300"
                                  : "bg-amber-500/20 text-amber-300"
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td data-label={dict.dashboard.colTxExplorer}>
                        <div className="flex items-center gap-3 text-xs">
                          {explorerUrl && inv.tx_hash ? (
                            <a
                              href={explorerUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-emerald-400 hover:underline"
                            >
                              {inv.tx_hash.slice(0, 8)}...
                              {inv.tx_hash.slice(-4)}
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          ) : (
                            <a
                              href={`/pay/${inv.id}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                            >
                              Payment Link
                              <ExternalLink className="w-3 h-3" />
                            </a>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
