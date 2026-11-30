import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BITCOIN_BLOCK_TIME_SKEW_SECONDS,
  SOLANA_BLOCK_TIME_SKEW_SECONDS,
  checkTransactionRecency,
} from "../src/lib/payment-recency";
import {
  doesUtxoMatchExpectedOutputs,
  matchUtxoPayment,
  utxoFeeModeForInvoice,
  verifyBitcoinPayment,
  type EsploraProviderAdapter,
  type EsploraTx,
} from "../src/lib/bitcoin-verifier";
import { normalizeTxHashForNetwork } from "../src/lib/invoice-settlement";
import { resolveFeeCollected } from "../src/lib/invoice-verification";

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

const splitInvoice = {
  totalSats: 1_000_000n,
  feePercent: 0.5,
  merchantAddress: MERCHANT_BTC,
  treasuryAddress: TREASURY_BTC,
  feeMode: "atomic_multi_output" as const,
};

test("bitcoin split invoice: the treasury output makes it fee-paid, the whole amount to the merchant makes it direct", () => {
  const split = btcTx([
    [MERCHANT_BTC, 995_000],
    [TREASURY_BTC, 5_000],
  ]);
  const wholeToMerchant = btcTx([[MERCHANT_BTC, 1_000_000]]);
  const wholePlusFee = btcTx([
    [MERCHANT_BTC, 1_000_000],
    [TREASURY_BTC, 5_000],
  ]);
  const shareOnly = btcTx([[MERCHANT_BTC, 995_000]]);
  for (const exact of [false, true]) {
    const opts = { ...splitInvoice, requireExactMerchantAmount: exact };
    assert.equal(matchUtxoPayment({ tx: split, ...opts }), "split");
    // A QR code or an exchange pays the merchant the whole amount: still paid,
    // recorded without an on-chain fee so the fee goes on the balance.
    assert.equal(matchUtxoPayment({ tx: wholeToMerchant, ...opts }), "direct");
    assert.equal(matchUtxoPayment({ tx: wholePlusFee, ...opts }), "split");
    assert.equal(matchUtxoPayment({ tx: shareOnly, ...opts }), null);
  }
  assert.equal(doesUtxoMatchExpectedOutputs({ tx: wholeToMerchant, ...splitInvoice }), true);
});

test("bitcoin direct invoice: only the whole amount to the merchant pays it", () => {
  const tx = btcTx([[MERCHANT_BTC, 50_000]]);
  assert.equal(matchUtxoPayment({ tx, ...directInvoice }), "direct");
  assert.equal(matchUtxoPayment({ tx: btcTx([[MERCHANT_BTC, 49_999]]), ...directInvoice }), null);
});

test("the fee mode follows the invoice's stored settlement, never the live setting", () => {
  assert.equal(utxoFeeModeForInvoice({ chain: "bitcoin", settlementMode: "router_split" }), "atomic_multi_output");
  assert.equal(utxoFeeModeForInvoice({ chain: "bitcoin", settlementMode: "direct_p2p" }), "direct_merchant_verified");
  assert.equal(utxoFeeModeForInvoice({ chain: "litecoin", settlementMode: "router_split" }), "direct_merchant_verified");
  assert.equal(utxoFeeModeForInvoice({ chain: "dogecoin", settlementMode: "router_split" }), "direct_merchant_verified");
});

function adapterFor(tx: EsploraTx): EsploraProviderAdapter {
  return {
    getTx: async (txid) => (txid === tx.txid ? tx : null),
    getTipHeight: async () => 900_000,
    getAddressTxs: async () => [tx],
  };
}

test("verification reports whether a split invoice's fee came with the payment", async () => {
  const base = {
    chain: "bitcoin" as const,
    expectedTotalSats: 1_000_000n,
    feePercent: 0.5,
    merchantBitcoinAddress: MERCHANT_BTC,
    treasuryBitcoinAddress: TREASURY_BTC,
  };
  const split = btcTx([
    [MERCHANT_BTC, 995_000],
    [TREASURY_BTC, 5_000],
  ]);
  const whole = btcTx([[MERCHANT_BTC, 1_000_000]]);

  const paidWithFee = await verifyBitcoinPayment({
    ...base,
    settlementMode: "router_split",
    txid: split.txid,
    esploraAdapter: adapterFor(split),
  });
  assert.equal(paidWithFee.matched, true);
  assert.equal(paidWithFee.feeCollected, true);

  const paidWithoutFee = await verifyBitcoinPayment({
    ...base,
    settlementMode: "router_split",
    txid: whole.txid,
    esploraAdapter: adapterFor(whole),
  });
  assert.equal(paidWithoutFee.matched, true);
  assert.equal(paidWithoutFee.feeCollected, false);

  // Found by the address scan, without a txid.
  const scanned = await verifyBitcoinPayment({
    ...base,
    settlementMode: "router_split",
    esploraAdapter: adapterFor(whole),
  });
  assert.equal(scanned.matched, true);
  assert.equal(scanned.feeCollected, false);

  // A live mode switched to split does not change a direct invoice: the
  // stored settlement decides, and nothing is reported about a fee.
  const direct = await verifyBitcoinPayment({
    ...base,
    feePercent: 0,
    treasuryBitcoinAddress: "",
    settlementMode: "direct_p2p",
    btcFeeMode: "atomic_multi_output",
    txid: whole.txid,
    esploraAdapter: adapterFor(whole),
  });
  assert.equal(direct.matched, true);
  assert.equal(direct.feeCollected, undefined);
});

test("how the fee is recorded per network when an invoice was stored as a split", () => {
  // Direct invoices keep their settlement; the ledger accrues the fee.
  for (const network of ["bitcoin", "solana", "base", "litecoin", "tron"]) {
    assert.equal(resolveFeeCollected({ network, settlementMode: "direct_p2p", verifierFeeCollected: false }), undefined);
  }
  assert.equal(resolveFeeCollected({ network: "bitcoin", settlementMode: "router_split", verifierFeeCollected: true }), true);
  assert.equal(resolveFeeCollected({ network: "bitcoin", settlementMode: "router_split", verifierFeeCollected: false }), false);
  assert.equal(resolveFeeCollected({ network: "solana", settlementMode: "router_split", verifierFeeCollected: false }), false);
  // No split form exists on these: a split row is recorded without the fee.
  for (const network of ["litecoin", "dogecoin", "tron"]) {
    assert.equal(resolveFeeCollected({ network, settlementMode: "router_split", verifierFeeCollected: true }), false);
  }
  // EVM router payments are proven by the router event.
  assert.equal(resolveFeeCollected({ network: "base", settlementMode: "router_split" }), undefined);
});

test("tx hash normalisation: hex is case-insensitive, Solana signatures are not", () => {
  assert.equal(
    normalizeTxHashForNetwork("base", " 0xABCDEF "),
    "0xabcdef"
  );
  assert.equal(normalizeTxHashForNetwork("bitcoin", "ABCDEF"), "abcdef");
  assert.equal(normalizeTxHashForNetwork("solana", " 5VERv8AbC "), "5VERv8AbC");
});
