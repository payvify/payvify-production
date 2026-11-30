"use client";

import React, { useState } from "react";
import Link from "next/link";
import {
  ShieldCheck,
  Wallet,
  Cpu,
  CheckCircle2,
  Pause,
  Play,
  ArrowUpRight,
  Zap,
} from "lucide-react";
import { useSettingsText } from "./SettingsTextProvider";

export interface AtomicSplitDiagramLabels {
  modeLayer2: string;
  modeSolana: string;
  modeDirectLink: string;
  pauseMotion: string;
  playMotion: string;
  buyerTitle: string;
  buyerSubtitle: string;
  routerTitle: string;
  routerSubtitle: string;
  directTitle: string;
  directSubtitle: string;
  merchantTitle: string;
  merchantSubtitle: string;
  feeTitle: string;
  feeSubtitle: string;
  pillZeroCustody: string;
  pillNoPool: string;
  pillZeroChargebacks: string;
  pillNoKyc: string;
  settlementTimeLabel: string;
  networkGasLabel: string;
}

const DEFAULT_LABELS: AtomicSplitDiagramLabels = {
  modeLayer2: "EVM Layer-2 Router",
  modeSolana: "Solana (~0.4s)",
  modeDirectLink: "Direct /@username",
  pauseMotion: "Pause animation",
  playMotion: "Play animation",
  buyerTitle: "Buyer Wallet",
  buyerSubtitle: "USDC · USDT · SOL · BTC",
  routerTitle: "PayvifyRouter",
  routerSubtitle: "Non-Custodial · Atomic Execution",
  directTitle: "Direct /@username",
  directSubtitle: "Deterministic P2P Verification",
  merchantTitle: "Merchant Wallet",
  merchantSubtitle: "Instant Direct Settlement",
  feeTitle: "Protocol Fee",
  feeSubtitle: "Flat Routing · <=5% Cap",
  pillZeroCustody: "Zero Fund Custody",
  pillNoPool: "No Holding Pool",
  pillZeroChargebacks: "Zero Chargebacks",
  pillNoKyc: "No KYC / No KYB Signup",
  settlementTimeLabel: "Finality",
  networkGasLabel: "Avg Gas",
};

interface AtomicSplitDiagramProps {
  /** The fee in percent; the platform fee set in the super admin when left out. */
  feePercent?: number;
  labels?: Partial<AtomicSplitDiagramLabels>;
}

/** "0.5", "99.5", "0.75", "1": up to two decimals, no trailing zeros. */
function percentNumber(value: number): string {
  return String(Math.round(value * 100) / 100);
}

