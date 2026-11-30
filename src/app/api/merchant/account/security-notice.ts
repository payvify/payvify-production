import { deferTask } from "@/lib/defer";
import { summarizeUserAgent } from "@/lib/telegram";
import { notifyUser } from "@/lib/telegram-notify";

/**
 * Telegram alerts for sensitive account actions (password changed, two-factor
 * turned off, an API key or webhook secret shown or rotated). They go to the
 * account's own chat when its "Security alerts" switch is on, after the
 * response, and never carry a secret.
 */

function utcStamp(nowIso?: string): string {
  const d = nowIso ? new Date(nowIso) : new Date();
  return Number.isNaN(d.getTime()) ? "" : `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

export function accountSecurityNoticeLines(params: {
  /** What happened, in a few words: "password changed". */
  title: string;
  username: string;
  /** One more line, such as the store concerned. */
  detail?: string | null;
  ip: string;
  userAgent: string | null;
  nowIso?: string;
}): string[] {
  const lines = [`Payvify security: ${params.title}`, `Account: ${params.username}`];
  if (params.detail) lines.push(params.detail);
  lines.push(`From: ${params.ip || "unknown address"} (${summarizeUserAgent(params.userAgent)})`);
  lines.push(`Time: ${utcStamp(params.nowIso)}`);
  lines.push("If this was not you, sign in now, change your password and turn on two-factor authentication.");
  return lines;
}

/** Sends the alert after the response; a failure never affects the action. */
export function sendAccountSecurityNotice(userId: string, lines: string[]): void {
  deferTask("notify-account-security", () => notifyUser(userId, "security", lines));
}
