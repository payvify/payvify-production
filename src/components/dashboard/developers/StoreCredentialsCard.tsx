"use client";

import React, { useState } from "react";
import Link from "next/link";
import { EyeOff, Eye, KeyRound, RefreshCw, Store } from "lucide-react";
import { useStoreSecrets, type StoreSecretKind } from "./useStoreSecrets";
import { CopyValueButton } from "./CopyValueButton";
import { CallbackUrlEditor } from "./CallbackUrlEditor";
import { TestWebhookButton } from "./TestWebhookButton";
import { formatAge, formatUtcDate, formatUtcDateTime } from "./format";

export interface DeveloperStoreView {
  id: string;
  name: string;
  /** "pvf_live_" and the first characters of the key, as stored for display. */
  apiKeyPrefix: string;
  callbackUrl: string | null;
  createdAt: string;
}

export interface LastDeliveryView {
  success: boolean;
  httpStatus: number | null;
  createdAt: string;
}

const BUTTON =
  "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400";

function SecretRow({
  label,
  hint,
  masked,
  maskedSpoken,
  value,
  revealLabel,
  onReveal,
  onHide,
  onRotate,
  rotateLabel,
}: {
  label: string;
  hint: string;
  masked: string;
  /** What a screen reader says instead of the masked text. */
  maskedSpoken: string;
  value: string | undefined;
  revealLabel: string;
  onReveal: () => void;
  onHide: () => void;
  onRotate: () => void;
  rotateLabel: string;
}) {
  return (
    <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-slate-200">{label}</p>
          <p className="text-[11px] text-slate-500">{hint}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {value ? (
            <>
              <CopyValueButton value={value} />
              <button type="button" onClick={onHide} className={`${BUTTON} bg-carbon-800 border-slate-700 text-slate-200 hover:text-white`}>
                <EyeOff className="w-3.5 h-3.5" aria-hidden="true" />
                Hide
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onReveal}
              className={`${BUTTON} bg-carbon-800 border-slate-700 text-emerald-300 hover:bg-carbon-700`}
            >
              <Eye className="w-3.5 h-3.5" aria-hidden="true" />
              {revealLabel}
            </button>
          )}
          <button
            type="button"
            onClick={onRotate}
            className={`${BUTTON} bg-carbon-800 border-slate-700 text-slate-300 hover:bg-rose-950/50 hover:text-rose-100 hover:border-rose-500/40`}
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            {rotateLabel}
          </button>
        </div>
      </div>
      <code className={`block text-xs font-mono break-all select-all ${value ? "text-emerald-200" : "text-slate-400"}`}>
        {value ? (
          value
        ) : (
          <>
            <span aria-hidden="true">{masked}</span>
            <span className="sr-only">{maskedSpoken}</span>
          </>
        )}
      </code>
      {value && <p className="text-[11px] text-amber-200/90">Shown for 2 minutes. Copy it into your server or plugin settings.</p>}
    </div>
  );
}

/**
 * One store on /dashboard/developers: its ids, API key and webhook secret
 * (show, copy, rotate), webhook URL and the test webhook.
 */
export function StoreCredentialsCard({
  store,
  requiresCode,
  lastDelivery,
  nowMs,
  withTour = false,
}: {
  store: DeveloperStoreView;
  requiresCode: boolean;
  lastDelivery: LastDeliveryView | null;
  /** The server's time when the page was made, so the page renders the same on both sides. */
  nowMs: number;
  withTour?: boolean;
}) {
  const secrets = useStoreSecrets({ storeId: store.id, storeName: store.name, requiresCode });
  const [callbackUrl, setCallbackUrl] = useState<string | null>(store.callbackUrl);
  const headingId = `store-heading-${store.id}`;
  const shownPrefix = secrets.revealed.api_key ? `${secrets.revealed.api_key.slice(0, 14)}...` : store.apiKeyPrefix;

  const rotate = (secret: StoreSecretKind) => {
    secrets.clearNotice();
    secrets.openRotate(secret);
  };

  return (
    <section
      id={`store-${store.id}`}
      aria-labelledby={headingId}
      className="p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5 scroll-mt-24"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-800">
        <div className="flex items-start gap-2.5 min-w-0">
          <Store className="w-5 h-5 text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h3 id={headingId} className="text-base font-bold text-white break-words">
              {store.name}
            </h3>
            <p className="text-xs text-slate-400">
              Created {formatUtcDate(store.createdAt) || "on an unknown date"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="text-[11px] text-slate-500">Store ID (merchant_id)</span>
          <code className="text-xs font-mono text-slate-200 break-all">{store.id}</code>
          <CopyValueButton value={store.id} label="Copy ID" />
        </div>
      </div>

      <div className="space-y-3" data-tour={withTour ? "dev-page-keys" : undefined}>
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4 text-emerald-400" aria-hidden="true" />
          <h4 className="text-sm font-bold text-white">API key and webhook secret</h4>
        </div>
        <SecretRow
          label="API key (X-Payvify-Key header)"
          hint="Your server sends it to create invoices. Never put it in a web page or app."
          masked={shownPrefix}
          maskedSpoken={`Hidden. The key starts with ${shownPrefix.replace(/\.+$/, "")}.`}
          value={secrets.revealed.api_key}
          revealLabel="Reveal key"
          onReveal={() => secrets.openReveal("api_key")}
          onHide={() => secrets.hide("api_key")}
          onRotate={() => rotate("api_key")}
          rotateLabel="Rotate key"
        />
        <SecretRow
          label="Webhook secret (whsec_)"
          hint="Your server uses it to check the X-Payvify-Signature of each webhook."
          masked="whsec_••••••••••••••••••••••••"
          maskedSpoken="Hidden."
          value={secrets.revealed.webhook_secret}
          revealLabel="Reveal webhook secret"
          onReveal={() => secrets.openReveal("webhook_secret")}
          onHide={() => secrets.hide("webhook_secret")}
          onRotate={() => rotate("webhook_secret")}
          rotateLabel="Rotate secret"
        />
        <p role="status" aria-live="polite" className={secrets.notice ? "p-3 rounded-xl border text-xs bg-amber-950/40 border-amber-500/40 text-amber-100" : "sr-only"}>
          {secrets.notice ?? ""}
        </p>
      </div>

      <div className="space-y-4 pt-4 border-t border-slate-800" data-tour={withTour ? "dev-page-callback" : undefined}>
        <CallbackUrlEditor storeId={store.id} initialUrl={store.callbackUrl} onSaved={setCallbackUrl} />
        <TestWebhookButton
          storeId={store.id}
          savedCallbackUrl={callbackUrl}
          tourId={withTour ? "dev-page-test-webhook" : undefined}
        />
        <p className="text-xs text-slate-400">
          {lastDelivery ? (
            <>
              Last delivery to this store:{" "}
              <span className={lastDelivery.success ? "text-emerald-300" : "text-rose-300"}>
                {lastDelivery.success ? "delivered" : "failed"}
                {lastDelivery.httpStatus ? ` (HTTP ${lastDelivery.httpStatus})` : " (no response)"}
              </span>
              , <time dateTime={lastDelivery.createdAt}>{formatUtcDateTime(lastDelivery.createdAt)}</time> (
              {formatAge(lastDelivery.createdAt, nowMs)}).{" "}
            </>
          ) : (
            "No webhook has been delivered for this store yet. "
          )}
          <Link
            href={`/dashboard/webhooks?store=${encodeURIComponent(store.id)}`}
            className="text-emerald-300 font-semibold hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
          >
            See its deliveries
          </Link>
        </p>
      </div>

      {secrets.dialog}
    </section>
  );
}
