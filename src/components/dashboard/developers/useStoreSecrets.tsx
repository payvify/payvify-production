"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Eye, Loader2, RefreshCw } from "lucide-react";
import { ModalDialog } from "./ModalDialog";
import { OneTimeCodeField } from "./OneTimeCodeField";
import { errorText, sendJson } from "./client-api";

/**
 * Showing and rotating a store's API key and webhook secret, behind a
 * confirmation dialog (and a fresh one-time code on accounts with two-factor
 * authentication). Calls PUT /api/merchant/stores; the server enforces the
 * code, the rate limit (10 per hour) and writes the account activity.
 *
 * A shown value stays on screen for two minutes, then it is hidden again.
 */

export type StoreSecretKind = "api_key" | "webhook_secret";

interface SecretRequest {
  mode: "reveal" | "rotate";
  secret: StoreSecretKind | "both";
}

export interface RevealedSecrets {
  api_key?: string;
  webhook_secret?: string;
}

const HIDE_AFTER_MS = 2 * 60_000;

function subjectOf(secret: SecretRequest["secret"]): string {
  return secret === "api_key" ? "API key" : secret === "webhook_secret" ? "webhook secret" : "API key and webhook secret";
}

export function useStoreSecrets(params: {
  storeId: string;
  storeName: string;
  /** Whether the server will ask for a one-time code (2FA on, or a Super Admin account). */
  requiresCode: boolean;
}) {
  const { storeId, storeName, requiresCode } = params;
  const router = useRouter();
  const [request, setRequest] = useState<SecretRequest | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [revealed, setRevealed] = useState<RevealedSecrets>({});
  const [notice, setNotice] = useState<string | null>(null);

  // Shown secrets do not stay on an unattended screen.
  useEffect(() => {
    if (!revealed.api_key && !revealed.webhook_secret) return;
    const timer = setTimeout(() => setRevealed({}), HIDE_AFTER_MS);
    return () => clearTimeout(timer);
  }, [revealed]);

  const open = useCallback((mode: SecretRequest["mode"], secret: SecretRequest["secret"]) => {
    setRequest({ mode, secret });
    setCode("");
    setError(null);
  }, []);

  const close = useCallback(() => {
    if (!busy) setRequest(null);
  }, [busy]);

  const hide = useCallback((secret?: StoreSecretKind) => {
    setRevealed((prev) => {
      if (!secret) return {};
      const next = { ...prev };
      delete next[secret];
      return next;
    });
  }, []);

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!request) return;
    if (requiresCode && code.length !== 6) {
      setError("Enter the 6-digit code from your Telegram chat. Use Send code if you have none.");
      return;
    }
    setBusy(true);
    setError(null);
    const body: Record<string, unknown> =
      request.mode === "reveal"
        ? { store_id: storeId, action: "reveal_secrets", secret: request.secret }
        : {
            store_id: storeId,
            action: request.secret === "api_key" ? "rotate_api_key" : "rotate_webhook_secret",
          };
    if (code) body.otp_code = code;
    const res = await sendJson("/api/merchant/stores", "PUT", body);
    setBusy(false);
    if (!res.ok) {
      setError(
        errorText(res, request.mode === "reveal" ? "The value could not be shown" : "Nothing was rotated")
      );
      return;
    }
    const next: RevealedSecrets = {};
    if (typeof res.data.api_key === "string") next.api_key = res.data.api_key;
    if (typeof res.data.webhook_secret === "string") next.webhook_secret = res.data.webhook_secret;
    setRevealed((prev) => ({ ...prev, ...next }));
    const done = request;
    setRequest(null);
    setCode("");
    if (done.mode === "rotate") {
      setNotice(
        done.secret === "api_key"
          ? "New API key created. The previous key no longer works: paste this one into your server or plugin now."
          : "New webhook secret created. Webhooks are signed with it from now on: paste it into your server or plugin now."
      );
      router.refresh();
    } else {
      setNotice(null);
    }
  };

  const subject = request ? subjectOf(request.secret) : "";
  const rotating = request?.mode === "rotate";

  const dialog = (
    <ModalDialog
      open={Boolean(request)}
      onClose={close}
      busy={busy}
      tone={rotating ? "danger" : "default"}
      title={rotating ? `Rotate the ${subject} of ${storeName}?` : `Show the ${subject} of ${storeName}?`}
      description={
        request ? (
          rotating ? (
            request.secret === "api_key" ? (
              <>
                <p>
                  A new key is created and the current key <strong className="text-rose-200">stops working immediately</strong>.
                  Every plugin or server that uses it fails to create invoices until you paste the new key.
                </p>
                <p>The new key is shown once here. You can show it again later.</p>
              </>
            ) : (
              <>
                <p>
                  Webhooks are signed with a new secret from now on, and the current secret{" "}
                  <strong className="text-rose-200">stops working immediately</strong>: your server rejects every webhook
                  until you paste the new one.
                </p>
                <p>The new secret is shown once here. You can show it again later.</p>
              </>
            )
          ) : (
            <>
              <p>
                {request.secret === "webhook_secret"
                  ? "Anyone with this secret can sign webhooks that look like they come from Payvify."
                  : request.secret === "api_key"
                    ? "Anyone with this key can create invoices for this store through the API."
                    : "Anyone with the key can create invoices for this store, and anyone with the secret can sign webhooks that look like they come from Payvify."}{" "}
                Show it only on a device you trust and keep it on your server.
              </p>
              <p>It is hidden again after 2 minutes. Showing it is recorded in your account activity.</p>
            </>
          )
        ) : null
      }
    >
      <form onSubmit={confirm} className="space-y-4">
        {requiresCode ? (
          <OneTimeCodeField id={`secret-code-${storeId}`} value={code} onChange={setCode} disabled={busy} />
        ) : (
          <p className="text-xs text-slate-400 leading-relaxed">
            Two-factor authentication is off, so no code is needed.{" "}
            <Link href="/dashboard/security" className="text-emerald-300 font-semibold hover:underline">
              Turn it on
            </Link>{" "}
            to require one here and when payout wallets change.
          </p>
        )}
        {error && (
          <p role="alert" className="p-3 rounded-xl border text-xs bg-rose-950/40 border-rose-500/40 text-rose-200">
            {error}
          </p>
        )}
        <div className="flex flex-wrap justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={close}
            disabled={busy}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-carbon-800 border border-slate-700 text-slate-200 hover:text-white disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || (requiresCode && code.length !== 6)}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 ${
              rotating
                ? "bg-rose-500 text-white hover:bg-rose-400 focus-visible:outline-rose-300"
                : "bg-emerald-500 text-slate-950 hover:bg-emerald-400 focus-visible:outline-emerald-400"
            }`}
          >
            {busy ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
            ) : rotating ? (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            ) : (
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {rotating
              ? request?.secret === "api_key"
                ? "Rotate key"
                : "Rotate secret"
              : request?.secret === "api_key"
                ? "Show key"
                : request?.secret === "webhook_secret"
                  ? "Show secret"
                  : "Show both"}
          </button>
        </div>
      </form>
    </ModalDialog>
  );

  return {
    revealed,
    hide,
    notice,
    clearNotice: () => setNotice(null),
    openReveal: (secret: SecretRequest["secret"]) => open("reveal", secret),
    openRotate: (secret: StoreSecretKind) => open("rotate", secret),
    dialog,
  };
}
