import { test } from "node:test";
import assert from "node:assert/strict";
import { classifySolanaGasLamports } from "../src/lib/deployer-gas";
import { isValidSolanaAddress } from "../src/lib/address-validation";

test("gas balance is graded against what a fee-paying wallet needs", () => {
  assert.equal(classifySolanaGasLamports(0n), "Empty");
  assert.equal(classifySolanaGasLamports(1_999_999n), "Empty");
  assert.equal(classifySolanaGasLamports(2_000_000n), "Low");
  assert.equal(classifySolanaGasLamports(19_999_999n), "Low");
  assert.equal(classifySolanaGasLamports(20_000_000n), "Normal");
});

test("only a public Solana address is accepted as a gas wallet", () => {
  assert.equal(isValidSolanaAddress("4gCSrCsAWq1dwTTcN7EJ5f5NAQonXZ4WMAgDmbEDQXwN"), true);
  assert.equal(isValidSolanaAddress("45175C38TCwUa9JxhVWZV2Ao7M1owZorfg5XReEqkmGX"), true);
  // An EVM address, and a string the length of a Solana secret key, are refused.
  assert.equal(isValidSolanaAddress("0x57e21b318a999FD055Fd7419187F6420cf291b6B"), false);
  assert.equal(isValidSolanaAddress("5".repeat(88)), false);
  assert.equal(isValidSolanaAddress(""), false);
});
