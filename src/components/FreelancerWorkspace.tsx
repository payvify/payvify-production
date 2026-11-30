"use client";

import React, { useState, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import {
  Zap,
  Copy,
  Check,
  ExternalLink,
  UserCheck,
  FileSpreadsheet,
  ShieldCheck,
  Wallet,
  Lock,
  Link2,
} from "lucide-react";
import {
  ALL_SUPPORTED_NETWORKS,
  getExplorerTxUrl,
  isValidBitcoinAddress,
  isValidLitecoinAddress,
  isValidDogecoinAddress,
  isValidTronAddress,
  isValidSolanaAddress,
} from "@/lib/chain-constants";
import type { MerchantRow, InvoiceRow } from "@/lib/db";
import type { TranslationDictionary } from "@/i18n/en";
import { InvoiceLinkGenerator } from "@/components/dashboard/links/InvoiceLinkGenerator";
import {
  INVOICE_LINK_SUBMIT_LABEL,
  formatUtcDateTime,
  paymentPageOrigin,
} from "@/components/dashboard/links/link-format";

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
  /**
   * Totals of paid customer payments over the whole history, computed on the
   * server (loadLifetimeEarnings): fees are the on-chain fee, fee-balance
   * charges and white-label charges, and net is gross minus all of them.
   * Required: the invoice list holds the latest invoices only and knows
   * nothing of fee-balance charges, so it cannot stand in for these.
   */
  earnings: { paidCount: number; grossUsd: number; feesUsd: number; netUsd: number };
  /**
   * The platform's payment window for fixed-amount invoices, in minutes
   * (runtime invoiceExpiryMinutes). Shown next to the invoice link generator;
   * without it the exact expiry appears once a link is created.
   */
  invoiceExpiryMinutes?: number;
}

const STATUS_PILL: Record<string, string> = {
  paid: "bg-emerald-500/20 text-emerald-300",
  confirming: "bg-sky-500/20 text-sky-300",
  expired: "bg-slate-500/20 text-slate-300",
  pending: "bg-amber-500/20 text-amber-300",
};

