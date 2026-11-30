"use client";

import React, { useEffect, useState, useCallback } from "react";
import {
  encodeFunctionData,
  createPublicClient,
  fallback,
  http,
  type Address,
} from "viem";
import QRCode from "qrcode";
import {
  Wallet,
  QrCode,
  Copy,
  Check,
  Clock,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  FlaskConical,
  ArrowRight,
  DollarSign,
} from "lucide-react";
import {
  BITCOIN_DUST_LIMIT_SATS,
  ERC20_ABI,
  PAYVIFY_ROUTER_ABI,
  isEvmNetwork,
  isNativeEvmAsset,
  isValidBitcoinTxid,
  isValidSolanaSignature,
} from "@/lib/chain-constants";
import type { TranslationDictionary } from "@/i18n/en";
import { AdSlotClient } from "./AdSlotClient";
import {
  ManualTransferGate,
  NetworkSafetyWarning,
  PaymentSummaryLine,
} from "./CheckoutSafety";
import { PayvifyLogo } from "./PayvifyLogo";
import { CheckoutBrandMark, type CheckoutBranding } from "./CheckoutBrandHeader";
import { useSettingsText } from "./SettingsTextProvider";

export interface CheckoutInvoiceData {
  invoice_id: string;
  order_id: string;
  description: string | null;
  allow_open_amount: boolean;
  /** True when the customer chose the network and coin (and may still change them). */
  customer_rail?: boolean;
  merchant_name: string;
  status: "pending" | "confirming" | "paid" | "expired";
  base_amount: number;
  pay_amount: string;
  pay_amount_units: string;
  fee_percent: number;
  fee_amount: string;
  merchant_amount: string;
  merchant_amount_units?: string;
  fee_amount_units?: string;
  merchant_pay_amount?: string;
  fee_pay_amount?: string;
  currency: "USDC" | "USDT" | "EURC" | "SOL" | "BTC" | "ETH" | "POL" | "BNB" | "LTC" | "DOGE" | "TRX";
  network:
    | "base"
    | "polygon"
    | "arbitrum"
    | "bsc"
    | "base_sepolia"
    | "solana"
    | "bitcoin"
    | "litecoin"
    | "dogecoin"
    | "tron";
  payment_family?: "evm" | "solana" | "bitcoin" | "tron";
  network_name: string;
  chain_id: number;
  chain_id_hex: string;
  chain_label?: string;
  rpc_url: string;
  /** Public endpoints for this network, in order of preference. */
  rpc_urls?: string[];
  explorer_url: string;
  is_testnet: boolean;
  confirmations_required: number;
  token_address: string;
  token_decimals: number;
  settlement_mode: "router_split" | "direct_p2p";
  merchant_wallet: string;
  treasury_wallet?: string;
  /** Solana Pay markers that tie a payment to this invoice. */
  solana_reference?: string | null;
  payment_memo?: string | null;
  btc_fee_mode?: "atomic_multi_output" | "direct_merchant_verified";
  router_address: string | null;
  invoice_bytes32: string;
  tx_hash: string | null;
  tx_explorer_url: string | null;
  payer_wallet: string | null;
  confirmations: number;
  success_url: string | null;
  paid_at: string | null;
  expires_at: string;
  created_at: string;
}

interface Eip1193Provider {
  request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
}

interface InjectedSolanaProvider {
  isPhantom?: boolean;
  isSolflare?: boolean;
  publicKey?: { toString: () => string; toBase58?: () => string };
  connect: () => Promise<{ publicKey?: { toString: () => string } } | void>;
  signAndSendTransaction: (
    tx: unknown
  ) => Promise<string | { signature: string }>;
}

declare global {
  interface Window {
    ethereum?: Eip1193Provider;
    solana?: InjectedSolanaProvider;
    solflare?: InjectedSolanaProvider;
    phantom?: { solana?: InjectedSolanaProvider };
  }
}

interface CheckoutClientProps {
  initialInvoice: CheckoutInvoiceData;
  dict: TranslationDictionary;
  /** A white-label store's branding, shown instead of Payvify's. */
  branding?: CheckoutBranding | null;
  verifyingAdHtml?: string | null;
  verifyingAdRequiresConsent?: boolean;
}

const SPL_TOKEN_PROGRAM_ID_STR =
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ASSOCIATED_TOKEN_PROGRAM_ID_STR =
  "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const SPL_MEMO_PROGRAM_ID_STR = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";

function encodeU64Le(val: bigint): Uint8Array {
  const buf = new Uint8Array(8);
  let v = val;
  for (let i = 0; i < 8; i++) {
    buf[i] = Number(v & 0xffn);
    v >>= 8n;
  }
  return buf;
}

