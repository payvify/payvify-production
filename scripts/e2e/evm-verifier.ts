// End-to-end on a local copy of Base: pay the way the checkout pays (same ABI,
// same arguments), then let the application's own verifier find and judge the
// payment through its normal RPC path. Nothing touches the real chain, and
// nothing is written to the database.
import "./_no-telegram";
import { config } from "dotenv";
config({ path: ".env.local", quiet: true });
import { ethers } from "ethers";
import { withTimeout } from "./_timeout";
import { encodeFunctionData, parseAbi } from "viem";

const LOCAL = "http://127.0.0.1:8545";
const NET = "base" as const;

let failed = 0;
function check(ok: boolean, label: string) {
  console.log(`${ok ? "   ok " : "   FAIL"} ${label}`);
  if (!ok) failed++;
}

async function main() {
  const constants = await import("../../src/lib/chain-constants");
  const { verifyInvoiceOnChain } = await import("../../src/lib/chains");
  const { getPlatformChainConfig } = await import("../../src/lib/invoices");
  const { getRuntimeConfig } = await import("../../src/lib/runtime-config");

  // Point the app's RPC pool for this network at the local copy, for this process only.
  const pool = ((globalThis as any).__payvifyRpcPoolCache ||= new Map());
  pool.set(NET, {
    expiresAt: Date.now() + 3600_000,
    candidates: [{ id: null, label: "local copy", url: LOCAL, priority: 1, failureCount: 0, inCooldown: false }],
  });

  const provider = new ethers.JsonRpcProvider(LOCAL);
  // Reads then run on a local block; Hardhat has no hardfork schedule for the copied history.
  await provider.send("hardhat_mine", ["0x1"]);
  const runtime = await getRuntimeConfig();
  const chainCfg = await getPlatformChainConfig(NET);
  const router = chainCfg.routerAddress;
  const treasury = chainCfg.treasuryWallet;
  const needed = runtime.confirmationsRequired[NET];
  console.log(`router ${router.slice(0, 8)}… | fee ${chainCfg.feePercent}% | confirmations required ${needed}`);

  const erc20 = parseAbi([
    "function approve(address spender, uint256 amount)",
    "function transfer(address to, uint256 amount)",
  ]);
  const read = ["function balanceOf(address) view returns (uint256)", "function decimals() view returns (uint8)"];

  const findHolder = (token: string, minimum: bigint) =>
    withTimeout(findHolderRaw(token, minimum), "Finding a token holder on the local chain copy");
  const sendAs = (from: string, to: string, data: string) =>
    withTimeout(sendAsRaw(from, to, data), "Sending a transaction on the local chain copy");
  async function findHolderRaw(token: string, minimum: bigint): Promise<string> {
    const c = new ethers.Contract(token, read, provider);
    const tip = await provider.getBlockNumber();
    const seen = new Set<string>();
    for (let back = 0; back < 60; back++) {
      const toBlock = tip - back * 10;
      const logs = await provider.getLogs({ address: token, topics: [ethers.id("Transfer(address,address,uint256)")], fromBlock: toBlock - 9, toBlock });
      for (const log of logs.reverse()) {
        const to = ethers.getAddress("0x" + log.topics[2].slice(26));
        if (seen.has(to) || to === ethers.ZeroAddress) continue;
        seen.add(to);
        if ((await c.balanceOf(to)) >= minimum) return to;
      }
    }
    throw new Error("no holder found");
  }
  async function sendAsRaw(from: string, to: string, data: string) {
    await provider.send("hardhat_impersonateAccount", [from]);
    await provider.send("hardhat_setBalance", [from, "0x56BC75E2D63100000"]);
    const hash: string = await provider.send("eth_sendTransaction", [{ from, to, data }]);
    const receipt = await provider.waitForTransaction(hash);
    if (!receipt || receipt.status !== 1) throw new Error("transaction reverted: " + hash);
    return hash;
  }
  const mine = (n: number) => provider.send("hardhat_mine", ["0x" + n.toString(16)]);

  for (const symbol of ["USDC", "USDT"] as const) {
    const asset = (constants.ALL_SUPPORTED_NETWORKS as any)[NET].assets[symbol];
    const token: string = asset.address;
    const onChainDecimals = Number(await new ethers.Contract(token, read, provider).decimals());
    console.log(`[${symbol}] ${token}`);
    check(onChainDecimals === asset.decimals, `app's decimals for ${symbol} (${asset.decimals}) match the token contract`);

    // ---------- 1. Router invoice, as created for a merchant other than the platform ----------
    const invoiceId = `inv_e2e${symbol.toLowerCase()}${Date.now().toString(16)}`;
    const invoiceBytes32 = constants.invoiceIdToBytes32(invoiceId);
    const merchant = ethers.Wallet.createRandom().address;
    const payAmount = "25.00";
    const units = constants.toTokenSmallestUnits(payAmount, asset.decimals);
    const holder = await findHolder(token, units * 4n);
    const createdBlock = String(await provider.getBlockNumber());
    const reader = new ethers.Contract(token, read, provider);
    const treasuryBefore: bigint = await reader.balanceOf(treasury);

    const routerInvoice = {
      network: NET,
      settlementMode: "router_split" as const,
      tokenAddress: token,
      merchantWallet: merchant,
      routerAddress: router,
      invoiceBytes32,
      expectedUnits: units.toString(),
      createdBlock,
    };

    const before = await verifyInvoiceOnChain(routerInvoice);
    check(before.matched === false && before.status === "pending", "before payment the verifier reports the invoice unpaid");

    // The two transactions the checkout sends, encoded with the app's own ABI.
    await sendAs(holder, token, encodeFunctionData({ abi: erc20, functionName: "approve", args: [router as `0x${string}`, 0n] }));
    await sendAs(holder, token, encodeFunctionData({ abi: erc20, functionName: "approve", args: [router as `0x${string}`, units] }));
    const payHash = await sendAs(
      holder,
      router,
      encodeFunctionData({
        abi: constants.PAYVIFY_ROUTER_ABI as any,
        functionName: "processPayment",
        args: [invoiceBytes32, merchant as `0x${string}`, token as `0x${string}`, units],
      })
    );
    const fee = (units * BigInt(Math.round(chainCfg.feePercent * 100))) / 10000n;
    check((await reader.balanceOf(merchant)) === units - fee, `merchant wallet received ${ethers.formatUnits(units - fee, asset.decimals)} ${symbol}`);
    check((await reader.balanceOf(treasury)) - treasuryBefore === fee, `treasury received ${ethers.formatUnits(fee, asset.decimals)} ${symbol}`);

    await mine(needed + 2);
    const found = await verifyInvoiceOnChain(routerInvoice);
    check(found.matched && found.status === "paid" && found.txHash?.toLowerCase() === payHash.toLowerCase(), "the verifier finds the payment on its own (no hash submitted) and reports it paid");
    check((found.payerWallet || "").toLowerCase() === holder.toLowerCase(), "it records the right payer");
    const byHash = await verifyInvoiceOnChain({ ...routerInvoice, submittedTxHash: payHash, scanLogs: false });
    check(byHash.matched && byHash.status === "paid", "the same payment is accepted when the payer submits its hash");

    const wrongMerchant = await verifyInvoiceOnChain({ ...routerInvoice, merchantWallet: ethers.Wallet.createRandom().address });
    check(wrongMerchant.matched === false, "it is not accepted for an invoice of another merchant");
    const biggerInvoice = await verifyInvoiceOnChain({ ...routerInvoice, expectedUnits: (units + 1n).toString() });
    check(biggerInvoice.matched === false, "nor for an invoice of a larger amount");
    const spent = await verifyInvoiceOnChain({ ...routerInvoice, isTxHashAvailable: async () => false });
    check(spent.matched === false, "nor a second time once the transaction has settled an invoice");

    // ---------- 2. Direct transfer with a micro-offset, as the platform's own store and fee payments use ----------
    const directMerchant = ethers.Wallet.createRandom().address;
    const directUnits = constants.toTokenSmallestUnits("5.0031", asset.decimals);
    const directInvoice = {
      network: NET,
      settlementMode: "direct_p2p" as const,
      tokenAddress: token,
      merchantWallet: directMerchant,
      routerAddress: null,
      invoiceBytes32: constants.invoiceIdToBytes32(invoiceId + "d"),
      expectedUnits: directUnits.toString(),
      createdBlock: String(await provider.getBlockNumber()),
    };
    const directHash = await sendAs(holder, token, encodeFunctionData({ abi: erc20, functionName: "transfer", args: [directMerchant as `0x${string}`, directUnits] }));
    await mine(needed + 2);
    const direct = await verifyInvoiceOnChain(directInvoice);
    check(direct.matched && direct.status === "paid" && direct.txHash?.toLowerCase() === directHash.toLowerCase(), "a direct transfer of the exact amount is found and reported paid");
    const offByOne = await verifyInvoiceOnChain({ ...directInvoice, expectedUnits: (directUnits + 1n).toString() });
    check(offByOne.matched === false, "a direct transfer of a different amount is not accepted");
  }
  console.log(failed === 0 ? "ALL END-TO-END CHECKS PASSED" : `${failed} CHECK(S) FAILED`);
}
main()
  .catch((e) => { failed++; console.log("ERR", e instanceof Error ? e.message.slice(0, 400) : e); })
  // Exit once the output has been written; a failed check gives a failing exit code.
  .finally(() => process.stdout.write("", () => process.exit(failed === 0 ? 0 : 1)));
