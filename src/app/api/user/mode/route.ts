import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, execute, logSecurityEvent } from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { sanitizePlainText, extractClientIp } from "@/lib/security";

const UpdateModeSchema = z.object({
  mode: z.enum(["freelancer", "developer"]).optional(),
  bio: z.string().max(400).optional(),
  dismiss_onboarding: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`user_mode:${auth.user.id}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many preference updates. Please wait a moment." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = UpdateModeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Invalid user mode or profile payload.",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const nextMode = parsed.data.mode ?? auth.user.dashboard_mode ?? "freelancer";
  const nextBio =
    parsed.data.bio !== undefined
      ? parsed.data.bio.trim()
        ? sanitizePlainText(parsed.data.bio, 400)
        : null
      : auth.user.bio;
  const nextOnboarded =
    parsed.data.mode !== undefined || parsed.data.dismiss_onboarding
      ? 1
      : Number(auth.user.mode_onboarded);

  const now = new Date().toISOString();

  await execute(
    `UPDATE users
     SET dashboard_mode = $1,
         bio = $2,
         mode_onboarded = $3,
         updated_at = $4
     WHERE id = $5`,
    [nextMode, nextBio, nextOnboarded, now, auth.user.id]
  );

  if (parsed.data.mode && parsed.data.mode !== auth.user.dashboard_mode) {
    await logSecurityEvent({
      userId: auth.user.id,
      eventType: "USER_DASHBOARD_MODE_SWITCHED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "info",
      details: `Switched workspace mode to "${nextMode}".`,
    });
  }

  return NextResponse.json({
    updated: true,
    dashboard_mode: nextMode,
    bio: nextBio,
    mode_onboarded: Boolean(nextOnboarded),
  });
}
