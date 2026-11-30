import React from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { History, Info, ListChecks, UserRound } from "lucide-react";
import { getMerchantContext } from "@/lib/merchant-scope";
import { decryptAesGcm } from "@/lib/security";
import { maskChatId } from "@/lib/telegram";
import { DashboardPageFrame, DashboardPageHeader } from "@/components/dashboard/DashboardPageHeader";
import { TelegramNotificationsCard } from "@/components/TelegramNotificationsCard";
import { ChangePasswordForm } from "@/components/dashboard/security/ChangePasswordForm";
import { TwoFactorCard } from "@/components/dashboard/security/TwoFactorCard";
import { ActivityTable, SignInTable } from "@/components/dashboard/security/SecurityLogTables";
import { SECURITY_PAGE_SIZE, describeUserAgent, maskEmail } from "@/components/dashboard/security/security-events";
import { PageLinks } from "@/components/dashboard/webhooks/PageLinks";
import { formatUtcDate, formatUtcDateTime } from "@/components/dashboard/developers/format";
import { loadAccountActivity, loadLastSignIn, loadSignIns } from "./security-data";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Security",
  robots: { index: false, follow: false },
};

type SearchParams = Record<string, string | string[] | undefined>;

function pageParam(value: string | string[] | undefined): number {
  const n = Number.parseInt((Array.isArray(value) ? value[0] : value) ?? "", 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 10_000) : 1;
}

function pagesFor(total: number): number {
  return Math.max(1, Math.ceil(total / SECURITY_PAGE_SIZE));
}

const CARD = "p-5 sm:p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4";

