import { NextResponse } from "next/server";
import { execute, expireOverdueInvoices, query } from "@/lib/db";
import { timingSafeEqualStrings } from "@/lib/security";
import { WEBHOOK_MAX_ATTEMPTS, dispatchInvoiceWebhook } from "@/lib/webhooks";
import { inspectDeployerGasBalances } from "@/lib/deployer-gas";
import { sendAdminTelegramAlert } from "@/lib/runtime-config";
import { sweepInvoicesAwaitingPayment } from "@/lib/invoice-verification";
import { utcDay } from "@/lib/analytics";
import { deleteAnalyticsSaltsBefore, purgeExpiredPageViews } from "@/lib/analytics-store";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_WEBHOOK_ATTEMPTS = WEBHOOK_MAX_ATTEMPTS;
const MAX_RETRIES_PER_CRON_RUN = 25;

/**
 * The function is killed at `maxDuration`. Each phase stops taking new work at
 * its own deadline so the later phases (and the response) always run.
 */
const SWEEP_BUDGET_MS = 25_000;
const WEBHOOK_BUDGET_MS = 45_000;

/**
 * Minimum wait before retrying a failed webhook, by completed attempts:
 * 2 min, 10 min, 30 min, then 2 h. A retry happens on the first run after the
 * wait has passed, so the effective cadence is the schedule of this route.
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

  // Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when the variable is
  // set. That shared secret is the only accepted proof: the `x-vercel-cron`
  // header can be sent by anyone and is not trusted.
  if (configuredSecret) {
    return timingSafeEqualStrings(authHeader, `Bearer ${configuredSecret}`);
  }

  // No secret configured: closed in production, open for local development.
  return process.env.NODE_ENV !== "production";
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

  // 1. Close invoices whose payment window has passed
  const expiredInvoices = await expireOverdueInvoices();

  // 2. Look for payments nobody was watching for: the payer closed the tab,
  //    paid by QR from another device, or paid just after the window closed.
  const sweep = await sweepInvoicesAwaitingPayment({
    maxInvoices: 40,
    deadlineMs: startedAt + SWEEP_BUDGET_MS,
  });

  // 3. Retry failed merchant webhooks (never succeeded, fewer than 5 attempts)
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
  let deferredForTime = 0;

  for (const candidate of failedCandidates) {
    if (attempted >= MAX_RETRIES_PER_CRON_RUN) break;
    if (Date.now() > startedAt + WEBHOOK_BUDGET_MS) {
      deferredForTime++;
      continue;
    }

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

  // 4. Gas wallets: the operator is told once per run when one is low.
  let lowGas: string[] = [];
  if (Date.now() < startedAt + WEBHOOK_BUDGET_MS + 8_000) {
    try {
      const gas = await inspectDeployerGasBalances();
      if (gas.configured) {
        lowGas = gas.chains
          .filter((c) => c.gas_status === "Low" || c.gas_status === "Empty")
          .map((c) => `${c.chain_name}: ${c.native_balance ?? "?"} ${c.native_symbol} (${c.gas_status})`);
      }
      if (gas.solana?.configured && (gas.solana.gas_status === "Low" || gas.solana.gas_status === "Empty")) {
        lowGas.push(`Solana: ${gas.solana.native_balance ?? "?"} SOL (${gas.solana.gas_status})`);
      }
      if (lowGas.length > 0) {
        await sendAdminTelegramAlert("lowGas", [
          "Gas wallets running low",
          ...lowGas,
          "Top them up before the next contract transaction.",
        ]);
      }
    } catch {
      // The check is advisory; maintenance continues without it.
    }
  }

  // 5. Purge expired rate_limits and expired/consumed otp_challenges
  const rateLimitPurge = await execute(
    "DELETE FROM rate_limits WHERE reset_at < $1",
    [startedAt]
  );
  const otpPurge = await execute(
    "DELETE FROM otp_challenges WHERE expires_at < $1 OR (consumed = 1 AND expires_at < $2)",
    [startedAt, startedAt + 5 * 60_000]
  );

  // 6. Visit counting: page views past the retention period, and earlier days'
  //    hash salts, which the first view of each day normally deletes already
  //    (a day without visits would otherwise leave the previous salt behind).
  let purgedPageViews = 0;
  let purgedAnalyticsSalts = 0;
  try {
    purgedPageViews = await purgeExpiredPageViews(new Date(startedAt));
    purgedAnalyticsSalts = await deleteAnalyticsSaltsBefore(utcDay(new Date(startedAt)));
  } catch (err) {
    // Statistics housekeeping must never fail the payment maintenance above.
    console.error(
      "[Payvify Cron] Visit statistics cleanup failed:",
      err instanceof Error ? err.message : err
    );
  }

  return NextResponse.json(
    {
      ok: true,
      timestamp: nowIso,
      durationMs: Date.now() - startedAt,
      expiredInvoices,
      paymentSweep: sweep,
      webhookRetries: {
        attempted,
        succeeded,
        failed,
        skippedBackoff,
        deferredForTime,
      },
      lowGasWallets: lowGas,
      purgedRateLimits: rateLimitPurge.rowCount,
      purgedOtpChallenges: otpPurge.rowCount,
      purgedPageViews,
      purgedAnalyticsSalts,
    },
    {
      status: 200,
      headers: {
        "Cache-Control": "no-store, max-age=0",
      },
    }
  );
}
