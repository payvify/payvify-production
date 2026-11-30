"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  CircleCheck,
  CircleX,
  ClipboardCopy,
  HeartPulse,
  Info,
  Loader2,
  RefreshCw,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import type {
  SystemCheckCategoryReport,
  SystemCheckReport,
  SystemCheckResult,
  SystemCheckStatus,
} from "@/lib/system-check";

/**
 * The super admin "System check" tab: runs the read-only checks of
 * GET /api/admin/system-check when the tab is first opened, and again on
 * "Run again". Takes no props; the tab mounts it on its first visit.
 */

const ENDPOINT = "/api/admin/system-check";

const STATUS_STYLES: Record<
  SystemCheckStatus,
  { label: string; pill: string; icon: LucideIcon; fix: string }
> = {
  ok: {
    label: "OK",
    pill: "bg-emerald-500/15 text-emerald-300 border-emerald-500/35",
    icon: CircleCheck,
    fix: "text-slate-300",
  },
  warn: {
    label: "Warning",
    pill: "bg-amber-500/15 text-amber-200 border-amber-500/40",
    icon: TriangleAlert,
    fix: "text-amber-200",
  },
  fail: {
    label: "Failed",
    pill: "bg-rose-500/15 text-rose-200 border-rose-500/45",
    icon: CircleX,
    fix: "text-rose-200",
  },
  info: {
    label: "Info",
    pill: "bg-slate-500/15 text-slate-300 border-slate-600/70",
    icon: Info,
    fix: "text-slate-300",
  },
};

const OVERALL_STYLES: Record<
  SystemCheckReport["overall"],
  { title: string; box: string; icon: LucideIcon; iconClass: string }
> = {
  ok: {
    title: "Everything checked is working",
    box: "bg-emerald-950/30 border-emerald-500/35",
    icon: CircleCheck,
    iconClass: "text-emerald-400",
  },
  warn: {
    title: "Some checks need attention",
    box: "bg-amber-950/30 border-amber-500/40",
    icon: TriangleAlert,
    iconClass: "text-amber-400",
  },
  fail: {
    title: "Some checks failed",
    box: "bg-rose-950/35 border-rose-500/45",
    icon: CircleX,
    iconClass: "text-rose-400",
  },
};

const COUNT_TILES: Array<{ status: SystemCheckStatus; label: string; value: string }> = [
  { status: "fail", label: "Failed", value: "text-rose-300" },
  { status: "warn", label: "Warnings", value: "text-amber-300" },
  { status: "ok", label: "OK", value: "text-emerald-300" },
  { status: "info", label: "For information", value: "text-slate-200" },
];

function formatMs(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0 ms";
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function relativeTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return `${seconds} s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.floor(hours / 24)} days ago`;
}

function countsSummary(counts: Record<SystemCheckStatus, number>): string {
  const parts: string[] = [];
  if (counts.fail) parts.push(`${counts.fail} failed`);
  if (counts.warn) parts.push(`${counts.warn} ${counts.warn === 1 ? "warning" : "warnings"}`);
  if (counts.ok) parts.push(`${counts.ok} ok`);
  if (counts.info) parts.push(`${counts.info} info`);
  return parts.join(", ");
}

function isReport(value: unknown): value is SystemCheckReport {
  if (!value || typeof value !== "object") return false;
  const r = value as Partial<SystemCheckReport>;
  return (
    Array.isArray(r.categories) &&
    typeof r.overall === "string" &&
    typeof r.generatedAt === "string" &&
    typeof r.text === "string" &&
    Boolean(r.counts)
  );
}

function finishedAnnouncement(report: SystemCheckReport): string {
  const { fail, warn } = report.counts;
  if (fail === 0 && warn === 0) return `System check finished: all ${report.total} checks passed or are for information.`;
  return `System check finished: ${fail} failed, ${warn} ${warn === 1 ? "warning" : "warnings"}.`;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall back below (an insecure context or a denied permission).
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.top = "0";
    area.style.left = "0";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand("copy");
    document.body.removeChild(area);
    return copied;
  } catch {
    return false;
  }
}

