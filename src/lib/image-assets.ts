import { createHash } from "node:crypto";
import sharp from "sharp";
import { execute, queryOne } from "./db";
import { imageAssetUrl } from "./image-assets-url";

/**
 * Uploaded images: every upload is decoded, re-encoded as WebP, resized to fit
 * the use it is for and stripped of metadata (camera, location, colour
 * profiles), then stored in Postgres and served from /media/<id>.
 *
 * The id is derived from the WebP bytes, so the same image is stored once and
 * its URL never changes: it is cached by browsers and the CDN for a year.
 * Decoding through sharp is also the type check: anything that is not a raster
 * image is refused, whatever its name or declared type. SVG is refused on
 * purpose, as it can carry scripts.
 */

export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024;
const ACCEPTED_FORMATS = new Set(["jpeg", "png", "webp", "gif", "avif", "tiff", "heif", "bmp"]);

export type ImageAssetKind = "whitelabel_logo" | "admin_media";

const SIZES: Record<ImageAssetKind, { width: number; height: number; quality: number }> = {
  // A checkout header logo: shown at most 48px high, kept sharp on 3x screens.
  whitelabel_logo: { width: 480, height: 160, quality: 86 },
  // Banners and article images placed by the operator.
  admin_media: { width: 1600, height: 1600, quality: 82 },
};

export class ImageUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageUploadError";
  }
}

export interface ConvertedImage {
  bytes: Buffer;
  width: number;
  height: number;
  sourceFormat: string;
}

/** Decodes any supported raster image and returns it as a stripped, resized WebP. */
export async function convertToWebp(input: Buffer, kind: ImageAssetKind): Promise<ConvertedImage> {
  if (!input || input.length === 0) throw new ImageUploadError("The file is empty.");
  if (input.length > MAX_UPLOAD_BYTES) {
    throw new ImageUploadError(`The image is larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`);
  }
  let format = "";
  try {
    // A limit on decoded pixels stops a small file that expands into a huge image.
    const meta = await sharp(input, { limitInputPixels: 40_000_000 }).metadata();
    format = String(meta.format || "");
  } catch {
    throw new ImageUploadError("This file is not an image that can be read.");
  }
  if (!ACCEPTED_FORMATS.has(format)) {
    throw new ImageUploadError("Upload a JPEG, PNG, WebP, GIF, AVIF, TIFF, HEIF or BMP image (SVG is not accepted).");
  }
  const size = SIZES[kind];
  try {
    const { data, info } = await sharp(input, { limitInputPixels: 40_000_000, animated: false })
      .rotate() // applies the EXIF orientation before the metadata is dropped
      .resize({ width: size.width, height: size.height, fit: "inside", withoutEnlargement: true })
      .webp({ quality: size.quality, effort: 4 })
      .toBuffer({ resolveWithObject: true });
    return { bytes: data, width: info.width, height: info.height, sourceFormat: format };
  } catch {
    throw new ImageUploadError("The image could not be converted.");
  }
}

export function imageAssetId(bytes: Buffer): string {
  return `img_${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}`;
}

export { imageAssetUrl };

/** Converts and stores an upload; returns its id and public path. */
export async function storeImageUpload(params: {
  input: Buffer;
  kind: ImageAssetKind;
  ownerType: "merchant" | "admin";
  ownerId: string;
}): Promise<{ id: string; url: string; width: number; height: number; sizeBytes: number }> {
  const converted = await convertToWebp(params.input, params.kind);
  const id = imageAssetId(converted.bytes);
  await execute(
    `INSERT INTO image_assets (id, owner_type, owner_id, kind, content_type, bytes, width, height, size_bytes, created_at)
     VALUES ($1, $2, $3, $4, 'image/webp', $5, $6, $7, $8, $9)
     ON CONFLICT (id) DO NOTHING`,
    [
      id,
      params.ownerType,
      params.ownerId,
      params.kind,
      converted.bytes,
      converted.width,
      converted.height,
      converted.bytes.length,
      new Date().toISOString(),
    ]
  );
  return { id, url: imageAssetUrl(id), width: converted.width, height: converted.height, sizeBytes: converted.bytes.length };
}

export async function loadImageAsset(id: string): Promise<{ bytes: Buffer; contentType: string } | null> {
  if (!/^img_[0-9a-f]{32}$/.test(id)) return null;
  const row = await queryOne<{ bytes: Buffer; content_type: string }>(
    "SELECT bytes, content_type FROM image_assets WHERE id = $1",
    [id]
  );
  return row ? { bytes: Buffer.from(row.bytes), contentType: row.content_type } : null;
}
