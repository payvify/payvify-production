import { classifyBrowser } from "@/lib/analytics";
import { isCloudflareIp } from "@/lib/client-ip";
// Types only (nothing is loaded at run time): the compiler checks that every
// event the admin side writes to a merchant's log has a label here.
import type { ADMIN_CONSOLE_IP_LABEL, MERCHANT_TIMELINE_EVENTS } from "@/lib/admin-merchant-detail";

/**
 * How /dashboard/security reads security_logs: which events are sign-ins,
 * which are account activity, what to call them, and what a user agent says
 * about the browser and system. Pure (no database, no framework).
 */

export const SECURITY_PAGE_SIZE = 20;

/**
 * The `ip_address` of the rows Payvify support's actions write to the
 * merchant's own log (logMerchantTimelineEvent): the operator's address stays
 * in the admin audit log. Such a row is never a sign-in, and the page shows
 * "Payvify support" instead of an address.
 */
export const SUPPORT_IP_LABEL: typeof ADMIN_CONSOLE_IP_LABEL = "admin-console";

/** Sign-ins that opened a session. */
export const LOGIN_SUCCESS_EVENTS = [
  "LOGIN_SUCCESS",
  "LOGIN_2FA_VERIFIED",
  "LOGIN_ADMIN_2FA_ENROLLMENT_REQUIRED",
] as const;

/** Refused sign-ins recorded under the account; any LOGIN_FAILED_* counts too. */
export const LOGIN_FAILURE_EVENTS = ["LOGIN_2FA_FAILED", "LOGIN_2FA_LOCKED", "LOGIN_BLOCKED_BANNED"] as const;

/** Prefix of every refused password or key at sign-in (LOGIN_FAILED_BAD_CREDENTIALS, ...). */
export const LOGIN_FAILED_PREFIX = "LOGIN_FAILED_";

export type LoginOutcome = "success" | "failure" | "locked";

export interface LoginEventMeta {
  outcome: LoginOutcome;
  label: string;
}

/** What a sign-in event means for the person, or null when it is not one. */
export function describeLoginEvent(eventType: string): LoginEventMeta | null {
  switch (eventType) {
    case "LOGIN_SUCCESS":
      return { outcome: "success", label: "Signed in" };
    case "LOGIN_2FA_VERIFIED":
      return { outcome: "success", label: "Signed in with a 2FA code" };
    case "LOGIN_ADMIN_2FA_ENROLLMENT_REQUIRED":
      return { outcome: "success", label: "Signed in (2FA setup required)" };
    case "LOGIN_2FA_FAILED":
      return { outcome: "failure", label: "Wrong 2FA code" };
    case "LOGIN_2FA_LOCKED":
      return { outcome: "locked", label: "Blocked after wrong 2FA codes" };
    case "LOGIN_BLOCKED_BANNED":
      return { outcome: "locked", label: "Refused: account suspended" };
    default:
      if (eventType === "LOGIN_FAILED_BAD_CREDENTIALS") {
        return { outcome: "failure", label: "Wrong password or personal access key" };
      }
      if (eventType.startsWith(LOGIN_FAILED_PREFIX)) {
        return { outcome: "failure", label: "Sign-in refused" };
      }
      return null;
  }
}

export type ActivityCategory = "wallets" | "keys" | "webhooks" | "two_factor" | "telegram" | "password" | "account";

export interface ActivityEventMeta {
  label: string;
  category: ActivityCategory;
  /** A refusal or a block, shown in rose. */
  refused?: boolean;
  /** Done by Payvify support from the admin console, not from the account. */
  bySupport?: boolean;
}

type SupportEventType = (typeof MERCHANT_TIMELINE_EVENTS)[keyof typeof MERCHANT_TIMELINE_EVENTS];

/**
 * What Payvify support changed on the account (MERCHANT_TIMELINE_EVENTS in
 * admin-merchant-detail.ts, written under the merchant's own user id). Keyed by
 * exactly those event types: a new one does not compile until it has a label.
 */
