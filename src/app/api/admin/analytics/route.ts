import { NextResponse } from "next/server";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { parseAnalyticsRange } from "@/lib/analytics";
import { getVisitAnalytics } from "@/lib/analytics-store";

export const dynamic = "force-dynamic";

/** Visit statistics for the admin page when its date range changes. */
export async function GET(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const days = parseAnalyticsRange(new URL(request.url).searchParams.get("days"));
  try {
    const report = await getVisitAnalytics(days);
    return NextResponse.json(report, {
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (err) {
    console.error(
      "[Payvify Analytics] Report failed:",
      err instanceof Error ? err.message : err
    );
    return NextResponse.json(
      { error: "Visit statistics could not be loaded. Try again in a moment." },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
