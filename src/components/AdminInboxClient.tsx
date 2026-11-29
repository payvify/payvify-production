"use client";

import React, { useState, useMemo } from "react";
import {
  Mail,
  Send,
  CheckCircle2,
  Clock,
  Archive,
  Trash2,
  FileText,
} from "lucide-react";
import type {
  ContactMessageCategory,
  ContactMessageRow,
  ContactMessageStatus,
} from "@/lib/db";

interface AdminInboxClientProps {
  initialMessages: ContactMessageRow[];
  onUnreadCountChange?: (nextCount: number) => void;
}

export function AdminInboxClient({
  initialMessages,
  onUnreadCountChange,
}: AdminInboxClientProps) {
  const [messages, setMessages] =
    useState<ContactMessageRow[]>(initialMessages);
  const [statusFilter, setStatusFilter] = useState<"all" | ContactMessageStatus>(
    "all"
  );
  const [categoryFilter, setCategoryFilter] = useState<
    "all" | ContactMessageCategory
  >("all");
  const [selectedId, setSelectedId] = useState<string | null>(
    initialMessages[0]?.id || null
  );

  const [notesDraft, setNotesDraft] = useState<string>(
    initialMessages[0]?.admin_notes || ""
  );
  const [replyDraft, setReplyDraft] = useState<string>(
    initialMessages[0]?.reply_body || ""
  );
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  const filtered = useMemo(() => {
    return messages.filter((m) => {
      if (statusFilter !== "all" && m.status !== statusFilter) return false;
      if (categoryFilter !== "all" && m.category !== categoryFilter)
        return false;
      return true;
    });
  }, [messages, statusFilter, categoryFilter]);

  const selectedMessage = useMemo(
    () => messages.find((m) => m.id === selectedId) || null,
    [messages, selectedId]
  );

  const selectTicket = (msg: ContactMessageRow) => {
    setSelectedId(msg.id);
    setNotesDraft(msg.admin_notes || "");
    setReplyDraft(msg.reply_body || "");
    setFeedback(null);
  };

  const applyServerUpdate = (data: {
    messages?: ContactMessageRow[];
    unread_count?: number;
  }) => {
    if (data.messages) {
      setMessages(data.messages);
    }
    if (typeof data.unread_count === "number" && onUnreadCountChange) {
      onUnreadCountChange(data.unread_count);
    }
  };

  const handleUpdateStatusOrNotes = async (
    nextStatus?: ContactMessageStatus
  ) => {
    if (!selectedMessage) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/messages", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedMessage.id,
          status: nextStatus ?? selectedMessage.status,
          admin_notes: notesDraft,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: data.error || "Failed to update ticket.",
        });
        return;
      }
      applyServerUpdate(data);
      setFeedback({
        type: "ok",
        text: `Saved ticket status (${nextStatus ?? selectedMessage.status}) and internal notes.`,
      });
    } catch {
      setFeedback({ type: "err", text: "Network error updating ticket." });
    } finally {
      setBusy(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedMessage || !replyDraft.trim()) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/admin/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedMessage.id,
          reply_body: replyDraft,
          admin_notes: notesDraft,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({
          type: "err",
          text: data.error || "Failed to send reply.",
        });
        return;
      }
      applyServerUpdate(data);
      const deliveryNote =
        data.email_delivery_status === "sent"
          ? "Dispatched via Resend HTTPS API and saved to PostgreSQL."
          : data.email_delivery_status === "skipped_no_api_key"
            ? "Saved to PostgreSQL (RESEND_API_KEY not configured yet)."
            : "Saved to PostgreSQL (Resend delivery reported an error).";

      setFeedback({
        type: "ok",
        text: `Reply recorded. ${deliveryNote}`,
      });
    } catch {
      setFeedback({ type: "err", text: "Network error sending reply." });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTicket = async (id: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await fetch(
        `/api/admin/messages?id=${encodeURIComponent(id)}`,
        { method: "DELETE" }
      );
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        applyServerUpdate(data);
        const remaining = (data.messages || []) as ContactMessageRow[];
        if (selectedId === id) {
          const nextFirst = remaining[0] || null;
          setSelectedId(nextFirst?.id || null);
          setNotesDraft(nextFirst?.admin_notes || "");
          setReplyDraft(nextFirst?.reply_body || "");
        }
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter Bar */}
      <div className="p-5 rounded-2xl bg-carbon-900 border border-slate-800 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Mail className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          <div>
            <h2 className="text-base font-bold text-white">
              Support, Integration &amp; Compliance Inbox ({filtered.length})
            </h2>
            <p className="text-xs text-slate-400">
              All <code className="font-mono">/contact</code> inquiries persist directly to PostgreSQL first, with optional Resend HTTPS email dispatch.
            </p>
          </div>
        </div>

        <search className="flex flex-wrap items-center gap-2.5">
          <label htmlFor="inbox-status-filter" className="sr-only">
            Filter by Status
          </label>
          <select
            id="inbox-status-filter"
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as "all" | ContactMessageStatus)
            }
            className="px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
          >
            <option value="all">All Statuses</option>
            <option value="new">New (Unread)</option>
            <option value="in_progress">In Progress</option>
            <option value="replied">Replied</option>
            <option value="archived">Archived</option>
          </select>

          <label htmlFor="inbox-category-filter" className="sr-only">
            Filter by Category
          </label>
          <select
            id="inbox-category-filter"
            value={categoryFilter}
            onChange={(e) =>
              setCategoryFilter(
                e.target.value as "all" | ContactMessageCategory
              )
            }
            className="px-3 py-2 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white"
          >
            <option value="all">All Departments</option>
            <option value="technical_support">Technical Support</option>
            <option value="merchant_integration">Merchant Integration</option>
            <option value="security_vulnerability">Security Disclosure</option>
            <option value="privacy_gdpr">Privacy &amp; GDPR</option>
            <option value="business_partnership">Partnerships</option>
          </select>
        </search>
      </div>

      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className={`p-3.5 rounded-xl text-xs border ${
            feedback.type === "ok"
              ? "bg-emerald-950/35 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/35 border-rose-500/40 text-rose-200"
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Master-Detail Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {/* Ticket List */}
        <div className="p-4 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2.5 max-h-[640px] overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No contact inquiries in this view.
            </div>
          ) : (
            filtered.map((item) => {
              const active = item.id === selectedId;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => selectTicket(item)}
                  className={`w-full text-left p-3.5 rounded-xl border transition-colors space-y-1.5 ${
                    active
                      ? "bg-carbon-950 border-emerald-500/50"
                      : "bg-carbon-950/50 border-slate-800 hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                        item.status === "new"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : item.status === "in_progress"
                            ? "bg-amber-500/20 text-amber-300"
                            : item.status === "replied"
                              ? "bg-sky-500/20 text-sky-300"
                              : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {item.status}
                    </span>
                    <span className="text-[11px] font-mono text-slate-500">
                      {item.created_at.slice(0, 16).replace("T", " ")}
                    </span>
                  </div>
                  <div className="text-xs font-bold text-white truncate">
                    {item.subject}
                  </div>
                  <div className="text-[11px] text-slate-400 truncate">
                    {item.name} &lt;{item.email}&gt;
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Ticket Detail & Direct Reply Panel */}
        <div className="lg:col-span-2 p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-6">
          {!selectedMessage ? (
            <div className="py-16 text-center text-xs text-slate-500">
              Select a ticket from the inbox list to inspect details or send a reply.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-800">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs font-mono">
                    <span className="text-emerald-400">
                      {selectedMessage.id}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-sky-300">
                      {selectedMessage.category}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-400">
                      Email Delivery: {selectedMessage.email_delivery_status}
                    </span>
                  </div>
                  <h3 className="text-lg font-bold text-white">
                    {selectedMessage.subject}
                  </h3>
                  <div className="text-xs text-slate-300">
                    From: <strong>{selectedMessage.name}</strong> (
                    <code className="font-mono text-emerald-300">
                      {selectedMessage.email}
                    </code>
                    )
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleUpdateStatusOrNotes("in_progress")}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-carbon-950 border border-slate-700 text-amber-300 hover:border-amber-500/50"
                  >
                    <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                    In Progress
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleUpdateStatusOrNotes("archived")}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-carbon-950 border border-slate-700 text-slate-300 hover:border-slate-500"
                  >
                    <Archive className="w-3.5 h-3.5" aria-hidden="true" />
                    Archive
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDeleteTicket(selectedMessage.id)}
                    aria-label="Delete message"
                    className="p-1.5 rounded-lg bg-carbon-950 border border-slate-800 text-rose-400 hover:border-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              {/* Message Body */}
              <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 text-xs sm:text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                {selectedMessage.message}
              </div>

              {/* Internal Admin Notes */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="admin-ticket-notes"
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-300"
                  >
                    <FileText
                      className="w-3.5 h-3.5 text-slate-400"
                      aria-hidden="true"
                    />
                    <span>Internal Admin Notes (Private)</span>
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleUpdateStatusOrNotes()}
                    className="text-xs font-semibold text-emerald-400 hover:underline"
                  >
                    Save Notes Only
                  </button>
                </div>
                <textarea
                  id="admin-ticket-notes"
                  rows={2}
                  value={notesDraft}
                  onChange={(e) => setNotesDraft(e.target.value)}
                  placeholder="Internal triage context, invoice IDs checked, or follow-up owner..."
                  className="w-full p-3 rounded-xl bg-carbon-950 border border-slate-800 text-xs text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Direct Reply Composer */}
              <form
                onSubmit={handleSendReply}
                className="pt-4 border-t border-slate-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="admin-reply-body"
                    className="text-xs font-bold text-white"
                  >
                    Direct Reply to {selectedMessage.email}
                  </label>
                  {selectedMessage.replied_at && (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-300">
                      <CheckCircle2
                        className="w-3.5 h-3.5"
                        aria-hidden="true"
                      />
                      Replied by {selectedMessage.replied_by} at{" "}
                      {selectedMessage.replied_at.slice(0, 16).replace("T", " ")}
                    </span>
                  )}
                </div>

                <textarea
                  id="admin-reply-body"
                  rows={4}
                  required
                  value={replyDraft}
                  onChange={(e) => setReplyDraft(e.target.value)}
                  placeholder="Write your official response here..."
                  className="w-full p-3.5 rounded-xl bg-carbon-950 border border-slate-700 text-xs sm:text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-emerald-500"
                />

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Send Reply &amp; Mark Replied</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
