import React from "react";
import { describeWebhookAttempt } from "../developers/format";

/**
 * A delivery's place among the deliveries of its event, for an "Attempt"
 * table cell: "3 of 5", or "Manual resend" with "After 5 attempts" under it
 * for a resend made after the last attempt Payvify makes by itself. No hooks,
 * so server and client components can both render it.
 */
export function WebhookAttempt({ attempt, max }: { attempt: number; max: number }) {
  const text = describeWebhookAttempt(attempt, max);
  return (
    <>
      {text.label}
      {text.beyondMax && <span className="block text-[11px] text-slate-500 font-normal">{text.detail}</span>}
    </>
  );
}
