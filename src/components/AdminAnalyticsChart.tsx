"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import type { AnalyticsDay } from "@/lib/analytics";

// Checked as a pair against the card surface (#0A0F18) with the data-viz
// palette validator: both inside the dark lightness band, colour-blind
// separation well above the target, and more than 3:1 contrast.
const VIEWS_COLOR = "#10b981";
const VISITORS_COLOR = "#0ea5e9";
const SURFACE = "#0A0F18";
const GRID = "#1E293B";
const BASELINE = "#334155";
const CROSSHAIR = "#64748b";
const TICK_TEXT = "#94a3b8";
const LABEL_TEXT = "#e2e8f0";

const HEIGHT = 260;
const MARGIN = { top: 14, right: 56, bottom: 28, left: 46 };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function formatCount(value: number): string {
  return value.toLocaleString("en-US");
}

/** "Nov 30", or "Mon, Nov 30". Computed from the date string, so server and browser agree. */
export function formatDayLabel(day: string, withWeekday = false): string {
  const [year, month, date] = day.split("-").map(Number);
  const label = `${MONTHS[month - 1] ?? ""} ${date}`;
  if (!withWeekday) return label;
  return `${WEEKDAYS[new Date(Date.UTC(year, month - 1, date)).getUTCDay()]}, ${label}`;
}

/** Axis ticks on round whole numbers, about four intervals, from zero. */
function niceScale(peak: number): { ticks: number[]; top: number } {
  if (peak <= 0) return { ticks: [0], top: 1 };
  const rough = peak / 4;
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(
    1,
    Math.ceil([1, 2, 2.5, 5, 10].map((m) => m * magnitude).find((s) => s >= rough) ?? rough)
  );
  const top = step * Math.ceil(peak / step);
  const ticks: number[] = [];
  for (let value = 0; value <= top; value += step) ticks.push(value);
  return { ticks, top };
}

function formatTick(value: number, top: number): string {
  if (top < 10_000) return formatCount(value);
  if (value >= 1_000_000) return `${+(value / 1_000_000).toFixed(1)}M`;
  return `${+(value / 1000).toFixed(1)}K`;
}