export const SUPPORT_ACTIVITY_EVENTS: Readonly<Record<SupportEventType, ActivityEventMeta>> = {
  ADMIN_ACCOUNT_BANNED: { label: "Account suspended by Payvify support", category: "account", refused: true, bySupport: true },
  ADMIN_ACCOUNT_REINSTATED: { label: "Account reinstated by Payvify support", category: "account", bySupport: true },
  ADMIN_ACCOUNT_VERIFIED: { label: "Account verified by Payvify support", category: "account", bySupport: true },
  ADMIN_ACCOUNT_UNVERIFIED: { label: "Verified badge removed by Payvify support", category: "account", bySupport: true },
  ADMIN_ACCOUNT_2FA_RESET: {
    label: "Two-factor authentication turned off by Payvify support",
    category: "two_factor",
    bySupport: true,
  },
  ADMIN_STORE_API_KEY_ROTATED: { label: "API key replaced by Payvify support", category: "keys", bySupport: true },
  ADMIN_STORE_WEBHOOK_SECRET_ROTATED: {
    label: "Webhook secret replaced by Payvify support",
    category: "keys",
    bySupport: true,
  },
  ADMIN_DIRECT_SETTLEMENT_CHANGED: {
    label: "Direct EVM settlement changed by Payvify support",
    category: "account",
    bySupport: true,
  },
  ADMIN_FEE_BALANCE_ADJUSTED: { label: "Fee balance adjusted by Payvify support", category: "account", bySupport: true },
  ADMIN_FEE_BALANCE_LIMIT_CHANGED: {
    label: "Fee balance limit changed by Payvify support",
    category: "account",
    bySupport: true,
  },
  ADMIN_EMAIL_REVEALED: { label: "Email address viewed by Payvify support", category: "account", bySupport: true },
};

/**
 * The account activity the page lists: payout wallets, API keys and webhook
 * secrets, webhook URL and tests, two-factor authentication, Telegram, the
 * password and the account itself, and every change Payvify support made to
 * the account.
 */
export const ACCOUNT_ACTIVITY_EVENTS: Readonly<Record<string, ActivityEventMeta>> = {
  USER_REGISTERED: { label: "Account created", category: "account" },
  MERCHANT_STORE_CREATED: { label: "Store created", category: "account" },
  MERCHANT_STORE_AML_WALLET_BLOCKED: { label: "Store refused by address screening", category: "wallets", refused: true },
  MERCHANT_PAYOUT_WALLET_UPDATED: { label: "Payout wallets changed", category: "wallets" },
  MERCHANT_WALLET_LOCK_REJECTED: { label: "Payout wallet change refused: wrong code", category: "wallets", refused: true },
  MERCHANT_PAYOUT_AML_BLOCKED: { label: "Payout wallet refused by address screening", category: "wallets", refused: true },
  AFFILIATE_PAYOUT_WALLET_UPDATED: { label: "Affiliate payout wallet changed", category: "wallets" },
  AFFILIATE_WALLET_LOCK_REJECTED: { label: "Affiliate wallet change refused: wrong code", category: "wallets", refused: true },
  AFFILIATE_AML_PAYOUT_WALLET_BLOCKED: {
    label: "Affiliate wallet refused by address screening",
    category: "wallets",
    refused: true,
  },
  MERCHANT_API_SECRET_REVEALED: { label: "API key or webhook secret shown", category: "keys" },
  MERCHANT_API_SECRET_REVEAL_REJECTED: { label: "Showing a secret refused: wrong code", category: "keys", refused: true },
  MERCHANT_API_KEY_ROTATED: { label: "API key rotated", category: "keys" },
  MERCHANT_WEBHOOK_SECRET_ROTATED: { label: "Webhook secret rotated", category: "keys" },
  MERCHANT_API_SECRET_ROTATE_REJECTED: { label: "Rotation refused: wrong code", category: "keys", refused: true },
  MERCHANT_CALLBACK_URL_UPDATED: { label: "Webhook URL changed", category: "webhooks" },
  MERCHANT_WEBHOOK_TEST_SENT: { label: "Test webhook sent", category: "webhooks" },
  USER_2FA_ENABLED: { label: "Two-factor authentication turned on", category: "two_factor" },
  USER_2FA_DISABLED: { label: "Two-factor authentication turned off", category: "two_factor" },
  USER_2FA_REBOUND: { label: "Two-factor codes moved to another chat", category: "two_factor" },
  USER_2FA_REBIND_REJECTED: { label: "Moving two-factor codes refused: wrong code", category: "two_factor", refused: true },
  USER_2FA_DISABLE_REJECTED: { label: "Turning off 2FA refused: wrong code", category: "two_factor", refused: true },
  TELEGRAM_LINKED: { label: "Telegram connected", category: "telegram" },
  TELEGRAM_UNLINKED: { label: "Telegram disconnected", category: "telegram" },
  TELEGRAM_CHAT_SWITCHED: { label: "Telegram moved to another chat", category: "telegram" },
  TELEGRAM_SWITCH_REJECTED: { label: "Moving Telegram refused: wrong code", category: "telegram", refused: true },
  TELEGRAM_LINK_PENDING: { label: "New Telegram chat waiting for confirmation", category: "telegram" },
  USER_PASSWORD_CHANGED: { label: "Password changed", category: "password" },
  USER_PASSWORD_CHANGE_REJECTED: { label: "Password change refused", category: "password", refused: true },
  ...SUPPORT_ACTIVITY_EVENTS,
};

