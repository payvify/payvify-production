import { NextResponse } from "next/server";
import { checkRateLimit, logAdminAudit } from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp } from "@/lib/security";
import { runSystemCheck } from "@/lib/system-check";

/**
 * GET /api/admin/system-check: runs the read-only system check (see
 * src/lib/system-check.ts) and returns its report as JSON. Super admins only,
 * at most 6 runs a minute per admin: every run probes RPC endpoints and price
 * sources. Each run is recorded in the admin audit log with its counts.
 */

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const NO_STORE = { "Cache-Control": "no-store, max-age=0" } as const;

const RUNS_PER_MINUTE = 6;

export async function GET(request: Request) {
  let guard: Awaited<ReturnType<typeof verifySuperAdminRequest>>;
  try {
    guard = await verifySuperAdminRequest();
  } catch (err) {
    console.error(
      "[Payvify System Check] Admin session could not be checked:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "Your session could not be checked because the database did not answer. Try again in a moment." },
      { status: 503, headers: NO_STORE }
    );
  }
  if (!guard.authorized) return guard.response;

  let limit: Awaited<ReturnType<typeof checkRateLimit>>;
  try {
    limit = await checkRateLimit(`admin_system_check:${guard.auth.user.id}`, RUNS_PER_MINUTE, 60_000);
  } catch (err) {
    console.error(
      "[Payvify System Check] Rate limit could not be checked:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "The system check could not start because the database did not answer. Try again in a moment." },
      { status: 503, headers: NO_STORE }
    );
  }
  if (!limit.allowed) {
    const retryAfterSeconds = Math.max(1, Math.ceil((limit.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      {
        error: `The system check can run ${RUNS_PER_MINUTE} times a minute. Wait ${retryAfterSeconds} seconds and run it again.`,
      },
      { status: 429, headers: { ...NO_STORE, "Retry-After": String(retryAfterSeconds) } }
    );
  }

  const report = await runSystemCheck({ adminUserId: guard.auth.user.id });

  try {
    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "RUN_SYSTEM_CHECK",
      target: "system_check",
      details: {
        overall: report.overall,
        ok: report.counts.ok,
        warn: report.counts.warn,
        fail: report.counts.fail,
        info: report.counts.info,
        duration_ms: report.durationMs,
        failed_checks: report.categories
          .flatMap((c) => c.checks)
          .filter((c) => c.status === "fail")
          .map((c) => c.id)
          .slice(0, 20),
      },
      ipAddress: extractClientIp(request.headers),
      userAgent: request.headers.get("user-agent"),
    });
  } catch (err) {
    // The report is still returned; a failed audit write is logged, not shown.
    console.error(
      "[Payvify System Check] Audit log write failed:",
      err instanceof Error ? err.message : err
    );
  }

  return NextResponse.json(report, { headers: NO_STORE });
}
