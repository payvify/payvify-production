import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-ethers";
import * as dotenv from "dotenv";

dotenv.config({ path: ".env.local" });
dotenv.config();

const DEPLOYER_PRIVATE_KEY =
  process.env.DEPLOYER_PRIVATE_KEY && process.env.DEPLOYER_PRIVATE_KEY.length >= 64
    ? [process.env.DEPLOYER_PRIVATE_KEY.startsWith("0x") ? process.env.DEPLOYER_PRIVATE_KEY : `0x${process.env.DEPLOYER_PRIVATE_KEY}`]
    : [];

const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.20",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
      viaIR: false,
    },
  },
  paths: {
    sources: "./contracts",
    tests: "./test",
    cache: "./cache",
    artifacts: "./artifacts",
  },
  networks: {
    hardhat: {
      chainId: 31337,
      // FORK_URL runs the in-memory network as a copy of a live chain, so the
      // contract can be exercised against the real token contracts for free.
      ...(process.env.FORK_URL
        ? { forking: { url: process.env.FORK_URL } }
        : {}),
    },
    base: {
      url: process.env.RPC_BASE_MAINNET || "https://mainnet.base.org",
      chainId: 8453,
      accounts: DEPLOYER_PRIVATE_KEY,
    },
    polygon: {
      url:
        process.env.RPC_POLYGON_MAINNET ||
        "https://polygon-bor-rpc.publicnode.com",
      chainId: 137,
      accounts: DEPLOYER_PRIVATE_KEY,
    },
    arbitrum: {
      url: process.env.RPC_ARBITRUM_MAINNET || "https://arb1.arbitrum.io/rpc",
      chainId: 42161,
      accounts: DEPLOYER_PRIVATE_KEY,
    },
    bsc: {
      url: process.env.RPC_BSC_MAINNET || "https://bsc-dataseed.binance.org",
      chainId: 56,
      accounts: DEPLOYER_PRIVATE_KEY,
    },
    base_sepolia: {
      url: process.env.RPC_BASE_SEPOLIA || "https://sepolia.base.org",
      chainId: 84532,
      accounts: DEPLOYER_PRIVATE_KEY,
    },
  },
};

export default config;
