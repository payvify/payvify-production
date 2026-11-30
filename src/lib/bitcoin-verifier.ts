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

/** What the address scan is looking for, so an adapter can fetch the likeliest transactions first. */
export interface AddressScanHint {
  /** Transactions confirmed before this time cannot pay the invoice. */
  sinceUnixSeconds?: number;
  /** Amounts (base units) the merchant output may carry for the invoice. */
  expectedMerchantUnits?: bigint[];
}

export interface EsploraProviderAdapter {
  getTx: (txid: string) => Promise<EsploraTx | null>;
  getTipHeight: () => Promise<number>;
  getAddressTxs?: (address: string, hint?: AddressScanHint) => Promise<EsploraTx[]>;
}

export interface BitcoinVerificationOutcome {
  matched: boolean;
  status: "pending" | "mempool_unconfirmed" | "confirming" | "paid";
  txHash?: string;
  payerWallet?: string;
  confirmations?: number;
  reason?: string;
  /**
   * Set when the invoice expects the fee as a second output (`router_split`):
   * true when the treasury output is there, false when the whole amount went
   * to the merchant instead. The caller then records the payment without an
   * on-chain fee, so the fee goes on the merchant's fee balance.
   */
  feeCollected?: boolean;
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

/** One row of dogechain.com's address history (`/address/{address}?page=N`). */
export interface DogechainAddressEntry {
  hash: string;
  /** What this address received in the transaction, in koinu. */
  valueUnits: bigint;
  /** Block time, or first-seen time; null when not reported. */
  time: number | null;
}

/**
 * Busy addresses are read over several pages, within a time budget and a share
 * of dogechain.com's free allowance (120 requests a minute for everyone).
 */
const DOGE_CACHE_MS = 20_000;
const DOGE_MAX_PAGES = 4;
const DOGE_MAX_FULL_TXS = 20;
const DOGE_SCAN_BUDGET_MS = 12_000;
/** Requests one instance may spend on address scans per rolling minute. */
const DOGE_SCAN_REQUESTS_PER_MINUTE = 90;
/** Looked back this far when the invoice's creation time is unknown. */
const DOGE_DEFAULT_LOOKBACK_SECONDS = 25 * 3600;

const DOGE_HISTORY_CACHE = new Map<
  string,
  { at: number; entries: DogechainAddressEntry[]; coveredSince: number }
>();
const DOGE_TX_CACHE = new Map<string, { at: number; tx: EsploraTx }>();
const dogeRequestTimes: number[] = [];

function pruneDogeRequestTimes(now: number): void {
  while (dogeRequestTimes.length > 0 && now - dogeRequestTimes[0] > 60_000) {
    dogeRequestTimes.shift();
  }
}

/** Records a request to dogechain.com, whatever it was for. */
function noteDogechainRequest(now = Date.now()): void {
  pruneDogeRequestTimes(now);
  dogeRequestTimes.push(now);
}

/** Whether an address scan may spend another request now (and records it). */
function takeDogechainScanRequest(now = Date.now()): boolean {
  pruneDogeRequestTimes(now);
  if (dogeRequestTimes.length >= DOGE_SCAN_REQUESTS_PER_MINUTE) return false;
  dogeRequestTimes.push(now);
  return true;
}

function pruneDogeCaches(now: number): void {
  if (DOGE_TX_CACHE.size > 500) {
    for (const [key, value] of DOGE_TX_CACHE) {
      if (now - value.at > DOGE_CACHE_MS) DOGE_TX_CACHE.delete(key);
    }
  }
  if (DOGE_HISTORY_CACHE.size > 200) {
    for (const [key, value] of DOGE_HISTORY_CACHE) {
      if (now - value.at > DOGE_CACHE_MS) DOGE_HISTORY_CACHE.delete(key);
    }
  }
}

/**
 * The transactions worth fetching in full, best first: incoming, not older
 * than the invoice, those that carry an amount the invoice expects first
 * (they are almost always the payment), then the newest.
 */
export function selectDogechainCandidates(
  entries: readonly DogechainAddressEntry[],
  options: { sinceUnixSeconds: number; expectedUnits?: readonly bigint[]; max: number }
): string[] {
  const expected = new Set((options.expectedUnits || []).map((u) => u.toString()));
  const seen = new Set<string>();
  const kept: Array<DogechainAddressEntry & { order: number }> = [];
  entries.forEach((entry, order) => {
    const hash = entry.hash.toLowerCase();
    if (!/^[0-9a-f]{64}$/.test(hash) || seen.has(hash)) return;
    if (entry.valueUnits <= 0n) return;
    if (entry.time !== null && entry.time < options.sinceUnixSeconds) return;
    seen.add(hash);
    kept.push({ ...entry, hash, order });
  });
  kept.sort((a, b) => {
    const aExact = expected.has(a.valueUnits.toString()) ? 0 : 1;
    const bExact = expected.has(b.valueUnits.toString()) ? 0 : 1;
    if (aExact !== bExact) return aExact - bExact;
    // Not yet in a block (no time) counts as newest; otherwise newest first,
    // and the API's own order breaks ties.
    const aTime = a.time ?? Number.MAX_SAFE_INTEGER;
    const bTime = b.time ?? Number.MAX_SAFE_INTEGER;
    if (aTime !== bTime) return bTime - aTime;
    return a.order - b.order;
  });
  return kept.slice(0, Math.max(0, options.max)).map((entry) => entry.hash);
}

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
  const fetchTx = async (txid: string): Promise<EsploraTx | null> => {
    try {
      const body = await get<{ data?: { transaction?: DogechainTx } }>(`/tx/${txid}`);
      const tx = body?.data?.transaction;
      return tx?.hash ? dogechainToEsplora(tx) : null;
    } catch (err) {
      if ((err as { notFound?: boolean }).notFound) return null;
      throw err;
    }
  };

