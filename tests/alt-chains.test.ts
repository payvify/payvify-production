import { test } from "node:test";
import assert from "node:assert/strict";
import {
  decodeSegwitAddress,
  isValidBitcoinAddress,
  isValidDogecoinAddress,
  isValidLitecoinAddress,
  isValidTronAddress,
  normalizeAddressForAml,
  normalizeTronTxid,
  tronAddressFromHex,
  tronAddressToHex20,
  isValidAddressForScope,
} from "../src/lib/address-validation";
import {
  ALL_SUPPORTED_NETWORKS,
  TRON_USDT_CONTRACT,
  getChainFamily,
  isPriceQuotedCurrency,
  isUtxoNetwork,
  isValidUtxoAddress,
} from "../src/lib/chain-constants";
import { quoteUnits } from "../src/lib/price-feed";
import { decimalCoinToUnits, selectDogechainCandidates } from "../src/lib/bitcoin-verifier";
import { TRON_USDT_HEX20, trxReceivedInTransaction, usdtReceivedInInfo, verifyTronPayment } from "../src/lib/tron-verifier";
import { feeBalanceDueMessage, isFeeUncollectableRail, isSameWallet } from "../src/lib/fee-ledger";
import { isTronGridUrl, parseTipHeightResponse, tronApiHeaders } from "../src/lib/rpc-manager";
import { formatPaymentDetectedLines } from "../src/lib/telegram-notify";
import type { InvoiceRow } from "../src/lib/db";

