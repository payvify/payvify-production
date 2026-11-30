"use client";

import React, { useEffect, useRef } from "react";
import { useCookieConsent } from "./CookieConsentProvider";
import { useSettingsText } from "./SettingsTextProvider";

interface AdSlotClientProps {
  slotKey: string;
  htmlCode: string;
  requiresConsent?: boolean;
  trackImpression?: boolean;
  className?: string;
}

const ALLOWED_ELEMENTS = [
  "div",
  "span",
  "p",
  "strong",
  "b",
  "em",
  "i",
  "a",
  "img",
  "ul",
  "li",
  "br",
];

const ALLOWED_ATTRIBUTES = [
  "class",
  "style",
  "href",
  "target",
  "rel",
  "src",
  "alt",
  "width",
  "height",
];

let domPurifyPromise: Promise<typeof import("dompurify").default> | undefined;

function loadDOMPurify() {
  domPurifyPromise ??= import("dompurify").then(
    (mod) => mod.default ?? (mod as unknown as typeof import("dompurify").default)
  );
  return domPurifyPromise;
}

async function safeSetSanitizedHtml(el: HTMLElement, html: string) {
  if ("setHTML" in Element.prototype) {
    (
      el as unknown as {
        setHTML: (
          input: string,
          opts: { sanitizer: { elements: string[]; attributes: string[] } }
        ) => void;
      }
    ).setHTML(html, {
      sanitizer: {
        elements: ALLOWED_ELEMENTS,
        attributes: ALLOWED_ATTRIBUTES,
      },
    });
  } else {
    const DOMPurify = await loadDOMPurify();
    el.innerHTML = DOMPurify.sanitize(html, {
      ALLOWED_TAGS: [...ALLOWED_ELEMENTS, "#text"],
      ALLOWED_ATTR: ALLOWED_ATTRIBUTES,
      ALLOW_ARIA_ATTR: false,
      ALLOW_DATA_ATTR: false,
      KEEP_CONTENT: false,
    });
  }
}

export function AdSlotClient({
  slotKey,
  htmlCode,
  requiresConsent = false,
  trackImpression = true,
  className = "",
}: AdSlotClientProps) {
  const { consent } = useCookieConsent();
  const { t } = useSettingsText();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const trackedRef = useRef(false);

  // Settings tokens in the slot's HTML ({{fee_percent}}, {{coin_count}}, ...)
  // become the values set in the super admin. AdSlotBanner already replaces
  // them on the server; this covers slots passed in directly (the checkout's
  // verifying slot, the admin preview).
  const html = t(htmlCode);
  const isAllowedToRender = !requiresConsent || consent.analytics_ads === true;
  const requiresSandboxedIframe = /<(iframe|script)\b/i.test(html);

  useEffect(() => {
    if (!isAllowedToRender) return;
    if (trackImpression && !trackedRef.current) {
      trackedRef.current = true;
      fetch("/api/ads/impression", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slot_key: slotKey }),
      }).catch(() => {});
    }
  }, [slotKey, trackImpression, isAllowedToRender]);

  useEffect(() => {
    if (!isAllowedToRender) return;
    if (!requiresSandboxedIframe && containerRef.current) {
      safeSetSanitizedHtml(containerRef.current, html).catch(() => {});
    }
  }, [html, requiresSandboxedIframe, isAllowedToRender]);

  if (!isAllowedToRender || !html.trim()) {
    return null;
  }

  if (requiresSandboxedIframe) {
    const srcDoc = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden;font-family:system-ui,sans-serif;}</style></head><body>${html}</body></html>`;
    return (
      <div className={`w-full overflow-hidden ${className}`}>
        <iframe
          title={`Sponsored slot ${slotKey}`}
          srcDoc={srcDoc}
          sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer"
          className="w-full border-0 min-h-[84px] rounded-xl bg-carbon-900/60"
        />
      </div>
    );
  }

  return <div ref={containerRef} className={`w-full ${className}`} />;
}
