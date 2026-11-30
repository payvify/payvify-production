import { NextResponse } from "next/server";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { logAdminAudit } from "@/lib/db";
import { extractClientIp } from "@/lib/security";
import { ImageUploadError, MAX_UPLOAD_BYTES, storeImageUpload } from "@/lib/image-assets";

/**
 * Image upload for the operator (ad banners, article images): converted to a
 * stripped, resized WebP and served from /media/<id> (lib/image-assets.ts).
 */
export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;
  const admin = guard.auth.user;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Send the image as a multipart form upload." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof Blob)) return NextResponse.json({ error: "Choose an image file." }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) {
    return NextResponse.json({ error: `The image is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` }, { status: 413 });
  }
  try {
    const stored = await storeImageUpload({
      input: Buffer.from(await file.arrayBuffer()),
      kind: "admin_media",
      ownerType: "admin",
      ownerId: admin.id,
    });
    await logAdminAudit({
      adminUserId: admin.id,
      adminUsername: admin.username,
      action: "ADMIN_MEDIA_UPLOADED",
      target: stored.id,
      details: { width: stored.width, height: stored.height, size_bytes: stored.sizeBytes },
      ipAddress: extractClientIp(request.headers),
      userAgent: request.headers.get("user-agent"),
    });
    return NextResponse.json({ ok: true, url: stored.url, width: stored.width, height: stored.height, size_bytes: stored.sizeBytes });
  } catch (err) {
    if (err instanceof ImageUploadError) return NextResponse.json({ error: err.message }, { status: 400 });
    throw err;
  }
}
