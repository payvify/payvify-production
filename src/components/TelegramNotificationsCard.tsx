"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Bell, CheckCircle2, ExternalLink, Loader2, Send } from "lucide-react";

type PrefKey =
  | "payment_confirmed"
  | "payment_detected"
  | "invoice_created"
  | "invoice_expired"
  | "webhook_failures"
  | "security";

interface TelegramStatus {
  bot_configured: boolean;
  bot_username: string | null;
  one_click_available: boolean;
  is_super_admin: boolean;
  two_fa_enabled: boolean;
  linked: boolean;
  chat_masked: string;
  telegram_username: string | null;
  pending: { chat_masked: string; telegram_username: string | null; at: string | null } | null;
  prefs: Record<PrefKey, boolean>;
}

const PREF_LABELS: Array<{ key: PrefKey; label: string; hint: string }> = [
  { key: "payment_confirmed", label: "Payment received", hint: "Each confirmed payment, with amount, fee and transaction link." },
  {
    key: "payment_detected",
    label: "Bitcoin, Litecoin or Dogecoin payment seen",
    hint: "When such a payment is first seen on-chain, before it has all its confirmations.",
  },
  { key: "invoice_created", label: "Invoice created", hint: "Every new invoice. Can be many on a busy store." },
  { key: "invoice_expired", label: "Invoice expired", hint: "Invoices that closed without a payment." },
  { key: "webhook_failures", label: "Webhook failures", hint: "When your server does not accept a payment webhook." },
  {
    key: "security",
    label: "Security alerts",
    hint: "Sign-ins from a new address, payout wallet changes, a changed password, two-factor turned off, and API keys or webhook secrets shown or rotated.",
  },
];