export const ACCOUNT_ACTIVITY_EVENT_TYPES: readonly string[] = Object.keys(ACCOUNT_ACTIVITY_EVENTS);

export function describeActivityEvent(eventType: string): ActivityEventMeta {
  return ACCOUNT_ACTIVITY_EVENTS[eventType] ?? { label: eventType, category: "account" };
}

/** A row written by a Payvify support action rather than from the account itself. */
export function isSupportActivity(row: { event_type: string; ip_address: string | null | undefined }): boolean {
  return (row.ip_address || "").trim() === SUPPORT_IP_LABEL || describeActivityEvent(row.event_type).bySupport === true;
}

/** The operating system a user agent names; "Unknown" when it names none. */
export function classifyOperatingSystem(userAgent: string | null | undefined): string {
  const ua = (userAgent || "").slice(0, 512);
  if (!ua.trim()) return "Unknown";
  if (/windows phone/i.test(ua)) return "Windows Phone";
  if (/windows nt|windows/i.test(ua)) return "Windows";
  if (/iphone|ipad|ipod/i.test(ua)) return "iOS";
  if (/android/i.test(ua)) return "Android";
  if (/cros/i.test(ua)) return "ChromeOS";
  if (/macintosh|mac os x/i.test(ua)) return "macOS";
  if (/linux|x11/i.test(ua)) return "Linux";
  return "Unknown";
}

export interface UserAgentSummary {
  browser: string;
  os: string;
}

/**
 * Browser and system from a user agent. Clients that are not browsers (an
 * API tool, a script) have no "Mozilla/" token and are called "Other client".
 */
export function describeUserAgent(userAgent: string | null | undefined): UserAgentSummary {
  const ua = (userAgent || "").trim();
  if (!ua) return { browser: "Unknown", os: "Unknown" };
  const isBrowser = /mozilla\/|^opera\//i.test(ua);
  const browser = isBrowser ? classifyBrowser(ua) : "Other client";
  return { browser: browser === "Other" ? "Other browser" : browser, os: classifyOperatingSystem(ua) };
}

/**
 * Note for an address that belongs to Cloudflare: sign-ins recorded before
 * the visitor's own address was available hold the Cloudflare edge instead.
 */
export function ipAddressNote(ip: string | null | undefined): string | null {
  const value = (ip || "").trim();
  if (!value) return "Not recorded";
  return isCloudflareIp(value) ? "Cloudflare edge address (recorded before visitor addresses were available)" : null;
}

export interface IpAddressDisplay {
  /** What the IP address column shows. */
  text: string;
  /** True for a network address (shown in a monospace font). */
  isAddress: boolean;
  /** A line under it, or null. */
  note: string | null;
}

/**
 * The IP address column: the address with its Cloudflare note, "Payvify
 * support" for a support action (never the internal "admin-console" marker),
 * or "Unknown" when nothing was recorded.
 */
export function describeIpAddress(ip: string | null | undefined): IpAddressDisplay {
  const value = (ip || "").trim();
  if (!value) return { text: "Unknown", isAddress: false, note: null };
  if (value === SUPPORT_IP_LABEL) return { text: "Payvify support", isAddress: false, note: null };
  return { text: value, isAddress: true, note: ipAddressNote(value) };
}

/**
 * "j***@example.com": the first character of the name and the full domain,
 * enough to recognise the address and not enough to use it.
 */
export function maskEmail(email: string | null | undefined): string {
  const value = (email || "").trim();
  const at = value.lastIndexOf("@");
  if (at < 1 || at === value.length - 1) return value ? "***" : "";
  const name = value.slice(0, at);
  const domain = value.slice(at + 1);
  return `${[...name][0]}***@${domain}`;
}
