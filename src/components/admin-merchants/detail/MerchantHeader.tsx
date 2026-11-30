import React from "react";
import Link from "next/link";
import { ArrowLeft, Download, ExternalLink } from "lucide-react";
import {
  formatUsd,
  formatUtc,
  isFeeLimitKnown,
  shortenMiddle,
  type MerchantDetail,
} from "@/lib/admin-merchant-detail";
import { ConfirmActionButton } from "../ConfirmActionButton";
import { CopyButton } from "../CopyButton";
import { RevealEmailButton } from "../RevealEmailButton";
import { Fact, Pill } from "../ui";

/** Who the account is and the quick actions on it. */
export function MerchantHeader({ detail, isSelf }: { detail: MerchantDetail; isSelf: boolean }) {
  const a = detail.account;
  const isSuperAdmin = a.role === "super_admin";
  const whiteLabelStores = detail.stores.filter((s) => s.whiteLabel?.enabled).length;
  const feeLimitKnown = isFeeLimitKnown(detail);
  const endpoint = { kind: "merchant" as const, userId: a.id };
  const banBlocked = isSelf ? "You cannot ban your own account." : isSuperAdmin ? "Super admins cannot be banned." : "";
  const resetBlocked = isSelf
    ? "Not for your own account."
    : isSuperAdmin
      ? "Super admin 2FA is mandatory."
      : "";

  return (
    <header
      data-tour="admin-merchant-header"
      className="p-4 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5 min-w-0"
    >
      <Link
        href="/admin/merchants"
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-400 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400 rounded"
      >
        <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
        Merchant directory
      </Link>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <h2 className="text-xl sm:text-2xl font-extrabold text-white break-all">@{a.username}</h2>
          <div className="flex flex-wrap gap-1.5">
            <Pill tone={isSuperAdmin ? "warn" : "muted"}>{isSuperAdmin ? "Super admin" : "Merchant"}</Pill>
            <Pill tone={a.status === "active" ? "good" : "bad"}>{a.status === "active" ? "Active" : "Banned"}</Pill>
            <Pill tone={a.isVerified ? "good" : "muted"}>{a.isVerified ? "Verified" : "Not verified"}</Pill>
            <Pill tone={a.twoFaEnabled ? "good" : "warn"}>{a.twoFaEnabled ? "2FA on" : "2FA off"}</Pill>
            {!feeLimitKnown ? <Pill tone="warn">Fee limit not known</Pill> : null}
            {feeLimitKnown && detail.kpis.feeBalanceAtLimit ? <Pill tone="bad">Fee balance at the limit</Pill> : null}
            {feeLimitKnown && detail.kpis.feeLimitSource === "custom" ? (
              <Pill tone="info">Custom fee limit {formatUsd(detail.kpis.feeLimitUsd)}</Pill>
            ) : null}
            {whiteLabelStores > 0 ? <Pill tone="info">White-label</Pill> : null}
            {isSelf ? <Pill tone="info">Your account</Pill> : null}
          </div>
          <p className="flex items-center gap-1.5 text-[11px] font-mono text-slate-500 break-all">
            {a.id}
            <CopyButton value={a.id} label="Copy user id" />
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2" data-tour="admin-merchant-actions">
          {a.status === "active" ? (
            <ConfirmActionButton
              label="Ban account"
              icon="ban"
              tone="danger"
              size="md"
              title={`Ban @${a.username}?`}
              description={[
                "The account's sessions end at once, and signing in, creating invoices (dashboard and API), the public payment page and payment links are blocked.",
                "Invoices created before the ban can still be paid and their webhooks are still sent. Payvify never holds the merchant's funds, so nothing is frozen on-chain.",
              ]}
              confirmLabel="Ban account"
              endpoint={endpoint}
              body={{ action: "set_status", status: "banned" }}
              reason="required"
              successMessage={`@${a.username} is banned.`}
              disabled={Boolean(banBlocked)}
              disabledHint={banBlocked}
            />
          ) : (
            <ConfirmActionButton
              label="Unban account"
              icon="unlock"
              size="md"
              title={`Reinstate @${a.username}?`}
              description={["The account can sign in, create invoices and receive payments on its public page again."]}
              confirmLabel="Unban account"
              endpoint={endpoint}
              body={{ action: "set_status", status: "active" }}
              reason="required"
              successMessage={`@${a.username} is active again.`}
              disabled={isSelf}
              disabledHint={isSelf ? "Not for your own account." : undefined}
            />
          )}
          <ConfirmActionButton
            label={a.isVerified ? "Remove verified badge" : "Mark as verified"}
            icon={a.isVerified ? "shieldOff" : "shield"}
            size="md"
            title={a.isVerified ? `Remove the verified badge from @${a.username}?` : `Mark @${a.username} as verified?`}
            description={[
              a.isVerified
                ? "The verified badge disappears from the account's dashboard and public profile."
                : "Shows the verified badge on the account's dashboard and public profile. It does not change fees or limits.",
            ]}
            confirmLabel={a.isVerified ? "Remove badge" : "Mark as verified"}
            endpoint={endpoint}
            body={{ action: "set_verified", is_verified: !a.isVerified }}
            reason="optional"
            successMessage={a.isVerified ? "Verified badge removed." : "Account marked as verified."}
          />
          {a.twoFaEnabled ? (
            <ConfirmActionButton
              label="Reset 2FA"
              icon="key"
              tone="warning"
              size="md"
              title={`Turn off 2FA for @${a.username}?`}
              description={[
                "Two-factor codes stop being asked for this account: the merchant signs in with their password and personal access key only, and payout wallet changes no longer need a code, until they turn 2FA on again from the dashboard.",
                "Do this only after confirming the person's identity, for example when they lost access to the Telegram account that receives their codes. Open sessions are not affected.",
              ]}
              confirmLabel="Turn off 2FA"
              endpoint={endpoint}
              body={{ action: "reset_2fa" }}
              reason="required"
              successMessage={`2FA is off for @${a.username}. Ask them to turn it on again.`}
              disabled={Boolean(resetBlocked)}
              disabledHint={resetBlocked}
            />
          ) : null}
          <a
            href={`/api/admin/merchants/${encodeURIComponent(a.id)}?format=json`}
            download
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-xs font-semibold text-sky-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export JSON
          </a>
          {a.status === "active" ? (
            <a
              href={`/@${encodeURIComponent(a.username)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-xs font-semibold text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400"
            >
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
              Public page
            </a>
          ) : null}
        </div>
      </div>

      <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4 pt-4 border-t border-slate-800">
        <Fact label="Joined">{formatUtc(a.createdAt) || "Unknown"}</Fact>
        <Fact label="Last sign-in">
          {detail.lastSignIn ? (
            <>
              {formatUtc(detail.lastSignIn.at)}
              <span className="block font-mono text-slate-400">from {detail.lastSignIn.ip || "an unknown address"}</span>
            </>
          ) : (
            "No sign-in recorded"
          )}
        </Fact>
        <Fact label="Dashboard mode">
          {a.dashboardMode === "developer" ? "Developer" : "Freelancer"}
          {a.modeOnboarded ? "" : " (first-login choice not made yet)"}
        </Fact>
        <Fact label="Email">
          <RevealEmailButton userId={a.id} emailMasked={a.emailMasked} emailOnFile={a.emailOnFile} />
        </Fact>
        <Fact label="Default payout wallet">
          {a.defaultPayoutWallet ? (
            <span className="inline-flex items-center gap-1.5 font-mono" title={a.defaultPayoutWallet}>
              {shortenMiddle(a.defaultPayoutWallet, 10, 8)}
              <CopyButton value={a.defaultPayoutWallet} label="Copy default payout wallet" />
            </span>
          ) : (
            "None"
          )}
        </Fact>
        <Fact label="Referral code">
          {a.referralCode ? <span className="font-mono">{a.referralCode}</span> : "Not created yet"}
        </Fact>
        <Fact label="Telegram">
          {detail.telegram.linked
            ? `Linked${detail.telegram.username ? ` (@${detail.telegram.username})` : ""}`
            : "Not linked"}
        </Fact>
        <Fact label="Profile last changed">{formatUtc(a.updatedAt) || "Unknown"}</Fact>
      </dl>

      {a.bio ? (
        <p className="text-xs text-slate-300 leading-relaxed">
          <span className="text-slate-500">Public bio: </span>
          {a.bio}
        </p>
      ) : null}
    </header>
  );
}

export const MERCHANT_SECTIONS = [
  { id: "section-overview", label: "Overview" },
  { id: "section-revenue", label: "Revenue" },
  { id: "section-stores", label: "Stores" },
  { id: "section-invoices", label: "Invoices" },
  { id: "section-fee-ledger", label: "Fee ledger" },
  { id: "section-webhooks", label: "Webhooks" },
  { id: "section-security", label: "Security" },
  { id: "section-affiliates", label: "Affiliates" },
  { id: "section-telegram", label: "Telegram" },
  { id: "section-contact", label: "Contact" },
  { id: "section-aml", label: "AML" },
  { id: "section-admin-history", label: "Admin history" },
  { id: "section-notes", label: "Notes" },
] as const;

/** In-page links to every section, kept in view while scrolling (below the site header). */
export function MerchantSectionNav({ counts }: { counts: Partial<Record<string, number>> }) {
  return (
    <nav
      aria-label="Sections of this account"
      data-tour="admin-merchant-section-nav"
      className="sticky top-[65px] z-30 rounded-xl bg-carbon-950/90 backdrop-blur-xl border border-slate-800 shadow-lg"
    >
      <ul className="flex gap-1 overflow-x-auto px-2 py-2 [scrollbar-width:thin]">
        {MERCHANT_SECTIONS.map((s) => (
          <li key={s.id} className="shrink-0">
            <a
              href={`#${s.id}`}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold text-slate-300 hover:text-white hover:bg-carbon-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-400"
            >
              {s.label}
              {counts[s.id] !== undefined ? (
                <span className="text-slate-500 font-mono">{counts[s.id]}</span>
              ) : null}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
