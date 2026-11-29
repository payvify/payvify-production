"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import {
  ClipboardList,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Send,
  Webhook,
} from "lucide-react";
import type { AdminAuditLogRow } from "@/lib/db";
import type { AdminWebhookDeliveryView } from "@/app/api/admin/audit/route";

export function AdminAuditClient({
  initialFailedWebhooks,
  initialAuditLogs,
  initialAvailableActions = [],
}: {
  initialFailedWebhooks: AdminWebhookDeliveryView[];
  initialAuditLogs: AdminAuditLogRow[];
  initialAvailableActions?: string[];
}) {
  const router = useRouter();
  const [failedWebhooks, setFailedWebhooks] = useState<
    AdminWebhookDeliveryView[]
  >(initialFailedWebhooks);
  const [auditLogs, setAuditLogs] =
    useState<AdminAuditLogRow[]>(initialAuditLogs);
  const [availableActions, setAvailableActions] = useState<string[]>(
    initialAvailableActions
  );
  const [selectedAction, setSelectedAction] = useState<string>("ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const [retryingInvoiceId, setRetryingInvoiceId] = useState<string | null>(
    null
  );
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const refreshData = async (q = searchQuery, action = selectedAction) => {
    setLoadingLogs(true);
    try {
      const params = new URLSearchParams();
      if (q.trim()) params.set("q", q.trim());
      if (action && action !== "ALL") params.set("action", action);
      const res = await fetch(`/api/admin/audit?${params.toString()}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        setFailedWebhooks(data.failed_webhooks || []);
        setAuditLogs(data.audit_logs || []);
        if (Array.isArray(data.available_actions)) {
          setAvailableActions(data.available_actions);
        }
      }
    } finally {
      setLoadingLogs(false);
    }
  };

  const handleRetryWebhook = async (invoiceId: string) => {
    setRetryingInvoiceId(invoiceId);
    setNotice(null);
    try {
      const res = await fetch("/api/admin/audit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ invoice_id: invoiceId }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        setNotice({
          type: "success",
          text: `Webhook retry succeeded for invoice ${invoiceId} (HTTP ${data.httpStatus}).`,
        });
      } else {
        setNotice({
          type: "error",
          text: `Webhook retry attempted for ${invoiceId}: ${data.error || `HTTP ${data.httpStatus || 0}`}.`,
        });
      }
      await refreshData();
      router.refresh();
    } finally {
      setRetryingInvoiceId(null);
    }
  };

  const filteredLocalLogs = auditLogs.filter((log) => {
    if (selectedAction !== "ALL" && log.action !== selectedAction) {
      return false;
    }
    if (!searchQuery.trim()) return true;
    const needle = searchQuery.toLowerCase();
    return (
      log.action.toLowerCase().includes(needle) ||
      log.target.toLowerCase().includes(needle) ||
      log.admin_username.toLowerCase().includes(needle) ||
      log.details_json.toLowerCase().includes(needle)
    );
  });

  const allActionOptions = Array.from(
    new Set([...availableActions, ...auditLogs.map((l) => l.action)])
  ).sort();

  const buildExportHref = () => {
    const p = new URLSearchParams({ format: "json" });
    if (selectedAction !== "ALL") p.set("action", selectedAction);
    if (searchQuery.trim()) p.set("q", searchQuery.trim());
    return `/api/admin/audit?${p.toString()}`;
  };

  return (
    <div className="space-y-8">
      {notice && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-xs ${
            notice.type === "success"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {notice.text}
        </div>
      )}

      {/* Failed Merchant Webhook Deliveries */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Webhook className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="text-lg font-bold text-white">
                Failed Merchant Webhook Deliveries ({failedWebhooks.length})
              </h2>
              <p className="text-xs text-slate-400">
                Inspect non-2xx or timed-out HMAC-SHA256 merchant callbacks across the platform and trigger 1-click retries.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={loadingLogs}
            onClick={() => refreshData()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-carbon-900 hover:bg-carbon-800 border border-slate-800 text-slate-200"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${loadingLogs ? "animate-spin" : ""}`}
            />
            <span>Refresh Monitor</span>
          </button>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Failed Merchant Webhooks"
          className="table-wrapper"
        >
          <table className="responsive-stack">
            <thead>
              <tr>
                <th>Invoice ID</th>
                <th>Store</th>
                <th>Target Callback URL</th>
                <th>HTTP Status / Error</th>
                <th>Attempt</th>
                <th>Timestamp</th>
                <th>Retry</th>
              </tr>
            </thead>
            <tbody>
              {failedWebhooks.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-8 text-slate-400">
                    Zero failed webhook deliveries currently in queue.
                  </td>
                </tr>
              ) : (
                failedWebhooks.map((wh) => (
                  <tr key={wh.id}>
                    <th scope="row" className="font-mono text-xs">
                      {wh.invoice_id}
                    </th>
                    <td data-label="Store" className="text-xs">
                      {wh.merchant_name}
                    </td>
                    <td
                      data-label="Target URL"
                      className="font-mono text-xs text-slate-300 max-w-xs truncate"
                    >
                      {wh.target_url}
                    </td>
                    <td data-label="HTTP / Error" className="text-xs">
                      <span className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 font-mono text-[11px]">
                        HTTP {wh.http_status ?? 0}
                      </span>
                      {wh.response_body && (
                        <div className="text-[11px] text-slate-400 mt-1 line-clamp-1">
                          {wh.response_body}
                        </div>
                      )}
                    </td>
                    <td data-label="Attempt" className="font-mono text-xs">
                      #{wh.attempt_number}
                    </td>
                    <td
                      data-label="Timestamp"
                      className="font-mono text-xs text-slate-400"
                    >
                      {new Date(wh.created_at).toLocaleString()}
                    </td>
                    <td data-label="Retry">
                      <button
                        type="button"
                        disabled={retryingInvoiceId === wh.invoice_id}
                        onClick={() => handleRetryWebhook(wh.invoice_id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300"
                      >
                        {retryingInvoiceId === wh.invoice_id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Send className="w-3.5 h-3.5" />
                        )}
                        <span>Retry</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Immutable Admin Audit Trail */}
      <section className="space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ClipboardList className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-lg font-bold text-white">
                Immutable Security Audit Log ({filteredLocalLogs.length})
              </h2>
              <p className="text-xs text-slate-400">
                Append-only PostgreSQL ledger (<code className="font-mono">admin_audit_logs</code>). Secrets, PINs, TOTP seeds, recovery codes, and raw RPC URLs are redacted before write.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedAction}
              onChange={(e) => {
                const next = e.target.value;
                setSelectedAction(next);
                void refreshData(searchQuery, next);
              }}
              aria-label="Filter audit logs by action"
              className="px-3 py-2 rounded-xl bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            >
              <option value="ALL">All Actions</option>
              {allActionOptions.map((act) => (
                <option key={act} value={act}>
                  {act}
                </option>
              ))}
            </select>

            <div className="relative w-64">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter target, actor, metadata..."
                aria-label="Search admin audit logs"
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-carbon-900 border border-slate-800 text-xs text-white"
              />
            </div>

            <a
              href={buildExportHref()}
              download
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-semibold text-sky-300"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON</span>
            </a>
          </div>
        </div>

        <div
          tabIndex={0}
          role="region"
          aria-label="Admin Audit Logs"
          className="table-wrapper"
        >
          <table className="responsive-stack">
            <thead>
              <tr>
                <th>Action</th>
                <th>Operator</th>
                <th>Target</th>
                <th>Sanitized Metadata JSON</th>
                <th>IP / User-Agent</th>
                <th>Timestamp</th>
              </tr>
            </thead>
            <tbody>
              {filteredLocalLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-8 text-slate-400">
                    No matching admin audit records found.
                  </td>
                </tr>
              ) : (
                filteredLocalLogs.map((log) => (
                  <tr key={log.id}>
                    <th scope="row">
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/35 font-mono text-[11px] font-bold text-amber-300">
                        {log.action}
                      </span>
                    </th>
                    <td data-label="Operator" className="font-mono text-xs">
                      {log.admin_username}
                    </td>
                    <td
                      data-label="Target"
                      className="font-mono text-xs text-emerald-300"
                    >
                      {log.target}
                    </td>
                    <td
                      data-label="Metadata"
                      className="font-mono text-[11px] text-slate-300 max-w-md break-all"
                    >
                      {log.details_json}
                    </td>
                    <td data-label="IP / UA" className="font-mono text-xs">
                      <div>{log.ip_address}</div>
                      {log.user_agent && (
                        <div className="text-[10px] text-slate-500 max-w-[180px] truncate">
                          {log.user_agent}
                        </div>
                      )}
                    </td>
                    <td
                      data-label="Timestamp"
                      className="font-mono text-xs text-slate-400"
                    >
                      {new Date(log.created_at).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
