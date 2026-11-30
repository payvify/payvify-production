/**
 * Exercises PayvifyRouter against the real token contracts of a live chain,
 * on a local copy of that chain. Nothing is sent to the real network and no
 * funds are needed: the script borrows the identity of an existing token holder
 * inside the copy.
 *
 *   FORK_URL=<rpc> FORK_NET=base npx hardhat run scripts/fork-check-router.ts
 *
 * With ROUTER_ADDRESS set it tests that deployed contract; otherwise it deploys
 * the current source into the copy first.
 */
import { ethers, network } from "hardhat";
// The application's own rules, so the check covers what the server will do
// with a payment and not only what the contract does.
import { findRouterPaymentLog } from "../src/lib/evm-payment-logs";
import { invoiceIdToBytes32 } from "../src/lib/chain-constants";

const TOKENS: Record<string, Record<string, string>> = {
  base: {
    USDC: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    USDT: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
  },
  polygon: {
    USDC: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
    USDT: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
  },
  arbitrum: {
    USDC: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    USDT: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
  },
  bsc: {
    USDC: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
    USDT: "0x55d398326f99059fF775485246999027B3197955",
  },
};

const TREASURY = "0x57e21b318a999FD055Fd7419187F6420cf291b6B";

// No return values declared: some USDT deployments return nothing.
const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function decimals() view returns (uint8)",
  "function approve(address,uint256)",
  "function transfer(address,uint256)",
  "event Transfer(address indexed from, address indexed to, uint256 value)",
];

function check(condition: boolean, label: string): void {
  if (!condition) throw new Error(`CHECK FAILED: ${label}`);
  console.log(`   ok  ${label}`);
}

async function expectRevert(run: () => Promise<unknown>, label: string) {
  let reverted = false;
  try {
    await run();
  } catch {
    reverted = true;
  }
  check(reverted, label);
}

/** A recent recipient of the token that still holds at least `minimum`. */
async function findHolder(tokenAddress: string, minimum: bigint): Promise<string> {
  const token = new ethers.Contract(tokenAddress, ERC20_ABI, ethers.provider);
  const tip = await ethers.provider.getBlockNumber();
  const seen = new Set<string>();
  // Ten blocks per query: some providers refuse a wider log range.
  for (let back = 0; back < 60; back++) {
    const toBlock = tip - back * 10;
    const logs = await ethers.provider.getLogs({
      address: tokenAddress,
      topics: [ethers.id("Transfer(address,address,uint256)")],
      fromBlock: toBlock - 9,
      toBlock,
    });
    for (const log of logs.reverse()) {
      if (log.topics.length < 3) continue;
      const to = ethers.getAddress("0x" + log.topics[2].slice(26));
      if (seen.has(to) || to === ethers.ZeroAddress) continue;
      seen.add(to);
      if (seen.size > 120) break;
      const balance: bigint = await token.balanceOf(to);
      if (balance >= minimum) return to;
    }
  }
  throw new Error(`No holder with enough balance found for ${tokenAddress}`);
}

async function impersonate(address: string) {
  await network.provider.request({ method: "hardhat_impersonateAccount", params: [address] });
  await network.provider.request({
    method: "hardhat_setBalance",
    params: [address, "0x56BC75E2D63100000"], // 100 native, for gas inside the copy
  });
  return ethers.getSigner(address);
}

