import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
  logAdminAudit,
  logSecurityEvent,
  queryOne,
  type UserRow,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp } from "@/lib/security";

const MerchantModerationSchema = z.object({
  user_id: z.string().min(4),
  is_verified: z.boolean().optional(),
  status: z.enum(["active", "banned"]).optional(),
});

export async function PATCH(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = MerchantModerationSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid moderation payload." },
      { status: 400 }
    );
  }

  const target = await queryOne<UserRow>(
    "SELECT * FROM users WHERE id = $1",
    [parsed.data.user_id]
  );

  if (!target) {
    return NextResponse.json({ error: "User not found." }, { status: 404 });
  }

  if (target.id === guard.auth.user.id && parsed.data.status === "banned") {
    return NextResponse.json(
      { error: "You cannot ban your own Super Admin account." },
      { status: 400 }
    );
  }

  const nextVerified =
    parsed.data.is_verified !== undefined
      ? parsed.data.is_verified
        ? 1
        : 0
      : Number(target.is_verified);

  const nextStatus = parsed.data.status ?? target.status;
  const ip = extractClientIp(request.headers);

  await execute(
    "UPDATE users SET is_verified = $1, status = $2, updated_at = $3 WHERE id = $4",
    [nextVerified, nextStatus, new Date().toISOString(), target.id]
  );

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "MODERATE_MERCHANT",
    target: `${target.username} (${target.id})`,
    details: {
      status: nextStatus,
      is_verified: Boolean(nextVerified),
    },
    ipAddress: ip,
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_USER_MODERATION",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: nextStatus === "banned" ? "critical" : "info",
    details: `Moderated merchant "${target.username}": status=${nextStatus}, verified=${Boolean(nextVerified)}.`,
  });

  return NextResponse.json({ updated: true });
}
