import {
  SOLANA_EURC_MINT,
  SOLANA_USDC_MINT,
  SOLANA_USDT_MINT,
  computeAtomicSplitUnits,
  isValidSolanaAddress,
  isValidSolanaSignature,
} from "./chain-constants";
import { checkAddressAmlRisk, type AmlRiskCategory } from "./aml-screening";
import { withEndpointUrlFailover } from "./rpc-manager";
import {
  SOLANA_BLOCK_TIME_SKEW_SECONDS,
  checkTransactionRecency,
} from "./payment-recency";
import {
  classifySolanaReceipts,
  deriveSolanaReference,
  evaluateSolanaInvoiceBinding,
  type SolanaBindingVerdict,
} from "./solana-binding";

/**
 * Highest transaction version this verifier understands. Mainnet produces
 * version 1 transactions; asking the RPC for "at most 0" makes it refuse them,
 * which would leave a genuine payment unverifiable.
 */
const SOLANA_MAX_SUPPORTED_TRANSACTION_VERSION = 1;

const SPL_MEMO_PROGRAM_IDS = new Set([
  "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr",
  "Memo1UhkJRfHyvLMcVucJwxXeuD728EV4Xzr8D2JuK",
]);

export interface SolanaParsedAccountKey {
  pubkey: string;
  signer?: boolean;
  writable?: boolean;
  source?: string;
}

export interface SolanaParsedInstructionInfo {
  source?: string;
  destination?: string;
  lamports?: number | string;
  authority?: string;
  mint?: string;
  tokenAmount?: {
    amount: string;
    decimals: number;
  };
  amount?: string;
}

export interface SolanaParsedInstruction {
  program?: string;
  programId?: string;
  /** An object for most programs; a plain string for the SPL Memo program. */
  parsed?:
    | string
    | {
        type?: string;
        info?: SolanaParsedInstructionInfo;
      };
}

export interface SolanaTokenBalanceEntry {
  accountIndex: number;
  mint: string;
  owner?: string;
  programId?: string;
  uiTokenAmount: {
    amount: string;
    decimals: number;
    uiAmountString?: string;
  };
}

export interface SolanaRpcTransactionResult {
  slot?: number;
  blockTime?: number | null;
  meta: {
    err: unknown | null;
    preBalances: Array<number | string>;
    postBalances: Array<number | string>;
    preTokenBalances?: SolanaTokenBalanceEntry[];
    postTokenBalances?: SolanaTokenBalanceEntry[];
    innerInstructions?: Array<{
      index: number;
      instructions: SolanaParsedInstruction[];
    }>;
  } | null;
  transaction: {
    signatures?: string[];
    message: {
      accountKeys: Array<string | SolanaParsedAccountKey>;
      instructions: SolanaParsedInstruction[];
    };
  };
}

export interface SolanaVerificationOutcome {
  matched: boolean;
  status: "pending" | "confirming" | "paid";
  txHash?: string;
  payerWallet?: string;
  confirmations?: number;
  reason?: string;
  /**
   * False when the merchant received the whole amount and the configured
   * protocol fee was not paid (Solana Pay QR or manual transfer). The invoice
   * must then be recorded without a fee.
   */
  feeCollected?: boolean;
  amlBlocked?: boolean;
  amlRiskCategory?: AmlRiskCategory;
  amlFlagged?: {
    riskCategory: string;
    address: string;
  } | null;
}

async function solanaJsonRpc<T>(
  method: string,
  params: unknown[]
): Promise<T | null> {
  return await withEndpointUrlFailover(
    "solana",
    async (endpointUrl, signal) => {
      const res = await fetch(endpointUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal,
      });

      if (!res.ok) {
        throw new Error(`Solana ${method} HTTP ${res.status}`);
      }

      const payload = (await res.json()) as {
        result?: T | null;
        error?: { code?: number; message?: string };
      };

      if (payload.error) {
        throw new Error(
          payload.error.message || `Solana JSON-RPC ${method} error`
        );
      }

      return payload.result ?? null;
    }
  );
}

async function fetchSolanaTransactionJsonParsed(
  signature: string
): Promise<SolanaRpcTransactionResult | null> {
  return await solanaJsonRpc<SolanaRpcTransactionResult>("getTransaction", [
    signature,
    {
      encoding: "jsonParsed",
      commitment: "confirmed",
      maxSupportedTransactionVersion: SOLANA_MAX_SUPPORTED_TRANSACTION_VERSION,
    },
  ]);
}

/**
 * Finds successful transactions that include an invoice's reference key, newest
 * first. This is how a Solana Pay QR payment is detected: the payer's phone
 * never reports a signature to the checkout page.
 */
