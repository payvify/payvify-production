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
import { decimalCoinToUnits } from "../src/lib/bitcoin-verifier";
import { TRON_USDT_HEX20, trxReceivedInTransaction, usdtReceivedInInfo } from "../src/lib/tron-verifier";
import { feeBalanceDueMessage, isFeeUncollectableRail, isSameWallet } from "../src/lib/fee-ledger";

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
  assert.match(feeBalanceDueMessage({ network: "tron", balanceUsd: 5.2 }), /^TRON payments are paused/);
  assert.match(feeBalanceDueMessage({ network: "dogecoin", balanceUsd: 5 }), /^Dogecoin payments are paused/);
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
