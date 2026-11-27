"use client";

import React, { useEffect, useRef } from "react";
import { ListTree } from "lucide-react";

export interface GuideTocItem {
  id: string;
  label: string;
  indent?: boolean;
}

export function GuideTocScrollspy({
  items,
  heading = "Playbook Contents",
}: {
  items: GuideTocItem[];
  heading?: string;
}) {
  const navRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof window === "undefined") return;

    const links = Array.from(nav.querySelectorAll<HTMLAnchorElement>("a[href^='#']"));
    if (links.length === 0) return;

    const supportsNativeScrollGroup =
      typeof CSS !== "undefined" &&
      typeof CSS.supports === "function" &&
      CSS.supports("scroll-target-group: auto");

    if (supportsNativeScrollGroup) {
      const syncNativeAria = () => {
        const activeLink = nav.querySelector("a:target-current");
        for (const link of links) {
          link.setAttribute(
            "aria-current",
            link === activeLink ? "true" : "false"
          );
        }
      };
      syncNativeAria();
      document.addEventListener("scrollend", syncNativeAria, { passive: true });
      return () => document.removeEventListener("scrollend", syncNativeAria);
    }

    // Fallback: IntersectionObserver for browsers without scroll-target-group
    const targetElements = items
      .map((it) => document.getElementById(it.id))
      .filter((el): el is HTMLElement => Boolean(el));

    if (targetElements.length === 0 || typeof IntersectionObserver === "undefined") {
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            const activeId = entry.target.getAttribute("id");
            for (const link of links) {
              const isMatch = link.getAttribute("href") === `#${activeId}`;
              link.classList.toggle("target-current", isMatch);
              link.setAttribute("aria-current", isMatch ? "true" : "false");
            }
          }
        }
      },
      {
        rootMargin: "-20% 0px -65% 0px",
        threshold: 0,
      }
    );

    for (const section of targetElements) {
      observer.observe(section);
    }

    return () => observer.disconnect();
  }, [items]);

  return (
    <nav
      ref={navRef}
      aria-label="Guide Table of Contents"
      className="guide-toc-nav p-5 rounded-2xl surface-card space-y-3"
    >
      <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-white">
        <ListTree className="w-4 h-4 text-emerald-400" aria-hidden="true" />
        <span>{heading}</span>
      </div>
      <ul className="space-y-1 text-xs">
        {items.map((item) => (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              className={`block py-1.5 px-2.5 rounded-r-lg border-l-2 border-transparent text-slate-400 hover:text-emerald-300 transition-colors leading-snug ${
                item.indent ? "ml-2 text-[11px]" : ""
              }`}
            >
              {item.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