export default async function SecurityPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const ctx = await getMerchantContext();
  if (!ctx) redirect("/login");

  const user = ctx.auth.user;
  const params = await searchParams;
  const wantedLogins = pageParam(params.logins);
  const wantedActivity = pageParam(params.activity);

  let [signIns, activity] = await Promise.all([
    loadSignIns(user.id, wantedLogins),
    loadAccountActivity(user.id, wantedActivity),
  ]);
  const loginPages = pagesFor(signIns.total);
  const activityPages = pagesFor(activity.total);
  const loginPage = Math.min(wantedLogins, loginPages);
  const activityPage = Math.min(wantedActivity, activityPages);
  // A page number past the end (an old bookmark) shows the last page instead.
  if (loginPage !== wantedLogins) signIns = await loadSignIns(user.id, loginPage);
  if (activityPage !== wantedActivity) activity = await loadAccountActivity(user.id, activityPage);
  const lastSignIn = await loadLastSignIn(user.id);

  let email = "";
  if (user.email_encrypted) {
    try {
      email = decryptAesGcm(user.email_encrypted);
    } catch {
      email = "";
    }
  }
  const twoFaOn = Number(user.two_fa_enabled) === 1;
  const isSuperAdmin = user.role === "super_admin";
  const telegramLinked = Boolean((user.telegram_chat_id || "").trim());
  const telegramLabel = user.telegram_username ? `@${user.telegram_username}` : maskChatId(user.telegram_chat_id);
  const lastUa = lastSignIn ? describeUserAgent(lastSignIn.user_agent) : null;

  const hrefFor = (logins: number, activityP: number, anchor: string) => {
    const qs = new URLSearchParams();
    if (logins > 1) qs.set("logins", String(logins));
    if (activityP > 1) qs.set("activity", String(activityP));
    const text = qs.toString();
    return `/dashboard/security${text ? `?${text}` : ""}#${anchor}`;
  };

  return (
    <DashboardPageFrame>
      <DashboardPageHeader
        title="Security"
        description="Your sign-in details, two-factor authentication, Telegram alerts, and a record of every sign-in and sensitive change on the account, including changes made by Payvify support. Dates are UTC."
      />

      <section aria-labelledby="account-heading" className={CARD} data-tour="security-summary">
        <h2 id="account-heading" className="text-base font-bold text-white flex items-center gap-2">
          <UserRound className="w-5 h-5 text-emerald-400" aria-hidden="true" />
          Account
        </h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-x-8 gap-y-3 text-sm">
          <div className="min-w-0">
            <dt className="text-xs font-semibold text-slate-400">Username</dt>
            <dd className="text-slate-100 break-all">
              @{user.username}
              {isSuperAdmin ? <span className="ml-2 text-[11px] text-amber-200">Super Admin</span> : null}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-semibold text-slate-400">Email</dt>
            <dd className="text-slate-100 break-all">{email ? maskEmail(email) : <span className="text-slate-400">Not set</span>}</dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-400">Two-factor authentication</dt>
            <dd className={twoFaOn ? "text-emerald-300 font-semibold" : "text-amber-200 font-semibold"}>
              {twoFaOn ? "On" : "Off"}
            </dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-semibold text-slate-400">Telegram</dt>
            <dd className="text-slate-100 break-all">
              {telegramLinked ? `Connected: ${telegramLabel}` : <span className="text-slate-400">Not connected</span>}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-slate-400">Account created</dt>
            <dd className="text-slate-100">{formatUtcDate(user.created_at) || "Not recorded"}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-xs font-semibold text-slate-400">Last sign-in</dt>
            <dd className="text-slate-100">
              {lastSignIn ? (
                <>
                  <time dateTime={lastSignIn.created_at}>{formatUtcDateTime(lastSignIn.created_at)}</time>
                  <span className="block text-xs text-slate-400 break-all">
                    {lastSignIn.ip_address || "Unknown address"}
                    {lastUa ? `, ${lastUa.browser} on ${lastUa.os}` : ""}
                  </span>
                </>
              ) : (
                <span className="text-slate-400">Not recorded</span>
              )}
            </dd>
          </div>
        </dl>
        <p className="text-xs text-slate-400 leading-relaxed">
          Signing in needs your password and your personal access key (pvf_user_...)
          {twoFaOn ? ", then a code sent to your Telegram chat" : ""}. A session lasts 24 hours after sign-in; there is no
          list of active sessions to end early.
        </p>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <ChangePasswordForm username={user.username} requiresCode={twoFaOn || isSuperAdmin} />
        <TwoFactorCard
          twoFaEnabled={twoFaOn}
          isSuperAdmin={isSuperAdmin}
          telegramLinked={telegramLinked}
          telegramLabel={telegramLinked ? telegramLabel : ""}
        />
      </div>

      <div id="telegram" className="scroll-mt-24">
        <TelegramNotificationsCard headingLevel={2} />
      </div>

      <section aria-labelledby="sign-ins-heading" id="sign-ins" className="space-y-4 scroll-mt-24" data-tour="security-logins">
        <div className="space-y-1">
          <h2 id="sign-ins-heading" className="text-lg font-bold text-white flex items-center gap-2">
            <History className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            Sign-in history
          </h2>
          <p className="text-sm text-slate-400 max-w-3xl">
            Every sign-in to your account and every refused attempt, with the address and the browser that made it.
          </p>
        </div>
        {signIns.rows.length > 0 ? (
          <>
            <SignInTable rows={signIns.rows} />
            <PageLinks
              label="Sign-in history pages"
              page={loginPage}
              pages={loginPages}
              total={signIns.total}
              pageSize={SECURITY_PAGE_SIZE}
              hrefFor={(p) => hrefFor(p, activityPage, "sign-ins")}
            />
          </>
        ) : (
          <p className="p-5 rounded-2xl border border-dashed border-slate-700 text-sm text-slate-400">
            No sign-in has been recorded for this account yet.
          </p>
        )}
      </section>

      <section aria-labelledby="activity-heading" id="activity" className="space-y-4 scroll-mt-24" data-tour="security-activity">
        <div className="space-y-1">
          <h2 id="activity-heading" className="text-lg font-bold text-white flex items-center gap-2">
            <ListChecks className="w-5 h-5 text-emerald-400" aria-hidden="true" />
            Account activity
          </h2>
          <p className="text-sm text-slate-400 max-w-3xl">
            Payout wallet changes, API keys and webhook secrets shown or rotated, webhook URL changes and tests,
            two-factor and Telegram changes, and password changes. Changes Payvify support made to your account, such as
            a replaced API key or two-factor authentication turned off, are listed too, marked Payvify support.
          </p>
        </div>
        {activity.rows.length > 0 ? (
          <>
            <ActivityTable rows={activity.rows} />
            <PageLinks
              label="Account activity pages"
              page={activityPage}
              pages={activityPages}
              total={activity.total}
              pageSize={SECURITY_PAGE_SIZE}
              hrefFor={(p) => hrefFor(loginPage, p, "activity")}
            />
          </>
        ) : (
          <p className="p-5 rounded-2xl border border-dashed border-slate-700 text-sm text-slate-400">
            Nothing recorded yet. Changes to wallets, keys, two-factor authentication and the password will show here,
            as will any change Payvify support makes to your account.
          </p>
        )}
      </section>

      <div role="note" className="p-4 rounded-xl border text-xs bg-carbon-900 border-slate-800 text-slate-300 flex gap-2.5">
        <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-300" aria-hidden="true" />
        <p className="leading-relaxed">
          See a sign-in or a change you did not make? Change your password now, rotate the API keys and webhook secrets in{" "}
          <Link href="/dashboard/developers" className="text-emerald-300 font-semibold hover:underline">
            Developers
          </Link>
          , check your payout wallets, and turn on two-factor authentication. Then{" "}
          <Link href="/contact" className="text-emerald-300 font-semibold hover:underline">
            contact support
          </Link>
          .
        </p>
      </div>
    </DashboardPageFrame>
  );
}
