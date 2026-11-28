import { NextResponse } from "next/server";
import { execute, expireOverdueInvoices, query } from "@/lib/db";
import { timingSafeEqualStrings } from "@/lib/security";
import { dispatchInvoiceWebhook } from "@/lib/webhooks";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_WEBHOOK_ATTEMPTS = 5;
const MAX_RETRIES_PER_CRON_RUN = 25;

/**
 * Exponential webhook backoff schedule in minutes based on completed attempts:
 * Attempt 1 failed -> wait 2 min before Attempt 2
 * Attempt 2 failed -> wait 10 min before Attempt 3
 * Attempt 3 failed -> wait 30 min before Attempt 4
 * Attempt 4 failed -> wait 120 min before Attempt 5
 */
function requiredBackoffMsForAttempts(completedAttempts: number): number {
  if (completedAttempts <= 1) return 2 * 60_000;
  if (completedAttempts === 2) return 10 * 60_000;
  if (completedAttempts === 3) return 30 * 60_000;
  return 120 * 60_000;
}

function isAuthorizedCronRequest(request: Request): boolean {
  const configuredSecret = (process.env.CRON_SECRET || "").trim();
  const authHeader = (request.headers.get("authorization") || "").trim();
  const vercelCronHeader = (request.headers.get("x-vercel-cron") || "").trim();

  if (configuredSecret) {
    return timingSafeEqualStrings(authHeader, `Bearer ${configuredSecret}`);
  }

  if (vercelCronHeader === "1" || vercelCronHeader.toLowerCase() === "true") {
    return true;
  }

  // Fail closed in production when neither CRON_SECRET nor x-vercel-cron is present
  if (process.env.NODE_ENV === "production") {
    return false;
  }

  return true;
}

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return NextResponse.json(
      { ok: false, error: "Unauthorized cron invocation." },
      { status: 401 }
    );
  }

  const startedAt = Date.now();
  const nowIso = new Date(startedAt).toISOString();

  // 1. Expire overdue pending invoices
  const expireRes = await execute(
    `UPDATE invoices
     SET status = 'expired'
     WHERE status = 'pending' AND expires_at <= $1`,
    [nowIso]
  );
  await expireOverdueInvoices();

  // 2. Retry failed merchant webhooks (success = 0, attempt_number < 5) with exponential backoff
  const failedCandidates = await query<{
    invoice_id: string;
    total_attempts: number;
    latest_created_at: string;
  }>(
    `SELECT
       latest.invoice_id,
       stats.total_attempts,
       latest.created_at AS latest_created_at
     FROM (
       SELECT DISTINCT ON (invoice_id)
         invoice_id,
         success,
         attempt_number,
         created_at
       FROM webhook_logs
       ORDER BY invoice_id, attempt_number DESC, created_at DESC
     ) latest
     INNER JOIN (
       SELECT
         invoice_id,
         COUNT(*)::int AS total_attempts,
         MAX(success)::int AS any_success
       FROM webhook_logs
       GROUP BY invoice_id
     ) stats ON stats.invoice_id = latest.invoice_id
     WHERE latest.success = 0
       AND stats.any_success = 0
       AND stats.total_attempts < $1
     ORDER BY latest.created_at ASC
     LIMIT $2`,
    [MAX_WEBHOOK_ATTEMPTS, MAX_RETRIES_PER_CRON_RUN * 2]
  );

  let attempted = 0;
  let succeeded = 0;
  let failed = 0;
  let skippedBackoff = 0;

  for (const candidate of failedCandidates) {
    if (attempted >= MAX_RETRIES_PER_CRON_RUN) break;

    const lastMs = Date.parse(candidate.latest_created_at);
    const backoffMs = requiredBackoffMsForAttempts(
      Number(candidate.total_attempts)
    );
    if (Number.isFinite(lastMs) && Date.now() - lastMs < backoffMs) {
      skippedBackoff++;
      continue;
    }

    attempted++;
    const dispatchRes = await dispatchInvoiceWebhook(candidate.invoice_id);
    if (dispatchRes.success) {
      succeeded++;
    } else {
      failed++;
    }
  }

  // 3. Purge expired rate_limits and expired/consumed otp_challenges
  const rateLimitPurge = await execute(
    "DELETE FROM rate_limits WHERE reset_at < $1",
    [startedAt]
  );
  const otpPurge = await execute(
    "DELETE FROM otp_challenges WHERE expires_at < $1 OR (consumed = 1 AND expires_at < $2)",
    [startedAt, startedAt + 5 * 60_000]
  );

  return NextResponse.json(
    {
      ok: true,
      timestamp: nowIso,
      durationMs: Date.now() - startedAt,
      expiredInvoices: expireRes.rowCount,
      webhookRetries: {
        attempted,
        succeeded,
        failed,
        skippedBackoff,
      },
      purgedRateLimits: rateLimitPurge.rowCount,
      purgedOtpChallenges: otpPurge.rowCount,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
