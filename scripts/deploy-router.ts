import { ethers, network } from "hardhat";

interface NetworkTokenConfig {
  label: string;
  usdc: string;
  usdt: string;
  treasuryEnvKey: string;
}

const NETWORK_TOKENS: Record<string, NetworkTokenConfig> = {
  base: {
    label: "Base Mainnet",
    usdc: "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    usdt: "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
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

async function main(): Promise<void> {
  const netName = network.name;
  const config = NETWORK_TOKENS[netName] || NETWORK_TOKENS.base_sepolia;

  const [deployer] = await ethers.getSigners();
  if (!deployer) {
    throw new Error(
      "No deployer account configured. Set DEPLOYER_PRIVATE_KEY in .env.local before deploying to a live network."
    );
  }

  if (
    netName !== "hardhat" &&
    deployer.address.toLowerCase() !== EXPECTED_DEPLOYER_ADDRESS.toLowerCase()
  ) {
    throw new Error(
      `Deployer address mismatch: derived ${deployer.address}, expected ${EXPECTED_DEPLOYER_ADDRESS}.`
    );
  }

  const treasuryFromEnv = (process.env[config.treasuryEnvKey] || "").trim();
  const isEnvValidNonPlaceholder =
    Boolean(treasuryFromEnv) &&
    ethers.isAddress(treasuryFromEnv) &&
    treasuryFromEnv.toLowerCase() !== SEED_PLACEHOLDER_TREASURY.toLowerCase();

  const treasuryWallet = ethers.getAddress(
    isEnvValidNonPlaceholder ? treasuryFromEnv : PRODUCTION_EVM_TREASURY
  );

  const uniqueTokens = Array.from(new Set([config.usdc, config.usdt]));

  console.log("==========================================================");
  console.log(`PayvifyRouter Deployment & Gas Estimation`);
  console.log(`Target Network    : ${config.label} (${netName})`);
  console.log(`Deployer Address  : ${deployer.address}`);
  console.log(`Treasury Wallet   : ${treasuryWallet}`);
  console.log(`Whitelisted Tokens: ${uniqueTokens.join(", ")}`);
  console.log("==========================================================");

  const balance = await ethers.provider.getBalance(deployer.address);
  console.log(`Deployer Balance  : ${ethers.formatEther(balance)} native gas token`);

  const RouterFactory = await ethers.getContractFactory("PayvifyRouter");
  const deployTx = await RouterFactory.getDeployTransaction(treasuryWallet, uniqueTokens);
  const estimatedGas = await ethers.provider.estimateGas(deployTx);
  const feeData = await ethers.provider.getFeeData();
  const gasPrice = feeData.gasPrice ?? ethers.parseUnits("0.05", "gwei");
  const estimatedCostWei = estimatedGas * gasPrice;

  console.log(`Estimated Gas     : ${estimatedGas.toString()} units`);
  console.log(`Estimated Cost    : ${ethers.formatEther(estimatedCostWei)} native token`);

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
  await deploymentTx.wait(2);

  const deployedAddress = await router.getAddress();
  const code = await ethers.provider.getCode(deployedAddress);
  if (!code || code === "0x") {
    throw new Error(`Verification failed: empty bytecode at ${deployedAddress}`);
  }
  const onChainTreasury = await router.treasuryWallet();
  const onChainOwner = await router.owner();
  const currentFeeBps = await router.feeBps();
  const maxFeeBps = await router.MAX_FEE_BPS();

  if (onChainTreasury.toLowerCase() !== treasuryWallet.toLowerCase()) {
    throw new Error(`On-chain treasury mismatch: ${onChainTreasury}`);
  }
  if (onChainOwner.toLowerCase() !== deployer.address.toLowerCase()) {
    throw new Error(`On-chain owner mismatch: ${onChainOwner}`);
  }

  console.log("----------------------------------------------------------");
  console.log(`PayvifyRouter Deployed & Verified (2+ Confirmations)!`);
  console.log(`Contract Address  : ${deployedAddress}`);
  console.log(`Transaction Hash  : ${deploymentTx.hash}`);
  console.log(`Verified Treasury : ${onChainTreasury}`);
  console.log(`Verified Owner    : ${onChainOwner}`);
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
