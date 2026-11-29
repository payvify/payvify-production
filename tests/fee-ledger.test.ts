import { test } from "node:test";
import assert from "node:assert/strict";
import {
  FEE_BALANCE_LIMIT_USD,
  describeFeeBalance,
  feeBalanceDueMessage,
  isFeeUncollectableRail,
  isSameWallet,
  owedFeePercentIfUncollected,
} from "../src/lib/fee-ledger";
import {
  buildSolanaPaymentTransaction,
  solanaPaymentHasSplit,
} from "../src/lib/solana-payment-tx";

test("the balance pauses fee-less rails exactly at the limit", () => {
  assert.equal(FEE_BALANCE_LIMIT_USD, 5);
  assert.deepEqual(describeFeeBalance(0), { balanceUsd: 0, limitUsd: 5, blocked: false, payable: false });
  assert.equal(describeFeeBalance(4.994).blocked, false);
  assert.equal(describeFeeBalance(4.996).blocked, true, "rounds to $5.00");
  assert.equal(describeFeeBalance(5).blocked, true);
  assert.equal(describeFeeBalance(0.99).payable, false);
  assert.equal(describeFeeBalance(1).payable, true);
});

test("an overpaid balance shows as zero, not as a negative amount owed", () => {
  const state = describeFeeBalance(-0.37);
  assert.equal(state.balanceUsd, 0);
  assert.equal(state.blocked, false);
});

test("a fee is owed only when one was due and was not collected", () => {
  const base = { kind: "payment" as const, platformFeePercent: 0.5, merchantIsTreasury: false };
  assert.equal(owedFeePercentIfUncollected(base), 0.5);
  // The platform's own store is paid straight into the treasury.
  assert.equal(owedFeePercentIfUncollected({ ...base, merchantIsTreasury: true }), 0);
  // Promotional period with no fee.
  assert.equal(owedFeePercentIfUncollected({ ...base, platformFeePercent: 0 }), 0);
  // Paying the balance does not itself add to the balance.
  assert.equal(owedFeePercentIfUncollected({ ...base, kind: "fee_settlement" }), 0);
  assert.equal(owedFeePercentIfUncollected({ ...base, platformFeePercent: Number.NaN }), 0);
});

test("which rails cannot take the fee on-chain", () => {
  assert.equal(isFeeUncollectableRail({ network: "bitcoin", family: "bitcoin", resolvedMode: "direct_p2p" }), true);
  assert.equal(isFeeUncollectableRail({ network: "bitcoin", family: "bitcoin", resolvedMode: "router_split" }), true);
  assert.equal(isFeeUncollectableRail({ network: "base", family: "evm", resolvedMode: "direct_p2p" }), true);
  assert.equal(isFeeUncollectableRail({ network: "base", family: "evm", resolvedMode: "router_split" }), false);
  assert.equal(isFeeUncollectableRail({ network: "solana", family: "solana", resolvedMode: "router_split" }), false);
});

test("wallet comparison follows each network's address rules", () => {
  assert.equal(isSameWallet("base", "0x57E21B318a999fd055fd7419187f6420cf291b6b", "0x57e21b318a999FD055Fd7419187F6420cf291b6B"), true);
  assert.equal(isSameWallet("bitcoin", "BC1QYYXQE4EXAMPLE", "bc1qyyxqe4example"), true);
  assert.equal(isSameWallet("bitcoin", "1BoatSLRHtKNngkdXEeobR76b53LETtpyT", "1boatslrhtknngkdxeeobr76b53lettpyt"), false);
  assert.equal(isSameWallet("solana", "45175C38TCabc", "45175c38tcabc"), false);
  assert.equal(isSameWallet("base", "", ""), false, "two unset wallets are not the same wallet");
});