  /** The address's history back to `sinceUnixSeconds`, over as many pages as allowed. */
  const readHistory = async (
    address: string,
    sinceUnixSeconds: number,
    deadline: number
  ): Promise<DogechainAddressEntry[]> => {
    const cached = DOGE_HISTORY_CACHE.get(address);
    if (
      cached &&
      Date.now() - cached.at < DOGE_CACHE_MS &&
      cached.coveredSince <= sinceUnixSeconds
    ) {
      return cached.entries;
    }
    const entries: DogechainAddressEntry[] = [];
    const seen = new Set<string>();
    let oldestTime = Number.MAX_SAFE_INTEGER;
    let complete = false;
    let pagesRead = 0;
    for (let page = 1; page <= DOGE_MAX_PAGES; page++) {
      if (Date.now() > deadline || !takeDogechainScanRequest()) break;
      const body = await get<{
        data?: { transactions?: Array<{ hash?: string; value_received?: string; time?: number | null }> };
      }>(`/address/${encodeURIComponent(address)}?page=${page}`);
      pagesRead++;
      const rows = body?.data?.transactions || [];
      let added = 0;
      for (const row of rows) {
        const hash = String(row.hash || "").toLowerCase();
        if (!hash || seen.has(hash)) continue;
        seen.add(hash);
        added++;
        const time = typeof row.time === "number" && row.time > 0 ? row.time : null;
        if (time !== null) oldestTime = Math.min(oldestTime, time);
        entries.push({ hash, valueUnits: decimalCoinToUnits(row.value_received), time });
      }
      // An empty page, or a page with nothing new (the API ignored the page
      // number), is the end of the history.
      if (rows.length === 0 || added === 0) {
        complete = true;
        break;
      }
      // Reached transactions older than the invoice: nothing further back matters.
      if (oldestTime < sinceUnixSeconds) break;
    }
    const at = Date.now();
    pruneDogeCaches(at);
    DOGE_HISTORY_CACHE.set(address, {
      at,
      entries,
      // A complete listing, or one cut at the page limit (a second read within
      // the cache period would return the same pages), serves any invoice;
      // one cut by the time or request budget only reaches its oldest row.
      coveredSince: complete || pagesRead >= DOGE_MAX_PAGES ? 0 : oldestTime,
    });
    return entries;
  };

