import React from "react";
import Link from "next/link";
import { Lock, Cpu, FileCode2 } from "lucide-react";
import type { TranslationDictionary } from "@/i18n/en";
import {
  WRITTEN_SETTINGS_TEXT_VALUES,
  applySettingsText,
  type SettingsTextValues,
} from "@/lib/settings-text";
import {
  INTEGRATION_METHOD_NOUNS,
  INTEGRATIONS_HUB_PATH,
  integrationHref,
  pluginIntegrationEntries,
} from "@/lib/integrations";
import { AdSlotBanner } from "./AdSlotBanner";
import { PayvifyLogo } from "./PayvifyLogo";
import { FooterCookieButton } from "./FooterCookieButton";

/** The plugin pages, from the integrations registry ("PrestaShop module", ...). */
const PLUGIN_PAGE_LINKS = pluginIntegrationEntries().map((e) => ({
  href: integrationHref(e),
  label: `${e.name} ${INTEGRATION_METHOD_NOUNS[e.method]}`,
}));

interface FooterProps {
  dict: TranslationDictionary;
  /**
   * The super admin values (getSettingsTextValues) for the settings tokens in
   * the footer's own links; the built-in values when left out.
   */
  settingsText?: SettingsTextValues;
}

export function Footer({ dict, settingsText = WRITTEN_SETTINGS_TEXT_VALUES }: FooterProps) {
  const t = (text: string) => applySettingsText(text, settingsText);
  const footerExtra = dict.footer as TranslationDictionary["footer"] & {
    solutionsHeading?: string;
    networksAssetsHeading?: string;
    noKycComplianceLink?: string;
    contactLink?: string;
  };

  return (
    <footer className="border-t border-white/[0.08] bg-carbon-950 mt-24">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        <AdSlotBanner slotKey="footer_banner" />
      </div>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 space-y-12">
        {/* Top Brand + Live Operational Telemetry Strip */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-10 border-b border-white/[0.08]">
          <div className="space-y-3 max-w-xl">
            <Link href="/" className="inline-flex items-center">
              <PayvifyLogo variant="full" size="md" />
            </Link>
            <p className="text-sm text-slate-400 leading-relaxed">
              {dict.footer.tagline}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-300">
            <Link
              href="/status"
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-emerald-950/40 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-950/65 hover:border-emerald-400/50 transition-colors font-semibold shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]"
            >
              <span className="payvify-status-dot" aria-hidden="true" />
              <span>{dict.footer.networkStatus}</span>
            </Link>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-carbon-900 border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <Lock className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
              AES-256-GCM Vault
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-carbon-900 border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <Cpu className="w-3.5 h-3.5 text-cyan-400" aria-hidden="true" />
              Solidity ^0.8.20 Router
            </span>
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-carbon-900 border border-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
              <FileCode2
                className="w-3.5 h-3.5 text-emerald-400"
                aria-hidden="true"
              />
              HMAC-SHA256 Webhooks
            </span>
          </div>
        </div>

        {/* Structured 4-Column Enterprise Directory */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
          {/* Column 1: Solutions */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200 mb-4">
              {footerExtra.solutionsHeading || "Solutions"}
            </h2>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li>
                <Link
                  href="/solutions/freelancers"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Freelancers &amp; /@username
                </Link>
              </li>
              <li>
                <Link
                  href="/solutions/saas"
                  className="hover:text-emerald-400 transition-colors"
                >
                  SaaS &amp; AI Platforms
                </Link>
              </li>
              <li>
                <Link
                  href="/solutions/woocommerce"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.wooPlugin}
                </Link>
              </li>
              <li>
                <Link
                  href="/solutions/digital-products"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Digital Products &amp; Keys
                </Link>
              </li>
              <li>
                <Link
                  href="/solutions/agencies"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Agencies &amp; B2B Retainers
                </Link>
              </li>
              <li>
                <Link
                  href="/solutions/creators"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Creators &amp; Sponsorships
                </Link>
              </li>
              <li>
                <Link
                  href="/affiliates"
                  className="text-emerald-300 hover:text-emerald-200 font-medium transition-colors"
                >
                  {dict.footer.affiliatesLink}
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 2: Networks & Assets */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200 mb-4">
              {footerExtra.networksAssetsHeading || "Networks & Assets"}
            </h2>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li>
                <Link
                  href="/accept/usdc"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {t("Accept USDC ({{fee_percent}})")}
                </Link>
              </li>
              <li>
                <Link
                  href="/accept/usdt"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Accept USDT (Tether)
                </Link>
              </li>
              <li>
                <Link
                  href="/accept/eurc"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Accept EURC (Euro Coin)
                </Link>
              </li>
              <li>
                <Link
                  href="/accept/sol"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Accept SOL (Solana)
                </Link>
              </li>
              <li>
                <Link
                  href="/accept/btc"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Accept Bitcoin (BTC)
                </Link>
              </li>
              <li>
                <Link
                  href="/accept/trx"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Accept TRX (TRON)
                </Link>
              </li>
              <li>
                <Link
                  href="/accept/ltc"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Accept Litecoin (LTC)
                </Link>
              </li>
              <li>
                <Link
                  href="/accept/doge"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Accept Dogecoin (DOGE)
                </Link>
              </li>
              <li>
                <Link
                  href="/networks/solana"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Solana Mainnet Gateway
                </Link>
              </li>
              <li>
                <Link
                  href="/networks/bitcoin"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Bitcoin UTXO Gateway
                </Link>
              </li>
              <li>
                <Link
                  href="/networks/base"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Base Mainnet Gateway
                </Link>
              </li>
              <li>
                <Link
                  href="/networks/polygon"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Polygon Mainnet Gateway
                </Link>
              </li>
              <li>
                <Link
                  href="/networks/arbitrum"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Arbitrum One Gateway
                </Link>
              </li>
              <li>
                <Link
                  href="/networks/bnb-chain"
                  className="hover:text-emerald-400 transition-colors"
                >
                  BNB Smart Chain (BEP-20)
                </Link>
              </li>
              <li>
                <Link
                  href="/networks/tron"
                  className="hover:text-emerald-400 transition-colors"
                >
                  TRON (TRC-20 USDT)
                </Link>
              </li>
              <li>
                <Link
                  href="/networks/litecoin"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Litecoin Gateway
                </Link>
              </li>
              <li>
                <Link
                  href="/networks/dogecoin"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Dogecoin Gateway
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 3: Resources & Comparisons */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200 mb-4">
              {dict.footer.developersHeading}
            </h2>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li>
                <Link
                  href="/guides"
                  className="text-emerald-300 hover:text-emerald-200 font-medium transition-colors"
                >
                  {(
                    dict.footer as TranslationDictionary["footer"] & {
                      guidesLink?: string;
                    }
                  ).guidesLink || "Operational Playbooks (/guides)"}
                </Link>
              </li>
              <li>
                <Link
                  href="/docs"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.apiReference}
                </Link>
              </li>
              <li>
                <Link
                  href={INTEGRATIONS_HUB_PATH}
                  data-tour="footer-integrations"
                  className="text-emerald-300 hover:text-emerald-200 font-medium transition-colors"
                >
                  {dict.footer.integrationsLink || "Integrations and plugins"}
                </Link>
                {PLUGIN_PAGE_LINKS.length > 0 && (
                  <ul className="mt-2.5 ml-3 pl-3 border-l border-white/[0.08] space-y-2">
                    {PLUGIN_PAGE_LINKS.map((link) => (
                      <li key={link.href}>
                        <Link
                          href={link.href}
                          className="hover:text-emerald-400 transition-colors"
                        >
                          {link.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
              <li>
                <Link
                  href="/blog"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.researchBlog}
                </Link>
              </li>
              <li>
                <Link
                  href="/glossary"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.glossaryLink}
                </Link>
              </li>
              <li>
                <Link
                  href="/compare/non-custodial-vs-custodial"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Non-Custodial vs. Custodial
                </Link>
              </li>
              <li>
                <Link
                  href="/compare/crypto-vs-cards-and-wires"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Crypto vs. Cards &amp; Wires
                </Link>
              </li>
              <li>
                <Link
                  href="/compare/payvify-vs-traditional-gateways"
                  className="hover:text-emerald-400 transition-colors"
                >
                  Payvify vs. Gateways
                </Link>
              </li>
              <li>
                <a
                  href="/llms.txt"
                  className="hover:text-emerald-400 transition-colors"
                >
                  /llms.txt &amp; /llms-full.txt
                </a>
              </li>
            </ul>
          </div>

          {/* Column 4: Trust & Legal */}
          <div>
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-200 mb-4">
              {dict.footer.trustHeading}
            </h2>
            <ul className="space-y-2.5 text-sm text-slate-400">
              <li>
                <Link
                  href="/no-kyc-compliance"
                  className="text-emerald-300 hover:text-emerald-200 font-medium transition-colors"
                >
                  {footerExtra.noKycComplianceLink ||
                    "No-KYC & AML Architecture"}
                </Link>
              </li>
              <li>
                <Link
                  href="/security"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.securityArch}
                </Link>
              </li>
              <li>
                <Link
                  href="/contact"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {footerExtra.contactLink || "Contact & Support"}
                </Link>
              </li>
              <li>
                <Link
                  href="/about"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.aboutPlatform}
                </Link>
              </li>
              <li>
                <Link
                  href="/editorial-policy"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.editorialPolicy}
                </Link>
              </li>
              <li>
                <Link
                  href="/terms"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.termsLink}
                </Link>
              </li>
              <li>
                <Link
                  href="/privacy"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.privacyLink}
                </Link>
              </li>
              <li>
                <Link
                  href="/cookies"
                  className="hover:text-emerald-400 transition-colors"
                >
                  {dict.footer.cookiesLink}
                </Link>
              </li>
              <li className="pt-1">
                <FooterCookieButton label={dict.footer.cookieSettingsBtn} />
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-8 border-t border-white/[0.08] flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-400">
          <p className="max-w-2xl leading-relaxed">{dict.footer.nonCustodialDisclaimer}</p>
          <p className="sm:whitespace-nowrap font-mono text-slate-400">
            &copy; {new Date().getFullYear()} {dict.footer.rightsReserved}
          </p>
        </div>
      </div>
    </footer>
  );
}
