import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BITCOIN_BLOCK_TIME_SKEW_SECONDS,
  SOLANA_BLOCK_TIME_SKEW_SECONDS,
  checkTransactionRecency,
} from "../src/lib/payment-recency";
import {
  doesUtxoMatchExpectedOutputs,
  type EsploraTx,
} from "../src/lib/bitcoin-verifier";
import { normalizeTxHashForNetwork } from "../src/lib/invoice-settlement";

const CREATED_ISO = "2026-11-29T12:00:00.000Z";
const CREATED_UNIX = Math.floor(Date.parse(CREATED_ISO) / 1000);

test("recency: a transaction confirmed after the invoice was created is accepted", () => {
  assert.equal(
    checkTransactionRecency({
      blockTimeUnixSeconds: CREATED_UNIX + 30,
      invoiceCreatedAtIso: CREATED_ISO,
      skewSeconds: SOLANA_BLOCK_TIME_SKEW_SECONDS,
    }),
    "ok"
  );
});

test("recency: a transfer from before the invoice existed is rejected", () => {
  assert.equal(
    checkTransactionRecency({
      blockTimeUnixSeconds: CREATED_UNIX - 24 * 3600,
      invoiceCreatedAtIso: CREATED_ISO,
      skewSeconds: SOLANA_BLOCK_TIME_SKEW_SECONDS,
    }),
    "predates_invoice"
  );
});

test("recency: clock drift inside the allowance is tolerated, just outside is not", () => {
  const at = (delta: number) =>
    checkTransactionRecency({
      blockTimeUnixSeconds: CREATED_UNIX + delta,
      invoiceCreatedAtIso: CREATED_ISO,
      skewSeconds: SOLANA_BLOCK_TIME_SKEW_SECONDS,
    });
  assert.equal(at(-SOLANA_BLOCK_TIME_SKEW_SECONDS), "ok");
  assert.equal(at(-SOLANA_BLOCK_TIME_SKEW_SECONDS - 1), "predates_invoice");
});

test("recency: a missing block time is reported as unavailable, not accepted", () => {
  for (const blockTime of [null, undefined, 0]) {
    assert.equal(
      checkTransactionRecency({
        blockTimeUnixSeconds: blockTime,
        invoiceCreatedAtIso: CREATED_ISO,
        skewSeconds: SOLANA_BLOCK_TIME_SKEW_SECONDS,
      }),
      "time_unavailable"
    );
  }
});

test("recency: without an invoice creation time there is nothing to compare", () => {
  assert.equal(
    checkTransactionRecency({
      blockTimeUnixSeconds: 1,
      invoiceCreatedAtIso: null,
      skewSeconds: BITCOIN_BLOCK_TIME_SKEW_SECONDS,
    }),
    "ok"
  );
});

const MERCHANT_BTC = "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq";
const TREASURY_BTC = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4";
const OTHER_BTC = "bc1q9vza2e8x573nczrlzms0wvx3gsqjx7vavgkx0l";

function btcTx(outputs: Array<[string, number]>): EsploraTx {
  return {
    txid: "a".repeat(64),
    status: { confirmed: false },
    vin: [],
    vout: outputs.map(([scriptpubkey_address, value]) => ({
      scriptpubkey_address,
      value,
    })),
  };
}

const directInvoice = {
  totalSats: 50_000n,
  feePercent: 0,
  merchantAddress: MERCHANT_BTC,
  treasuryAddress: null,
  feeMode: "direct_merchant_verified" as const,
};

test("bitcoin: an exact payment to the merchant matches in both modes", () => {
  const tx = btcTx([
    [MERCHANT_BTC, 50_000],
    [OTHER_BTC, 123_456],
  ]);
  assert.equal(doesUtxoMatchExpectedOutputs({ tx, ...directInvoice }), true);
  assert.equal(
    doesUtxoMatchExpectedOutputs({
      tx,
      ...directInvoice,
      requireExactMerchantAmount: true,
    }),
    true
  );
});

test("bitcoin: the address scan does not let a small invoice claim a larger payment", () => {
  const largerPayment = btcTx([[MERCHANT_BTC, 2_500_000]]);
  assert.equal(
    doesUtxoMatchExpectedOutputs({
      tx: largerPayment,
      ...directInvoice,
      requireExactMerchantAmount: true,
    }),
    false
  );
  // An explicitly submitted txid still accepts an overpayment.
  assert.equal(
    doesUtxoMatchExpectedOutputs({ tx: largerPayment, ...directInvoice }),
    true
  );
});

test("bitcoin: an underpayment never matches", () => {
  const short = btcTx([[MERCHANT_BTC, 49_999]]);
  assert.equal(doesUtxoMatchExpectedOutputs({ tx: short, ...directInvoice }), false);
  assert.equal(
    doesUtxoMatchExpectedOutputs({
      tx: short,
      ...directInvoice,
      requireExactMerchantAmount: true,
    }),
    false
  );
});

test("bitcoin: a payment to a different address never matches", () => {
  const elsewhere = btcTx([[OTHER_BTC, 50_000]]);
  assert.equal(
    doesUtxoMatchExpectedOutputs({ tx: elsewhere, ...directInvoice }),
    false
  );
});

test("bitcoin: split mode requires the treasury output as well", () => {
  const splitInvoice = {
    totalSats: 1_000_000n,
    feePercent: 0.5,
    merchantAddress: MERCHANT_BTC,
    treasuryAddress: TREASURY_BTC,
    feeMode: "atomic_multi_output" as const,
  };
  const withFee = btcTx([
    [MERCHANT_BTC, 995_000],
    [TREASURY_BTC, 5_000],
  ]);
  const withoutFee = btcTx([[MERCHANT_BTC, 995_000]]);
  assert.equal(
    doesUtxoMatchExpectedOutputs({
      tx: withFee,
      ...splitInvoice,
      requireExactMerchantAmount: true,
    }),
    true
  );
  assert.equal(
    doesUtxoMatchExpectedOutputs({ tx: withoutFee, ...splitInvoice }),
    false
  );
});

test("tx hash normalisation: hex is case-insensitive, Solana signatures are not", () => {
  assert.equal(
    normalizeTxHashForNetwork("base", " 0xABCDEF "),
    "0xabcdef"
  );
  assert.equal(normalizeTxHashForNetwork("bitcoin", "ABCDEF"), "abcdef");
  assert.equal(normalizeTxHashForNetwork("solana", " 5VERv8AbC "), "5VERv8AbC");
});
