"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  CheckCircle2,
  Database,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  Send,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import type {
  SafeAdminIntegrationsView,
  VaultSecretKey,
} from "@/lib/runtime-config";
import { AdminTelegramHubPanel } from "./AdminTelegramHubPanel";

/**
 * Titles and hints of the optional blockchain keys. The list itself comes
 * from the server (VAULT_KEY_DEFINITIONS), so a key added there shows here
 * even before it has an entry in this map.
 */
const BLOCKCHAIN_KEY_META: Partial<Record<VaultSecretKey, { title: string; placeholder: string }>> = {
  coingecko_api_key: {
    title: "COINGECKO_API_KEY",
    placeholder: "CG-... (Optional SOL/BTC price fallback)",
  },
  etherscan_api_key: {
    title: "ETHERSCAN_API_KEY (Unified V2)",
    placeholder: "Covers Base, Polygon, Arbitrum & BSC",
  },
  external_aml_api_key: {
    title: "EXTERNAL_AML_API_KEY",
    placeholder: "Optional sanctions screening provider key",
  },
  trongrid_api_key: {
    title: "TRONGRID_API_KEY",
    placeholder: "Raises TronGrid's rate limit for TRON payment checks",
  },
};

export function AdminIntegrationsClient({
  initialIntegrations,
}: {
  initialIntegrations: SafeAdminIntegrationsView;
}) {
  const router = useRouter();
  const [view, setView] =
    useState<SafeAdminIntegrationsView>(initialIntegrations);

  // Only keys the admin typed are kept (and sent); every key starts empty.
  const [secretInputs, setSecretInputs] = useState<
    Partial<Record<VaultSecretKey, string>>
  >({});
  const blockchainSecrets = view.secrets.filter((s) => s.category === "blockchain");

  const [clearQueue, setClearQueue] = useState<Set<VaultSecretKey>>(new Set());

  const [fromEmail, setFromEmail] = useState(view.email.contact_from_email);
  const [toEmail, setToEmail] = useState(view.email.contact_to_email);
  const [testEmailRecipient, setTestEmailRecipient] = useState("");
  const [welcomeEmailEnabled, setWelcomeEmailEnabled] = useState(
    view.email.welcome_email_enabled
  );

  const [tgChatId, setTgChatId] = useState(
    view.telegram.telegram_admin_chat_id
  );
  const [alertAdminLogin, setAlertAdminLogin] = useState(
    view.telegram.alert_admin_login
  );
  const [alertNewMerchant, setAlertNewMerchant] = useState(
    view.telegram.alert_new_merchant
  );
  const [alertLargeInvoice, setAlertLargeInvoice] = useState(
    view.telegram.alert_large_invoice_paid
  );
  const [largeThreshold, setLargeThreshold] = useState(
    view.telegram.alert_large_invoice_threshold_usd
  );
  const [alertRpcFailover, setAlertRpcFailover] = useState(
    view.telegram.alert_rpc_failover
  );
  const [alertContactForm, setAlertContactForm] = useState(
    view.telegram.alert_contact_form
  );
  const [alertPaymentConfirmed, setAlertPaymentConfirmed] = useState(
    view.telegram.alert_payment_confirmed
  );
  const [alertLowGas, setAlertLowGas] = useState(view.telegram.alert_low_gas);
  const [alertSecurity, setAlertSecurity] = useState(view.telegram.alert_security);

  const [stepUpPin, setStepUpPin] = useState("");
  const [stepUpCode, setStepUpCode] = useState("");
  const [saving, setSaving] = useState(false);
  const [testingAction, setTestingAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const toggleClearSecret = (key: VaultSecretKey) => {
    setClearQueue((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleSaveVault = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);

    try {
      const secretsPayload: Partial<Record<VaultSecretKey, string | null>> = {};
      for (const [k, v] of Object.entries(secretInputs) as Array<
        [VaultSecretKey, string | undefined]
      >) {
        if (v && v.trim()) {
          secretsPayload[k] = v.trim();
        }
      }

      const res = await fetch("/api/admin/integrations", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          secrets: secretsPayload,
          clear_keys: Array.from(clearQueue),
          contact_from_email: fromEmail,
          contact_to_email: toEmail,
          welcome_email_enabled: welcomeEmailEnabled,
          telegram_admin_chat_id: tgChatId,
          alert_admin_login: alertAdminLogin,
          alert_new_merchant: alertNewMerchant,
          alert_large_invoice_paid: alertLargeInvoice,
          alert_large_invoice_threshold_usd: largeThreshold,
          alert_rpc_failover: alertRpcFailover,
          alert_contact_form: alertContactForm,
          alert_payment_confirmed: alertPaymentConfirmed,
          alert_low_gas: alertLowGas,
          alert_security: alertSecurity,
          master_pin: stepUpPin || undefined,
          two_fa_code: stepUpCode || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to save Integrations Vault.",
        });
        return;
      }

      setView(data.integrations);
      setSecretInputs({});
      setClearQueue(new Set());
      setStepUpPin("");
      setStepUpCode("");
      setBanner({
        type: "success",
        text: "Encrypted API keys and integration settings saved to Supabase PostgreSQL and live Runtime Config cache invalidated.",
      });
      router.refresh();
    } catch {
      setBanner({
        type: "error",
        text: "Network error updating Integrations Vault.",
      });
    } finally {
      setSaving(false);
    }
  };

  const runLiveTest = async (
    action:
      | "test_email"
      | "test_welcome_email"
      | "test_telegram"
      | "test_price_feed"
      | "test_etherscan"
  ) => {
    setTestingAction(action);
    setBanner(null);
    try {
      const payload: Record<string, unknown> = { action };
      if ((action === "test_email" || action === "test_welcome_email") && testEmailRecipient.trim()) {
        payload.recipient = testEmailRecipient.trim();
      }
      if (action === "test_telegram" && tgChatId.trim()) {
        payload.chat_id = tgChatId.trim();
      }

      const res = await fetch("/api/admin/integrations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      setBanner({
        type: data.ok ? "success" : "error",
        text: data.message || data.error || "Test completed.",
      });
    } catch {
      setBanner({
        type: "error",
        text: "Network error running live integration test.",
      });
    } finally {
      setTestingAction(null);
    }
  };

  const renderSecretStatus = (key: VaultSecretKey) => {
    const item = view.secrets.find((s) => s.key === key);
    if (!item || item.status === "not_set") {
      return (
        <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 text-[11px] font-mono">
          Not Set
        </span>
      );
    }
    if (item.status === "env_fallback") {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-500/15 border border-sky-500/35 text-sky-300 text-[11px] font-mono">
          Env Fallback: {item.masked_preview}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[11px] font-mono">
        <CheckCircle2 className="w-3 h-3" />
        Configured ({item.masked_preview})
        {item.updated_at
          ? ` · ${new Date(item.updated_at).toLocaleDateString()}`
          : ""}
      </span>
    );
  };

  return (
    <form onSubmit={handleSaveVault} className="space-y-6">
      <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2">
        <div className="flex items-center gap-2.5">
          <KeyRound className="w-5 h-5 text-emerald-400" />
          <h2 className="text-xl font-bold text-white">
            Encrypted API Keys &amp; External Services Vault
          </h2>
        </div>
        <p className="text-xs text-slate-400 leading-relaxed max-w-4xl">
          Manage external service credentials directly from <code className="font-mono text-emerald-300">/admin</code> with zero Vercel redeploys. Every secret is encrypted with <strong className="text-slate-200">AES-256-GCM</strong> (<code className="font-mono">MASTER_ENCRYPTION_KEY</code>) inside Supabase PostgreSQL and resolved with strict DB-first priority over <code className="font-mono">process.env.*</code>. Bootstrap secrets (<code className="font-mono">DATABASE_URL</code>, <code className="font-mono">MASTER_ENCRYPTION_KEY</code>, <code className="font-mono">JWT_SECRET</code>, <code className="font-mono">DEPLOYER_PRIVATE_KEY</code>) remain strictly environment-isolated.
        </p>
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

      {/* 1. Email Service (Resend) */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Mail className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-white">
                Email Delivery Service (Resend HTTPS API)
              </h2>
              <p className="text-xs text-slate-400">
                Powers <code className="font-mono">/contact</code> support desk notifications, 1-click Super Admin ticket replies and the welcome email for new merchants.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="email"
              value={testEmailRecipient}
              onChange={(e) => setTestEmailRecipient(e.target.value)}
              placeholder={toEmail || "Test recipient email"}
              className="px-3 py-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-xs text-white w-52"
            />
            <button
              type="button"
              disabled={testingAction === "test_email"}
              onClick={() => runLiveTest("test_email")}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-semibold text-sky-300"
            >
              {testingAction === "test_email" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Send className="w-3.5 h-3.5" />
              )}
              <span>Send Test Email</span>
            </button>
            <button
              type="button"
              disabled={testingAction === "test_welcome_email"}
              onClick={() => runLiveTest("test_welcome_email")}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-200 disabled:opacity-50"
            >
              {testingAction === "test_welcome_email" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Mail className="w-3.5 h-3.5" />
              )}
              <span>Preview Welcome Email</span>
            </button>
          </div>
        </div>

        <label className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-start gap-2.5 cursor-pointer text-xs text-slate-200">
          <input
            type="checkbox"
            checked={welcomeEmailEnabled}
            onChange={(e) => setWelcomeEmailEnabled(e.target.checked)}
            className="w-4 h-4 mt-0.5 accent-emerald-500"
          />
          <span>
            <span className="font-semibold text-white">Welcome email for new merchants</span>
            <span className="block mt-0.5 text-[11px] text-slate-400">
              Sent after registration to merchants who give an email address: account details, the three setup
              steps and the security notice. It never contains a password or a key. At most one per address per
              day and 30 per hour. Preview Welcome Email sends a sample to the address above, or to the support
              inbox when it is empty. Save the settings to apply a change to this switch.
            </span>
          </span>
        </label>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-300">
                RESEND_API_KEY
              </label>
              {renderSecretStatus("resend_api_key")}
            </div>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={secretInputs.resend_api_key ?? ""}
              onChange={(e) =>
                setSecretInputs((p) => ({
                  ...p,
                  resend_api_key: e.target.value,
                }))
              }
              placeholder="re_... (Leave blank to keep current)"
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-emerald-300"
            />
            <label className="inline-flex items-center gap-1.5 text-[11px] text-rose-300 cursor-pointer">
              <input
                type="checkbox"
                checked={clearQueue.has("resend_api_key")}
                onChange={() => toggleClearSecret("resend_api_key")}
                className="accent-rose-500"
              />
              <Trash2 className="w-3 h-3" />
              <span>Clear stored DB key on save</span>
            </label>
          </div>

          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
            <label className="block text-xs font-semibold text-slate-300">
              CONTACT_FROM_EMAIL
            </label>
            <input
              type="text"
              value={fromEmail}
              onChange={(e) => setFromEmail(e.target.value)}
              placeholder="Payvify Support <noreply@payvify.io>"
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
            <p className="text-[11px] text-slate-500">
              Verified Resend sender domain identity.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
            <label className="block text-xs font-semibold text-slate-300">
              CONTACT_TO_EMAIL
            </label>
            <input
              type="email"
              value={toEmail}
              onChange={(e) => setToEmail(e.target.value)}
              placeholder="support@payvify.io"
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
            <p className="text-[11px] text-slate-500">
              Destination inbox for incoming merchant tickets.
            </p>
          </div>
        </div>
      </section>

      {/* 2. Telegram Bot & Operational Alerts */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-white">
                Telegram Bot API &amp; Real-Time Ops Alerts
              </h2>
              <p className="text-xs text-slate-400">
                Powers Telegram 2FA OTP delivery and automated admin security/settlement notifications.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={testingAction === "test_telegram"}
            onClick={() => runLiveTest("test_telegram")}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-semibold text-sky-300"
          >
            {testingAction === "test_telegram" ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Send className="w-3.5 h-3.5" />
            )}
            <span>Send Test Telegram Message</span>
          </button>
        </div>

        <AdminTelegramHubPanel adminChatId={tgChatId} onUseChat={setTgChatId} />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-300">
                TELEGRAM_BOT_TOKEN
              </label>
              {renderSecretStatus("telegram_bot_token")}
            </div>
            <input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={secretInputs.telegram_bot_token ?? ""}
              onChange={(e) =>
                setSecretInputs((p) => ({
                  ...p,
                  telegram_bot_token: e.target.value,
                }))
              }
              placeholder="123456789:ABCdef... (Leave blank to keep current)"
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-emerald-300"
            />
            <label className="inline-flex items-center gap-1.5 text-[11px] text-rose-300 cursor-pointer">
              <input
                type="checkbox"
                checked={clearQueue.has("telegram_bot_token")}
                onChange={() => toggleClearSecret("telegram_bot_token")}
                className="accent-rose-500"
              />
              <Trash2 className="w-3 h-3" />
              <span>Clear stored DB token on save</span>
            </label>
          </div>

          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
            <label className="block text-xs font-semibold text-slate-300">
              TELEGRAM_ADMIN_CHAT_ID
            </label>
            <input
              type="text"
              spellCheck={false}
              value={tgChatId}
              onChange={(e) => setTgChatId(e.target.value)}
              placeholder="e.g. 582910492 or -100192837465"
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
            <p className="text-[11px] text-slate-500">
              Send <code className="font-mono">/start</code> to your bot first so Telegram permits outbound messages.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-center gap-2.5 cursor-pointer text-xs text-slate-200">
            <input
              type="checkbox"
              checked={alertAdminLogin}
              onChange={(e) => setAlertAdminLogin(e.target.checked)}
              className="w-4 h-4 accent-emerald-500"
            />
            <span>Admin Login &amp; Unlock Alerts</span>
          </label>

          <label className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-center gap-2.5 cursor-pointer text-xs text-slate-200">
            <input
              type="checkbox"
              checked={alertNewMerchant}
              onChange={(e) => setAlertNewMerchant(e.target.checked)}
              className="w-4 h-4 accent-emerald-500"
            />
            <span>New Merchant Signup Alerts</span>
          </label>

          <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
            <label className="flex items-center gap-2.5 cursor-pointer text-xs text-slate-200">
              <input
                type="checkbox"
                checked={alertLargeInvoice}
                onChange={(e) => setAlertLargeInvoice(e.target.checked)}
                className="w-4 h-4 accent-emerald-500"
              />
              <span>Large Invoice Paid (&ge; USD)</span>
            </label>
            <input
              type="number"
              min={10}
              max={10000000}
              value={largeThreshold}
              onChange={(e) => setLargeThreshold(Number(e.target.value) || 1000)}
              className="w-full px-2.5 py-1 rounded bg-carbon-900 border border-slate-800 text-xs font-mono text-emerald-300"
            />
          </div>

          <label className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-center gap-2.5 cursor-pointer text-xs text-slate-200">
            <input
              type="checkbox"
              checked={alertRpcFailover}
              onChange={(e) => setAlertRpcFailover(e.target.checked)}
              className="w-4 h-4 accent-emerald-500"
            />
            <span>RPC Cooldown / Failover Alerts</span>
          </label>

          <label className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-center gap-2.5 cursor-pointer text-xs text-slate-200">
            <input
              type="checkbox"
              checked={alertContactForm}
              onChange={(e) => setAlertContactForm(e.target.checked)}
              className="w-4 h-4 accent-emerald-500"
            />
            <span>Contact Form Messages</span>
          </label>

          <label className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-center gap-2.5 cursor-pointer text-xs text-slate-200">
            <input
              type="checkbox"
              checked={alertPaymentConfirmed}
              onChange={(e) => setAlertPaymentConfirmed(e.target.checked)}
              className="w-4 h-4 accent-emerald-500"
            />
            <span>Every Confirmed Payment (all stores)</span>
          </label>

          <label className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-center gap-2.5 cursor-pointer text-xs text-slate-200">
            <input
              type="checkbox"
              checked={alertLowGas}
              onChange={(e) => setAlertLowGas(e.target.checked)}
              className="w-4 h-4 accent-emerald-500"
            />
            <span>Low Gas Wallet Balance</span>
          </label>

          <label className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-center gap-2.5 cursor-pointer text-xs text-slate-200">
            <input
              type="checkbox"
              checked={alertSecurity}
              onChange={(e) => setAlertSecurity(e.target.checked)}
              className="w-4 h-4 accent-emerald-500"
            />
            <span>Security: Wallet Changes &amp; New-Address Sign-Ins</span>
          </label>
        </div>
      </section>

      {/* 3. Blockchain / Price Feed / Explorer / AML Keys */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Database className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-white">
                Price Feed, Block Explorer, TronGrid &amp; AML API Keys (Optional)
              </h2>
              <p className="text-xs text-slate-400">
                Optional encrypted credentials for CoinGecko spot rate failover, Etherscan V2 contract verification, TronGrid (TRON payment checks and the TRON fee wallet balance; without a key TronGrid allows about one request a second), and external AML providers.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={testingAction === "test_price_feed"}
              onClick={() => runLiveTest("test_price_feed")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-semibold text-sky-300"
            >
              {testingAction === "test_price_feed" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>Test Price Feed</span>
            </button>

            <button
              type="button"
              disabled={testingAction === "test_etherscan"}
              onClick={() => runLiveTest("test_etherscan")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-semibold text-sky-300"
            >
              {testingAction === "test_etherscan" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ShieldCheck className="w-3.5 h-3.5" />
              )}
              <span>Test Etherscan V2</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {blockchainSecrets.map((secret) => {
            const meta = BLOCKCHAIN_KEY_META[secret.key];
            const inputId = `vault-secret-${secret.key}`;
            return (
              <div
                key={secret.key}
                data-tour={secret.key === "trongrid_api_key" ? "vault-trongrid-key" : undefined}
                className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor={inputId} className="text-xs font-semibold text-slate-300">
                    {meta?.title ?? secret.label}
                  </label>
                  {renderSecretStatus(secret.key)}
                </div>
                <input
                  id={inputId}
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={secretInputs[secret.key] ?? ""}
                  onChange={(e) =>
                    setSecretInputs((p) => ({
                      ...p,
                      [secret.key]: e.target.value,
                    }))
                  }
                  placeholder={meta?.placeholder ?? `${secret.label} (Leave blank to keep current)`}
                  className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-emerald-300"
                />
                <label className="inline-flex items-center gap-1.5 text-[11px] text-rose-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={clearQueue.has(secret.key)}
                    onChange={() => toggleClearSecret(secret.key)}
                    className="accent-rose-500"
                  />
                  <Trash2 className="w-3 h-3" />
                  <span>Clear stored DB key on save</span>
                </label>
              </div>
            );
          })}
        </div>
      </section>

      {/* Step-Up Verification Bar */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-amber-500/40 space-y-4">
        <div className="flex items-center gap-2 text-amber-300 text-sm font-bold">
          <Lock className="w-4 h-4" />
          <span>
            Step-Up Verification Required (Enter ADMIN_MASTER_PIN or Active 2FA Code)
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
          <input
            type="password"
            autoComplete="off"
            value={stepUpPin}
            onChange={(e) => setStepUpPin(e.target.value)}
            placeholder="ADMIN_MASTER_PIN"
            className="px-4 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
          />
          <input
            type="text"
            autoComplete="one-time-code"
            value={stepUpCode}
            onChange={(e) => setStepUpCode(e.target.value)}
            placeholder="OR 6-digit 2FA / Recovery Code"
            className="px-4 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-400"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Encrypting &amp; Saving...</span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                <span>Save Encrypted Integrations Vault</span>
              </>
            )}
          </button>
        </div>
      </section>
    </form>
  );
}
