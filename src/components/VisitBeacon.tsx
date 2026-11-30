"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";

const COLLECT_URL = "/api/analytics/collect";
const CAMPAIGN_KEYS = ["utm_source", "utm_medium", "utm_campaign"] as const;

/**
 * Counts page views for the visit statistics in the admin, without cookies or
 * any browser storage. Each view is sent once the browser is idle, so the
 * request never competes with loading the page.
 */
export function VisitBeacon() {
  const pathname = usePathname();
  const lastPath = useRef<string | null>(null);

  useEffect(() => {
    // The ref also absorbs the second effect run of React's development mode.
    if (!pathname || lastPath.current === pathname) return;
    const isLanding = lastPath.current === null;
    lastPath.current = pathname;
    if (navigator.webdriver || /^\/(?:admin|api)(?:\/|$)/i.test(pathname)) return;

    const payload: Record<string, string | number | boolean> = {
      path: pathname.slice(0, 1024),
      width: window.screen.width,
      touch: navigator.maxTouchPoints > 1,
    };
    // In-app navigation keeps the referrer the page was opened with, so only
    // the first view of a page load can have come from another site.
    if (isLanding && document.referrer) {
      payload.referrer = document.referrer.slice(0, 2048);
    }
    const params = new URLSearchParams(window.location.search);
    for (const key of CAMPAIGN_KEYS) {
      const value = params.get(key);
      if (value) payload[key] = value.slice(0, 200);
    }
    const body = JSON.stringify(payload);

    const send = () => {
      try {
        if (typeof navigator.sendBeacon === "function" && navigator.sendBeacon(COLLECT_URL, body)) {
          return;
        }
      } catch {
        // Falls through to fetch.
      }
      fetch(COLLECT_URL, { method: "POST", body, keepalive: true, credentials: "omit" }).catch(
        () => undefined
      );
    };
    const whenIdle = () => {
      if (typeof window.requestIdleCallback === "function") {
        window.requestIdleCallback(send, { timeout: 5000 });
      } else {
        setTimeout(send, 1500);
      }
    };
    // The browser can be idle between fetches while a page is still loading,
    // so a first view also waits for the load event.
    const schedule = () => {
      if (document.readyState === "complete") whenIdle();
      else window.addEventListener("load", whenIdle, { once: true });
    };
    // A prerendered page has not been seen yet; it counts once it is shown.
    if ((document as Document & { prerendering?: boolean }).prerendering) {
      document.addEventListener("prerenderingchange", schedule, { once: true });
    } else {
      schedule();
    }
  }, [pathname]);

  return null;
}
