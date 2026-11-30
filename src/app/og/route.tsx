import { ImageResponse } from "next/og";
import { normalizeOgText, verifyOgText } from "@/lib/og";
import { applySettingsText, hasSettingsTokens } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";

// A card's text is in its address, so a card is the same for as long as its
// address is: kept for a day by browsers and a month by the CDN.
const CARD_CACHE_CONTROL = "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400";
// A card drawn with super admin values (below) is kept for minutes only.
const SETTINGS_CARD_CACHE_CONTROL = "public, max-age=300, s-maxage=600, stale-while-revalidate=300";

/**
 * 1200x630 social preview card with the page's title (see lib/og.ts). An
 * unsigned or altered title gets the generic card instead.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const given = normalizeOgText(url.searchParams.get("t") || "", url.searchParams.get("k") || "");
  const valid = given.title.length > 0 && verifyOgText(given.title, given.kicker, url.searchParams.get("s") || "");
  const signedTitle = valid ? given.title : "Non-custodial crypto payments for merchants";
  const signedKicker = valid ? given.kicker : "Payvify";
  // Pages give their titles with the super admin values already in them
  // (buildPageMetadata replaces the settings tokens before it signs a title),
  // so a new fee gives a new address and a new card. A signed title that still
  // holds a token is drawn with the current values instead of showing it raw.
  const settingsText =
    hasSettingsTokens(signedTitle) || hasSettingsTokens(signedKicker) ? await getSettingsTextValues() : null;
  const title = settingsText ? applySettingsText(signedTitle, settingsText) : signedTitle;
  const kicker = settingsText ? applySettingsText(signedKicker, settingsText) : signedKicker;
  const titleSize = title.length > 80 ? 50 : title.length > 52 ? 58 : 68;

  const image = new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          backgroundColor: "#05070B",
          backgroundImage:
            "radial-gradient(circle at 16% 10%, rgba(16, 185, 129, 0.22), transparent 46%), radial-gradient(circle at 88% 90%, rgba(6, 182, 212, 0.18), transparent 48%)",
          color: "#F8FAFC",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <svg width="58" height="58" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg">
              <defs>
                <linearGradient id="og-accent" x1="15" y1="10.5" x2="25" y2="20.5" gradientUnits="userSpaceOnUse">
                  <stop offset="0%" stopColor="#10B981" />
                  <stop offset="100%" stopColor="#06B6D4" />
                </linearGradient>
              </defs>
              <rect x="1" y="1" width="30" height="30" rx="7.5" fill="#0A0F18" stroke="rgba(255, 255, 255, 0.16)" strokeWidth="1.2" />
              <path
                d="M8.5 8.5C8.5 7.94772 8.94772 7.5 9.5 7.5H18.5C20.48 7.5 22.14 8.32 23.16 9.68L20.06 12.78C19.54 11.98 18.66 11.5 17.55 11.5H12.5V23.5C12.5 24.0523 12.0523 24.5 11.5 24.5H9.5C8.94772 24.5 8.5 24.0523 8.5 23.5V8.5Z"
                fill="#F8FAFC"
              />
              <path
                d="M24.22 11.24C24.67 12.15 24.9 13.19 24.9 14.3C24.9 17.82 22.12 20.5 18.45 20.5H14.25L16.25 16.5H18.25C19.74 16.5 20.9 15.56 20.9 14.25C20.9 13.94 20.84 13.65 20.73 13.39L24.22 11.24Z"
                fill="url(#og-accent)"
              />
            </svg>
            <span style={{ fontSize: "36px", fontWeight: 700, letterSpacing: "-0.02em" }}>Payvify</span>
          </div>
          <div
            style={{
              display: "flex",
              padding: "10px 22px",
              borderRadius: "999px",
              backgroundColor: "rgba(16, 185, 129, 0.12)",
              border: "1px solid rgba(16, 185, 129, 0.38)",
              color: "#6EE7B7",
              fontSize: "20px",
              fontWeight: 700,
            }}
          >
            {kicker}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            fontSize: `${titleSize}px`,
            fontWeight: 800,
            lineHeight: 1.12,
            letterSpacing: "-0.02em",
            maxWidth: "1040px",
          }}
        >
          {title}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", fontSize: "22px", color: "#94A3B8" }}>
          <span>Paid straight to your wallet. No custody, no chargebacks.</span>
          <span style={{ color: "#34D399", fontWeight: 700 }}>payvify.io</span>
        </div>
      </div>
    ),
    { width: 1200, height: 630 }
  );
  image.headers.set("Cache-Control", settingsText ? SETTINGS_CARD_CACHE_CONTROL : CARD_CACHE_CONTROL);
  return image;
}
