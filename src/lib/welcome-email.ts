import { checkRateLimit, logSecurityEvent } from "./db";
import { sendTransactionalEmail } from "./mailer";
import { getRuntimeConfig } from "./runtime-config";
import { sha256Hex } from "./security";
import { buildWelcomeEmail, type WelcomeEmailContent } from "./welcome-email-template";

/**
 * The welcome email sent after a merchant registers with an email address.
 *
 * The address is not verified, so anyone can type someone else's into the form.
 * Two limits keep that from turning payvify.io into a way to mail strangers:
 * one welcome email per address per day, and a ceiling per hour for everyone.
 * Every outcome is written to the security log, without the address itself.
 */

export const WELCOME_EMAIL_PER_ADDRESS = { max: 1, windowMs: 24 * 60 * 60_000 };
export const WELCOME_EMAIL_PER_HOUR = { max: 30, windowMs: 60 * 60_000 };

export type WelcomeEmailOutcome = "sent" | "failed" | "disabled" | "no_api_key" | "rate_limited";

/** Removes email addresses from text that goes into a log. */
export function scrubEmailAddresses(text: string): string {
  return text.replace(/[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[A-Za-z]{2,}/g, "[address]");
}

function appBaseUrl(): string {
  return process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io";
}

export async function buildWelcomeEmailFor(params: {
  username: string;
  userId: string;
  storeId: string;
  email: string;
  registeredAt: string;
  preview?: boolean;
}): Promise<WelcomeEmailContent> {
  const runtime = await getRuntimeConfig();
  return buildWelcomeEmail(
    {
      username: params.username,
      userId: params.userId,
      storeId: params.storeId,
      email: params.email,
      registeredAt: params.registeredAt,
      feePercent: runtime.effectiveFeePercent,
      // A new account has no limit of its own yet: the platform-wide one applies.
      feeBalanceLimitUsd: runtime.feeBalanceLimitUsd,
    },
    { baseUrl: appBaseUrl(), preview: params.preview }
  );
}

export async function sendWelcomeEmailAfterRegistration(params: {
  to: string;
  username: string;
  userId: string;
  storeId: string;
  registeredAt: string;
  ipAddress: string;
  userAgent?: string | null;
}): Promise<WelcomeEmailOutcome> {
  const runtime = await getRuntimeConfig();
  if (!runtime.welcomeEmailEnabled) return "disabled";
  if (!runtime.resendApiKey) return "no_api_key";

  const to = params.to.trim();
  const log = (eventType: string, severity: "info" | "warning", details: string) =>
    logSecurityEvent({
      userId: params.userId,
      eventType,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      severity,
      details: scrubEmailAddresses(details),
    });

  const perAddress = await checkRateLimit(
    `welcome_email:${sha256Hex(to.toLowerCase())}`,
    WELCOME_EMAIL_PER_ADDRESS.max,
    WELCOME_EMAIL_PER_ADDRESS.windowMs
  );
  if (!perAddress.allowed) {
    await log(
      "WELCOME_EMAIL_RATE_LIMITED",
      "warning",
      "Welcome email not sent: this address already received one in the last 24 hours."
    );
    return "rate_limited";
  }
  const perHour = await checkRateLimit(
    "welcome_email:all",
    WELCOME_EMAIL_PER_HOUR.max,
    WELCOME_EMAIL_PER_HOUR.windowMs
  );
  if (!perHour.allowed) {
    await log(
      "WELCOME_EMAIL_RATE_LIMITED",
      "warning",
      `Welcome email not sent: the limit of ${WELCOME_EMAIL_PER_HOUR.max} welcome emails per hour was reached.`
    );
    return "rate_limited";
  }

  const content = await buildWelcomeEmailFor({
    username: params.username,
    userId: params.userId,
    storeId: params.storeId,
    email: to,
    registeredAt: params.registeredAt,
  });
  const result = await sendTransactionalEmail({
    to,
    ...content,
    category: "welcome",
    idempotencyKey: `welcome-${params.userId}`,
  });

  if (result.status === "sent") {
    await log("WELCOME_EMAIL_SENT", "info", `Welcome email accepted by Resend (id ${result.providerId || "unknown"}).`);
    return "sent";
  }
  if (result.status === "skipped_no_api_key") return "no_api_key";
  await log("WELCOME_EMAIL_FAILED", "warning", `Welcome email could not be sent: ${result.error || "unknown error"}`);
  return "failed";
}