export async function findSolanaSignaturesForInvoice(
  invoiceId: string,
  limit = 10
): Promise<string[]> {
  try {
    const rows = await solanaJsonRpc<
      Array<{ signature?: string; err?: unknown | null }>
    >("getSignaturesForAddress", [
      deriveSolanaReference(invoiceId),
      { limit, commitment: "confirmed" },
    ]);
    return (rows || [])
      .filter((row) => row && !row.err && typeof row.signature === "string")
      .map((row) => row.signature as string)
      .filter((sig) => isValidSolanaSignature(sig));
  } catch {
    return [];
  }
}

/** Lamports a plain account must hold to exist; below it a transfer in is rejected. */
export const SOLANA_RENT_EXEMPT_MIN_LAMPORTS = 890_880n;

const rentExemptCache = new Map<string, { at: number; funded: boolean }>();

/** An account's SOL balance in lamports. Throws when no endpoint answers. */
export async function getSolanaBalanceLamports(address: string): Promise<bigint> {
  const result = await solanaJsonRpc<{ value?: number }>("getBalance", [
    address.trim(),
    { commitment: "confirmed" },
  ]);
  if (typeof result?.value !== "number") {
    throw new Error("Solana balance lookup returned no value.");
  }
  return BigInt(Math.max(0, Math.floor(result.value)));
}

/**
 * Whether an account already holds the rent-exempt minimum, so that any amount
 * can be sent to it. An account that cannot be read counts as not funded: the
 * caller then avoids sending it a small amount.
 */
export async function isSolanaAccountRentExempt(
  address: string
): Promise<boolean> {
  const clean = (address || "").trim();
  if (!clean) return false;
  const cached = rentExemptCache.get(clean);
  if (cached && Date.now() - cached.at < 5 * 60 * 1000) return cached.funded;
  try {
    const result = await solanaJsonRpc<{ value?: number }>("getBalance", [
      clean,
      { commitment: "confirmed" },
    ]);
    const lamports = BigInt(Math.max(0, Math.floor(Number(result?.value ?? 0))));
    const funded = lamports >= SOLANA_RENT_EXEMPT_MIN_LAMPORTS;
    rentExemptCache.set(clean, { at: Date.now(), funded });
    return funded;
  } catch {
    return false;
  }
}

export async function getLatestSolanaBlockhash(): Promise<{
  blockhash: string;
  lastValidBlockHeight: number;
}> {
  const result = await solanaJsonRpc<{
    value?: { blockhash: string; lastValidBlockHeight: number };
  }>("getLatestBlockhash", [{ commitment: "confirmed" }]);

  if (!result?.value?.blockhash) {
    throw new Error("Failed to fetch Solana blockhash");
  }
  return result.value;
}

function sumOwnerSplTokenUnits(
  entries: SolanaTokenBalanceEntry[] | undefined,
  ownerAddress: string,
  canonicalMint: string
): bigint {
  if (!entries || entries.length === 0) return 0n;
  let total = 0n;
  for (const item of entries) {
    // Exact case-sensitive match on both canonical SPL mint AND owner Base58 address
    if (
      item.mint === canonicalMint &&
      item.owner === ownerAddress &&
      item.uiTokenAmount?.amount
    ) {
      try {
        total += BigInt(item.uiTokenAmount.amount);
      } catch {
        // Ignore malformed token amount string
      }
    }
  }
  return total;
}

function collectAllInstructions(
  tx: SolanaRpcTransactionResult
): SolanaParsedInstruction[] {
  return [
    ...(tx.transaction.message.instructions || []),
    ...(tx.meta?.innerInstructions || []).flatMap(
      (inner) => inner.instructions || []
    ),
  ];
}

function collectMemos(tx: SolanaRpcTransactionResult): string[] {
  const memos: string[] = [];
  for (const ix of collectAllInstructions(tx)) {
    const isMemo =
      ix.program === "spl-memo" ||
      (typeof ix.programId === "string" &&
        SPL_MEMO_PROGRAM_IDS.has(ix.programId));
    if (isMemo && typeof ix.parsed === "string") {
      memos.push(ix.parsed);
    }
  }
  return memos;
}

function sumSystemTransferLamportsToDestination(
  tx: SolanaRpcTransactionResult,
  destinationAddress: string
): { foundSystemInstructions: boolean; lamports: bigint } {
  let foundSystemInstructions = false;
  let totalLamports = 0n;

  for (const ix of collectAllInstructions(tx)) {
    if (
      ix.program === "system" &&
      typeof ix.parsed === "object" &&
      ix.parsed !== null &&
      ix.parsed.type === "transfer" &&
      ix.parsed.info
    ) {
      foundSystemInstructions = true;
      if (
        ix.parsed.info.destination === destinationAddress &&
        ix.parsed.info.lamports !== undefined
      ) {
        totalLamports += BigInt(ix.parsed.info.lamports);
      }
    }
  }

  return { foundSystemInstructions, lamports: totalLamports };
}

