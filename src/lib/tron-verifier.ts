import {
  TRON_USDT_CONTRACT,
  isValidTronAddress,
  normalizeTronTxid,
} from "./chain-constants";
import { tronAddressFromHex, tronAddressToHex20 } from "./address-validation";
import { checkAddressAmlRisk, type AmlRiskCategory } from "./aml-screening";
import { getTronGridApiKey, tronApiHeaders, withEndpointUrlFailover } from "./rpc-manager";
import { checkTransactionRecency } from "./payment-recency";

/**
 * TRON payments: TRC-20 USDT and native TRX, paid straight to the merchant's
 * TRON address and verified through public APIs:
 *
 * - The wallet and walletsolidity HTTP APIs give a transaction and its
 *   receipt: the admin's TRON endpoints first (rpc_endpoints, by priority),
 *   then TRON_API_URL, then PublicNode and TronGrid. walletsolidity answers
 *   only once the block is solidified (final, about a minute after
 *   inclusion), so a payment is counted only then and is never reversed by a
 *   reorganisation.
 * - TRON's EVM-style JSON-RPC (PublicNode, or TRON_EVM_RPC_URL) answers
 *   eth_getLogs, which finds the USDT transfers to the merchant without the
 *   customer pasting a hash.
 * - TronGrid's account history finds TRX transfers the same way, as a best
 *   effort: without a key it allows about one request a second.
 *
 * The TronGrid API key, when configured, is sent to TronGrid hosts only.
 *
 * A USDT transfer is read from the receipt's Transfer log, never from the call
 * data: a transfer that ran out of energy still carries call data for the full
 * amount but has no log and failed.
 */

export const TRON_USDT_HEX20 = "a614f803b6fd780986a42c78ec9c7f77e6ded13c";
const TRANSFER_TOPIC = "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";
const TRON_EVM_RPC_URL = process.env.TRON_EVM_RPC_URL || "https://tron-evm-rpc.publicnode.com";
const TRONGRID_URL = "https://api.trongrid.io";
/** TRON's clock and block times: three seconds a block. */
const TRON_BLOCK_SECONDS = 3;
/** eth_getLogs on PublicNode refuses ranges over 5,000 blocks (about four hours). */
const MAX_LOG_RANGE = 4800;
const TIME_SKEW_SECONDS = 120;

export interface TronVerificationOutcome {
  matched: boolean;
  status: "pending" | "paid";
  txHash?: string;
  payerWallet?: string;
  reason?: string;
  amlBlocked?: boolean;
  amlRiskCategory?: AmlRiskCategory;
  amlFlagged?: { riskCategory: string; address: string } | null;
}

interface SolidTransactionInfo {
  id?: string;
  blockNumber?: number;
  blockTimeStamp?: number;
  receipt?: { result?: string };
  log?: Array<{ address?: string; topics?: string[]; data?: string }>;
}

interface TronTransaction {
  txID?: string;
  ret?: Array<{ contractRet?: string }>;
  raw_data?: {
    contract?: Array<{
      type?: string;
      parameter?: { value?: { amount?: number | string; owner_address?: string; to_address?: string } };
    }>;
  };
}

/** What the verifier reads from the network; replaced in tests. */
export interface TronProviderAdapter {
  /** The receipt of a solidified transaction, or null while it is not final (or unknown). */
  getSolidInfo: (txid: string) => Promise<SolidTransactionInfo | null>;
  /** A solidified transaction, or null while it is not final (or unknown). */
  getSolidTransaction: (txid: string) => Promise<TronTransaction | null>;
  /** USDT Transfer logs to an address since a given time (EVM-style JSON-RPC). */
  findUsdtTransfersTo?: (toHex20: string, sinceUnixSeconds: number) => Promise<Array<{ txid: string; amount: bigint }>>;
  /** TRX transfers to an address since a given time (TronGrid account history). */
  findTrxTransfersTo?: (address: string, sinceUnixMs: number) => Promise<Array<{ txid: string; amount: bigint }>>;
}

