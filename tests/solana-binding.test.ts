import { test } from "node:test";
import assert from "node:assert/strict";
import {
  base58Encode,
  buildSolanaPaymentMemo,
  classifySolanaReceipts,
  deriveSolanaReference,
  evaluateSolanaInvoiceBinding,
} from "../src/lib/solana-binding";
import { isValidSolanaAddress } from "../src/lib/chain-constants";
import {
  verifySolanaPayment,
  type SolanaRpcTransactionResult,
} from "../src/lib/solana-verifier";

const INVOICE_A = "inv_0123456789abcdef0123";
const INVOICE_B = "inv_ffffffffffffffffffff";
const MERCHANT = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const TREASURY = "HN7cABqLq46Es1jh92dQQisAq662SmxELLLsHHe4YWrH";
const PAYER = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

test("base58 matches known vectors", () => {
  assert.equal(base58Encode(new Uint8Array(0)), "");
  assert.equal(
    base58Encode(new TextEncoder().encode("Hello World!")),
    "2NEpo7TZRRrLZSi2U"
  );
  // 32 zero bytes is the Solana System Program address.
  assert.equal(
    base58Encode(new Uint8Array(32)),
    "11111111111111111111111111111111"
  );
  assert.equal(base58Encode(new Uint8Array([0, 0, 1])), "112");
});

test("an invoice's reference key is stable, unique and a valid Solana address", () => {
  const a = deriveSolanaReference(INVOICE_A);
  assert.equal(a, deriveSolanaReference(INVOICE_A));
  assert.notEqual(a, deriveSolanaReference(INVOICE_B));
  assert.equal(isValidSolanaAddress(a), true);
  for (let i = 0; i < 200; i++) {
    assert.equal(
      isValidSolanaAddress(deriveSolanaReference(`inv_${i.toString(16).padStart(20, "0")}`)),
      true
    );
  }
});

test("binding: this invoice's reference key or memo binds the transaction", () => {
  assert.equal(
    evaluateSolanaInvoiceBinding({
      accountKeys: [PAYER, MERCHANT, deriveSolanaReference(INVOICE_A)],
      memos: [],
      invoiceId: INVOICE_A,
    }),
    "bound"
  );
  assert.equal(
    evaluateSolanaInvoiceBinding({
      accountKeys: [PAYER, MERCHANT],
      memos: [` ${buildSolanaPaymentMemo(INVOICE_A)} `],
      invoiceId: INVOICE_A,
    }),
    "bound"
  );
});

test("binding: a payment made for another invoice cannot be claimed", () => {
  assert.equal(
    evaluateSolanaInvoiceBinding({
      accountKeys: [PAYER, MERCHANT, deriveSolanaReference(INVOICE_B)],
      memos: [buildSolanaPaymentMemo(INVOICE_B)],
      invoiceId: INVOICE_A,
    }),
    "other_invoice"
  );
});

test("binding: a plain transfer with no Payvify marker is reported as unbound", () => {
  assert.equal(
    evaluateSolanaInvoiceBinding({
      accountKeys: [PAYER, MERCHANT],
      memos: ["thanks for the coffee"],
      invoiceId: INVOICE_A,
    }),
    "unbound"
  );
});

const split = {
  totalUnits: 10_000_000n,
  merchantUnits: 9_950_000n,
  feeUnits: 50_000n,
  splitConfigured: true,
};

test("receipts: merchant share plus protocol fee is a paid invoice with the fee collected", () => {
  assert.deepEqual(
    classifySolanaReceipts({ ...split, merchantDelta: 9_950_000n, treasuryDelta: 50_000n }),
    { matched: true, feeCollected: true }
  );
});

test("receipts: the whole amount to the merchant is paid, with no fee collected", () => {
  assert.deepEqual(
    classifySolanaReceipts({ ...split, merchantDelta: 10_000_000n, treasuryDelta: 0n }),
    { matched: true, feeCollected: false }
  );
});

test("receipts: only the merchant share without the fee is not enough", () => {
  assert.deepEqual(
    classifySolanaReceipts({ ...split, merchantDelta: 9_950_000n, treasuryDelta: 0n }),
    { matched: false, feeCollected: false }
  );
});

