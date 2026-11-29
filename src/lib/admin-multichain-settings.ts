import { getSystemSettingsMap, maskRpcUrl } from "@/lib/db";
import { decryptAesGcm } from "@/lib/security";

export interface MultiChainAdminSettingsView {
  deployer_wallet_address: string;
  solana_gas_wallet_address: string;
  treasury_solana_address: string;
  treasury_bitcoin_address: string;
  btc_fee_mode: "direct_merchant_verified" | "atomic_multi_output";
  btc_min_confirmations: number;
  solana_rpc_primary_masked: string;
  solana_rpc_secondary_masked: string;
  solana_rpc_tertiary_masked: string;
  bitcoin_api_primary: string;
  bitcoin_api_secondary: string;
}

export async function getMultiChainAdminSettingsView(): Promise<MultiChainAdminSettingsView> {
  const sys = await getSystemSettingsMap();
  const maskOptional = (raw?: string) => {
    const v = (raw || "").trim();
    if (!v) return "";
    if (v.startsWith("http")) return maskRpcUrl(v);
    try {
      return maskRpcUrl(decryptAesGcm(v));
    } catch {
      return "https://****";
    }
  };

  return {
    deployer_wallet_address: sys.deployer_wallet_address || "",
    solana_gas_wallet_address: sys.solana_gas_wallet_address || "",
    treasury_solana_address: sys.treasury_solana_address || "",
    treasury_bitcoin_address: sys.treasury_bitcoin_address || "",
    btc_fee_mode:
      sys.btc_fee_mode === "atomic_multi_output"
        ? "atomic_multi_output"
        : "direct_merchant_verified",
    btc_min_confirmations: Math.max(
      1,
      Math.min(12, Number(sys.btc_min_confirmations || "1") || 1)
    ),
    solana_rpc_primary_masked: maskOptional(sys.solana_rpc_primary),
    solana_rpc_secondary_masked: maskOptional(sys.solana_rpc_secondary),
    solana_rpc_tertiary_masked: maskOptional(sys.solana_rpc_tertiary),
    bitcoin_api_primary: sys.bitcoin_api_primary || "https://mempool.space/api",
    bitcoin_api_secondary:
      sys.bitcoin_api_secondary || "https://blockstream.info/api",
  };
}
