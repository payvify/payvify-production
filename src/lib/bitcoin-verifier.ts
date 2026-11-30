import {
  BITCOIN_DUST_LIMIT_SATS,
  computeAtomicSplitUnits,
  isValidBitcoinAddress,
  isValidBitcoinTxid,
  isValidUtxoAddress,
  normalizeAddressForAml,
  type UtxoNetworkKey,
} from "./chain-constants";
import { checkAddressAmlRisk, type AmlRiskCategory } from "./aml-screening";
import { withEndpointUrlFailover } from "./rpc-manager";
import {
  BITCOIN_BLOCK_TIME_SKEW_SECONDS,
  checkTransactionRecency,
} from "./payment-recency";

export type BitcoinFeeMode =
  | "atomic_multi_output"
  | "direct_merchant_verified";

export interface EsploraVin {
  txid?: string;
  vout?: number;
  prevout?: {
    scriptpubkey_address?: string;
    value?: number;
  } | null;
}

export interface EsploraVout {
  scriptpubkey_address?: string;
  value: number | string;
}

export interface EsploraTx {
  txid: string;
  status: {
    confirmed: boolean;
    block_height?: number;
    block_time?: number;
  };
  vin: EsploraVin[];
  vout: EsploraVout[];
}

export interface EsploraProviderAdapter {
  getTx: (txid: string) => Promise<EsploraTx | null>;
  getTipHeight: () => Promise<number>;
  getAddressTxs?: (address: string) => Promise<EsploraTx[]>;
}

export interface BitcoinVerificationOutcome {
  matched: boolean;
  status: "pending" | "mempool_unconfirmed" | "confirming" | "paid";
  txHash?: string;
  payerWallet?: string;
  confirmations?: number;
  reason?: string;
  amlBlocked?: boolean;
  amlRiskCategory?: AmlRiskCategory;
  amlFlagged?: {
    riskCategory: string;
    address: string;
  } | null;
}

/**
 * Esplora API (mempool.space and Blockstream for Bitcoin; Litecoin Space,
 * which runs the same software, for Litecoin).
 */
function createLiveEsploraAdapter(chain: "bitcoin" | "litecoin" = "bitcoin"): EsploraProviderAdapter {
  return {
    async getTx(txid: string): Promise<EsploraTx | null> {
      return await withEndpointUrlFailover(
        chain,
        async (baseApi, signal) => {
          const res = await fetch(`${baseApi}/tx/${txid}`, {
            headers: { Accept: "application/json" },
            signal,
          });
          if (res.status === 404 || res.status === 400) {
            return null;
          }
          if (!res.ok) {
            throw new Error(`Esplora /tx HTTP ${res.status}`);
          }
          return (await res.json()) as EsploraTx;
        }
      );
    },
    async getTipHeight(): Promise<number> {
      return await withEndpointUrlFailover(
        chain,
        async (baseApi, signal) => {
          const res = await fetch(`${baseApi}/blocks/tip/height`, {
            headers: { Accept: "text/plain, application/json" },
            signal,
          });
          if (!res.ok) {
            throw new Error(`Esplora /blocks/tip/height HTTP ${res.status}`);
          }
          const num = Number((await res.text()).trim());
          if (!Number.isFinite(num) || num <= 0) {
            throw new Error("Invalid Esplora block tip height");
          }
          return num;
        }
      );
    },
    async getAddressTxs(address: string): Promise<EsploraTx[]> {
      return await withEndpointUrlFailover(
        chain,
        async (baseApi, signal) => {
          const res = await fetch(
            `${baseApi}/address/${encodeURIComponent(address)}/txs`,
            {
              headers: { Accept: "application/json" },
              signal,
            }
          );
          if (!res.ok) {
            throw new Error(`Esplora /address/txs HTTP ${res.status}`);
          }
          const arr = (await res.json()) as unknown;
          return Array.isArray(arr) ? (arr as EsploraTx[]) : [];
        }
      );
    },
  };
}

/** Converts a decimal coin amount ("12.34567891") into base units without floating point. */
export function decimalCoinToUnits(value: unknown, decimals = 8): bigint {
  const text = String(value ?? "").trim();
  const m = /^(\d+)(?:\.(\d+))?$/.exec(text);
  if (!m) return 0n;
  const fraction = (m[2] || "").slice(0, decimals).padEnd(decimals, "0");
  return BigInt(m[1]) * 10n ** BigInt(decimals) + BigInt(fraction || "0");
}

interface DogechainTx {
  hash?: string;
  block_height?: number | null;
  time?: number | null;
  inputs?: Array<{ address?: string; value?: string }>;
  outputs?: Array<{ address?: string; value?: string }>;
}

