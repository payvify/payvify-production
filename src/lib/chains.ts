import { createPublicClient, http, isAddress, type Address } from "viem";
import { isNativeEvmAsset } from "./chain-constants";
import {
  SUPPORTED_EVM_NETWORKS,
  isEvmNetwork,
  type EvmNetworkKey,
  type NetworkKey,
} from "./chain-constants";
import { getRuntimeConfig } from "./runtime-config";
import { withRpcFailover } from "./rpc-manager";
import { isLogRangeRefusal, scanInWindows } from "./log-scan";
import {
  ERC20_TRANSFER_EVENT,
  PAYMENT_ROUTED_EVENT,
  findDirectTransferLog,
  findRouterPaymentLog,
  isMinedAtOrAfterInvoiceCreation,
  isRouterPaymentLeg,
  isTransferFromRouter,
  normalizeRouterAddresses,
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
  /**
   * True when the submitted transaction was mined but reverted. It can never
   * become a payment, so the caller can drop it and let the payer try again.
   */
  submittedTxFailed?: boolean;
  /**
   * True when the submitted transaction was mined successfully but does not
   * pay this invoice (another recipient, token or amount, or mined before the
   * invoice existed). It never will, so the caller can drop it as well.
   */
  submittedTxMismatch?: boolean;
}

/** A transaction whose logs satisfy the invoice, before the one-invoice-per-transaction check. */
interface EvmPaymentCandidate {
  txHash: string;
  payerWallet?: string;
  confirmations: number;
}

const MAX_LOG_SCAN_CANDIDATES = 25;

