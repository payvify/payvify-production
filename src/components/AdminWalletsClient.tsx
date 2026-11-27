"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { getAddress, isAddress } from "viem";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  Cpu,
  Layers,
  Loader2,
  Lock,
  Save,
  Wallet,
} from "lucide-react";
import {
  SEED_PLACEHOLDER_EVM_TREASURY,
  isValidBitcoinAddress,
  isValidSolanaAddress,
} from "@/lib/chain-constants";
import type { PlatformSettingsRow } from "@/lib/db";
import type { MultiChainAdminSettingsView } from "@/lib/admin-multichain-settings";
import type { TreasuryMisconfigurationWarning } from "@/lib/runtime-config";
import type { ChainWalletInspectionResult } from "@/app/api/admin/wallets/inspect/route";

function inspectEvmChecksum(
  raw: string,
  optional = false
): {
  state:
    | "empty"
    | "placeholder"
    | "checksum_valid"
    | "lowercase_valid"
    | "invalid";
  checksummed?: string;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    return { state: optional ? "empty" : "invalid" };
  }
  if (!isAddress(trimmed, { strict: false })) {
    return { state: "invalid" };
  }
  const exactChecksum = getAddress(trimmed);
  if (
    !optional &&
    exactChecksum.toLowerCase() === SEED_PLACEHOLDER_EVM_TREASURY.toLowerCase()
  ) {
    return { state: "placeholder", checksummed: exactChecksum };
  }
  if (trimmed === exactChecksum) {
    return { state: "checksum_valid", checksummed: exactChecksum };
  }
  return { state: "lowercase_valid", checksummed: exactChecksum };
}

