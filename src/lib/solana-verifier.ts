import {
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

export interface SolanaParsedAccountKey {
  pubkey: string;
  signer?: boolean;
  writable?: boolean;
  source?: string;
}

export interface SolanaParsedInstruction {
  program?: string;
  programId?: string;
  parsed?: {
    type?: string;
    info?: {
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
    };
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
  amlBlocked?: boolean;
  amlRiskCategory?: AmlRiskCategory;
  amlFlagged?: {
    riskCategory: string;
    address: string;
  } | null;
}

async function fetchSolanaTransactionJsonParsed(
  signature: string
): Promise<SolanaRpcTransactionResult | null> {
  return await withEndpointUrlFailover(
    "solana",
    async (endpointUrl, signal) => {
      const res = await fetch(endpointUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getTransaction",
          params: [
            signature,
            {
              encoding: "jsonParsed",
              commitment: "confirmed",
              maxSupportedTransactionVersion: 0,
            },
          ],
        }),
        signal,
      });

      if (!res.ok) {
        throw new Error(`Solana getTransaction HTTP ${res.status}`);
      }

      const payload = (await res.json()) as {
        result?: SolanaRpcTransactionResult | null;
        error?: { code?: number; message?: string };
      };

      if (payload.error) {
        throw new Error(
          payload.error.message || "Solana JSON-RPC getTransaction error"
        );
      }

      return payload.result ?? null;
    }
  );
}

export async function getLatestSolanaBlockhash(): Promise<{
  blockhash: string;
  lastValidBlockHeight: number;
}> {
  return await withEndpointUrlFailover(
    "solana",
    async (endpointUrl, signal) => {
      const res = await fetch(endpointUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "getLatestBlockhash",
          params: [{ commitment: "confirmed" }],
        }),
        signal,
      });

      if (!res.ok) {
        throw new Error(`Solana getLatestBlockhash HTTP ${res.status}`);
      }

      const json = (await res.json()) as {
        result?: {
          value?: { blockhash: string; lastValidBlockHeight: number };
        };
        error?: { message?: string };
      };

      if (json.error || !json.result?.value?.blockhash) {
        throw new Error(
          json.error?.message || "Failed to fetch Solana blockhash"
        );
      }

      return json.result.value;
    }
  );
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

