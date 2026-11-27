import React from "react";
import type { Metadata } from "next";
import {
  Activity,
  CheckCircle2,
  AlertTriangle,
  PauseCircle,
  ExternalLink,
  ShieldCheck,
  Server,
} from "lucide-react";
import { getSystemSettingsMap } from "@/lib/db";
import { getPublicNetworkStatusSummary } from "@/lib/rpc-manager";
import { buildPageMetadata } from "@/lib/schema";
import { JsonLd } from "@/components/JsonLd";
import { RpcFailoverDiagram } from "@/components/RpcFailoverDiagram";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
  return buildPageMetadata({
    title:
      "Live Network & Multi-Provider Status | Base, Solana, Bitcoin, Polygon, Arbitrum, BSC",
    description:
      "Real-time operational health, average RPC/Esplora latency, circuit-breaker failover status, and latest synced block and slot heights across EVM, Solana, and Bitcoin.",
    path: "/status",
    keywords: [
      "Payvify status",
      "crypto payment gateway uptime",
      "Solana RPC status",
      "Bitcoin Esplora settlement status",
      "Base Polygon Arbitrum BSC status",
    ],
  });
}

export default async function StatusPage() {
  const summaries = await getPublicNetworkStatusSummary({
    refreshIfStale: true,
  });
  const sysMap = await getSystemSettingsMap();
  const isMaintenance = sysMap.maintenance_mode === "true";

  const enabledNetworks = summaries.filter((s) => s.is_enabled);
  const allOperational =
    !isMaintenance &&
    enabledNetworks.every((s) => s.operational_status === "operational");

  return (
    <>
      <JsonLd
        webPage={{
          type: "WebPage",
          name: "Payvify Live Multi-Chain Network & Infrastructure Status",
          description:
            "Live operational status, average provider response latency, and synced block/slot heights across Base, Polygon, Arbitrum One, BNB Smart Chain, Solana Mainnet, and Bitcoin Mainnet.",
          path: "/status",
          dateModified: new Date().toISOString(),
        }}
        breadcrumbs={[
          { name: "Home", path: "/" },
          { name: "Network Status", path: "/status" },
        ]}
      />

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-10">
        <header className="space-y-4">
          <div className="eyebrow-pill">
            <Activity className="w-3.5 h-3.5 text-emerald-400" />
            <span>Live Multi-Chain Infrastructure Telemetry</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
            Multi-Chain Network &amp; Provider Status
          </h1>
          <p className="text-sm sm:text-base text-slate-300 max-w-3xl leading-relaxed">
            Aggregated real-time health across Payvify&apos;s non-custodial EVM JSON-RPC, Solana JSON-RPC, and Bitcoin Esplora failover pools. Private provider URLs and credentials remain encrypted at rest and are never exposed publicly.
          </p>
        </header>

        {/* Global Status Banner */}
        <div
          className={`p-6 rounded-3xl border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
            allOperational
              ? "surface-bento !border-emerald-500/40"
              : "bg-amber-950/30 border-amber-500/40"
          }`}
        >
          <div className="flex items-center gap-3.5">
            {allOperational ? (
              <CheckCircle2 className="w-7 h-7 text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle className="w-7 h-7 text-amber-400 shrink-0" />
            )}
            <div>
              <div className="text-lg font-extrabold text-white">
                {isMaintenance
                  ? "Scheduled Maintenance Mode Active"
                  : allOperational
                    ? "All Non-Custodial Multi-Chain Routing Systems Operational"
                    : "Partial Provider Pool Degradation — Automatic Failover Active"}
              </div>
              <div className="text-xs text-slate-300 mt-0.5">
                {isMaintenance
                  ? sysMap.maintenance_message
                  : "EVM smart contract routing, Solana atomic SPL/SOL verification, Bitcoin UTXO indexing, and HMAC-SHA256 webhook dispatchers are online."}
              </div>
            </div>
          </div>

          <div className="text-xs font-mono tabular-metric text-slate-400 shrink-0">
            Checked {new Date().toISOString().slice(11, 19)} UTC
          </div>
        </div>

        {/* Network Telemetry Table */}
        <div
          tabIndex={0}
          role="region"
          aria-label="Blockchain Network Telemetry"
          className="table-wrapper"
        >
          <table className="responsive-stack">
            <thead>
              <tr>
                <th>Network</th>
                <th>Status</th>
                <th>Provider Pool Health</th>
                <th>Avg Latency</th>
                <th>Latest Synced Tip</th>
                <th>Explorer</th>
              </tr>
            </thead>
            <tbody>
              {summaries.map((net) => (
                <tr key={net.chain_key}>
                  <th scope="row">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{net.name}</span>
                      <span className="text-[11px] font-mono text-slate-500">
                        ({net.chain_label})
                      </span>
                      {net.is_testnet && (
                        <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-amber-500/20 text-amber-300">
                          TESTNET
                        </span>
                      )}
                    </div>
                  </th>
                  <td data-label="Status">
                    {net.operational_status === "operational" ? (
                      <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-500/20 text-emerald-300">
                        <span className="payvify-status-dot" aria-hidden="true" />
                        Operational
                      </span>
                    ) : net.operational_status === "degraded" ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-500/20 text-amber-300">
                        <AlertTriangle className="w-3.5 h-3.5" />
                        Degraded (Fallback Active)
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold bg-slate-800 text-slate-400">
                        <PauseCircle className="w-3.5 h-3.5" />
                        Disabled by Admin
                      </span>
                    )}
                  </td>
                  <td data-label="Pool Health" className="font-mono text-xs">
                    {net.healthy_endpoints} / {net.configured_endpoints} Healthy
                  </td>
                  <td data-label="Avg Latency" className="font-mono text-xs">
                    {net.avg_latency_ms !== null ? (
                      <span className="text-emerald-400 font-semibold">
                        {net.avg_latency_ms} ms
                      </span>
                    ) : (
                      <span className="text-slate-500">&mdash;</span>
                    )}
                  </td>
                  <td data-label="Latest Tip" className="font-mono text-xs">
                    {net.latest_block ? (
                      <span className="text-sky-300">
                        {net.family === "solana" ? "Slot " : "#"}
                        {Number(net.latest_block).toLocaleString("en-US")}
                      </span>
                    ) : (
                      <span className="text-slate-500">Syncing on demand</span>
                    )}
                  </td>
                  <td data-label="Explorer">
                    <a
                      href={net.explorer_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-emerald-400 hover:underline"
                    >
                      Explorer <ExternalLink className="w-3 h-3" />
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Interactive Multi-RPC Failover Circuit-Breaker Visualizer */}
        <RpcFailoverDiagram />

        {/* Reliability Architecture Explanation */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <Server className="w-4 h-4 text-emerald-400" />
              <span>Multi-Provider Circuit-Breaker Failover</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Every EVM receipt lookup, Solana <code className="font-mono">getTransaction</code> call, and Bitcoin Esplora UTXO check enforces a strict <code className="font-mono text-emerald-300">4,500 ms</code> per-endpoint timeout. If a primary provider returns HTTP 429, 401/403, or times out, it enters an automatic <code className="font-mono">5m / 15m / 60m</code> cooldown while the same request transparently completes on secondary fallback providers.
            </p>
          </div>

          <div className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Zero Custodial Settlement Dependency</span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Because EVM smart contract routing, Solana atomic transfers, and Bitcoin UTXO outputs settle directly on-chain into merchant wallets, funds are never delayed or endangered even during scheduled web maintenance windows.
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