test("checksums: one wrong character is refused on every chain", () => {
  assert.equal(isValidBitcoinAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"), true);
  assert.equal(isValidBitcoinAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNb"), false);
  assert.equal(isValidBitcoinAddress("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"), true);
  assert.equal(isValidBitcoinAddress("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t5"), false);
  assert.equal(isValidBitcoinAddress("bc1p0xlxvlhemja6c4dqv22uapctqupfhlxm9h8z3k2e72q4k9hcz7vqzk5jj0"), true);
  assert.equal(isValidLitecoinAddress("ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9"), true);
  assert.equal(isValidLitecoinAddress("ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n8"), false);
  assert.equal(isValidLitecoinAddress("LVg2kJoFNg45Nbpy53h7Fe1wKyeXVRhMH9"), true);
  assert.equal(isValidLitecoinAddress("MJRSgZ3UUFcTBTBAaN38XAXvZLwRe8WVw7"), true);
  assert.equal(isValidDogecoinAddress("D8ZEVbgf4yPs3MK8dMJJ7PpSyBKsbd66TX"), true);
  assert.equal(isValidDogecoinAddress("D8ZEVbgf4yPs3MK8dMJJ7PpSyBKsbd66TY"), false);
  assert.equal(isValidTronAddress(TRON_USDT_CONTRACT), true);
  assert.equal(isValidTronAddress("TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6u"), false);
});

test("an address of one chain is never accepted for another", () => {
  // A Bitcoin P2SH address is also valid Litecoin legacy: refused for Litecoin.
  assert.equal(isValidLitecoinAddress("3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy"), false);
  assert.equal(isValidLitecoinAddress("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"), false);
  assert.equal(isValidBitcoinAddress("ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9"), false);
  assert.equal(isValidBitcoinAddress(TRON_USDT_CONTRACT), false);
  assert.equal(isValidDogecoinAddress("1A1zP1eP5QGefi2DMPTfTL5SLmv7DivfNa"), false);
  assert.equal(isValidTronAddress("D8ZEVbgf4yPs3MK8dMJJ7PpSyBKsbd66TX"), false);
  assert.equal(isValidUtxoAddress("dogecoin", "D8ZEVbgf4yPs3MK8dMJJ7PpSyBKsbd66TX"), true);
  assert.equal(isValidUtxoAddress("bitcoin", "D8ZEVbgf4yPs3MK8dMJJ7PpSyBKsbd66TX"), false);
  assert.equal(isValidAddressForScope(TRON_USDT_CONTRACT, "tron"), true);
  assert.equal(isValidAddressForScope(TRON_USDT_CONTRACT, "litecoin"), false);
  // SegWit v1 must use bech32m, v0 bech32 (BIP-350).
  assert.equal(decodeSegwitAddress("bc", "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7k3lh8p9"), null);
});

test("TRON addresses convert to and from their hex account form", () => {
  assert.equal(tronAddressToHex20(TRON_USDT_CONTRACT), TRON_USDT_HEX20);
  assert.equal(tronAddressFromHex(`41${TRON_USDT_HEX20}`), TRON_USDT_CONTRACT);
  assert.equal(tronAddressFromHex(`0x${TRON_USDT_HEX20}`), TRON_USDT_CONTRACT);
  assert.equal(tronAddressFromHex(TRON_USDT_HEX20.toUpperCase()), TRON_USDT_CONTRACT);
  assert.equal(tronAddressFromHex("not hex"), null);
  assert.equal(normalizeTronTxid(`0x${"A".repeat(64)}`), "a".repeat(64));
  assert.equal(normalizeTronTxid("a".repeat(63)), null);
});

test("AML keys: bech32 lowercased, base58 kept exactly", () => {
  assert.equal(normalizeAddressForAml("LTC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KGMN4N9", "litecoin"), "ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9");
  assert.equal(normalizeAddressForAml(TRON_USDT_CONTRACT, "tron"), TRON_USDT_CONTRACT);
  assert.equal(isSameWallet("litecoin", "LTC1QW508D6QEJXTDG4Y5R3ZARVARY0C5XW7KGMN4N9", "ltc1qw508d6qejxtdg4y5r3zarvary0c5xw7kgmn4n9"), true);
  assert.equal(isSameWallet("tron", TRON_USDT_CONTRACT, TRON_USDT_CONTRACT.toLowerCase()), false);
});

test("networks: families, coins and confirmations", () => {
  assert.equal(getChainFamily("litecoin"), "bitcoin");
  assert.equal(getChainFamily("dogecoin"), "bitcoin");
  assert.equal(getChainFamily("tron"), "tron");
  assert.equal(isUtxoNetwork("litecoin"), true);
  assert.equal(isUtxoNetwork("tron"), false);
  assert.deepEqual(ALL_SUPPORTED_NETWORKS.tron.supportedCurrencies, ["USDT", "TRX"]);
  assert.equal(ALL_SUPPORTED_NETWORKS.tron.assets.USDT?.address, TRON_USDT_CONTRACT);
  assert.equal(ALL_SUPPORTED_NETWORKS.tron.assets.USDT?.decimals, 6);
  assert.equal(ALL_SUPPORTED_NETWORKS.litecoin.confirmationsRequired, 2);
  assert.equal(ALL_SUPPORTED_NETWORKS.dogecoin.confirmationsRequired, 6);
  for (const c of ["LTC", "DOGE", "TRX"]) assert.equal(isPriceQuotedCurrency(c), true);
  assert.equal(isPriceQuotedCurrency("USDT"), false);
});

test("the fee on these rails always goes on the fee balance", () => {
  assert.equal(isFeeUncollectableRail({ network: "tron", family: "tron", resolvedMode: "direct_p2p" }), true);
  assert.equal(isFeeUncollectableRail({ network: "litecoin", family: "bitcoin", resolvedMode: "direct_p2p" }), true);
  // A split mode never exempts a UTXO coin: Litecoin and Dogecoin have none,
  // and Bitcoin's fee output is not enforced (a QR payment carries none).
  assert.equal(isFeeUncollectableRail({ network: "litecoin", family: "bitcoin", resolvedMode: "router_split" }), true);
  assert.equal(isFeeUncollectableRail({ network: "dogecoin", family: "bitcoin", resolvedMode: "router_split" }), true);
  assert.equal(isFeeUncollectableRail({ network: "bitcoin", family: "bitcoin", resolvedMode: "router_split" }), true);
  assert.match(feeBalanceDueMessage({ network: "tron", balanceUsd: 5.2 }), /^TRON payments are paused/);
  assert.match(feeBalanceDueMessage({ network: "dogecoin", balanceUsd: 5 }), /^Dogecoin payments are paused/);
});

test("Dogecoin scan: the transactions carrying the invoiced amount are fetched first", () => {
  const h = (c: string) => c.repeat(64);
  const since = 1_800_000_000;
  const entries = [
    { hash: h("a"), valueUnits: 5_00000000n, time: since + 500 },
    { hash: h("b"), valueUnits: 41_666_666_667n, time: since + 100 }, // the invoiced amount
    { hash: h("c"), valueUnits: 0n, time: since + 900 }, // outgoing
    { hash: h("d"), valueUnits: 7_00000000n, time: since - 10 }, // before the invoice
    { hash: h("e"), valueUnits: 3_00000000n, time: null }, // not yet in a block
    { hash: h("A"), valueUnits: 5_00000000n, time: since + 500 }, // same hash, other case
    { hash: "not-a-hash", valueUnits: 1n, time: since + 5 },
  ];
  assert.deepEqual(
    selectDogechainCandidates(entries, { sinceUnixSeconds: since, expectedUnits: [41_666_666_667n], max: 10 }),
    [h("b"), h("e"), h("a")]
  );
  // Without an amount to look for: newest first, unconfirmed first of all.
  assert.deepEqual(selectDogechainCandidates(entries, { sinceUnixSeconds: since, max: 10 }), [h("e"), h("a"), h("b")]);
  assert.deepEqual(selectDogechainCandidates(entries, { sinceUnixSeconds: since, max: 1 }), [h("e")]);
  assert.deepEqual(selectDogechainCandidates([], { sinceUnixSeconds: since, max: 5 }), []);
});

test("tip heights are read from each API's own answer", () => {
  assert.equal(parseTipHeightResponse("litecoin", "2891234\n"), 2_891_234n);
  assert.equal(parseTipHeightResponse("bitcoin", "871000"), 871_000n);
  assert.equal(parseTipHeightResponse("dogecoin", { success: 1, data: { info: { block_count: 5_600_123 } } }), 5_600_123n);
  assert.equal(parseTipHeightResponse("dogecoin", { data: { info: { block_count: "5600124" } } }), 5_600_124n);
  assert.equal(
    parseTipHeightResponse("tron", { blockID: "00", block_header: { raw_data: { number: 88_441_232, timestamp: 1 } } }),
    88_441_232n
  );
  for (const [chain, body] of [
    ["litecoin", "<html>busy</html>"],
    ["dogecoin", { data: {} }],
    ["tron", {}],
    ["tron", { block_header: { raw_data: { number: -5 } } }],
    ["dogecoin", null],
  ] as const) {
    assert.throws(() => parseTipHeightResponse(chain, body), /tip height/);
  }
});

test("the TronGrid key goes to TronGrid hosts only", () => {
  assert.equal(isTronGridUrl("https://api.trongrid.io/wallet/getnowblock"), true);
  assert.equal(isTronGridUrl("https://nile.trongrid.io"), true);
  assert.equal(isTronGridUrl("https://tron-rpc.publicnode.com/wallet/getnowblock"), false);
  assert.equal(isTronGridUrl("https://api.trongrid.io.example.com/x"), false);
  assert.equal(isTronGridUrl("https://example.com/?u=api.trongrid.io"), false);
  assert.equal(isTronGridUrl("not a url"), false);

  const base = { Accept: "application/json" };
  assert.deepEqual(tronApiHeaders("https://api.trongrid.io/v1/accounts/T", "key-123", base), {
    Accept: "application/json",
    "TRON-PRO-API-KEY": "key-123",
  });
  assert.deepEqual(tronApiHeaders("https://tron-rpc.publicnode.com/wallet/x", "key-123", base), base);
  assert.deepEqual(tronApiHeaders("https://api.trongrid.io/v1/x", "  ", base), base);
  assert.deepEqual(tronApiHeaders("https://api.trongrid.io/v1/x", null), {});
  assert.equal("TRON-PRO-API-KEY" in base, false, "the base headers are not changed");
});

test("a Litecoin or Dogecoin payment seen before its confirmations is reported by name", () => {
  const invoice = {
    id: "inv_0123456789abcdef0123",
    order_id: "A-7",
    network: "litecoin",
    currency: "LTC",
    pay_amount: "0.3125",
    base_amount: 25,
    tx_hash: "b".repeat(64),
  } as InvoiceRow;
  const ltc = formatPaymentDetectedLines(invoice, "Shop", 2).join("\n");
  assert.match(ltc, /^Payvify: Litecoin payment detected/);
  assert.match(ltc, /waiting for 2 block confirmations/);
  const doge = formatPaymentDetectedLines({ ...invoice, network: "dogecoin", currency: "DOGE" } as InvoiceRow, "Shop", 1).join("\n");
  assert.match(doge, /^Payvify: Dogecoin payment detected/);
  assert.match(doge, /waiting for 1 block confirmation\./);
  const btc = formatPaymentDetectedLines({ ...invoice, network: "bitcoin", currency: "BTC" } as InvoiceRow, "Shop").join("\n");
  assert.match(btc, /^Payvify: Bitcoin payment detected/);
  assert.match(btc, /waiting for block confirmations\./);
  assert.doesNotMatch(ltc + doge + btc, /undefined|NaN|null/);
});

test("price quotes: whole base units, never below the minimum", () => {
  // $25 at $0.30 per TRX is 83.333333 TRX (6 decimals).
  assert.equal(quoteUnits(25, 0.3, "TRX").payAmountUnits, 83_333_333n);
  // $25 at $0.06 per DOGE is 416.66666667 DOGE (8 decimals).
  assert.equal(quoteUnits(25, 0.06, "DOGE").payAmountUnits, 41_666_666_667n);
  assert.equal(quoteUnits(25, 80, "LTC").payAmountFormatted, "0.3125");
  // A tiny amount is raised to the minimum: 1 DOGE.
  assert.equal(quoteUnits(0.0001, 0.06, "DOGE").payAmountUnits, 100_000_000n);
});

test("decimal coin amounts convert to base units exactly", () => {
  assert.equal(decimalCoinToUnits("0.01000000"), 1_000_000n);
  assert.equal(decimalCoinToUnits("12.34567891"), 1_234_567_891n);
  assert.equal(decimalCoinToUnits("7"), 700_000_000n);
  assert.equal(decimalCoinToUnits("0.123456789"), 12_345_678n, "beyond 8 decimals is cut, never rounded up");
  assert.equal(decimalCoinToUnits("-1"), 0n);
  assert.equal(decimalCoinToUnits(undefined), 0n);
});

// A real USDT transfer receipt from TRON mainnet (walletsolidity, 2026-11-30).
const receipt = {
  id: "483a3544b85b99e79c9b9d405ba7208ba3cdf12b36f9415857873677a6c77adc",
  blockNumber: 88441232,
  blockTimeStamp: 1795998042000,
  receipt: { result: "SUCCESS" },
  log: [
    {
      address: TRON_USDT_HEX20,
      topics: [
        "ddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef",
        "00000000000000000000000017222a88dc6bea64d034928515296b7a3d3c6605",
        "0000000000000000000000004147dee6ce38511a382ad65dae3f9e13baf3eca5",
      ],
      data: "0000000000000000000000000000000000000000000000000000000003a2c940",
    },
  ],
};

test("USDT is read from the receipt's Transfer log", () => {
  const to = "4147dee6ce38511a382ad65dae3f9e13baf3eca5";
  const got = usdtReceivedInInfo(receipt, to);
  assert.equal(got.amount, 61_000_000n, "61 USDT");
  assert.equal(got.payerHex20, "17222a88dc6bea64d034928515296b7a3d3c6605");
  assert.equal(usdtReceivedInInfo(receipt, "17222a88dc6bea64d034928515296b7a3d3c6605").amount, 0n, "not paid to the sender");
  // A transfer that ran out of energy has call data but no log, and failed.
  assert.equal(usdtReceivedInInfo({ ...receipt, receipt: { result: "OUT_OF_ENERGY" } }, to).amount, 0n);
  // A log of another token at the same topics is not USDT.
  const fake = { ...receipt, log: [{ ...receipt.log[0], address: "41".padEnd(40, "1") }] };
  assert.equal(usdtReceivedInInfo(fake, to).amount, 0n);
});

test("TRON: a submitted transaction pays a fee payment only at its exact amount", async () => {
  const { buildResolvedConfig } = await import("../src/lib/runtime-config");
  const saved = globalThis.__payvifyRuntimeConfigCache;
  // Screening off: the verifier would otherwise look the sender up in the database.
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
    // The receipt above: 61 USDT to the platform's address, in a final block.
    const platform = tronAddressFromHex("4147dee6ce38511a382ad65dae3f9e13baf3eca5")!;
    const base = {
      currency: "USDT" as const,
      txid: receipt.id,
      merchantAddress: platform,
      createdAtIso: new Date(receipt.blockTimeStamp - 600_000).toISOString(),
      invoiceId: "inv_0123456789abcdef0123",
      adapter: { getSolidInfo: async () => receipt, getSolidTransaction: async () => null },
    };
    // A store's own invoice for 60.90 USDT still accepts the overpayment.
    assert.equal((await verifyTronPayment({ ...base, expectedUnits: 60_900_000n })).matched, true);
    // A fee payment of 60.90 USDT does not: the transaction may be another
    // merchant's fee payment into the same address.
    const claimed = await verifyTronPayment({ ...base, expectedUnits: 60_900_000n, exactAmount: true });
    assert.equal(claimed.matched, false);
    assert.equal(claimed.reason, "AMOUNT_MISMATCH");
    const short = await verifyTronPayment({ ...base, expectedUnits: 61_000_001n, exactAmount: true });
    assert.equal(short.reason, "AMOUNT_MISMATCH");
    // Its own exact amount is accepted.
    const own = await verifyTronPayment({ ...base, expectedUnits: 61_000_000n, exactAmount: true });
    assert.equal(own.matched, true);
    assert.equal(own.status, "paid");
    assert.equal(own.txHash, receipt.id);
    // An underpayment of a store's invoice keeps its own reason.
    assert.equal((await verifyTronPayment({ ...base, expectedUnits: 61_000_001n })).reason, "INSUFFICIENT_AMOUNT");
  } finally {
    globalThis.__payvifyRuntimeConfigCache = saved;
  }
});

test("TRX is read from a successful transfer contract to the merchant", () => {
  const merchant = "4147dee6ce38511a382ad65dae3f9e13baf3eca5";
  const tx = {
    txID: "ab".repeat(32),
    ret: [{ contractRet: "SUCCESS" }],
    raw_data: {
      contract: [
        {
          type: "TransferContract",
          parameter: { value: { amount: 12_500_000, owner_address: `41${"1".repeat(40)}`, to_address: `41${merchant}` } },
        },
      ],
    },
  };
  assert.deepEqual(trxReceivedInTransaction(tx, merchant), { amount: 12_500_000n, payerHex20: "1".repeat(40) });
  assert.equal(trxReceivedInTransaction({ ...tx, ret: [{ contractRet: "REVERT" }] }, merchant).amount, 0n);
  assert.equal(trxReceivedInTransaction(tx, "2".repeat(40)).amount, 0n);
  const trc10 = { ...tx, raw_data: { contract: [{ ...tx.raw_data.contract[0], type: "TransferAssetContract" }] } };
  assert.equal(trxReceivedInTransaction(trc10, merchant).amount, 0n, "a TRC-10 token is not TRX");
});
