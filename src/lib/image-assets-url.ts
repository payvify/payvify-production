/**
 * The public path of an uploaded image. Kept apart from image-assets.ts so the
 * pages that only link to images never load the image library.
 */
export function imageAssetUrl(id: string): string {
  return `/media/${id}`;
}
