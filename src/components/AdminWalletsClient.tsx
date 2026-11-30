"use client";

import React, { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { getAddress, isAddress } from "viem";
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  CopyCheck,
  Cpu,
  Info,
  Layers,
  Loader2,
  Lock,
  Save,
  Wallet,
} from "lucide-react";
import {
  SEED_PLACEHOLDER_EVM_TREASURY,
  isValidBitcoinAddress,
  isValidDogecoinAddress,
  isValidLitecoinAddress,
  isValidSolanaAddress,
  isValidTronAddress,
} from "@/lib/chain-constants";
import type { PlatformSettingsRow } from "@/lib/db";
import type {
  EffectiveAddressView,
  MultiChainAdminSettingsView,
} from "@/lib/admin-multichain-settings";
import type { TreasuryMisconfigurationWarning } from "@/lib/runtime-config";
import type {
  ChainWalletInspectionResult,
  DeployerGasInspectionSummary,
} from "@/app/api/admin/wallets/inspect/route";

/** Shape of a public Solana address. The server does the real validation. */
const SOLANA_ADDRESS_PATTERN = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

type NonEvmWalletKey = "solana" | "bitcoin" | "litecoin" | "dogecoin" | "tron";

/** The fee wallets outside platform_settings, in display order. */
const NON_EVM_WALLETS: Array<{
  key: NonEvmWalletKey;
  title: string;
  formats: string;
  placeholder: string;
  validLabel: string;
  isValid: (address: string) => boolean;
  /** What an empty field means on this network. */
  emptyLabel: string;
  /** Used when the server view (with the shared wording) is not available. */
  fallbackPurpose: string;
}> = [
  {
    key: "solana",
    title: "Solana fee wallet",
    formats: "Base58, 32 to 44 characters",
    placeholder: "Solana Base58 address",
    validLabel: "Valid Solana address",
    isValid: isValidSolanaAddress,
    emptyLabel: "Empty: fees go on the fee balance",
    fallbackPurpose:
      "Receives the fee transfer of each Solana checkout payment and fee-balance payments, and marks your own store as fee-free.",
  },
  {
    key: "bitcoin",
    title: "Bitcoin fee wallet",
    formats: "bc1q, bc1p, 1 or 3",
    placeholder: "bc1q... or bc1p...",
    validLabel: "Valid Bitcoin address",
    isValid: isValidBitcoinAddress,
    emptyLabel: "Empty: fees go on the fee balance",
    fallbackPurpose:
      "Marks your own store as fee-free. Only in atomic mode does it also receive a fee output of each payment.",
  },
  {
    key: "litecoin",
    title: "Litecoin fee wallet",
    formats: "ltc1, L or M",
    placeholder: "ltc1... or L... / M...",
    validLabel: "Valid Litecoin address",
    isValid: isValidLitecoinAddress,
    emptyLabel: "Empty: fees go on the fee balance",
    fallbackPurpose:
      "Customers always pay the merchant directly, so this wallet only marks your own store as fee-free. Fees on Litecoin go on the merchant's fee balance.",
  },
  {
    key: "dogecoin",
    title: "Dogecoin fee wallet",
    formats: "D, A or 9",
    placeholder: "D...",
    validLabel: "Valid Dogecoin address",
    isValid: isValidDogecoinAddress,
    emptyLabel: "Empty: fees go on the fee balance",
    fallbackPurpose:
      "Customers always pay the merchant directly, so this wallet only marks your own store as fee-free. Fees on Dogecoin go on the merchant's fee balance.",
  },
  {
    key: "tron",
    title: "TRON fee wallet",
    formats: "T followed by 33 characters",
    placeholder: "T...",
    validLabel: "Valid TRON address",
    isValid: isValidTronAddress,
    emptyLabel: "Empty: no fee-balance payments on TRON",
    fallbackPurpose:
      "Receives fee-balance payments in USDT and marks your own store as fee-free. Customer payments on TRON go straight to the merchant.",
  },
];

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

