"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { isTestnetEnabled } from "@/lib/testnet";
import { TelegramNotificationsCard } from "./TelegramNotificationsCard";
import { useStoreSecrets } from "./dashboard/developers/useStoreSecrets";
import { CopyValueButton } from "./dashboard/developers/CopyValueButton";
import { TestWebhookButton } from "./dashboard/developers/TestWebhookButton";
import { describeWebhookAttempt, formatUtcDateTime } from "./dashboard/developers/format";
import { WebhookAttempt } from "./dashboard/webhooks/WebhookAttempt";
import {
  Store,
  Plus,
  Zap,
  Receipt,
  Webhook,
  ShieldCheck,
  KeyRound,
  RefreshCw,
  ExternalLink,
  Eye,
  EyeOff,
  Lock,
  Send,
  Code2,
  Puzzle,
  FileJson,
  X,
  Loader2,
  Info,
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
import type { RecentWebhookDelivery } from "@/lib/merchant-analytics";
import type { TranslationDictionary } from "@/i18n/en";

type SafeStore = Omit<
  MerchantRow,
  "api_key_hash" | "api_key_encrypted" | "webhook_secret_encrypted"
>;

/** Pending amber, confirming sky, paid emerald, expired slate (as on every dashboard page). */
const INVOICE_STATUS_PILL: Record<InvoiceRow["status"], string> = {
  pending: "bg-amber-500/20 text-amber-200",
  confirming: "bg-sky-500/20 text-sky-200",
  paid: "bg-emerald-500/20 text-emerald-300",
  expired: "bg-slate-500/20 text-slate-300",
};

/**
 * The API key and webhook secret of one store. Rendered with key={store.id},
 * so a value shown for one store is never left on screen for another.
 * Showing or rotating needs a confirmation, and a one-time code on accounts
 * with two-factor authentication (useStoreSecrets).
 */
function StoreKeysPanel({
  store,
  requiresCode,
}: {
  store: SafeStore;
  requiresCode: boolean;
}) {
  const secrets = useStoreSecrets({ storeId: store.id, storeName: store.name, requiresCode });
  const apiKey = secrets.revealed.api_key;
  const webhookSecret = secrets.revealed.webhook_secret;
  const rowButton =
    "inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-carbon-800 border border-slate-700 text-xs focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400";

  return (
    <div data-tour="dev-api-keys" className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-bold text-white flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-emerald-400" />
          X-Payvify-Key & Webhook Secret ({store.name})
        </h3>
        {apiKey || webhookSecret ? (
          <button
            type="button"
            onClick={() => secrets.hide()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-800 border border-slate-700 text-slate-200 hover:bg-carbon-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <EyeOff className="w-3.5 h-3.5" />
            Hide
          </button>
        ) : (
          <button
            type="button"
            onClick={() => secrets.openReveal("both")}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-carbon-800 border border-slate-700 text-emerald-300 hover:bg-carbon-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Eye className="w-3.5 h-3.5" />
            Reveal key and secret
          </button>
        )}
      </div>

      <div className="space-y-3">
        <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-slate-400">X-Payvify-Key Header (pvf_live_...)</div>
            <code className="text-xs font-mono text-emerald-300 break-all">
              {apiKey || store.api_key_prefix}
            </code>
          </div>
          <div className="flex items-center gap-2">
            {apiKey && <CopyValueButton value={apiKey} />}
            <button
              type="button"
              onClick={() => {
                secrets.clearNotice();
                secrets.openRotate("api_key");
              }}
              className={`${rowButton} hover:bg-rose-950/50 text-slate-300`}
            >
              <RefreshCw className="w-3 h-3" />
              Rotate
            </button>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] text-slate-400">HMAC-SHA256 Webhook Secret (whsec_...)</div>
            <code className="text-xs font-mono text-sky-300 break-all">
              {webhookSecret || "whsec_••••••••••••••••••••••••"}
            </code>
          </div>
          <div className="flex items-center gap-2">
            {webhookSecret && <CopyValueButton value={webhookSecret} />}
            <button
              type="button"
              onClick={() => {
                secrets.clearNotice();
                secrets.openRotate("webhook_secret");
              }}
              className={`${rowButton} hover:bg-rose-950/50 text-slate-300`}
            >
              <RefreshCw className="w-3 h-3" />
              Rotate
            </button>
          </div>
        </div>
        {(apiKey || webhookSecret) && (
          <p className="text-[11px] text-amber-200/90">Shown for 2 minutes. Copy what you need into your server or plugin.</p>
        )}
        <p
          role="status"
          aria-live="polite"
          className={
            secrets.notice
              ? "p-3 rounded-xl border text-xs bg-amber-950/40 border-amber-500/40 text-amber-100"
              : "sr-only"
          }
        >
          {secrets.notice ?? ""}
        </p>
        <p className="text-[11px] text-slate-500">
          Showing and rotating keys is recorded in your{" "}
          <Link href="/dashboard/security#activity" className="text-emerald-300 hover:underline">
            account activity
          </Link>
          . All stores in one place:{" "}
          <Link href="/dashboard/developers" className="text-emerald-300 hover:underline">
            Developers
          </Link>
          .
        </p>
      </div>
      {secrets.dialog}
    </div>
  );
}

interface DeveloperWorkspaceProps {
  dict: TranslationDictionary;
  user: {
    id: string;
    username: string;
    role: "merchant" | "super_admin";
    is_verified: boolean;
    two_fa_enabled: boolean;
    telegram_chat_id: string | null;
    default_payout_wallet: string;
  };
  stores: SafeStore[];
  invoices: InvoiceRow[];
  /** The latest deliveries, each with its place among the deliveries of its event. */
  webhookLogs: RecentWebhookDelivery[];
  /** Delivery attempts Payvify makes per event, for "2 of 5". */
  webhookMaxAttempts: number;
  hasTelegramBotToken: boolean;
}

export function DeveloperWorkspace({
  dict,
  user,
  stores,
  invoices,
  webhookLogs,
  webhookMaxAttempts,
  hasTelegramBotToken,
}: DeveloperWorkspaceProps) {
  const router = useRouter();
  const [devTab, setDevTab] = useState<
    "stores" | "webhooks" | "invoices" | "security"
  >("stores");
  // The guided tour switches tabs on this page (components/GuidedTour.tsx).
  useEffect(() => {
    const onActivate = (e: Event) => {
      const value = (e as CustomEvent<Record<string, string>>).detail?.devTab;
      if (value && ["stores", "webhooks", "invoices", "security"].includes(value)) setDevTab(value as never);
    };
    window.addEventListener("payvify:tour-activate", onActivate);
    return () => window.removeEventListener("payvify:tour-activate", onActivate);
  }, []);
  useEffect(() => {
    const open = () => {
      setDevTab("stores");
      window.setTimeout(() => {
        document.getElementById("payout-wallets")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 50);
    };
    window.addEventListener("payvify:edit-payout-wallets", open);
    return () => window.removeEventListener("payvify:edit-payout-wallets", open);
  }, []);

  const [selectedStoreId, setSelectedStoreId] = useState<string>(
    stores[0]?.id || ""
  );
  const selectedStore =
    stores.find((s) => s.id === selectedStoreId) || stores[0];

  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);
  // Showing or rotating a key needs a code where changing a payout wallet does.
  const secretsNeedCode = user.two_fa_enabled || user.role === "super_admin";

  // Store Settings Form
  const [editStoreName, setEditStoreName] = useState<string>(
    selectedStore?.name || ""
  );
  const [editCallbackUrl, setEditCallbackUrl] = useState<string>(
    selectedStore?.callback_url || ""
  );
  const [editSettlementMode, setEditSettlementMode] = useState<
    "auto" | "router_split" | "direct_p2p"
  >(selectedStore?.default_settlement_mode || "auto");
  const [editWalletBase, setEditWalletBase] = useState<string>(
    selectedStore?.wallet_base || ""
  );
  const [editWalletPolygon, setEditWalletPolygon] = useState<string>(
    selectedStore?.wallet_polygon || ""
  );
  const [editWalletArbitrum, setEditWalletArbitrum] = useState<string>(
    selectedStore?.wallet_arbitrum || ""
  );
  const [editWalletBsc, setEditWalletBsc] = useState<string>(
    selectedStore?.wallet_bsc || ""
  );
  const [editWalletSepolia, setEditWalletSepolia] = useState<string>(
    selectedStore?.wallet_base_sepolia || ""
  );
  const [editSolanaAddress, setEditSolanaAddress] = useState<string>(
    selectedStore?.solana_payout_address || ""
  );
  const [editBitcoinAddress, setEditBitcoinAddress] = useState<string>(
    selectedStore?.bitcoin_payout_address || ""
  );
  const [editLitecoinAddress, setEditLitecoinAddress] = useState<string>(selectedStore?.litecoin_payout_address || "");
  const [editDogecoinAddress, setEditDogecoinAddress] = useState<string>(selectedStore?.dogecoin_payout_address || "");
  const [editTronAddress, setEditTronAddress] = useState<string>(selectedStore?.tron_payout_address || "");
  const [solTouched, setSolTouched] = useState(false);
  const [btcTouched, setBtcTouched] = useState(false);
  const [walletLockOtp, setWalletLockOtp] = useState<string>("");
  const [savingStore, setSavingStore] = useState(false);

  // Create Store Form
  const [newStoreName, setNewStoreName] = useState("");
  const [newStoreWallet, setNewStoreWallet] = useState(
    user.default_payout_wallet
  );
  const [newStoreSolana, setNewStoreSolana] = useState("");
  const [newStoreBitcoin, setNewStoreBitcoin] = useState("");
  const [newStoreLitecoin, setNewStoreLitecoin] = useState("");
  const [newStoreDogecoin, setNewStoreDogecoin] = useState("");
  const [newStoreTron, setNewStoreTron] = useState("");
  const [creatingStore, setCreatingStore] = useState(false);

  // Webhook JSON Inspector & Resend State
  const [inspectedLog, setInspectedLog] = useState<RecentWebhookDelivery | null>(null);
  const [resendingInvoiceId, setResendingInvoiceId] = useState<string | null>(
    null
  );

  // API Sandbox Invoice Creator
  const [invAmount, setInvAmount] = useState<string>("49.95");
  // "any": the customer chooses on the payment page (universal checkout).
  const [invCurrency, setInvCurrency] = useState<SupportedCurrency | "any">("any");
  const [invNetwork, setInvNetwork] = useState<NetworkKey | "any">("any");
  const [invOrderId, setInvOrderId] = useState<string>(
    `ORD-${Math.floor(1000 + Math.random() * 9000)}`
  );
  const [invCallbackUrl, setInvCallbackUrl] = useState<string>("");
  const [generatingInv, setGeneratingInv] = useState(false);

  // 2FA Security Settings
  const [telegramChatId, setTelegramChatId] = useState<string>(
    user.telegram_chat_id || ""
  );
  const [recentChats, setRecentChats] = useState<
    Array<{ chatId: string; username: string; firstName: string }>
  >([]);
  const [securityOtp, setSecurityOtp] = useState<string>("");
  const [currentFactorCode, setCurrentFactorCode] = useState<string>("");
  const [loadingSecurity, setLoadingSecurity] = useState(false);

  const syncSelectedStoreFields = (storeId: string) => {
    setSelectedStoreId(storeId);
    const st = stores.find((s) => s.id === storeId);
    if (st) {
      setEditStoreName(st.name);
      setEditCallbackUrl(st.callback_url || "");
      setEditSettlementMode(st.default_settlement_mode);
      setEditWalletBase(st.wallet_base);
      setEditWalletPolygon(st.wallet_polygon);
      setEditWalletArbitrum(st.wallet_arbitrum);
      setEditWalletBsc(st.wallet_bsc);
      setEditWalletSepolia(st.wallet_base_sepolia);
      setEditSolanaAddress(st.solana_payout_address || "");
      setEditBitcoinAddress(st.bitcoin_payout_address || "");
      setEditLitecoinAddress(st.litecoin_payout_address || "");
      setEditDogecoinAddress(st.dogecoin_payout_address || "");
      setEditTronAddress(st.tron_payout_address || "");
      setSolTouched(false);
      setBtcTouched(false);
    }
  };

  const handleRequestWalletOtp = async () => {
    setBanner(null);
    let res: Response;
    try {
      res = await fetch("/api/merchant/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_wallet_lock_otp" }),
      });
    } catch {
      setBanner({ type: "error", text: "Network error: the code was not sent." });
      return;
    }
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setBanner({ type: "success", text: data.message });
    } else {
      setBanner({ type: "error", text: data.error || "Failed to send OTP." });
    }
  };

  const handleSaveStoreSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStore) return;
    setSavingStore(true);
    setBanner(null);

    try {
      const res = await fetch("/api/merchant/stores", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          store_id: selectedStore.id,
          name: editStoreName,
          callback_url: editCallbackUrl,
          default_settlement_mode: editSettlementMode,
          wallet_base: editWalletBase,
          wallet_polygon: editWalletPolygon,
          wallet_arbitrum: editWalletArbitrum,
          wallet_bsc: editWalletBsc,
          wallet_base_sepolia: editWalletSepolia,
          solana_payout_address: editSolanaAddress,
          bitcoin_payout_address: editBitcoinAddress,
          litecoin_payout_address: editLitecoinAddress,
          dogecoin_payout_address: editDogecoinAddress,
          tron_payout_address: editTronAddress,
          wallet_lock_otp: walletLockOtp || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to update store configuration.",
        });
        return;
      }

      setWalletLockOtp("");
      setBanner({
        type: "success",
        text: "Updated store webhook endpoint and per-network payout wallets.",
      });
      router.refresh();
    } finally {
      setSavingStore(false);
    }
  };

  const handleCreateStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingStore(true);
    setBanner(null);

    try {
      const res = await fetch("/api/merchant/stores", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newStoreName,
          payout_wallet: newStoreWallet,
          // Optional: each one turns on that network's coins for the new store.
          solana_payout_address: newStoreSolana.trim(),
          bitcoin_payout_address: newStoreBitcoin.trim(),
          litecoin_payout_address: newStoreLitecoin.trim(),
          dogecoin_payout_address: newStoreDogecoin.trim(),
          tron_payout_address: newStoreTron.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to create store.",
        });
        return;
      }
      setNewStoreName("");
      setNewStoreSolana("");
      setNewStoreBitcoin("");
      setNewStoreLitecoin("");
      setNewStoreDogecoin("");
      setNewStoreTron("");
      setBanner({
        type: "success",
        text: "Store created with its own API key and webhook secret. Show them with Reveal key and secret when you need them.",
      });
      router.refresh();
    } catch {
      setBanner({ type: "error", text: "Network error: the store was not created." });
    } finally {
      setCreatingStore(false);
    }
  };

  const handleResendWebhook = async (invoiceId: string) => {
    setResendingInvoiceId(invoiceId);
    setBanner(null);

    try {
      const res = await fetch("/api/merchant/webhooks/resend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoice_id: invoiceId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Webhook replay failed.",
        });
      } else {
        const answer = data.http_status ? `HTTP ${data.http_status}` : "no response";
        // "attempt 3 of 5", or "a manual resend after 5 attempts": never "6 of 5".
        const attempt =
          typeof data.attempt === "number" && typeof data.max_attempts === "number"
            ? ` (${describeWebhookAttempt(data.attempt, data.max_attempts).phrase})`
            : "";
        setBanner({
          type: data.success ? "success" : "error",
          text: data.success
            ? `Webhook for ${invoiceId} delivered: your endpoint answered ${answer}${attempt}.`
            : `Webhook for ${invoiceId} sent, but your endpoint answered ${answer}${attempt}.`,
        });
        router.refresh();
      }
    } catch {
      setBanner({ type: "error", text: "Network error: the webhook was not sent." });
    } finally {
      setResendingInvoiceId(null);
    }
  };

  const handleCreateSandboxInvoice = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStore) return;
    setGeneratingInv(true);
    setBanner(null);

    try {
      const res = await fetch("/api/merchant/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          merchant_id: selectedStore.id,
          amount: Number(invAmount),
          // EURC is billed in euros: the customer pays exactly this amount.
          amount_currency: invCurrency === "EURC" ? "EUR" : "USD",
          currency: invCurrency === "any" ? undefined : invCurrency,
          network: invNetwork === "any" ? undefined : invNetwork,
          order_id: invOrderId,
          callback_url: invCallbackUrl,
          success_url: `${typeof window !== "undefined" ? window.location.origin : "https://payvify.io"}/dashboard`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Failed." });
        return;
      }
      setBanner({
        type: "success",
        text: `Created invoice ${data.invoice_id} (${data.payment_url}).`,
      });
      setInvOrderId(`ORD-${Math.floor(1000 + Math.random() * 9000)}`);
      router.refresh();
    } catch {
      setBanner({ type: "error", text: "Network error: the invoice was not created." });
    } finally {
      setGeneratingInv(false);
    }
  };

  const handleDiscoverTelegramChats = async () => {
    setLoadingSecurity(true);
    try {
      const res = await fetch("/api/merchant/security");
      if (res.ok) {
        const data = await res.json().catch(() => ({}));
        setRecentChats(data.recent_telegram_chats || []);
      }
    } finally {
      setLoadingSecurity(false);
    }
  };

  const handleRequest2FaEnableOtp = async () => {
    setLoadingSecurity(true);
    setBanner(null);
    try {
      const res = await fetch("/api/merchant/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "request_enable_otp",
          telegram_chat_id: telegramChatId,
          current_code: currentFactorCode,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setCurrentFactorCode("");
        setBanner({ type: "success", text: data.message });
      } else {
        setBanner({ type: "error", text: data.error });
      }
    } finally {
      setLoadingSecurity(false);
    }
  };

  const handleConfirmEnable2Fa = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoadingSecurity(true);
    setBanner(null);
    try {
      const res = await fetch("/api/merchant/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm_enable_2fa",
          code: securityOtp,
          telegram_chat_id: telegramChatId,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setSecurityOtp("");
        setBanner({
          type: "success",
          text: "Activated 2FA & Payout Wallet-Lock protection.",
        });
        router.refresh();
      } else {
        setBanner({ type: "error", text: data.error || "Invalid OTP." });
      }
    } finally {
      setLoadingSecurity(false);
    }
  };

  const formatPrettyJson = (raw: string) => {
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  };

  return (
    <div className="space-y-8">
      {/* Developer bar: API docs, the Developers and Webhooks pages, and the plugins */}
      <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="text-xs font-mono uppercase tracking-wider text-sky-400">
            Developer & Store Mode
          </div>
          <h2 className="text-lg font-bold text-white mt-0.5">
            {dict.dashboard.devSuiteTitle}
          </h2>
          <p className="text-xs text-slate-400">
            Connected to the invoice ledger and the non-custodial multi-chain router.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/docs"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 border border-slate-700 text-slate-200 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Code2 className="w-4 h-4 text-emerald-400" />
            {dict.dashboard.apiDocsShortcut}
            <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
          </Link>

          <Link
            href="/dashboard/developers"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 border border-slate-700 text-slate-200 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <KeyRound className="w-4 h-4 text-emerald-400" />
            Developers
          </Link>

          <Link
            href="/dashboard/webhooks"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 border border-slate-700 text-slate-200 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Webhook className="w-4 h-4 text-emerald-400" />
            Webhooks
          </Link>

          <Link
            href="/dashboard/integrations"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Puzzle className="w-4 h-4" />
            Plugins and integrations
          </Link>
        </div>
      </div>

      {banner && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-xs sm:text-sm ${
            banner.type === "success"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Accessible Single-Row Developer Tablist */}
      <div
        role="tablist"
        aria-label="Developer Integration Sections"
        data-tour="dev-tabs"
        className="payvify-tablist gap-2 border-b border-slate-800"
      >
        {[
          {
            id: "stores",
            label: `Stores & API Keys (${stores.length})`,
            icon: Store,
          },
          {
            id: "webhooks",
            label: `Webhook Delivery Logs (${webhookLogs.length})`,
            icon: Webhook,
          },
          {
            id: "invoices",
            label: "Create invoice (live)",
            icon: Receipt,
          },
          {
            id: "security",
            label: "2FA & Wallet Locks",
            icon: ShieldCheck,
          },
        ].map((tab) => {
          const Icon = tab.icon;
          const selected = devTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setDevTab(tab.id as typeof devTab)}
              className="inline-flex items-center gap-2 px-4 py-3 text-xs font-semibold text-slate-300 hover:text-white transition-colors"
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* DEV TAB 1: MULTI-STORE MANAGER & API/WEBHOOK SECRETS */}
      {devTab === "stores" && selectedStore && (
        <div data-tour="dev-stores" className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-4 space-y-5">
            <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3">
              <h3 className="text-sm font-bold text-white">
                Merchant Stores / Applications
              </h3>
              <div className="space-y-2">
                {stores.map((st) => (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => syncSelectedStoreFields(st.id)}
                    className={`w-full text-left p-3 rounded-xl border text-xs transition-colors ${
                      st.id === selectedStore.id
                        ? "bg-emerald-500/15 border-emerald-500/45 text-white"
                        : "bg-carbon-950 border-slate-800 text-slate-300 hover:border-slate-700"
                    }`}
                  >
                    <div className="font-bold">{st.name}</div>
                    <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                      {st.id} &middot; {st.api_key_prefix}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <form
              onSubmit={handleCreateStore}
              className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3"
            >
              <h3 className="text-sm font-bold text-white flex items-center gap-1.5">
                <Plus className="w-4 h-4 text-emerald-400" />
                Provision Additional Store
              </h3>
              <input
                type="text"
                required
                aria-label="Store name"
                placeholder="Store / SaaS App Name"
                value={newStoreName}
                onChange={(e) => setNewStoreName(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
              />
              <input
                type="text"
                required
                spellCheck={false}
                aria-label="EVM payout wallet (Base, Polygon, Arbitrum, BNB Smart Chain)"
                placeholder="0x... Initial Payout Wallet"
                value={newStoreWallet}
                onChange={(e) => setNewStoreWallet(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
              <details className="rounded-xl border border-slate-800 bg-carbon-950 p-3">
                <summary className="cursor-pointer text-xs font-semibold text-slate-300 hover:text-white">
                  More payout addresses (optional)
                </summary>
                <div className="mt-3 space-y-2.5">
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Each address turns on that network for the new store. You can add them later too.
                  </p>
                  {[
                    {
                      id: "new-store-sol",
                      label: "Solana (USDC, USDT, EURC, SOL)",
                      value: newStoreSolana,
                      set: setNewStoreSolana,
                      valid: isValidSolanaAddress,
                      placeholder: "Base58 address",
                    },
                    {
                      id: "new-store-btc",
                      label: "Bitcoin (BTC)",
                      value: newStoreBitcoin,
                      set: setNewStoreBitcoin,
                      valid: isValidBitcoinAddress,
                      placeholder: "bc1q..., bc1p..., 1... or 3...",
                    },
                    {
                      id: "new-store-ltc",
                      label: "Litecoin (LTC)",
                      value: newStoreLitecoin,
                      set: setNewStoreLitecoin,
                      valid: isValidLitecoinAddress,
                      placeholder: "ltc1q..., L... or M...",
                    },
                    {
                      id: "new-store-doge",
                      label: "Dogecoin (DOGE)",
                      value: newStoreDogecoin,
                      set: setNewStoreDogecoin,
                      valid: isValidDogecoinAddress,
                      placeholder: "D...",
                    },
                    {
                      id: "new-store-tron",
                      label: "TRON (USDT TRC-20, TRX)",
                      value: newStoreTron,
                      set: setNewStoreTron,
                      valid: isValidTronAddress,
                      placeholder: "T...",
                    },
                  ].map((field) => {
                    const invalid = Boolean(field.value.trim()) && !field.valid(field.value.trim());
                    return (
                      <div key={field.id}>
                        <label htmlFor={field.id} className="block text-[11px] font-semibold text-slate-400 mb-1">
                          {field.label}
                        </label>
                        <input
                          id={field.id}
                          type="text"
                          spellCheck={false}
                          autoComplete="off"
                          value={field.value}
                          onChange={(e) => field.set(e.target.value)}
                          placeholder={field.placeholder}
                          aria-invalid={invalid ? "true" : "false"}
                          className={`w-full px-3 py-2 rounded-xl bg-carbon-900 border text-xs font-mono text-white ${
                            invalid ? "border-rose-500/60" : "border-slate-800"
                          }`}
                        />
                        {invalid && <p className="mt-1 text-[11px] text-rose-300">This address fails its checksum.</p>}
                      </div>
                    );
                  })}
                </div>
              </details>
              <button
                type="submit"
                disabled={creatingStore}
                className="w-full py-2.5 px-4 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              >
                {creatingStore ? "Provisioning..." : "Create Store & Keys"}
              </button>
            </form>
          </div>

          <div className="lg:col-span-8 space-y-6">
            <StoreKeysPanel
              key={selectedStore.id}
              store={selectedStore}
              requiresCode={secretsNeedCode}
            />

            <form
              id="payout-wallets"
              onSubmit={handleSaveStoreSettings}
              className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
            >
              <h3 className="text-base font-bold text-white">
                Webhook Endpoint & Per-Chain Payout Wallets
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Store Name
                  </label>
                  <input
                    type="text"
                    required
                    value={editStoreName}
                    onChange={(e) => setEditStoreName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">
                    Default Settlement Mode
                  </label>
                  <select
                    value={editSettlementMode}
                    onChange={(e) =>
                      setEditSettlementMode(
                        e.target.value as typeof editSettlementMode
                      )
                    }
                    className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                  >
                    <option value="auto">
                      Auto (router split wherever a router is deployed)
                    </option>
                    <option value="router_split">
                      Prefer Smart Contract Router Split
                    </option>
                    {(editSettlementMode === "direct_p2p" ||
                      Number(selectedStore?.allow_direct_settlement ?? 0) === 1) && (
                      <option value="direct_p2p">
                        Direct transfer (only if enabled for your store by Payvify)
                      </option>
                    )}
                  </select>
                </div>
                <div className="sm:col-span-2 space-y-3">
                  <div>
                    <label htmlFor="dev-callback-url" className="block text-xs text-slate-400 mb-1">
                      Default Webhook Callback URL
                    </label>
                    <input
                      id="dev-callback-url"
                      type="url"
                      value={editCallbackUrl}
                      onChange={(e) => setEditCallbackUrl(e.target.value)}
                      placeholder="https://yourstore.io/api/webhooks/payvify"
                      className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                    />
                  </div>
                  {/* The test goes to the saved URL; save the form first after changing it. */}
                  <TestWebhookButton
                    key={`${selectedStore.id}:${selectedStore.callback_url || ""}`}
                    storeId={selectedStore.id}
                    savedCallbackUrl={selectedStore.callback_url}
                  />
                </div>
              </div>

              <div className="space-y-3 pt-2 border-t border-slate-800">
                {[
                  {
                    label: "Base Mainnet Payout Wallet",
                    val: editWalletBase,
                    set: setEditWalletBase,
                  },
                  {
                    label: "Polygon Mainnet Payout Wallet",
                    val: editWalletPolygon,
                    set: setEditWalletPolygon,
                  },
                  {
                    label: "Arbitrum One Payout Wallet",
                    val: editWalletArbitrum,
                    set: setEditWalletArbitrum,
                  },
                  {
                    label: "BNB Smart Chain (BSC) Payout Wallet",
                    val: editWalletBsc,
                    set: setEditWalletBsc,
                  },
                  {
                    label: "Base Sepolia Testnet Payout Wallet",
                    val: editWalletSepolia,
                    set: setEditWalletSepolia,
                  },
                ]
                  .filter((field) => isTestnetEnabled() || !field.label.includes("Testnet"))
                  .map((field) => (
                  <div key={field.label}>
                    <label className="block text-xs text-slate-400 mb-1">
                      {field.label}
                    </label>
                    <input
                      type="text"
                      required
                      spellCheck={false}
                      value={field.val}
                      onChange={(e) => field.set(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                    />
                  </div>
                ))}

                <div className="pt-3 border-t border-slate-800/80 space-y-3">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="dev-sol-payout"
                        className="text-xs text-slate-300 font-semibold"
                      >
                        Solana Mainnet Payout Address (Optional — Enables USDC, USDT &amp; SOL)
                      </label>
                      {editSolanaAddress.trim() && (
                        <span
                          className={`text-[11px] font-mono ${
                            isValidSolanaAddress(editSolanaAddress)
                              ? "text-emerald-400"
                              : solTouched
                                ? "text-rose-400"
                                : "text-slate-400"
                          }`}
                        >
                          {isValidSolanaAddress(editSolanaAddress)
                            ? "Valid Base58 (32 bytes)"
                            : solTouched
                              ? "Invalid Base58 Solana address"
                              : "Checking..."}
                        </span>
                      )}
                    </div>
                    <span
                      id="dev-sol-hint"
                      className="block text-[11px] text-slate-500 mb-1"
                    >
                      Format: Case-sensitive 32–44 char Base58 public key (Phantom, Solflare, Ledger)
                    </span>
                    <input
                      id="dev-sol-payout"
                      type="text"
                      spellCheck={false}
                      aria-describedby="dev-sol-hint"
                      aria-invalid={
                        solTouched &&
                        Boolean(editSolanaAddress.trim()) &&
                        !isValidSolanaAddress(editSolanaAddress)
                          ? "true"
                          : "false"
                      }
                      value={editSolanaAddress}
                      onChange={(e) => setEditSolanaAddress(e.target.value)}
                      onBlur={() => setSolTouched(true)}
                      placeholder="e.g., 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU"
                      className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label
                        htmlFor="dev-btc-payout"
                        className="text-xs text-slate-300 font-semibold"
                      >
                        Bitcoin Mainnet Payout Address (Optional — Enables Native BTC)
                      </label>
                      {editBitcoinAddress.trim() && (
                        <span
                          className={`text-[11px] font-mono ${
                            isValidBitcoinAddress(editBitcoinAddress)
                              ? "text-emerald-400"
                              : btcTouched
                                ? "text-rose-400"
                                : "text-slate-400"
                          }`}
                        >
                          {isValidBitcoinAddress(editBitcoinAddress)
                            ? "Valid Mainnet BTC Address"
                            : btcTouched
                              ? "Invalid BTC Mainnet address"
                              : "Checking..."}
                        </span>
                      )}
                    </div>
                    <span
                      id="dev-btc-hint"
                      className="block text-[11px] text-slate-500 mb-1"
                    >
                      Format: Native SegWit (bc1q...), Taproot (bc1p...), or Legacy/P2SH (1... / 3...)
                    </span>
                    <input
                      id="dev-btc-payout"
                      type="text"
                      spellCheck={false}
                      aria-describedby="dev-btc-hint"
                      aria-invalid={
                        btcTouched &&
                        Boolean(editBitcoinAddress.trim()) &&
                        !isValidBitcoinAddress(editBitcoinAddress)
                          ? "true"
                          : "false"
                      }
                      value={editBitcoinAddress}
                      onChange={(e) => setEditBitcoinAddress(e.target.value)}
                      onBlur={() => setBtcTouched(true)}
                      placeholder="bc1q... or bc1p... or 1..."
                      className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="dev-ltc-payout" className="text-xs text-slate-300 font-semibold">
                        Litecoin Payout Address (Optional — Enables LTC)
                      </label>
                      {editLitecoinAddress.trim() && (
                        <span
                          className={`text-[11px] font-mono ${isValidLitecoinAddress(editLitecoinAddress) ? "text-emerald-400" : "text-rose-400"}`}
                        >
                          {isValidLitecoinAddress(editLitecoinAddress) ? "Valid Litecoin address" : "Invalid Litecoin address"}
                        </span>
                      )}
                    </div>
                    <input
                      id="dev-ltc-payout"
                      type="text"
                      spellCheck={false}
                      aria-invalid={editLitecoinAddress.trim() && !isValidLitecoinAddress(editLitecoinAddress) ? "true" : "false"}
                      value={editLitecoinAddress}
                      onChange={(e) => setEditLitecoinAddress(e.target.value)}
                      placeholder="ltc1q... or L... or M..."
                      className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="dev-doge-payout" className="text-xs text-slate-300 font-semibold">
                        Dogecoin Payout Address (Optional — Enables DOGE)
                      </label>
                      {editDogecoinAddress.trim() && (
                        <span
                          className={`text-[11px] font-mono ${isValidDogecoinAddress(editDogecoinAddress) ? "text-emerald-400" : "text-rose-400"}`}
                        >
                          {isValidDogecoinAddress(editDogecoinAddress) ? "Valid Dogecoin address" : "Invalid Dogecoin address"}
                        </span>
                      )}
                    </div>
                    <input
                      id="dev-doge-payout"
                      type="text"
                      spellCheck={false}
                      aria-invalid={editDogecoinAddress.trim() && !isValidDogecoinAddress(editDogecoinAddress) ? "true" : "false"}
                      value={editDogecoinAddress}
                      onChange={(e) => setEditDogecoinAddress(e.target.value)}
                      placeholder="D..."
                      className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="dev-tron-payout" className="text-xs text-slate-300 font-semibold">
                        TRON Payout Address (Optional — Enables USDT TRC-20 and TRX)
                      </label>
                      {editTronAddress.trim() && (
                        <span
                          className={`text-[11px] font-mono ${isValidTronAddress(editTronAddress) ? "text-emerald-400" : "text-rose-400"}`}
                        >
                          {isValidTronAddress(editTronAddress) ? "Valid TRON address" : "Invalid TRON address"}
                        </span>
                      )}
                    </div>
                    <input
                      id="dev-tron-payout"
                      type="text"
                      spellCheck={false}
                      aria-invalid={editTronAddress.trim() && !isValidTronAddress(editTronAddress) ? "true" : "false"}
                      value={editTronAddress}
                      onChange={(e) => setEditTronAddress(e.target.value)}
                      placeholder="T..."
                      className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
                    />
                  </div>
                </div>
              </div>

              {(user.two_fa_enabled || user.role === "super_admin") && (
                <div className="p-4 rounded-xl bg-carbon-950 border border-emerald-500/35 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-emerald-300 flex items-center gap-1.5">
                      <Lock className="w-3.5 h-3.5" />
                      2FA Wallet-Lock Active (Required When Changing Addresses)
                    </span>
                    <button
                      type="button"
                      onClick={handleRequestWalletOtp}
                      className="px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                    >
                      Send 6-Digit OTP
                    </button>
                  </div>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={walletLockOtp}
                    onChange={(e) =>
                      setWalletLockOtp(e.target.value.replace(/\D/g, ""))
                    }
                    placeholder="Enter 6-digit OTP if changing any payout address"
                    className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={savingStore}
                className="px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              >
                {savingStore ? "Saving..." : "Save Store Configuration"}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* DEV TAB 2: HTTP WEBHOOK DELIVERY LOGS + JSON PAYLOAD INSPECTOR */}
      {devTab === "webhooks" && (
        <div data-tour="dev-webhooks" className="space-y-6">
          <p className="text-xs text-slate-400 leading-relaxed">
            The {webhookLogs.length} most recent deliveries. The attempt counts the deliveries of the same event of the
            invoice. Filters, every page and the time of the next automatic retry are on the{" "}
            <Link href="/dashboard/webhooks" className="text-emerald-300 font-semibold hover:underline">
              Webhooks page
            </Link>
            .
          </p>
          {inspectedLog && (
            <div className="p-6 rounded-2xl bg-carbon-900 border border-emerald-500/45 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileJson className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-bold text-white">
                    Webhook Delivery Inspector — {inspectedLog.id}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setInspectedLog(null)}
                  className="p-1.5 rounded-lg bg-carbon-800 text-slate-300 hover:text-white"
                  aria-label="Close JSON Inspector"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
                <div className="space-y-2">
                  <div className="font-mono text-slate-400">
                    Signed request body, sent {formatUtcDateTime(inspectedLog.created_at, { seconds: true })}
                  </div>
                  <pre className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 font-mono text-emerald-300 overflow-x-auto max-h-64">
                    <code>{formatPrettyJson(inspectedLog.payload_json)}</code>
                  </pre>
                </div>

                <div className="space-y-2">
                  <div className="font-mono text-slate-400">
                    Endpoint Response (HTTP {inspectedLog.http_status ?? "ERR"} from {inspectedLog.target_url})
                  </div>
                  <pre className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 font-mono text-slate-200 overflow-x-auto max-h-64 whitespace-pre-wrap">
                    <code>
                      {inspectedLog.response_body || "(Empty response body)"}
                    </code>
                  </pre>
                </div>
              </div>
            </div>
          )}

          <div
            tabIndex={0}
            role="region"
            aria-label="HTTP Webhook Delivery Logs"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Invoice ID</th>
                  <th>Target Endpoint</th>
                  <th>Attempt</th>
                  <th>HTTP Status</th>
                  <th>Sent (UTC)</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {webhookLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-slate-400">
                      No webhook deliveries recorded yet. Set a callback_url on your store or invoice to inspect live HMAC callbacks.
                    </td>
                  </tr>
                ) : (
                  webhookLogs.map((log) => (
                    <tr key={log.id}>
                      <th scope="row" className="font-mono text-xs">
                        <Link
                          href={`/dashboard/payments/${encodeURIComponent(log.invoice_id)}`}
                          className="text-emerald-300 hover:underline break-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
                        >
                          {log.invoice_id}
                        </Link>
                      </th>
                      <td
                        data-label="Target URL"
                        className="font-mono text-xs max-w-[220px] truncate"
                      >
                        {log.target_url}
                      </td>
                      <td data-label="Attempt" className="text-xs whitespace-nowrap">
                        <WebhookAttempt attempt={log.event_attempt} max={webhookMaxAttempts} />
                        <span className="block font-mono text-[11px] text-slate-500">{log.event || "unknown event"}</span>
                      </td>
                      <td data-label="HTTP Status">
                        <span
                          className={`px-2 py-0.5 rounded text-xs font-mono font-semibold ${
                            log.success === 1
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {log.http_status || "ERR"}
                        </span>
                      </td>
                      <td
                        data-label="Sent (UTC)"
                        className="font-mono text-xs text-slate-400 whitespace-nowrap"
                      >
                        <time dateTime={log.created_at}>
                          {formatUtcDateTime(log.created_at, { seconds: true })}
                        </time>
                      </td>
                      <td data-label="Actions">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setInspectedLog(log)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-xs text-emerald-300"
                          >
                            <FileJson className="w-3 h-3" />
                            {dict.dashboard.inspectPayloadBtn}
                          </button>
                          <button
                            type="button"
                            disabled={resendingInvoiceId === log.invoice_id}
                            onClick={() => handleResendWebhook(log.invoice_id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-xs text-white"
                          >
                            <Send className="w-3 h-3" />
                            {dict.dashboard.resendWebhookBtn}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DEV TAB 3: LIVE INVOICE CREATOR & FULL LEDGER */}
      {devTab === "invoices" && (
        <div data-tour="dev-invoices" className="space-y-6">
          <p
            role="note"
            className="p-4 rounded-xl border text-xs bg-amber-950/40 border-amber-500/40 text-amber-100 flex gap-2"
          >
            <Info className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              These invoices are real, exactly as your server would create them: anyone with the link can pay them, and the
              payment goes to your wallet. payvify.io has no test network; to try the flow, pay a $1 invoice in USDC on Base
              or Solana.
            </span>
          </p>
          <form
            onSubmit={handleCreateSandboxInvoice}
            className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end"
          >
            <div>
              <label className="block text-xs text-slate-400 mb-1">Store</label>
              <select
                value={selectedStoreId}
                onChange={(e) => syncSelectedStoreFields(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
              >
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Order ID
              </label>
              <input
                type="text"
                required
                value={invOrderId}
                onChange={(e) => setInvOrderId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Amount ({invCurrency === "EURC" ? "EUR" : "USD"})
              </label>
              <input
                type="number"
                step="0.01"
                min="0.50"
                required
                value={invAmount}
                onChange={(e) => setInvAmount(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Token / Chain
              </label>
              <div className="flex gap-1.5">
                <select
                  value={invCurrency}
                  onChange={(e) =>
                    setInvCurrency(e.target.value as SupportedCurrency | "any")
                  }
                  className="w-20 px-2 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                >
                  {(invNetwork === "any"
                    ? (["any", "USDC", "USDT", "EURC", "ETH"] as const)
                    : ALL_SUPPORTED_NETWORKS[invNetwork]?.supportedCurrencies || [
                        "USDC",
                        "USDT",
                      ]
                  ).map((sym) => (
                    <option key={sym} value={sym}>
                      {sym === "any" ? "any coin" : sym}
                    </option>
                  ))}
                </select>
                <select
                  value={invNetwork}
                  onChange={(e) => {
                    const nextNet = e.target.value as NetworkKey | "any";
                    setInvNetwork(nextNet);
                    const allowed: ReadonlyArray<SupportedCurrency | "any"> =
                      nextNet === "any"
                        ? ["any", "USDC", "USDT", "EURC", "ETH"]
                        : ALL_SUPPORTED_NETWORKS[nextNet]?.supportedCurrencies || ["USDC"];
                    if (!allowed.includes(invCurrency)) {
                      setInvCurrency(allowed[0]);
                    }
                  }}
                  className="flex-1 px-2 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
                >
                  <option value="any">customer chooses</option>
                  {isTestnetEnabled() && (
                    <option value="base_sepolia">base_sepolia</option>
                  )}
                  <option value="base">base</option>
                  <option value="arbitrum">arbitrum</option>
                  <option value="polygon">polygon</option>
                  <option value="bsc">bsc</option>
                  <option value="solana">solana</option>
                  <option value="bitcoin">bitcoin</option>
                  <option value="litecoin">litecoin</option>
                  <option value="dogecoin">dogecoin</option>
                  <option value="tron">tron</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-400 mb-1">
                Callback Override
              </label>
              <input
                type="url"
                value={invCallbackUrl}
                onChange={(e) => setInvCallbackUrl(e.target.value)}
                placeholder="http://localhost:..."
                className="w-full px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
              />
            </div>
            <button
              type="submit"
              disabled={generatingInv}
              className="py-2 px-4 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 inline-flex items-center justify-center gap-1.5 h-[38px]"
            >
              {generatingInv ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Zap className="w-3.5 h-3.5" />
              )}
              <span>Create Invoice</span>
            </button>
          </form>

          <div
            tabIndex={0}
            role="region"
            aria-label="Developer Invoice Table"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Invoice ID</th>
                  <th>Order ID</th>
                  <th>Pay Amount</th>
                  <th>Mode & Network</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="text-center py-8 text-slate-400">
                      No invoices in database yet.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => (
                    <tr key={inv.id}>
                      <th scope="row" className="font-mono text-xs">
                        <Link
                          href={`/dashboard/payments/${encodeURIComponent(inv.id)}`}
                          className="text-emerald-300 hover:underline break-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
                        >
                          {inv.id}
                        </Link>
                      </th>
                      <td data-label="Order ID" className="font-mono text-xs">
                        {inv.order_id}
                      </td>
                      <td
                        data-label="Amount"
                        className="font-mono text-xs font-bold text-white"
                      >
                        {inv.allow_open_amount === 1
                          ? `Open (${inv.currency ?? "USD"})`
                          : inv.network
                            ? `${inv.pay_amount} ${inv.currency}`
                            : `${Number(inv.base_amount).toFixed(2)} USD`}
                      </td>
                      <td
                        data-label="Mode"
                        className="font-mono text-xs text-slate-400"
                      >
                        {inv.network
                          ? `${inv.network} / ${inv.settlement_mode}`
                          : "customer chooses"}
                      </td>
                      <td data-label="Status">
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            INVOICE_STATUS_PILL[inv.status] ?? "bg-slate-500/20 text-slate-300"
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td data-label="Actions" className="text-xs">
                        <div className="flex flex-wrap items-center gap-3">
                          <Link
                            href={`/dashboard/payments/${encodeURIComponent(inv.id)}`}
                            aria-label={`Details of invoice ${inv.id}`}
                            className="text-slate-200 hover:underline"
                          >
                            Details
                          </Link>
                          <a
                            href={`/pay/${inv.id}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-emerald-400 hover:underline inline-flex items-center gap-1"
                          >
                            Checkout <ExternalLink className="w-3 h-3" />
                          </a>
                          {inv.tx_hash && inv.network && (
                            <a
                              href={getExplorerTxUrl(inv.network, inv.tx_hash)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="font-mono text-sky-400 hover:underline"
                            >
                              Tx
                            </a>
                          )}
                          <button
                            type="button"
                            disabled={resendingInvoiceId === inv.id}
                            onClick={() => handleResendWebhook(inv.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-[11px] text-slate-200"
                          >
                            <Send className="w-3 h-3" />
                            {dict.dashboard.resendWebhookBtn}
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* DEV TAB 4: TELEGRAM, 2FA & WALLET-LOCK SECURITY */}
      {devTab === "security" && (
        <div className="max-w-2xl mb-6">
          <TelegramNotificationsCard />
        </div>
      )}
      {devTab === "security" && (
        <div data-tour="dev-security" className="max-w-2xl p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6">
          <div>
            <h3 className="text-lg font-bold text-white">
              Two-Factor Authentication & Payout Wallet Locks
            </h3>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed">
              Protects store payout addresses against unauthorized changes using 6-digit OTP challenges delivered via Telegram Bot API and local terminal stdout (<code className="font-mono">[LOCAL 2FA OTP]</code>).
            </p>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              To change your password, turn two-factor authentication off, or see your sign-in history and account
              activity, open{" "}
              <Link href="/dashboard/security" className="text-emerald-300 font-semibold hover:underline">
                Security
              </Link>
              .
            </p>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-semibold text-slate-300">
                Telegram chat that receives your 2FA codes
              </label>
              {/* Only the operator may list the chats that talked to the bot. */}
              {hasTelegramBotToken && user.role === "super_admin" && (
                <button
                  type="button"
                  onClick={handleDiscoverTelegramChats}
                  className="text-xs font-semibold text-emerald-400 hover:underline"
                >
                  List recent bot chats
                </button>
              )}
            </div>
            <input
              type="text"
              value={telegramChatId}
              onChange={(e) => setTelegramChatId(e.target.value)}
              placeholder="Chat ID, e.g. 123456789 (or connect Telegram under Notifications)"
              className="w-full px-3.5 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
            />

            {recentChats.length > 0 && (
              <div className="p-3 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5 text-xs">
                <div className="text-slate-400">
                  Recent chats that messaged your bot:
                </div>
                {recentChats.map((c) => (
                  <button
                    key={c.chatId}
                    type="button"
                    onClick={() => setTelegramChatId(c.chatId)}
                    className="block w-full text-left px-2.5 py-1.5 rounded bg-carbon-900 hover:bg-carbon-800 font-mono text-emerald-300"
                  >
                    {c.chatId} — {c.firstName} (@{c.username})
                  </button>
                ))}
              </div>
            )}
          </div>

          {user.role === "super_admin" ? (
            <p className="p-3 rounded-xl bg-carbon-950 border border-amber-500/35 text-xs text-amber-200 leading-relaxed">
              Super Admin 2FA is managed in the Admin Control Center (Security
              tab), behind the master PIN. It cannot be changed from here.
            </p>
          ) : (
            user.two_fa_enabled && (
              <div className="p-3 rounded-xl bg-carbon-950 border border-emerald-500/35 space-y-2.5">
                <p className="text-xs text-slate-300 leading-relaxed">
                  2FA is already enabled. To change where codes are delivered,
                  first prove your current channel: request a Wallet-Lock code
                  and enter it here.
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    onClick={handleRequestWalletOtp}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-white"
                  >
                    Send code to current channel
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    aria-label="Current 2FA code"
                    value={currentFactorCode}
                    onChange={(e) =>
                      setCurrentFactorCode(e.target.value.replace(/\D/g, ""))
                    }
                    placeholder="Current 6-digit code"
                    className="px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white w-44"
                  />
                </div>
              </div>
            )
          )}

          <form
            onSubmit={handleConfirmEnable2Fa}
            className="space-y-4 pt-3 border-t border-slate-800"
          >
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                disabled={loadingSecurity}
                onClick={handleRequest2FaEnableOtp}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-white"
              >
                1. Send Verification OTP
              </button>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={securityOtp}
                onChange={(e) =>
                  setSecurityOtp(e.target.value.replace(/\D/g, ""))
                }
                placeholder="6-digit OTP"
                className="px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white w-36"
              />
              <button
                type="submit"
                disabled={loadingSecurity}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
              >
                2. Confirm & Enable 2FA
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
