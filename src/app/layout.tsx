import type { Metadata } from "next";
import localFont from "next/font/local";
import { cookies } from "next/headers";
import "./globals.css";

const plusJakarta = localFont({
  src: "./fonts/PlusJakartaSans-Latin.woff2",
  display: "swap",
  variable: "--font-sans",
  weight: "400 800",
});

const jetbrainsMono = localFont({
  src: "./fonts/JetBrainsMono-Latin.woff2",
  display: "swap",
  variable: "--font-mono",
  weight: "400 700",
});
import { LOCALE_COOKIE_NAME, resolveLocale, getDictionary } from "@/i18n";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { getSystemSetting } from "@/lib/db";
import { SITE_BASE_URL } from "@/lib/schema";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { AdSlotBanner } from "@/components/AdSlotBanner";
import {
  COOKIE_CONSENT_KEY,
  CookieConsentProvider,
} from "@/components/CookieConsentProvider";
import { AffiliateRefCapture } from "@/components/AffiliateRefCapture";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_BASE_URL),
  title: {
    default:
      "Payvify.io — Non-Custodial Crypto Payment Processor & 0.5% Smart Contract Router",
    template: "%s | Payvify.io",
  },
  description:
    "Accept USDC, USDT, SOL, and BTC globally with 100% non-custodial settlement across Base, Solana, Bitcoin, Polygon, Arbitrum One, and BNB Smart Chain. Atomic 0.5% routing, Multi-RPC failover, HMAC-SHA256 webhooks, and WooCommerce integration.",
  keywords: [
    "non-custodial crypto payment gateway",
    "USDC payment processor",
    "USDT merchant gateway",
    "Solana payment processor",
    "Bitcoin merchant checkout",
    "Base stablecoin checkout",
    "smart contract payment router",
    "WooCommerce crypto plugin no KYC",
    "Payvify",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    siteName: "Payvify.io",
    title:
      "Payvify.io — Non-Custodial Multi-Chain Crypto Payment Gateway (0.5% Flat Fee)",
    description:
      "Direct wallet-to-wallet USDC, USDT, SOL, and BTC checkout across Base, Solana, Bitcoin, Polygon, Arbitrum, and BNB Chain. Zero custody, zero chargebacks, instant settlement.",
    url: SITE_BASE_URL,
  },
  twitter: {
    card: "summary_large_image",
    title:
      "Payvify.io — Non-Custodial Multi-Chain Crypto Payment Gateway (0.5% Flat Fee)",
    description:
      "Direct wallet-to-wallet USDC, USDT, SOL, and BTC checkout across Base, Solana, Bitcoin, Polygon, Arbitrum, and BNB Chain. Zero custody, zero chargebacks, instant settlement.",
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  const dict = getDictionary(locale);
  const auth = await getAuthenticatedUser();
  const cookiePolicyVersion = await getSystemSetting(
    "cookie_policy_version",
    "1.0"
  );
  const initialConsentCookie =
    cookieStore.get(COOKIE_CONSENT_KEY)?.value ?? null;

  return (
    <html
      lang={locale}
      className={`${plusJakarta.variable} ${jetbrainsMono.variable}`}
      // globals.css sets `scroll-behavior: smooth`. Next.js 16 no longer turns
      // that off during route changes unless asked to with this attribute;
      // without it every navigation would animate a scroll to the top.
      data-scroll-behavior="smooth"
    >
      <body className="font-sans bg-carbon-950 text-slate-50 antialiased selection:bg-emerald-500/30 selection:text-emerald-200 flex flex-col min-h-screen">
        <CookieConsentProvider
          cookiePolicyVersion={cookiePolicyVersion}
          initialCookieValue={initialConsentCookie}
          dict={dict}
        >
          <AffiliateRefCapture />
          <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-2">
            <AdSlotBanner slotKey="header_banner" className="my-1" />
          </div>

          <Header
            locale={locale}
            dict={dict}
            user={
              auth
                ? { username: auth.user.username, role: auth.user.role }
                : null
            }
          />

          <main className="flex-1">{children}</main>

          <Footer dict={dict} />
        </CookieConsentProvider>
      </body>
    </html>
  );
}
