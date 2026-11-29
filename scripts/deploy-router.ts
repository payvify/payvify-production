import { ethers, network } from "hardhat";

interface NetworkTokenConfig {
  label: string;
  usdc: string;
  usdt: string;
  /** Other tokens the router should list from the start. */
  extra?: string[];
  treasuryEnvKey: string;
}

const NETWORK_TOKENS: Record<string, NetworkTokenConfig> = {
  base: {
    label: "Base Mainnet",
    usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    usdt: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
    // EURC, issued by Circle on Base.
    extra: ["0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42"],
    treasuryEnvKey: "TREASURY_WALLET_BASE",
  },
  polygon: {
    label: "Polygon Mainnet",
    usdc: "0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359",
    usdt: "0xc2132D05D31c914a87C6611C10748AEb04B58e8F",
    treasuryEnvKey: "TREASURY_WALLET_POLYGON",
  },
  arbitrum: {
    label: "Arbitrum One",
    usdc: "0xaf88d065e77c8cC2239327C5EDb3A432268e5831",
    usdt: "0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9",
    treasuryEnvKey: "TREASURY_WALLET_ARBITRUM",
  },
  bsc: {
    label: "BNB Smart Chain (BSC)",
    usdc: "0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d",
    usdt: "0x55d398326f99059fF775485246999027B3197955",
    treasuryEnvKey: "TREASURY_WALLET_BSC",
  },
  base_sepolia: {
    label: "Base Sepolia Testnet",
    usdc: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    usdt: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
    treasuryEnvKey: "TREASURY_WALLET_BASE_SEPOLIA",
  },
  hardhat: {
    label: "Hardhat Local EVM",
    usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    usdt: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
    treasuryEnvKey: "TREASURY_WALLET_BASE_SEPOLIA",
  },
};

const SEED_PLACEHOLDER_TREASURY = "0x71C7656EC7ab88b098defB751B7401B5f6d8976F";
const PRODUCTION_EVM_TREASURY = "0x57e21b318a999FD055Fd7419187F6420cf291b6B";
const EXPECTED_DEPLOYER_ADDRESS = "0xF07181Fb61c6a6f94e2e36Cd233E8334547CaB57";

/**
 * DRY_RUN=1 prints the gas estimate, the cost and the deployer balance and
 * stops there: nothing is signed and nothing is sent. It works without
 * DEPLOYER_PRIVATE_KEY, using the expected deployer address for the estimate.
 */
const DRY_RUN = /^(1|true|yes)$/i.test((process.env.DRY_RUN || "").trim());

/** OP-stack chains charge an extra L1 data fee that the L2 gas estimate leaves out. */
const OP_STACK_GAS_ORACLE = "0x420000000000000000000000000000000000000F";
const OP_STACK_NETWORKS = new Set(["base", "base_sepolia"]);