export function CheckoutClient({
  initialInvoice,
  dict,
  branding = null,
  verifyingAdHtml,
  verifyingAdRequiresConsent = false,
}: CheckoutClientProps) {
  const [invoice, setInvoice] = useState<CheckoutInvoiceData>(initialInvoice);
  // The super admin values (invoice window, smallest invoice) for the text
  // below: the same on the server and in the browser, so hydration matches.
  const settingsText = useSettingsText();
  const isSolana = invoice.network === "solana";
  // Bitcoin, Litecoin and Dogecoin (UTXO) and TRON are paid by sending to the
  // merchant's address from any wallet or exchange: there is no browser-wallet
  // step, and the payment is found by its exact amount or by the transaction
  // id the customer pastes.
  const isUtxo = invoice.network === "bitcoin" || invoice.network === "litecoin" || invoice.network === "dogecoin";
  const isTron = invoice.network === "tron";
  const isDirectAddress = isUtxo || isTron;
  const coinName = invoice.network_name.replace(/ Mainnet$/, "");
  const txIdLabel = isTron ? "transaction ID" : "TXID";
  const isEvmRouterInvoice =
    !isSolana &&
    !isDirectAddress &&
    invoice.settlement_mode === "router_split" &&
    Boolean(invoice.router_address);
  // ETH, POL or BNB: paid straight to the merchant and matched by its hash.
  const isNativeEvmCoin = isNativeEvmAsset(invoice.token_address);
  const [activeTab, setActiveTab] = useState<"wallet" | "qr">(
    ["bitcoin", "litecoin", "dogecoin", "tron"].includes(String(initialInvoice.network))
      ? "qr"
      : initialInvoice.network === "solana" ||
          initialInvoice.settlement_mode === "router_split" ||
          isNativeEvmAsset(initialInvoice.token_address)
        ? "wallet"
        : "qr"
  );
  const [qrDataUrl, setQrDataUrl] = useState<string>("");
  const [copiedField, setCopiedField] = useState<string | null>(null);
  // The full invoice window until the timer below reads expires_at.
  const [remainingSeconds, setRemainingSeconds] = useState<number>(() =>
    Math.max(0, Math.round(settingsText.values.invoiceExpiryMinutes * 60))
  );
  const [walletBusy, setWalletBusy] = useState<boolean>(false);
  const [railChanging, setRailChanging] = useState<boolean>(false);
  const [walletStep, setWalletStep] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string>("");
  const [manualTxInput, setManualTxInput] = useState<string>("");
  const [simulating, setSimulating] = useState<boolean>(false);

  // Open-amount client entry state
  const [openAmountInput, setOpenAmountInput] = useState<string>("50.00");
  const [lockingAmount, setLockingAmount] = useState<boolean>(false);

  // Generate local QR code offline once amount is locked (EIP-681, Solana Pay, or BIP-21)
  useEffect(() => {
    if (invoice.allow_open_amount) {
      setQrDataUrl("");
      return;
    }

    let paymentUri = "";
    if (invoice.network === "solana") {
      const params = new URLSearchParams();
      params.set("amount", invoice.pay_amount);
      if (invoice.currency !== "SOL") {
        params.set("spl-token", invoice.token_address);
      }
      // The reference key lets the server find this payment on-chain without the
      // payer reporting anything; the memo ties it to this invoice only.
      if (invoice.solana_reference) {
        params.set("reference", invoice.solana_reference);
      }
      if (invoice.payment_memo) {
        params.set("memo", invoice.payment_memo);
      }
      params.set("label", invoice.merchant_name);
      params.set("message", `Order ${invoice.order_id}`);
      const solTreasury = (invoice.treasury_wallet || "").trim();
      const solHasFeeSplit =
        Boolean(solTreasury) &&
        solTreasury !== invoice.merchant_wallet &&
        BigInt(invoice.fee_amount_units || "0") > 0n;
      // A plain Solana Pay transfer names one recipient, so it cannot carry the
      // platform fee. When the invoice has one, the QR is a transaction request
      // instead: the wallet asks the server for the transaction, which contains
      // both transfers.
      paymentUri = solHasFeeSplit
        ? `solana:${window.location.origin}/api/solana-pay/${invoice.invoice_id}`
        : `solana:${invoice.merchant_wallet}?${params.toString()}`;
    } else if (invoice.network === "bitcoin" || invoice.network === "litecoin" || invoice.network === "dogecoin") {
      // BIP-21 and the same scheme for Litecoin and Dogecoin (litecoin:, dogecoin:),
      // which their wallets read with the amount in whole coins.
      paymentUri = `${invoice.network}:${invoice.merchant_wallet}?amount=${invoice.pay_amount}&label=${encodeURIComponent(invoice.merchant_name)}`;
    } else if (invoice.network === "tron") {
      // TRON has no payment URI standard: the QR carries the address, and the
      // amount and network are shown beside it.
      paymentUri = invoice.merchant_wallet;
    } else if (isEvmRouterInvoice) {
      // A router invoice settles through approve + processPayment. A QR cannot
      // express that, and a plain token transfer to the router contract would be
      // locked there for good. The QR therefore only opens this checkout page in
      // a mobile wallet's browser, where the wallet flow runs normally.
      paymentUri = window.location.href;
    } else if (isNativeEvmAsset(invoice.token_address)) {
      // EIP-681 native transfer: the value is in the smallest unit (wei).
      paymentUri = `ethereum:${invoice.merchant_wallet}@${invoice.chain_id}?value=${invoice.pay_amount_units}`;
    } else {
      paymentUri = `ethereum:${invoice.token_address}@${invoice.chain_id}/transfer?address=${invoice.merchant_wallet}&uint256=${invoice.pay_amount_units}`;
    }

    // Dark modules on white with a quiet zone: the form every wallet scanner
    // reads. An inverted code (light on dark) is not decoded by all of them.
    QRCode.toDataURL(paymentUri, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: "M",
      color: {
        dark: "#0a0f18",
        light: "#ffffff",
      },
    })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [
    invoice.allow_open_amount,
    invoice.network,
    invoice.currency,
    invoice.token_address,
    invoice.chain_id,
    invoice.merchant_wallet,
    invoice.merchant_name,
    invoice.order_id,
    invoice.router_address,
    invoice.settlement_mode,
    invoice.pay_amount,
    invoice.pay_amount_units,
    invoice.solana_reference,
    invoice.payment_memo,
    isEvmRouterInvoice,
  ]);

  // Countdown timer
  useEffect(() => {
    const updateTimer = () => {
      const diff = Math.max(
        0,
        Math.floor(
          (new Date(invoice.expires_at).getTime() - Date.now()) / 1000
        )
      );
      setRemainingSeconds(diff);
    };
    updateTimer();
    const id = setInterval(updateTimer, 1000);
    return () => clearInterval(id);
  }, [invoice.expires_at]);

  // Live status polling every 3.5s (or 6s for Bitcoin UTXO) while locked and pending/confirming
  const pollInvoice = useCallback(async () => {
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.invoice_id}`, {
        cache: "no-store",
      });
      if (res.ok) {
        const updated = (await res.json()) as CheckoutInvoiceData;
        setInvoice(updated);
      }
    } catch {
      // Keep polling silently
    }
  }, [invoice.invoice_id]);

  useEffect(() => {
    if (
      invoice.allow_open_amount ||
      invoice.status === "paid" ||
      invoice.status === "expired"
    ) {
      return;
    }
    // The UTXO and TRON APIs are free public services: they are asked less often.
    const intervalMs = ["bitcoin", "litecoin", "dogecoin", "tron"].includes(String(invoice.network)) ? 6000 : 3500;
    const interval = setInterval(pollInvoice, intervalMs);
    return () => clearInterval(interval);
  }, [invoice.allow_open_amount, invoice.status, invoice.network, pollInvoice]);

  // An invoice that left the choice to the customer goes back to the choice,
  // but only until a payment is made.
  const changeRail = async () => {
    if (walletBusy || railChanging) return;
    const confirmed = window.confirm(
      "Change the network or coin? Only do this if you have not sent a payment yet: a payment already sent for the current choice would not be matched to this invoice."
    );
    if (!confirmed) return;
    setRailChanging(true);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.invoice_id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset_rail" }),
      });
      if (res.ok) {
        window.location.reload();
        return;
      }
      const data = await res.json().catch(() => ({}));
      setErrorMsg(data.error || "The network and coin can no longer be changed.");
    } catch {
      setErrorMsg("Network error. Check your connection and try again.");
    }
    setRailChanging(false);
  };

  const copyToClipboard = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleLockOpenAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    const parsedVal = Number(openAmountInput);
    // The server checks the amount again against the platform's limits and
    // the coin's own, with a message that names them.
    if (!Number.isFinite(parsedVal) || parsedVal < settingsText.values.minInvoiceUsd) {
      setErrorMsg(settingsText.t("Enter a valid amount of at least {{min_invoice}} USD."));
      return;
    }

    setLockingAmount(true);
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.invoice_id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "set_open_amount",
          amount: parsedVal,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Failed to lock payment amount.");
        return;
      }
      setInvoice(data as CheckoutInvoiceData);
    } catch {
      setErrorMsg("Network error while locking payment amount.");
    } finally {
      setLockingAmount(false);
    }
  };

  const ensureCorrectNetwork = async (provider: Eip1193Provider) => {
    const currentChainHex = (await provider.request({
      method: "eth_chainId",
    })) as string;

    if (currentChainHex.toLowerCase() === invoice.chain_id_hex.toLowerCase()) {
      return;
    }

    try {
      await provider.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: invoice.chain_id_hex }],
      });
    } catch (switchErr: unknown) {
      const code = (switchErr as { code?: number })?.code;
      if (code === 4902) {
        await provider.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId: invoice.chain_id_hex,
              chainName: invoice.network_name,
              rpcUrls: invoice.rpc_urls?.length
                ? invoice.rpc_urls
                : [invoice.rpc_url],
              blockExplorerUrls: [invoice.explorer_url],
              nativeCurrency: {
                name:
                  invoice.network === "bsc"
                    ? "BNB"
                    : invoice.network === "polygon"
                      ? "POL"
                      : "ETH",
                symbol:
                  invoice.network === "bsc"
                    ? "BNB"
                    : invoice.network === "polygon"
                      ? "POL"
                      : "ETH",
                decimals: 18,
              },
            },
          ],
        });
      } else {
        throw switchErr;
      }
    }
  };

  const handleSolanaWalletPay = async () => {
    setErrorMsg("");
    const solProvider =
      (typeof window !== "undefined" &&
        (window.phantom?.solana || window.solana || window.solflare)) ||
      null;

    if (!solProvider) {
      setErrorMsg(
        "No Solana browser wallet detected (Phantom or Solflare). Use the Solana Pay QR / Signature tab instead."
      );
      return;
    }

    setWalletBusy(true);
    try {
      setWalletStep("Connecting Phantom / Solflare...");
      const connectRes = await solProvider.connect();
      const payerStr =
        connectRes?.publicKey?.toString() ||
        solProvider.publicKey?.toString() ||
        "";
      if (!payerStr) {
        throw new Error("Could not read connected Solana public key.");
      }

      setWalletStep("Loading Solana transaction builder...");
      const {
        PublicKey,
        SystemProgram,
        Transaction,
        TransactionInstruction,
      } = await import("@solana/web3.js");

      setWalletStep("Fetching latest Solana blockhash...");
      const bhRes = await fetch("/api/solana/blockhash", { cache: "no-store" });
      const bhData = await bhRes.json();
      if (!bhRes.ok || !bhData.blockhash) {
        throw new Error(
          bhData.error || "Unable to retrieve Solana blockhash."
        );
      }

      const payerPubkey = new PublicKey(payerStr);
      const merchantPubkey = new PublicKey(invoice.merchant_wallet);
      const treasuryStr = (invoice.treasury_wallet || "").trim();
      const totalUnits = BigInt(invoice.pay_amount_units);
      const merchantUnits = BigInt(
        invoice.merchant_amount_units || invoice.pay_amount_units
      );
      const feeUnits = BigInt(invoice.fee_amount_units || "0");
      const hasSplit =
        Boolean(treasuryStr) &&
        treasuryStr !== invoice.merchant_wallet &&
        feeUnits > 0n;

      const tx = new Transaction({
        recentBlockhash: bhData.blockhash,
        feePayer: payerPubkey,
      });

      // Solana Pay markers: the reference key rides on the merchant transfer as
      // a read-only account, and the memo names the invoice. Together they make
      // this transaction usable for this invoice only.
      const referencePubkey = invoice.solana_reference
        ? new PublicKey(invoice.solana_reference)
        : null;
      const withReference = <
        T extends {
          keys: Array<{
            pubkey: InstanceType<typeof PublicKey>;
            isSigner: boolean;
            isWritable: boolean;
          }>;
        },
      >(
        ix: T
      ): T => {
        if (referencePubkey) {
          ix.keys.push({
            pubkey: referencePubkey,
            isSigner: false,
            isWritable: false,
          });
        }
        return ix;
      };

      if (invoice.payment_memo) {
        tx.add(
          new TransactionInstruction({
            programId: new PublicKey(SPL_MEMO_PROGRAM_ID_STR),
            keys: [],
            data: new TextEncoder().encode(invoice.payment_memo),
          })
        );
      }

      if (invoice.currency === "SOL") {
        tx.add(
          withReference(
            SystemProgram.transfer({
              fromPubkey: payerPubkey,
              toPubkey: merchantPubkey,
              lamports: hasSplit ? merchantUnits : totalUnits,
            })
          )
        );
        if (hasSplit) {
          tx.add(
            SystemProgram.transfer({
              fromPubkey: payerPubkey,
              toPubkey: new PublicKey(treasuryStr),
              lamports: feeUnits,
            })
          );
        }
      } else {
        // SPL USDC / USDT atomic transferChecked (with idempotent ATA creation)
        const tokenProgramId = new PublicKey(SPL_TOKEN_PROGRAM_ID_STR);
        const ataProgramId = new PublicKey(ASSOCIATED_TOKEN_PROGRAM_ID_STR);
        const mintPubkey = new PublicKey(invoice.token_address);

        const deriveAta = async (owner: InstanceType<typeof PublicKey>) =>
          (
            await PublicKey.findProgramAddress(
              [owner.toBytes(), tokenProgramId.toBytes(), mintPubkey.toBytes()],
              ataProgramId
            )
          )[0];

        const buildCreateIdempotentAtaIx = (
          ata: InstanceType<typeof PublicKey>,
          owner: InstanceType<typeof PublicKey>
        ) =>
          new TransactionInstruction({
            programId: ataProgramId,
            keys: [
              { pubkey: payerPubkey, isSigner: true, isWritable: true },
              { pubkey: ata, isSigner: false, isWritable: true },
              { pubkey: owner, isSigner: false, isWritable: false },
              { pubkey: mintPubkey, isSigner: false, isWritable: false },
              {
                pubkey: SystemProgram.programId,
                isSigner: false,
                isWritable: false,
              },
              { pubkey: tokenProgramId, isSigner: false, isWritable: false },
            ],
            data: new Uint8Array([1]), // CreateIdempotent instruction
          });

        const buildTransferCheckedIx = (
          sourceAta: InstanceType<typeof PublicKey>,
          destAta: InstanceType<typeof PublicKey>,
          amountUnits: bigint
        ) => {
          const data = new Uint8Array(10);
          data[0] = 12; // SPL Token TransferChecked opcode
          data.set(encodeU64Le(amountUnits), 1);
          data[9] = invoice.token_decimals;
          return new TransactionInstruction({
            programId: tokenProgramId,
            keys: [
              { pubkey: sourceAta, isSigner: false, isWritable: true },
              { pubkey: mintPubkey, isSigner: false, isWritable: false },
              { pubkey: destAta, isSigner: false, isWritable: true },
              { pubkey: payerPubkey, isSigner: true, isWritable: false },
            ],
            data,
          });
        };

        const payerAta = await deriveAta(payerPubkey);
        const merchantAta = await deriveAta(merchantPubkey);

        tx.add(buildCreateIdempotentAtaIx(merchantAta, merchantPubkey));
        tx.add(
          withReference(
            buildTransferCheckedIx(
              payerAta,
              merchantAta,
              hasSplit ? merchantUnits : totalUnits
            )
          )
        );

        if (hasSplit) {
          const treasuryPubkey = new PublicKey(treasuryStr);
          const treasuryAta = await deriveAta(treasuryPubkey);
          tx.add(buildCreateIdempotentAtaIx(treasuryAta, treasuryPubkey));
          tx.add(buildTransferCheckedIx(payerAta, treasuryAta, feeUnits));
        }
      }

      setWalletStep("Confirm atomic transaction in wallet...");
      const signedResult = await solProvider.signAndSendTransaction(tx);
      const signature =
        typeof signedResult === "string"
          ? signedResult
          : signedResult.signature;

      if (signature) {
        setWalletStep("Verifying Solana confirmation...");
        await fetch(`/api/v1/invoices/${invoice.invoice_id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "submit_tx",
            tx_hash: signature,
            payer_wallet: payerStr,
          }),
        });
        await pollInvoice();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Solana wallet transaction was cancelled or failed."
      );
    } finally {
      setWalletBusy(false);
      setWalletStep("");
    }
  };

  const handleWeb3WalletPay = async () => {
    if (invoice.network === "solana") {
      await handleSolanaWalletPay();
      return;
    }

    setErrorMsg("");
    if (typeof window === "undefined" || !window.ethereum) {
      setErrorMsg(
        "No EIP-1193 browser wallet detected (e.g., MetaMask, Rabby, Coinbase Wallet). Use the QR / Direct Transfer tab instead."
      );
      return;
    }

    setWalletBusy(true);
    try {
      const provider = window.ethereum;
      setWalletStep("Connecting wallet...");
      const accounts = (await provider.request({
        method: "eth_requestAccounts",
      })) as string[];

      const payer = accounts?.[0];
      if (!payer) {
        throw new Error("No wallet account selected.");
      }

      setWalletStep(`Switching to ${invoice.network_name}...`);
      await ensureCorrectNetwork(provider);

      const unitsBigInt = BigInt(invoice.pay_amount_units);
      let finalTxHash = "";

      if (
        invoice.settlement_mode === "router_split" &&
        invoice.router_address
      ) {
        // Reads go through the public endpoints in turn, so one of them being
        // down or withdrawn does not stop a payment.
        const readUrls = invoice.rpc_urls?.length
          ? invoice.rpc_urls
          : [invoice.rpc_url];
        const publicClient = createPublicClient({
          transport: fallback(readUrls.map((url) => http(url))),
        });

        const currentAllowance = await publicClient.readContract({
          address: invoice.token_address as Address,
          abi: ERC20_ABI,
          functionName: "allowance",
          args: [payer as Address, invoice.router_address as Address],
        });

        if (currentAllowance < unitsBigInt) {
          setWalletStep(
            `Approving exact ${invoice.pay_amount} ${invoice.currency}...`
          );
          const approveData = encodeFunctionData({
            abi: ERC20_ABI,
            functionName: "approve",
            args: [invoice.router_address as Address, unitsBigInt],
          });

          const approveTx = (await provider.request({
            method: "eth_sendTransaction",
            params: [
              {
                from: payer,
                to: invoice.token_address,
                data: approveData,
              },
            ],
          })) as string;

          setWalletStep("Waiting for token approval confirmation...");
          await publicClient.waitForTransactionReceipt({
            hash: approveTx as `0x${string}`,
          });
        }

        setWalletStep("Executing atomic PayvifyRouter settlement...");
        const routerData = encodeFunctionData({
          abi: PAYVIFY_ROUTER_ABI,
          functionName: "processPayment",
          args: [
            invoice.invoice_bytes32 as `0x${string}`,
            invoice.merchant_wallet as Address,
            invoice.token_address as Address,
            unitsBigInt,
          ],
        });

        finalTxHash = (await provider.request({
          method: "eth_sendTransaction",
          params: [
            {
              from: payer,
              to: invoice.router_address,
              data: routerData,
            },
          ],
        })) as string;
      } else if (isNativeEvmAsset(invoice.token_address)) {
        setWalletStep(
          `Sending exact ${invoice.pay_amount} ${invoice.currency} to recipient...`
        );
        finalTxHash = (await provider.request({
          method: "eth_sendTransaction",
          params: [
            {
              from: payer,
              to: invoice.merchant_wallet,
              value: `0x${unitsBigInt.toString(16)}`,
            },
          ],
        })) as string;
      } else {
        setWalletStep(
          `Sending exact ${invoice.pay_amount} ${invoice.currency} to recipient...`
        );
        const transferData = encodeFunctionData({
          abi: ERC20_ABI,
          functionName: "transfer",
          args: [invoice.merchant_wallet as Address, unitsBigInt],
        });

        finalTxHash = (await provider.request({
          method: "eth_sendTransaction",
          params: [
            {
              from: payer,
              to: invoice.token_address,
              data: transferData,
            },
          ],
        })) as string;
      }

      if (finalTxHash) {
        await fetch(`/api/v1/invoices/${invoice.invoice_id}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "submit_tx",
            tx_hash: finalTxHash,
            payer_wallet: payer,
          }),
        });
        await pollInvoice();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "Wallet transaction was rejected or failed."
      );
    } finally {
      setWalletBusy(false);
      setWalletStep("");
    }
  };

  const handleAttachManualTx = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg("");
    const clean = manualTxInput.trim();

    if (invoice.network === "solana") {
      if (!isValidSolanaSignature(clean)) {
        setErrorMsg("Enter a valid Base58 Solana transaction signature.");
        return;
      }
    } else if (invoice.network === "bitcoin") {
      if (!isValidBitcoinTxid(clean)) {
        setErrorMsg("Enter a valid 64-character hexadecimal Bitcoin TXID.");
        return;
      }
    } else if (!/^0x[0-9a-fA-F]{64}$/.test(clean)) {
      setErrorMsg("Enter a valid 66-character 0x transaction hash.");
      return;
    }

    const res = await fetch("/api/verify-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        invoice_id: invoice.invoice_id,
        tx_hash: clean,
        network: invoice.network,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.invoice) {
      setInvoice(data.invoice as CheckoutInvoiceData);
      setManualTxInput("");
    } else {
      setErrorMsg(
        data.error || "Transaction could not be verified on-chain yet."
      );
    }
  };

  const handleSimulateTestnet = async () => {
    setSimulating(true);
    setErrorMsg("");
    try {
      const res = await fetch(`/api/v1/invoices/${invoice.invoice_id}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "simulate_testnet_payment" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(data.error || "Testnet simulation failed.");
      } else {
        setInvoice(data as CheckoutInvoiceData);
      }
    } catch {
      setErrorMsg("Network error during local testnet simulation.");
    } finally {
      setSimulating(false);
    }
  };

  // 1 awaiting payment, 2 transaction seen (or submitted from the wallet),
  // 3 counting confirmations, 4 confirmed.
  const progressStage =
    invoice.status === "paid"
      ? 4
      : invoice.status === "confirming"
        ? Number(invoice.confirmations) > 0
          ? 3
          : 2
        : walletBusy
          ? 2
          : 1;

  const mins = String(Math.floor(remainingSeconds / 60)).padStart(2, "0");
  const secs = String(remainingSeconds % 60).padStart(2, "0");

  const btcSatoshisLabel =
    invoice.network === "bitcoin" && invoice.pay_amount_units && invoice.pay_amount_units !== "0"
      ? `${Number(invoice.pay_amount_units).toLocaleString("en-US")} sats`
      : null;

  const showBtcMultiOutputBreakdown =
    invoice.network === "bitcoin" &&
    invoice.btc_fee_mode === "atomic_multi_output" &&
    Boolean(invoice.treasury_wallet) &&
    BigInt(invoice.fee_amount_units || "0") >= BITCOIN_DUST_LIMIT_SATS;

  return (
    <div className="rounded-3xl surface-glass overflow-hidden">
      <div
        aria-hidden="true"
        className="h-[2px] w-full bg-gradient-to-r from-emerald-400 via-cyan-400 to-emerald-500"
      />
      {/* Top Status Bar */}
      <div className="px-6 py-4 bg-carbon-950/85 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          {branding ? (
            <CheckoutBrandMark branding={branding} />
          ) : (
            <PayvifyLogo variant="mark" size="sm" />
          )}
          <div>
            <h1 className="text-sm font-bold text-white">
              {invoice.merchant_name}
            </h1>
            <div className="text-xs font-mono text-slate-400">
              {invoice.description
                ? `${invoice.description} · #${invoice.order_id}`
                : `Order #${invoice.order_id} · ${invoice.invoice_id}`}
            </div>
          </div>
        </div>

        <div aria-live="polite">
          {invoice.status === "pending" && invoice.allow_open_amount && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
              Open Amount ({invoice.currency})
            </span>
          )}
          {invoice.status === "pending" && !invoice.allow_open_amount && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono tabular-metric font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/30">
              <Clock className="w-3.5 h-3.5" />
              {dict.checkout.expiresIn} {mins}:{secs}
            </span>
          )}
          {invoice.status === "confirming" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-mono tabular-metric font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              {isDirectAddress && invoice.confirmations === 0
                ? `In Mempool (0/${invoice.confirmations_required})`
                : `${dict.checkout.confirmingOnChain} (${invoice.confirmations}/${invoice.confirmations_required})`}
            </span>
          )}
          {invoice.status === "paid" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {dict.checkout.paymentConfirmed}
            </span>
          )}
          {invoice.status === "expired" && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">
              <AlertTriangle className="w-3.5 h-3.5" />
              {dict.checkout.invoiceExpired}
            </span>
          )}
        </div>
      </div>

      <div className="p-6 sm:p-8 space-y-6">
        {/* 4-stage payment progress */}
        {!invoice.allow_open_amount && invoice.status !== "expired" && (
          <nav
            aria-label="Payment progress"
            className="p-3.5 rounded-2xl bg-carbon-950/90 border border-white/[0.08] space-y-2.5"
          >
            <ol className="grid grid-cols-4 gap-2 text-[11px] sm:text-xs font-semibold">
              {[
                { n: 1, short: "Awaiting", full: "Awaiting payment" },
                { n: 2, short: "Detected", full: "Transaction detected" },
                { n: 3, short: "Confirming", full: "Confirming blocks" },
                { n: 4, short: "Confirmed", full: "Payment confirmed" },
              ].map((step) => {
                const active = step.n === progressStage;
                const done = step.n < progressStage;
                return (
                  <li
                    key={step.n}
                    aria-current={active ? "step" : undefined}
                    title={step.full}
                    className={`flex items-center gap-1.5 ${
                      active
                        ? progressStage === 4
                          ? "text-emerald-300"
                          : "text-sky-300"
                        : done
                          ? "text-slate-300"
                          : "text-slate-500"
                    }`}
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 ${
                        active
                          ? progressStage === 4
                            ? "bg-emerald-400"
                            : "bg-sky-400"
                          : done
                            ? "bg-emerald-500/70"
                            : "bg-slate-700"
                      }`}
                      aria-hidden="true"
                    />
                    <span className="truncate">
                      <span className="sm:hidden">{step.n}. {step.short}</span>
                      <span className="hidden sm:inline">{step.n}. {step.full}</span>
                    </span>
                  </li>
                );
              })}
            </ol>
            <div className="h-1.5 w-full rounded-full bg-slate-800 overflow-hidden">
              <div
                style={{ transform: `scaleX(${progressStage / 4})` }}
                className={`h-full w-full rounded-full checkout-stage-fill ${
                  progressStage === 4
                    ? "bg-emerald-400"
                    : progressStage > 1
                      ? "bg-gradient-to-r from-emerald-400 to-sky-400"
                      : "bg-emerald-500/75"
                }`}
              />
            </div>
          </nav>
        )}

        {/* OPEN-AMOUNT STEP: CLIENT ENTERS AMOUNT */}
        {invoice.status === "pending" && invoice.allow_open_amount ? (
          <form onSubmit={handleLockOpenAmount} className="space-y-5">
            <div className="space-y-1.5">
              <h2 className="text-xl font-bold text-white">
                {dict.checkout.clientEntersAmountTitle}
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                {dict.checkout.clientEntersAmountHint}
              </p>
            </div>

            <div className="grid grid-cols-5 gap-2">
              {["10.00", "25.00", "50.00", "100.00", "250.00"].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setOpenAmountInput(preset)}
                  className={`py-2 px-2 rounded-lg text-xs font-mono font-semibold border transition-colors ${
                    openAmountInput === preset
                      ? "bg-emerald-500/20 border-emerald-500 text-emerald-300"
                      : "bg-carbon-950 border-slate-800 text-slate-300 hover:text-white"
                  }`}
                >
                  ${Number(preset)}
                </button>
              ))}
            </div>

            <div className="relative">
              <DollarSign
                className="w-5 h-5 text-emerald-400 absolute left-3.5 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <label htmlFor="client-open-amount" className="sr-only">
                Payment Amount in USD
              </label>
              <input
                id="client-open-amount"
                type="number"
                step="0.01"
                min="0.50"
                max="1000000"
                required
                value={openAmountInput}
                onChange={(e) => setOpenAmountInput(e.target.value)}
                className="w-full pl-10 pr-24 py-3.5 rounded-xl bg-carbon-950 border border-slate-700 text-2xl font-extrabold font-mono text-white focus:outline-none focus:border-emerald-500"
              />
              <span className="absolute right-4 top-1/2 -translate-y-1/2 text-xs font-mono font-bold text-emerald-400">
                USD ({invoice.currency})
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-carbon-950 border border-slate-800 flex items-center justify-between text-xs text-slate-400">
              <span>Settlement Network:</span>
              <span className="font-semibold text-white">
                {invoice.network_name} (
                {invoice.chain_label || `ID ${invoice.chain_id}`})
              </span>
            </div>

            <button
              type="submit"
              disabled={lockingAmount}
              className="w-full py-3.5 px-5 rounded-xl text-sm btn-primary-fintech disabled:opacity-60"
            >
              {lockingAmount ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Locking Amount...</span>
                </>
              ) : (
                <>
                  <span>{dict.checkout.lockAmountButton}</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>
        ) : (
          <>
            {/* LOCKED AMOUNT SUMMARY */}
            <div className="p-5 rounded-2xl bg-carbon-950/90 border border-white/[0.08] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <div className="text-xs uppercase tracking-wider text-slate-400 font-semibold">
                  {dict.checkout.amountToPay}
                </div>
                <div className="text-3xl sm:text-4xl font-extrabold font-mono tabular-metric text-white mt-1">
                  {invoice.pay_amount}{" "}
                  <span className="text-emerald-400">{invoice.currency}</span>
                </div>
                <PaymentSummaryLine
                  payAmount={invoice.pay_amount}
                  currency={invoice.currency}
                  baseAmountUsd={invoice.base_amount}
                  status={invoice.status}
                  defaultFiat={invoice.currency === "EURC" ? "EUR" : undefined}
                />
                {btcSatoshisLabel && (
                  <p className="text-xs font-mono tabular-metric text-cyan-300 mt-1">
                    {btcSatoshisLabel}
                  </p>
                )}
                {invoice.currency === "EURC" && (
                  <p className="text-xs font-mono tabular-metric text-cyan-300 mt-1">
                    1 EURC = 1 euro
                  </p>
                )}
                {isEvmNetwork(invoice.network) &&
                  invoice.settlement_mode === "direct_p2p" && (
                    <p className="text-xs text-cyan-300 mt-1">
                      Include exact 4 decimals ({invoice.pay_amount}) for
                      instant deterministic matching.
                    </p>
                  )}
              </div>

              <div className="text-left sm:text-right space-y-1">
                <div className="text-xs text-slate-400">
                  {dict.checkout.networkLabel}
                </div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-carbon-850 border border-white/[0.1] text-xs font-semibold text-white">
                  <span>{invoice.network_name}</span>
                  <span className="font-mono tabular-metric text-slate-400">
                    ({invoice.chain_label || `ID ${invoice.chain_id}`})
                  </span>
                </div>
                <div className="text-[11px] font-mono tabular-metric text-slate-400">
                  Mode:{" "}
                  {isDirectAddress
                    ? isTron
                      ? "Direct TRON Transfer"
                      : invoice.btc_fee_mode === "atomic_multi_output" &&
                          invoice.treasury_wallet
                        ? "UTXO Atomic Multi-Output"
                        : "Direct UTXO Settlement"
                    : isSolana
                      ? invoice.treasury_wallet
                        ? `Solana Atomic Split (${invoice.fee_percent}%)`
                        : "Solana Direct Settlement"
                      : invoice.settlement_mode === "router_split"
                        ? `Atomic Split (${invoice.fee_percent}% fee)`
                        : "Direct P2P Wallet"}
                </div>
              </div>
            </div>

            {/* PAID STATE */}
            {invoice.status === "paid" && (
              <div className="p-6 rounded-xl bg-emerald-950/30 border border-emerald-500/40 space-y-4 text-center">
                <div className="w-12 h-12 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center mx-auto">
                  <CheckCircle2 className="w-6 h-6 text-emerald-400" />
                </div>
                <h2 className="text-xl font-bold text-white">
                  {dict.checkout.paymentConfirmed}
                </h2>
                <p className="text-sm text-slate-300 max-w-md mx-auto">
                  Verified {invoice.pay_amount} {invoice.currency} settled
                  directly on {invoice.network_name}.
                </p>
                {invoice.tx_hash && (
                  <div className="pt-2">
                    <a
                      href={invoice.tx_explorer_url || "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-mono text-emerald-400 hover:text-emerald-300 underline"
                    >
                      Tx: {invoice.tx_hash.slice(0, 14)}...
                      {invoice.tx_hash.slice(-10)}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  </div>
                )}
                {invoice.success_url && (
                  <div className="pt-3">
                    <a
                      href={invoice.success_url}
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold bg-emerald-500 text-slate-950 hover:bg-emerald-400 transition-colors"
                    >
                      {dict.checkout.returnToStore}
                      <ArrowRight className="w-4 h-4" />
                    </a>
                  </div>
                )}
              </div>
            )}

            {/* CONFIRMING / MEMPOOL STATE */}
            {invoice.status === "confirming" && (
              <div className="space-y-4">
                <div className="p-6 rounded-xl bg-sky-950/25 border border-sky-500/35 space-y-3">
                  <div className="flex items-center gap-3">
                    <Loader2 className="w-5 h-5 text-sky-400 animate-spin shrink-0" />
                    <div>
                      <h3 className="text-sm font-bold text-white">
                        {isDirectAddress && invoice.confirmations === 0
                          ? `Detected in the ${coinName} mempool — waiting for ${invoice.confirmations_required} block confirmation${invoice.confirmations_required === 1 ? "" : "s"}`
                          : `Verifying Block Confirmations on ${invoice.network_name}`}
                      </h3>
                      <p className="text-xs text-slate-300">
                        Confirmations: {invoice.confirmations} /{" "}
                        {invoice.confirmations_required} required for finality.
                      </p>
                    </div>
                  </div>
                  {invoice.tx_hash && (
                    <div className="text-xs font-mono text-sky-300 break-all">
                      Tx: {invoice.tx_hash}
                    </div>
                  )}
                </div>

                {verifyingAdHtml && (
                  <AdSlotClient
                    slotKey="checkout_verifying"
                    htmlCode={verifyingAdHtml}
                    requiresConsent={verifyingAdRequiresConsent}
                  />
                )}
              </div>
            )}

            {/* EXPIRED STATE */}
            {invoice.status === "expired" && (
              <div className="p-6 rounded-xl bg-rose-950/25 border border-rose-500/35 text-center space-y-2">
                <AlertTriangle className="w-7 h-7 text-rose-400 mx-auto" />
                <h3 className="text-base font-bold text-white">
                  {dict.checkout.invoiceExpired}
                </h3>
                <p className="text-xs text-slate-300">
                  This payment window has closed. Generate a fresh invoice to
                  continue.
                </p>

                {/* A payer who paid just before or after expiry is not stranded */}
                <form
                  onSubmit={handleAttachManualTx}
                  className="pt-4 mt-2 border-t border-rose-500/20 space-y-2 text-left"
                >
                  <label
                    htmlFor="late-tx-hash"
                    className="block text-xs font-semibold text-slate-200"
                  >
                    Already paid this invoice? Paste your transaction{" "}
                    {isSolana ? "signature" : isDirectAddress ? txIdLabel : "hash"} and
                    we will check it on-chain.
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      id="late-tx-hash"
                      type="text"
                      value={manualTxInput}
                      onChange={(e) => setManualTxInput(e.target.value)}
                      placeholder={
                        isDirectAddress
                          ? `64-character ${coinName} ${txIdLabel}`
                          : isSolana
                            ? "Base58 Solana transaction signature"
                            : "0x... transaction hash"
                      }
                      spellCheck={false}
                      className="flex-1 px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                    />
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-xs font-semibold text-white whitespace-nowrap"
                    >
                      Check payment
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* PENDING LOCKED PAYMENT CONTROLS */}
            {invoice.status === "pending" && (
              <div className="space-y-6">
                <NetworkSafetyWarning
                  network={invoice.network}
                  networkName={invoice.network_name}
                  currency={invoice.currency}
                  payAmount={invoice.pay_amount}
                  matchByHashOnly={isNativeEvmCoin}
                  routerOnly={isEvmRouterInvoice}
                  routerAddress={invoice.router_address}
                  explorerUrl={invoice.explorer_url}
                />

                {invoice.customer_rail && !invoice.tx_hash && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                    <span className="text-xs text-slate-400">
                      You chose {invoice.currency} on {invoice.network_name}.
                    </span>
                    <button
                      type="button"
                      onClick={changeRail}
                      disabled={walletBusy || railChanging}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-carbon-900 border border-slate-700 hover:border-slate-500 text-xs font-semibold text-slate-200 disabled:opacity-50"
                    >
                      {railChanging ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : null}
                      Change network or coin
                    </button>
                  </div>
                )}

                {!isDirectAddress && (
                  <div
                    role="tablist"
                    aria-label="Payment Method"
                    className="payvify-tablist grid grid-cols-2 gap-2 p-1 rounded-xl bg-carbon-950 border border-slate-800"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "wallet"}
                      onClick={() => setActiveTab("wallet")}
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                        activeTab === "wallet"
                          ? "bg-carbon-850 text-emerald-300"
                          : "text-slate-300 hover:text-white"
                      }`}
                    >
                      <Wallet className="w-4 h-4" />
                      {isSolana
                        ? "Phantom / Solflare"
                        : dict.checkout.routerSplitTab}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={activeTab === "qr"}
                      onClick={() => setActiveTab("qr")}
                      className={`flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-xs font-semibold transition-colors ${
                        activeTab === "qr"
                          ? "bg-carbon-850 text-emerald-300"
                          : "text-slate-300 hover:text-white"
                      }`}
                    >
                      <QrCode className="w-4 h-4" />
                      {isSolana
                        ? "Solana Pay QR / Tx"
                        : isEvmRouterInvoice
                          ? "Open on Mobile Wallet"
                          : dict.checkout.directTransferTab}
                    </button>
                  </div>
                )}

                {!isDirectAddress && activeTab === "wallet" ? (
                  <div className="space-y-4 p-5 rounded-xl bg-carbon-950 border border-slate-800">
                    <div className="space-y-2 text-xs text-slate-300">
                      <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                        <span className="text-slate-400">
                          Merchant wallet ({(100 - invoice.fee_percent).toFixed(1)}%):
                        </span>
                        <span className="font-mono text-white">
                          {invoice.merchant_wallet.slice(0, 8)}...
                          {invoice.merchant_wallet.slice(-6)}
                        </span>
                      </div>
                      <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                        <span className="text-slate-400">
                          {isSolana ? "Settlement Asset:" : "Token Contract:"}
                        </span>
                        <span className="font-mono text-emerald-300">
                          {invoice.currency === "SOL"
                            ? "Native SOL (9 decimals)"
                            : `${invoice.token_address.slice(0, 8)}...${invoice.token_address.slice(-6)} (${invoice.currency})`}
                        </span>
                      </div>
                      {isSolana && invoice.treasury_wallet && (
                        <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                          <span className="text-slate-400">
                            Atomic Split ({invoice.fee_percent}% Protocol · $0 Custody):
                          </span>
                          <span className="font-mono text-sky-300">
                            {invoice.merchant_pay_amount} /{" "}
                            {invoice.fee_pay_amount} {invoice.currency}
                          </span>
                        </div>
                      )}
                      {!isSolana &&
                        invoice.settlement_mode === "router_split" &&
                        invoice.router_address && (
                          <div className="flex justify-between py-1.5 border-b border-slate-800/70">
                            <span className="text-slate-400">
                              {branding ? "Payment Router Contract:" : "PayvifyRouter Contract:"}
                            </span>
                            <span className="font-mono text-sky-300">
                              {invoice.router_address.slice(0, 8)}...
                              {invoice.router_address.slice(-6)}
                            </span>
                          </div>
                        )}
                    </div>

                    <button
                      type="button"
                      disabled={walletBusy}
                      onClick={handleWeb3WalletPay}
                      className="w-full py-3.5 px-5 rounded-xl text-sm btn-primary-fintech disabled:opacity-60"
                    >
                      {walletBusy ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>{walletStep || "Processing in Wallet..."}</span>
                        </>
                      ) : (
                        <>
                          <Wallet className="w-4 h-4" />
                          <span className="tabular-metric">
                            {isSolana
                              ? `Pay With Phantom / Solflare (${invoice.pay_amount} ${invoice.currency})`
                              : `${dict.checkout.payWithWallet} (${invoice.pay_amount} ${invoice.currency})`}
                          </span>
                        </>
                      )}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5 p-5 rounded-xl bg-carbon-950 border border-slate-800">
                    <ManualTransferGate
                      enabled={!isEvmRouterInvoice}
                      invoiceId={invoice.invoice_id}
                      currency={invoice.currency}
                      networkName={invoice.network_name}
                    >
                    <div className="flex flex-col sm:flex-row items-center gap-6">
                      {qrDataUrl && (
                        <div className="p-2 rounded-xl bg-white border border-slate-700 shrink-0">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={qrDataUrl}
                            alt={
                              isDirectAddress
                                ? isTron
                                  ? "QR code with the TRON payout address"
                                  : `${coinName} payment QR code`
                                : isSolana
                                  ? "Solana Pay QR Code"
                                  : isEvmRouterInvoice
                                    ? "QR code that opens this checkout page on your phone"
                                    : "Payment QR Code"
                            }
                            width={180}
                            height={180}
                            className="rounded-lg"
                          />
                        </div>
                      )}

                      {isEvmRouterInvoice ? (
                        <div className="flex-1 w-full space-y-3 text-xs text-slate-300 leading-relaxed">
                          <div className="text-sm font-semibold text-white">
                            Scan to open this checkout in your mobile wallet
                          </div>
                          <p>
                            This invoice settles through the {branding ? "payment router" : "PayvifyRouter"}
                            contract, which pays the merchant and the protocol
                            fee in one transaction. Scan the code with your
                            phone, open the page in your wallet&apos;s browser
                            (MetaMask, Rabby, Coinbase Wallet) and use{" "}
                            <strong className="text-emerald-300">
                              {dict.checkout.payWithWallet}
                            </strong>
                            .
                          </p>
                          <p className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-200">
                            Do not send {invoice.currency} directly to the
                            merchant or to the router address for this invoice.
                            A plain transfer cannot be matched to it. Tokens
                            sent to the router contract by mistake are not
                            credited and can only be returned by hand by the
                            platform operator.
                          </p>
                        </div>
                      ) : (
                      <div className="flex-1 w-full space-y-4">
                        <div>
                          <div className="text-xs text-slate-400 mb-1">
                            {dict.checkout.recipientLabel} (
                            {invoice.network_name})
                          </div>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 p-2.5 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-slate-200 break-all">
                              {invoice.merchant_wallet}
                            </code>
                            <button
                              type="button"
                              onClick={() =>
                                copyToClipboard(
                                  invoice.merchant_wallet,
                                  "address"
                                )
                              }
                              className="p-2.5 rounded-lg bg-carbon-850 border border-slate-700 hover:border-emerald-500 text-slate-200 shrink-0"
                              title={dict.checkout.copyAddress}
                            >
                              {copiedField === "address" ? (
                                <Check className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>

                        <div>
                          <div className="text-xs text-slate-400 mb-1">
                            {dict.checkout.amountToPay} ({invoice.currency})
                          </div>
                          <div className="flex items-center gap-2">
                            <code className="flex-1 p-2.5 rounded-lg bg-carbon-900 border border-slate-800 text-sm font-bold font-mono tabular-metric text-emerald-400">
                              {invoice.pay_amount}
                              {btcSatoshisLabel
                                ? ` (${btcSatoshisLabel})`
                                : ""}
                            </code>
                            <button
                              type="button"
                              onClick={() =>
                                copyToClipboard(invoice.pay_amount, "amount")
                              }
                              className="p-2.5 rounded-lg bg-carbon-850 border border-slate-700 hover:border-emerald-500 text-slate-200 shrink-0"
                              title={dict.checkout.copyAmount}
                            >
                              {copiedField === "amount" ? (
                                <Check className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Copy className="w-4 h-4" />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                      )}
                    </div>
                    </ManualTransferGate>

                    {showBtcMultiOutputBreakdown && (
                      <div className="p-3.5 rounded-xl bg-carbon-900 border border-slate-800 space-y-1.5 text-xs font-mono tabular-metric">
                        <div className="text-emerald-300 font-semibold">
                          Atomic Multi-Output UTXO Breakdown (&ge; 546 sats):
                        </div>
                        <div className="flex justify-between text-slate-300 gap-2">
                          <span className="truncate">
                            Output 1 (Merchant): {invoice.merchant_wallet}
                          </span>
                          <span className="text-white shrink-0">
                            {invoice.merchant_pay_amount} BTC
                          </span>
                        </div>
                        <div className="flex justify-between text-slate-400 gap-2">
                          <span className="truncate">
                            Output 2 (Fee): {invoice.treasury_wallet}
                          </span>
                          <span className="shrink-0">
                            {invoice.fee_pay_amount} BTC
                          </span>
                        </div>
                      </div>
                    )}

                    <form
                      onSubmit={handleAttachManualTx}
                      className="pt-4 border-t border-slate-800/80 flex flex-col sm:flex-row gap-2"
                    >
                      <label htmlFor="manual-tx-hash" className="sr-only">
                        Optional Transaction Identifier
                      </label>
                      <input
                        id="manual-tx-hash"
                        type="text"
                        value={manualTxInput}
                        onChange={(e) => setManualTxInput(e.target.value)}
                        placeholder={
                          isDirectAddress
                            ? `Already sent? Paste the 64-character ${coinName} ${txIdLabel} to check it now`
                            : isSolana
                              ? "Already sent? Paste Base58 Solana transaction signature"
                              : isNativeEvmCoin
                                ? `Paid ${invoice.currency} by QR or from an exchange? Paste the 0x... transaction hash here`
                                : "Already sent? Paste 0x... transaction hash for instant check"
                        }
                        spellCheck={false}
                        className="flex-1 px-3 py-2 rounded-lg bg-carbon-900 border border-slate-800 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-carbon-800 hover:bg-carbon-700 border border-slate-700 text-xs font-semibold text-white whitespace-nowrap"
                      >
                        {isDirectAddress
                          ? (isTron ? "Verify Transaction" : "Verify TXID")
                          : isSolana
                            ? "Verify Signature"
                            : "Verify TxHash"}
                      </button>
                    </form>
                  </div>
                )}

                {/* Local Base Sepolia Testnet 1-Click Simulator */}
                {invoice.is_testnet && invoice.network === "base_sepolia" && (
                  <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5">
                      <FlaskConical className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <div className="text-xs text-amber-200/90">
                        <strong className="text-amber-300">
                          Base Sepolia Local Sandbox Active:
                        </strong>{" "}
                        Test full payment finality + HMAC-SHA256 webhook
                        delivery locally without testnet faucet tokens.
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={simulating}
                      onClick={handleSimulateTestnet}
                      className="px-3.5 py-2 rounded-lg text-xs font-bold bg-amber-400 text-slate-950 hover:bg-amber-300 disabled:opacity-60 whitespace-nowrap"
                    >
                      {simulating
                        ? "Simulating..."
                        : "Simulate Testnet Payment"}
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200"
          >
            {errorMsg}
          </div>
        )}

        <div className="pt-4 border-t border-slate-800/70 flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-500">
          <span>{dict.checkout.nonCustodialNotice}</span>
          {branding ? (
            branding.supportEmail ? (
              <span className="text-slate-400">Questions? {branding.supportEmail}</span>
            ) : null
          ) : (
            <PayvifyLogo variant="full" size="sm" className="opacity-90 shrink-0" />
          )}
        </div>
      </div>
    </div>
  );
}