test("receipts: an underpayment or the fee alone never matches", () => {
  assert.equal(
    classifySolanaReceipts({ ...split, merchantDelta: 9_999_999n, treasuryDelta: 0n }).matched,
    false
  );
  assert.equal(
    classifySolanaReceipts({ ...split, merchantDelta: 0n, treasuryDelta: 10_000_000n }).matched,
    false
  );
});

test("receipts: in exact mode every amount must be met exactly", () => {
  const direct = { totalUnits: 5_003_100n, merchantUnits: 5_003_100n, feeUnits: 0n, splitConfigured: false, exact: true };
  assert.deepEqual(classifySolanaReceipts({ ...direct, merchantDelta: 5_003_100n, treasuryDelta: 0n }), {
    matched: true,
    feeCollected: false,
  });
  assert.equal(classifySolanaReceipts({ ...direct, merchantDelta: 5_003_101n, treasuryDelta: 0n }).matched, false, "more is not this invoice's amount");
  assert.equal(classifySolanaReceipts({ ...direct, merchantDelta: 5_003_099n, treasuryDelta: 0n }).matched, false);
  // A split: both legs exactly, or the whole amount to the merchant exactly.
  assert.deepEqual(classifySolanaReceipts({ ...split, exact: true, merchantDelta: 9_950_000n, treasuryDelta: 50_000n }), {
    matched: true,
    feeCollected: true,
  });
  assert.equal(classifySolanaReceipts({ ...split, exact: true, merchantDelta: 9_950_001n, treasuryDelta: 50_000n }).matched, false);
  assert.equal(classifySolanaReceipts({ ...split, exact: true, merchantDelta: 10_000_000n, treasuryDelta: 0n }).matched, true);
});

test("receipts: without a configured split the merchant must receive the total", () => {
  const direct = { totalUnits: 10_000_000n, merchantUnits: 10_000_000n, feeUnits: 0n, splitConfigured: false };
  assert.deepEqual(
    classifySolanaReceipts({ ...direct, merchantDelta: 10_000_000n, treasuryDelta: 0n }),
    { matched: true, feeCollected: false }
  );
  assert.equal(
    classifySolanaReceipts({ ...direct, merchantDelta: 9_999_999n, treasuryDelta: 0n }).matched,
    false
  );
});

