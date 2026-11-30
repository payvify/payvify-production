"use client";

import React, { useState } from "react";
import {
  Calculator,
  TrendingUp,
  CheckCircle2,
  Globe,
  CreditCard,
  ShieldCheck,
} from "lucide-react";
import type { TranslationDictionary } from "@/i18n/en";
import { useSettingsText } from "@/components/SettingsTextProvider";
import { formatPercentForText } from "@/lib/settings-text";

interface FeeCalculatorProps {
  dict: TranslationDictionary;
  /**
   * The fee to calculate with, in percent: the page passes the live fee
   * (0 while a zero-fee promotion is on). Without it, the fee set in the
   * super admin (SettingsTextProvider).
   */
  platformFeePercent?: number;
}

export function FeeCalculator({
  dict,
  platformFeePercent: feeProp,
}: FeeCalculatorProps) {
  const { values } = useSettingsText();
  const platformFeePercent =
    typeof feeProp === "number" && Number.isFinite(feeProp) ? feeProp : values.feePercent;
  const [monthlyVolume, setMonthlyVolume] = useState<number>(50000);
  const [avgOrder, setAvgOrder] = useState<number>(65);

  const safeVolume = Math.max(0, Math.min(10000000, monthlyVolume || 0));
  const txCount = Math.max(1, Math.round(safeVolume / avgOrder));

  const payvifyFee = safeVolume * (platformFeePercent / 100);
  const legacyCardFee = safeVolume * 0.029 + txCount * 0.3;
  const internationalWireFee = safeVolume * 0.045;

  const monthlySavingsVsCards = Math.max(0, legacyCardFee - payvifyFee);
  const annualSavingsVsCards = monthlySavingsVsCards * 12;

  const monthlySavingsVsWires = Math.max(0, internationalWireFee - payvifyFee);
  const annualSavingsVsWires = monthlySavingsVsWires * 12;

  const formatUsd = (val: number) =>
    new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
      maximumFractionDigits: 0,
    }).format(val);

  const sliderClamped = Math.max(1000, Math.min(500000, safeVolume));
  const maxComparedFee = Math.max(1, payvifyFee, legacyCardFee, internationalWireFee);
  const payvifyBarPct = Math.max(4, Math.min(100, (payvifyFee / maxComparedFee) * 100));
  const cardBarPct = Math.max(8, Math.min(100, (legacyCardFee / maxComparedFee) * 100));
  const wireBarPct = Math.max(12, Math.min(100, (internationalWireFee / maxComparedFee) * 100));

  return (
    <section
      aria-labelledby="fee-calculator-heading"
      className="rounded-3xl surface-bento p-6 sm:p-10"
    >
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 mb-8">
        <div>
          <div className="eyebrow-pill mb-3">
            <Calculator className="w-3.5 h-3.5 text-emerald-400" />
            <span>Transparent Unit Economics</span>
          </div>
          <h2
            id="fee-calculator-heading"
            className="text-2xl sm:text-3xl font-bold tracking-tight text-white"
          >
            {dict.calculator.heading}
          </h2>
          <p className="text-sm text-slate-400 mt-2 max-w-3xl">
            {dict.calculator.subheading}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        <div className="lg:col-span-7 space-y-6">
          {/* Synchronized Volume Slider + Direct Numeric Input */}
          <div className="p-5 rounded-2xl bg-carbon-950/85 border border-white/[0.08] space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <label
                htmlFor="volume-slider"
                className="text-sm font-medium text-slate-300"
              >
                {dict.calculator.monthlyVolume}
              </label>

              <div className="flex items-center gap-2">
                <label htmlFor="direct-volume-input" className="sr-only">
                  {dict.calculator.directVolumeInputLabel}
                </label>
                <span className="text-sm font-mono font-bold text-slate-400">
                  $
                </span>
                <input
                  id="direct-volume-input"
                  type="number"
                  min={100}
                  max={10000000}
                  step={500}
                  value={monthlyVolume}
                  onChange={(e) => {
                    const next = Number(e.target.value);
                    setMonthlyVolume(Number.isFinite(next) ? next : 0);
                  }}
                  className="w-36 px-3 py-1.5 rounded-xl bg-carbon-900 border border-white/[0.12] focus:border-emerald-500 focus:outline-none text-right text-base font-bold font-mono tabular-metric text-emerald-400"
                />
              </div>
            </div>

            <input
              id="volume-slider"
              type="range"
              min={1000}
              max={500000}
              step={1000}
              value={sliderClamped}
              aria-valuetext={formatUsd(safeVolume)}
              onChange={(e) => setMonthlyVolume(Number(e.target.value))}
              className="w-full h-2 rounded-lg bg-slate-800 payvify-slider"
            />
            <div className="flex justify-between text-xs font-mono tabular-metric text-slate-400">
              <span>$1,000</span>
              <span>$100,000</span>
              <span>$250,000</span>
              <span>$500,000+</span>
            </div>
          </div>

          {/* Average Order Value Selector */}
          <div className="p-5 rounded-2xl bg-carbon-950/85 border border-white/[0.08]">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-slate-300 tabular-metric">
                {dict.calculator.avgOrderValue} ({txCount.toLocaleString("en-US")}{" "}
                orders/mo)
              </span>
              <span className="text-sm font-mono tabular-metric font-semibold text-white">
                ${avgOrder}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[25, 65, 150, 500].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setAvgOrder(preset)}
                  className={`py-2 px-3 rounded-xl text-xs font-mono tabular-metric font-semibold border transition-colors ${
                    avgOrder === preset
                      ? "bg-emerald-500/20 border-emerald-500/50 text-emerald-300"
                      : "bg-carbon-900 border-white/[0.08] text-slate-400 hover:text-white hover:border-white/[0.16]"
                  }`}
                >
                  ${preset} AOV
                </button>
              ))}
            </div>
          </div>

          {/* Comparative Horizontal Fee Cost Bars */}
          <div className="p-5 rounded-2xl bg-carbon-950/85 border border-white/[0.08] space-y-4">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-bold text-emerald-300">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>Payvify ({formatPercentForText(platformFeePercent)})</span>
                </span>
                <span className="font-mono tabular-metric font-bold text-emerald-400">
                  {formatUsd(payvifyFee)}/mo
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-carbon-900 border border-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-cyan-400 transition-all duration-200"
                  style={{ width: `${payvifyBarPct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {dict.calculator.payvifySubnote}
              </p>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
                  <CreditCard className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span>{dict.calculator.legacyCardLabel}</span>
                </span>
                <span className="font-mono tabular-metric font-bold text-rose-400">
                  {formatUsd(legacyCardFee)}/mo
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-carbon-900 border border-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full bg-rose-500/80 transition-all duration-200"
                  style={{ width: `${cardBarPct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {dict.calculator.cardSubnote}
              </p>
            </div>

            <div className="space-y-1.5 pt-2 border-t border-white/[0.06]">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-300">
                  <Globe className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span>{dict.calculator.wireCrossBorderLabel}</span>
                </span>
                <span className="font-mono tabular-metric font-bold text-amber-300">
                  {formatUsd(internationalWireFee)}/mo
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-carbon-900 border border-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full bg-amber-500/80 transition-all duration-200"
                  style={{ width: `${wireBarPct}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-400 leading-snug">
                {dict.calculator.wireSubnote}
              </p>
            </div>
          </div>
        </div>

        {/* Real-Time Net Margin Retained Panel */}
        <div className="lg:col-span-5 p-6 sm:p-8 rounded-2xl bg-gradient-to-br from-emerald-950/45 via-carbon-950 to-carbon-950 border border-emerald-500/35 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-emerald-400 mb-1.5">
                <TrendingUp className="w-4 h-4" />
                <span>{dict.calculator.annualSavingsLabel}</span>
              </div>
              <div className="text-4xl sm:text-5xl font-extrabold font-mono tabular-metric bg-gradient-to-r from-emerald-300 via-emerald-200 to-cyan-300 bg-clip-text text-transparent tracking-tight">
                {formatUsd(annualSavingsVsCards)}
              </div>
              <p className="text-xs sm:text-sm text-slate-300 mt-1.5">
                {dict.calculator.monthlySavingsLabel}:{" "}
                <strong className="font-mono tabular-metric text-emerald-400">
                  {formatUsd(monthlySavingsVsCards)}/mo
                </strong>
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-carbon-900/90 border border-white/[0.08] flex items-center justify-between gap-2 text-xs">
              <span className="text-slate-300">
                {dict.calculator.annualSavingsVsWiresLabel}:
              </span>
              <strong className="font-mono tabular-metric text-sm text-cyan-300">
                {formatUsd(annualSavingsVsWires)}/yr
              </strong>
            </div>
          </div>

          <ul className="space-y-2.5 text-xs text-slate-300 border-t border-white/[0.08] pt-5">
            <li className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                {(100 - platformFeePercent).toFixed(2)}% routed directly to your
                wallet in-block
              </span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Zero $25 chargeback dispute fees or 180-day rolling reserves
              </span>
            </li>
            <li className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>
                Instant 24/7 global finality vs. 2-5 business day wire holds
              </span>
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}
