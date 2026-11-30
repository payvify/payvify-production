/**
 * Adds a token to (or removes it from) a PayvifyRouter's whitelist. Only the
 * contract owner can do this, so it is signed with DEPLOYER_PRIVATE_KEY.
 *
 *   ROUTER_ADDRESS=0x… TOKEN_ADDRESS=0x… DRY_RUN=1 npx hardhat run scripts/whitelist-token.ts --network base
 *
 * DRY_RUN=1 prints the current state, the gas estimate and the cost, and stops:
 * nothing is signed and nothing is sent. ALLOW=false removes the token.
 */
import { ethers, network } from "hardhat";

const EXPECTED_DEPLOYER_ADDRESS = "0xF07181Fb61c6a6f94e2e36Cd233E8334547CaB57";
const OP_STACK_GAS_ORACLE = "0x420000000000000000000000000000000000000F";
const OP_STACK_NETWORKS = new Set(["base", "base_sepolia"]);

async function main(): Promise<void> {
  const dryRun = /^(1|true|yes)$/i.test((process.env.DRY_RUN || "").trim());
  const allow = !/^(0|false|no)$/i.test((process.env.ALLOW || "true").trim());
  const routerAddress = (process.env.ROUTER_ADDRESS || "").trim();
  const tokenAddress = (process.env.TOKEN_ADDRESS || "").trim();
  if (!ethers.isAddress(routerAddress) || !ethers.isAddress(tokenAddress)) {
    throw new Error("Set ROUTER_ADDRESS and TOKEN_ADDRESS to valid 0x addresses.");
  }

  const [signer] = await ethers.getSigners();
  if (!signer && !dryRun) {
    throw new Error("No signer: set DEPLOYER_PRIVATE_KEY in .env.local.");
  }
  if (
    signer &&
    network.name !== "hardhat" &&
    signer.address.toLowerCase() !== EXPECTED_DEPLOYER_ADDRESS.toLowerCase()
  ) {
    throw new Error(`Signer ${signer.address} is not the expected owner wallet ${EXPECTED_DEPLOYER_ADDRESS}.`);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const router: any = await ethers.getContractAt("PayvifyRouter", routerAddress);
  const token = new ethers.Contract(
    tokenAddress,
    ["function symbol() view returns (string)", "function decimals() view returns (uint8)", "function name() view returns (string)"],
    ethers.provider
  );
  const [version, owner, symbol, decimals, name, current] = await Promise.all([
    router.VERSION(),
    router.owner(),
    token.symbol(),
    token.decimals(),
    token.name(),
    router.whitelistedTokens(tokenAddress),
  ]);
  const from = signer ? signer.address : EXPECTED_DEPLOYER_ADDRESS;

  console.log("==========================================================");
  console.log(dryRun ? "Router whitelist change — ESTIMATE ONLY (nothing is signed or sent)" : "Router whitelist change");
  console.log(`Network           : ${network.name}`);
  console.log(`Router            : ${routerAddress} (v${version})`);
  console.log(`Router owner      : ${owner}`);
  console.log(`Token             : ${tokenAddress} — ${name} (${symbol}), ${decimals} decimals`);
  console.log(`Currently listed  : ${current}`);
  console.log(`Change            : ${allow ? "list" : "unlist"} it`);
  console.log("==========================================================");

  if (owner.toLowerCase() !== from.toLowerCase()) {
    throw new Error(`The sender ${from} is not the router owner ${owner}.`);
  }
  if (current === allow) {
    console.log(`Nothing to do: the token is already ${allow ? "listed" : "not listed"}.`);
    return;
  }

  const data = router.interface.encodeFunctionData("setTokenWhitelist", [tokenAddress, allow]);
  const gas = await ethers.provider.estimateGas({ from, to: routerAddress, data });
  const feeData = await ethers.provider.getFeeData();
  const gasPrice = feeData.gasPrice ?? ethers.parseUnits("0.05", "gwei");
  const ceiling = feeData.maxFeePerGas && feeData.maxFeePerGas > gasPrice ? feeData.maxFeePerGas : gasPrice;
  let l1Fee = 0n;
  if (OP_STACK_NETWORKS.has(network.name)) {
    try {
      const oracle = new ethers.Contract(OP_STACK_GAS_ORACLE, ["function getL1Fee(bytes) view returns (uint256)"], ethers.provider);
      l1Fee = BigInt(await oracle.getL1Fee(data));
    } catch {
      // The L1 data fee for so small a transaction is negligible.
    }
  }
  const balance = await ethers.provider.getBalance(from);
  console.log(`Estimated gas     : ${gas} units at ${ethers.formatUnits(gasPrice, "gwei")} gwei`);
  console.log(`Estimated cost    : ${ethers.formatEther(gas * gasPrice + l1Fee)} native token`);
  console.log(`Cost ceiling      : ${ethers.formatEther(gas * ceiling + l1Fee)} native token`);
  console.log(`Owner balance     : ${ethers.formatEther(balance)} native token (${balance >= gas * ceiling + l1Fee ? "enough" : "NOT enough"})`);

  if (dryRun) {
    console.log("----------------------------------------------------------");
    console.log("Estimate only. Nothing was signed or sent.");
    return;
  }

  const tx = await router.connect(signer).setTokenWhitelist(tokenAddress, allow);
  console.log(`Broadcast tx hash : ${tx.hash}`);
  await tx.wait(network.name === "hardhat" ? 1 : 2);
  const after = await router.whitelistedTokens(tokenAddress);
  if (after !== allow) {
    throw new Error(`The whitelist did not change: the token is ${after ? "listed" : "not listed"}.`);
  }
  console.log("----------------------------------------------------------");
  console.log(`Done: ${symbol} is now ${allow ? "listed" : "not listed"} on the router.`);
}

main().catch((error) => {
  console.error("Whitelist change failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