function dogechainToEsplora(tx: DogechainTx): EsploraTx {
  const confirmed = typeof tx.block_height === "number" && tx.block_height > 0;
  return {
    txid: String(tx.hash || "").toLowerCase(),
    status: {
      confirmed,
      block_height: confirmed ? (tx.block_height as number) : undefined,
      // For a mined transaction dogechain.com reports the block's time.
      block_time: confirmed && tx.time ? Number(tx.time) : undefined,
    },
    vin: (tx.inputs || []).map((i) => ({
      prevout: { scriptpubkey_address: i.address, value: Number(decimalCoinToUnits(i.value)) },
    })),
    vout: (tx.outputs || []).map((o) => ({
      scriptpubkey_address: o.address,
      value: decimalCoinToUnits(o.value).toString(),
    })),
  };
}

/** Recent address listings, kept briefly: dogechain.com allows 120 requests a minute. */
const DOGE_ADDRESS_CACHE = new Map<string, { at: number; txs: EsploraTx[] }>();
const DOGE_ADDRESS_CACHE_MS = 20_000;

/**
 * Dogecoin through dogechain.com's free v3 API (no key; 120 requests a
 * minute). Its answers are converted to the Esplora shape the verifier reads,
 * with amounts converted from decimal DOGE strings to koinu exactly.
 */
function createDogechainAdapter(): EsploraProviderAdapter {
  const get = async <T,>(path: string): Promise<T> =>
    await withEndpointUrlFailover("dogecoin", async (baseApi, signal) => {
      const res = await fetch(`${baseApi}${path}`, { headers: { Accept: "application/json" }, signal });
      if (res.status === 404) throw Object.assign(new Error("not found"), { notFound: true });
      if (!res.ok) throw new Error(`dogechain ${path} HTTP ${res.status}`);
      return (await res.json()) as T;
    });
  const getTx = async (txid: string): Promise<EsploraTx | null> => {
    try {
      const body = await get<{ data?: { transaction?: DogechainTx } }>(`/tx/${txid}`);
      const tx = body?.data?.transaction;
      return tx?.hash ? dogechainToEsplora(tx) : null;
    } catch (err) {
      if ((err as { notFound?: boolean }).notFound) return null;
      throw err;
    }
  };
  return {
    getTx,
    async getTipHeight() {
      const body = await get<{ data?: { info?: { block_count?: number } } }>("/network");
      const height = Number(body?.data?.info?.block_count);
      if (!Number.isFinite(height) || height <= 0) throw new Error("Invalid Dogecoin block height");
      return height;
    },
    async getAddressTxs(address: string) {
      const cached = DOGE_ADDRESS_CACHE.get(address);
      if (cached && Date.now() - cached.at < DOGE_ADDRESS_CACHE_MS) return cached.txs;
      const body = await get<{ data?: { transactions?: Array<{ hash?: string; value_received?: string; time?: number }> } }>(
        `/address/${encodeURIComponent(address)}?page=1`
      );
      // Only incoming transfers from the last six hours are fetched in full.
      const since = Math.floor(Date.now() / 1000) - 6 * 3600;
      const wanted = (body?.data?.transactions || [])
        .filter((t) => t.hash && decimalCoinToUnits(t.value_received) > 0n && (!t.time || t.time >= since))
        .slice(0, 8);
      const txs: EsploraTx[] = [];
      for (const t of wanted) {
        const full = await getTx(String(t.hash));
        if (full) txs.push(full);
      }
      DOGE_ADDRESS_CACHE.set(address, { at: Date.now(), txs });
      return txs;
    },
  };
}

function sumVoutSatoshisForAddress(
  vouts: EsploraVout[],
  targetAddress: string
): bigint {
  const normalizedTarget = normalizeAddressForAml(targetAddress, "bitcoin");
  let sum = 0n;
  for (const out of vouts || []) {
    if (!out.scriptpubkey_address) continue;
    const outNormalized = normalizeAddressForAml(
      out.scriptpubkey_address,
      "bitcoin"
    );
    if (outNormalized === normalizedTarget) {
      sum += BigInt(out.value);
    }
  }
  return sum;
}

/**
 * Decides whether a transaction's outputs pay this invoice.
 *
 * With `requireExactMerchantAmount` the merchant output must equal the invoiced
 * satoshis exactly. The automatic address scan uses it: every invoice of a store
 * pays the same static address, so "at least the amount" would let a small
 * invoice claim the payment made for a larger one. An explicitly submitted txid
 * still accepts an overpayment.
 */