export function AdminWalletsClient({
  initialSettings,
  initialMultiChainSettings,
  initialWarnings,
}: {
  initialSettings: PlatformSettingsRow;
  initialMultiChainSettings?: MultiChainAdminSettingsView;
  initialWarnings: TreasuryMisconfigurationWarning;
}) {
  const router = useRouter();

  const [treasuryBase, setTreasuryBase] = useState(
    initialSettings.treasury_base
  );
  const [treasuryPolygon, setTreasuryPolygon] = useState(
    initialSettings.treasury_polygon
  );
  const [treasuryArbitrum, setTreasuryArbitrum] = useState(
    initialSettings.treasury_arbitrum
  );
  const [treasuryBsc, setTreasuryBsc] = useState(initialSettings.treasury_bsc);
  const [treasurySepolia, setTreasurySepolia] = useState(
    initialSettings.treasury_base_sepolia
  );

  const [routerBase, setRouterBase] = useState(initialSettings.router_base);
  const [routerPolygon, setRouterPolygon] = useState(
    initialSettings.router_polygon
  );
  const [routerArbitrum, setRouterArbitrum] = useState(
    initialSettings.router_arbitrum
  );
  const [routerBsc, setRouterBsc] = useState(initialSettings.router_bsc);
  const [routerSepolia, setRouterSepolia] = useState(
    initialSettings.router_base_sepolia
  );

  const [treasurySolana, setTreasurySolana] = useState(
    initialMultiChainSettings?.treasury_solana_address || ""
  );
  const [treasuryBitcoin, setTreasuryBitcoin] = useState(
    initialMultiChainSettings?.treasury_bitcoin_address || ""
  );
  const [btcFeeMode, setBtcFeeMode] = useState<
    "direct_merchant_verified" | "atomic_multi_output"
  >(initialMultiChainSettings?.btc_fee_mode || "direct_merchant_verified");

  const [stepUpPin, setStepUpPin] = useState("");
  const [stepUpCode, setStepUpCode] = useState("");
  const [saving, setSaving] = useState(false);

  const [inspecting, setInspecting] = useState(false);
  const [inspectionRows, setInspectionRows] = useState<
    ChainWalletInspectionResult[] | null
  >(null);
  const [warnings, setWarnings] =
    useState<TreasuryMisconfigurationWarning>(initialWarnings);

  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  const handleApplyBaseToAllEvmMainnets = () => {
    const clean = treasuryBase.trim();
    if (!isAddress(clean, { strict: false })) {
      setBanner({
        type: "error",
        text: "Enter a valid 0x EVM address in Base Mainnet Treasury first before applying across EVM Mainnets.",
      });
      return;
    }
    const checksummed = getAddress(clean);
    setTreasuryBase(checksummed);
    setTreasuryPolygon(checksummed);
    setTreasuryArbitrum(checksummed);
    setTreasuryBsc(checksummed);
    setBanner({
      type: "success",
      text: `Applied EIP-55 checksummed address ${checksummed} across Base, Polygon, Arbitrum, and BNB Smart Chain. Confirm step-up below to persist.`,
    });
  };

  const handleInspectOnChain = async () => {
    setInspecting(true);
    setBanner(null);
    try {
      const res = await fetch("/api/admin/wallets/inspect", {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "On-chain inspection failed.",
        });
        return;
      }
      setInspectionRows(data.chains || []);
      if (data.warnings) {
        setWarnings(data.warnings);
      }
    } catch {
      setBanner({
        type: "error",
        text: "Network error querying live multi-chain RPCs.",
      });
    } finally {
      setInspecting(false);
    }
  };

  const handleSaveWallets = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setBanner(null);

    try {
      const res = await fetch("/api/admin/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          treasury_base: treasuryBase,
          treasury_polygon: treasuryPolygon,
          treasury_arbitrum: treasuryArbitrum,
          treasury_bsc: treasuryBsc,
          treasury_base_sepolia: treasurySepolia,
          router_base: routerBase,
          router_polygon: routerPolygon,
          router_arbitrum: routerArbitrum,
          router_bsc: routerBsc,
          router_base_sepolia: routerSepolia,
          treasury_solana_address: treasurySolana,
          treasury_bitcoin_address: treasuryBitcoin,
          btc_fee_mode: btcFeeMode,
          master_pin: stepUpPin || undefined,
          two_fa_code: stepUpCode || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "Failed to save Treasury Wallets & Contracts.",
        });
        return;
      }

      if (data.warnings) {
        setWarnings(data.warnings);
      }
      setStepUpPin("");
      setStepUpCode("");
      setBanner({
        type: "success",
        text: "Saved Multi-Chain Treasury Wallets and Router Contract addresses to Supabase PostgreSQL.",
      });
      router.refresh();
    } catch {
      setBanner({
        type: "error",
        text: "Network error saving wallet configuration.",
      });
    } finally {
      setSaving(false);
    }
  };

  const renderEvmBadge = (
    val: string,
    optional: boolean,
    onNormalize: (checksummed: string) => void
  ) => {
    const check = inspectEvmChecksum(val, optional);
    if (check.state === "empty") {
      return (
        <span className="text-[11px] font-mono text-slate-500">
          Direct P2P Fallback Active
        </span>
      );
    }
    if (check.state === "placeholder") {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-300">
          <AlertTriangle className="w-3 h-3" />
          Seed Placeholder — Replace Before Live Fees
        </span>
      );
    }
    if (check.state === "checksum_valid") {
      return (
        <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-400">
          <CheckCircle2 className="w-3 h-3" />
          EIP-55 Verified
        </span>
      );
    }
    if (check.state === "lowercase_valid" && check.checksummed) {
      return (
        <button
          type="button"
          onClick={() => onNormalize(check.checksummed as string)}
          className="inline-flex items-center gap-1 text-[11px] font-mono text-amber-300 hover:underline"
        >
          <AlertCircle className="w-3 h-3" />
          Apply EIP-55 Checksum
        </button>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-mono text-rose-400">
        <AlertCircle className="w-3 h-3" />
        Invalid 0x Address
      </span>
    );
  };

  const evmRows = [
    {
      name: "Base Mainnet (Chain ID 8453)",
      treasuryVal: treasuryBase,
      setTreasury: setTreasuryBase,
      routerVal: routerBase,
      setRouter: setRouterBase,
    },
    {
      name: "Polygon Mainnet (Chain ID 137)",
      treasuryVal: treasuryPolygon,
      setTreasury: setTreasuryPolygon,
      routerVal: routerPolygon,
      setRouter: setRouterPolygon,
    },
    {
      name: "Arbitrum One (Chain ID 42161)",
      treasuryVal: treasuryArbitrum,
      setTreasury: setTreasuryArbitrum,
      routerVal: routerArbitrum,
      setRouter: setRouterArbitrum,
    },
    {
      name: "BNB Smart Chain / BSC (Chain ID 56)",
      treasuryVal: treasuryBsc,
      setTreasury: setTreasuryBsc,
      routerVal: routerBsc,
      setRouter: setRouterBsc,
    },
    {
      name: "Base Sepolia Testnet (Chain ID 84532)",
      treasuryVal: treasurySepolia,
      setTreasury: setTreasurySepolia,
      routerVal: routerSepolia,
      setRouter: setRouterSepolia,
    },
  ];

  return (
    <form onSubmit={handleSaveWallets} className="space-y-6">
      {warnings.hasWarnings && (
        <div
          role="alert"
          className="p-5 rounded-2xl bg-amber-950/35 border border-amber-500/45 space-y-2"
        >
          <div className="flex items-center gap-2 text-amber-300 text-sm font-bold">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Action Needed: Treasury Wallet Placeholder / Unconfigured Chains Detected</span>
          </div>
          {warnings.placeholderEvmChains.length > 0 && (
            <p className="text-xs text-amber-100/90 leading-relaxed">
              <strong>EVM Seed Placeholder ({SEED_PLACEHOLDER_EVM_TREASURY}):</strong>{" "}
              {warnings.placeholderEvmChains.join(", ")}. Replace with your self-custodied 0x wallet before deploying <code className="font-mono">PayvifyRouter.sol</code>.
            </p>
          )}
          {warnings.emptyNonEvmChains.length > 0 && (
            <p className="text-xs text-amber-100/90 leading-relaxed">
              <strong>Empty Non-EVM Treasury (Currently 100% Direct Merchant Mode):</strong>{" "}
              {warnings.emptyNonEvmChains.join(", ")}. Set valid Solana Base58 and Bitcoin Mainnet addresses to collect protocol fee splits.
            </p>
          )}
        </div>
      )}

      {banner && (
        <div
          role="status"
          className={`p-4 rounded-xl border text-xs sm:text-sm ${
            banner.type === "success"
              ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-200"
              : "bg-rose-950/40 border-rose-500/40 text-rose-200"
          }`}
        >
          {banner.text}
        </div>
      )}

      {/* Live On-Chain Wallet & Contract Inspector */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Wallet className="w-5 h-5 text-emerald-400" />
              <h2 className="text-xl font-bold text-white">
                Multi-Chain Treasury Wallets &amp; Live On-Chain Inspector
              </h2>
            </div>
            <p className="text-xs text-slate-400 max-w-3xl">
              Probe live native gas/rent balances (<code className="font-mono">ETH</code>, <code className="font-mono">POL</code>, <code className="font-mono">BNB</code>, <code className="font-mono">SOL</code>, <code className="font-mono">BTC</code>) and verify <code className="font-mono">eth_getCode</code> smart contract deployment bytecode across all networks in real time.
            </p>
          </div>

          <button
            type="button"
            disabled={inspecting}
            onClick={handleInspectOnChain}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-60 shrink-0"
          >
            {inspecting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Querying Multi-Chain RPCs...</span>
              </>
            ) : (
              <>
                <Activity className="w-4 h-4" />
                <span>Inspect Live Balances &amp; Bytecode</span>
              </>
            )}
          </button>
        </div>

        {inspectionRows && (
          <div
            tabIndex={0}
            role="region"
            aria-label="Live On-Chain Wallet and Contract Inspection Results"
            className="table-wrapper"
          >
            <table className="responsive-stack">
              <thead>
                <tr>
                  <th>Network</th>
                  <th>Treasury Wallet</th>
                  <th>Live Native Balance</th>
                  <th>Router / Settlement Status</th>
                </tr>
              </thead>
              <tbody>
                {inspectionRows.map((row) => (
                  <tr key={row.chain_key}>
                    <th scope="row" className="text-xs font-bold text-white">
                      {row.chain_name}
                    </th>
                    <td
                      data-label="Treasury"
                      className="font-mono text-xs text-slate-300 break-all"
                    >
                      <div>{row.treasury_address}</div>
                      {row.is_placeholder_or_empty && (
                        <span className="inline-block mt-1 px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-semibold">
                          Placeholder / Unset
                        </span>
                      )}
                    </td>
                    <td data-label="Balance" className="font-mono text-xs">
                      {row.native_balance !== null ? (
                        <div className="space-y-1">
                          <span className="text-emerald-400 font-bold">
                            {row.native_balance} {row.native_symbol}
                          </span>
                          {row.low_rent_warning && (
                            <div className="text-[10px] text-amber-300">
                              Warning: Below 0.02 SOL recommended rent-exempt reserve
                            </div>
                          )}
                        </div>
                      ) : (
                        <span className="text-slate-500">
                          {row.error || "N/A"}
                        </span>
                      )}
                    </td>
                    <td data-label="Contract Status" className="text-xs">
                      {row.router_status === "DEPLOYED" && (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-[11px]">
                          DEPLOYED ({row.router_bytecode_bytes} bytes)
                        </span>
                      )}
                      {row.router_status === "NOT_DEPLOYED" && (
                        <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-mono text-[11px]">
                          NO BYTECODE AT ADDRESS (direct_p2p fallback)
                        </span>
                      )}
                      {row.router_status === "DIRECT_P2P_FALLBACK" && (
                        <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono text-[11px]">
                          NOT DEPLOYED / direct_p2p fallback
                        </span>
                      )}
                      {row.router_status === "NATIVE_NON_EVM" && (
                        <span className="px-2.5 py-0.5 rounded-full bg-sky-500/15 text-sky-300 font-mono text-[11px]">
                          Native Protocol Rail (No Contract Needed)
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* EVM Treasury Wallets & Deployed Router Contracts */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Cpu className="w-5 h-5 text-emerald-400" />
            <div>
              <h2 className="text-base font-bold text-white">
                EVM Treasury Wallets &amp; PayvifyRouter Contracts
              </h2>
              <p className="text-xs text-slate-400">
                Leave Router Contract empty on any chain to route invoices via Direct P2P Micro-Decimal Mode.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleApplyBaseToAllEvmMainnets}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-xs font-semibold text-emerald-300"
          >
            <CopyCheck className="w-3.5 h-3.5" />
            <span>Apply same 0x address to all EVM Mainnets</span>
          </button>
        </div>

        <div className="space-y-4">
          {evmRows.map((chain) => (
            <div
              key={chain.name}
              className="p-4 rounded-xl bg-carbon-950 border border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-4"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-semibold text-slate-300">
                    {chain.name} — Treasury Wallet *
                  </label>
                  {renderEvmBadge(chain.treasuryVal, false, chain.setTreasury)}
                </div>
                <input
                  type="text"
                  required
                  spellCheck={false}
                  value={chain.treasuryVal}
                  onChange={(e) => chain.setTreasury(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
                />
              </div>

              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="text-xs font-semibold text-slate-300">
                    {chain.name} — Router Contract (Optional)
                  </label>
                  {renderEvmBadge(chain.routerVal, true, chain.setRouter)}
                </div>
                <input
                  type="text"
                  spellCheck={false}
                  value={chain.routerVal}
                  onChange={(e) => chain.setRouter(e.target.value)}
                  placeholder="0x... (Empty = direct_p2p fallback)"
                  className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-emerald-300 placeholder:text-slate-600"
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Non-EVM Treasury Wallets */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5">
        <div className="flex items-center gap-2.5 pb-4 border-b border-slate-800">
          <Layers className="w-5 h-5 text-emerald-400" />
          <div>
            <h2 className="text-base font-bold text-white">
              Solana &amp; Bitcoin Non-Custodial Treasury Wallets
            </h2>
            <p className="text-xs text-slate-400">
              Strict Base58 (32-byte Ed25519) and Bitcoin Bech32/Base58Check validation.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-300">
                Solana Treasury Address (Base58)
              </label>
              {!treasurySolana.trim() ? (
                <span className="text-[11px] font-mono text-amber-300">
                  Empty (Direct Mode)
                </span>
              ) : isValidSolanaAddress(treasurySolana) ? (
                <span className="text-[11px] font-mono text-emerald-400">
                  Valid Base58
                </span>
              ) : (
                <span className="text-[11px] font-mono text-rose-400">
                  Invalid Base58
                </span>
              )}
            </div>
            <input
              type="text"
              spellCheck={false}
              value={treasurySolana}
              onChange={(e) => setTreasurySolana(e.target.value)}
              placeholder="Solana Base58 Treasury Address"
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
          </div>

          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-slate-300">
                Bitcoin Treasury Address (bc1q / bc1p / 1 / 3)
              </label>
              {!treasuryBitcoin.trim() ? (
                <span className="text-[11px] font-mono text-amber-300">
                  Empty (Direct Mode)
                </span>
              ) : isValidBitcoinAddress(treasuryBitcoin) ? (
                <span className="text-[11px] font-mono text-emerald-400">
                  Valid BTC
                </span>
              ) : (
                <span className="text-[11px] font-mono text-rose-400">
                  Invalid BTC
                </span>
              )}
            </div>
            <input
              type="text"
              spellCheck={false}
              value={treasuryBitcoin}
              onChange={(e) => setTreasuryBitcoin(e.target.value)}
              placeholder="bc1q... or bc1p... Bitcoin Treasury"
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
            />
          </div>

          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              Bitcoin Fee Verification Mode
            </label>
            <select
              value={btcFeeMode}
              onChange={(e) =>
                setBtcFeeMode(
                  e.target.value as
                    | "direct_merchant_verified"
                    | "atomic_multi_output"
                )
              }
              className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs text-white"
            >
              <option value="direct_merchant_verified">
                Direct Merchant Verified (Single UTXO BIP-21)
              </option>
              <option value="atomic_multi_output">
                Atomic Multi-Output (&ge; 546 sats Dust Guard)
              </option>
            </select>
          </div>
        </div>
      </section>

      {/* Step-Up Verification Bar */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-amber-500/40 space-y-4">
        <div className="flex items-center gap-2 text-amber-300 text-sm font-bold">
          <Lock className="w-4 h-4" />
          <span>
            Step-Up Verification Required Before Modifying Treasury Wallets or Routers
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-center">
          <input
            type="password"
            autoComplete="off"
            value={stepUpPin}
            onChange={(e) => setStepUpPin(e.target.value)}
            placeholder="ADMIN_MASTER_PIN"
            className="px-4 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
          />
          <input
            type="text"
            autoComplete="one-time-code"
            value={stepUpCode}
            onChange={(e) => setStepUpCode(e.target.value)}
            placeholder="OR 6-digit 2FA / Recovery Code"
            className="px-4 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-emerald-400"
          />
          <button
            type="submit"
            disabled={saving}
            className="px-6 py-2.5 rounded-xl text-xs sm:text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 disabled:opacity-60 inline-flex items-center justify-center gap-2"
          >
            {saving ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Saving Wallets...</span>
              </>
            ) : (
              <>
                <Save className="w-4 h-4" />
                <span>Confirm &amp; Save Wallets &amp; Contracts</span>
              </>
            )}
          </button>
        </div>
      </section>
    </form>
  );
}
