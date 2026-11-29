"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, ChevronDown, Copy, ExternalLink, Loader2, XCircle } from "lucide-react";

interface WebhookStatus {
  botConfigured: boolean;
  botUsername: string | null;
  webhookRegistered: boolean;
  registeredAt: string | null;
  expectedUrl: string;
  telegramUrlMatches: boolean | null;
  pendingUpdates: number | null;
  lastError: string | null;
}

interface PendingAdminChat {
  chatId: string;
  username: string;
  at: string;
}

async function adminAction(action: string): Promise<Record<string, unknown>> {
  try {
    const res = await fetch("/api/admin/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    return (await res.json().catch(() => ({}))) as Record<string, unknown>;
  } catch {
    return { ok: false, error: "Network error. Check your connection and try again." };
  }
}

function Badge({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold ${
        ok ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-400"
      }`}
    >
      {ok ? <CheckCircle2 className="w-3 h-3" /> : <XCircle className="w-3 h-3" />}
      {label}
    </span>
  );
}

/**
 * Status, setup guide and controls for the platform's Telegram bot: the
 * webhook that enables one-click linking, and the operator's alert chat. The
 * chat offered through a link is only filled into the form; saving it still
 * needs the PIN or a 2FA code.
 */
export function AdminTelegramHubPanel({
  adminChatId,
  onUseChat,
}: {
  adminChatId: string;
  onUseChat: (chatId: string) => void;
}) {
  const [status, setStatus] = useState<WebhookStatus | null>(null);
  const [pending, setPending] = useState<PendingAdminChat | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [guideOpen, setGuideOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const refresh = useCallback(async () => {
    const data = await adminAction("telegram_status");
    if (data.ok) {
      setStatus(data.status as WebhookStatus);
      setPending((data.pending_admin_chat as PendingAdminChat | null) ?? null);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const run = async (action: string, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(action);
    setNote(null);
    const data = await adminAction(action);
    setBusy(null);
    if (data.url) {
      window.open(String(data.url), "_blank", "noopener,noreferrer");
      setNote({
        ok: true,
        text: "Telegram opened. Press Start there, then press Refresh status here. The link works once, for 15 minutes.",
      });
      return;
    }
    setNote({ ok: Boolean(data.ok), text: String(data.message || data.error || "Done.") });
    if (data.status) setStatus(data.status as WebhookStatus);
    else await refresh();
  };

  const webhookHealthy = Boolean(status?.webhookRegistered && status?.telegramUrlMatches !== false);

  return (
    <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Badge ok={Boolean(status?.botConfigured)} label={status?.botUsername ? `Bot @${status.botUsername}` : "Bot token configured"} />
        <Badge ok={webhookHealthy} label="Webhook active" />
        <Badge ok={Boolean(adminChatId.trim())} label="Admin chat linked" />
        <button
          type="button"
          onClick={() => void refresh()}
          className="ml-auto text-[11px] text-slate-400 hover:text-white underline"
        >
          Refresh status
        </button>
      </div>

      {note && (
        <p
          role="status"
          className={`p-2.5 rounded-lg text-xs border ${
            note.ok ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200" : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {note.text}
        </p>
      )}

      {status?.lastError && (
        <p className="text-[11px] text-amber-300">Telegram reports a recent delivery error: {status.lastError}</p>
      )}

      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-300">Webhook URL</div>
        <div className="flex flex-wrap items-center gap-2">
          <code className="px-2.5 py-1.5 rounded bg-carbon-900 border border-slate-800 text-[11px] font-mono text-emerald-300 break-all">
            {status?.expectedUrl || "https://payvify.io/api/telegram/webhook"}
          </code>
          <button
            type="button"
            onClick={async () => {
              await navigator.clipboard.writeText(status?.expectedUrl || "");
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-700 text-[11px] text-slate-200 hover:text-white"
          >
            <Copy className="w-3 h-3" />
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={!status?.botConfigured || busy === "telegram_register_webhook"}
            onClick={() =>
              run(
                "telegram_register_webhook",
                status?.webhookRegistered
                  ? undefined
                  : "Register the webhook? Telegram will then deliver every message to this site, and the old way of finding chat ids (getUpdates) stops working. This is what one-click linking needs."
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-500 text-slate-950 text-xs font-bold hover:bg-emerald-400 disabled:opacity-50"
          >
            {busy === "telegram_register_webhook" && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            {status?.webhookRegistered ? "Verify / Re-register webhook" : "Register webhook"}
          </button>
          {status?.webhookRegistered && (
            <button
              type="button"
              disabled={busy === "telegram_remove_webhook"}
              onClick={() =>
                run(
                  "telegram_remove_webhook",
                  "Remove the webhook? One-click linking stops working until it is registered again. Notifications to chats already linked keep working."
                )
              }
              className="px-3.5 py-1.5 rounded-lg border border-slate-700 text-xs text-slate-300 hover:text-white"
            >
              Remove webhook
            </button>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <div className="text-xs font-semibold text-slate-300">Admin alert chat</div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!webhookHealthy || busy === "telegram_admin_link"}
            onClick={() => run("telegram_admin_link")}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-sky-200 text-xs font-semibold disabled:opacity-50"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            Connect my Telegram as the admin chat
          </button>
          {!webhookHealthy && (
            <span className="text-[11px] text-slate-500">Register the webhook first.</span>
          )}
        </div>
        {pending && pending.chatId !== adminChatId.trim() && (
          <div className="p-3 rounded-lg bg-carbon-900 border border-amber-500/40 flex flex-wrap items-center gap-2 text-xs text-amber-100">
            <span>
              Chat {pending.username ? `@${pending.username}` : pending.chatId} pressed Start for platform alerts.
            </span>
            <button
              type="button"
              onClick={() => {
                onUseChat(pending.chatId);
                setNote({
                  ok: true,
                  text: "Chat id filled in below. Enter your PIN or 2FA code at the bottom of the page and save to activate it.",
                });
              }}
              className="px-3 py-1 rounded-lg bg-amber-500 text-slate-950 font-bold"
            >
              Use this chat
            </button>
          </div>
        )}
      </div>

      <div className="border-t border-slate-800 pt-3">
        <button
          type="button"
          onClick={() => setGuideOpen((v) => !v)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300 hover:text-white"
        >
          <ChevronDown className={`w-3.5 h-3.5 transition-transform ${guideOpen ? "rotate-180" : ""}`} />
          Telegram bot setup guide
        </button>
        {guideOpen && (
          <ol className="mt-3 space-y-3 text-xs text-slate-300 leading-relaxed list-decimal list-inside">
            <li>
              <span className="font-semibold text-white">Create the bot.</span> In Telegram, open @BotFather, send /newbot,
              choose a name and a username ending in &quot;bot&quot;. BotFather replies with a token. Paste it in
              TELEGRAM_BOT_TOKEN below and save with your PIN or 2FA code. Treat the token like a password.
            </li>
            <li>
              <span className="font-semibold text-white">Register the webhook.</span> Press Register webhook above. Telegram
              then sends every message for the bot to this site, signed with a secret only this site knows. Merchants can
              then connect their Telegram with one click from their dashboard.
            </li>
            <li>
              <span className="font-semibold text-white">Connect the admin chat.</span> Press Connect my Telegram as the admin
              chat, press Start in Telegram, come back and press Use this chat, then save at the bottom of the page. Without
              the webhook, send /start to the bot and enter your numeric chat id in TELEGRAM_ADMIN_CHAT_ID by hand.
            </li>
            <li>
              <span className="font-semibold text-white">Test it.</span> Press Send Test Telegram Message. Then choose which
              alerts you want with the switches below.
            </li>
          </ol>
        )}
      </div>
    </div>
  );
}