async function postAction(body: Record<string, unknown>): Promise<{ ok: boolean; data: Record<string, unknown> }> {
  try {
    const res = await fetch("/api/merchant/telegram", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    return { ok: res.ok, data };
  } catch {
    return { ok: false, data: { error: "Network error. Check your connection and try again." } };
  }
}

/**
 * Connects the merchant's Telegram for payment notifications and security
 * alerts, and shows where two-factor codes go. Moving the chat on an account
 * with 2FA needs a code from the current chat.
 *
 * `headingLevel` fits the card into the page outline (2 on /dashboard/security,
 * where it is a top-level section; 3 inside the dashboard workspaces).
 */
export function TelegramNotificationsCard({ headingLevel = 3 }: { headingLevel?: 2 | 3 } = {}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ type: "ok" | "error"; text: string } | null>(null);
  const [linkUrl, setLinkUrl] = useState<string | null>(null);
  const [switchCode, setSwitchCode] = useState("");
  const [switchCodeSent, setSwitchCodeSent] = useState(false);
  const [showManual, setShowManual] = useState(false);
  const [manualChatId, setManualChatId] = useState("");
  const [manualCode, setManualCode] = useState("");
  const [manualCodeSent, setManualCodeSent] = useState(false);
  const pollTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/merchant/telegram", { cache: "no-store" });
      if (res.ok) setStatus((await res.json()) as TelegramStatus);
    } catch {
      // keep the last known state
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      if (pollTimer.current) clearInterval(pollTimer.current);
    };
  }, [load]);

  const stopPolling = () => {
    if (pollTimer.current) clearInterval(pollTimer.current);
    pollTimer.current = null;
  };

  // After opening the link, watch for the chat to appear for two minutes.
  const startPolling = (wasLinked: boolean, hadPending: boolean) => {
    stopPolling();
    const started = Date.now();
    pollTimer.current = setInterval(async () => {
      if (Date.now() - started > 120_000) {
        stopPolling();
        return;
      }
      try {
        const res = await fetch("/api/merchant/telegram", { cache: "no-store" });
        if (!res.ok) return;
        const next = (await res.json()) as TelegramStatus;
        setStatus(next);
        if ((!wasLinked && next.linked) || (!hadPending && next.pending)) {
          stopPolling();
          setLinkUrl(null);
          setMessage({
            type: "ok",
            text: next.pending
              ? "Chat received. Confirm the switch below with a code from your current chat."
              : "Telegram connected.",
          });
        }
      } catch {
        // try again on the next tick
      }
    }, 4000);
  };

  const run = async (key: string, body: Record<string, unknown>, success?: string) => {
    setBusy(key);
    setMessage(null);
    const res = await postAction(body);
    setBusy(null);
    if (!res.ok) {
      setMessage({ type: "error", text: String(res.data.error || "Something went wrong. Try again.") });
      return null;
    }
    if (success) setMessage({ type: "ok", text: success });
    return res.data;
  };

  const handleConnect = async () => {
    const data = await run("link", { action: "create_link" });
    if (!data?.url) return;
    const url = String(data.url);
    setLinkUrl(url);
    window.open(url, "_blank", "noopener,noreferrer");
    startPolling(Boolean(status?.linked), Boolean(status?.pending));
  };

  const togglePref = async (key: PrefKey, value: boolean) => {
    if (!status) return;
    setStatus({ ...status, prefs: { ...status.prefs, [key]: value } });
    const data = await run(`pref-${key}`, { action: "update_prefs", prefs: { [key]: value } });
    if (!data) await load();
  };

  const requestSwitchCode = async () => {
    setBusy("switch-code");
    setMessage(null);
    let res: Response;
    try {
      res = await fetch("/api/merchant/security", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_wallet_lock_otp" }),
      });
    } catch {
      setBusy(null);
      setMessage({ type: "error", text: "Network error: the code was not sent." });
      return;
    }
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    setBusy(null);
    if (!res.ok) {
      setMessage({ type: "error", text: String(data.error || "The code could not be sent.") });
      return;
    }
    setSwitchCodeSent(true);
    setMessage({ type: "ok", text: "A code was sent to your current Telegram chat." });
  };

  if (!status) {
    return (
      <div
        role="status"
        className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 text-xs text-slate-400 flex items-center gap-2"
      >
        <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Loading Telegram settings...
      </div>
    );
  }

  const who = status.telegram_username ? `@${status.telegram_username}` : status.chat_masked;

  return (
    <section
      data-tour="telegram-notifications"
      className="p-6 sm:p-7 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          <Bell className="w-5 h-5 text-emerald-400 mt-0.5" />
          <div>
            <Heading className="text-lg font-bold text-white">Telegram Notifications &amp; 2FA</Heading>
            <p className="text-xs text-slate-400 mt-1 leading-relaxed max-w-xl">
              Get payments, security alerts and two-factor codes in Telegram.
            </p>
          </div>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold ${
            status.linked ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-400"
          }`}
        >
          {status.linked ? `Connected: ${who}` : "Not connected"}
        </span>
      </div>

      {message && (
        <p
          role="status"
          className={`p-3 rounded-xl text-xs border ${
            message.type === "ok"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {message.text}
        </p>
      )}

      {status.is_super_admin ? (
        <p className="p-3 rounded-xl bg-carbon-950 border border-amber-500/35 text-xs text-amber-200 leading-relaxed">
          Platform alerts for the operator are connected in the Admin panel, Integrations, Telegram section.
        </p>
      ) : !status.bot_configured ? (
        <p className="p-3 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-slate-400">
          Telegram is not available on this platform yet.
        </p>
      ) : (
        <>
          {!status.linked && (
            <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-3">
              <ol className="text-xs text-slate-300 space-y-1 list-decimal list-inside leading-relaxed">
                <li>Press Connect Telegram. Telegram opens{status.bot_username ? ` the bot @${status.bot_username}` : ""}.</li>
                <li>Press Start in Telegram.</li>
                <li>Come back here: this card updates by itself within a few seconds.</li>
              </ol>
              {status.one_click_available ? (
                <button
                  type="button"
                  onClick={handleConnect}
                  disabled={busy === "link"}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60"
                >
                  {busy === "link" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
                  Connect Telegram
                </button>
              ) : (
                <p className="text-xs text-slate-400">
                  One-click connection is not switched on yet. You can connect with your chat id below.
                </p>
              )}
              {linkUrl && (
                <p className="text-[11px] text-slate-400 break-all">
                  If Telegram did not open, use this link (valid 15 minutes, once):{" "}
                  <a href={linkUrl} target="_blank" rel="noopener noreferrer" className="text-emerald-300 underline">
                    {linkUrl}
                  </a>
                </p>
              )}
            </div>
          )}

          {status.pending && (
            <div className="p-4 rounded-xl bg-carbon-950 border border-amber-500/40 space-y-3">
              <p className="text-xs text-amber-100 leading-relaxed">
                The chat {status.pending.telegram_username ? `@${status.pending.telegram_username}` : status.pending.chat_masked} asked to
                receive your notifications. Your two-factor codes also go to your Telegram chat, so moving it needs a code from the chat you
                use now.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={requestSwitchCode}
                  disabled={busy === "switch-code"}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-white"
                >
                  {switchCodeSent ? "Send the code again" : "1. Send code to current chat"}
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  aria-label="Code from your current chat"
                  value={switchCode}
                  onChange={(e) => setSwitchCode(e.target.value.replace(/\D/g, ""))}
                  placeholder="6-digit code"
                  className="px-3.5 py-2 rounded-xl bg-carbon-900 border border-slate-800 text-xs font-mono text-white w-36"
                />
                <button
                  type="button"
                  disabled={switchCode.length !== 6 || busy === "switch"}
                  onClick={async () => {
                    const data = await run("switch", { action: "confirm_pending", code: switchCode }, "Telegram moved to the new chat.");
                    if (data) {
                      setSwitchCode("");
                      setSwitchCodeSent(false);
                      await load();
                    }
                  }}
                  className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  2. Confirm switch
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    if (await run("discard", { action: "discard_pending" })) await load();
                  }}
                  className="px-3 py-2 rounded-xl text-xs text-slate-300 hover:text-white"
                >
                  Ignore
                </button>
              </div>
            </div>
          )}

          {status.linked && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {PREF_LABELS.map((pref) => (
                  <label
                    key={pref.key}
                    className="p-3 rounded-xl bg-carbon-950 border border-slate-800 flex items-start gap-2.5 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={status.prefs[pref.key]}
                      disabled={busy === `pref-${pref.key}`}
                      onChange={(e) => togglePref(pref.key, e.target.checked)}
                      className="w-4 h-4 mt-0.5 accent-emerald-500"
                    />
                    <span>
                      <span className="block text-xs font-semibold text-slate-200">{pref.label}</span>
                      <span className="block text-[11px] text-slate-500 leading-snug">{pref.hint}</span>
                    </span>
                  </label>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                {status.two_fa_enabled
                  ? "Two-factor codes are sent to this chat. They cannot be turned off here."
                  : "Two-factor codes will be sent here if you enable 2FA."}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => run("test", { action: "send_test" }, "Test message sent. Check Telegram.")}
                  disabled={busy === "test"}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200"
                >
                  {busy === "test" ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  Send test message
                </button>
                {!status.two_fa_enabled && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (await run("unlink", { action: "unlink" }, "Telegram disconnected.")) await load();
                    }}
                    className="px-3.5 py-2 rounded-xl text-xs text-slate-300 border border-slate-700 hover:text-white"
                  >
                    Disconnect
                  </button>
                )}
                {status.one_click_available && (
                  <button
                    type="button"
                    onClick={handleConnect}
                    className="px-3.5 py-2 rounded-xl text-xs text-slate-300 border border-slate-700 hover:text-white"
                  >
                    Use another chat
                  </button>
                )}
              </div>
            </div>
          )}

          {!status.two_fa_enabled && (
            <div className="pt-3 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setShowManual((v) => !v)}
                className="text-xs text-slate-400 hover:text-white underline"
              >
                {showManual ? "Hide" : "Connect with a chat id instead"}
              </button>
              {showManual && (
                <div className="mt-3 space-y-2.5">
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    Open the bot in Telegram and press Start first. A code is sent to the chat you enter, so only a chat you control can
                    be connected.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={manualChatId}
                      onChange={(e) => setManualChatId(e.target.value.replace(/[^\d-]/g, ""))}
                      placeholder="Chat id, e.g. 123456789"
                      aria-label="Telegram chat id"
                      className="px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white w-52"
                    />
                    <button
                      type="button"
                      disabled={!manualChatId || busy === "manual-code"}
                      onClick={async () => {
                        const data = await run(
                          "manual-code",
                          { action: "request_manual_link", chat_id: manualChatId },
                          "Code sent to that chat."
                        );
                        if (data) setManualCodeSent(true);
                      }}
                      className="px-3.5 py-2 rounded-xl text-xs font-bold bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-white disabled:opacity-50"
                    >
                      Send code
                    </button>
                  </div>
                  {manualCodeSent && (
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={manualCode}
                        onChange={(e) => setManualCode(e.target.value.replace(/\D/g, ""))}
                        placeholder="6-digit code"
                        aria-label="Code received in Telegram"
                        className="px-3.5 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white w-36"
                      />
                      <button
                        type="button"
                        disabled={manualCode.length !== 6 || busy === "manual-confirm"}
                        onClick={async () => {
                          const data = await run(
                            "manual-confirm",
                            { action: "confirm_manual_link", code: manualCode },
                            "Telegram connected."
                          );
                          if (data) {
                            setManualCode("");
                            setManualCodeSent(false);
                            setShowManual(false);
                            await load();
                          }
                        }}
                        className="px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        Confirm
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
