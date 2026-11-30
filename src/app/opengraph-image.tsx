import { ImageResponse } from "next/og";
import { applySettingsText } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";

// The card states the fee set in the super admin, so it is drawn on request
// (never only at build time). Browsers keep it for five minutes and the CDN
// for ten, then it is drawn again: a change in the admin reaches the card
// within minutes.
export const dynamic = "force-dynamic";

const OG_CACHE_CONTROL = "public, max-age=300, s-maxage=600, stale-while-revalidate=300";

// Next.js uses this text only on a page whose metadata names no preview image
// of its own. The root layout names /opengraph-image with its own alt text,
// and every page built with buildPageMetadata names its /og card, so this
// string is not shown anywhere; it stays as written.
export const alt =
  "Payvify — Non-Custodial Multi-Chain Crypto Payment Gateway (EVM, Solana & Bitcoin · 0.5% Flat Fee)";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default async function OpenGraphImage() {
  const settingsText = await getSettingsTextValues();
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
            "radial-gradient(circle at 18% 12%, rgba(16, 185, 129, 0.20), transparent 46%), radial-gradient(circle at 84% 84%, rgba(6, 182, 212, 0.16), transparent 46%)",
          color: "#F8FAFC",
          fontFamily: "Plus Jakarta Sans, Inter, system-ui, sans-serif",
          border: "1px solid rgba(255, 255, 255, 0.10)",
        }}
      >
        {/* Top Brand Row */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "18px" }}>
            <svg
              width="66"
              height="66"
              viewBox="0 0 32 32"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
            >
              <defs>
                <linearGradient
                  id="og-accent"
                  x1="15"
                  y1="10.5"
                  x2="25"
                  y2="20.5"
                  gradientUnits="userSpaceOnUse"
                >
                  <stop offset="0%" stopColor="#10B981" />
                  <stop offset="100%" stopColor="#06B6D4" />
                </linearGradient>
              </defs>
              <rect
                x="1"
                y="1"
                width="30"
                height="30"
                rx="7.5"
                fill="#0A0F18"
                stroke="rgba(255, 255, 255, 0.16)"
                strokeWidth="1.2"
              />
              <path
                d="M8.5 8.5C8.5 7.94772 8.94772 7.5 9.5 7.5H18.5C20.48 7.5 22.14 8.32 23.16 9.68L20.06 12.78C19.54 11.98 18.66 11.5 17.55 11.5H12.5V23.5C12.5 24.0523 12.0523 24.5 11.5 24.5H9.5C8.94772 24.5 8.5 24.0523 8.5 23.5V8.5Z"
                fill="#F8FAFC"
              />
              <path
                d="M24.22 11.24C24.67 12.15 24.9 13.19 24.9 14.3C24.9 17.82 22.12 20.5 18.45 20.5H14.25L16.25 16.5H18.25C19.74 16.5 20.9 15.56 20.9 14.25C20.9 13.94 20.84 13.65 20.73 13.39L24.22 11.24Z"
                fill="url(#og-accent)"
              />
            </svg>
            <div
              style={{
                display: "flex",
                flexDirection: "column",
              }}
            >
              <span
                style={{
                  fontSize: "40px",
                  fontWeight: 700,
                  letterSpacing: "-0.03em",
                  color: "#F8FAFC",
                }}
              >
                Payvify
              </span>
              <span
                style={{
                  fontSize: "13px",
                  letterSpacing: "0.14em",
                  textTransform: "uppercase",
                  color: "#34D399",
                  fontWeight: 700,
                }}
              >
                payvify.io
              </span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              padding: "10px 22px",
              borderRadius: "999px",
              backgroundColor: "rgba(16, 185, 129, 0.12)",
              border: "1px solid rgba(16, 185, 129, 0.38)",
              color: "#6EE7B7",
              fontSize: "17px",
              fontWeight: 700,
            }}
          >
            Non-Custodial · No KYC · $0.00 Held
          </div>
        </div>

        {/* Center Headline */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "20px",
            maxWidth: "1020px",
          }}
        >
          <div
            style={{
              fontSize: "62px",
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
              color: "#F8FAFC",
            }}
          >
            Direct-to-Wallet Multi-Chain Payment Router
          </div>
          <div
            style={{
              fontSize: "28px",
              fontWeight: 600,
              color: "#CBD5E1",
              letterSpacing: "-0.01em",
            }}
          >
            {applySettingsText("EVM Layer-2s · Solana (~0.4s) · Bitcoin UTXO · {{fee_percent}} Flat Fee", settingsText)}
          </div>
        </div>

        {/* Bottom Network & Asset Strip */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            paddingTop: "28px",
            borderTop: "1px solid rgba(255, 255, 255, 0.10)",
            fontSize: "18px",
            color: "#94A3B8",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <span style={{ color: "#34D399", fontWeight: 700 }}>
              USDC · USDT · SOL · BTC
            </span>
            <span>·</span>
            <span>Base</span>
            <span>·</span>
            <span>Solana</span>
            <span>·</span>
            <span>Bitcoin</span>
            <span>·</span>
            <span>Polygon</span>
            <span>·</span>
            <span>Arbitrum</span>
            <span>·</span>
            <span>BNB Chain</span>
          </div>
          <div style={{ display: "flex", color: "#38BDF8", fontWeight: 700 }}>
            Atomic Split Settlement
          </div>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
  image.headers.set("Cache-Control", OG_CACHE_CONTROL);
  return image;
}
