import { NextResponse } from "next/server";
import { queryOne } from "@/lib/db";
import { buildLiveContentWhereClause } from "@/lib/content-visibility";

export const dynamic = "force-dynamic";

export async function GET() {
  const start = Date.now();
  try {
    await queryOne<{ ok: number }>("SELECT 1 AS ok");
    const { clause: blogLiveClause, nowIso } = buildLiveContentWhereClause(
      undefined,
      1
    );
    const { clause: guideLiveClause } = buildLiveContentWhereClause(
      undefined,
      1
    );

    const counts = await queryOne<{
      guides_live: number;
      blog_total: number;
      blog_live: number;
    }>(
      `SELECT
        (SELECT COUNT(*)::int FROM guides WHERE ${guideLiveClause}) AS guides_live,
        (SELECT COUNT(*)::int FROM blog_posts) AS blog_total,
        (SELECT COUNT(*)::int FROM blog_posts WHERE is_published = 1 AND ${blogLiveClause}) AS blog_live`,
      [nowIso]
    );

    return NextResponse.json(
      {
        ok: true,
        status: "ok",
        database: "postgresql",
        latencyMs: Date.now() - start,
        guidesLive: Number(counts?.guides_live ?? 0),
        blogTotal: Number(counts?.blog_total ?? 0),
        blogLive: Number(counts?.blog_live ?? 0),
      },
      {
        status: 200,
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        database: "postgresql",
        latencyMs: Date.now() - start,
        error: "Database health check failed",
      },
      {
        status: 503,
        headers: {
          "Cache-Control": "no-store, max-age=0",
        },
      }
    );
  }
}
