import {
  applySettingsTextDeep,
  resolveSettingsTextValues,
  type SettingsTextValues,
} from "@/lib/settings-text";

/**
 * The /affiliates FAQs (accordion and FAQPage structured data). The fee, the
 * default share and the minimum payout are settings tokens, replaced with the
 * values set in the super admin; the partner's rate of the referred volume is
 * worked out from the fee and the share. Pure: no database access.
 */

export interface AffiliateFaq {
  question: string;
  answer: string;
}

/**
 * The partner's share of the payment volume: the platform fee times the
 * affiliate share, "0.10%" at 0.5% and 20%; up to four decimals, at least two.
 */
export function partnerRateOfVolume(settingsText: SettingsTextValues): string {
  const v = resolveSettingsTextValues(settingsText);
  const rate = Math.round(((v.feePercent * v.affiliateSharePercent) / 100) * 10000) / 10000;
  const [whole, decimals = ""] = rate.toFixed(4).replace(/0+$/, "").split(".");
  return `${whole}.${decimals.padEnd(2, "0")}%`;
}

export function buildAffiliateFaqs(settingsText: SettingsTextValues): AffiliateFaq[] {
  const faqs: AffiliateFaq[] = [
    {
      question: "How is the {{affiliate_share}} affiliate revenue share calculated across EVM, Solana, and Bitcoin?",
      answer:
        `Payvify charges a flat {{fee_percent,dp2}} protocol routing fee on settled merchant invoices. Affiliates earn {{affiliate_share}} of that protocol fee by default (equal to ${partnerRateOfVolume(settingsText)} of gross referred payment volume), normalized into USD at invoice settlement across {{network_list}}.`,
    },
    {
      question: "What is the minimum payout threshold and which wallets are supported?",
      answer:
        "Commissions from all {{network_count}} supported blockchains pool into a single unified USD balance with a low {{affiliate_min_payout,dp2}} minimum threshold. Partners can receive payouts in native USDC or USDT directly to any self-custodied Base, Polygon, Arbitrum, BNB Smart Chain, or Solana wallet.",
    },
    {
      question: "Do partners need to pass KYC or KYB to join the Payvify Affiliate Program?",
      answer:
        "No identity document upload is required to generate your referral link or receive on-chain stablecoin payouts. Every Payvify account automatically receives a unique PVF referral code upon registration, while payout wallet addresses are screened automatically for sanctions/exploit compliance.",
    },
    {
      question: "Are VIP revenue-share tiers available for agencies, WooCommerce developers, and creators?",
      answer:
        "Yes. High-volume technical integrators, WordPress/WooCommerce agencies, and fintech educators can request custom VIP commission overrides above the default {{affiliate_share}} via /contact.",
    },
  ];
  return applySettingsTextDeep(faqs, settingsText);
}
