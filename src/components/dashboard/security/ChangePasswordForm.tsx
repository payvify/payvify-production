"use client";

import React, { useId, useMemo, useState } from "react";
import { Check, KeyRound, Loader2, X } from "lucide-react";
import {
  PASSWORD_MAX_LENGTH,
  checkNewPassword,
  passwordChecklist,
} from "@/app/api/merchant/account/password-policy";
import { OneTimeCodeField } from "../developers/OneTimeCodeField";
import { errorText, sendJson } from "../developers/client-api";

const FIELD =
  "w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-700 text-sm text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-emerald-400";

/**
 * Change password: POST /api/merchant/account {action: "change_password"}.
 * The rules are checked here as you type and again on the server.
 */
export function ChangePasswordForm({ username, requiresCode }: { username: string; requiresCode: boolean }) {
  const id = useId();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const policy = useMemo(() => checkNewPassword({ password: next, username, currentPassword: current }), [next, username, current]);
  const checklist = useMemo(() => passwordChecklist({ password: next, username, currentPassword: current }), [next, username, current]);
  const mismatch = confirm.length > 0 && confirm !== next;
  const extraProblems = policy.problems.filter(
    (p) => p.rule !== "min_length" && p.rule !== "contains_username" && p.rule !== "same_as_current"
  );
  const canSubmit =
    current.length > 0 && policy.ok && confirm === next && (!requiresCode || code.length === 6) && !busy;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) {
      setMessage({
        ok: false,
        text: mismatch
          ? "The two new passwords are not the same."
          : policy.problems[0]?.message || "Fill in every field.",
      });
      return;
    }
    setBusy(true);
    setMessage(null);
    const body: Record<string, unknown> = {
      action: "change_password",
      current_password: current,
      new_password: next,
    };
    if (code) body.otp_code = code;
    const res = await sendJson("/api/merchant/account", "POST", body);
    setBusy(false);
    if (!res.ok) {
      setMessage({ ok: false, text: errorText(res, "The password was not changed") });
      if (res.data.code === "OTP_INVALID") setCode("");
      return;
    }
    setCurrent("");
    setNext("");
    setConfirm("");
    setCode("");
    setMessage({
      ok: true,
      text:
        typeof res.data.message === "string"
          ? res.data.message
          : "Password changed. Devices that are signed in now stay signed in until their 24-hour session ends.",
    });
  };

  return (
    <form
      onSubmit={submit}
      aria-labelledby={`${id}-title`}
      className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4"
      data-tour="security-password"
      noValidate
    >
      <div className="flex items-start gap-2.5 pb-4 border-b border-slate-800">
        <KeyRound className="w-5 h-5 text-emerald-400 mt-0.5" aria-hidden="true" />
        <div className="space-y-1">
          <h2 id={`${id}-title`} className="text-base font-bold text-white">
            Change password
          </h2>
          <p className="text-xs text-slate-400 leading-relaxed">
            Signing in also needs your personal access key{requiresCode ? " and a two-factor code" : ""}; those do not
            change. Devices that are signed in now stay signed in until their 24-hour session ends.
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-current`} className="block text-xs font-semibold text-slate-300">
          Current password
        </label>
        <input
          id={`${id}-current`}
          type={show ? "text" : "password"}
          autoComplete="current-password"
          maxLength={PASSWORD_MAX_LENGTH}
          value={current}
          onChange={(e) => setCurrent(e.target.value)}
          className={FIELD}
        />
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-new`} className="block text-xs font-semibold text-slate-300">
          New password
        </label>
        <input
          id={`${id}-new`}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          maxLength={PASSWORD_MAX_LENGTH}
          value={next}
          onChange={(e) => setNext(e.target.value)}
          aria-describedby={`${id}-rules`}
          aria-invalid={next.length > 0 && !policy.ok ? "true" : "false"}
          className={FIELD}
        />
        <ul id={`${id}-rules`} className="space-y-1 pt-1" aria-label="Password rules">
          {checklist.map((item) => (
            <li key={item.rule} className={`flex items-center gap-1.5 text-xs ${item.met ? "text-emerald-300" : "text-slate-400"}`}>
              {item.met ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <X className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>{item.label}</span>
              <span className="sr-only">{item.met ? "(met)" : "(not met yet)"}</span>
            </li>
          ))}
          {next.length > 0 &&
            extraProblems.map((p) => (
              <li key={p.rule} className="flex items-center gap-1.5 text-xs text-amber-200">
                <X className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{p.message}</span>
              </li>
            ))}
        </ul>
      </div>

      <div className="space-y-1.5">
        <label htmlFor={`${id}-confirm`} className="block text-xs font-semibold text-slate-300">
          New password again
        </label>
        <input
          id={`${id}-confirm`}
          type={show ? "text" : "password"}
          autoComplete="new-password"
          maxLength={PASSWORD_MAX_LENGTH}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          aria-invalid={mismatch ? "true" : "false"}
          aria-describedby={`${id}-confirm-note`}
          className={FIELD}
        />
        <p id={`${id}-confirm-note`} className={`text-xs ${mismatch ? "text-rose-300" : "sr-only"}`}>
          {mismatch ? "The two new passwords are not the same." : ""}
        </p>
      </div>

      <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
        <input
          type="checkbox"
          checked={show}
          onChange={(e) => setShow(e.target.checked)}
          className="w-4 h-4 accent-emerald-500"
        />
        Show passwords
      </label>

      {requiresCode && (
        <OneTimeCodeField
          id={`${id}-code`}
          value={code}
          onChange={setCode}
          disabled={busy}
          hint="Your account uses two-factor authentication. Send a code to your Telegram chat and enter it to confirm the change."
        />
      )}

      <p
        role="status"
        aria-live="polite"
        className={
          message
            ? `p-3 rounded-xl border text-xs ${
                message.ok
                  ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
                  : "bg-rose-950/40 border-rose-500/40 text-rose-200"
              }`
            : "sr-only"
        }
      >
        {message?.text ?? ""}
      </p>

      <button
        type="submit"
        disabled={busy}
        aria-disabled={!canSubmit}
        className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 ${
          canSubmit ? "" : "opacity-70"
        }`}
      >
        {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <KeyRound className="w-4 h-4" aria-hidden="true" />}
        Change password
      </button>
    </form>
  );
}
