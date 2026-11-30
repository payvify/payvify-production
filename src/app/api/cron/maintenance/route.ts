import { NextResponse } from "next/server";
import { execute, getSystemSetting } from "@/lib/db";
import { inspectDeployerGasBalances } from "@/lib/deployer-gas";
import { sendAdminTelegramAlert } from "@/lib/runtime-config";
import { utcDay } from "@/lib/analytics";
import { deleteAnalyticsSaltsBefore, purgeExpiredPageViews } from "@/lib/analytics-store";
import { isAuthorizedCronRequest, unauthorizedCronResponse } from "../_lib/auth";
import { MAINTENANCE_SWEEP_TIMINGS, runPaymentSweep } from "../_lib/payment-sweep";
import { cronRunSettingKeys, parseCronRunTime, recordCronRun } from "../_lib/run-record";

/**
 * Daily maintenance (03:00 UTC, the `crons` entry in vercel.json): one more
 * payment sweep besides the 15-minute schedule (skipped while a sweep is
 * running), the operator's low-gas alert, and housekeeping of rate limits,
 * one-time codes and visit statistics.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The gas check starts only this early in the run, and gets this long. */
const GAS_CHECK_LATEST_START_MS = 46_000;
const GAS_CHECK_TIMEOUT_MS = 8_000;

function errorText(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).slice(0, 240);
}

async function withTimeout<T>(work: Promise<T>, timeoutMs: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return unauthorizedCronResponse();
  }

  const startedAt = Date.now();
  const startedAtIso = new Date(startedAt).toISOString();
  const errors: string[] = [];
  const body: Record<string, unknown> = { ok: true, startedAt: startedAtIso, timestamp: startedAtIso };

  // When the 15-minute sweep last ran: an old time means its schedule stopped.
  try {
    const lastSweepMs = parseCronRunTime(
      await getSystemSetting(cronRunSettingKeys("sweep").lastRunAt, "")
    );
    body.sweepLastRunAt = lastSweepMs === null ? null : new Date(lastSweepMs).toISOString();
  } catch (err) {
    errors.push(`read last sweep: ${errorText(err)}`);
  }

  // 1-3. Expiry, payment sweep and webhook retries (see payment-sweep.ts).
  try {
    const sweep = await runPaymentSweep({ startedAt, timings: MAINTENANCE_SWEEP_TIMINGS });
    if (sweep.skipped) body.sweepSkipped = sweep.skipped;
    body.expiredInvoices = sweep.expiredInvoices ?? 0;
    body.paymentSweep = sweep.paymentSweep ?? null;
    body.webhookRetries = sweep.webhookRetries ?? null;
    if (sweep.errors?.length) errors.push(...sweep.errors);
  } catch (err) {
    errors.push(`payment sweep: ${errorText(err)}`);
  }

  // 4. Gas wallets: the operator is told once a day when one is low.
  const lowGas: string[] = [];
  if (Date.now() < startedAt + GAS_CHECK_LATEST_START_MS) {
    try {
      const gas = await withTimeout(inspectDeployerGasBalances(), GAS_CHECK_TIMEOUT_MS);
      if (gas) {
        if (gas.configured) {
          lowGas.push(
            ...gas.chains
              .filter((c) => c.gas_status === "Low" || c.gas_status === "Empty")
              .map((c) => `${c.chain_name}: ${c.native_balance ?? "?"} ${c.native_symbol} (${c.gas_status})`)
          );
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
      } else {
        body.gasCheck = "timed out";
      }
    } catch {
      // The check is advisory; maintenance continues without it.
      body.gasCheck = "failed";
    }
  } else {
    body.gasCheck = "skipped: out of time";
  }
  body.lowGasWallets = lowGas;

  // 5. Expired rate limits and expired or used one-time codes.
  try {
    const rateLimitPurge = await execute("DELETE FROM rate_limits WHERE reset_at < $1", [startedAt]);
    body.purgedRateLimits = rateLimitPurge.rowCount;
  } catch (err) {
    errors.push(`purge rate limits: ${errorText(err)}`);
  }
  try {
    const otpPurge = await execute(
      "DELETE FROM otp_challenges WHERE expires_at < $1 OR (consumed = 1 AND expires_at < $2)",
      [startedAt, startedAt + 5 * 60_000]
    );
    body.purgedOtpChallenges = otpPurge.rowCount;
  } catch (err) {
    errors.push(`purge one-time codes: ${errorText(err)}`);
  }

  // 6. Visit counting: page views past the retention period, and earlier days'
  //    hash salts, which the first view of each day normally deletes already
  //    (a day without visits would otherwise leave the previous salt behind).
  try {
    body.purgedPageViews = await purgeExpiredPageViews(new Date(startedAt));
    body.purgedAnalyticsSalts = await deleteAnalyticsSaltsBefore(utcDay(new Date(startedAt)));
  } catch (err) {
    // Statistics housekeeping must never fail the payment maintenance above.
    console.error("[Payvify Cron] Visit statistics cleanup failed:", errorText(err));
    body.analyticsCleanup = "failed";
  }

  if (errors.length > 0) {
    body.ok = false;
    body.errors = errors;
  }
  body.durationMs = Date.now() - startedAt;

  await recordCronRun("maintenance", startedAtIso, body);

  return NextResponse.json(body, {
    status: body.ok === true ? 200 : 500,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
