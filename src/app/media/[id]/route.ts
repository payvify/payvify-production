import { loadImageAsset } from "@/lib/image-assets";

/**
 * Serves an uploaded image (see lib/image-assets.ts). The id is a hash of the
 * bytes, so a URL always means the same image: it is cached for a year.
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  const asset = await loadImageAsset(id);
  if (!asset) {
    return new Response("Not found", { status: 404, headers: { "Cache-Control": "public, max-age=60" } });
  }
  return new Response(new Uint8Array(asset.bytes), {
    status: 200,
    headers: {
      "Content-Type": asset.contentType,
      "Content-Length": String(asset.bytes.length),
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
      // An image is never a document that runs anything.
      "Content-Security-Policy": "default-src 'none'; sandbox",
    },
  });
}