async function postWallet<T>(path: string, body: unknown): Promise<T | null> {
  const apiKey = await getTronGridApiKey();
  return await withEndpointUrlFailover("tron", async (baseUrl, signal) => {
    const url = `${baseUrl}${path}`;
    const res = await fetch(url, {
      method: "POST",
      headers: tronApiHeaders(url, apiKey, {
        "Content-Type": "application/json",
        Accept: "application/json",
      }),
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error(`TRON ${path} HTTP ${res.status}`);
    const json = (await res.json()) as Record<string, unknown>;
    // An unknown or not yet solidified transaction is an empty object.
    return json && Object.keys(json).length > 0 ? (json as T) : null;
  });
}

/** One JSON-RPC call, tried twice: the free endpoint sheds load now and then. */
async function evmRpc<T>(method: string, params: unknown[]): Promise<T> {
  try {
    return await evmRpcOnce<T>(method, params);
  } catch {
    await new Promise((r) => setTimeout(r, 400));
    return await evmRpcOnce<T>(method, params);
  }
}

async function evmRpcOnce<T>(method: string, params: unknown[]): Promise<T> {
  const res = await fetch(TRON_EVM_RPC_URL, {
    method: "POST",
    headers: tronApiHeaders(TRON_EVM_RPC_URL, await getTronGridApiKey(), {
      "Content-Type": "application/json",
    }),
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`TRON JSON-RPC HTTP ${res.status}`);
  const json = (await res.json()) as { result?: T; error?: { message?: string } };
  if (json.error) throw new Error(`TRON JSON-RPC ${json.error.message || "error"}`);
  return json.result as T;
}

export function createLiveTronAdapter(): TronProviderAdapter {
  return {
    getSolidInfo: (txid) => postWallet<SolidTransactionInfo>("/walletsolidity/gettransactioninfobyid", { value: txid }),
    getSolidTransaction: (txid) => postWallet<TronTransaction>("/walletsolidity/gettransactionbyid", { value: txid }),
    async findUsdtTransfersTo(toHex20, sinceUnixSeconds) {
      try {
        return await usdtTransfersFromLogs(toHex20, sinceUnixSeconds);
      } catch {
        // The logs endpoint is down: TronGrid's token history answers the same.
        return await usdtTransfersFromTronGrid(toHex20, sinceUnixSeconds);
      }
    },
    async findTrxTransfersTo(address, sinceUnixMs) {
      return await trxTransfersFromTronGrid(address, sinceUnixMs);
    },
  };
}

/** USDT Transfer logs to the address since a time, from TRON's EVM-style JSON-RPC. */
async function usdtTransfersFromLogs(
  toHex20: string,
  sinceUnixSeconds: number
): Promise<Array<{ txid: string; amount: bigint }>> {
  const head = Number(BigInt(await evmRpc<string>("eth_blockNumber", [])));
  const back = Math.ceil(Math.max(0, Date.now() / 1000 - sinceUnixSeconds) / TRON_BLOCK_SECONDS) + 40;
  const from = Math.max(0, head - Math.min(MAX_LOG_RANGE, back));
  const logs = await evmRpc<Array<{ transactionHash?: string; data?: string; topics?: string[] }>>("eth_getLogs", [
    {
      fromBlock: `0x${from.toString(16)}`,
      toBlock: `0x${head.toString(16)}`,
      address: `0x${TRON_USDT_HEX20}`,
      topics: [`0x${TRANSFER_TOPIC}`, null, `0x${"0".repeat(24)}${toHex20}`],
    },
  ]);
  return (logs || [])
    .map((l) => ({ txid: normalizeTronTxid(l.transactionHash || "") || "", amount: BigInt(l.data && l.data !== "0x" ? l.data : "0x0") }))
    .filter((l) => l.txid);
}

async function tronGridHeaders(url: string): Promise<Record<string, string>> {
  return tronApiHeaders(url, await getTronGridApiKey(), { Accept: "application/json" });
}

async function usdtTransfersFromTronGrid(toHex20: string, sinceUnixSeconds: number) {
  const address = tronAddressFromHex(toHex20);
  if (!address) return [];
  const url = `${TRONGRID_URL}/v1/accounts/${address}/transactions/trc20?only_to=true&only_confirmed=true&limit=50&contract_address=${TRON_USDT_CONTRACT}&min_timestamp=${Math.max(0, sinceUnixSeconds * 1000)}`;
  const res = await fetch(url, { headers: await tronGridHeaders(url), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`TronGrid HTTP ${res.status}`);
  const json = (await res.json()) as { data?: Array<{ transaction_id?: string; value?: string; to?: string }> };
  return (json.data || [])
    .filter((t) => t.to === address && t.transaction_id && /^\d+$/.test(String(t.value)))
    .map((t) => ({ txid: String(t.transaction_id).toLowerCase(), amount: BigInt(String(t.value)) }));
}

/** TRX transfers to the address since a time, from TronGrid's account history. */
async function trxTransfersFromTronGrid(
  address: string,
  sinceUnixMs: number
): Promise<Array<{ txid: string; amount: bigint }>> {
  const url = `${TRONGRID_URL}/v1/accounts/${encodeURIComponent(address)}/transactions?only_to=true&only_confirmed=true&limit=50&min_timestamp=${Math.max(0, Math.floor(sinceUnixMs))}`;
  const res = await fetch(url, { headers: await tronGridHeaders(url), signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`TronGrid HTTP ${res.status}`);
  const json = (await res.json()) as { data?: TronTransaction[] };
  const target = tronAddressToHex20(address);
  const out: Array<{ txid: string; amount: bigint }> = [];
  for (const tx of json.data || []) {
    const c = tx.raw_data?.contract?.[0];
    if (c?.type !== "TransferContract" || tx.ret?.[0]?.contractRet !== "SUCCESS") continue;
    const to = tronAddressToHex20(tronAddressFromHex(String(c.parameter?.value?.to_address || "")) || "");
    if (!to || to !== target || !tx.txID) continue;
    out.push({ txid: tx.txID.toLowerCase(), amount: BigInt(String(c.parameter?.value?.amount ?? 0)) });
  }
  return out;
}

/** The USDT the merchant received in a solidified transaction, from its Transfer logs. */
export function usdtReceivedInInfo(
  info: SolidTransactionInfo,
  merchantHex20: string
): { amount: bigint; payerHex20: string | null } {
  let amount = 0n;
  let payer: string | null = null;
  if (info.receipt?.result !== "SUCCESS") return { amount, payerHex20: payer };
  for (const log of info.log || []) {
    const address = String(log.address || "").toLowerCase().replace(/^(0x|41)/, "");
    const topics = (log.topics || []).map((t) => String(t).toLowerCase().replace(/^0x/, ""));
    if (address !== TRON_USDT_HEX20 || topics[0] !== TRANSFER_TOPIC || topics.length < 3) continue;
    if (topics[2].slice(-40) !== merchantHex20) continue;
    const data = String(log.data || "").replace(/^0x/, "");
    if (!/^[0-9a-f]+$/i.test(data)) continue;
    amount += BigInt(`0x${data}`);
    payer ??= topics[1].slice(-40);
  }
  return { amount, payerHex20: payer };
}

/** The TRX a solidified transaction moved to the merchant (0 for anything else). */
export function trxReceivedInTransaction(
  tx: TronTransaction,
  merchantHex20: string
): { amount: bigint; payerHex20: string | null } {
  if (tx.ret?.[0]?.contractRet !== "SUCCESS") return { amount: 0n, payerHex20: null };
  const c = tx.raw_data?.contract?.[0];
  if (c?.type !== "TransferContract") return { amount: 0n, payerHex20: null };
  const value = c.parameter?.value || {};
  const toHex = String(value.to_address || "").toLowerCase().replace(/^(0x|41)/, "");
  if (toHex !== merchantHex20) return { amount: 0n, payerHex20: null };
  const ownerHex = String(value.owner_address || "").toLowerCase().replace(/^(0x|41)/, "");
  return { amount: BigInt(String(value.amount ?? 0)), payerHex20: /^[0-9a-f]{40}$/.test(ownerHex) ? ownerHex : null };
}

/**
 * Verifies a TRON payment for an invoice. With a transaction id (submitted by
 * the customer) any amount at least the invoice's is accepted, as on the other
 * chains, unless `exactAmount` is set; without one, the merchant's incoming
 * transfers are searched for the exact amount (every invoice of a store pays
 * the same address, so "at least" would let one transfer settle the wrong
 * invoice).
 *
 * A transaction whose amount differs from an exact expectation is refused
 * with `AMOUNT_MISMATCH`: it is final, so it can never pay the invoice.
 */
export async function verifyTronPayment(params: {
  currency: "USDT" | "TRX";
  txid?: string | null;
  expectedUnits: string | bigint;
  merchantAddress: string;
  createdAtIso?: string | null;
  invoiceId?: string | null;
  isTxAvailable?: (txid: string) => Promise<boolean>;
  /**
   * Require the exact amount for a submitted transaction id too. Set for an
   * invoice paid into an address that other merchants' payments also reach
   * (a fee-balance payment into the platform's address, see
   * requiresProvenOwnPayment in fee-ledger.ts): "at least the amount" would
   * let one merchant claim another merchant's payment by its id.
   */
  exactAmount?: boolean;
  adapter?: TronProviderAdapter;
}): Promise<TronVerificationOutcome> {
  const merchant = (params.merchantAddress || "").trim();
  if (!isValidTronAddress(merchant)) {
    return { matched: false, status: "pending", reason: "INVALID_MERCHANT_TRON_ADDRESS" };
  }
  const merchantHex20 = tronAddressToHex20(merchant) as string;
  const expected = typeof params.expectedUnits === "bigint" ? params.expectedUnits : BigInt(params.expectedUnits || "0");
  if (expected <= 0n) return { matched: false, status: "pending", reason: "INVALID_EXPECTED_UNITS" };
  const adapter = params.adapter ?? createLiveTronAdapter();
  const createdMs = params.createdAtIso ? Date.parse(params.createdAtIso) : NaN;

  /** Checks one solidified transaction against the invoice. */
  const check = async (txid: string, exact: boolean): Promise<TronVerificationOutcome> => {
    let info: SolidTransactionInfo | null;
    try {
      info = await adapter.getSolidInfo(txid);
    } catch {
      return { matched: false, status: "pending", reason: "TRON_API_UNAVAILABLE" };
    }
    // Not solidified yet (or unknown): looked at again on the next poll.
    if (!info) return { matched: false, status: "pending", reason: "TX_NOT_FINAL" };

    let received: { amount: bigint; payerHex20: string | null };
    if (params.currency === "USDT") {
      received = usdtReceivedInInfo(info, merchantHex20);
    } else {
      let tx: TronTransaction | null;
      try {
        tx = await adapter.getSolidTransaction(txid);
      } catch {
        return { matched: false, status: "pending", reason: "TRON_API_UNAVAILABLE" };
      }
      received = tx ? trxReceivedInTransaction(tx, merchantHex20) : { amount: 0n, payerHex20: null };
    }
    if (exact ? received.amount !== expected : received.amount < expected) {
      return {
        matched: false,
        status: "pending",
        reason:
          received.amount === 0n
            ? "NOT_A_PAYMENT_TO_MERCHANT"
            : exact
              ? "AMOUNT_MISMATCH"
              : "INSUFFICIENT_AMOUNT",
      };
    }

    const recency = checkTransactionRecency({
      blockTimeUnixSeconds: info.blockTimeStamp ? Math.floor(info.blockTimeStamp / 1000) : undefined,
      invoiceCreatedAtIso: params.createdAtIso,
      skewSeconds: TIME_SKEW_SECONDS,
    });
    if (recency !== "ok") {
      return { matched: false, status: "pending", reason: recency === "predates_invoice" ? "TX_PREDATES_INVOICE" : "TX_TIME_UNAVAILABLE" };
    }
    if (params.isTxAvailable && !(await params.isTxAvailable(txid))) {
      return { matched: false, status: "pending", reason: "TX_ALREADY_USED" };
    }

    const payer = received.payerHex20 ? tronAddressFromHex(received.payerHex20) : null;
    let amlFlagged: TronVerificationOutcome["amlFlagged"] = null;
    if (payer) {
      const aml = await checkAddressAmlRisk(payer, {
        chainScope: "tron",
        logContext: "invoice_verify_payer",
        invoiceId: params.invoiceId ?? null,
      });
      if (aml.blocked) {
        return {
          matched: false,
          status: "pending",
          txHash: txid,
          payerWallet: payer,
          amlBlocked: true,
          amlRiskCategory: aml.match?.risk_category,
          reason: "AML_ADDRESS_BLOCKED",
        };
      }
      if (aml.flagged && aml.match) amlFlagged = { riskCategory: aml.match.risk_category, address: payer };
    }
    return { matched: true, status: "paid", txHash: txid, payerWallet: payer ?? undefined, amlFlagged };
  };

  if (params.txid && params.txid.trim()) {
    const txid = normalizeTronTxid(params.txid);
    if (!txid) return { matched: false, status: "pending", reason: "MALFORMED_TXID" };
    return check(txid, Boolean(params.exactAmount));
  }

  // No transaction id: search the merchant's incoming transfers for the amount.
  const sinceSeconds = Number.isFinite(createdMs) ? Math.floor(createdMs / 1000) - TIME_SKEW_SECONDS : Math.floor(Date.now() / 1000) - 3600;
  let candidates: Array<{ txid: string; amount: bigint }> = [];
  try {
    if (params.currency === "USDT" && adapter.findUsdtTransfersTo) {
      candidates = await adapter.findUsdtTransfersTo(merchantHex20, sinceSeconds);
    } else if (params.currency === "TRX" && adapter.findTrxTransfersTo) {
      candidates = await adapter.findTrxTransfersTo(merchant, sinceSeconds * 1000);
    }
  } catch {
    return { matched: false, status: "pending", reason: "TRON_API_UNAVAILABLE" };
  }
  for (const c of candidates) {
    if (c.amount !== expected) continue;
    const outcome = await check(c.txid, true);
    // A transfer already used by another invoice, or not final yet: keep looking.
    if (outcome.matched || outcome.amlBlocked) return outcome;
  }
  return { matched: false, status: "pending" };
}

export { TRON_USDT_CONTRACT };