/**
 * Inspects live EVM on-chain state via Payvify's Multi-RPC Failover Pool for an active EVM invoice.
 *
 * `isTxHashAvailable` lets the caller exclude transactions that already settled a
 * different invoice. It runs after the RPC work so database latency never counts
 * against an RPC endpoint's timeout, and lets the scan move on to the next
 * matching transfer instead of stopping at one that is already spent.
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
  isTxHashAvailable?: (txHash: string) => Promise<boolean>;
  /**
   * Set to false to check the submitted transaction only and skip the
   * amount-based log scan. Used for invoices past their payment window, where
   * another invoice may already be using the same amount.
   */
  scanLogs?: boolean;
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

  const useRouter =
    params.settlementMode === "router_split" &&
    Boolean(params.routerAddress) &&
    isAddress(params.routerAddress as string);

  // The platform's router on this network (and the one stored on the invoice,
  // in case it was replaced since): the transfers of a payment it routes are
  // never taken for a direct payment of the same amount.
  const routerAddresses = normalizeRouterAddresses([
    runtime.routers[evmNetwork as keyof typeof runtime.routers],
    params.routerAddress,
  ]);

  const scanLogs = params.scanLogs !== false;
  const nativeAsset = isNativeEvmAsset(params.tokenAddress);
  let submittedTxFailed = false;
  let submittedTxMismatch = false;

  const collectCandidates = async (
    submittedTxHash: string | null
  ): Promise<EvmPaymentCandidate[]> =>
    withRpcFailover(evmNetwork, async (client) => {
      const latestBlock = await client.getBlockNumber();
      const expectedBigInt = BigInt(params.expectedUnits);

      // Path A: Direct transaction receipt inspection when txHash was submitted by client wallet
      if (submittedTxHash && /^0x[0-9a-fA-F]{64}$/.test(submittedTxHash)) {
        try {
          const receipt = await client.getTransactionReceipt({
            hash: submittedTxHash as `0x${string}`,
          });

          if (receipt && receipt.status === "reverted") {
            submittedTxFailed = true;
          }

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

            if (nativeAsset) {
              // A native coin: the transaction itself must pay the merchant at
              // least the amount due. A transfer made through a contract (an
              // internal transfer) does not name the merchant here and is not
              // accepted automatically.
              const tx = await client.getTransaction({
                hash: submittedTxHash as `0x${string}`,
              });
              if (
                tx.to &&
                tx.to.toLowerCase() === params.merchantWallet.toLowerCase() &&
                tx.value >= expectedBigInt
              ) {
                return [
                  {
                    txHash: receipt.transactionHash,
                    payerWallet: tx.from,
                    confirmations,
                  },
                ];
              }
            } else if (useRouter) {
              // The router lets anyone emit an event for any invoice id, so the
              // event must also name this merchant, this token and the full amount.
              const routed = findRouterPaymentLog(receipt.logs, {
                routerAddress: params.routerAddress as string,
                invoiceBytes32: params.invoiceBytes32,
                merchantWallet: params.merchantWallet,
                tokenAddress: params.tokenAddress,
                minTotalUnits: expectedBigInt,
              });
              if (routed) {
                return [
                  {
                    txHash: receipt.transactionHash,
                    payerWallet: routed.payer,
                    confirmations,
                  },
                ];
              }
            } else {
              // Only a real ERC-20 Transfer counts; an Approval naming the merchant
              // has the same topic layout and moves no funds.
              const transfer = findDirectTransferLog(receipt.logs, {
                tokenAddress: params.tokenAddress,
                merchantWallet: params.merchantWallet,
                exactUnits: expectedBigInt,
                routerAddresses,
              });
              if (transfer) {
                return [
                  {
                    txHash: receipt.transactionHash,
                    payerWallet: transfer.from,
                    confirmations,
                  },
                ];
              }
            }
            // Mined and final, but it does not pay this invoice.
            submittedTxMismatch = true;
          } else if (receipt && receipt.status === "success") {
            // Mined before the invoice existed: it cannot be its payment.
            submittedTxMismatch = true;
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

      // A native coin transfer emits no log to scan for: only its hash finds it.
      if (!scanLogs || nativeAsset) {
        return [];
      }

      // Path B: Recent block range event log scan (covers QR code mobile wallet transfers)
      const lookback = 900n;
      const defaultFrom = latestBlock > lookback ? latestBlock - lookback : 0n;
      const fromBlock = params.createdBlock
        ? BigInt(params.createdBlock) > defaultFrom
          ? BigInt(params.createdBlock)
          : defaultFrom
        : defaultFrom;

      const found: EvmPaymentCandidate[] = [];

      // The range is scanned in windows: providers cap how many blocks one log
      // query may cover, and a single query for the whole range is refused.
      if (useRouter) {
        const logs = await scanInWindows(fromBlock, latestBlock, (window) =>
          client.getLogs({
            address: params.routerAddress as Address,
            event: PAYMENT_ROUTED_EVENT,
            args: {
              invoiceId: params.invoiceBytes32 as `0x${string}`,
              merchant: params.merchantWallet as Address,
            },
            fromBlock: window.fromBlock,
            toBlock: window.toBlock,
          })
        );

        const merchantLower = params.merchantWallet.toLowerCase();
        const tokenLower = params.tokenAddress.toLowerCase();
        for (const log of logs) {
          const totalAmt = log.args.totalAmount ?? 0n;
          const tokenAddr = (log.args.token ?? "").toLowerCase();
          const merchantAddr = (log.args.merchant ?? "").toLowerCase();
          if (
            merchantAddr === merchantLower &&
            totalAmt >= expectedBigInt &&
            tokenAddr === tokenLower &&
            log.transactionHash
          ) {
            found.push({
              txHash: log.transactionHash,
              payerWallet: log.args.payer,
              confirmations: log.blockNumber
                ? Number(latestBlock - log.blockNumber + 1n)
                : 1,
            });
            if (found.length >= MAX_LOG_SCAN_CANDIDATES) break;
          }
        }
      } else {
        const logs = await scanInWindows(fromBlock, latestBlock, (window) =>
          client.getLogs({
            address: params.tokenAddress as Address,
            event: ERC20_TRANSFER_EVENT,
            args: {
              to: params.merchantWallet as Address,
            },
            fromBlock: window.fromBlock,
            toBlock: window.toBlock,
          })
        );

        for (const log of logs) {
          const value = log.args.value ?? 0n;
          if (value !== expectedBigInt || !log.transactionHash) continue;
          const from = log.args.from ?? "";
          if (isTransferFromRouter(from, routerAddresses)) continue;
          if (routerAddresses.length > 0) {
            // A router payment's merchant share or fee can have exactly this
            // amount; its own transaction tells (the PaymentRouted event).
            let sameTx: Awaited<ReturnType<typeof client.getTransactionReceipt>>;
            try {
              sameTx = await client.getTransactionReceipt({
                hash: log.transactionHash,
              });
            } catch (receiptErr) {
              // A node behind the one that served the logs may not have the
              // receipt yet: not accepted now, looked at again next time.
              const errName = receiptErr instanceof Error ? receiptErr.name : "";
              const errText = receiptErr instanceof Error ? receiptErr.message : String(receiptErr);
              if (
                errName === "TransactionReceiptNotFoundError" ||
                /could not be found|not found/i.test(errText)
              ) {
                continue;
              }
              throw receiptErr;
            }
            if (
              isRouterPaymentLeg(
                sameTx.logs,
                {
                  tokenAddress: params.tokenAddress,
                  from,
                  to: log.args.to ?? params.merchantWallet,
                  value,
                },
                routerAddresses
              )
            ) {
              continue;
            }
          }
          found.push({
            txHash: log.transactionHash,
            payerWallet: log.args.from,
            confirmations: log.blockNumber
              ? Number(latestBlock - log.blockNumber + 1n)
              : 1,
          });
          if (found.length >= MAX_LOG_SCAN_CANDIDATES) break;
        }
      }

      return found;
    }, {
      // A provider refusing a log query on its plan still serves receipts and
      // blocks; it must not be put on cooldown for that.
      shouldPenalize: (err) => !isLogRangeRefusal(err),
    });

  const firstAvailable = async (
    candidates: EvmPaymentCandidate[]
  ): Promise<EvmPaymentCandidate | null> => {
    for (const candidate of candidates) {
      if (
        !params.isTxHashAvailable ||
        (await params.isTxHashAvailable(candidate.txHash))
      ) {
        return candidate;
      }
    }
    return null;
  };

  try {
    const submitted = params.submittedTxHash?.trim() || null;
    let candidates = await collectCandidates(submitted);
    let chosen = await firstAvailable(candidates);

    // The submitted hash matched but already settled another invoice: look for a
    // different transfer instead of giving up on the first one found.
    if (!chosen && submitted && candidates.length > 0 && scanLogs) {
      candidates = await collectCandidates(null);
      chosen = await firstAvailable(candidates);
    }

    if (!chosen) {
      return { matched: false, status: "pending", submittedTxFailed, submittedTxMismatch };
    }

    return {
      matched: true,
      status: chosen.confirmations >= minConfirmations ? "paid" : "confirming",
      txHash: chosen.txHash,
      payerWallet: chosen.payerWallet,
      confirmations: chosen.confirmations,
    };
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