test("the message names the rail, the balance and the limit", () => {
  const btc = feeBalanceDueMessage({ network: "bitcoin", balanceUsd: 5.12 });
  assert.match(btc, /^Bitcoin payments are paused/);
  assert.match(btc, /\$5\.12/);
  assert.match(btc, /\$5\.00/);
  assert.match(feeBalanceDueMessage({ network: "base", balanceUsd: 6 }), /^Direct transfers are paused/);
});

// Real, well-known Solana addresses, used only as public keys.
const PAYER = "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM";
const MERCHANT = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU";
const TREASURY = "5Q544fKrFoe6tsEbD7S8EmxGTJYAKtTVhAW5Q5pge4j1";
const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const BLOCKHASH = "GHtXQBsoZHVnNFa9YevAzFr17DJjgHXk3ycTKD5xD3Zi";

test("a Solana USDC payment with a fee carries both transfers and the reference", async () => {
  assert.equal(solanaPaymentHasSplit({ merchantWallet: MERCHANT, treasuryWallet: TREASURY, feeUnits: 50_000n }), true);
  const tx = await buildSolanaPaymentTransaction({
    payer: PAYER,
    merchantWallet: MERCHANT,
    treasuryWallet: TREASURY,
    currency: "USDC",
    tokenMint: USDC_MINT,
    tokenDecimals: 6,
    totalUnits: 10_000_000n,
    merchantUnits: 9_950_000n,
    feeUnits: 50_000n,
    reference: TREASURY,
    memo: "payvify:inv_test",
    recentBlockhash: BLOCKHASH,
    lastValidBlockHeight: 1,
  });
  // memo, create merchant ATA, transfer to merchant, create treasury ATA, transfer to treasury
  assert.equal(tx.instructions.length, 5);
  const transfers = tx.instructions.filter((ix) => ix.data.length === 10 && ix.data[0] === 12);
  assert.equal(transfers.length, 2);
  const amount = (data: Uint8Array) => {
    let value = 0n;
    for (let i = 8; i >= 1; i--) value = (value << 8n) | BigInt(data[i]);
    return value;
  };
  assert.equal(amount(transfers[0].data), 9_950_000n);
  assert.equal(amount(transfers[1].data), 50_000n);
  assert.equal(transfers[0].data[9], 6);
  // The reference key rides on the merchant transfer only.
  assert.equal(transfers[0].keys.length, 5);
  assert.equal(transfers[1].keys.length, 4);
  assert.equal(new TextDecoder().decode(tx.instructions[0].data), "payvify:inv_test");
});

test("without a treasury the whole amount goes to the merchant in one transfer", async () => {
  assert.equal(solanaPaymentHasSplit({ merchantWallet: MERCHANT, treasuryWallet: "", feeUnits: 0n }), false);
  assert.equal(solanaPaymentHasSplit({ merchantWallet: MERCHANT, treasuryWallet: MERCHANT, feeUnits: 5n }), false);
  const tx = await buildSolanaPaymentTransaction({
    payer: PAYER,
    merchantWallet: MERCHANT,
    treasuryWallet: "",
    currency: "SOL",
    tokenMint: "",
    tokenDecimals: 9,
    totalUnits: 1_000_000_000n,
    merchantUnits: 1_000_000_000n,
    feeUnits: 0n,
    reference: null,
    memo: null,
    recentBlockhash: BLOCKHASH,
    lastValidBlockHeight: 1,
  });
  assert.equal(tx.instructions.length, 1);
});

test("a split that does not add up is refused", async () => {
  await assert.rejects(
    buildSolanaPaymentTransaction({
      payer: PAYER,
      merchantWallet: MERCHANT,
      treasuryWallet: TREASURY,
      currency: "SOL",
      tokenMint: "",
      tokenDecimals: 9,
      totalUnits: 1_000n,
      merchantUnits: 900n,
      feeUnits: 50n,
      reference: null,
      memo: null,
      recentBlockhash: BLOCKHASH,
      lastValidBlockHeight: 1,
    }),
    /do not add up/
  );
});