function usdcTransferTx(opts: {
  merchantReceives: bigint;
  memo?: string;
  blockTime?: number | null;
  extraKeys?: string[];
}): SolanaRpcTransactionResult {
  return {
    slot: 1,
    blockTime: opts.blockTime === undefined ? 1_800_000_100 : opts.blockTime,
    meta: {
      err: null,
      preBalances: [0, 0],
      postBalances: [0, 0],
      preTokenBalances: [
        { accountIndex: 1, mint: USDC_MINT, owner: MERCHANT, uiTokenAmount: { amount: "1000", decimals: 6 } },
      ],
      postTokenBalances: [
        {
          accountIndex: 1,
          mint: USDC_MINT,
          owner: MERCHANT,
          uiTokenAmount: { amount: (1000n + opts.merchantReceives).toString(), decimals: 6 },
        },
      ],
    },
    transaction: {
      signatures: [],
      message: {
        accountKeys: [
          { pubkey: PAYER, signer: true, writable: true },
          { pubkey: MERCHANT, signer: false, writable: true },
          ...(opts.extraKeys || []).map((pubkey) => ({ pubkey, signer: false, writable: false })),
        ],
        instructions: opts.memo
          ? [{ program: "spl-memo", programId: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", parsed: opts.memo }]
          : [],
      },
    },
  };
}

// 64 bytes of 0x01 in Base58: a well-formed signature string.
const SIGNATURE = base58Encode(new Uint8Array(64).fill(1));
const CREATED_ISO = new Date(1_800_000_000 * 1000).toISOString();

const verifyWith = (tx: SolanaRpcTransactionResult, invoiceId = INVOICE_A) =>
  verifySolanaPayment({
    signature: SIGNATURE,
    currency: "USDC",
    expectedTotalUnits: 10_000_000n,
    feePercent: 0.5,
    merchantSolanaAddress: MERCHANT,
    treasurySolanaAddress: TREASURY,
    invoiceId,
    createdAtIso: CREATED_ISO,
    rpcCaller: async () => tx,
  });

test("verifier: a transaction carrying another invoice's memo is rejected before amounts are considered", async () => {
  const res = await verifyWith(
    usdcTransferTx({ merchantReceives: 10_000_000n, memo: buildSolanaPaymentMemo(INVOICE_B) })
  );
  assert.equal(res.matched, false);
  assert.equal(res.reason, "TX_BELONGS_TO_ANOTHER_INVOICE");
});

test("verifier: a transfer confirmed before the invoice existed is rejected", async () => {
  const res = await verifyWith(
    usdcTransferTx({ merchantReceives: 10_000_000n, blockTime: 1_800_000_000 - 86_400 })
  );
  assert.equal(res.matched, false);
  assert.equal(res.reason, "TX_PREDATES_INVOICE");
});

test("verifier: an underpayment is rejected", async () => {
  const res = await verifyWith(
    usdcTransferTx({ merchantReceives: 9_000_000n, memo: buildSolanaPaymentMemo(INVOICE_A) })
  );
  assert.equal(res.matched, false);
  assert.equal(res.reason, "INSUFFICIENT_OR_SPOOFED_SPL_MINT");
});

/**
 * A fee balance payment: 5.0031 USDC into the platform's address (here
 * MERCHANT), which every merchant's fee payment also reaches.
 */
const verifyFeePayment = (tx: SolanaRpcTransactionResult, requireExactUnlessBound: boolean) =>
  verifySolanaPayment({
    signature: SIGNATURE,
    currency: "USDC",
    expectedTotalUnits: 5_003_100n,
    feePercent: 0,
    merchantSolanaAddress: MERCHANT,
    treasurySolanaAddress: "",
    invoiceId: INVOICE_A,
    createdAtIso: CREATED_ISO,
    requireExactUnlessBound,
    rpcCaller: async () => tx,
  });

async function withScreeningOff<T>(work: () => Promise<T>): Promise<T> {
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const saved = globalThis.__payvifyRuntimeConfigCache;
  // A matched payment's signers are screened; with screening off nothing is looked up.
  globalThis.__payvifyRuntimeConfigCache = {
    expiresAt: Date.now() + 60_000,
    data: buildResolvedConfig(
      {
        id: 1,
        fee_percent: 0.5,
        promo_zero_fee: 0,
        treasury_base: "",
        treasury_polygon: "",
        treasury_arbitrum: "",
        treasury_bsc: "",
        treasury_base_sepolia: "",
        router_base: "",
        router_polygon: "",
        router_arbitrum: "",
        router_bsc: "",
        router_base_sepolia: "",
        updated_at: "2026-11-30T00:00:00.000Z",
      },
      { aml_enforcement_mode: "disabled" }
    ),
  };
  try {
    return await work();
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
  }
}

test("verifier: a plain transfer into the shared address pays a fee payment only at its exact amount", async () => {
  await withScreeningOff(async () => {
    // Another merchant's 5.0047 USDC fee payment, sent without a reference.
    const someoneElses = usdcTransferTx({ merchantReceives: 5_004_700n });
    const claimed = await verifyFeePayment(someoneElses, true);
    assert.equal(claimed.matched, false);
    assert.equal(claimed.reason, "AMOUNT_MISMATCH");
    // A store's own invoice keeps "at least the amount" for a plain transfer.
    assert.equal((await verifyFeePayment(someoneElses, false)).matched, true);

    // The exact amount, unique among the open invoices on the address, is this invoice's.
    const exact = await verifyFeePayment(usdcTransferTx({ merchantReceives: 5_003_100n }), true);
    assert.equal(exact.matched, true);
    assert.equal(exact.status, "paid");
  });
});

test("verifier: a transfer bound to the fee payment may pay more than its amount", async () => {
  await withScreeningOff(async () => {
    const byMemo = await verifyFeePayment(
      usdcTransferTx({ merchantReceives: 5_004_700n, memo: buildSolanaPaymentMemo(INVOICE_A) }),
      true
    );
    assert.equal(byMemo.matched, true);
    const byReference = await verifyFeePayment(
      usdcTransferTx({ merchantReceives: 5_004_700n, extraKeys: [deriveSolanaReference(INVOICE_A)] }),
      true
    );
    assert.equal(byReference.matched, true);
    // Bound to another invoice: refused whatever the amount.
    const other = await verifyFeePayment(
      usdcTransferTx({ merchantReceives: 5_003_100n, memo: buildSolanaPaymentMemo(INVOICE_B) }),
      true
    );
    assert.equal(other.reason, "TX_BELONGS_TO_ANOTHER_INVOICE");
  });
});
