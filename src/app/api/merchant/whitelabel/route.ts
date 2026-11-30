import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { checkRateLimit, execute, logSecurityEvent, queryOne, type MerchantRow } from "@/lib/db";
import { extractClientIp, sanitizePlainText } from "@/lib/security";
import { ACCENT_COLOR_RE, getWhiteLabelStatus } from "@/lib/whitelabel";

/** White-label settings of one of the signed-in merchant's stores. */
async function loadOwnStore(userId: string, storeId: string): Promise<MerchantRow | null> {
  return queryOne<MerchantRow>("SELECT * FROM merchants WHERE id = $1 AND user_id = $2", [storeId, userId]);
}

export async function GET(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const storeId = new URL(request.url).searchParams.get("store_id") || "";
  const store = await loadOwnStore(auth.user.id, storeId);
  if (!store) return NextResponse.json({ error: "Store not found." }, { status: 404 });
  return NextResponse.json({ whitelabel: await getWhiteLabelStatus(store) });
}

const PatchSchema = z.object({
  store_id: z.string().min(4).max(64),
  enabled: z.boolean(),
  brand_name: z.string().max(60).optional().or(z.literal("")),
  accent_color: z
    .string()
    .optional()
    .or(z.literal(""))
    .refine((v) => !v || ACCENT_COLOR_RE.test(v), "Accent color must be a hex color such as #10B981."),
  support_email: z.string().max(254).optional().or(z.literal("")).refine((v) => !v || z.email().safeParse(v).success, "Enter a valid support email address."),
  remove_logo: z.boolean().optional(),
  /** The merchant confirms the surcharge when turning white-label on. */
  accept_surcharge: z.boolean().optional(),
});

export async function PATCH(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`whitelabel_cfg:${auth.user.id}`, 30, 60 * 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many changes. Try again later." }, { status: 429 });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    const first = parsed.error.issues[0]?.message || "Check the white-label settings.";
    return NextResponse.json({ error: first }, { status: 400 });
  }
  const store = await loadOwnStore(auth.user.id, parsed.data.store_id);
  if (!store) return NextResponse.json({ error: "Store not found." }, { status: 404 });

  const wasEnabled = Number((store as { is_whitelabel?: number }).is_whitelabel ?? 0) === 1;
  if (parsed.data.enabled && !wasEnabled && parsed.data.accept_surcharge !== true) {
    return NextResponse.json(
      { error: "Confirm the white-label surcharge to turn white-label on.", code: "SURCHARGE_NOT_ACCEPTED" },
      { status: 400 }
    );
  }

  const brand = parsed.data.brand_name ? sanitizePlainText(parsed.data.brand_name, 60) : null;
  await execute(
    `UPDATE merchants
     SET is_whitelabel = $1,
         whitelabel_brand_name = $2,
         whitelabel_accent_color = $3,
         whitelabel_support_email = $4,
         whitelabel_logo_asset = CASE WHEN $5::boolean THEN NULL ELSE whitelabel_logo_asset END,
         updated_at = $6
     WHERE id = $7 AND user_id = $8`,
    [
      parsed.data.enabled ? 1 : 0,
      brand,
      parsed.data.accent_color || null,
      parsed.data.support_email?.trim() || null,
      parsed.data.remove_logo === true,
      new Date().toISOString(),
      store.id,
      auth.user.id,
    ]
  );
  if (parsed.data.enabled !== wasEnabled) {
    await logSecurityEvent({
      userId: auth.user.id,
      eventType: parsed.data.enabled ? "WHITELABEL_ENABLED" : "WHITELABEL_DISABLED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "info",
      details: `White-label ${parsed.data.enabled ? "enabled" : "disabled"} for store ${store.id}.`,
    });
  }
  const updated = await loadOwnStore(auth.user.id, store.id);
  return NextResponse.json({ ok: true, whitelabel: await getWhiteLabelStatus(updated as MerchantRow) });
}
