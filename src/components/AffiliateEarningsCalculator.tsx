"use client";

import React, { useState } from "react";
import Link from "next/link";
import { ArrowRight, Calculator } from "lucide-react";
import type { TranslationDictionary } from "@/i18n/en";
import { formatUsdForText } from "@/lib/settings-text";
import { useSettingsText } from "./SettingsTextProvider";

/**
 * Partner earnings estimator. The share, the fee and the minimum payout are
 * the ones set in the super admin: from the props when the page passes them,
 * otherwise from the root layout's SettingsTextProvider.
 */
export function AffiliateEarningsCalculator({
  dict,
  defaultSharePct: sharePctProp,
  activeFeePercent: feePercentProp,
  minPayoutUsd: minPayoutProp,
}: {
  dict: TranslationDictionary;
  defaultSharePct?: number;
  activeFeePercent?: number;
  minPayoutUsd?: number;
}) {
  const { values } = useSettingsText();
  const defaultSharePct = sharePctProp ?? values.affiliateSharePercent;
  const activeFeePercent = feePercentProp ?? values.feePercent;
  const minPayoutUsd = minPayoutProp ?? values.affiliateMinPayoutUsd;
  const t = dict.affiliates;
  const [merchantsCount, setMerchantsCount] = useState(25);
  const [avgMonthlyVolume, setAvgMonthlyVolume] = useState(15000);

  const totalReferredMonthlyUsd = merchantsCount * avgMonthlyVolume;
  const monthlyProtocolFeeUsd =
    totalReferredMonthlyUsd * (activeFeePercent / 100);
  const monthlyPartnerShareUsd =
    monthlyProtocolFeeUsd * (defaultSharePct / 100);
  const annualPartnerShareUsd = monthlyPartnerShareUsd * 12;

  return (
    <section className="p-6 sm:p-8 rounded-3xl surface-bento space-y-6">
      <div className="space-y-2 max-w-2xl">
        <div className="eyebrow-pill">
          <Calculator className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          <span>{defaultSharePct}% Recurring Share Estimator</span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-bold text-white">
          {t.calcHeading}
        </h2>
        <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
          {t.calcSubheading}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Sliders */}
        <div className="lg:col-span-7 space-y-5 p-5 rounded-2xl bg-carbon-950/90 border border-white/[0.08]">
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="aff-calc-merchants"
                className="font-semibold text-slate-200"
              >
                {t.calcMerchantsLabel}
              </label>
              <span className="font-mono tabular-metric text-base font-extrabold text-emerald-400">
                {merchantsCount}
              </span>
            </div>
            <input
              id="aff-calc-merchants"
              type="range"
              min={1}
              max={250}
              step={1}
              value={merchantsCount}
              aria-valuetext={`${merchantsCount} active referred merchants`}
              onChange={(e) => setMerchantsCount(Number(e.target.value))}
              style={
                {
                  "--attr-min": 1,
                  "--attr-max": 250,
                  "--control-value": merchantsCount,
                } as React.CSSProperties
              }
              className="payvify-range-custom"
            />
            <div className="flex justify-between text-[11px] font-mono text-slate-500">
              <span>1 merchant</span>
              <span>250 merchants</span>
            </div>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800/80">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="aff-calc-volume"
                className="font-semibold text-slate-200"
              >
                {t.calcVolumeLabel}
              </label>
              <span className="font-mono tabular-metric text-base font-extrabold text-cyan-300">
                ${avgMonthlyVolume.toLocaleString("en-US")}/mo
              </span>
            </div>
            <input
              id="aff-calc-volume"
              type="range"
              min={1000}
              max={100000}
              step={1000}
              value={avgMonthlyVolume}
              aria-valuetext={`$${avgMonthlyVolume.toLocaleString("en-US")} monthly volume per merchant`}
              onChange={(e) => setAvgMonthlyVolume(Number(e.target.value))}
              style={
                {
                  "--attr-min": 1000,
                  "--attr-max": 100000,
                  "--control-value": avgMonthlyVolume,
                } as React.CSSProperties
              }
              className="payvify-range-custom"
            />
            <div className="flex justify-between text-[11px] font-mono text-slate-500">
              <span>$1,000/mo</span>
              <span>$100,000/mo</span>
            </div>
          </div>
        </div>

        {/* Live Payout Projection Readout */}
        <div className="lg:col-span-5 p-6 rounded-2xl bg-emerald-950/25 border border-emerald-500/40 space-y-4">
          <div className="flex items-center justify-between text-xs pb-2.5 border-b border-white/[0.08]">
            <span className="text-slate-300">{t.calcGrossVolumeLabel}:</span>
            <span className="font-mono tabular-metric font-semibold text-white">
              ${totalReferredMonthlyUsd.toLocaleString("en-US")}/mo
            </span>
          </div>

          <div>
            <div className="text-xs text-slate-300">
              {t.calcMonthlyShareLabel} ({defaultSharePct}% of{" "}
              {activeFeePercent.toFixed(2)}% Fee)
            </div>
            <div className="text-3xl font-extrabold font-mono tabular-metric text-emerald-400 mt-1">
              $
              {monthlyPartnerShareUsd.toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
              <span className="text-sm font-semibold text-emerald-300">
                {" "}
                USDC/mo
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              {`Paid in USDC or USDT once your balance reaches ${formatUsdForText(minPayoutUsd)}.`}
            </p>
          </div>

          <div className="pt-2 border-t border-white/[0.08]">
            <div className="text-xs text-slate-400">
              {t.calcAnnualShareLabel}
            </div>
            <div className="text-2xl font-extrabold font-mono tabular-metric text-white mt-0.5">
              $
              {annualPartnerShareUsd.toLocaleString("en-US", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
              /yr
            </div>
          </div>

          <Link
            href="/register"
            className="btn-primary-fintech w-full py-3 px-4 rounded-xl text-xs"
          >
            <span>{t.heroCtaPrimary}</span>
            <ArrowRight className="w-4 h-4" aria-hidden="true" />
          </Link>
        </div>
      </div>
    </section>
  );
}
