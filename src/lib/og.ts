import { createHmac, timingSafeEqual } from "crypto";

/**
 * Social preview images. Every page gets a 1200x630 card rendered by /og with
 * its own title. The text is signed, so /og only draws titles this site wrote:
 * a crafted URL cannot put arbitrary words next to the Payvify name.
 */

const MAX_TITLE = 120;
const MAX_KICKER = 40;

function signingKey(): Buffer {
  // Derived from the session secret; a different purpose string keeps the
  // signature unrelated to any session token.
  return createHmac("sha256", (process.env.JWT_SECRET || "payvify-og-preview").trim())
    .update("payvify-og-image-v1")
    .digest();
}

export function normalizeOgText(title: string, kicker = ""): { title: string; kicker: string } {
  return {
    title: String(title || "").replace(/\s+/g, " ").trim().slice(0, MAX_TITLE),
    kicker: String(kicker || "").replace(/\s+/g, " ").trim().slice(0, MAX_KICKER),
  };
}

export function signOgText(title: string, kicker: string): string {
  return createHmac("sha256", signingKey())
    .update(`${title}\n${kicker}`)
    .digest("base64url")
    .slice(0, 22);
}

export function verifyOgText(title: string, kicker: string, signature: string): boolean {
  const expected = Buffer.from(signOgText(title, kicker));
  const given = Buffer.from(String(signature || ""));
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** The section label shown above the title, from the page's path. */
export function ogKickerForPath(path: string): string {
  const p = path.split("?")[0];
  if (p === "/" || p === "") return "Non-custodial crypto payments";
  if (p.startsWith("/accept/")) return "Accept crypto payments";
  if (p.startsWith("/networks/")) return "Supported network";
  if (p.startsWith("/solutions/")) return "Solutions";
  if (p.startsWith("/compare/")) return "Comparison";
  if (p === "/integrations" || p === "/integrations/") return "Integrations";
  if (p.startsWith("/integrations/")) return "Integration";
  // The WooCommerce plugin page kept its address under /docs.
  if (p === "/docs/woocommerce" || p === "/docs/woocommerce/") return "Integration";
  if (p.startsWith("/guides")) return "Guide";
  if (p.startsWith("/blog")) return "Research";
  if (p.startsWith("/docs")) return "Developer docs";
  if (p.startsWith("/glossary")) return "Glossary";
  if (p.startsWith("/security") || p.startsWith("/no-kyc")) return "Security";
  if (p.startsWith("/u/")) return "Payment page";
  return "Payvify";
}

/** Relative URL of the preview image for a page (resolved against metadataBase). */
export function buildOgImagePath(title: string, path: string): string {
  const text = normalizeOgText(title, ogKickerForPath(path));
  const params = new URLSearchParams({ t: text.title, k: text.kicker, s: signOgText(text.title, text.kicker) });
  return `/og?${params.toString()}`;
}