export function AdminAnalyticsChart({ daily }: { daily: AnalyticsDay[] }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [active, setActive] = useState<number | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry?.contentRect.width ?? 0);
      if (next > 0) setWidth(next);
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const n = daily.length;
  // A newly loaded range can be shorter than the day that was selected.
  const current = active !== null && active < n ? active : null;

  const plotWidth = Math.max(60, width - MARGIN.left - MARGIN.right);
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const baseY = MARGIN.top + plotHeight;
  const peak = daily.reduce((max, d) => Math.max(max, d.views, d.visitors), 0);
  const scale = niceScale(peak);
  const xAt = (i: number) => MARGIN.left + (n > 1 ? (i * plotWidth) / (n - 1) : plotWidth / 2);
  const yAt = (value: number) => baseY - (value / scale.top) * plotHeight;

  const linePath = (pick: (d: AnalyticsDay) => number) =>
    daily
      .map((d, i) => `${i === 0 ? "M" : "L"}${xAt(i).toFixed(1)} ${yAt(pick(d)).toFixed(1)}`)
      .join(" ");
  const viewsLine = linePath((d) => d.views);
  const visitorsLine = linePath((d) => d.visitors);
  const viewsArea =
    n > 1 ? `${viewsLine} L${xAt(n - 1).toFixed(1)} ${baseY} L${xAt(0).toFixed(1)} ${baseY} Z` : "";

  // Labels about 64px apart, counted back from today so today is always labelled.
  const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotWidth / 64))));
  const xLabels = daily
    .map((d, i) => ({ i, day: d.day }))
    .filter(({ i }) => (n - 1 - i) % every === 0);

  const last = n > 0 ? daily[n - 1] : null;
  const endViewsY = last ? yAt(last.views) : 0;
  const endVisitorsY = last ? yAt(last.visitors) : 0;
  // End labels only where they do not collide; otherwise the legend, the
  // tooltip and the table carry the values.
  const showEndLabels = Boolean(last) && peak > 0 && Math.abs(endViewsY - endVisitorsY) >= 14;

  const busiest = daily.reduce<AnalyticsDay | null>(
    (best, d) => (!best || d.views > best.views ? d : best),
    null
  );
  const totalViews = daily.reduce((sum, d) => sum + d.views, 0);
  const summary =
    n === 0 || peak === 0
      ? "No page views were recorded in this range."
      : `From ${formatDayLabel(daily[0].day)} to ${formatDayLabel(daily[n - 1].day)}: ${formatCount(totalViews)} page views. Busiest day: ${formatDayLabel(busiest!.day)}, with ${formatCount(busiest!.views)} page views.`;

  const describe = (index: number) => {
    const d = daily[index];
    return `${formatDayLabel(d.day, true)}: ${formatCount(d.views)} page views, ${formatCount(d.visitors)} visitors.`;
  };

  const select = (index: number | null, announce = false) => {
    setActive(index);
    if (announce && index !== null) setAnnouncement(describe(index));
  };

  const indexAtPointer = (event: React.PointerEvent<SVGRectElement>): number => {
    const svg = event.currentTarget.ownerSVGElement;
    if (!svg || n <= 1) return 0;
    const box = svg.getBoundingClientRect();
    const x = ((event.clientX - box.left) / (box.width || 1)) * width;
    const index = Math.round(((x - MARGIN.left) / plotWidth) * (n - 1));
    return Math.min(n - 1, Math.max(0, index));
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (n === 0) return;
    let next: number;
    if (event.key === "ArrowRight") next = current === null ? n - 1 : Math.min(n - 1, current + 1);
    else if (event.key === "ArrowLeft") next = current === null ? n - 1 : Math.max(0, current - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = n - 1;
    else if (event.key === "Escape") {
      select(null);
      return;
    } else return;
    event.preventDefault();
    select(next, true);
  };

  const tooltipDay = current !== null ? daily[current] : null;
  const tooltipOnLeft = current !== null && xAt(current) > width * 0.6;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300">
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ backgroundColor: VIEWS_COLOR }} />
          Page views
        </span>
        <span className="inline-flex items-center gap-2">
          <span aria-hidden="true" className="h-0.5 w-4 rounded-full" style={{ backgroundColor: VISITORS_COLOR }} />
          Unique visitors
        </span>
      </div>

      <div
        ref={frameRef}
        tabIndex={0}
        role="group"
        aria-label="Daily page views and visitors. Use the left and right arrow keys to read each day."
        onKeyDown={onKeyDown}
        // Keyboard focus starts on today. A click or tap focuses the frame
        // after it has picked its day, which the updater leaves in place.
        onFocus={() => setActive((prev) => prev ?? (n > 0 ? n - 1 : null))}
        onBlur={() => select(null)}
        className="relative rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-emerald-500"
      >
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          role="img"
          aria-labelledby={`${titleId} ${descId}`}
          className="block max-w-full select-none"
        >
          <title id={titleId}>Daily page views and unique visitors</title>
          <desc id={descId}>{summary}</desc>

          {scale.ticks.map((tick) => {
            const y = Math.round(yAt(tick)) + 0.5;
            return (
              <g key={tick}>
                <line
                  x1={MARGIN.left}
                  x2={MARGIN.left + plotWidth}
                  y1={y}
                  y2={y}
                  stroke={tick === 0 ? BASELINE : GRID}
                  strokeWidth={1}
                  shapeRendering="crispEdges"
                />
                <text
                  x={MARGIN.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize={11}
                  fill={TICK_TEXT}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {formatTick(tick, scale.top)}
                </text>
              </g>
            );
          })}

          {xLabels.map(({ i, day }) => (
            <text
              key={day}
              x={xAt(i)}
              y={HEIGHT - 8}
              textAnchor="middle"
              fontSize={11}
              fill={TICK_TEXT}
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {formatDayLabel(day)}
            </text>
          ))}

          {peak > 0 && (
            <>
              <path d={viewsArea} fill={VIEWS_COLOR} fillOpacity={0.1} />
              <path
                d={viewsLine}
                fill="none"
                stroke={VIEWS_COLOR}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              <path
                d={visitorsLine}
                fill="none"
                stroke={VISITORS_COLOR}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </>
          )}

          {current !== null && tooltipDay && (
            <line
              x1={xAt(current)}
              x2={xAt(current)}
              y1={MARGIN.top}
              y2={baseY}
              stroke={CROSSHAIR}
              strokeWidth={1}
            />
          )}

          {peak > 0 &&
            (current !== null && tooltipDay
              ? [
                  { value: tooltipDay.views, color: VIEWS_COLOR },
                  { value: tooltipDay.visitors, color: VISITORS_COLOR },
                ].map((dot) => (
                  <circle
                    key={dot.color}
                    cx={xAt(current)}
                    cy={yAt(dot.value)}
                    r={4}
                    fill={dot.color}
                    stroke={SURFACE}
                    strokeWidth={2}
                  />
                ))
              : last && (
                  <>
                    <circle cx={xAt(n - 1)} cy={endViewsY} r={4} fill={VIEWS_COLOR} stroke={SURFACE} strokeWidth={2} />
                    <circle
                      cx={xAt(n - 1)}
                      cy={endVisitorsY}
                      r={4}
                      fill={VISITORS_COLOR}
                      stroke={SURFACE}
                      strokeWidth={2}
                    />
                    {showEndLabels && (
                      <>
                        <text x={xAt(n - 1) + 9} y={endViewsY + 4} fontSize={11} fill={LABEL_TEXT}>
                          {formatCount(last.views)}
                        </text>
                        <text x={xAt(n - 1) + 9} y={endVisitorsY + 4} fontSize={11} fill={LABEL_TEXT}>
                          {formatCount(last.visitors)}
                        </text>
                      </>
                    )}
                  </>
                ))}

          {peak === 0 && (
            <text x={MARGIN.left + plotWidth / 2} y={MARGIN.top + plotHeight / 2} textAnchor="middle" fontSize={12} fill={TICK_TEXT}>
              No page views recorded in this range yet.
            </text>
          )}

          {/* The hit area spans the whole plot: the crosshair finds the day, so nobody has to aim at a 2px line. */}
          <rect
            x={MARGIN.left - 8}
            y={MARGIN.top}
            width={plotWidth + 16}
            height={plotHeight}
            fill="transparent"
            style={{ touchAction: "pan-y" }}
            onPointerMove={(event) => select(indexAtPointer(event))}
            onPointerDown={(event) => select(indexAtPointer(event))}
            // A finger leaves as soon as it lifts; a tapped day stays shown
            // until the reader taps elsewhere (which blurs the frame).
            onPointerLeave={(event) => {
              if (event.pointerType !== "touch") select(null);
            }}
          />
        </svg>

        {tooltipDay && current !== null && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-10 min-w-[9.5rem] rounded-xl border border-slate-700 bg-carbon-850/95 px-3 py-2 shadow-lg shadow-black/40"
            style={{
              top: MARGIN.top,
              ...(tooltipOnLeft
                ? { right: Math.max(0, width - xAt(current) + 12) }
                : { left: xAt(current) + 12 }),
            }}
          >
            <div className="text-[11px] text-slate-400">{formatDayLabel(tooltipDay.day, true)}</div>
            <div className="mt-1 flex items-center gap-2 text-xs">
              <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: VIEWS_COLOR }} />
              <span className="font-bold text-white tabular-nums">{formatCount(tooltipDay.views)}</span>
              <span className="text-slate-400">page views</span>
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-xs">
              <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: VISITORS_COLOR }} />
              <span className="font-bold text-white tabular-nums">{formatCount(tooltipDay.visitors)}</span>
              <span className="text-slate-400">visitors</span>
            </div>
          </div>
        )}
        <p aria-live="polite" className="sr-only">
          {announcement}
        </p>
      </div>

      <details className="group">
        <summary className="cursor-pointer select-none text-xs font-semibold text-slate-300 hover:text-white">
          Daily figures as a table
        </summary>
        <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-slate-800">
          <table className="w-full text-xs">
            <caption className="sr-only">Page views and unique visitors per day (UTC), newest first</caption>
            <thead className="sticky top-0 bg-carbon-850 text-slate-400">
              <tr>
                <th scope="col" className="px-3 py-2 text-left font-semibold">Day</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Page views</th>
                <th scope="col" className="px-3 py-2 text-right font-semibold">Visitors</th>
              </tr>
            </thead>
            <tbody>
              {[...daily].reverse().map((d) => (
                <tr key={d.day} className="border-t border-slate-800/70">
                  <th scope="row" className="px-3 py-1.5 text-left font-medium text-slate-200">
                    {formatDayLabel(d.day, true)}
                  </th>
                  <td className="px-3 py-1.5 text-right tabular-nums text-slate-200">{formatCount(d.views)}</td>
                  <td className="px-3 py-1.5 text-right tabular-nums text-slate-200">{formatCount(d.visitors)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}
