"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ChevronDown, Compass, X } from "lucide-react";
import { TOUR_PAGES, type TourArea } from "@/lib/tour-content";
import { useSettingsText } from "./SettingsTextProvider";

/**
 * Spotlight guided tour for the dashboard and the admin (pages and texts in
 * lib/tour-content.ts). It dims the page except the section being explained,
 * scrolls to it and shows a card with the explanation and Back / Next /
 * Close. After the last section of a page it offers the next page, closing,
 * or "Don't show again" (kept in this browser and on the account).
 *
 * Keyboard: Escape closes, the arrow keys move, focus stays in the card.
 * Visitors who prefer reduced motion get no smooth scrolling.
 */

export const TOUR_ACTIVATE_EVENT = "payvify:tour-activate";
const resumeKey = (area: TourArea) => `payvify_tour_resume:${area}`;
const seenKey = (area: TourArea) => `payvify_tour_seen:${area}`;
const dismissKey = (area: TourArea) => `payvify_tour_dismissed:${area}`;

interface Rect {
  top: number;
  left: number;
  width: number;
  height: number;
}

const CARD_WIDTH = 380;
const PAD = 8;

export function GuidedTour({ area, initiallyDismissed }: { area: TourArea; initiallyDismissed: boolean }) {
  // The texts quote super admin values as settings tokens ({{fee_percent}}):
  // shown with the current values, never as raw tokens.
  const { tDeep } = useSettingsText();
  const pages = useMemo(() => tDeep(TOUR_PAGES[area]), [area, tDeep]);
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [active, setActive] = useState(false);
  const [pageIndex, setPageIndex] = useState(0);
  const [sectionIndex, setSectionIndex] = useState(0);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [endPrompt, setEndPrompt] = useState(false);
  const [rect, setRect] = useState<Rect | null>(null);
  const [cardHeight, setCardHeight] = useState(220);
  const [dismissed, setDismissed] = useState(initiallyDismissed);
  const [dontShow, setDontShow] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const targetRef = useRef<Element | null>(null);

  const page = pages[pageIndex];
  const nextPage = pages[pageIndex + 1];

  /** The page matching the current address, for "start on this page". */
  const currentPageIndex = useMemo(() => {
    const tab = searchParams.get("tab");
    const exact = pages.findIndex((p) => p.path === pathname && (!p.tab || p.tab === tab));
    if (exact >= 0) return exact;
    const byPath = pages.findIndex((p) => p.path === pathname);
    return byPath >= 0 ? byPath : 0;
  }, [pages, pathname, searchParams]);

  const persistDismissed = useCallback(
    (value: boolean) => {
      setDismissed(value);
      try {
        if (value) localStorage.setItem(dismissKey(area), "1");
        else localStorage.removeItem(dismissKey(area));
      } catch {
        // Private browsing: the account setting below still applies.
      }
      fetch("/api/user/tour", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ area, dismissed: value }),
      }).catch(() => undefined);
    },
    [area]
  );

  const close = useCallback(() => {
    if (dontShow) persistDismissed(true);
    setActive(false);
    setEndPrompt(false);
    setRect(null);
  }, [dontShow, persistDismissed]);

  /** Opens a page of the tour, navigating to it first when it lives elsewhere. */
  const goToPage = useCallback(
    (index: number) => {
      const target = pages[index];
      if (!target) return;
      const href = target.path + (target.tab ? `?tab=${target.tab}` : "");
      if (target.path !== pathname) {
        try {
          sessionStorage.setItem(resumeKey(area), JSON.stringify({ page: index }));
        } catch {
          // Without storage the tour simply does not resume after navigating.
        }
        setActive(false);
        router.push(href);
        return;
      }
      if (target.activate) {
        window.dispatchEvent(new CustomEvent(TOUR_ACTIVATE_EVENT, { detail: { area, ...target.activate } }));
        if (target.tab && searchParams.get("tab") !== target.tab) {
          window.history.replaceState(null, "", href);
        }
      }
      setPageIndex(index);
      setSectionIndex(0);
      setDirection(1);
      setEndPrompt(false);
      setActive(true);
    },
    [area, pages, pathname, router, searchParams]
  );

  useEffect(() => setMounted(true), []);

  // Resume after navigating to another page of the tour; otherwise open once
  // per browser session until the user chooses "Don't show again".
  useEffect(() => {
    let resume: { page: number } | null = null;
    try {
      const raw = sessionStorage.getItem(resumeKey(area));
      if (raw) {
        resume = JSON.parse(raw);
        sessionStorage.removeItem(resumeKey(area));
      }
    } catch {
      resume = null;
    }
    if (resume && pages[resume.page]?.path === pathname) {
      const t = setTimeout(() => goToPage(resume!.page), 350);
      return () => clearTimeout(t);
    }
    // Opens by itself only on a page the tour covers. Elsewhere (a payment's
    // detail page, a merchant profile) it would navigate away from what the
    // visitor opened; the button still offers the tour from any page.
    if (!pages.some((p) => p.path === pathname)) return undefined;
    let locallyDismissed = false;
    let seen = false;
    try {
      locallyDismissed = localStorage.getItem(dismissKey(area)) === "1";
      seen = sessionStorage.getItem(seenKey(area)) === "1";
      if (!seen) sessionStorage.setItem(seenKey(area), "1");
    } catch {
      seen = true;
    }
    if (!dismissed && !locallyDismissed && !seen) {
      const t = setTimeout(() => goToPage(currentPageIndex), 1200);
      return () => clearTimeout(t);
    }
    return undefined;
    // Runs once per page load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Finds the current section on the page (waiting briefly for a tab that is
  // switching), skipping sections that are not on the screen.
  useEffect(() => {
    if (!active || endPrompt || !page) return;
    let cancelled = false;
    let tries = 0;
    const find = () => {
      if (cancelled) return;
      const section = page.sections[sectionIndex];
      if (!section) {
        if (direction === 1) setEndPrompt(true);
        else setSectionIndex(0);
        return;
      }
      const el = document.querySelector(section.target);
      const visible = el && (el as HTMLElement).offsetParent !== null && el.getBoundingClientRect().height > 0;
      if (visible) {
        targetRef.current = el;
        const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
        return;
      }
      if (tries++ < 10) {
        setTimeout(find, 120);
        return;
      }
      const next = sectionIndex + direction;
      if (next < 0) {
        setDirection(1);
        setSectionIndex(0);
      } else if (next >= page.sections.length) {
        setEndPrompt(true);
      } else {
        setSectionIndex(next);
      }
    };
    targetRef.current = null;
    setRect(null);
    find();
    return () => {
      cancelled = true;
    };
  }, [active, endPrompt, page, sectionIndex, direction]);

  // Follows the section while the page scrolls or resizes.
  useEffect(() => {
    if (!active) return;
    let frame = 0;
    const track = () => {
      const el = targetRef.current;
      if (el && !endPrompt) {
        const r = el.getBoundingClientRect();
        setRect((prev) =>
          prev && prev.top === r.top && prev.left === r.left && prev.width === r.width && prev.height === r.height
            ? prev
            : { top: r.top, left: r.left, width: r.width, height: r.height }
        );
      }
      frame = requestAnimationFrame(track);
    };
    frame = requestAnimationFrame(track);
    return () => cancelAnimationFrame(frame);
  }, [active, endPrompt]);

  useEffect(() => {
    if (cardRef.current) setCardHeight(cardRef.current.offsetHeight);
  });

  const next = useCallback(() => {
    if (endPrompt) return;
    setDirection(1);
    if (sectionIndex + 1 >= page.sections.length) setEndPrompt(true);
    else setSectionIndex(sectionIndex + 1);
  }, [endPrompt, page, sectionIndex]);

  const back = useCallback(() => {
    if (endPrompt) {
      setEndPrompt(false);
      setDirection(-1);
      setSectionIndex(page.sections.length - 1);
      return;
    }
    if (sectionIndex > 0) {
      setDirection(-1);
      setSectionIndex(sectionIndex - 1);
    }
  }, [endPrompt, page, sectionIndex]);

  // Keyboard: Escape, arrows, and focus kept inside the card.
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "ArrowRight" && !endPrompt) {
        e.preventDefault();
        next();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        back();
      } else if (e.key === "Tab" && cardRef.current) {
        const items = Array.from(
          cardRef.current.querySelectorAll<HTMLElement>("button, input, [href], [tabindex]:not([tabindex='-1'])")
        ).filter((n) => !n.hasAttribute("disabled"));
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, endPrompt, next, back, close]);

  // The primary action takes the focus on every step.
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => cardRef.current?.querySelector<HTMLElement>("[data-tour-primary]")?.focus(), 30);
    return () => clearTimeout(t);
  }, [active, pageIndex, sectionIndex, endPrompt]);

  const section = page?.sections[sectionIndex];
  const vw = typeof window === "undefined" ? 1200 : window.innerWidth;
  const vh = typeof window === "undefined" ? 800 : window.innerHeight;
  const cardWidth = Math.min(CARD_WIDTH, vw - 24);
  let cardStyle: React.CSSProperties = { left: (vw - cardWidth) / 2, top: Math.max(12, (vh - cardHeight) / 2) };
  if (rect && !endPrompt) {
    const left = Math.min(Math.max(12, rect.left), vw - cardWidth - 12);
    if (rect.top + rect.height + PAD + cardHeight + 16 < vh) cardStyle = { left, top: rect.top + rect.height + PAD + 10 };
    else if (rect.top - PAD - cardHeight - 16 > 0) cardStyle = { left, top: rect.top - PAD - cardHeight - 10 };
    else cardStyle = { left, top: Math.max(12, vh - cardHeight - 16) };
  }

  const overlay =
    active && mounted
      ? createPortal(
          <>
            <div className="fixed inset-0 z-[90]" aria-hidden="true" onClick={(e) => e.preventDefault()} />
            {rect && !endPrompt ? (
              <div
                aria-hidden="true"
                className="fixed z-[91] rounded-xl pointer-events-none"
                style={{
                  top: rect.top - PAD,
                  left: rect.left - PAD,
                  width: rect.width + PAD * 2,
                  height: rect.height + PAD * 2,
                  boxShadow: "0 0 0 200vmax rgba(2, 6, 12, 0.74)",
                  outline: "2px solid rgba(52, 211, 153, 0.85)",
                }}
              />
            ) : (
              <div aria-hidden="true" className="fixed inset-0 z-[91] pointer-events-none bg-[rgba(2,6,12,0.74)]" />
            )}
            <div
              ref={cardRef}
              role="dialog"
              aria-modal="true"
              aria-labelledby="tour-card-title"
              aria-describedby="tour-card-body"
              className="fixed z-[92] p-5 rounded-2xl bg-carbon-900 border border-emerald-500/40 shadow-2xl space-y-3"
              style={{ ...cardStyle, width: cardWidth }}
            >
              <div className="flex items-center justify-between gap-3">
                <p className="text-[11px] font-mono text-emerald-300" aria-live="polite">
                  Page {pageIndex + 1} of {pages.length}
                  {!endPrompt && section ? ` · Section ${sectionIndex + 1} of ${page.sections.length}` : ""}
                </p>
                <button
                  type="button"
                  onClick={close}
                  aria-label="Close the guide"
                  className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-carbon-800"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {endPrompt ? (
                <>
                  <h2 id="tour-card-title" className="text-base font-bold text-white">
                    {page.name}: done
                  </h2>
                  <p id="tour-card-body" className="text-sm text-slate-300 leading-relaxed">
                    You have completed the walkthrough for {page.name}.
                    {nextPage
                      ? ` Would you like to continue to the next page (${nextPage.name}) or close the guide?`
                      : " That was the last page of the guide."}
                  </p>
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dontShow}
                      onChange={(e) => setDontShow(e.target.checked)}
                      className="w-4 h-4 accent-emerald-500"
                    />
                    Don&apos;t show the guide automatically again
                  </label>
                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={close}
                      className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-carbon-800 border border-slate-700 text-white"
                    >
                      Close guide
                    </button>
                    {nextPage ? (
                      <button
                        type="button"
                        data-tour-primary
                        onClick={() => {
                          if (dontShow) persistDismissed(true);
                          goToPage(pageIndex + 1);
                        }}
                        className="px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                      >
                        Continue to {nextPage.name}
                      </button>
                    ) : (
                      <button
                        type="button"
                        data-tour-primary
                        onClick={() => {
                          persistDismissed(true);
                          setDontShow(false);
                          setActive(false);
                          setEndPrompt(false);
                        }}
                        className="px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                      >
                        Finish complete platform tour
                      </button>
                    )}
                  </div>
                </>
              ) : section ? (
                <>
                  <p className="text-[11px] uppercase tracking-wider text-slate-500">{page.name}</p>
                  <h2 id="tour-card-title" className="text-base font-bold text-white">
                    {section.title}
                  </h2>
                  <p id="tour-card-body" className="text-sm text-slate-300 leading-relaxed">
                    {section.body}
                  </p>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={back}
                      disabled={sectionIndex === 0}
                      className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-carbon-800 border border-slate-700 text-white disabled:opacity-40"
                    >
                      Back
                    </button>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={close}
                        className="px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-300 hover:text-white"
                      >
                        Close
                      </button>
                      <button
                        type="button"
                        data-tour-primary
                        onClick={next}
                        className="px-3.5 py-2 rounded-lg text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                      >
                        Next
                      </button>
                    </div>
                  </div>
                </>
              ) : null}
            </div>
          </>,
          document.body
        )
      : null;

  return (
    <div className="relative inline-block">
      <button
        type="button"
        onClick={() => setMenuOpen((v) => !v)}
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-carbon-950 hover:bg-carbon-800 border border-slate-800 hover:border-emerald-500/40 text-slate-200"
      >
        <Compass className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
        Platform guide
        <ChevronDown className="w-3 h-3 text-slate-500" aria-hidden="true" />
      </button>
      {menuOpen && (
        <div
          role="menu"
          className="absolute right-0 mt-2 w-64 p-1.5 rounded-xl bg-carbon-900 border border-slate-700 shadow-xl z-50"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              goToPage(currentPageIndex);
            }}
            className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-carbon-800"
          >
            Start on this page
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              goToPage(0);
            }}
            className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-carbon-800"
          >
            Start from the beginning
          </button>
          {dismissed && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                persistDismissed(false);
              }}
              className="w-full text-left px-3 py-2 rounded-lg text-xs text-slate-200 hover:bg-carbon-800"
            >
              Show the guide automatically again
            </button>
          )}
        </div>
      )}
      {overlay}
    </div>
  );
}
