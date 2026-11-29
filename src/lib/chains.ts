import { createPublicClient, http, isAddress, type Address } from "viem";
import {
  SUPPORTED_EVM_NETWORKS,
  isEvmNetwork,
  type EvmNetworkKey,
  type NetworkKey,
} from "./chain-constants";
import { getRuntimeConfig } from "./runtime-config";
import { withRpcFailover } from "./rpc-manager";
import {
  ERC20_TRANSFER_EVENT,
  PAYMENT_ROUTED_EVENT,
  findDirectTransferLog,
  findRouterPaymentLog,
  isMinedAtOrAfterInvoiceCreation,
} from "./evm-payment-logs";

export * from "./chain-constants";

export function getViemClient(networkKey: EvmNetworkKey) {
  const net = SUPPORTED_EVM_NETWORKS[networkKey];
  return createPublicClient({
    chain: net.viemChain,
    transport: http(net.rpcUrl, {
      timeout: 6000,
      retryCount: 1,
    }),
  });
}

export interface OnChainVerificationResult {
  matched: boolean;
  status: "pending" | "confirming" | "paid";
  txHash?: string;
  payerWallet?: string;
  confirmations?: number;
}

/**
 * Inspects live EVM on-chain state via Payvify's Multi-RPC Failover Pool for an active EVM invoice.
 */