function sumSystemTransferLamportsToDestination(
  tx: SolanaRpcTransactionResult,
  destinationAddress: string
): { foundSystemInstructions: boolean; lamports: bigint } {
  const allInstructions: SolanaParsedInstruction[] = [
    ...(tx.transaction.message.instructions || []),
    ...(tx.meta?.innerInstructions || []).flatMap(
      (inner) => inner.instructions || []
    ),
  ];

  let foundSystemInstructions = false;
  let totalLamports = 0n;

  for (const ix of allInstructions) {
    if (
      ix.program === "system" &&
      ix.parsed?.type === "transfer" &&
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

/**
 * Cryptographic Anti-Spoofing Solana Verification Engine (`BigInt` integer math only).
 * Supports Native SOL (9 decimals / lamports) and canonical SPL USDC / USDT (6 decimals).
 */
export async function verifySolanaPayment(params: {
  signature: string;
  currency: "SOL" | "USDC" | "USDT";
  expectedTotalUnits: string | bigint;
  feePercent: number;
  merchantSolanaAddress: string;
  treasurySolanaAddress?: string | null;
  invoiceId?: string | null;
  /** Invoice creation time; a transaction confirmed before it is rejected. */
  createdAtIso?: string | null;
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

  // 1b. A payment cannot precede its invoice. Solana invoices carry no on-chain
  // identifier, so without this any earlier transfer to the merchant would qualify.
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

  // 2. Extract account keys and fee-payer / signers for AML screening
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

  // 4. Native SOL (9 decimals / lamports) verification
  if (params.currency === "SOL") {
    const merchantIdx = pubkeyList.indexOf(merchantAddr);
    if (merchantIdx === -1) {
      return {
        matched: false,
        status: "pending",
        reason: "MERCHANT_ACCOUNT_MISSING",
      };
    }

    const preMerchant = BigInt(tx.meta.preBalances[merchantIdx] ?? 0);
    const postMerchant = BigInt(tx.meta.postBalances[merchantIdx] ?? 0);
    const merchantLamportDelta = postMerchant - preMerchant;

    if (merchantLamportDelta < expectedMerchantUnits) {
      return {
        matched: false,
        status: "pending",
        reason: "INSUFFICIENT_MERCHANT_LAMPORTS",
      };
    }

    const sysMerchant = sumSystemTransferLamportsToDestination(tx, merchantAddr);
    if (
      sysMerchant.foundSystemInstructions &&
      sysMerchant.lamports < expectedMerchantUnits
    ) {
      return {
        matched: false,
        status: "pending",
        reason: "INSUFFICIENT_SYSTEM_TRANSFER_MERCHANT",
      };
    }

    if (hasDistinctTreasury && expectedFeeUnits > 0n) {
      const treasuryIdx = pubkeyList.indexOf(treasuryAddrRaw);
      if (treasuryIdx === -1) {
        return {
          matched: false,
          status: "pending",
          reason: "TREASURY_ACCOUNT_MISSING",
        };
      }
      const preTreasury = BigInt(tx.meta.preBalances[treasuryIdx] ?? 0);
      const postTreasury = BigInt(tx.meta.postBalances[treasuryIdx] ?? 0);
      const treasuryLamportDelta = postTreasury - preTreasury;

      if (treasuryLamportDelta < expectedFeeUnits) {
        return {
          matched: false,
          status: "pending",
          reason: "INSUFFICIENT_TREASURY_LAMPORTS",
        };
      }

      const sysTreasury = sumSystemTransferLamportsToDestination(
        tx,
        treasuryAddrRaw
      );
      if (
        sysTreasury.foundSystemInstructions &&
        sysTreasury.lamports < expectedFeeUnits
      ) {
        return {
          matched: false,
          status: "pending",
          reason: "INSUFFICIENT_SYSTEM_TRANSFER_TREASURY",
        };
      }
    }

    return {
      matched: true,
      status: "paid",
      txHash: cleanSig,
      payerWallet: primaryFeePayer || undefined,
      confirmations: 1,
      amlFlagged,
    };
  }

  // 5. SPL USDC / USDT (6 decimals) exact canonical mint verification
  const expectedCanonicalMint =
    params.currency === "USDC" ? SOLANA_USDC_MINT : SOLANA_USDT_MINT;

  const preMerchantTokens = sumOwnerSplTokenUnits(
    tx.meta.preTokenBalances,
    merchantAddr,
    expectedCanonicalMint
  );
  const postMerchantTokens = sumOwnerSplTokenUnits(
    tx.meta.postTokenBalances,
    merchantAddr,
    expectedCanonicalMint
  );
  const merchantTokenDelta = postMerchantTokens - preMerchantTokens;

  if (merchantTokenDelta < expectedMerchantUnits) {
    return {
      matched: false,
      status: "pending",
      reason: "INSUFFICIENT_OR_SPOOFED_SPL_MINT",
    };
  }

  if (hasDistinctTreasury && expectedFeeUnits > 0n) {
    const preTreasuryTokens = sumOwnerSplTokenUnits(
      tx.meta.preTokenBalances,
      treasuryAddrRaw,
      expectedCanonicalMint
    );
    const postTreasuryTokens = sumOwnerSplTokenUnits(
      tx.meta.postTokenBalances,
      treasuryAddrRaw,
      expectedCanonicalMint
    );
    const treasuryTokenDelta = postTreasuryTokens - preTreasuryTokens;

    if (treasuryTokenDelta < expectedFeeUnits) {
      return {
        matched: false,
        status: "pending",
        reason: "INSUFFICIENT_TREASURY_SPL_FEE",
      };
    }
  }

  return {
    matched: true,
    status: "paid",
    txHash: cleanSig,
    payerWallet: primaryFeePayer || undefined,
    confirmations: 1,
    amlFlagged,
  };
}