export function AdminSystemCheckClient() {
  const [report, setReport] = useState<SystemCheckReport | null>(null);
  // The first run starts as soon as the tab mounts.
  const [running, setRunning] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const [nowMs, setNowMs] = useState<number | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const run = useCallback(async () => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    setRunning(true);
    setError(null);
    setAnnouncement("Running the system check. This takes up to 25 seconds.");
    try {
      const res = await fetch(ENDPOINT, {
        cache: "no-store",
        headers: { Accept: "application/json" },
        signal: controller.signal,
      });
      const body: unknown = await res.json().catch(() => null);
      if (controller.signal.aborted) return;
      if (!res.ok || !isReport(body)) {
        const serverMessage =
          body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string"
            ? (body as { error: string }).error
            : null;
        const message =
          serverMessage ||
          (res.status === 401 || res.status === 403
            ? "Your admin session has ended. Sign in and unlock the console again."
            : `The system check could not run (HTTP ${res.status}).`);
        setError(message);
        setAnnouncement(message);
        return;
      }
      setReport(body);
      setNowMs(Date.now());
      setAnnouncement(finishedAnnouncement(body));
    } catch {
      if (controller.signal.aborted) return;
      const message = "The system check could not be reached. Check your connection and run it again.";
      setError(message);
      setAnnouncement(message);
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setRunning(false);
      }
    }
  }, []);

  useEffect(() => {
    void run();
    return () => controllerRef.current?.abort();
  }, [run]);

  // Keeps "Last run ... ago" current while the tab stays open.
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  useEffect(
    () => () => {
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    },
    []
  );

  const copy = useCallback(async () => {
    if (!report) return;
    const copied = await copyToClipboard(report.text);
    setCopyState(copied ? "copied" : "failed");
    setAnnouncement(copied ? "Report copied as plain text." : "The report could not be copied.");
    if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => setCopyState("idle"), 2500);
  }, [report]);

  return (
    <SystemCheckReportView
      report={report}
      running={running}
      error={error}
      nowMs={nowMs}
      announcement={announcement}
      copyState={copyState}
      onRun={() => void run()}
      onCopy={() => void copy()}
    />
  );
}

export interface SystemCheckReportViewProps {
  report: SystemCheckReport | null;
  running: boolean;
  error: string | null;
  /** Current time for "Last run ... ago"; null hides the relative time. */
  nowMs: number | null;
  announcement?: string;
  copyState?: "idle" | "copied" | "failed";
  onRun?: () => void;
  onCopy?: () => void;
}