async function main(): Promise<void> {
  const netName = network.name;
  const config = NETWORK_TOKENS[netName] || NETWORK_TOKENS.base_sepolia;

  const [signer] = await ethers.getSigners();
  if (!signer && !DRY_RUN) {
    throw new Error(
      "No deployer account configured. Set DEPLOYER_PRIVATE_KEY in .env.local before deploying to a live network."
    );
  }

  if (
    signer &&
    netName !== "hardhat" &&
    signer.address.toLowerCase() !== EXPECTED_DEPLOYER_ADDRESS.toLowerCase()
  ) {
    throw new Error(
      `Deployer address mismatch: derived ${signer.address}, expected ${EXPECTED_DEPLOYER_ADDRESS}.`
    );
  }
  const deployer = { address: signer ? signer.address : EXPECTED_DEPLOYER_ADDRESS };

  const treasuryFromEnv = (process.env[config.treasuryEnvKey] || "").trim();
  const isEnvValidNonPlaceholder =
    Boolean(treasuryFromEnv) &&
    ethers.isAddress(treasuryFromEnv) &&
    treasuryFromEnv.toLowerCase() !== SEED_PLACEHOLDER_TREASURY.toLowerCase();

  const treasuryWallet = ethers.getAddress(
    isEnvValidNonPlaceholder ? treasuryFromEnv : PRODUCTION_EVM_TREASURY
  );

  const uniqueTokens = Array.from(
    new Set([config.usdc, config.usdt, ...(config.extra ?? [])])
  );

  console.log("==========================================================");
  console.log(
    DRY_RUN
      ? "PayvifyRouter v2 — ESTIMATE ONLY (nothing is signed or sent)"
      : "PayvifyRouter v2 — Deployment"
  );
  console.log(`Target Network    : ${config.label} (${netName})`);
  console.log(`Deployer Address  : ${deployer.address}`);
  console.log(`Treasury Wallet   : ${treasuryWallet}`);
  console.log(`Whitelisted Tokens: ${uniqueTokens.join(", ")}`);
  console.log("==========================================================");

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Deployer Balance  : ${ethers.formatEther(balance)} native gas token`);

  const RouterFactory = await ethers.getContractFactory("PayvifyRouter");
  const deployTx = await RouterFactory.getDeployTransaction(treasuryWallet, uniqueTokens);
  const estimatedGas = await ethers.provider.estimateGas({
    ...deployTx,
    from: deployer.address,
  });
  const feeData = await ethers.provider.getFeeData();
  const gasPrice = feeData.gasPrice ?? ethers.parseUnits("0.05", "gwei");
  // What the wallet must be able to cover: the fee cap ethers will sign with.
  const ceilingPrice =
    feeData.maxFeePerGas && feeData.maxFeePerGas > gasPrice
      ? feeData.maxFeePerGas
      : gasPrice;

  let l1DataFeeWei = 0n;
  if (OP_STACK_NETWORKS.has(netName)) {
    try {
      const oracle = new ethers.Contract(
        OP_STACK_GAS_ORACLE,
        ["function getL1Fee(bytes) view returns (uint256)"],
        ethers.provider
      );
      l1DataFeeWei = BigInt(await oracle.getL1Fee(deployTx.data));
    } catch {
      console.log("L1 data fee       : could not be read (usually well under 0.0001 ETH)");
    }
  }

  const estimatedCostWei = estimatedGas * gasPrice + l1DataFeeWei;
  const ceilingCostWei = estimatedGas * ceilingPrice + l1DataFeeWei;

  console.log(`Estimated Gas     : ${estimatedGas.toString()} units`);
  console.log(`Gas Price Now     : ${ethers.formatUnits(gasPrice, "gwei")} gwei`);
  if (l1DataFeeWei > 0n) {
    console.log(`L1 Data Fee       : ${ethers.formatEther(l1DataFeeWei)} native token`);
  }
  console.log(`Estimated Cost    : ${ethers.formatEther(estimatedCostWei)} native token`);
  console.log(`Cost Ceiling      : ${ethers.formatEther(ceilingCostWei)} native token`);
  console.log(
    `Balance Covers It : ${balance >= ceilingCostWei ? "yes" : balance >= estimatedCostWei ? "only at the current price" : "NO"}`
  );

  if (DRY_RUN) {
    console.log("----------------------------------------------------------");
    console.log("Estimate only. Nothing was signed or sent.");
    return;
  }

  if (balance < estimatedCostWei) {
    throw new Error(
      `Insufficient gas balance on ${config.label}: have ${ethers.formatEther(balance)}, need >= ${ethers.formatEther(estimatedCostWei)}.`
    );
  }

  const router = await RouterFactory.deploy(treasuryWallet, uniqueTokens);
  const deploymentTx = router.deploymentTransaction();
  if (!deploymentTx) {
    throw new Error("Deployment transaction missing.");
  }
  console.log(`Broadcast Tx Hash : ${deploymentTx.hash}`);
  // The in-memory test network mines one block per transaction.
  await deploymentTx.wait(netName === "hardhat" ? 1 : 2);

  const deployedAddress = await router.getAddress();
  const code = await ethers.provider.getCode(deployedAddress);
  if (!code || code === "0x") {
    throw new Error(`Verification failed: empty bytecode at ${deployedAddress}`);
  }
  const onChainTreasury = await router.treasuryWallet();
  const onChainOwner = await router.owner();
  const currentFeeBps = await router.feeBps();
  const maxFeeBps = await router.MAX_FEE_BPS();
  const version = await router.VERSION();
  for (const token of uniqueTokens) {
    if (!(await router.whitelistedTokens(token))) {
      throw new Error(`Token ${token} is not whitelisted on the deployed router.`);
    }
  }
  if (version !== "2") {
    throw new Error(`Unexpected contract version: ${version}`);
  }

  if (onChainTreasury.toLowerCase() !== treasuryWallet.toLowerCase()) {
    throw new Error(`On-chain treasury mismatch: ${onChainTreasury}`);
  }
  if (onChainOwner.toLowerCase() !== deployer.address.toLowerCase()) {
    throw new Error(`On-chain owner mismatch: ${onChainOwner}`);
  }

  console.log("----------------------------------------------------------");
  console.log(`PayvifyRouter deployed and checked on-chain`);
  console.log(`Contract Address  : ${deployedAddress}`);
  console.log(`Transaction Hash  : ${deploymentTx.hash}`);
  console.log(`Verified Treasury : ${onChainTreasury}`);
  console.log(`Verified Owner    : ${onChainOwner}`);
  console.log(`Contract Version  : v${version}`);
  console.log(`Active Fee        : ${currentFeeBps.toString()} bps (${Number(currentFeeBps) / 100}%)`);
  console.log(`Hardcoded Max Cap : ${maxFeeBps.toString()} bps (${Number(maxFeeBps) / 100}%)`);
  console.log("----------------------------------------------------------");
  console.log(
    `Next Step: Save ${deployedAddress} in https://payvify.io/admin?tab=wallets under "${config.label} — Router Contract".`
  );
}

main().catch((error) => {
  console.error("Deployment failed:", error);
  process.exitCode = 1;
});
