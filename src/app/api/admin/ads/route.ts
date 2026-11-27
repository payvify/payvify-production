import { NextResponse } from "next/server";
import { z } from "zod";
import {
  execute,
  logAdminAudit,
  logSecurityEvent,
  query,
  queryOne,
  type AdSlotRow,
} from "@/lib/db";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp } from "@/lib/security";

export async function GET() {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const slots = await query<AdSlotRow>(
    "SELECT * FROM ad_slots ORDER BY slot_key ASC"
  );

  return NextResponse.json({ slots });
}

const UpdateAdSlotSchema = z.object({
  slot_key: z.enum([
    "header_banner",
    "checkout_top",
    "checkout_verifying",
    "checkout_bottom",
    "blog_sidebar",
    "footer_banner",
  ]),
  html_code: z.string().max(15000),
  is_enabled: z.boolean(),
  requires_consent: z.boolean().optional(),
  reset_impressions: z.boolean().optional(),
});

export async function PUT(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = UpdateAdSlotSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid ad slot payload." },
      { status: 400 }
    );
  }

  const existing = await queryOne<{ requires_consent: number }>(
    "SELECT requires_consent FROM ad_slots WHERE slot_key = $1",
    [parsed.data.slot_key]
  );

  const nextRequiresConsent =
    parsed.data.requires_consent !== undefined
      ? parsed.data.requires_consent
        ? 1
        : 0
      : Number(existing?.requires_consent ?? 0);

  const now = new Date().toISOString();
  const ip = extractClientIp(request.headers);

  if (parsed.data.reset_impressions) {
    await execute(
      `UPDATE ad_slots
       SET html_code = $1, is_enabled = $2, requires_consent = $3, impressions = 0, updated_at = $4
       WHERE slot_key = $5`,
      [
        parsed.data.html_code,
        parsed.data.is_enabled ? 1 : 0,
        nextRequiresConsent,
        now,
        parsed.data.slot_key,
      ]
    );
  } else {
    await execute(
      `UPDATE ad_slots
       SET html_code = $1, is_enabled = $2, requires_consent = $3, updated_at = $4
       WHERE slot_key = $5`,
      [
        parsed.data.html_code,
        parsed.data.is_enabled ? 1 : 0,
        nextRequiresConsent,
        now,
        parsed.data.slot_key,
      ]
    );
  }

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "UPDATE_AD_SLOT",
    target: parsed.data.slot_key,
    details: {
      is_enabled: parsed.data.is_enabled,
      requires_consent: Boolean(nextRequiresConsent),
      reset_impressions: Boolean(parsed.data.reset_impressions),
    },
    ipAddress: ip,
  });

  await logSecurityEvent({
    userId: guard.auth.user.id,
    eventType: "ADMIN_AD_SLOT_UPDATED",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
    severity: "info",
    details: `Updated ad slot "${parsed.data.slot_key}" (enabled=${parsed.data.is_enabled}, requires_consent=${Boolean(nextRequiresConsent)}).`,
  });

  return NextResponse.json({ updated: true });
}