/** The tab's content for a given state; exported so it can be rendered in tests. */
export function SystemCheckReportView({
  report,
  running,
  error,
  nowMs,
  announcement = "",
  copyState = "idle",
  onRun,
  onCopy,
}: SystemCheckReportViewProps) {
  const titleId = useId();
  const descriptionId = useId();
  return (
    <section
      data-tour="admin-system-check"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      className="p-4 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-slate-800">
        <div className="flex items-start gap-3 min-w-0 flex-1 basis-64">
          <HeartPulse className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0">
            <h2 id={titleId} className="text-base font-bold text-white">
              System check
            </h2>
            <p id={descriptionId} className="text-xs text-slate-400 leading-relaxed">
              Read-only checks of the database, the nine networks, prices, gas wallets, background
              jobs, webhooks, invoices, fee balances, notifications and security. Nothing is changed.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-tour="admin-system-check-run"
            onClick={onRun}
            disabled={running}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
          >
            {running ? (
              <Loader2 className="w-3.5 h-3.5 motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {running ? "Running" : "Run again"}
          </button>
          <button
            type="button"
            data-tour="admin-system-check-copy"
            onClick={onCopy}
            disabled={!report}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold border border-slate-700 text-slate-200 hover:text-white hover:border-slate-500 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-300"
          >
            {copyState === "copied" ? (
              <Check className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            ) : (
              <ClipboardCopy className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            {copyState === "copied" ? "Copied" : copyState === "failed" ? "Copy failed" : "Copy report"}
          </button>
        </div>
      </div>

      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      {error && (
        <div role="alert" className="p-4 rounded-xl border text-xs bg-rose-950/40 border-rose-500/40 text-rose-200">
          {error}
          {report ? " The results below are from the previous run." : ""}
        </div>
      )}

      {!report && running && (
        <div className="p-5 rounded-xl border border-slate-800 bg-carbon-950 flex items-start gap-3">
          <Loader2 className="w-5 h-5 text-emerald-400 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
          <div className="space-y-1">
            <p className="text-sm font-semibold text-white">Running the checks</p>
            <p className="text-xs text-slate-400 leading-relaxed">
              Every check runs at the same time and only reads. This takes up to 25 seconds.
            </p>
          </div>
        </div>
      )}

      {!report && !running && !error && (
        <p className="text-xs text-slate-400">No report yet. Choose Run again to start the checks.</p>
      )}

      {report && <ReportSummary report={report} nowMs={nowMs} running={running} />}
      {report && <ReportResults key={report.generatedAt} report={report} running={running} />}
    </section>
  );
}

function StatusPill({ status, className = "" }: { status: SystemCheckStatus; className?: string }) {
  const style = STATUS_STYLES[status] ?? STATUS_STYLES.info;
  const Icon = style.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full border font-mono text-[11px] whitespace-nowrap ${style.pill} ${className}`}
    >
      <Icon className="w-3 h-3" aria-hidden="true" />
      {style.label}
    </span>
  );
}

function ReportSummary({
  report,
  nowMs,
  running,
}: {
  report: SystemCheckReport;
  nowMs: number | null;
  running: boolean;
}) {
  const style = OVERALL_STYLES[report.overall] ?? OVERALL_STYLES.warn;
  const Icon = style.icon;
  const finishedMs = Date.parse(report.generatedAt);
  const ago = nowMs !== null && Number.isFinite(finishedMs) ? relativeTime(nowMs - finishedMs) : null;
  const local = Number.isFinite(finishedMs) ? new Date(finishedMs).toLocaleString() : report.generatedAt;
  return (
    <div data-tour="admin-system-check-summary" className={`p-4 rounded-xl border space-y-3 ${style.box}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 min-w-0">
          <Icon className={`w-5 h-5 shrink-0 mt-0.5 ${style.iconClass}`} aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-bold text-white">{style.title}</p>
            <p className="text-xs text-slate-300 leading-relaxed">
              {report.total} checks in {report.categories.length} groups, {report.environment} deployment.
              {running ? " Running again now." : ""}
            </p>
          </div>
        </div>
        <p className="text-[11px] text-slate-400 leading-relaxed">
          Last run <time dateTime={report.generatedAt}>{local}</time>
          {ago ? ` (${ago})` : ""}, took {formatMs(report.durationMs)}.
        </p>
      </div>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {COUNT_TILES.map((tile) => (
          <div key={tile.status} className="p-3 rounded-lg bg-carbon-950 border border-slate-800">
            <dt className="text-[11px] text-slate-400">{tile.label}</dt>
            <dd className={`text-lg font-bold font-mono ${tile.value}`}>{report.counts[tile.status] ?? 0}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function needsAttention(status: SystemCheckStatus): boolean {
  return status === "fail" || status === "warn";
}

function ReportResults({ report, running }: { report: SystemCheckReport; running: boolean }) {
  const [filter, setFilter] = useState<"all" | "attention">("all");
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(report.categories.filter((c) => needsAttention(c.status)).map((c) => c.id))
  );
  const attentionCount = (report.counts.fail ?? 0) + (report.counts.warn ?? 0);
  const categories: SystemCheckCategoryReport[] =
    filter === "all"
      ? report.categories
      : report.categories
          .map((c) => ({ ...c, checks: c.checks.filter((check) => needsAttention(check.status)) }))
          .filter((c) => c.checks.length > 0);
  const allOpen = categories.length > 0 && categories.every((c) => open.has(c.id));

  const chooseFilter = (next: "all" | "attention") => {
    setFilter(next);
    if (next === "attention") {
      setOpen((prev) => {
        const merged = new Set(prev);
        for (const c of report.categories) if (needsAttention(c.status)) merged.add(c.id);
        return merged;
      });
    }
  };

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const filterButton = (value: "all" | "attention", label: string) => (
    <button
      type="button"
      aria-pressed={filter === value}
      onClick={() => chooseFilter(value)}
      className={`px-3 py-1.5 rounded-md text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300 ${
        filter === value ? "bg-emerald-500/20 text-emerald-200" : "text-slate-300 hover:text-white"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div
      data-tour="admin-system-check-results"
      aria-busy={running}
      className={`space-y-3 transition-opacity ${running ? "opacity-60" : ""}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Which checks to show" className="inline-flex flex-wrap rounded-lg border border-slate-700 p-0.5">
          {filterButton("all", `All checks (${report.total})`)}
          {filterButton("attention", `Needs attention (${attentionCount})`)}
        </div>
        {categories.length > 0 && (
          <button
            type="button"
            onClick={() => setOpen(allOpen ? new Set() : new Set(categories.map((c) => c.id)))}
            className="px-2 py-1.5 rounded-md text-xs font-semibold text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
          >
            {allOpen ? "Collapse all" : "Expand all"}
          </button>
        )}
      </div>

      {categories.length === 0 ? (
        <p className="p-4 rounded-xl border border-emerald-500/30 bg-emerald-950/30 text-xs text-emerald-200">
          Nothing needs attention: every check passed or is for information.
        </p>
      ) : (
        <ul className="space-y-3">
          {categories.map((category) => (
            <li key={category.id}>
              <CategoryCard category={category} open={open.has(category.id)} onToggle={() => toggle(category.id)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CategoryCard({
  category,
  open,
  onToggle,
}: {
  category: SystemCheckCategoryReport;
  open: boolean;
  onToggle: () => void;
}) {
  const headingId = useId();
  const panelId = useId();
  return (
    <section aria-labelledby={headingId} className="rounded-xl border border-slate-800 bg-carbon-950">
      <h3 id={headingId} className="text-sm">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
          className="w-full flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-left rounded-xl hover:bg-carbon-900/60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-300"
        >
          <span className="flex items-center gap-2 min-w-0">
            <StatusPill status={category.status} />
            <span className="font-semibold text-white">{category.label}</span>
          </span>
          <span className="flex items-center gap-2 text-[11px] text-slate-400">
            {countsSummary(category.counts)}
            <ChevronDown
              className={`w-4 h-4 shrink-0 motion-safe:transition-transform ${open ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </span>
        </button>
      </h3>
      <ul id={panelId} hidden={!open} className="border-t border-slate-800 divide-y divide-slate-800/80">
        {category.checks.map((check) => (
          <CheckItem key={check.id} check={check} />
        ))}
      </ul>
    </section>
  );
}

function CheckItem({ check }: { check: SystemCheckResult }) {
  const style = STATUS_STYLES[check.status] ?? STATUS_STYLES.info;
  return (
    <li className="px-4 py-3 flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
      <StatusPill status={check.status} className="self-start shrink-0" />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="text-xs font-semibold text-slate-100">{check.label}</p>
        <p className="text-xs text-slate-300 leading-relaxed break-words">{check.detail}</p>
        {check.fix && (
          <p className={`text-xs leading-relaxed break-words ${style.fix}`}>
            <span className="font-semibold">Fix: </span>
            {check.fix}
          </p>
        )}
      </div>
      <span className="text-[11px] font-mono text-slate-500 shrink-0 sm:text-right">
        <span className="sr-only">Took </span>
        {formatMs(check.durationMs)}
      </span>
    </li>
  );
}