async function main() {
  const net = (process.env.FORK_NET || "").trim();
  const tokens = TOKENS[net];
  if (!tokens) throw new Error("Set FORK_NET to base, polygon, arbitrum or bsc.");
  if (!process.env.FORK_URL) throw new Error("Set FORK_URL to an RPC endpoint of that network.");

  // Calls are then executed on a local block rather than on the copied
  // chain's own history, for which Hardhat has no hardfork schedule.
  await network.provider.send("hardhat_mine", ["0x1"]);

  const deployedAddress = (process.env.ROUTER_ADDRESS || "").trim();
  // Typed loosely: the contract methods come from the compiled ABI at run time.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let router: any;
  if (deployedAddress) {
    router = await ethers.getContractAt("PayvifyRouter", deployedAddress);
    console.log(`[${net}] testing the deployed router ${deployedAddress}`);
  } else {
    const Factory = await ethers.getContractFactory("PayvifyRouter");
    router = await Factory.deploy(TREASURY, Object.values(tokens));
    await router.waitForDeployment();
    console.log(`[${net}] testing the current source, deployed into the copy`);
  }
  const routerAddress = await router.getAddress();
  check((await router.VERSION()) === "2", "contract reports version 2");
  check(
    (await router.treasuryWallet()).toLowerCase() === TREASURY.toLowerCase(),
    "fees go to the configured treasury"
  );
  const feeBps: bigint = await router.feeBps();
  check(feeBps === 50n, "fee is 50 bps");
  const owner = await impersonate(await router.owner());

  for (const [symbol, tokenAddress] of Object.entries(tokens)) {
    console.log(`[${net}] ${symbol} ${tokenAddress}`);
    check(await router.whitelistedTokens(tokenAddress), `${symbol} is whitelisted`);

    const reader = new ethers.Contract(tokenAddress, ERC20_ABI, ethers.provider);
    const decimals = Number(await reader.decimals());
    const total = ethers.parseUnits("20", decimals);
    const stray = ethers.parseUnits("3", decimals);
    const holderAddress = await findHolder(tokenAddress, total * 3n);
    const holder = await impersonate(holderAddress);
    const token = new ethers.Contract(tokenAddress, ERC20_ABI, holder);

    const merchant = ethers.Wallet.createRandom().address;
    const invoiceName = `inv_forkcheck_${net}_${symbol}`.toLowerCase();
    // The id the server derives for an invoice is the one the contract is called with.
    const invoiceId = invoiceIdToBytes32(invoiceName);
    check(
      invoiceId === ethers.keccak256(ethers.toUtf8Bytes(invoiceName)),
      "server and contract agree on the invoice id"
    );
    const treasuryBefore: bigint = await reader.balanceOf(TREASURY);
    const holderBefore: bigint = await reader.balanceOf(holderAddress);

    // Someone else tries to occupy the invoice id first, with different terms.
    await (await token.approve(routerAddress, 0n)).wait();
    await (await token.approve(routerAddress, total + 1n)).wait();
    const griefReceipt = await (
      await router.connect(holder).processPayment(invoiceId, holderAddress, tokenAddress, 1n)
    ).wait();

    // The real payment still goes through and splits exactly.
    const payReceipt = await (
      await router.connect(holder).processPayment(invoiceId, merchant, tokenAddress, total)
    ).wait();
    const expectedFee = (total * feeBps) / 10000n;
    const merchantGot: bigint = await reader.balanceOf(merchant);
    const treasuryGot: bigint = (await reader.balanceOf(TREASURY)) - treasuryBefore;
    check(merchantGot === total - expectedFee, `merchant received 99.5% (${ethers.formatUnits(merchantGot, decimals)})`);
    check(treasuryGot === expectedFee, `treasury received 0.5% (${ethers.formatUnits(treasuryGot, decimals)})`);
    check((await reader.balanceOf(routerAddress)) === 0n, "router holds nothing afterwards");
    check(
      holderBefore - (await reader.balanceOf(holderAddress)) === total,
      "payer was charged exactly the invoice total"
    );

    // What the server concludes from the logs of those two transactions.
    const toRawLogs = (receipt: typeof payReceipt) =>
      (receipt?.logs ?? []).map((log: { address: string; topics: readonly string[]; data: string }) => ({
        address: log.address,
        topics: [...log.topics],
        data: log.data,
      }));
    const expected = {
      routerAddress,
      invoiceBytes32: invoiceId,
      merchantWallet: merchant,
      tokenAddress,
      minTotalUnits: total,
    };
    const matched = findRouterPaymentLog(toRawLogs(payReceipt), expected);
    check(
      matched !== null &&
        matched.totalAmount === total &&
        matched.feeAmount === expectedFee &&
        matched.merchantAmount === total - expectedFee &&
        matched.payer.toLowerCase() === holderAddress.toLowerCase(),
      "the server's verifier accepts the payment, with the right payer and amounts"
    );
    check(
      findRouterPaymentLog(toRawLogs(griefReceipt), expected) === null,
      "the server ignores the stranger's call that reused the invoice id"
    );
    check(
      findRouterPaymentLog(toRawLogs(payReceipt), { ...expected, minTotalUnits: total + 1n }) === null,
      "the server does not accept it for a larger invoice"
    );
    check(
      findRouterPaymentLog(toRawLogs(payReceipt), { ...expected, merchantWallet: holderAddress }) === null,
      "the server does not accept it for another merchant"
    );

    await (await token.approve(routerAddress, 0n)).wait();
    await (await token.approve(routerAddress, total)).wait();
    await expectRevert(
      () => router.connect(holder).processPayment.staticCall(invoiceId, merchant, tokenAddress, total),
      "the same payment cannot be routed twice"
    );
    await (await token.approve(routerAddress, 0n)).wait();

    // Tokens sent to the router by mistake can be returned by the owner only.
    await (await token.transfer(routerAddress, stray)).wait();
    await expectRevert(
      () => router.connect(holder).rescueTokens.staticCall(tokenAddress, holderAddress, stray),
      "a stranger cannot take stray tokens"
    );
    await (await router.connect(owner).rescueTokens(tokenAddress, holderAddress, stray)).wait();
    check((await reader.balanceOf(routerAddress)) === 0n, "owner returned the stray tokens");
  }
  console.log(`[${net}] ALL CHECKS PASSED`);
}

main().catch((error) => {
  console.error(String(error instanceof Error ? error.message : error).slice(0, 400));
  process.exitCode = 1;
});