export function doesUtxoMatchExpectedOutputs(params: {
  tx: EsploraTx;
  totalSats: bigint;
  feePercent: number;
  merchantAddress: string;
  treasuryAddress: string | null;
  feeMode: BitcoinFeeMode;
  requireExactMerchantAmount?: boolean;
}): boolean {
  const merchantOutSats = sumVoutSatoshisForAddress(
    params.tx.vout,
    params.merchantAddress
  );
  const merchantReceived = (expected: bigint): boolean =>
    params.requireExactMerchantAmount
      ? merchantOutSats === expected
      : merchantOutSats >= expected;

  const hasValidTreasury =
    Boolean(params.treasuryAddress) &&
    isValidBitcoinAddress(params.treasuryAddress as string) &&
    normalizeAddressForAml(params.treasuryAddress as string, "bitcoin") !==
      normalizeAddressForAml(params.merchantAddress, "bitcoin") &&
    params.feePercent > 0;

  const { merchantUnits: expectedMerchantSats, feeUnits: expectedFeeSats } =
    computeAtomicSplitUnits(params.totalSats, params.feePercent);

  const treasuryOutSats = hasValidTreasury
    ? sumVoutSatoshisForAddress(
        params.tx.vout,
        params.treasuryAddress as string
      )
    : 0n;

  if (
    params.feeMode === "atomic_multi_output" &&
    hasValidTreasury &&
    expectedFeeSats >= BITCOIN_DUST_LIMIT_SATS
  ) {
    return (
      merchantReceived(expectedMerchantSats) &&
      treasuryOutSats >= expectedFeeSats
    );
  }

  // direct_merchant_verified OR expectedFeeSats < 546n (Bitcoin dust limit) OR no treasury configured:
  // Accept full invoice satoshis to merchant (or valid atomic multi-output if sender used PSBT).
  if (merchantReceived(params.totalSats)) {
    return true;
  }
  if (
    hasValidTreasury &&
    expectedFeeSats >= BITCOIN_DUST_LIMIT_SATS &&
    merchantReceived(expectedMerchantSats) &&
    treasuryOutSats >= expectedFeeSats
  ) {
    return true;
  }

  return false;
}

/**
 * Strict Bitcoin UTXO Verification Engine using Multi-Provider Esplora Failover
 * and pure `BigInt` satoshi arithmetic (`1 BTC = 100,000,000 sats`, `546 sats` dust guard).
 */
