"use client";

import React, { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, ShieldCheck, ShieldOff } from "lucide-react";
import { ModalDialog } from "../developers/ModalDialog";
import { OneTimeCodeField } from "../developers/OneTimeCodeField";
import { errorText, sendJson } from "../developers/client-api";

const FIELD =
  "px-3 py-2 rounded-lg bg-carbon-950 border border-slate-700 text-sm font-mono text-white placeholder:text-slate-600 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-400";
const PRIMARY =
  "inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400";
const SECONDARY =
  "inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold bg-carbon-800 border border-slate-700 text-slate-100 hover:bg-carbon-700 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400";

const CHAT_ID = /^-?\d{4,20}$/;

type Note = { ok: boolean; text: string } | null;

function NoteLine({ note }: { note: Note }) {
  return (
    <p
      role="status"
      aria-live="polite"
      className={
        note
          ? `p-3 rounded-xl border text-xs ${
              note.ok
                ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
                : "bg-rose-950/40 border-rose-500/40 text-rose-200"
            }`
          : "sr-only"
      }
    >
      {note?.text ?? ""}
    </p>
  );
}

/**
 * Two-factor authentication: turn it on (code sent to Telegram, then
 * confirmed), send the codes to another chat, or turn it off with a code from
 * the current chat. Uses the actions of POST /api/merchant/security.
 */
