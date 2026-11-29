"use client";

import { useCallback, useRef, useState, type ReactNode } from "react";
import { KeyRound, ShieldCheck } from "lucide-react";

/**
 * Step-up for admin actions that move money or weaken a safeguard.
 *
 * stepUpFetch works like fetch. Before the request it asks for the master PIN
 * or a current 2FA code (once: the answer is kept in this page's memory for
 * five minutes, never stored) and sends it in headers. If the server still
 * refuses with STEP_UP_REQUIRED, it asks once more and retries. Cancelling
 * resolves with a 400 response carrying "Cancelled.", which callers already
 * show like any error.
 */

const REUSE_MS = 5 * 60_000;

interface Credentials {
  pin: string;
  code: string;
}

export function useAdminStepUp(): {
  stepUpFetch: (input: string, init?: RequestInit) => Promise<Response>;
  stepUpDialog: ReactNode;
} {
  const cached = useRef<{ creds: Credentials; at: number } | null>(null);
  const [pending, setPending] = useState<{
    message: string;
    resolve: (creds: Credentials | null) => void;
  } | null>(null);
  const [pin, setPin] = useState("");
  const [code, setCode] = useState("");

  const ask = useCallback(
    (message: string) =>
      new Promise<Credentials | null>((resolve) => {
        setPin("");
        setCode("");
        setPending({ message, resolve });
      }),
    []
  );

  const finish = (value: Credentials | null) => {
    pending?.resolve(value);
    setPending(null);
  };

  const stepUpFetch = useCallback(
    async (input: string, init?: RequestInit): Promise<Response> => {
      const send = (creds: Credentials) => {
        const headers = new Headers(init?.headers);
        if (creds.pin) headers.set("x-payvify-step-up-pin", creds.pin);
        if (creds.code) headers.set("x-payvify-step-up-code", creds.code);
        return fetch(input, { ...init, headers });
      };
      const cancelled = () =>
        new Response(JSON.stringify({ error: "Cancelled." }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });

      let creds =
        cached.current && Date.now() - cached.current.at < REUSE_MS ? cached.current.creds : null;
      if (!creds) {
        creds = await ask("Confirm this change with your master PIN or a current 2FA code.");
        if (!creds) return cancelled();
      }
      let res = await send(creds);
      if (res.status === 403) {
        const body = await res.clone().json().catch(() => ({}) as { code?: string; error?: string });
        if ((body as { code?: string }).code === "STEP_UP_REQUIRED") {
          cached.current = null;
          creds = await ask((body as { error?: string }).error || "Verification failed. Try again.");
          if (!creds) return cancelled();
          res = await send(creds);
        }
      }
      if (res.ok) cached.current = { creds, at: Date.now() };
      return res;
    },
    [ask]
  );

  const stepUpDialog = pending ? (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="step-up-title"
      className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!pin.trim() && !code.trim()) return;
          finish({ pin: pin.trim(), code: code.trim() });
        }}
        className="w-full max-w-sm p-6 rounded-2xl bg-carbon-900 border border-slate-700 shadow-2xl space-y-4"
      >
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          <h2 id="step-up-title" className="text-base font-bold text-white">
            Confirm admin action
          </h2>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">{pending.message}</p>
        <label className="block space-y-1">
          <span className="text-[11px] font-semibold text-slate-400">Master PIN</span>
          <input
            type="password"
            autoComplete="off"
            autoFocus
            value={pin}
            onChange={(e) => setPin(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-sm font-mono text-white"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] font-semibold text-slate-400">2FA or recovery code</span>
          <input
            inputMode="numeric"
            autoComplete="one-time-code"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-carbon-950 border border-slate-800 text-sm font-mono text-white"
          />
        </label>
        <p className="text-[11px] text-slate-500">
          One of the two is enough for most changes; replacing a 2FA factor needs both.
        </p>
        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => finish(null)}
            className="px-3.5 py-2 rounded-lg bg-carbon-800 border border-slate-700 text-xs font-semibold text-slate-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!pin.trim() && !code.trim()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold disabled:opacity-50"
          >
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            Confirm
          </button>
        </div>
      </form>
    </div>
  ) : null;

  return { stepUpFetch, stepUpDialog };
}
