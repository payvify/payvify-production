"use client";

import React, { useState } from "react";
import {
  Server,
  AlertTriangle,
  CheckCircle2,
  RefreshCcw,
  Pause,
  Play,
  ShieldCheck,
} from "lucide-react";

export function RpcFailoverDiagram() {
  const [failoverActive, setFailoverActive] = useState(false);
  const [motionPaused, setMotionPaused] = useState(false);

  return (
    <section
      aria-labelledby="rpc-failover-heading"
      data-motion-paused={motionPaused ? "true" : "false"}
      className="rounded-2xl bg-carbon-900 border border-slate-800 overflow-hidden"
    >
      <div className="px-5 sm:px-7 py-4 bg-carbon-950 border-b border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-wider text-emerald-400">
            <Server className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Interactive Circuit-Breaker Telemetry</span>
          </div>
          <h2
            id="rpc-failover-heading"
            className="text-base sm:text-lg font-bold text-white"
          >
            Multi-RPC Automatic Failover &amp; Cooldown Isolator
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setFailoverActive((prev) => !prev)}
            aria-pressed={failoverActive}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-colors ${
              failoverActive
                ? "bg-amber-500/20 text-amber-200 border-amber-500/45 hover:bg-amber-500/30"
                : "bg-emerald-500/15 text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/25"
            }`}
          >
            <RefreshCcw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              {failoverActive
                ? "Restore RPC #1 Primary"
                : "Simulate HTTP 429 Failover"}
            </span>
          </button>

          {/* WCAG 2.2.2 Pause/Play Control */}
          <button
            type="button"
            onClick={() => setMotionPaused((prev) => !prev)}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-medium bg-carbon-900 border border-slate-800 text-slate-300 hover:text-white transition-colors"
          >
            {motionPaused ? (
              <>
                <Play className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                <span>Play</span>
              </>
            ) : (
              <>
                <Pause className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                <span>Pause</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="p-5 sm:p-7 space-y-5">
        <div className="hidden md:block">
          <svg
            viewBox="0 0 880 230"
            className="w-full h-auto select-none"
            role="img"
            aria-label={
              failoverActive
                ? "RPC #1 tripped into HTTP 429 Cooldown; verification traffic automatically rerouted through RPC #2 Backup with zero merchant downtime."
                : "Verification traffic routing cleanly through healthy Primary RPC #1 with RPC #2 on hot standby."
            }
          >
            {/* Path to RPC #1 (Top) */}
            <path
              d="M 210 115 C 265 115, 275 62, 330 62"
              fill="none"
              stroke={failoverActive ? "#451a24" : "#1e293b"}
              strokeWidth="3"
              strokeLinecap="round"
            />
            {!failoverActive && (
              <path
                d="M 210 115 C 265 115, 275 62, 330 62"
                fill="none"
                stroke="#10b981"
                strokeWidth="3"
                strokeDasharray="10 8"
                strokeLinecap="round"
                className="payvify-flow-dash"
              />
            )}

            {/* Path from RPC #1 -> Settlement */}
            <path
              d="M 555 62 C 610 62, 620 115, 670 115"
              fill="none"
              stroke={failoverActive ? "#451a24" : "#1e293b"}
              strokeWidth="3"
              strokeLinecap="round"
            />
            {!failoverActive && (
              <path
                d="M 555 62 C 610 62, 620 115, 670 115"
                fill="none"
                stroke="#10b981"
                strokeWidth="3"
                strokeDasharray="10 8"
                strokeLinecap="round"
                className="payvify-flow-dash"
              />
            )}

            {/* Path to RPC #2 Backup (Bottom) */}
            <path
              d="M 210 115 C 265 115, 275 168, 330 168"
              fill="none"
              stroke="#1e293b"
              strokeWidth="3"
              strokeLinecap="round"
            />
            {failoverActive && (
              <path
                d="M 210 115 C 265 115, 275 168, 330 168"
                fill="none"
                stroke="#38bdf8"
                strokeWidth="3.5"
                strokeDasharray="10 8"
                strokeLinecap="round"
                className="payvify-flow-dash"
              />
            )}

            {/* Path from RPC #2 -> Settlement */}
            <path
              d="M 555 168 C 610 168, 620 115, 670 115"
              fill="none"
              stroke="#1e293b"
              strokeWidth="3"
              strokeLinecap="round"
            />
            {failoverActive && (
              <path
                d="M 555 168 C 610 168, 620 115, 670 115"
                fill="none"
                stroke="#10b981"
                strokeWidth="3.5"
                strokeDasharray="10 8"
                strokeLinecap="round"
                className="payvify-flow-dash"
              />
            )}

            {/* Left Node: Verification Request */}
            <g transform="translate(14, 72)">
              <rect
                width="196"
                height="86"
                rx="14"
                fill="#0b101b"
                stroke="#334155"
                strokeWidth="1.5"
              />
              <text
                x="16"
                y="29"
                fill="#f8fafc"
                fontSize="13"
                fontWeight="700"
                fontFamily="system-ui, sans-serif"
              >
                withRpcFailover()
              </text>
              <text
                x="16"
                y="49"
                fill="#94a3b8"
                fontSize="11"
                fontFamily="ui-monospace, monospace"
              >
                getTransactionReceipt
              </text>
              <text
                x="16"
                y="68"
                fill="#38bdf8"
                fontSize="10.5"
                fontWeight="600"
                fontFamily="ui-monospace, monospace"
              >
                SLA Timeout: 4,500 ms
              </text>
            </g>

            {/* Top Center Node: RPC #1 Primary */}
            <g transform="translate(330, 18)">
              <rect
                width="225"
                height="88"
                rx="14"
                fill={failoverActive ? "#1f0f16" : "#071915"}
                stroke={failoverActive ? "#f59e0b" : "#10b981"}
                strokeWidth="1.6"
              />
              <text
                x="16"
                y="28"
                fill="#ffffff"
                fontSize="13"
                fontWeight="700"
                fontFamily="system-ui, sans-serif"
              >
                RPC #1 (Primary Pool)
              </text>
              <text
                x="16"
                y="48"
                fill={failoverActive ? "#fcd34d" : "#6ee7b7"}
                fontSize="11"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {failoverActive
                  ? "TRIPPED · HTTP 429 COOLDOWN"
                  : "HEALTHY · 38 ms Latency"}
              </text>
              <text
                x="16"
                y="68"
                fill="#94a3b8"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                {failoverActive
                  ? "Isolated 5m backoff · Zero retry stall"
                  : "AES-256-GCM Masked Endpoint"}
              </text>
            </g>

            {/* Bottom Center Node: RPC #2 Backup */}
            <g transform="translate(330, 124)">
              <rect
                width="225"
                height="88"
                rx="14"
                fill={failoverActive ? "#081926" : "#0b101b"}
                stroke={failoverActive ? "#38bdf8" : "#334155"}
                strokeWidth={failoverActive ? "1.8" : "1.3"}
              />
              <text
                x="16"
                y="28"
                fill="#ffffff"
                fontSize="13"
                fontWeight="700"
                fontFamily="system-ui, sans-serif"
              >
                RPC #2 (Backup Node)
              </text>
              <text
                x="16"
                y="48"
                fill={failoverActive ? "#7dd3fc" : "#94a3b8"}
                fontSize="11"
                fontWeight="700"
                fontFamily="ui-monospace, monospace"
              >
                {failoverActive
                  ? "ACTIVE FAILOVER · 52 ms"
                  : "HOT STANDBY · Priority 2"}
              </text>
              <text
                x="16"
                y="68"
                fill="#94a3b8"
                fontSize="10"
                fontFamily="ui-monospace, monospace"
              >
                {failoverActive
                  ? "Instant <20ms switchover completed"
                  : "Ready for instant circuit switch"}
              </text>
            </g>

            {/* Right Node: Verified On-Chain */}
            <g transform="translate(670, 72)">
              <rect
                width="196"
                height="86"
                rx="14"
                fill="#071915"
                stroke="#10b981"
                strokeWidth="1.6"
              />
              <text
                x="16"
                y="29"
                fill="#34d399"
                fontSize="13"
                fontWeight="800"
                fontFamily="system-ui, sans-serif"
              >
                Verified &amp; Settled
              </text>
              <text
                x="16"
                y="49"
                fill="#e2e8f0"
                fontSize="11"
                fontFamily="ui-monospace, monospace"
              >
                Checkout Stays Available
              </text>
              <text
                x="16"
                y="68"
                fill="#6ee7b7"
                fontSize="10.5"
                fontFamily="ui-monospace, monospace"
              >
                HMAC Webhook Dispatched
              </text>
            </g>
          </svg>
        </div>

        {/* Mobile View */}
        <div className="md:hidden grid grid-cols-1 gap-3">
          <div
            className={`p-4 rounded-xl border ${
              failoverActive
                ? "bg-amber-950/25 border-amber-500/45"
                : "bg-emerald-950/25 border-emerald-500/45"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="font-bold text-white">RPC #1 (Primary)</span>
              <span
                className={
                  failoverActive ? "text-amber-300" : "text-emerald-300"
                }
              >
                {failoverActive ? "HTTP 429 Cooldown (5m)" : "Healthy · 38ms"}
              </span>
            </div>
          </div>

          <div
            className={`p-4 rounded-xl border ${
              failoverActive
                ? "bg-sky-950/30 border-sky-500/50"
                : "bg-carbon-950 border-slate-800"
            }`}
          >
            <div className="flex items-center justify-between text-xs font-mono">
              <span className="font-bold text-white">RPC #2 (Backup)</span>
              <span
                className={failoverActive ? "text-sky-300" : "text-slate-400"}
              >
                {failoverActive ? "Active Reroute · 52ms" : "Hot Standby"}
              </span>
            </div>
          </div>
        </div>

        {/* Live Status Explanation Bar */}
        <div
          role="status"
          aria-live="polite"
          className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs"
        >
          <div className="flex items-center gap-2 text-slate-300">
            {failoverActive ? (
              <AlertTriangle
                className="w-4 h-4 text-amber-400 shrink-0"
                aria-hidden="true"
              />
            ) : (
              <CheckCircle2
                className="w-4 h-4 text-emerald-400 shrink-0"
                aria-hidden="true"
              />
            )}
            <span>
              {failoverActive
                ? "Circuit breaker isolated RPC #1 (HTTP 429) into a 5-minute cooldown and rerouted live receipt verification to RPC #2 in <20ms."
                : "Primary encrypted RPC node is serving on-chain receipt & ERC-20 log checks within 38ms. Backup pool is synchronized on standby."}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 font-mono text-emerald-300 shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Zero Dropped Invoices
          </span>
        </div>
      </div>
    </section>
  );
}
