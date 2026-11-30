"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { useAdminStepUp } from "@/components/AdminStepUpDialog";

/**
 * Shared plumbing for the super admin's merchant actions: one step-up prompt
 * for the whole page (so the master PIN or 2FA code is asked once and reused
 * for five minutes), one place for the result messages, and a refresh of the
 * server-rendered data after a change.
 */

export type AdminActionEndpoint =
  /** POST /api/admin/merchants/[userId] {action, ...}. */
  | { kind: "merchant"; userId: string }
  /** PATCH /api/admin/merchants (verify or ban from the control center table). */
  | { kind: "moderation" }
  /** /api/admin/fees: PATCH sets direct settlement, POST adjusts a fee balance. */
  | { kind: "fees"; method: "PATCH" | "POST" }
  /** POST /api/admin/audit {invoice_id}: sends an invoice's webhook again. */
  | { kind: "webhook_retry" };

export interface AdminActionResult {
  ok: boolean;
  status: number;
  data: Record<string, unknown>;
  error: string | null;
  /** The step-up prompt was closed without confirming. */
  cancelled: boolean;
}

export type NoticeTone = "success" | "error" | "info";

interface AdminActionApi {
  send: (endpoint: AdminActionEndpoint, body: Record<string, unknown>) => Promise<AdminActionResult>;
  notify: (tone: NoticeTone, text: string) => void;
  refresh: () => void;
}

const AdminActionContext = createContext<AdminActionApi | null>(null);

export function useAdminActions(): AdminActionApi {
  const ctx = useContext(AdminActionContext);
  if (!ctx) throw new Error("useAdminActions must be used inside <AdminActionProvider>.");
  return ctx;
}

function requestFor(
  endpoint: AdminActionEndpoint,
  body: Record<string, unknown>
): { url: string; method: string; stepUp: boolean } {
  switch (endpoint.kind) {
    case "merchant":
      return {
        url: `/api/admin/merchants/${encodeURIComponent(endpoint.userId)}`,
        method: "POST",
        // Writing an internal note is the one action without step-up.
        stepUp: body.action !== "add_note",
      };
    case "moderation":
      return { url: "/api/admin/merchants", method: "PATCH", stepUp: true };
    case "fees":
      return { url: "/api/admin/fees", method: endpoint.method, stepUp: true };
    case "webhook_retry":
      return { url: "/api/admin/audit", method: "POST", stepUp: false };
  }
}

const TONE_STYLES: Record<NoticeTone, string> = {
  success: "bg-emerald-950/95 border-emerald-500/50 text-emerald-100",
  error: "bg-rose-950/95 border-rose-500/50 text-rose-100",
  info: "bg-carbon-850 border-slate-600 text-slate-100",
};

export function AdminActionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { stepUpFetch, stepUpDialog } = useAdminStepUp();
  const [notice, setNotice] = useState<{ id: number; tone: NoticeTone; text: string } | null>(null);

  const notify = useCallback((tone: NoticeTone, text: string) => {
    setNotice({ id: Date.now(), tone, text });
  }, []);

  // Confirmations fade after a while; errors stay until dismissed.
  useEffect(() => {
    if (!notice || notice.tone === "error") return;
    const timer = window.setTimeout(() => setNotice((n) => (n && n.id === notice.id ? null : n)), 9000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const send = useCallback(
    async (endpoint: AdminActionEndpoint, body: Record<string, unknown>): Promise<AdminActionResult> => {
      const { url, method, stepUp } = requestFor(endpoint, body);
      const init: RequestInit = {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        cache: "no-store",
      };
      try {
        const res = stepUp ? await stepUpFetch(url, init) : await fetch(url, init);
        const data = ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown>;
        const error = res.ok
          ? null
          : typeof data.error === "string" && data.error
            ? data.error
            : `The request failed (HTTP ${res.status}).`;
        return { ok: res.ok, status: res.status, data, error, cancelled: !res.ok && error === "Cancelled." };
      } catch {
        return {
          ok: false,
          status: 0,
          data: {},
          error: "Network error: the result is unknown. Reload the page to see the current state.",
          cancelled: false,
        };
      }
    },
    [stepUpFetch]
  );

  const refresh = useCallback(() => router.refresh(), [router]);
  const api = useMemo(() => ({ send, notify, refresh }), [send, notify, refresh]);

  const Icon = notice?.tone === "success" ? CheckCircle2 : notice?.tone === "error" ? AlertTriangle : Info;

  return (
    <AdminActionContext.Provider value={api}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-6 sm:w-[26rem] z-[90] pointer-events-none"
      >
        {notice && (
          <div
            className={`pointer-events-auto flex items-start gap-2.5 p-4 rounded-xl border text-xs leading-relaxed shadow-2xl ${TONE_STYLES[notice.tone]}`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="flex-1 min-w-0 break-words">{notice.text}</p>
            <button
              type="button"
              onClick={() => setNotice(null)}
              aria-label="Dismiss message"
              className="p-1 -m-1 rounded-md text-current opacity-80 hover:opacity-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {stepUpDialog}
    </AdminActionContext.Provider>
  );
}
