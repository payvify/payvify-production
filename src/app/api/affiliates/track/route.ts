import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit } from "@/lib/db";
import { extractClientIp } from "@/lib/security";
import {
  AFFILIATE_COOKIE_MAX_AGE_SECONDS,
  AFFILIATE_REF_COOKIE,
  normalizeReferralCode,
  trackAffiliateClick,
} from "@/lib/affiliates";

const TrackSchema = z.object({
  code: z.string().min(3).max(24),
  path: z.string().max(180).optional(),
});

export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`aff_track:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { ok: false, error: "Rate limit exceeded." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON." },
      { status: 400 }
    );
  }

  const parsed = TrackSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, error: "Invalid referral code payload." },
      { status: 400 }
    );
  }

  const cleanCode = normalizeReferralCode(parsed.data.code);
  const tracked = await trackAffiliateClick({
    referralCode: cleanCode,
    landingPath: parsed.data.path || "/",
    ipAddress: ip,
    userAgent: request.headers.get("user-agent"),
  });

  if (!tracked.valid || !tracked.referralCode) {
    return NextResponse.json(
      { ok: false, valid: false },
      { status: 200 }
    );
  }

  const response = NextResponse.json({
    ok: true,
    valid: true,
    recorded: tracked.recorded,
    referral_code: tracked.referralCode,
  });

  const isSecureOrigin =
    request.url.startsWith("https://") ||
    request.headers.get("x-forwarded-proto") === "https";

  response.cookies.set(AFFILIATE_REF_COOKIE, tracked.referralCode, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: AFFILIATE_COOKIE_MAX_AGE_SECONDS,
    secure: isSecureOrigin,
  });

  return response;
}
