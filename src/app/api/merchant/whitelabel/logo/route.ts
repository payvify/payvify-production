import { NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { checkRateLimit, execute, queryOne } from "@/lib/db";
import { ImageUploadError, MAX_UPLOAD_BYTES, storeImageUpload } from "@/lib/image-assets";

/**
 * Uploads a store's white-label logo. Any common image format is accepted and
 * converted on the server to a stripped, resized WebP (lib/image-assets.ts).
 */
export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const rl = await checkRateLimit(`whitelabel_logo:${auth.user.id}`, 12, 60 * 60_000);
  if (!rl.allowed) return NextResponse.json({ error: "Too many uploads. Try again later." }, { status: 429 });

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Send the logo as a multipart form upload." }, { status: 400 });
  }
  const storeId = String(form.get("store_id") || "");
  const file = form.get("file");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "Choose an image file." }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: `The image is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` }, { status: 413 });
  }
  const store = await queryOne<{ id: string }>("SELECT id FROM merchants WHERE id = $1 AND user_id = $2", [storeId, auth.user.id]);
  if (!store) return NextResponse.json({ error: "Store not found." }, { status: 404 });

  try {
    const stored = await storeImageUpload({
      input: Buffer.from(await file.arrayBuffer()),
      kind: "whitelabel_logo",
      ownerType: "merchant",
      ownerId: store.id,
    });
    await execute("UPDATE merchants SET whitelabel_logo_asset = $1, updated_at = $2 WHERE id = $3 AND user_id = $4", [
      stored.id,
      new Date().toISOString(),
      store.id,
      auth.user.id,
    ]);
    return NextResponse.json({ ok: true, logo_url: stored.url, width: stored.width, height: stored.height, size_bytes: stored.sizeBytes });
  } catch (err) {
    if (err instanceof ImageUploadError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
