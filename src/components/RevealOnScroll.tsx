import React from "react";

interface RevealOnScrollProps {
  children: React.ReactNode;
  className?: string;
  /** Starts the fade a little later in the scroll, to stagger neighbours. */
  delayMs?: number;
  as?: "div" | "section" | "article";
}

/**
 * Fades content in as it scrolls into view with a CSS scroll-driven animation
 * (animation-timeline: view(), see .reveal-on-scroll in globals.css).
 *
 * No JavaScript runs: nothing to hydrate, no observers and no layout reads, so
 * the page's main thread stays free. The fade completes within the first
 * ~140px an element travels into the viewport, so anything visible when the
 * page opens is shown at full opacity. Browsers without scroll-driven
 * animations, and visitors who prefer reduced motion, see the content as is.
 */
export function RevealOnScroll({
  children,
  className = "",
  delayMs = 0,
  as: Tag = "div",
}: RevealOnScrollProps) {
  const style =
    delayMs > 0
      ? ({ "--reveal-start": `${Math.min(96, Math.round(delayMs / 2))}px` } as React.CSSProperties)
      : undefined;

  return (
    <Tag style={style} className={`reveal-on-scroll ${className}`.trim()}>
      {children}
    </Tag>
  );
}