export async function verifyBitcoinPayment(params: {
  /** The UTXO chain; Bitcoin when omitted. */
  chain?: UtxoNetworkKey;
  txid?: string | null;
  expectedTotalSats: string | bigint;
  feePercent: number;
  merchantBitcoinAddress: string;
  treasuryBitcoinAddress?: string | null;
  btcFeeMode?: BitcoinFeeMode;
  btcMinConfirmations?: number;
  createdAtIso?: string | null;
  invoiceId?: string | null;
  /** Returns false for a txid that already settled a different invoice. */
  isTxAvailable?: (txid: string) => Promise<boolean>;
  esploraAdapter?: EsploraProviderAdapter;
}): Promise<BitcoinVerificationOutcome> {
  const chain: UtxoNetworkKey = params.chain ?? "bitcoin";
  const merchantAddr = (params.merchantBitcoinAddress || "").trim();
  if (!isValidUtxoAddress(chain, merchantAddr)) {
    return {
      matched: false,
      status: "pending",
      reason: "INVALID_MERCHANT_BTC_ADDRESS",
    };
  }

  const totalSats =
    typeof params.expectedTotalSats === "bigint"
      ? params.expectedTotalSats
      : BigInt(params.expectedTotalSats);

  if (totalSats <= 0n) {
    return {
      matched: false,
      status: "pending",
      reason: "INVALID_EXPECTED_SATS",
    };
  }

  const feeMode: BitcoinFeeMode =
    params.btcFeeMode === "atomic_multi_output"
      ? "atomic_multi_output"
      : "direct_merchant_verified";
  const maxConfirmations = chain === "dogecoin" ? 60 : chain === "litecoin" ? 24 : 12;
  const minConfirmations = Math.max(
    1,
    Math.min(maxConfirmations, Number(params.btcMinConfirmations) || 1)
  );
  const treasuryClean = (params.treasuryBitcoinAddress || "").trim() || null;
  const adapter =
    params.esploraAdapter ??
    (chain === "dogecoin" ? createDogechainAdapter() : createLiveEsploraAdapter(chain));

  let candidateTx: EsploraTx | null = null;

  if (params.txid && params.txid.trim()) {
    const cleanTxid = params.txid.trim();
    if (!isValidBitcoinTxid(cleanTxid)) {
      return {
        matched: false,
        status: "pending",
        reason: "MALFORMED_TXID",
      };
    }

    try {
      candidateTx = await adapter.getTx(cleanTxid);
    } catch {
      return {
        matched: false,
        status: "pending",
        reason: "BITCOIN_API_UNAVAILABLE",
      };
    }

    if (!candidateTx) {
      return {
        matched: false,
        status: "pending",
        reason: "TX_NOT_FOUND",
      };
    }

    const outputsValid = doesUtxoMatchExpectedOutputs({
      tx: candidateTx,
      totalSats,
      feePercent: params.feePercent,
      merchantAddress: merchantAddr,
      treasuryAddress: treasuryClean,
      feeMode,
    });

    if (!outputsValid) {
      return {
        matched: false,
        status: "pending",
        reason: "INSUFFICIENT_BTC_OUTPUT",
      };
    }

    // A confirmed transaction that predates the invoice cannot be its payment.
    if (candidateTx.status?.confirmed) {
      const recency = checkTransactionRecency({
        blockTimeUnixSeconds: candidateTx.status.block_time,
        invoiceCreatedAtIso: params.createdAtIso,
        skewSeconds: BITCOIN_BLOCK_TIME_SKEW_SECONDS,
      });
      if (recency !== "ok") {
        return {
          matched: false,
          status: "pending",
          reason:
            recency === "predates_invoice"
              ? "TX_PREDATES_INVOICE"
              : "TX_TIME_UNAVAILABLE",
        };
      }
    }

    if (params.isTxAvailable && !(await params.isTxAvailable(candidateTx.txid))) {
      return {
        matched: false,
        status: "pending",
        reason: "TX_ALREADY_USED",
      };
    }
  } else if (adapter.getAddressTxs) {
    // Optional automatic QR UTXO discovery by merchant address
    try {
      const recentTxs = await adapter.getAddressTxs(merchantAddr);
      const minBlockUnix = params.createdAtIso
        ? Math.floor(new Date(params.createdAtIso).getTime() / 1000) - 300
        : 0;

      for (const tx of recentTxs.slice(0, 25)) {
        if (
          tx.status.confirmed &&
          tx.status.block_time &&
          minBlockUnix > 0 &&
          tx.status.block_time < minBlockUnix
        ) {
          continue;
        }
        if (
          !doesUtxoMatchExpectedOutputs({
            tx,
            totalSats,
            feePercent: params.feePercent,
            merchantAddress: merchantAddr,
            treasuryAddress: treasuryClean,
            feeMode,
            requireExactMerchantAmount: true,
          })
        ) {
          continue;
        }
        // Skip a transfer that already paid another invoice and keep scanning.
        if (params.isTxAvailable && !(await params.isTxAvailable(tx.txid))) {
          continue;
        }
        candidateTx = tx;
        break;
      }
    } catch {
      return { matched: false, status: "pending" };
    }
  }

  if (!candidateTx) {
    return { matched: false, status: "pending" };
  }

  // Screen all UTXO input sender addresses via multi-chain AML
  const inputAddresses = Array.from(
    new Set(
      (candidateTx.vin || [])
        .map((v) => v.prevout?.scriptpubkey_address?.trim())
        .filter((a): a is string => Boolean(a))
    )
  );
  const primaryPayer = inputAddresses[0];
  let amlFlagged: BitcoinVerificationOutcome["amlFlagged"] = null;

  for (const inAddr of inputAddresses) {
    const aml = await checkAddressAmlRisk(inAddr, {
      chainScope: chain,
      logContext: "invoice_verify_payer",
      invoiceId: params.invoiceId ?? null,
    });
    if (aml.blocked) {
      return {
        matched: false,
        status: "pending",
        txHash: candidateTx.txid,
        payerWallet: inAddr,
        amlBlocked: true,
        amlRiskCategory: aml.match?.risk_category,
        reason: "AML_ADDRESS_BLOCKED",
      };
    }
    if (aml.flagged && aml.match && !amlFlagged) {
      amlFlagged = {
        riskCategory: aml.match.risk_category,
        address: inAddr,
      };
    }
  }

  // Mempool unconfirmed detection (0 confirmations)
  if (!candidateTx.status?.confirmed) {
    return {
      matched: true,
      status: "mempool_unconfirmed",
      confirmations: 0,
      txHash: candidateTx.txid,
      payerWallet: primaryPayer,
      amlFlagged,
    };
  }

  // Confirmed block depth calculation
  let confirmations = 1;
  if (typeof candidateTx.status.block_height === "number") {
    try {
      const tipHeight = await adapter.getTipHeight();
      confirmations = Math.max(
        1,
        tipHeight - candidateTx.status.block_height + 1
      );
    } catch {
      confirmations = 1;
    }
  }

  if (confirmations >= minConfirmations) {
    return {
      matched: true,
      status: "paid",
      confirmations,
      txHash: candidateTx.txid,
      payerWallet: primaryPayer,
      amlFlagged,
    };
  }

  return {
    matched: true,
    status: "confirming",
    confirmations,
    txHash: candidateTx.txid,
    payerWallet: primaryPayer,
    amlFlagged,
  };
}
