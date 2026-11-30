import { NextResponse } from "next/server";
import { isAuthorizedCronRequest, unauthorizedCronResponse } from "../_lib/auth";
import { SWEEP_ROUTE_TIMINGS, runPaymentSweep } from "../_lib/payment-sweep";
import { recordCronRun } from "../_lib/run-record";

/**
 * The payment sweep, run every 15 minutes by the `payment-sweep` schedule in
 * vercel.json: expires overdue invoices, finds payments nobody was watching
 * for, and retries merchant webhooks. It sends no operator alert (low gas and
 * the like are checked by the daily maintenance only).
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return unauthorizedCronResponse();
  }

  const startedAt = Date.now();
  const startedAtIso = new Date(startedAt).toISOString();
  let body: Record<string, unknown>;

  try {
    const report = await runPaymentSweep({ startedAt, timings: SWEEP_ROUTE_TIMINGS });
    body = { ...report, startedAt: startedAtIso };
  } catch (err) {
    console.error(
      "[Payvify Cron] Payment sweep failed:",
      err instanceof Error ? err.message : err
    );
    body = {
      ok: false,
      startedAt: startedAtIso,
      error: (err instanceof Error ? err.message : String(err)).slice(0, 300),
    };
  }
  body.durationMs = Date.now() - startedAt;

  await recordCronRun("sweep", startedAtIso, body);

  return NextResponse.json(body, {
    status: body.ok === true ? 200 : 500,
    headers: { "Cache-Control": "no-store, max-age=0" },
  });
}
