import { NextResponse } from "next/server";
import { timingSafeEqualStrings } from "@/lib/security";

/**
 * Whether a request comes from Vercel's scheduler. The daily cron job and the
 * 15-minute payment sweep schedule both send `Authorization: Bearer
 * <CRON_SECRET>` when the variable is set in the project. That shared secret
 * is the only accepted proof: the `x-vercel-cron` header and the user agent can
 * be sent by anyone.
 *
 * Without CRON_SECRET the routes are closed in production (every request is
 * refused, so nothing runs: the variable must be set) and open for local
 * development.
 */
export function isAuthorizedCronRequest(
  request: Request,
  env: Record<string, string | undefined> = process.env
): boolean {
  const configuredSecret = (env.CRON_SECRET || "").trim();
  const authHeader = (request.headers.get("authorization") || "").trim();

  if (configuredSecret) {
    return timingSafeEqualStrings(authHeader, `Bearer ${configuredSecret}`);
  }

  return env.NODE_ENV !== "production";
}

export function unauthorizedCronResponse(): NextResponse {
  return NextResponse.json(
    { ok: false, error: "Unauthorized cron invocation." },
    { status: 401, headers: { "Cache-Control": "no-store, max-age=0" } }
  );
}