export function AtomicSplitDiagram({
  feePercent,
  labels,
}: AtomicSplitDiagramProps) {
  const t = { ...DEFAULT_LABELS, ...labels };
  const { values } = useSettingsText();
  const [flowMode, setFlowMode] = useState<"layer2" | "solana" | "direct">(
    "layer2"
  );
  const [motionPaused, setMotionPaused] = useState(false);

  const fee = Math.min(100, Math.max(0, Number.isFinite(feePercent) ? Number(feePercent) : values.feePercent));
  const merchantPct = percentNumber(100 - fee);
  const feePct = percentNumber(fee);

  const isLayer2 = flowMode === "layer2";
  const isSolana = flowMode === "solana";
  const isDirect = flowMode === "direct";
  const settlementTime = isSolana ? "~0.4s" : isLayer2 ? "~1.8s" : "~2.0s";
  const gasProfile = isSolana ? "<$0.001" : isLayer2 ? "<$0.01" : "<$0.008";
  const centerBadge = isSolana
    ? "SOLANA 2-IX ATOMIC SPLIT"
    : isLayer2
      ? "SOLIDITY ^0.8.20 ROUTER"
      : "BIP-21 / EIP-681 P2P";
  const centerTitle = isSolana
    ? "Solana Atomic Tx"
    : isLayer2
      ? t.routerTitle
      : t.directTitle;
  const centerSubtitle = isSolana
    ? "SPL / Lamport Split · 1 Signature"
    : isLayer2
      ? t.routerSubtitle
      : t.directSubtitle;
  const walletHint = isSolana
    ? "Ledger / Squads Base58"
    : isDirect
      ? "0x / Base58 / Bech32 bc1q..."
      : "Hardware / Safe Multisig 0x...";

  return (
    <div
      data-motion-paused={motionPaused ? "true" : "false"}
      className="mt-8 rounded-2xl surface-glass overflow-hidden text-left"
    >
      {/* Top Interactive Bar */}
      <div className="px-4 sm:px-6 py-3.5 bg-carbon-950/85 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div
            role="group"
            aria-label="Settlement Architecture Preview Mode"
            className="inline-flex flex-wrap p-1 rounded-xl bg-carbon-900 border border-white/[0.08]"
          >
            <button
              type="button"
              onClick={() => setFlowMode("layer2")}
              aria-pressed={isLayer2}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                isLayer2
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-slate-400 hover:text-white border border-transparent"
              }`}
            >
              {t.modeLayer2}
            </button>
            <button
              type="button"
              onClick={() => setFlowMode("solana")}
              aria-pressed={isSolana}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                isSolana
                  ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                  : "text-slate-400 hover:text-white border border-transparent"
              }`}
            >
              {t.modeSolana}
            </button>
            <button
              type="button"
              onClick={() => setFlowMode("direct")}
              aria-pressed={isDirect}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                isDirect
                  ? "bg-cyan-500/20 text-cyan-300 border border-cyan-500/40"
                  : "text-slate-400 hover:text-white border border-transparent"
              }`}
            >
              {t.modeDirectLink}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-carbon-900 border border-white/[0.08] font-mono tabular-metric text-slate-300">
            <Zap className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
            <span className="text-slate-400">{t.settlementTimeLabel}:</span>
            <strong className="text-emerald-300">{settlementTime}</strong>
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-carbon-900 border border-white/[0.08] font-mono tabular-metric text-slate-300">
            <span className="text-slate-400">{t.networkGasLabel}:</span>
            <strong className="text-cyan-300">{gasProfile}</strong>
          </span>

          {/* WCAG 2.2.2 Pause/Stop/Hide control (label toggles, no aria-pressed per Modern Web Guidance) */}
          <button
            type="button"
            onClick={() => setMotionPaused((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-carbon-900 border border-white/[0.08] text-slate-300 hover:text-white hover:border-emerald-500/40 transition-colors"
          >
            {motionPaused ? (
              <>
                <Play className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                <span>{t.playMotion}</span>
              </>
            ) : (
              <>
                <Pause className="w-3 h-3 text-slate-400" aria-hidden="true" />
                <span>{t.pauseMotion}</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Main Geometric SVG + Node Architecture */}
      <div className="p-5 sm:p-7">
        {/* Desktop & Tablet Precision Vector Flow */}
        <div className="hidden md:block">
          <svg
            viewBox="0 0 900 248"
            className="w-full h-auto select-none"
            role="img"
            aria-label={`Payvify Non-Custodial Atomic Split Settlement Flow from Buyer Wallet through PayvifyRouter Smart Contract to Merchant Wallet (${merchantPct}%) and Protocol Fee (${feePct}%)`}
          >
            <defs>
              <linearGradient
                id="pvfPrimaryFlow"
                x1="0%"
                y1="0%"
                x2="100%"
                y2="0%"
              >
                <stop offset="0%" stopColor="#10b981" />
                <stop offset="100%" stopColor="#06b6d4" />
              </linearGradient>
              <linearGradient
                id="pvfSecondaryFlow"
                x1="0%"
                y1="0%"
                x2="100%"
                y2="0%"
              >
                <stop offset="0%" stopColor="#0d9488" />
                <stop offset="100%" stopColor="#64748b" />
              </linearGradient>
              <radialGradient id="pvfRouterGlow" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#06b6d4" stopOpacity="0" />
              </radialGradient>
              <pattern
                id="pvfDotGrid"
                width="20"
                height="20"
                patternUnits="userSpaceOnUse"
              >
                <circle cx="2" cy="2" r="1" fill="rgba(255,255,255,0.06)" />
              </pattern>
            </defs>

            {/* Subtle Architectural Dot Backdrop */}
            <rect width="900" height="248" fill="url(#pvfDotGrid)" />
            <circle cx="435" cy="124" r="112" fill="url(#pvfRouterGlow)" />

            {/* Connector 1: Buyer -> Center Router */}
            <path
              d="M 226 124 L 328 124"
              fill="none"
              stroke="#1e293b"
              strokeWidth="3"
              strokeLinecap="round"
            />
            <path
              d="M 226 124 L 328 124"
              fill="none"
              stroke="url(#pvfPrimaryFlow)"
              strokeWidth="3"
              strokeDasharray="10 8"
              strokeLinecap="round"
              className="payvify-flow-dash"
            />

            {/* Connector 2 (Primary 99.5%): Center Router -> Merchant Wallet */}
            <path
              d="M 542 108 C 595 108, 602 68, 654 68"
              fill="none"
              stroke="#1e293b"
              strokeWidth="3.5"
              strokeLinecap="round"
            />
            <path
              d="M 542 108 C 595 108, 602 68, 654 68"
              fill="none"
              stroke="url(#pvfPrimaryFlow)"
              strokeWidth="3.5"
              strokeDasharray="12 6"
              strokeLinecap="round"
              className="payvify-flow-dash"
            />

            {/* Connector 3 (Secondary 0.5%): Center Router -> Protocol Fee */}
            <path
              d="M 542 142 C 595 142, 602 184, 654 184"
              fill="none"
              stroke="#1e293b"
              strokeWidth="2"
              strokeLinecap="round"
            />
            <path
              d="M 542 142 C 595 142, 602 184, 654 184"
              fill="none"
              stroke="url(#pvfSecondaryFlow)"
              strokeWidth="2"
              strokeDasharray="7 11"
              strokeLinecap="round"
              className="payvify-flow-dash-slow"
            />

            {/* Left Node: Buyer Wallet */}
            <g transform="translate(16, 72)">
              <rect
                width="210"
                height="104"
                rx="16"
                fill="#0b101b"
                stroke="#334155"
                strokeWidth="1.5"
              />
              <rect
                x="16"
                y="18"
                width="34"
                height="34"
                rx="9"
                fill="rgba(56, 189, 248, 0.12)"
                stroke="rgba(56, 189, 248, 0.35)"
              />
              <path
                d="M26 31h14v10H26z M26 29a2 2 0 0 1 2-2h10"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
              <text
                x="60"
                y="33"
                fill="#f8fafc"
                fontSize="14"
                fontWeight="700"
                fontFamily="system-ui, sans-serif"
              >
                {t.buyerTitle}
              </text>
              <text
                x="60"
                y="50"
                fill="#94a3b8"
                fontSize="11"
                fontFamily="ui-monospace, monospace"
              >
                100.0% Input
              </text>
              <rect
                x="16"
                y="66"
                width="178"
                height="24"
                rx="6"
                fill="#111827"
                stroke="#1e293b"
              />
              <text
                x="105"
                y="82"
                textAnchor="middle"
                fill="#cbd5e1"
                fontSize="10.5"
                fontWeight="600"
                fontFamily="ui-monospace, monospace"
              >
                {t.buyerSubtitle}
              </text>
            </g>

            {/* Center Node: Atomic Multi-Chain Router */}
            <g transform="translate(328, 56)">
              <rect
                x="-6"
                y="-6"
                width="226"
                height="148"
                rx="22"
                fill="none"
                stroke={isDirect ? "#38bdf8" : "#10b981"}
                strokeWidth="1.5"
                className="payvify-pulse-ring"
              />
              <rect
                width="214"
                height="136"
                rx="18"
                fill="#0a131f"
                stroke={isDirect ? "#38bdf8" : "#10b981"}
                strokeWidth="1.75"
              />
              <rect
                x="16"
                y="16"
                width="182"
                height="22"
                rx="11"
                fill={
                  isDirect
                    ? "rgba(56, 189, 248, 0.14)"
                    : "rgba(16, 185, 129, 0.14)"
                }
              />
              <text
                x="107"
                y="31"
                textAnchor="middle"
                fill={isDirect ? "#7dd3fc" : "#34d399"}
                fontSize="10"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {centerBadge}
              </text>
              <text
                x="107"
                y="64"
                textAnchor="middle"
                fill="#ffffff"
                fontSize="15.5"
                fontWeight="800"
                fontFamily="system-ui, sans-serif"
              >
                {centerTitle}
              </text>
              <text
                x="107"
                y="84"
                textAnchor="middle"
                fill="#94a3b8"
                fontSize="11"
                fontFamily="system-ui, sans-serif"
              >
                {centerSubtitle}
              </text>
              <rect
                x="22"
                y="98"
                width="170"
                height="24"
                rx="6"
                fill="#070b12"
                stroke="#1e293b"
              />
              <text
                x="107"
                y="114"
                textAnchor="middle"
                fill="#34d399"
                fontSize="10.5"
                fontWeight="600"
                fontFamily="ui-monospace, monospace"
              >
                Balance Held: $0.00
              </text>
            </g>

            {/* Right Branch 1 (Primary): Merchant Wallet (99.5%) */}
            <g transform="translate(654, 18)">
              <rect
                width="230"
                height="98"
                rx="16"
                fill="#071915"
                stroke="#10b981"
                strokeWidth="1.6"
              />
              <text
                x="18"
                y="30"
                fill="#34d399"
                fontSize="19"
                fontWeight="800"
                fontFamily="ui-monospace, monospace"
              >
                {merchantPct}%
              </text>
              <rect
                x="92"
                y="15"
                width="122"
                height="20"
                rx="10"
                fill="rgba(16, 185, 129, 0.18)"
              />
              <text
                x="153"
                y="29"
                textAnchor="middle"
                fill="#6ee7b7"
                fontSize="9.5"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                DIRECT TO WALLET
              </text>
              <text
                x="18"
                y="55"
                fill="#ffffff"
                fontSize="14"
                fontWeight="700"
                fontFamily="system-ui, sans-serif"
              >
                {t.merchantTitle}
              </text>
              <text
                x="18"
                y="74"
                fill="#a7f3d0"
                fontSize="11"
                fontFamily="system-ui, sans-serif"
              >
                {t.merchantSubtitle}
              </text>
              <text
                x="18"
                y="89"
                fill="#64748b"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                {walletHint}
              </text>
            </g>

            {/* Right Branch 2 (Secondary): Protocol Fee (0.5%) */}
            <g transform="translate(654, 140)">
              <rect
                width="230"
                height="90"
                rx="16"
                fill="#0b101b"
                stroke="#334155"
                strokeWidth="1.25"
              />
              <text
                x="18"
                y="30"
                fill="#cbd5e1"
                fontSize="16"
                fontWeight="800"
                fontFamily="ui-monospace, monospace"
              >
                {feePct}%
              </text>
              <text
                x="78"
                y="29"
                fill="#94a3b8"
                fontSize="11"
                fontWeight="600"
                fontFamily="ui-monospace, monospace"
              >
                {t.feeTitle}
              </text>
              <text
                x="18"
                y="53"
                fill="#94a3b8"
                fontSize="11"
                fontFamily="system-ui, sans-serif"
              >
                {t.feeSubtitle}
              </text>
              <text
                x="18"
                y="72"
                fill="#64748b"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                MAX_FEE_BPS = 500 Immutable
              </text>
            </g>
          </svg>
        </div>

        {/* Mobile Stacked Responsive Flow (Zero Horizontal Overflow, CLS = 0) */}
        <div className="md:hidden space-y-3">
          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center">
                <Wallet className="w-4 h-4 text-sky-400" aria-hidden="true" />
              </div>
              <div>
                <div className="text-sm font-bold text-white">{t.buyerTitle}</div>
                <div className="text-xs font-mono text-slate-400">
                  {t.buyerSubtitle}
                </div>
              </div>
            </div>
            <span className="text-xs font-mono font-bold text-slate-300">
              100%
            </span>
          </div>

          <div className="p-4 rounded-xl bg-carbon-950 border border-emerald-500/45 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-mono font-bold text-emerald-300">
                <Cpu className="w-3.5 h-3.5" aria-hidden="true" />
                {centerTitle}
              </span>
              <span className="text-[11px] font-mono text-emerald-400">
                Balance: $0.00
              </span>
            </div>
            <div className="text-xs text-slate-300">{centerSubtitle}</div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="p-4 rounded-xl bg-emerald-950/30 border border-emerald-500/45">
              <div className="flex items-center justify-between">
                <span className="text-lg font-extrabold font-mono text-emerald-400">
                  {merchantPct}%
                </span>
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
                  Direct
                </span>
              </div>
              <div className="text-sm font-bold text-white mt-1">
                {t.merchantTitle}
              </div>
              <div className="text-xs text-slate-300">{t.merchantSubtitle}</div>
            </div>

            <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800">
              <div className="text-lg font-extrabold font-mono text-slate-300">
                {feePct}%
              </div>
              <div className="text-sm font-bold text-slate-200 mt-1">
                {t.feeTitle}
              </div>
              <div className="text-xs text-slate-400">{t.feeSubtitle}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Trust Pill Bar */}
      <div className="px-4 sm:px-6 py-3.5 bg-carbon-950/85 border-t border-white/[0.08] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-carbon-900 border border-white/[0.08] text-slate-200 font-medium">
            <ShieldCheck
              className="w-3.5 h-3.5 text-emerald-400"
              aria-hidden="true"
            />
            {t.pillZeroCustody}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-carbon-900 border border-white/[0.08] text-slate-200 font-medium">
            <CheckCircle2
              className="w-3.5 h-3.5 text-emerald-400"
              aria-hidden="true"
            />
            {t.pillNoPool}
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-carbon-900 border border-white/[0.08] text-slate-200 font-medium">
            <CheckCircle2
              className="w-3.5 h-3.5 text-emerald-400"
              aria-hidden="true"
            />
            {t.pillZeroChargebacks}
          </span>
        </div>

        <Link
          href="/no-kyc-compliance"
          className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 hover:bg-emerald-500/25 text-xs font-semibold transition-colors"
        >
          <span>{t.pillNoKyc}</span>
          <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