  return {
    async getTx(txid: string) {
      noteDogechainRequest();
      return await fetchTx(txid);
    },
    async getTipHeight() {
      noteDogechainRequest();
      const body = await get<{ data?: { info?: { block_count?: number } } }>("/network");
      const height = Number(body?.data?.info?.block_count);
      if (!Number.isFinite(height) || height <= 0) throw new Error("Invalid Dogecoin block height");
      return height;
    },
    async getAddressTxs(address: string, hint?: AddressScanHint) {
      const deadline = Date.now() + DOGE_SCAN_BUDGET_MS;
      const sinceUnixSeconds =
        hint?.sinceUnixSeconds && hint.sinceUnixSeconds > 0
          ? hint.sinceUnixSeconds
          : Math.floor(Date.now() / 1000) - DOGE_DEFAULT_LOOKBACK_SECONDS;
      const history = await readHistory(address, sinceUnixSeconds, deadline);
      const wanted = selectDogechainCandidates(history, {
        sinceUnixSeconds,
        expectedUnits: hint?.expectedMerchantUnits,
        max: DOGE_MAX_FULL_TXS,
      });
      const txs: EsploraTx[] = [];
      for (const hash of wanted) {
        const cached = DOGE_TX_CACHE.get(hash);
        if (cached && Date.now() - cached.at < DOGE_CACHE_MS) {
          txs.push(cached.tx);
          continue;
        }
        if (Date.now() > deadline || !takeDogechainScanRequest()) break;
        const full = await fetchTx(hash);
        if (full) {
          DOGE_TX_CACHE.set(hash, { at: Date.now(), tx: full });
          txs.push(full);
        }
      }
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
 * How a UTXO transaction pays an invoice:
 * - `split`: the merchant's share went to the merchant and the fee to the
 *   treasury, so the fee was paid on-chain;
 * - `direct`: the whole amount went to the merchant, so no fee was paid
 *   on-chain.
 */
export type UtxoPaymentMatch = "split" | "direct";

interface UtxoMatchParams {
  tx: EsploraTx;
  totalSats: bigint;
  feePercent: number;
  merchantAddress: string;
  treasuryAddress: string | null;
  feeMode: BitcoinFeeMode;
  requireExactMerchantAmount?: boolean;
}

/**
 * Decides whether, and how, a transaction's outputs pay this invoice.
 *
 * With `requireExactMerchantAmount` the merchant output must equal the
 * expected satoshis exactly. The automatic address scan uses it: every invoice
 * of a store pays the same static address, so "at least the amount" would let
 * a small invoice claim the payment made for a larger one. An explicitly
 * submitted txid still accepts an overpayment.
 *
 * In the split-output mode (`atomic_multi_output`, an invoice stored as
 * `router_split`) the fee counts as paid only when the treasury output is
 * there. A payment of the whole amount to the merchant alone (a QR code, an
 * exchange withdrawal) still pays the invoice, as `direct`: the caller records
 * it without an on-chain fee, so the fee goes on the merchant's fee balance
 * instead of being lost or leaving the payment unrecognised.
 */
export function matchUtxoPayment(params: UtxoMatchParams): UtxoPaymentMatch | null {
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

  // Below the dust limit (546 sats) a fee output cannot exist.
  const splitPossible = hasValidTreasury && expectedFeeSats >= BITCOIN_DUST_LIMIT_SATS;
  const treasuryOutSats = splitPossible
    ? sumVoutSatoshisForAddress(params.tx.vout, params.treasuryAddress as string)
    : 0n;
  const treasuryPaid = splitPossible && treasuryOutSats >= expectedFeeSats;
  const paysShareAndFee = treasuryPaid && merchantReceived(expectedMerchantSats);
  const paysWholeAmount = merchantReceived(params.totalSats);

  if (params.feeMode === "atomic_multi_output" && splitPossible) {
    if (paysShareAndFee) return "split";
    // The whole amount to the merchant, with the fee on top (an overpayment)
    // or without it.
    if (paysWholeAmount) return treasuryPaid ? "split" : "direct";
    return null;
  }

  // Direct payment expected (or no fee output possible): the whole amount to
  // the merchant. A payer who split the payment anyway, paying the fee to the
  // treasury, has paid in full as well.
  if (paysWholeAmount) return "direct";
  if (paysShareAndFee) return "split";
  return null;
}

/** Whether a transaction's outputs pay this invoice, in either form (see `matchUtxoPayment`). */
export function doesUtxoMatchExpectedOutputs(params: UtxoMatchParams): boolean {
  return matchUtxoPayment(params) !== null;
}

/**
 * The fee mode an invoice is verified with. It follows what the invoice was
 * created with, never the live setting: switching the Bitcoin fee mode must
 * not change how an invoice that is already open is checked. Only Bitcoin has
 * a split-output form; Litecoin and Dogecoin are always paid directly.
 */
export function utxoFeeModeForInvoice(params: {
  chain: UtxoNetworkKey;
  settlementMode: "router_split" | "direct_p2p";
}): BitcoinFeeMode {
  return params.chain === "bitcoin" && params.settlementMode === "router_split"
    ? "atomic_multi_output"
    : "direct_merchant_verified";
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
  /**
   * The invoice's stored settlement mode. When given it decides the fee mode
   * (see `utxoFeeModeForInvoice`) and `btcFeeMode` is ignored.
   */
  settlementMode?: "router_split" | "direct_p2p";
  /** Older form of `settlementMode`; only Bitcoin has the split-output mode. */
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

  const feeMode: BitcoinFeeMode = params.settlementMode
    ? utxoFeeModeForInvoice({ chain, settlementMode: params.settlementMode })
    : chain === "bitcoin" && params.btcFeeMode === "atomic_multi_output"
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
  let candidateMatch: UtxoPaymentMatch | null = null;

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

    candidateMatch = matchUtxoPayment({
      tx: candidateTx,
      totalSats,
      feePercent: params.feePercent,
      merchantAddress: merchantAddr,
      treasuryAddress: treasuryClean,
      feeMode,
    });

    if (!candidateMatch) {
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
    // Automatic discovery of a payment to the merchant's address (QR code,
    // exchange withdrawal): only an output of exactly the expected amount.
    try {
      const createdMs = params.createdAtIso ? new Date(params.createdAtIso).getTime() : NaN;
      const minBlockUnix = Number.isFinite(createdMs) ? Math.floor(createdMs / 1000) - 300 : 0;
      const { merchantUnits: merchantShareSats } = computeAtomicSplitUnits(
        totalSats,
        params.feePercent
      );
      const recentTxs = await adapter.getAddressTxs(merchantAddr, {
        sinceUnixSeconds: minBlockUnix > 0 ? minBlockUnix : undefined,
        expectedMerchantUnits:
          merchantShareSats !== totalSats ? [totalSats, merchantShareSats] : [totalSats],
      });

      for (const tx of recentTxs.slice(0, 25)) {
        if (
          tx.status.confirmed &&
          tx.status.block_time &&
          minBlockUnix > 0 &&
          tx.status.block_time < minBlockUnix
        ) {
          continue;
        }
        const match = matchUtxoPayment({
          tx,
          totalSats,
          feePercent: params.feePercent,
          merchantAddress: merchantAddr,
          treasuryAddress: treasuryClean,
          feeMode,
          requireExactMerchantAmount: true,
        });
        if (!match) {
          continue;
        }
        // Skip a transfer that already paid another invoice and keep scanning.
        if (params.isTxAvailable && !(await params.isTxAvailable(tx.txid))) {
          continue;
        }
        candidateTx = tx;
        candidateMatch = match;
        break;
      }
    } catch {
      return { matched: false, status: "pending" };
    }
  }

  if (!candidateTx) {
    return { matched: false, status: "pending" };
  }

  // Only an invoice that expects the fee output can have it missing.
  const feeCollected =
    feeMode === "atomic_multi_output" ? candidateMatch === "split" : undefined;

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
      feeCollected,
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
      feeCollected,
      amlFlagged,
    };
  }

  return {
    matched: true,
    status: "confirming",
    confirmations,
    txHash: candidateTx.txid,
    payerWallet: primaryPayer,
    feeCollected,
    amlFlagged,
  };
}
