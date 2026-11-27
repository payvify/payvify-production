"use client";

import { useEffect } from "react";

/**
 * Captures ?ref=CODE on any public route, records a privacy-preserving hashed click
 * via POST /api/affiliates/track, and sets the 30-day PAYVIFY_REF attribution cookie
 * without touching NEXT_LOCALE or blocking page rendering.
 */
export function AffiliateRefCapture() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const rawRef = params.get("ref");
    if (!rawRef) return;

    const clean = rawRef
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    if (clean.length < 5 || clean.length > 16) return;

    const dedupKey = `pvf_ref_tracked_${clean}`;
    try {
      if (sessionStorage.getItem(dedupKey) === "1") return;
      sessionStorage.setItem(dedupKey, "1");
    } catch {
      // Ignore storage restrictions
    }

    fetch("/api/affiliates/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: clean,
        path: window.location.pathname || "/",
      }),
    }).catch(() => {
      // Non-blocking attribution capture
    });
  }, []);

  return null;
}
