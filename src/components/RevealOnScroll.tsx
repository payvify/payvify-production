"use client";

import React, { useEffect, useRef, useState } from "react";

interface RevealOnScrollProps {
  children: React.ReactNode;
  className?: string;
  delayMs?: number;
  as?: "div" | "section" | "article";
}

/**
 * Lightweight IntersectionObserver scroll-reveal wrapper.
 * - Renders visible (opacity: 1) in SSR so LCP and no-JS crawlers are never delayed.
 * - Strictly skips motion when prefers-reduced-motion: reduce is active or when the
 *   element is already inside the initial viewport (CLS = 0, zero LCP penalty).
 */
export function RevealOnScroll({
  children,
  className = "",
  delayMs = 0,
  as: Tag = "div",
}: RevealOnScrollProps) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [revealState, setRevealState] = useState<"idle" | "pending" | "visible">(
    "idle"
  );

  useEffect(() => {
    const node = ref.current;
    if (!node || typeof window === "undefined") return;

    const allowsMotion = window.matchMedia(
      "(prefers-reduced-motion: no-preference)"
    ).matches;
    if (!allowsMotion || typeof IntersectionObserver === "undefined") {
      setRevealState("visible");
      return;
    }

    const rect = node.getBoundingClientRect();
    // Keep elements already visible in the initial viewport untouched for zero LCP impact
    if (rect.top <= window.innerHeight * 0.92) {
      setRevealState("visible");
      return;
    }

    setRevealState("pending");

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setRevealState("visible");
            observer.disconnect();
            break;
          }
        }
      },
      {
        threshold: 0.1,
        rootMargin: "0px 0px -32px 0px",
      }
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  const style =
    delayMs > 0
      ? ({ "--reveal-delay": `${delayMs}ms` } as React.CSSProperties)
      : undefined;

  return (
    <Tag
      ref={ref as React.RefObject<HTMLDivElement>}
      data-reveal={revealState === "idle" ? undefined : revealState}
      style={style}
      className={`reveal-on-scroll ${className}`.trim()}
    >
      {children}
    </Tag>
  );
}
