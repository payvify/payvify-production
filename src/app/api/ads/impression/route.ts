import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, execute } from "@/lib/db";
import { extractClientIp } from "@/lib/security";

const ImpressionSchema = z.object({
  slot_key: z.enum([
    "header_banner",
    "checkout_top",
    "checkout_verifying",
    "checkout_bottom",
    "blog_sidebar",
    "footer_banner",
  ]),
});

export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`ad_imp:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json({ ok: false }, { status: 429 });
  }

  try {
    const body = await request.json();
    const parsed = ImpressionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ ok: false }, { status: 400 });
    }

    await execute(
      "UPDATE ad_slots SET impressions = impressions + 1 WHERE slot_key = $1 AND is_enabled = 1",
      [parsed.data.slot_key]
    );

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
