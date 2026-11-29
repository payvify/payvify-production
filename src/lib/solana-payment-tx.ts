import {
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";

/**
 * Builds the Solana transaction that pays an invoice: the merchant's share, the
 * platform fee to the treasury when the invoice has one, the Solana Pay
 * reference key and the memo that tie the payment to this invoice.
 *
 * The checkout builds the same transaction in the browser for a connected
 * wallet. This server-side copy exists for Solana Pay transaction requests,
 * where a phone wallet scans a QR code and asks the server for the transaction,
 * so that a QR payment carries the fee too.
 */

const SPL_TOKEN_PROGRAM_ID = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ASSOCIATED_TOKEN_PROGRAM_ID = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const SPL_MEMO_PROGRAM_ID = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

export interface SolanaPaymentTxParams {
  payer: string;
  merchantWallet: string;
  /** Empty when the invoice has no fee split. */
  treasuryWallet: string;
  currency: "SOL" | "USDC" | "USDT" | "EURC";
  /** SPL mint address; ignored for SOL. */
  tokenMint: string;
  tokenDecimals: number;
  totalUnits: bigint;
  merchantUnits: bigint;
  feeUnits: bigint;
  reference: string | null;
  memo: string | null;
  recentBlockhash: string;
  lastValidBlockHeight: number;
}

function encodeU64Le(value: bigint): Uint8Array {
  const out = new Uint8Array(8);
  let rest = value;
  for (let i = 0; i < 8; i++) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
}

/** Whether the payment is split between the merchant and the treasury. */
export function solanaPaymentHasSplit(params: {
  merchantWallet: string;
  treasuryWallet: string;
  feeUnits: bigint;
}): boolean {
  const treasury = (params.treasuryWallet || "").trim();
  return (
    Boolean(treasury) &&
    treasury !== params.merchantWallet &&
    params.feeUnits > 0n
  );
}

export async function buildSolanaPaymentTransaction(
  params: SolanaPaymentTxParams
): Promise<Transaction> {
  const payer = new PublicKey(params.payer);
  const merchant = new PublicKey(params.merchantWallet);
  const hasSplit = solanaPaymentHasSplit(params);
  if (hasSplit && params.merchantUnits + params.feeUnits !== params.totalUnits) {
    throw new Error("Merchant share and fee do not add up to the invoice total.");
  }
  if (params.totalUnits <= 0n) {
    throw new Error("Invoice amount is not set.");
  }

  const tx = new Transaction({
    feePayer: payer,
    // The library brands blockhash strings; this one comes from the RPC node.
    blockhash: params.recentBlockhash as never,
    lastValidBlockHeight: params.lastValidBlockHeight,
  });

  const reference = params.reference ? new PublicKey(params.reference) : null;
  const withReference = (ix: TransactionInstruction): TransactionInstruction => {
    if (reference) {
      ix.keys.push({ pubkey: reference, isSigner: false, isWritable: false });
    }
    return ix;
  };

  if (params.memo) {
    tx.add(
      new TransactionInstruction({
        programId: new PublicKey(SPL_MEMO_PROGRAM_ID),
        keys: [],
        data: new TextEncoder().encode(params.memo),
      })
    );
  }

  if (params.currency === "SOL") {
    tx.add(
      withReference(
        SystemProgram.transfer({
          fromPubkey: payer,
          toPubkey: merchant,
          lamports: hasSplit ? params.merchantUnits : params.totalUnits,
        })
      )
    );
    if (hasSplit) {
      tx.add(
        SystemProgram.transfer({
          fromPubkey: payer,
          toPubkey: new PublicKey(params.treasuryWallet.trim()),
          lamports: params.feeUnits,
        })
      );
    }
    return tx;
  }

  const tokenProgram = new PublicKey(SPL_TOKEN_PROGRAM_ID);
  const ataProgram = new PublicKey(ASSOCIATED_TOKEN_PROGRAM_ID);
  const mint = new PublicKey(params.tokenMint);

  const deriveAta = async (owner: PublicKey): Promise<PublicKey> =>
    (
      await PublicKey.findProgramAddress(
        [owner.toBytes(), tokenProgram.toBytes(), mint.toBytes()],
        ataProgram
      )
    )[0];

  const createAtaIfMissing = (ata: PublicKey, owner: PublicKey) =>
    new TransactionInstruction({
      programId: ataProgram,
      keys: [
        { pubkey: payer, isSigner: true, isWritable: true },
        { pubkey: ata, isSigner: false, isWritable: true },
        { pubkey: owner, isSigner: false, isWritable: false },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: tokenProgram, isSigner: false, isWritable: false },
      ],
      data: new Uint8Array([1]), // CreateIdempotent
    });

  const transferChecked = (source: PublicKey, dest: PublicKey, units: bigint) => {
    const data = new Uint8Array(10);
    data[0] = 12; // SPL Token TransferChecked
    data.set(encodeU64Le(units), 1);
    data[9] = params.tokenDecimals;
    return new TransactionInstruction({
      programId: tokenProgram,
      keys: [
        { pubkey: source, isSigner: false, isWritable: true },
        { pubkey: mint, isSigner: false, isWritable: false },
        { pubkey: dest, isSigner: false, isWritable: true },
        { pubkey: payer, isSigner: true, isWritable: false },
      ],
      data,
    });
  };

  const payerAta = await deriveAta(payer);
  const merchantAta = await deriveAta(merchant);
  tx.add(createAtaIfMissing(merchantAta, merchant));
  tx.add(
    withReference(
      transferChecked(
        payerAta,
        merchantAta,
        hasSplit ? params.merchantUnits : params.totalUnits
      )
    )
  );

  if (hasSplit) {
    const treasury = new PublicKey(params.treasuryWallet.trim());
    const treasuryAta = await deriveAta(treasury);
    tx.add(createAtaIfMissing(treasuryAta, treasury));
    tx.add(transferChecked(payerAta, treasuryAta, params.feeUnits));
  }

  return tx;
}

/** The unsigned transaction, base64-encoded, as a Solana Pay wallet expects it. */
export async function serializeUnsignedTransaction(
  tx: Transaction
): Promise<string> {
  const bytes = await tx.serialize({
    requireAllSignatures: false,
    verifySignatures: false,
  });
  return Buffer.from(bytes).toString("base64");
}
