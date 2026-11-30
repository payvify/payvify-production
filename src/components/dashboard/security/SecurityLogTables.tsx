import React from "react";
import type { SecurityLogEntry } from "@/app/dashboard/security/security-data";
import { formatUtcDateTime } from "../developers/format";
import {
  describeActivityEvent,
  describeIpAddress,
  describeLoginEvent,
  describeUserAgent,
  isSupportActivity,
} from "./security-events";

const OUTCOME_PILL: Record<"success" | "failure" | "locked", string> = {
  success: "bg-emerald-500/15 border-emerald-500/40 text-emerald-300",
  failure: "bg-rose-500/15 border-rose-500/40 text-rose-200",
  locked: "bg-amber-500/15 border-amber-500/40 text-amber-200",
};

/** The address, "Payvify support" for a support action, or "Unknown". */
function IpCell({ ip }: { ip: string | null }) {
  const shown = describeIpAddress(ip);
  return (
    <>
      <span className={shown.isAddress ? "font-mono text-xs break-all" : "text-xs"}>{shown.text}</span>
      {shown.note ? <span className="block text-[11px] text-slate-500">{shown.note}</span> : null}
    </>
  );
}

/** Sign-ins and refused sign-ins of the account, newest first. */
export function SignInTable({ rows }: { rows: SecurityLogEntry[] }) {
  return (
    <div className="table-wrapper" tabIndex={0} role="region" aria-label="Sign-in history">
      <table className="responsive-stack">
        <thead>
          <tr>
            <th scope="col">Time (UTC)</th>
            <th scope="col">Result</th>
            <th scope="col">IP address</th>
            <th scope="col">Browser</th>
            <th scope="col">Operating system</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const meta = describeLoginEvent(row.event_type) ?? { outcome: "failure" as const, label: row.event_type };
            const ua = describeUserAgent(row.user_agent);
            return (
              <tr key={row.id}>
                <th scope="row" className="whitespace-nowrap font-normal text-xs">
                  <time dateTime={row.created_at}>{formatUtcDateTime(row.created_at, { seconds: true })}</time>
                </th>
                <td data-label="Result" className="text-xs">
                  <span
                    className={`inline-flex px-2.5 py-0.5 rounded-full border text-[11px] font-semibold whitespace-nowrap ${OUTCOME_PILL[meta.outcome]}`}
                  >
                    {meta.label}
                  </span>
                </td>
                <td data-label="IP address">
                  <IpCell ip={row.ip_address} />
                </td>
                <td data-label="Browser" className="text-xs" title={row.user_agent || undefined}>
                  {ua.browser}
                </td>
                <td data-label="System" className="text-xs">
                  {ua.os}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/**
 * Changes to wallets, keys, 2FA, Telegram and the password, and changes
 * Payvify support made to the account (shown as "Payvify support" in the
 * address and device columns), newest first.
 */
export function ActivityTable({ rows }: { rows: SecurityLogEntry[] }) {
  return (
    <div className="table-wrapper" tabIndex={0} role="region" aria-label="Account activity">
      <table className="responsive-stack">
        <thead>
          <tr>
            <th scope="col">Time (UTC)</th>
            <th scope="col">What happened</th>
            <th scope="col">Details</th>
            <th scope="col">IP address</th>
            <th scope="col">Device</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const meta = describeActivityEvent(row.event_type);
            const bySupport = isSupportActivity(row);
            const ua = describeUserAgent(row.user_agent);
            const device = bySupport
              ? "Payvify support"
              : ua.browser === "Unknown" && ua.os === "Unknown"
                ? "Unknown"
                : `${ua.browser} on ${ua.os}`;
            return (
              <tr key={row.id}>
                <th scope="row" className="whitespace-nowrap font-normal text-xs">
                  <time dateTime={row.created_at}>{formatUtcDateTime(row.created_at, { seconds: true })}</time>
                </th>
                <td data-label="What" className={`text-xs font-semibold ${meta.refused ? "text-rose-200" : "text-slate-100"}`}>
                  {meta.label}
                </td>
                <td data-label="Details" className="text-xs text-slate-300 max-w-md [overflow-wrap:anywhere]">
                  {row.details}
                </td>
                <td data-label="IP address">
                  <IpCell ip={row.ip_address} />
                </td>
                <td
                  data-label="Device"
                  className="text-xs whitespace-nowrap"
                  title={bySupport ? undefined : row.user_agent || undefined}
                >
                  {device}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
