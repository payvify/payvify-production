import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
  logAdminAudit,
  logSecurityEvent,
  query,
  withTransaction,
  type GuideRow,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp } from "@/lib/security";

async function listAllGuidesAdmin(): Promise<GuideRow[]> {
  return await query<GuideRow>(
    `SELECT * FROM guides
     ORDER BY CASE learning_track
       WHEN 'fundamentals' THEN 1
       WHEN 'merchants' THEN 2
       WHEN 'developers' THEN 3
       WHEN 'security' THEN 4
       ELSE 5
     END ASC, track_order ASC`
  );
}

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  return NextResponse.json({ guides: await listAllGuidesAdmin() });
}

const GuideAdminPatchSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("publish_now"),
    id: z.string().min(3),
  }),
  z.object({
    action: z.literal("update_schedule"),
    id: z.string().min(3),
    publish_status: z.enum(["published", "scheduled", "draft"]),
    scheduled_for: z.string().max(64).optional().nullable(),
  }),
  z.object({
    action: z.literal("auto_drip"),
    ids: z.array(z.string().min(3)).min(1).max(100),
    start_date_iso: z.string().min(10),
    interval_days: z.number().int().min(1).max(30).default(3),
  }),
]);

export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = GuideAdminPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid guide schedule payload." },
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const ip = extractClientIp(request.headers);

  if (parsed.data.action === "publish_now") {
    await execute(
      `UPDATE guides
       SET publish_status = 'published',
           scheduled_for = NULL,
           updated_at = $1
       WHERE id = $2`,
      [now, parsed.data.id]
    );

    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "PUBLISH_NOW_GUIDE",
      target: parsed.data.id,
      details: { id: parsed.data.id, published_at: now },
      ipAddress: ip,
    });
  } else if (parsed.data.action === "update_schedule") {
    const schedIso =
      parsed.data.publish_status === "scheduled" && parsed.data.scheduled_for
        ? new Date(parsed.data.scheduled_for).toISOString()
        : null;

    await execute(
      `UPDATE guides
       SET publish_status = $1,
           scheduled_for = $2,
           updated_at = $3
       WHERE id = $4`,
      [parsed.data.publish_status, schedIso, now, parsed.data.id]
    );

    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "SCHEDULE_GUIDE",
      target: parsed.data.id,
      details: {
        id: parsed.data.id,
        publish_status: parsed.data.publish_status,
        scheduled_for: schedIso,
      },
      ipAddress: ip,
    });
  } else {
    const startMs = Date.parse(parsed.data.start_date_iso);
    if (!Number.isFinite(startMs)) {
      return NextResponse.json(
        { error: "Invalid start_date_iso timestamp." },
        { status: 400 }
      );
    }

    const stepMs = parsed.data.interval_days * 86_400_000;
    const targetIds = parsed.data.ids;

    await withTransaction(async (client) => {
      for (let idx = 0; idx < targetIds.length; idx++) {
        const slotIso = new Date(startMs + idx * stepMs).toISOString();
        await client.query(
          `UPDATE guides
           SET publish_status = 'scheduled',
               scheduled_for = $1,
               updated_at = $2
           WHERE id = $3`,
          [slotIso, now, targetIds[idx]]
        );
      }
    });

    await logAdminAudit({
      adminUserId: guard.auth.user.id,
      adminUsername: guard.auth.user.username,
      action: "AUTO_DRIP_SCHEDULE_GUIDES",
      target: "guides",
      details: {
        scheduled_count: parsed.data.ids.length,
        start_date_iso: new Date(startMs).toISOString(),
        interval_days: parsed.data.interval_days,
      },
      ipAddress: ip,
    });

    await logSecurityEvent({
      userId: guard.auth.user.id,
      eventType: "ADMIN_GUIDES_AUTO_DRIP_SCHEDULED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "info",
      details: `Auto-drip scheduled ${parsed.data.ids.length} guides every ${parsed.data.interval_days} day(s).`,
    });
  }

  return NextResponse.json({
    updated: true,
    guides: await listAllGuidesAdmin(),
  });
}