export async function verifyInvoiceOnChain(params: {
  network: NetworkKey;
  settlementMode: "router_split" | "direct_p2p";
  tokenAddress: string;
  merchantWallet: string;
  routerAddress?: string | null;
  invoiceBytes32: string;
  expectedUnits: string;
  submittedTxHash?: string | null;
  createdBlock?: string | null;
}): Promise<OnChainVerificationResult> {
  if (!isEvmNetwork(params.network)) {
    return { matched: false, status: "pending" };
  }

  const evmNetwork = params.network;
  const netConfig = SUPPORTED_EVM_NETWORKS[evmNetwork];
  if (!netConfig) {
    return { matched: false, status: "pending" };
  }

  const runtime = await getRuntimeConfig();
  const minConfirmations =
    runtime.confirmationsRequired[evmNetwork] ?? netConfig.confirmationsRequired;

  try {
    return await withRpcFailover(evmNetwork, async (client) => {
      const latestBlock = await client.getBlockNumber();
      const expectedBigInt = BigInt(params.expectedUnits);

      // Path A: Direct transaction receipt inspection when txHash was submitted by client wallet
      if (
        params.submittedTxHash &&
        /^0x[0-9a-fA-F]{64}$/.test(params.submittedTxHash)
      ) {
        try {
          const receipt = await client.getTransactionReceipt({
            hash: params.submittedTxHash as `0x${string}`,
          });

          if (
            receipt &&
            receipt.status === "success" &&
            isMinedAtOrAfterInvoiceCreation(
              receipt.blockNumber,
              params.createdBlock
            )
          ) {
            const confirmations = Number(
              latestBlock >= receipt.blockNumber
                ? latestBlock - receipt.blockNumber + 1n
                : 1n
            );

            if (
              params.settlementMode === "router_split" &&
              params.routerAddress &&
              isAddress(params.routerAddress)
            ) {
              // The router lets anyone emit an event for any invoice id, so the
              // event must also name this merchant, this token and the full amount.
              const routed = findRouterPaymentLog(receipt.logs, {
                routerAddress: params.routerAddress,
                invoiceBytes32: params.invoiceBytes32,
                merchantWallet: params.merchantWallet,
                tokenAddress: params.tokenAddress,
                minTotalUnits: expectedBigInt,
              });
              if (routed) {
                return {
                  matched: true,
                  status:
                    confirmations >= minConfirmations
                      ? "paid"
                      : "confirming",
                  txHash: receipt.transactionHash,
                  payerWallet: routed.payer,
                  confirmations,
                };
              }
            } else {
              // Only a real ERC-20 Transfer counts; an Approval naming the merchant
              // has the same topic layout and moves no funds.
              const transfer = findDirectTransferLog(receipt.logs, {
                tokenAddress: params.tokenAddress,
                merchantWallet: params.merchantWallet,
                exactUnits: expectedBigInt,
              });
              if (transfer) {
                return {
                  matched: true,
                  status:
                    confirmations >= minConfirmations
                      ? "paid"
                      : "confirming",
                  txHash: receipt.transactionHash,
                  payerWallet: transfer.from,
                  confirmations,
                };
              }
            }
          }
        } catch (receiptErr) {
          const errText =
            receiptErr instanceof Error
              ? receiptErr.message
              : String(receiptErr);
          const errName = receiptErr instanceof Error ? receiptErr.name : "";
          const isNotFoundInMempool =
            errName === "TransactionReceiptNotFoundError" ||
            /could not be found|not found/i.test(errText);
          if (!isNotFoundInMempool) {
            throw receiptErr;
          }
        }
      }

      // Path B: Recent block range event log scan (covers QR code mobile wallet transfers)
      const lookback = 900n;
      const defaultFrom = latestBlock > lookback ? latestBlock - lookback : 0n;
      const fromBlock = params.createdBlock
        ? BigInt(params.createdBlock) > defaultFrom
          ? BigInt(params.createdBlock)
          : defaultFrom
        : defaultFrom;

      if (
        params.settlementMode === "router_split" &&
        params.routerAddress &&
        isAddress(params.routerAddress)
      ) {
        const logs = await client.getLogs({
          address: params.routerAddress as Address,
          event: PAYMENT_ROUTED_EVENT,
          args: {
            invoiceId: params.invoiceBytes32 as `0x${string}`,
            merchant: params.merchantWallet as Address,
          },
          fromBlock,
          toBlock: latestBlock,
        });

        const merchantLower = params.merchantWallet.toLowerCase();
        for (const log of logs) {
          const totalAmt = log.args.totalAmount ?? 0n;
          const tokenAddr = (log.args.token ?? "").toLowerCase();
          const merchantAddr = (log.args.merchant ?? "").toLowerCase();
          if (
            merchantAddr === merchantLower &&
            totalAmt >= expectedBigInt &&
            tokenAddr === params.tokenAddress.toLowerCase() &&
            log.transactionHash
          ) {
            const confirmations = log.blockNumber
              ? Number(latestBlock - log.blockNumber + 1n)
              : 1;
            return {
              matched: true,
              status:
                confirmations >= minConfirmations
                  ? "paid"
                  : "confirming",
              txHash: log.transactionHash,
              payerWallet: log.args.payer,
              confirmations,
            };
          }
        }
      } else {
        const logs = await client.getLogs({
          address: params.tokenAddress as Address,
          event: ERC20_TRANSFER_EVENT,
          args: {
            to: params.merchantWallet as Address,
          },
          fromBlock,
          toBlock: latestBlock,
        });

        for (const log of logs) {
          const value = log.args.value ?? 0n;
          if (value === expectedBigInt && log.transactionHash) {
            const confirmations = log.blockNumber
              ? Number(latestBlock - log.blockNumber + 1n)
              : 1;
            return {
              matched: true,
              status:
                confirmations >= minConfirmations
                  ? "paid"
                  : "confirming",
              txHash: log.transactionHash,
              payerWallet: log.args.from,
              confirmations,
            };
          }
        }
      }

      return { matched: false, status: "pending" };
    });
  } catch {
    return { matched: false, status: "pending" };
  }
}

export async function getCurrentBlockNumberSafe(
  network: NetworkKey
): Promise<string | null> {
  if (!isEvmNetwork(network)) {
    return null;
  }
  try {
    const block = await withRpcFailover(network, (client) =>
      client.getBlockNumber()
    );
    return block.toString();
  } catch {
    return null;
  }
}
