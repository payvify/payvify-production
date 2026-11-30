import type { Metadata } from "next";
import localFont from "next/font/local";
import { cookies, headers } from "next/headers";
import "./globals.css";

const plusJakarta = localFont({
  src: "./fonts/PlusJakartaSans-Latin.woff2",
  display: "swap",
  variable: "--font-sans",
  weight: "400 800",
});

const jetbrainsMono = localFont({
  src: "./fonts/JetBrainsMono-Latin.woff2",
  // Used for figures and code, not for the text a page opens with. It loads
  // after the main font instead of competing with it, and "optional" means a
  // late arrival is not swapped in mid-view: the system monospace stays for
  // that view, so nothing on the page moves (CLS).
  display: "optional",
  preload: false,
  // No metric-adjusted Arial in front of the list: it is always installed,
  // so it would win over every monospace fallback below.
  adjustFontFallback: false,
  fallback: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
  variable: "--font-mono",
  weight: "400 700",
});
import { LOCALE_COOKIE_NAME, resolveLocale } from "@/i18n";
import { renderSettingsDictionary } from "@/i18n/server";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { getSystemSetting } from "@/lib/db";
import { SITE_BASE_URL } from "@/lib/schema";
import { applySettingsTextDeep } from "@/lib/settings-text";
import { getSettingsTextValues } from "@/lib/settings-text-server";
import { Header } from "@/components/Header";
import { Footer } from "@/components/Footer";
import { AdSlotBanner } from "@/components/AdSlotBanner";
import {
  COOKIE_CONSENT_KEY,
  CookieConsentProvider,
} from "@/components/CookieConsentProvider";
import { AffiliateRefCapture } from "@/components/AffiliateRefCapture";
import { VisitBeacon } from "@/components/VisitBeacon";
import { SettingsTextProvider } from "@/components/SettingsTextProvider";

/**
 * The site-wide metadata. Settings tokens in it ({{fee_percent}}) become the
 * values set in the super admin on every request (generateMetadata below).
 */
const ROOT_METADATA: Metadata = {
  metadataBase: new URL(SITE_BASE_URL),
  title: {
    default: "Payvify: Non-Custodial Crypto Payment Gateway",
    template: "%s | Payvify",
  },
  description:
    "Accept USDC, USDT, SOL, BTC and more straight into your own wallet on Base, Solana, Bitcoin, Polygon, Arbitrum and BNB Chain. No custody, no chargebacks.",
  applicationName: "Payvify",
  appleWebApp: { title: "Payvify", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false, address: false, email: false },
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
  // No site-wide canonical: each page states its own (buildPageMetadata). An
  // inherited "/" would tell search engines every other page is the homepage.
  openGraph: {
    type: "website",
    siteName: "Payvify",
    locale: "en_US",
    images: [{ url: "/opengraph-image", width: 1200, height: 630, alt: "Payvify: non-custodial crypto payment gateway" }],
    title:
      "Payvify.io — Non-Custodial Multi-Chain Crypto Payment Gateway ({{fee_percent}} Flat Fee)",
    description:
      "Direct wallet-to-wallet USDC, USDT, SOL, and BTC checkout across Base, Solana, Bitcoin, Polygon, Arbitrum, and BNB Chain. Zero custody, zero chargebacks, instant settlement.",
    url: SITE_BASE_URL,
  },
  twitter: {
    card: "summary_large_image",
    title:
      "Payvify.io — Non-Custodial Multi-Chain Crypto Payment Gateway ({{fee_percent}} Flat Fee)",
    description:
      "Direct wallet-to-wallet USDC, USDT, SOL, and BTC checkout across Base, Solana, Bitcoin, Polygon, Arbitrum, and BNB Chain. Zero custody, zero chargebacks, instant settlement.",
    images: ["/opengraph-image"],
  },
  robots: {
    index: true,
    follow: true,
  },
};

export async function generateMetadata(): Promise<Metadata> {
  return applySettingsTextDeep(ROOT_METADATA, await getSettingsTextValues());
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const cookieStore = await cookies();
  // Set by proxy.ts on /pay/*: a payment page is shown without the site's
  // header, footer and banner.
  const isCheckout = (await headers()).get("x-payvify-checkout") === "1";
  const locale = resolveLocale(cookieStore.get(LOCALE_COOKIE_NAME)?.value);
  // The super admin values public text quotes (fee, limits, counts), read once
  // per request: the dictionary is rendered with them, and the provider below
  // gives them to every client component (useSettingsText).
  const settingsText = await getSettingsTextValues();
  const dict = renderSettingsDictionary(locale, settingsText);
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
        <SettingsTextProvider values={settingsText}>
          <CookieConsentProvider
            cookiePolicyVersion={cookiePolicyVersion}
            initialCookieValue={initialConsentCookie}
            dict={dict}
          >
            <AffiliateRefCapture />
            <VisitBeacon />
            {!isCheckout && (
              <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-2">
                <AdSlotBanner slotKey="header_banner" className="my-1" />
              </div>
            )}

            {!isCheckout && <Header
              locale={locale}
              dict={dict}
              user={
                auth
                  ? { username: auth.user.username, role: auth.user.role }
                  : null
              }
            />}

            <main className="flex-1">{children}</main>

            {!isCheckout && <Footer dict={dict} settingsText={settingsText} />}
          </CookieConsentProvider>
        </SettingsTextProvider>
      </body>
    </html>
  );
}