function lamportDelta(
  tx: SolanaRpcTransactionResult,
  pubkeyList: string[],
  address: string
): bigint | null {
  const idx = pubkeyList.indexOf(address);
  if (idx === -1 || !tx.meta) return null;
  return (
    BigInt(tx.meta.postBalances[idx] ?? 0) -
    BigInt(tx.meta.preBalances[idx] ?? 0)
  );
}

/**
 * Cryptographic Anti-Spoofing Solana Verification Engine (`BigInt` integer math only).
 * Supports Native SOL (9 decimals / lamports) and canonical SPL USDC / USDT (6 decimals).
 */
export async function verifySolanaPayment(params: {
  signature: string;
  currency: "SOL" | "USDC" | "USDT" | "EURC";
  expectedTotalUnits: string | bigint;
  feePercent: number;
  merchantSolanaAddress: string;
  treasurySolanaAddress?: string | null;
  invoiceId?: string | null;
  /** Invoice creation time; a transaction confirmed before it is rejected. */
  createdAtIso?: string | null;
  /**
   * Set for an invoice paid into an address that other merchants' payments
   * also reach (a fee-balance payment into the platform's address, see
   * requiresProvenOwnPayment in fee-ledger.ts). A transaction then pays it
   * only when it carries this invoice's reference key or memo, or, without
   * them, when it pays exactly the invoice's amount (unique among the open
   * invoices on that address). Otherwise it is refused with `AMOUNT_MISMATCH`.
   */
  requireExactUnlessBound?: boolean;
  rpcCaller?: (
    signature: string
  ) => Promise<SolanaRpcTransactionResult | null>;
}): Promise<SolanaVerificationOutcome> {
  const cleanSig = (params.signature || "").trim();
  if (!isValidSolanaSignature(cleanSig)) {
    return {
      matched: false,
      status: "pending",
      reason: "MALFORMED_SIGNATURE",
    };
  }

  const merchantAddr = params.merchantSolanaAddress.trim();
  if (!isValidSolanaAddress(merchantAddr)) {
    return {
      matched: false,
      status: "pending",
      reason: "INVALID_MERCHANT_SOLANA_ADDRESS",
    };
  }

  const treasuryAddrRaw = (params.treasurySolanaAddress || "").trim();
  const hasDistinctTreasury =
    Boolean(treasuryAddrRaw) &&
    isValidSolanaAddress(treasuryAddrRaw) &&
    treasuryAddrRaw !== merchantAddr &&
    params.feePercent > 0;

  let tx: SolanaRpcTransactionResult | null = null;
  try {
    tx = params.rpcCaller
      ? await params.rpcCaller(cleanSig)
      : await fetchSolanaTransactionJsonParsed(cleanSig);
  } catch {
    return {
      matched: false,
      status: "pending",
      reason: "RPC_UNAVAILABLE",
    };
  }

  if (!tx || !tx.meta) {
    return {
      matched: false,
      status: "pending",
      reason: "TX_NOT_FOUND",
    };
  }

  // 1. Confirm transaction succeeded on-chain (meta.err === null)
  if (tx.meta.err !== null) {
    return {
      matched: false,
      status: "pending",
      reason: "TX_FAILED_ONCHAIN",
    };
  }

  // 1b. A payment cannot precede its invoice.
  const recency = checkTransactionRecency({
    blockTimeUnixSeconds: tx.blockTime,
    invoiceCreatedAtIso: params.createdAtIso,
    skewSeconds: SOLANA_BLOCK_TIME_SKEW_SECONDS,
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

  // 2. Extract account keys and fee-payer / signers
  const rawKeys = tx.transaction.message.accountKeys || [];
  const pubkeyList: string[] = rawKeys.map((k) =>
    typeof k === "string" ? k : k.pubkey
  );
  const signers: string[] = rawKeys
    .filter((k): k is SolanaParsedAccountKey => typeof k === "object" && Boolean(k.signer))
    .map((k) => k.pubkey);

  if (signers.length === 0 && pubkeyList.length > 0) {
    signers.push(pubkeyList[0]);
  }
  const primaryFeePayer = signers[0] || pubkeyList[0] || "";

  // 2b. A transaction the checkout built for a different invoice is never this
  // invoice's payment, whoever submits its signature.
  let binding: SolanaBindingVerdict = "unbound";
  if (params.invoiceId) {
    binding = evaluateSolanaInvoiceBinding({
      accountKeys: pubkeyList,
      memos: collectMemos(tx),
      invoiceId: params.invoiceId,
    });
    if (binding === "other_invoice") {
      return {
        matched: false,
        status: "pending",
        reason: "TX_BELONGS_TO_ANOTHER_INVOICE",
      };
    }
  }

  // 3. Compute exact BigInt atomic split shares
  const totalUnits =
    typeof params.expectedTotalUnits === "bigint"
      ? params.expectedTotalUnits
      : BigInt(params.expectedTotalUnits);

  if (totalUnits <= 0n) {
    return {
      matched: false,
      status: "pending",
      reason: "INVALID_EXPECTED_UNITS",
    };
  }

  const { merchantUnits: expectedMerchantUnits, feeUnits: expectedFeeUnits } =
    computeAtomicSplitUnits(
      totalUnits,
      hasDistinctTreasury ? params.feePercent : 0
    );
  const splitConfigured = hasDistinctTreasury && expectedFeeUnits > 0n;

  // 4. Measure what the merchant and the treasury actually received
  let merchantDelta: bigint;
  let treasuryDelta = 0n;

  if (params.currency === "SOL") {
    const merchantLamports = lamportDelta(tx, pubkeyList, merchantAddr);
    if (merchantLamports === null) {
      return {
        matched: false,
        status: "pending",
        reason: "MERCHANT_ACCOUNT_MISSING",
      };
    }
    // A balance delta can be inflated by unrelated credits in the same
    // transaction, so it is capped by the explicit System transfers when present.
    const sysMerchant = sumSystemTransferLamportsToDestination(tx, merchantAddr);
    merchantDelta =
      sysMerchant.foundSystemInstructions &&
      sysMerchant.lamports < merchantLamports
        ? sysMerchant.lamports
        : merchantLamports;

    if (splitConfigured) {
      const treasuryLamports = lamportDelta(tx, pubkeyList, treasuryAddrRaw);
      if (treasuryLamports !== null) {
        const sysTreasury = sumSystemTransferLamportsToDestination(
          tx,
          treasuryAddrRaw
        );
        treasuryDelta =
          sysTreasury.foundSystemInstructions &&
          sysTreasury.lamports < treasuryLamports
            ? sysTreasury.lamports
            : treasuryLamports;
      }
    }
  } else {
    // SPL stablecoin (6 decimals): exact canonical mint and owner match
    const expectedCanonicalMint =
      params.currency === "USDC"
        ? SOLANA_USDC_MINT
        : params.currency === "EURC"
          ? SOLANA_EURC_MINT
          : SOLANA_USDT_MINT;

    merchantDelta =
      sumOwnerSplTokenUnits(
        tx.meta.postTokenBalances,
        merchantAddr,
        expectedCanonicalMint
      ) -
      sumOwnerSplTokenUnits(
        tx.meta.preTokenBalances,
        merchantAddr,
        expectedCanonicalMint
      );

    if (splitConfigured) {
      treasuryDelta =
        sumOwnerSplTokenUnits(
          tx.meta.postTokenBalances,
          treasuryAddrRaw,
          expectedCanonicalMint
        ) -
        sumOwnerSplTokenUnits(
          tx.meta.preTokenBalances,
          treasuryAddrRaw,
          expectedCanonicalMint
        );
    }
  }

  // An unbound transfer into a shared address is this invoice's payment only
  // at exactly its unique amount (see requireExactUnlessBound).
  const exact = Boolean(params.requireExactUnlessBound) && binding !== "bound";
  const receipts = classifySolanaReceipts({
    merchantDelta,
    treasuryDelta,
    totalUnits,
    merchantUnits: expectedMerchantUnits,
    feeUnits: expectedFeeUnits,
    splitConfigured,
    exact,
  });

  if (!receipts.matched) {
    return {
      matched: false,
      status: "pending",
      reason:
        exact && merchantDelta > 0n
          ? "AMOUNT_MISMATCH"
          : params.currency === "SOL"
            ? "INSUFFICIENT_MERCHANT_LAMPORTS"
            : "INSUFFICIENT_OR_SPOOFED_SPL_MINT",
    };
  }

  // 5. Screen the signers only once the transaction is known to pay this invoice
  let amlFlagged: SolanaVerificationOutcome["amlFlagged"] = null;
  for (const signer of signers) {
    const aml = await checkAddressAmlRisk(signer, {
      chainScope: "solana",
      logContext: "invoice_verify_payer",
      invoiceId: params.invoiceId ?? null,
    });
    if (aml.blocked) {
      return {
        matched: false,
        status: "pending",
        payerWallet: signer,
        amlBlocked: true,
        amlRiskCategory: aml.match?.risk_category,
        reason: "AML_ADDRESS_BLOCKED",
      };
    }
    if (aml.flagged && aml.match && !amlFlagged) {
      amlFlagged = {
        riskCategory: aml.match.risk_category,
        address: signer,
      };
    }
  }

  return {
    matched: true,
    status: "paid",
    txHash: cleanSig,
    payerWallet: primaryFeePayer || undefined,
    confirmations: 1,
    feeCollected: receipts.feeCollected,
    amlFlagged,
  };
}
