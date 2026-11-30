import React from "react";
import Link from "next/link";
import { Bot, HandCoins, History, Mail, ShieldAlert, StickyNote } from "lucide-react";
import {
  formatPercent,
  formatUsd,
  formatUtc,
  shortenMiddle,
  type MerchantDetail,
} from "@/lib/admin-merchant-detail";
import { MerchantNoteForm } from "../MerchantNoteForm";
import { EmptyState, ExternalA, Fact, Kpi, Pill, SectionCard, SectionError, TableFrame } from "../ui";
import { AML_CONTEXT_LABELS, CONTACT_CATEGORY_LABELS, TELEGRAM_PREF_LABELS } from "../labels";

function accountHref(userId: string): string {
  return `/admin/merchants/${encodeURIComponent(userId)}`;
}

export function AffiliatesSection({ detail }: { detail: MerchantDetail }) {
  const af = detail.affiliates;
  const a = detail.account;
  return (
    <SectionCard
      id="section-affiliates"
      title="Affiliates"
      icon={HandCoins}
      description="This account as a referrer (clicks, referred accounts, commissions and payouts) and who referred it."
    >
      {detail.sectionErrors.includes("affiliates") ? <SectionError what="Part of the affiliate data" /> : null}
      <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Fact label="Referral code">{a.referralCode ? <span className="font-mono">{a.referralCode}</span> : "Not created yet"}</Fact>
        <Fact label="Referred by">
          {a.referredBy ? (
            <Link href={accountHref(a.referredBy.id)} className="text-emerald-400 hover:underline">
              {a.referredBy.username ? `@${a.referredBy.username}` : a.referredBy.id}
            </Link>
          ) : (
            "Nobody"
          )}
        </Fact>
        <Fact label="Commission share">
          {af.activeSharePct}%{" "}
          {af.isOverride ? <Pill tone="info">Override (default {af.defaultSharePct}%)</Pill> : <span className="text-slate-500">programme default</span>}
        </Fact>
        <Fact label="Programme">{af.programEnabled ? `On, payouts from ${formatUsd(af.minPayoutUsd)}` : "Switched off"}</Fact>
        <Fact label="Payout settings">
          {a.affiliatePayoutAddress ? (
            <>
              {a.affiliatePayoutToken} on {a.affiliatePayoutChain}
              <span className="block font-mono break-all text-slate-400">{a.affiliatePayoutAddress}</span>
            </>
          ) : (
            "No payout address"
          )}
        </Fact>
        <Fact label="Earned for their referrer">
          {formatUsd(af.generatedForReferrer.usd)} from {af.generatedForReferrer.entries.toLocaleString("en-US")} payments
        </Fact>
      </dl>
      <dl className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <Kpi label="Clicks" value={af.clicks.toLocaleString("en-US")} hint={`${af.clicks30d.toLocaleString("en-US")} in 30 days`} />
        <Kpi label="Referred accounts" value={af.referredCount.toLocaleString("en-US")} />
        <Kpi label="Commission earned" value={formatUsd(af.commissions.earnedUsd)} hint={`${af.commissions.entries} entries`} />
        <Kpi label="Pending" value={formatUsd(af.commissions.pendingUsd)} />
        <Kpi label="Paid out" value={formatUsd(af.commissions.paidUsd)} />
        <Kpi label="Reversed" value={formatUsd(af.commissions.reversedUsd)} />
      </dl>

      {af.referred.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-slate-200">Referred accounts</h3>
          <TableFrame label="Accounts this account referred">
            <thead>
              <tr>
                <th scope="col">Account</th>
                <th scope="col">Status</th>
                <th scope="col">Joined</th>
              </tr>
            </thead>
            <tbody>
              {af.referred.map((r) => (
                <tr key={r.id}>
                  <th scope="row">
                    <Link href={accountHref(r.id)} className="text-emerald-400 hover:underline">
                      @{r.username}
                    </Link>
                  </th>
                  <td data-label="Status">
                    <Pill tone={r.status === "active" ? "good" : "bad"}>{r.status}</Pill>
                  </td>
                  <td data-label="Joined" className="font-mono">
                    {formatUtc(r.createdAt, { dateOnly: true })}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        </div>
      ) : null}

      {af.commissionRows.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-slate-200">Latest commissions</h3>
          <TableFrame label="Latest commissions earned by this account">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Invoice</th>
                <th scope="col">Paid with</th>
                <th scope="col">Invoice USD</th>
                <th scope="col">Fee</th>
                <th scope="col">Rate</th>
                <th scope="col">Commission</th>
                <th scope="col">Status</th>
              </tr>
            </thead>
            <tbody>
              {af.commissionRows.map((c) => (
                <tr key={c.id}>
                  <th scope="row" className="font-mono whitespace-nowrap">
                    {formatUtc(c.createdAt, { dateOnly: true })}
                  </th>
                  <td data-label="Invoice" className="font-mono break-all">
                    {c.invoiceId}
                  </td>
                  <td data-label="Paid with">
                    {c.token} on {c.chain}
                  </td>
                  <td data-label="Invoice USD" className="tabular-metric">
                    {formatUsd(c.invoiceUsd)}
                  </td>
                  <td data-label="Fee" className="tabular-metric">
                    {formatUsd(c.feeUsd, 4)}
                  </td>
                  <td data-label="Rate" className="tabular-metric">
                    {formatPercent(c.rate, 0)}
                  </td>
                  <td data-label="Commission" className="tabular-metric">
                    {formatUsd(c.commissionUsd, 4)}
                  </td>
                  <td data-label="Status">
                    <Pill tone={c.status === "paid" ? "good" : c.status === "reversed" ? "bad" : "warn"}>{c.status}</Pill>
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        </div>
      ) : null}

      {af.payouts.length > 0 ? (
        <div className="space-y-2">
          <h3 className="text-xs font-bold text-slate-200">Payouts</h3>
          <TableFrame label="Affiliate payouts to this account">
            <thead>
              <tr>
                <th scope="col">Date</th>
                <th scope="col">Amount</th>
                <th scope="col">Paid with</th>
                <th scope="col">To</th>
                <th scope="col">Transaction</th>
                <th scope="col">Notes</th>
              </tr>
            </thead>
            <tbody>
              {af.payouts.map((p) => (
                <tr key={p.id}>
                  <th scope="row" className="font-mono whitespace-nowrap">
                    {formatUtc(p.createdAt, { dateOnly: true })}
                  </th>
                  <td data-label="Amount" className="tabular-metric">
                    {formatUsd(p.amountUsd)}
                  </td>
                  <td data-label="Paid with">
                    {p.token} on {p.chain}
                  </td>
                  <td data-label="To" className="font-mono break-all">
                    {shortenMiddle(p.address, 10, 8)}
                  </td>
                  <td data-label="Transaction" className="font-mono">
                    {p.txUrl ? <ExternalA href={p.txUrl}>{shortenMiddle(p.txHash, 10, 6)}</ExternalA> : shortenMiddle(p.txHash, 10, 6)}
                  </td>
                  <td data-label="Notes" className="break-words">
                    {p.notes || "-"}
                  </td>
                </tr>
              ))}
            </tbody>
          </TableFrame>
        </div>
      ) : null}
    </SectionCard>
  );
}

export function TelegramSection({ detail }: { detail: MerchantDetail }) {
  const t = detail.telegram;
  return (
    <SectionCard
      id="section-telegram"
      title="Telegram"
      icon={Bot}
      description="The chat linked for notifications and sign-in codes, and which notifications are on. Chat ids are partly hidden."
    >
      {detail.sectionErrors.includes("telegram") ? <SectionError what="The Telegram chat record" /> : null}
      <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Fact label="Linked chat">
          {t.linked ? (
            <>
              <span className="font-mono">{t.chatIdMasked}</span>
              {t.username ? ` (@${t.username})` : ""}
            </>
          ) : (
            "Not linked"
          )}
        </Fact>
        <Fact label="Chat first seen">{t.chat ? formatUtc(t.chat.firstSeenAt) : "-"}</Fact>
        <Fact label="Chat last seen">
          {t.chat ? `${formatUtc(t.chat.lastSeenAt)}${t.chat.lastCommand ? ` (last command ${t.chat.lastCommand})` : ""}` : "-"}
        </Fact>
        <Fact label="Waiting for confirmation">
          {t.pending ? (
            <>
              <span className="font-mono">{t.pending.chatIdMasked}</span>
              {t.pending.username ? ` (@${t.pending.username})` : ""}
              {t.pending.at ? <span className="block text-slate-500">since {formatUtc(t.pending.at)}</span> : null}
            </>
          ) : (
            "No"
          )}
        </Fact>
      </dl>
      <div className="space-y-2">
        <h3 className="text-xs font-bold text-slate-200">Notifications</h3>
        <ul className="flex flex-wrap gap-2">
          {Object.entries(t.prefs).map(([key, on]) => (
            <li key={key}>
              <Pill tone={on ? "good" : "muted"}>
                {TELEGRAM_PREF_LABELS[key] ?? key}: {on ? "on" : "off"}
              </Pill>
            </li>
          ))}
        </ul>
        {!t.linked ? <p className="text-[11px] text-slate-500">Nothing is sent while no chat is linked.</p> : null}
      </div>
    </SectionCard>
  );
}

export function ContactSection({ detail }: { detail: MerchantDetail }) {
  const messages = detail.contact.messages;
  return (
    <SectionCard
      id="section-contact"
      title={`Contact messages (${messages.length})`}
      icon={Mail}
      description="Messages sent through the contact form from this account's email address, matched on the server. Reply from the Inbox tab."
    >
      {detail.sectionErrors.includes("contact") || detail.sectionErrors.includes("email") ? (
        <SectionError what="The contact messages" />
      ) : null}
      {!detail.account.emailOnFile ? (
        <EmptyState>No email address is on file, so messages cannot be matched to this account.</EmptyState>
      ) : messages.length === 0 ? (
        <EmptyState>No contact message from this account&apos;s email address.</EmptyState>
      ) : (
        <ul className="space-y-2.5">
          {messages.map((m) => (
            <li key={m.id}>
              <details className="group rounded-xl bg-carbon-950 border border-slate-800">
                <summary className="cursor-pointer list-none p-3 flex flex-wrap items-center justify-between gap-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded-xl">
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-white break-words">{m.subject}</span>
                    <span className="block text-[11px] text-slate-500">
                      {formatUtc(m.createdAt)} &middot; {CONTACT_CATEGORY_LABELS[m.category] ?? m.category} &middot; from {m.name}
                    </span>
                  </span>
                  <Pill tone={m.status === "new" ? "warn" : m.status === "replied" ? "good" : "muted"}>{m.status.replace(/_/g, " ")}</Pill>
                </summary>
                <div className="px-3 pb-3 space-y-2 text-xs text-slate-300">
                  <p className="whitespace-pre-wrap break-words">{m.message}</p>
                  {m.adminNotes ? (
                    <p className="text-slate-400">
                      <span className="text-slate-500">Admin notes: </span>
                      {m.adminNotes}
                    </p>
                  ) : null}
                  {m.replyBody ? (
                    <p className="text-slate-400 whitespace-pre-wrap break-words">
                      <span className="text-slate-500">
                        Reply{m.repliedBy ? ` by ${m.repliedBy}` : ""}
                        {m.repliedAt ? ` on ${formatUtc(m.repliedAt)}` : ""} ({m.deliveryStatus.replace(/_/g, " ")}):{" "}
                      </span>
                      {m.replyBody}
                    </p>
                  ) : null}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </SectionCard>
  );
}

export function AmlSection({ detail }: { detail: MerchantDetail }) {
  const events = detail.aml.events;
  const listedAddresses = detail.stores.reduce(
    (sum, s) => sum + s.payoutAddresses.filter((p) => p.aml.some((hit) => hit.active)).length,
    0
  );
  return (
    <SectionCard
      id="section-aml"
      title="AML screening"
      icon={ShieldAlert}
      description="Screening events for this account's invoices and addresses (payout wallets, default wallet, affiliate payout address)."
    >
      {detail.sectionErrors.includes("aml") ? <SectionError what="The AML records" /> : null}
      <p className="text-xs text-slate-300">
        {listedAddresses > 0 ? (
          <span className="text-rose-300 font-semibold">
            {listedAddresses} payout address{listedAddresses === 1 ? " is" : "es are"} on an active AML list entry (see Stores).
          </span>
        ) : (
          "No payout address of this account is on an active AML list entry."
        )}
      </p>
      {events.length === 0 ? (
        <EmptyState>No AML screening event for this account.</EmptyState>
      ) : (
        <TableFrame label="AML screening events">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Address</th>
              <th scope="col">Where</th>
              <th scope="col">Invoice</th>
              <th scope="col">Outcome</th>
              <th scope="col">Risk</th>
            </tr>
          </thead>
          <tbody>
            {events.map((e) => (
              <tr key={e.id}>
                <th scope="row" className="font-mono whitespace-nowrap">
                  {formatUtc(e.createdAt)}
                </th>
                <td data-label="Address" className="font-mono break-all">
                  {e.address}
                </td>
                <td data-label="Where">{AML_CONTEXT_LABELS[e.context] ?? e.context}</td>
                <td data-label="Invoice" className="font-mono break-all">
                  {e.invoiceId || "-"}
                </td>
                <td data-label="Outcome">
                  <Pill tone={e.actionTaken === "blocked" ? "bad" : "warn"}>{e.actionTaken}</Pill>
                </td>
                <td data-label="Risk">{e.riskCategory || "-"}</td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
    </SectionCard>
  );
}

function detailsSummary(detailsJson: string): string {
  try {
    const parsed = JSON.parse(detailsJson || "{}") as Record<string, unknown>;
    const parts = Object.entries(parsed)
      .filter(([, v]) => v !== null && v !== undefined && v !== "")
      .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`);
    const text = parts.join(", ");
    return text.length > 220 ? `${text.slice(0, 220)}...` : text;
  } catch {
    return (detailsJson || "").slice(0, 220);
  }
}

export function AdminHistorySection({ detail }: { detail: MerchantDetail }) {
  const rows = detail.adminHistory;
  return (
    <SectionCard
      id="section-admin-history"
      title="Admin history"
      icon={History}
      description="Admin audit entries whose target is this account or one of its stores, newest first (internal notes are listed below)."
    >
      {detail.sectionErrors.includes("admin-history") ? <SectionError what="The admin history" /> : null}
      {rows.length === 0 ? (
        <EmptyState>No admin action on this account or its stores has been recorded.</EmptyState>
      ) : (
        <TableFrame label="Admin actions on this account">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Admin</th>
              <th scope="col">Action</th>
              <th scope="col">Target</th>
              <th scope="col">Details</th>
              <th scope="col">IP address</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <th scope="row" className="font-mono whitespace-nowrap">
                  {formatUtc(r.createdAt)}
                </th>
                <td data-label="Admin">{r.adminUsername}</td>
                <td data-label="Action" className="font-mono break-all">
                  {r.action}
                </td>
                <td data-label="Target" className="break-all">
                  {r.target}
                </td>
                <td data-label="Details" className="break-words text-slate-400">
                  {detailsSummary(r.detailsJson) || "-"}
                </td>
                <td data-label="IP address" className="font-mono break-all">
                  {r.ipAddress}
                </td>
              </tr>
            ))}
          </tbody>
        </TableFrame>
      )}
    </SectionCard>
  );
}

export function NotesSection({ detail }: { detail: MerchantDetail }) {
  return (
    <SectionCard
      id="section-notes"
      title={`Internal notes (${detail.notes.length})`}
      icon={StickyNote}
      data-tour="admin-merchant-notes"
      description="Notes for the team about this account. Only super admins see them; the merchant never does."
    >
      {detail.sectionErrors.includes("notes") ? <SectionError what="The notes" /> : null}
      <MerchantNoteForm userId={detail.account.id} />
      {detail.notes.length === 0 ? (
        <EmptyState>No note yet.</EmptyState>
      ) : (
        <ol className="space-y-2.5">
          {detail.notes.map((n) => (
            <li key={n.id} className="p-3 rounded-xl bg-carbon-950 border border-slate-800 space-y-1">
              <p className="text-[11px] text-slate-500">
                {formatUtc(n.createdAt)} &middot; {n.adminUsername}
              </p>
              <p className="text-xs text-slate-200 whitespace-pre-wrap break-words">{n.note}</p>
            </li>
          ))}
        </ol>
      )}
    </SectionCard>
  );
}