/**
 * Shown when the address payments use is not the saved one: an environment
 * variable fills in, or the saved value cannot be used. The input always
 * edits the saved value.
 */
function InUseNote({ view, kind }: { view?: EffectiveAddressView; kind: "fee wallet" | "router" }) {
  if (!view || !view.differs) return null;
  if (view.source === "env") {
    return (
      <p className="text-[11px] leading-relaxed text-sky-300 break-all">
        Payments use <span className="font-mono">{view.effective}</span> from the environment
        variable <code className="font-mono">{view.env_key}</code>. Save an address here to replace it.
      </p>
    );
  }
  if (view.source === "placeholder") {
    return (
      <p className="text-[11px] leading-relaxed text-amber-300">
        Payments use the seed placeholder: the saved value cannot be used and{" "}
        <code className="font-mono">{view.env_key}</code> is not set. Fees cannot be paid to a placeholder.
      </p>
    );
  }
  if (view.source === "none" && view.saved) {
    return (
      <p className="text-[11px] leading-relaxed text-amber-300">
        The saved {kind} is not a valid address, so none is used on this network.
      </p>
    );
  }
  return null;
}

export function AdminWalletsClient({
  initialSettings,
  initialMultiChainSettings,
  initialDeployerGas,
  initialWarnings,
  active = true,
}: {
  initialSettings: PlatformSettingsRow;
  initialMultiChainSettings?: MultiChainAdminSettingsView;
  initialDeployerGas?: DeployerGasInspectionSummary;
  initialWarnings: TreasuryMisconfigurationWarning;
  /** The tab is visible: gas balances not loaded with the page are read once. */
  active?: boolean;
}) {
  const router = useRouter();
  const effTreasuries = initialMultiChainSettings?.effective_treasuries;
  const effRouters = initialMultiChainSettings?.effective_routers;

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

  const [altTreasuries, setAltTreasuries] = useState<Record<NonEvmWalletKey, string>>({
    solana: initialMultiChainSettings?.treasury_solana_address || "",
    bitcoin: initialMultiChainSettings?.treasury_bitcoin_address || "",
    litecoin: initialMultiChainSettings?.treasury_litecoin_address || "",
    dogecoin: initialMultiChainSettings?.treasury_dogecoin_address || "",
    tron: initialMultiChainSettings?.treasury_tron_address || "",
  });
  const treasurySolana = altTreasuries.solana;
  const [deployerWallet, setDeployerWallet] = useState(
    initialMultiChainSettings?.deployer_wallet_address || ""
  );
  const [solanaGasWallet, setSolanaGasWallet] = useState(
    initialMultiChainSettings?.solana_gas_wallet_address || ""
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
  const [deployerInspection, setDeployerInspection] =
    useState<DeployerGasInspectionSummary | null>(initialDeployerGas ?? null);
  const [gasLoading, setGasLoading] = useState(false);
  const [gasError, setGasError] = useState<string | null>(null);
  const [warnings, setWarnings] =
    useState<TreasuryMisconfigurationWarning>(initialWarnings);

  // Follow the server's warnings after router.refresh().
  const warningsKey = JSON.stringify(initialWarnings);
  useEffect(() => {
    setWarnings(JSON.parse(warningsKey) as TreasuryMisconfigurationWarning);
  }, [warningsKey]);

  const [banner, setBanner] = useState<{
    type: "success" | "error";
    text: string;
  } | null>(null);

  // The gas balances are no longer read on every admin page load: read them
  // once, the first time this tab is shown.
  const gasRequested = useRef(Boolean(initialDeployerGas));
  useEffect(() => {
    if (!active || gasRequested.current) return;
    gasRequested.current = true;
    setGasLoading(true);
    setGasError(null);
    fetch("/api/admin/wallets/inspect", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (res.ok && data.deployer_gas) {
          setDeployerInspection((current) => current ?? data.deployer_gas);
        } else {
          setGasError(data.error || "Could not read the gas wallet balances.");
        }
      })
      .catch(() => setGasError("Network error reading the gas wallet balances."))
      .finally(() => setGasLoading(false));
  }, [active]);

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
      const cleanDeployer = deployerWallet.trim();
      const res = await fetch("/api/admin/wallets/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          deployer_wallet_address: /^0x[a-fA-F0-9]{40}$/.test(cleanDeployer)
            ? cleanDeployer
            : undefined,
          solana_gas_wallet_address: SOLANA_ADDRESS_PATTERN.test(
            solanaGasWallet.trim()
          )
            ? solanaGasWallet.trim()
            : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setBanner({
          type: "error",
          text: data.error || "On-chain inspection failed.",
        });
        return;
      }
      setInspectionRows(data.chains || []);
      if (data.deployer_gas) {
        setDeployerInspection(data.deployer_gas);
        setGasError(null);
      }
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
    const cleanDeployer = deployerWallet.trim();
    if (/^(0x)?[a-fA-F0-9]{64}$/.test(cleanDeployer)) {
      setBanner({
        type: "error",
        text: "Private keys are strictly prohibited. Enter only a 42-character public 0x EVM address.",
      });
      return;
    }
    if (cleanDeployer && !/^0x[a-fA-F0-9]{40}$/.test(cleanDeployer)) {
      setBanner({
        type: "error",
        text: "Gas / Deployer Wallet must be empty or a valid 42-character 0x EVM public address.",
      });
      return;
    }

    const cleanSolanaGas = solanaGasWallet.trim();
    if (cleanSolanaGas && !SOLANA_ADDRESS_PATTERN.test(cleanSolanaGas)) {
      setBanner({
        type: "error",
        text: "Solana Gas Wallet must be empty or a public Solana address (32–44 Base58 characters). Never enter a private key or seed phrase.",
      });
      return;
    }
    if (cleanSolanaGas && cleanSolanaGas === treasurySolana.trim()) {
      setBanner({
        type: "error",
        text: "The Solana gas wallet must be a different address from the Solana treasury.",
      });
      return;
    }
    for (const wallet of NON_EVM_WALLETS) {
      const value = altTreasuries[wallet.key].trim();
      if (value && !wallet.isValid(value)) {
        setBanner({
          type: "error",
          text: `The ${wallet.title.toLowerCase()} must be empty or a valid address (${wallet.formats}).`,
        });
        return;
      }
    }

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
          deployer_wallet_address: cleanDeployer
            ? getAddress(cleanDeployer)
            : "",
          solana_gas_wallet_address: cleanSolanaGas,
          treasury_solana_address: altTreasuries.solana.trim(),
          treasury_bitcoin_address: altTreasuries.bitcoin.trim(),
          treasury_litecoin_address: altTreasuries.litecoin.trim(),
          treasury_dogecoin_address: altTreasuries.dogecoin.trim(),
          treasury_tron_address: altTreasuries.tron.trim(),
          btc_fee_mode: btcFeeMode,
          master_pin: stepUpPin || undefined,
          two_fa_code: stepUpCode || undefined,
        }),
      });

      const data = await res.json().catch(() => ({}));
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
        text: "Saved the fee wallets and router contract addresses. Each changed address is in the audit trail with its old and new value.",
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
      key: "base" as const,
      name: "Base Mainnet (Chain ID 8453)",
      treasuryVal: treasuryBase,
      setTreasury: setTreasuryBase,
      routerVal: routerBase,
      setRouter: setRouterBase,
    },
    {
      key: "polygon" as const,
      name: "Polygon Mainnet (Chain ID 137)",
      treasuryVal: treasuryPolygon,
      setTreasury: setTreasuryPolygon,
      routerVal: routerPolygon,
      setRouter: setRouterPolygon,
    },
    {
      key: "arbitrum" as const,
      name: "Arbitrum One (Chain ID 42161)",
      treasuryVal: treasuryArbitrum,
      setTreasury: setTreasuryArbitrum,
      routerVal: routerArbitrum,
      setRouter: setRouterArbitrum,
    },
    {
      key: "bsc" as const,
      name: "BNB Smart Chain / BSC (Chain ID 56)",
      treasuryVal: treasuryBsc,
      setTreasury: setTreasuryBsc,
      routerVal: routerBsc,
      setRouter: setRouterBsc,
    },
    {
      key: "base_sepolia" as const,
      name: "Base Sepolia Testnet (Chain ID 84532)",
      treasuryVal: treasurySepolia,
      setTreasury: setTreasurySepolia,
      routerVal: routerSepolia,
      setRouter: setRouterSepolia,
    },
  ];

  const missingFeeWallets = warnings.missingFeeWalletChains ?? [];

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
              <strong>No fee wallet:</strong>{" "}
              {warnings.emptyNonEvmChains.join(", ")}. Payments there go straight to the merchant and their fee goes on the merchant&apos;s fee balance.
              {warnings.emptyNonEvmChains.some((c) => c.startsWith("Solana"))
                ? " A Solana fee wallet turns on the Solana split, which takes the fee inside the payment."
                : ""}
              {warnings.emptyNonEvmChains.some((c) => c.startsWith("Bitcoin"))
                ? " A Bitcoin fee wallet marks your own store as fee-free; fees on Bitcoin stay on the fee balance unless atomic mode is on."
                : ""}
            </p>
          )}
        </div>
      )}

      {missingFeeWallets.length > 0 && (
        <div
          role="status"
          className="p-4 rounded-2xl bg-sky-950/30 border border-sky-500/35 flex items-start gap-2.5 text-xs text-sky-100 leading-relaxed"
        >
          <Info className="w-4 h-4 text-sky-300 shrink-0 mt-0.5" />
          <p>
            <strong className="text-sky-200">No fee wallet on {missingFeeWallets.join(", ")}.</strong>{" "}
            Payments there keep working; their fee goes on the merchant&apos;s fee balance.
            {missingFeeWallets.includes("TRON")
              ? " Without a TRON fee wallet, merchants cannot pay their fee balance in USDT on TRON."
              : ""}
          </p>
        </div>
      )}

      {banner && (
        <div
          role="status"
          aria-live="polite"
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
      <section
        data-tour="wallets-inspector"
        className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Wallet className="w-5 h-5 text-emerald-400" />
              <h2 className="text-xl font-bold text-white">
                Multi-Chain Treasury Wallets &amp; Live On-Chain Inspector
              </h2>
            </div>
            <p className="text-xs text-slate-400 max-w-3xl leading-relaxed">
              Fee wallets and router contracts on all 9 networks: Base, Polygon, Arbitrum, BNB Smart Chain, Solana, Bitcoin, Litecoin, Dogecoin and TRON. The inspector reads live balances (<code className="font-mono">ETH</code>, <code className="font-mono">POL</code>, <code className="font-mono">BNB</code>, <code className="font-mono">SOL</code>, <code className="font-mono">BTC</code>, <code className="font-mono">LTC</code>, <code className="font-mono">DOGE</code>, <code className="font-mono">TRX</code> and <code className="font-mono">USDT</code> on TRON) and checks each router contract&apos;s bytecode, fee and treasury with <code className="font-mono">eth_getCode</code> and contract reads.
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
                <span>Inspect All Wallets &amp; Routers Live</span>
              </>
            )}
          </button>
        </div>

        {inspectionRows && deployerInspection && (
          <div className="space-y-2.5 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-slate-200">
                Gas / Deployer Wallet Live EVM Balances
              </div>
              <div className="font-mono text-xs text-emerald-300 break-all">
                {deployerInspection.deployer_address || "(Unconfigured)"}
              </div>
            </div>
            <div
              tabIndex={0}
              role="region"
              aria-label="Gas and Deployer Wallet Live EVM Balance Results"
              className="table-wrapper"
            >
              <table className="responsive-stack">
                <thead>
                  <tr>
                    <th>EVM Mainnet</th>
                    <th>Live Gas Balance</th>
                    <th>Thresholds (Normal / Low)</th>
                    <th>Operational Status</th>
                  </tr>
                </thead>
                <tbody>
                  {deployerInspection.chains.map((g) => (
                    <tr key={g.chain_key}>
                      <th scope="row" className="text-xs font-bold text-white">
                        {g.chain_name}
                      </th>
                      <td data-label="Live Gas" className="font-mono text-xs">
                        {g.native_balance !== null ? (
                          <span
                            className={
                              g.gas_status === "Normal"
                                ? "text-emerald-400 font-bold"
                                : g.gas_status === "Low"
                                  ? "text-amber-300 font-bold"
                                  : "text-rose-300 font-bold"
                            }
                          >
                            {g.native_balance} {g.native_symbol}
                          </span>
                        ) : (
                          <span className="text-slate-500">
                            {g.error || "N/A"}
                          </span>
                        )}
                      </td>
                      <td
                        data-label="Thresholds"
                        className="font-mono text-xs text-slate-300"
                      >
                        Normal &ge; {g.normal_threshold} {g.native_symbol} | Low &ge; {g.low_threshold} {g.native_symbol}
                      </td>
                      <td data-label="Status" className="text-xs">
                        {g.gas_status === "Normal" && (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-[11px] font-bold">
                            Normal
                          </span>
                        )}
                        {g.gas_status === "Low" && (
                          <span className="px-2.5 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[11px] font-bold">
                            Low
                          </span>
                        )}
                        {g.gas_status === "Empty" && (
                          <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-mono text-[11px] font-bold">
                            Empty
                          </span>
                        )}
                        {g.gas_status === "Unconfigured" && (
                          <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 font-mono text-[11px]">
                            Unconfigured
                          </span>
                        )}
                        {g.gas_status === "RPC Error" && (
                          <span className="px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-mono text-[11px]">
                            RPC Error
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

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
                          {!row.is_placeholder_or_empty &&
                            (row.token_balances || []).map((t) => (
                              <div key={t.symbol} className="text-emerald-300">
                                {t.balance !== null ? `${t.balance} ${t.symbol}` : `${t.symbol}: could not read`}
                              </div>
                            ))}
                          {row.low_rent_warning && (
                            <div className="text-[10px] text-amber-300">
                              Below the 0.00089 SOL an account needs to exist: small SOL fees are recorded as owed instead of arriving here
                            </div>
                          )}
                          {row.note && (
                            <div className="text-[10px] text-slate-400 font-sans">{row.note}</div>
                          )}
                        </div>
                      ) : row.error ? (
                        <span className="text-rose-300 font-sans">{row.error}</span>
                      ) : (
                        <span className="text-slate-500 font-sans">
                          {row.is_placeholder_or_empty ? "Not checked: no valid fee wallet" : "N/A"}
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
                      {typeof row.router_onchain_fee_bps === "number" && (
                        <div className="mt-2 space-y-0.5 font-mono text-[11px] text-slate-300">
                          <div>
                            Contract fee:{" "}
                            <span className="text-white font-bold">
                              {row.router_onchain_fee_bps} bps (
                              {(row.router_onchain_fee_bps / 100).toFixed(2)}%)
                            </span>
                          </div>
                          {row.router_onchain_treasury && (
                            <div className="break-all">
                              Pays fees to: {row.router_onchain_treasury}
                            </div>
                          )}
                          {row.router_onchain_owner && (
                            <div className="break-all text-slate-400">
                              Owner: {row.router_onchain_owner}
                            </div>
                          )}
                          {row.router_onchain_version && (
                            <div
                              className={
                                row.router_onchain_version === "1"
                                  ? "text-amber-300"
                                  : "text-slate-400"
                              }
                            >
                              Contract version: v{row.router_onchain_version}
                              {row.router_onchain_version === "1" &&
                                " — an invoice can be blocked by a third party and stray tokens cannot be returned; deploy v2 and enter its address here"}
                            </div>
                          )}
                        </div>
                      )}
                      {(row.router_config_mismatches || []).map((msg) => (
                        <div
                          key={msg}
                          className="mt-2 p-2 rounded-lg bg-amber-500/15 border border-amber-500/30 text-[11px] text-amber-200 leading-relaxed"
                        >
                          {msg}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Gas / Deployer Wallet (Public Address Only) */}
      <section className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <Wallet className="w-5 h-5 text-sky-400" />
            <div>
              <h2 className="text-base font-bold text-white">
                Gas / Deployer Wallet (Public Address Only)
              </h2>
              <p className="text-xs text-slate-400">
                Dedicated EVM deployer address monitored live across Base (8453), Polygon (137), Arbitrum (42161), and BSC (56).
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={inspecting}
            onClick={handleInspectOnChain}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-500/35 text-xs font-semibold text-sky-300 disabled:opacity-60"
          >
            {inspecting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Refreshing Gas...</span>
              </>
            ) : (
              <>
                <Activity className="w-3.5 h-3.5" />
                <span>Refresh Gas Balances</span>
              </>
            )}
          </button>
        </div>

        <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="deployer-wallet-address-input"
              className="text-xs font-semibold text-slate-300"
            >
              Gas / Deployer Wallet (Public Address Only)
            </label>
            {!deployerWallet.trim() ? (
              <span className="text-[11px] font-mono text-slate-500">
                Not Configured
              </span>
            ) : /^(0x)?[a-fA-F0-9]{64}$/.test(deployerWallet.trim()) ? (
              <span className="inline-flex items-center gap-1 text-[11px] font-mono text-rose-400">
                <AlertCircle className="w-3 h-3" />
                Private Key Prohibited — Public 0x Address Only
              </span>
            ) : (
              renderEvmBadge(deployerWallet, true, setDeployerWallet)
            )}
          </div>
          <input
            id="deployer-wallet-address-input"
            type="text"
            spellCheck={false}
            value={deployerWallet}
            onChange={(e) => setDeployerWallet(e.target.value)}
            placeholder="0x... public EVM deployer address (optional)"
            className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white placeholder:text-slate-600"
          />
          <p className="text-[11px] text-slate-400 leading-relaxed">
            Public address only (<code className="font-mono">0x...</code>). Never enter a private key here — <code className="font-mono">DEPLOYER_PRIVATE_KEY</code> stays strictly local in <code className="font-mono">.env.local</code> on your deployment workstation and is never stored in PostgreSQL, browser state, or Vercel.
          </p>
        </div>

        <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label
              htmlFor="solana-gas-wallet-address-input"
              className="text-xs font-semibold text-slate-300"
            >
              Solana Gas Wallet (Public Address Only)
            </label>
            {(() => {
              const clean = solanaGasWallet.trim();
              const gas = deployerInspection?.solana;
              if (!clean) {
                return (
                  <span className="text-[11px] font-mono text-slate-500">
                    Not Configured
                  </span>
                );
              }
              if (!SOLANA_ADDRESS_PATTERN.test(clean)) {
                return (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-rose-400">
                    <AlertCircle className="w-3 h-3" />
                    Not a public Solana address
                  </span>
                );
              }
              if (clean === treasurySolana.trim()) {
                return (
                  <span className="inline-flex items-center gap-1 text-[11px] font-mono text-rose-400">
                    <AlertCircle className="w-3 h-3" />
                    Same as the Solana treasury — use a different wallet
                  </span>
                );
              }
              if (!gas || gas.address !== clean) {
                return (
                  <span className="text-[11px] font-mono text-slate-400">
                    Refresh gas balances to check it
                  </span>
                );
              }
              const tone =
                gas.gas_status === "Normal"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : gas.gas_status === "Low"
                    ? "bg-amber-500/20 text-amber-300"
                    : "bg-rose-500/20 text-rose-300";
              return (
                <span className="inline-flex items-center gap-2 text-[11px] font-mono text-slate-200">
                  {gas.native_balance !== null
                    ? `${gas.native_balance} SOL`
                    : gas.error || "N/A"}
                  <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${tone}`}>
                    {gas.gas_status}
                  </span>
                </span>
              );
            })()}
          </div>
          <input
            id="solana-gas-wallet-address-input"
            type="text"
            spellCheck={false}
            value={solanaGasWallet}
            onChange={(e) => setSolanaGasWallet(e.target.value)}
            placeholder="Public Solana address that holds SOL for fees (optional)"
            className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white placeholder:text-slate-600"
          />
          <p className="text-[11px] text-slate-400 leading-relaxed">
            The wallet you keep SOL in to pay for your own Solana transactions.
            It must be different from the Solana treasury, which only receives
            the platform fee. Public address only: Payvify never holds a key and
            never spends from either wallet. Normal &ge; 0.02 SOL &middot; Low
            &ge; 0.002 SOL.
          </p>
        </div>

        {gasLoading && !deployerInspection && (
          <p role="status" className="inline-flex items-center gap-2 text-xs text-slate-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Reading the gas wallet balances...
          </p>
        )}
        {gasError && !deployerInspection && (
          <p role="status" className="text-xs text-rose-300">
            {gasError} Use Refresh Gas Balances to try again.
          </p>
        )}

        {deployerInspection && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {deployerInspection.chains.map((g) => (
              <div
                key={g.chain_key}
                className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex flex-col justify-between gap-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">
                    {g.chain_name}
                  </span>
                  {g.gas_status === "Normal" && (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold">
                      Normal
                    </span>
                  )}
                  {g.gas_status === "Low" && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-mono text-[10px] font-bold">
                      Low
                    </span>
                  )}
                  {g.gas_status === "Empty" && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-mono text-[10px] font-bold">
                      Empty
                    </span>
                  )}
                  {g.gas_status === "Unconfigured" && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-800 text-slate-400 font-mono text-[10px]">
                      Unconfigured
                    </span>
                  )}
                  {g.gas_status === "RPC Error" && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-mono text-[10px]">
                      RPC Error
                    </span>
                  )}
                </div>

                <div className="font-mono text-sm font-bold text-slate-100">
                  {g.native_balance !== null
                    ? `${g.native_balance} ${g.native_symbol}`
                    : g.error || "N/A"}
                </div>

                <div className="text-[10px] font-mono text-slate-400">
                  Normal &ge; {g.normal_threshold} {g.native_symbol} &middot; Low &ge; {g.low_threshold} {g.native_symbol}
                </div>
              </div>
            ))}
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

        <p className="text-[11px] text-slate-400 leading-relaxed">
          {effTreasuries?.base?.purpose ||
            "Turns on the router split for USDC and USDT, receives fee-balance payments and marks your own store as fee-free. The router itself pays its fee to the treasury stored in the contract."}
        </p>

        <div className="space-y-4">
          {evmRows.map((chain) => (
            <div
              key={chain.key}
              className="p-4 rounded-xl bg-carbon-950 border border-slate-800 grid grid-cols-1 lg:grid-cols-2 gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`wallet-treasury-${chain.key}`}
                    className="text-xs font-semibold text-slate-300"
                  >
                    {chain.name} — Treasury Wallet *
                  </label>
                  {renderEvmBadge(chain.treasuryVal, false, chain.setTreasury)}
                </div>
                <input
                  id={`wallet-treasury-${chain.key}`}
                  type="text"
                  required
                  spellCheck={false}
                  value={chain.treasuryVal}
                  onChange={(e) => chain.setTreasury(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
                />
                <InUseNote view={effTreasuries?.[chain.key]} kind="fee wallet" />
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`wallet-router-${chain.key}`}
                    className="text-xs font-semibold text-slate-300"
                  >
                    {chain.name} — Router Contract (Optional)
                  </label>
                  {renderEvmBadge(chain.routerVal, true, chain.setRouter)}
                </div>
                <input
                  id={`wallet-router-${chain.key}`}
                  type="text"
                  spellCheck={false}
                  value={chain.routerVal}
                  onChange={(e) => chain.setRouter(e.target.value)}
                  placeholder="0x... (Empty = direct_p2p fallback)"
                  className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-emerald-300 placeholder:text-slate-600"
                />
                <InUseNote view={effRouters?.[chain.key]} kind="router" />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Non-EVM fee wallets */}
      <section
        data-tour="wallets-fee-wallets"
        className="p-6 rounded-2xl bg-carbon-900 border border-slate-800 space-y-5"
      >
        <div className="flex items-center gap-2.5 pb-4 border-b border-slate-800">
          <Layers className="w-5 h-5 text-emerald-400" />
          <div>
            <h2 className="text-base font-bold text-white">
              Solana, Bitcoin, Litecoin, Dogecoin &amp; TRON Fee Wallets
            </h2>
            <p className="text-xs text-slate-400">
              Public addresses only, checked with each network&apos;s own address rules (checksums included). Leave a field empty to have no fee wallet on that network.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
          {NON_EVM_WALLETS.map((wallet) => {
            const value = altTreasuries[wallet.key];
            const clean = value.trim();
            const inputId = `wallet-treasury-${wallet.key}`;
            const helpId = `${inputId}-help`;
            return (
              <div
                key={wallet.key}
                className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label htmlFor={inputId} className="text-xs font-semibold text-slate-300">
                    {wallet.title} ({wallet.formats})
                  </label>
                  {!clean ? (
                    <span className="text-[11px] font-mono text-amber-300">
                      {wallet.emptyLabel}
                    </span>
                  ) : wallet.isValid(clean) ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" />
                      {wallet.validLabel}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] font-mono text-rose-400">
                      <AlertCircle className="w-3 h-3" />
                      Not a valid address
                    </span>
                  )}
                </div>
                <input
                  id={inputId}
                  type="text"
                  spellCheck={false}
                  autoComplete="off"
                  value={value}
                  aria-describedby={helpId}
                  aria-invalid={Boolean(clean) && !wallet.isValid(clean)}
                  onChange={(e) =>
                    setAltTreasuries((prev) => ({ ...prev, [wallet.key]: e.target.value }))
                  }
                  placeholder={wallet.placeholder}
                  className="w-full px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white"
                />
                <p id={helpId} className="text-[11px] text-slate-400 leading-relaxed">
                  {effTreasuries?.[wallet.key]?.purpose || wallet.fallbackPurpose}
                </p>
                <InUseNote view={effTreasuries?.[wallet.key]} kind="fee wallet" />
              </div>
            );
          })}

          <div className="p-4 rounded-xl bg-carbon-950 border border-slate-800 space-y-1.5">
            <label htmlFor="wallet-btc-fee-mode" className="block text-xs font-semibold text-slate-300">
              Bitcoin Fee Verification Mode
            </label>
            <select
              id="wallet-btc-fee-mode"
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
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Direct: the customer pays the merchant and the fee goes on the fee balance. Atomic: a payment must also pay the fee to the Bitcoin fee wallet as a second output, which payments from a QR code or an exchange cannot do. Litecoin and Dogecoin are always direct.
            </p>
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
            aria-label="Master PIN"
            value={stepUpPin}
            onChange={(e) => setStepUpPin(e.target.value)}
            placeholder="ADMIN_MASTER_PIN"
            className="px-4 py-2.5 rounded-xl bg-carbon-950 border border-slate-800 text-xs font-mono text-white"
          />
          <input
            type="text"
            autoComplete="one-time-code"
            aria-label="2FA or recovery code"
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