export function FreelancerWorkspace({
  dict,
  user,
  primaryStore,
  invoices,
  activeFeePercent,
  appBaseUrl,
  earnings,
  invoiceExpiryMinutes,
}: FreelancerWorkspaceProps) {
  const router = useRouter();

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

  const openWalletEditor = () => {
    setShowWalletEditor(true);
    window.setTimeout(() => {
      document.getElementById("payout-wallet-editor")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 50);
  };

  const copyText = async (val: string, key: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard failure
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
    } catch {
      setFeedback({ type: "error", text: "Network error: the bio was not saved." });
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

  // Net income KPIs: the server's totals over the whole history.
  const { paidCount, grossUsd: grossSettled, feesUsd: totalPlatformFees, netUsd: netAfterFees } =
    earnings;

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
          <div className="text-xs text-slate-400">Net after every Payvify fee</div>
          <div className="text-2xl font-extrabold font-mono text-emerald-400 mt-1">
            ${netAfterFees.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            Gross minus fees taken in the payment, fee-balance charges and white-label charges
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
          <div className="text-xs text-slate-400">Payvify fees</div>
          <div className="text-2xl font-extrabold font-mono text-slate-200 mt-1">
            ${totalPlatformFees.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {activeFeePercent.toFixed(2)}% per payment, in the payment or on your fee balance, plus
            any white-label charge.{" "}
            <span className="text-emerald-400">No monthly subscription.</span>
          </div>
        </div>

        <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col justify-between">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">Receiving Wallet</span>
            <button
              type="button"
              onClick={() => setShowWalletEditor((v) => !v)}
              aria-expanded={showWalletEditor}
              aria-controls="payout-wallet-editor"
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
          aria-labelledby="payout-wallet-editor-title"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Wallet className="w-4 h-4 text-emerald-400" aria-hidden="true" />
            <h2 id="payout-wallet-editor-title">Payout wallets</h2>
          </div>
          <p className="text-[11px] text-slate-400 leading-relaxed">
            The addresses your customers pay into: one EVM address for Base, Polygon, Arbitrum
            and BNB Smart Chain, plus optional Solana, Bitcoin, Litecoin, Dogecoin and TRON
            addresses. A coin starts working as soon as its address is saved.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label htmlFor="payout-evm" className="block text-[11px] text-slate-400 mb-1">
                EVM wallet (Base, Polygon, Arbitrum, BNB Smart Chain) *
              </label>
              <input
                id="payout-evm"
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
              <label htmlFor="payout-solana" className="block text-[11px] text-slate-400 mb-1">
                Solana wallet (Base58, optional)
              </label>
              <input
                id="payout-solana"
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
              <label htmlFor="payout-bitcoin" className="block text-[11px] text-slate-400 mb-1">
                Bitcoin wallet (bc1q / bc1p / 1 / 3, optional)
              </label>
              <input
                id="payout-bitcoin"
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
                Litecoin wallet (ltc1 / L / M, optional)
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
                Dogecoin wallet (D / A / 9, optional)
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
                TRON wallet for USDT TRC-20 and TRX (T..., optional)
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
                <label htmlFor="payout-wallet-otp" className="sr-only">
                  One-time code
                </label>
                <input
                  id="payout-wallet-otp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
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
                  <Lock className="w-3.5 h-3.5 inline mr-1" aria-hidden="true" />
                  Send code
                </button>
              </div>
            )}
            <button
              type="submit"
              disabled={savingWallet}
              className="py-2.5 px-5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {savingWallet ? "Saving..." : "Save wallets"}
            </button>
          </div>
        </form>
      )}

      {/* Invoice link generator + public @username profile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div data-tour="fl-quick-invoice" className="lg:col-span-7 p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6">
          <div>
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold mb-2">
              <Zap className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Zero-Code Client Billing</span>
            </div>
            {/* Not dict.dashboard.quickGeneratorTitle/Subtitle: they call this a payment link, the never-expiring kind. */}
            <h2 className="text-xl font-bold text-white">Invoice link and QR code</h2>
            <p className="text-xs text-slate-400 mt-1">
              One invoice for one payment, with a deadline: a fixed price or an amount your client
              enters, with a high-contrast QR code for PDF invoices.
            </p>
            <p className="text-xs text-slate-400 mt-2">
              Selling the same thing again and again, or adding a pay button to your site?{" "}
              <Link
                href="/dashboard/links"
                className="inline-flex items-center gap-1 font-semibold text-emerald-300 hover:underline"
              >
                <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                Payment links never expire
              </Link>
            </p>
          </div>

          <InvoiceLinkGenerator
            dict={dict}
            stores={primaryStore ? [primaryStore] : []}
            successUrl={publicProfileUrl}
            invoiceExpiryMinutes={invoiceExpiryMinutes}
            onConfigureWallet={openWalletEditor}
            activeFeePercent={activeFeePercent}
            submitLabel={INVOICE_LINK_SUBMIT_LABEL}
          />
        </div>

        {/* RIGHT: Public Freelancer Profile (https://payvify.io/@username) */}
        <div data-tour="fl-public-profile" className="lg:col-span-5 p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 mb-1">
                <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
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
                  alt={`QR code of the payment page of @${user.username}`}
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
              <code className="flex-1 min-w-0 text-xs font-mono text-emerald-300 break-all">
                {publicProfileUrl}
              </code>
              <button
                type="button"
                onClick={() => copyText(publicProfileUrl, "pub_profile")}
                aria-label={copiedKey === "pub_profile" ? "Link copied" : "Copy public page link"}
                className="p-2 rounded-lg bg-carbon-800 border border-slate-700 text-white"
              >
                {copiedKey === "pub_profile" ? (
                  <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
              </button>
              <a
                href={`/@${encodeURIComponent(user.username)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-lg bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                title="Open Public Profile"
                aria-label="Open public payment page"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              </a>
            </div>
            <p className="text-[11px] text-slate-400">
              Fix the amount, note or coin for a link or a pay button in{" "}
              <Link href="/dashboard/links" className="font-semibold text-emerald-300 hover:underline">
                Payment links
              </Link>
              .
            </p>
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
              placeholder="Full-stack engineer and product designer. Pay retainers, milestones or tips in USDC, USDT, Bitcoin and more, straight to my wallet."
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
              Each invoice with its gross amount, the Payvify fee taken in the payment and the amount
              for your wallet. A fee recorded on your fee balance instead (for coins whose fee cannot
              be split in the payment) is not in the table: it is in the totals above and in the
              monthly statements under{" "}
              <Link href="/dashboard/reports" className="font-semibold text-emerald-300 hover:underline">
                Reports
              </Link>
              . Open a payment for its full details.
            </p>
          </div>

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors self-start sm:self-auto"
          >
            <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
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
                  // Started on the public page: through a locked payment link, or not.
                  const origin = paymentPageOrigin(inv.metadata_json);

                  return (
                    <tr key={inv.id}>
                      <th scope="row" className="text-xs !whitespace-normal min-w-[10rem]">
                        <Link
                          href={`/dashboard/payments/${encodeURIComponent(inv.id)}`}
                          className="font-semibold text-white hover:text-emerald-300 hover:underline break-words focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 rounded"
                        >
                          {inv.description || inv.order_id || inv.id}
                        </Link>
                        {origin && (
                          <div className="mt-1">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                origin === "locked_link"
                                  ? "bg-emerald-500/15 text-emerald-300"
                                  : "bg-amber-500/15 text-amber-200"
                              }`}
                            >
                              {origin === "locked_link" ? (
                                <>
                                  <Lock className="w-3 h-3" aria-hidden="true" />
                                  Locked payment link
                                </>
                              ) : (
                                "Payment page, amount not locked"
                              )}
                            </span>
                          </div>
                        )}
                        <div className="text-[11px] font-mono font-normal text-slate-400 mt-0.5 break-all">
                          {formatUtcDateTime(inv.created_at)} &middot; {inv.id}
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
                          ? `${Number(inv.fee_percent).toFixed(2)}%`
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
                            STATUS_PILL[inv.status] || STATUS_PILL.pending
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
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          ) : (
                            <a
                              href={`/pay/${encodeURIComponent(inv.id)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-400 hover:underline"
                            >
                              Checkout
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                              <span className="sr-only">(opens in a new tab)</span>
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