export function TwoFactorCard({
  twoFaEnabled,
  isSuperAdmin,
  telegramLinked,
  telegramLabel,
}: {
  twoFaEnabled: boolean;
  isSuperAdmin: boolean;
  telegramLinked: boolean;
  /** "@name" or a masked chat id ("****1234"); "" when no chat is connected. */
  telegramLabel: string;
}) {
  const id = useId();
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<Note>(null);

  // Turning on
  const [otherChat, setOtherChat] = useState(!telegramLinked);
  const [chatId, setChatId] = useState("");
  const [enableSent, setEnableSent] = useState(false);
  const [enableCode, setEnableCode] = useState("");

  // Turning off
  const [disableOpen, setDisableOpen] = useState(false);
  const [disableCode, setDisableCode] = useState("");
  const [disableError, setDisableError] = useState<string | null>(null);

  // Moving the codes to another chat
  const [moveCurrent, setMoveCurrent] = useState("");
  const [moveChat, setMoveChat] = useState("");
  const [moveSent, setMoveSent] = useState(false);
  const [moveCode, setMoveCode] = useState("");

  if (isSuperAdmin) {
    return (
      <section
        aria-labelledby={`${id}-title`}
        className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-3"
        data-tour="security-2fa"
      >
        <h2 id={`${id}-title`} className="text-base font-bold text-white flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          Two-factor authentication
        </h2>
        <p className="p-3 rounded-xl bg-carbon-950 border border-amber-500/35 text-xs text-amber-200 leading-relaxed">
          Super Admin two-factor authentication is managed in the Admin Control Center (Security tab), behind the master
          PIN. It cannot be changed or turned off here.
        </p>
      </section>
    );
  }

  const enableChat = otherChat ? chatId.trim() : "";
  const chatValid = !otherChat || CHAT_ID.test(enableChat);

  const sendEnableCode = async () => {
    if (!chatValid) {
      setNote({ ok: false, text: "A Telegram chat id is a number, such as 123456789." });
      return;
    }
    setBusy("enable-send");
    setNote(null);
    const res = await sendJson("/api/merchant/security", "POST", {
      action: "request_enable_otp",
      telegram_chat_id: enableChat,
    });
    setBusy(null);
    if (!res.ok) {
      setNote({ ok: false, text: errorText(res, "The code could not be sent") });
      return;
    }
    setEnableSent(true);
    setNote({ ok: true, text: String(res.data.message || "A 6-digit code was sent to your Telegram chat.") });
  };

  const confirmEnable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (enableCode.length !== 6) return;
    setBusy("enable-confirm");
    setNote(null);
    const res = await sendJson("/api/merchant/security", "POST", {
      action: "confirm_enable_2fa",
      code: enableCode,
      telegram_chat_id: enableChat,
    });
    setBusy(null);
    if (!res.ok) {
      setNote({ ok: false, text: errorText(res, "Two-factor authentication was not turned on") });
      return;
    }
    setEnableCode("");
    setEnableSent(false);
    setNote({ ok: true, text: "Two-factor authentication is on." });
    router.refresh();
  };

  const confirmDisable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (disableCode.length !== 6) return;
    setBusy("disable");
    setDisableError(null);
    const res = await sendJson("/api/merchant/security", "POST", { action: "disable_2fa", code: disableCode });
    setBusy(null);
    if (!res.ok) {
      setDisableError(errorText(res, "Two-factor authentication is still on"));
      return;
    }
    setDisableOpen(false);
    setDisableCode("");
    setNote({ ok: true, text: "Two-factor authentication is off." });
    router.refresh();
  };

  const sendMoveCode = async () => {
    if (moveCurrent.length !== 6) {
      setNote({ ok: false, text: "First enter a code from your current chat (Send code)." });
      return;
    }
    if (!CHAT_ID.test(moveChat.trim())) {
      setNote({ ok: false, text: "A Telegram chat id is a number, such as 123456789." });
      return;
    }
    setBusy("move-send");
    setNote(null);
    const res = await sendJson("/api/merchant/security", "POST", {
      action: "request_enable_otp",
      telegram_chat_id: moveChat.trim(),
      current_code: moveCurrent,
    });
    setBusy(null);
    if (!res.ok) {
      setNote({ ok: false, text: errorText(res, "The code could not be sent to the new chat") });
      return;
    }
    setMoveCurrent("");
    setMoveSent(true);
    setNote({ ok: true, text: "A code was sent to the new chat. Enter it below to finish." });
  };

  const confirmMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (moveCode.length !== 6) return;
    setBusy("move-confirm");
    setNote(null);
    const res = await sendJson("/api/merchant/security", "POST", {
      action: "confirm_enable_2fa",
      code: moveCode,
      telegram_chat_id: moveChat.trim(),
    });
    setBusy(null);
    if (!res.ok) {
      setNote({ ok: false, text: errorText(res, "The codes were not moved") });
      return;
    }
    setMoveCode("");
    setMoveSent(false);
    setMoveChat("");
    setNote({ ok: true, text: "Two-factor codes now go to the new chat." });
    router.refresh();
  };

  return (
    <section
      aria-labelledby={`${id}-title`}
      className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
      data-tour="security-2fa"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-800">
        <div className="flex items-start gap-2.5">
          {twoFaEnabled ? (
            <ShieldCheck className="w-5 h-5 text-emerald-400 mt-0.5" aria-hidden="true" />
          ) : (
            <ShieldOff className="w-5 h-5 text-amber-300 mt-0.5" aria-hidden="true" />
          )}
          <div className="space-y-1">
            <h2 id={`${id}-title`} className="text-base font-bold text-white">
              Two-factor authentication
            </h2>
            <p className="text-xs text-slate-400 leading-relaxed max-w-xl">
              With it on, signing in, changing payout wallets, showing or rotating API keys and changing the password need
              a 6-digit code sent to your Telegram chat.
            </p>
          </div>
        </div>
        <span
          className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border ${
            twoFaEnabled
              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
              : "bg-amber-500/15 border-amber-500/40 text-amber-200"
          }`}
        >
          {twoFaEnabled ? "On" : "Off"}
        </span>
      </div>

      <NoteLine note={note} />

      {twoFaEnabled ? (
        <>
          <p className="text-sm text-slate-200">
            Codes go to Telegram {telegramLabel ? <strong className="text-white">{telegramLabel}</strong> : "(chat not shown)"}.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setDisableCode("");
                setDisableError(null);
                setDisableOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold border border-rose-500/45 text-rose-200 hover:bg-rose-950/50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-300"
            >
              <ShieldOff className="w-4 h-4" aria-hidden="true" />
              Turn off two-factor authentication
            </button>
          </div>

          <details className="rounded-xl border border-slate-800 bg-carbon-950 p-4">
            <summary className="cursor-pointer text-xs font-semibold text-slate-200 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded">
              Send the codes to another chat
            </summary>
            <div className="mt-3 space-y-3">
              <p className="text-xs text-slate-400 leading-relaxed">
                First prove you control the current chat, then confirm the new one with a code sent to it. The Telegram
                card below can also move notifications and codes to another chat in one click.
              </p>
              {!moveSent ? (
                <>
                  <OneTimeCodeField
                    id={`${id}-move-current`}
                    value={moveCurrent}
                    onChange={setMoveCurrent}
                    disabled={busy !== null}
                    hint="Step 1: send a code to your current chat and enter it here."
                  />
                  <div className="space-y-1.5">
                    <label htmlFor={`${id}-move-chat`} className="block text-xs font-semibold text-slate-300">
                      New Telegram chat id
                    </label>
                    <input
                      id={`${id}-move-chat`}
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      value={moveChat}
                      onChange={(e) => setMoveChat(e.target.value.replace(/[^\d-]/g, "").slice(0, 21))}
                      placeholder="123456789"
                      className={`${FIELD} w-56`}
                    />
                    <p className="text-[11px] text-slate-500">Open the bot in that chat and press Start first.</p>
                  </div>
                  <button type="button" onClick={sendMoveCode} disabled={busy !== null} className={SECONDARY}>
                    {busy === "move-send" && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                    Step 2: send a code to the new chat
                  </button>
                </>
              ) : (
                <form onSubmit={confirmMove} className="space-y-2">
                  <label htmlFor={`${id}-move-code`} className="block text-xs font-semibold text-slate-300">
                    Code received in the new chat
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <input
                      id={`${id}-move-code`}
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      value={moveCode}
                      onChange={(e) => setMoveCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="6 digits"
                      className={`${FIELD} w-36 tracking-widest`}
                    />
                    <button type="submit" disabled={moveCode.length !== 6 || busy !== null} className={PRIMARY}>
                      {busy === "move-confirm" && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
                      Move the codes
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMoveSent(false);
                        setMoveCode("");
                      }}
                      className={SECONDARY}
                    >
                      Start again
                    </button>
                  </div>
                </form>
              )}
            </div>
          </details>
        </>
      ) : (
        <div className="space-y-4">
          {telegramLinked && !otherChat ? (
            <p className="text-sm text-slate-200">
              Codes will go to your connected Telegram chat <strong className="text-white">{telegramLabel}</strong>.{" "}
              <button
                type="button"
                onClick={() => setOtherChat(true)}
                className="text-xs font-semibold text-emerald-300 hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
              >
                Use another chat
              </button>
            </p>
          ) : (
            <div className="space-y-1.5">
              <label htmlFor={`${id}-chat`} className="block text-xs font-semibold text-slate-300">
                Telegram chat id that receives the codes
              </label>
              <input
                id={`${id}-chat`}
                type="text"
                inputMode="numeric"
                autoComplete="off"
                value={chatId}
                onChange={(e) => setChatId(e.target.value.replace(/[^\d-]/g, "").slice(0, 21))}
                placeholder="123456789"
                aria-describedby={`${id}-chat-hint`}
                className={`${FIELD} w-56`}
              />
              <p id={`${id}-chat-hint`} className="text-[11px] text-slate-500 leading-relaxed">
                {telegramLinked ? (
                  <>
                    Or{" "}
                    <button
                      type="button"
                      onClick={() => setOtherChat(false)}
                      className="font-semibold text-emerald-300 hover:underline"
                    >
                      use your connected chat {telegramLabel}
                    </button>
                    .
                  </>
                ) : (
                  "Easiest: connect Telegram in the card below first, and the codes go to that chat. Otherwise open the bot, press Start and enter your chat id here."
                )}
              </p>
            </div>
          )}

          {!enableSent ? (
            <button type="button" onClick={sendEnableCode} disabled={busy !== null || (otherChat && !chatValid)} className={SECONDARY}>
              {busy === "enable-send" && <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />}
              Step 1: send a code
            </button>
          ) : (
            <form onSubmit={confirmEnable} className="space-y-2">
              <label htmlFor={`${id}-enable-code`} className="block text-xs font-semibold text-slate-300">
                Step 2: code received in Telegram
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id={`${id}-enable-code`}
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  value={enableCode}
                  onChange={(e) => setEnableCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  placeholder="6 digits"
                  className={`${FIELD} w-36 tracking-widest`}
                />
                <button type="submit" disabled={enableCode.length !== 6 || busy !== null} className={PRIMARY}>
                  {busy === "enable-confirm" ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  Turn on two-factor authentication
                </button>
                <button type="button" onClick={sendEnableCode} disabled={busy !== null} className={SECONDARY}>
                  Send a new code
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      <ModalDialog
        open={disableOpen}
        onClose={() => {
          if (busy !== "disable") setDisableOpen(false);
        }}
        busy={busy === "disable"}
        tone="danger"
        title="Turn off two-factor authentication?"
        description={
          <>
            <p>
              Without it, your password and personal access key are enough to sign in, change your payout wallets and show
              your API keys. Anyone who learns them can redirect your payments.
            </p>
            <p>Confirm with a code from your current Telegram chat{telegramLabel ? ` (${telegramLabel})` : ""}.</p>
          </>
        }
      >
        <form onSubmit={confirmDisable} className="space-y-4">
          <OneTimeCodeField id={`${id}-disable-code`} value={disableCode} onChange={setDisableCode} disabled={busy === "disable"} />
          {disableError && (
            <p role="alert" className="p-3 rounded-xl border text-xs bg-rose-950/40 border-rose-500/40 text-rose-200">
              {disableError}
            </p>
          )}
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setDisableOpen(false)} disabled={busy === "disable"} className={SECONDARY}>
              Keep it on
            </button>
            <button
              type="submit"
              disabled={disableCode.length !== 6 || busy === "disable"}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-rose-500 text-white hover:bg-rose-400 disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-300"
            >
              {busy === "disable" ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <ShieldOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              Turn it off
            </button>
          </div>
        </form>
      </ModalDialog>

      <p className="text-[11px] text-slate-500">
        Codes are valid for 5 minutes and work once. They are sent by the Payvify Telegram bot:{" "}
        <a href="#telegram" className="text-emerald-300 hover:underline">
          Telegram settings
        </a>
        .
      </p>
    </section>
  );
}
