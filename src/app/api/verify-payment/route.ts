import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  expireOverdueInvoices,
  logSecurityEvent,
  queryOne,
  type InvoiceRow,
  type MerchantRow,
} from "@/lib/db";
import { getRuntimeConfig } from "@/lib/runtime-config";
import {
  isEvmNetwork,
  isValidBitcoinTxid,
  isValidSolanaSignature,
  verifyInvoiceOnChain,
} from "@/lib/chains";
import { isValidAddressForScope } from "@/lib/address-validation";
import { verifySolanaPayment } from "@/lib/solana-verifier";
import { verifyTronPayment } from "@/lib/tron-verifier";
import { verifyBitcoinPayment } from "@/lib/bitcoin-verifier";
import { serializeInvoiceForApi } from "@/lib/invoices";
import { isRailLocked } from "@/lib/invoice-rail";
import { resolveFeeCollected } from "@/lib/invoice-verification";
import { requiresProvenOwnPayment } from "@/lib/fee-ledger";
import { ALL_SUPPORTED_NETWORKS } from "@/lib/chain-constants";
import {
  getInvoiceVerificationWindow,
  isTxHashSettledOnAnotherInvoice,
  markInvoiceConfirming,
  settleInvoiceAsPaid,
} from "@/lib/invoice-settlement";
import { extractClientIp } from "@/lib/security";
import {
  appendAmlFlagToInvoiceMetadata,
  checkAddressAmlRisk,
} from "@/lib/aml-screening";

export const maxDuration = 60;

const VerifyPaymentSchema = z
  .object({
    invoice_id: z.string().min(4, "Valid invoice_id is required."),
    tx_hash: z.string().min(16, "Transaction hash / signature is required."),
    network: z.enum(
      [
        "base",
        "polygon",
        "arbitrum",
        "bsc",
        "base_sepolia",
        "solana",
        "bitcoin",
        "litecoin",
        "dogecoin",
        "tron",
      ],
      {
        error:
          "Unsupported network. Expected one of: base, polygon, arbitrum, bsc, solana, bitcoin, litecoin, dogecoin, tron, base_sepolia.",
      }
    ),
    payer_wallet: z.string().optional(),
  })
  .superRefine((val, ctx) => {
    const tx = val.tx_hash.trim();
    if (val.network === "solana") {
      if (!isValidSolanaSignature(tx)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tx_hash"],
          message:
            "Malformed Solana signature: expected a valid Base58 64-byte transaction signature.",
        });
      }
    } else if (val.network === "tron") {
      if (!/^(0x)?[0-9a-fA-F]{64}$/.test(tx)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tx_hash"],
          message: "Malformed TRON transaction ID: expected 64 hexadecimal characters.",
        });
      }
    } else if (val.network === "bitcoin" || val.network === "litecoin" || val.network === "dogecoin") {
      if (!isValidBitcoinTxid(tx)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tx_hash"],
          message:
            "Malformed Bitcoin TXID: expected a 64-character hexadecimal transaction ID.",
        });
      }
    } else {
      if (!/^0x[0-9a-fA-F]{64}$/.test(tx)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["tx_hash"],
          message:
            "Malformed transaction hash: expected a 66-character 0x hexadecimal hash.",
        });
      }
    }

    if (val.payer_wallet && val.payer_wallet.trim()) {
      if (!isValidAddressForScope(val.payer_wallet.trim(), val.network)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["payer_wallet"],
          message: "Malformed payer_wallet address for selected network.",
        });
      }
    }
  });

export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`verify_payment:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: "Verification rate limit exceeded. Please wait before retrying.",
        code: "RATE_LIMITED",
      },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON request body.", code: "INVALID_JSON" },
      { status: 400 }
    );
  }

  const parsed = VerifyPaymentSchema.safeParse(body);
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    const firstMessage =
      Object.values(fieldErrors).flat()[0] || "Invalid verification payload.";
    const code = fieldErrors.tx_hash
      ? "MALFORMED_TX_HASH"
      : fieldErrors.network
        ? "INVALID_NETWORK"
        : "VALIDATION_ERROR";

    return NextResponse.json(
      {
        error: firstMessage,
        code,
        issues: fieldErrors,
      },
      { status: 400 }
    );
  }

  const cleanTxHash = parsed.data.tx_hash.trim();
  await expireOverdueInvoices();

  let invoice = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [parsed.data.invoice_id]
  );

  if (!invoice) {
    return NextResponse.json(
      { error: "Invoice not found.", code: "INVOICE_NOT_FOUND" },
      { status: 404 }
    );
  }

  if (!isRailLocked(invoice)) {
    return NextResponse.json(
      {
        error: "The customer has not chosen a network and coin for this invoice yet.",
        code: "RAIL_NOT_SELECTED",
      },
      { status: 400 }
    );
  }

  if (parsed.data.network !== invoice.network) {
    await logSecurityEvent({
      eventType: "VERIFY_PAYMENT_WRONG_NETWORK",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "warning",
      details: `Network mismatch on ${invoice.id}: expected ${invoice.network}, got ${parsed.data.network}.`,
    });
    return NextResponse.json(
      {
        error: `Network mismatch: invoice ${invoice.id} requires ${invoice.network}, but received ${parsed.data.network}.`,
        code: "WRONG_NETWORK",
      },
      { status: 400 }
    );
  }

  const invoiceId = invoice.id;
  const invoiceNetwork = invoice.network;

  // A transaction may settle one invoice only. Checked here on the submitted hash
  // and again in the settlement helper on the hash the verifier resolved.
  const isTxAvailable = async (txHash: string): Promise<boolean> =>
    !(await isTxHashSettledOnAnotherInvoice({
      network: invoiceNetwork,
      txHash,
      invoiceId,
    }));

  const rejectReplay = async (txHash: string) => {
    await logSecurityEvent({
      eventType: "VERIFY_PAYMENT_TX_REPLAY_BLOCKED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "critical",
      details: `Blocked transaction replay of ${txHash} on ${invoiceId} (already settled another invoice).`,
    });
    return NextResponse.json(
      {
        error:
          "Transaction replay rejected: this transaction has already settled another invoice.",
        code: "TX_REPLAY_REJECTED",
      },
      { status: 409 }
    );
  };

  if (!(await isTxAvailable(cleanTxHash))) {
    return rejectReplay(cleanTxHash);
  }

  if (invoice.status === "paid") {
    return NextResponse.json(
      {
        error:
          "Replay attempt rejected: this invoice has already been verified and settled.",
        code: "INVOICE_ALREADY_PAID",
      },
      { status: 409 }
    );
  }

  // A payer who paid late can still be credited for a while after the window
  // closes, but only against the exact transaction they submit here.
  const verificationWindow = getInvoiceVerificationWindow(invoice);
  if (invoice.status === "expired" && verificationWindow !== "late") {
    return NextResponse.json(
      {
        error:
          "This invoice expired too long ago to accept a payment. Ask the merchant for a new invoice.",
        code: "INVOICE_EXPIRED",
      },
      { status: 400 }
    );
  }

  if (Number(invoice.allow_open_amount) === 1) {
    return NextResponse.json(
      {
        error: "Lock the client payment amount before verifying a transaction.",
        code: "AMOUNT_NOT_LOCKED",
      },
      { status: 400 }
    );
  }

  // A fee balance payment shares the platform's address with every other
  // merchant's: only a transaction bound to it, or for exactly its amount,
  // may settle it (see requiresProvenOwnPayment).
  const provenOnly = requiresProvenOwnPayment(invoice);

  let finalStatus: "confirming" | "paid" = "confirming";
  let mempoolStatus: "mempool_unconfirmed" | undefined;
  let resolvedTxHash = cleanTxHash;
  let resolvedPayerWallet: string | null =
    parsed.data.payer_wallet?.trim() || null;
  let resolvedConfirmations = 1;
  let resolvedFeeCollected: boolean | undefined;
  let updatedMetadataJson = invoice.metadata_json;

  if (invoice.network === "solana") {
    if (
      invoice.currency !== "SOL" &&
      invoice.currency !== "USDC" &&
      invoice.currency !== "USDT" &&
      invoice.currency !== "EURC"
    ) {
      return NextResponse.json(
        {
          error: "Invalid currency for Solana verification.",
          code: "INVALID_ASSET",
        },
        { status: 400 }
      );
    }

    const solRes = await verifySolanaPayment({
      signature: cleanTxHash,
      currency: invoice.currency,
      expectedTotalUnits: invoice.pay_amount_units,
      feePercent: Number(invoice.fee_percent),
      merchantSolanaAddress: invoice.merchant_wallet,
      treasurySolanaAddress: invoice.treasury_wallet,
      invoiceId: invoice.id,
      createdAtIso: invoice.created_at,
      requireExactUnlessBound: provenOnly,
    });

    if (solRes.amlBlocked) {
      await logSecurityEvent({
        eventType: "VERIFY_PAYMENT_AML_PAYER_BLOCKED",
        ipAddress: ip,
        userAgent: request.headers.get("user-agent"),
        severity: "critical",
        details: `Blocked Solana invoice ${invoice.id} settlement from screened signer ${solRes.payerWallet} (${solRes.amlRiskCategory}).`,
      });
      return NextResponse.json(
        {
          verified: false,
          status: invoice.status,
          error:
            "Settlement verification rejected: sender wallet matched automated AML/sanctions screening.",
          code: "AML_ADDRESS_BLOCKED",
          risk_category: solRes.amlRiskCategory,
        },
        { status: 403 }
      );
    }

    if (!solRes.matched) {
      return NextResponse.json(
        {
          verified: false,
          status: invoice.status,
          error:
            solRes.reason === "AMOUNT_MISMATCH"
              ? "This Solana transfer does not carry this fee payment's reference and is not for its exact amount. A transfer made without the payment page's QR code or wallet button must be for exactly the amount shown."
              : "Solana transaction could not be verified or does not match expected SPL mint, destination wallet, and exact atomic unit amounts.",
          code: solRes.reason || "ONCHAIN_VERIFICATION_FAILED",
        },
        { status: 422 }
      );
    }

    finalStatus = "paid";
    resolvedFeeCollected = solRes.feeCollected;
    resolvedTxHash = solRes.txHash || cleanTxHash;
    resolvedPayerWallet = solRes.payerWallet ?? resolvedPayerWallet;
    resolvedConfirmations = solRes.confirmations ?? 1;
    if (solRes.amlFlagged) {
      updatedMetadataJson = appendAmlFlagToInvoiceMetadata(
        invoice.metadata_json,
        solRes.amlFlagged.riskCategory,
        solRes.amlFlagged.address
      );
    }
  } else if (invoice.network === "tron") {
    const tronRes = await verifyTronPayment({
      currency: invoice.currency === "TRX" ? "TRX" : "USDT",
      txid: cleanTxHash,
      expectedUnits: invoice.pay_amount_units,
      merchantAddress: invoice.merchant_wallet,
      createdAtIso: invoice.created_at,
      invoiceId: invoice.id,
      isTxAvailable,
      exactAmount: provenOnly,
    });
    if (tronRes.amlBlocked) {
      await logSecurityEvent({
        eventType: "VERIFY_PAYMENT_AML_PAYER_BLOCKED",
        ipAddress: ip,
        userAgent: request.headers.get("user-agent"),
        severity: "critical",
        details: `Blocked TRON invoice ${invoice.id} settlement from screened sender ${tronRes.payerWallet} (${tronRes.amlRiskCategory}).`,
      });
      return NextResponse.json(
        {
          verified: false,
          status: invoice.status,
          error: "Settlement verification rejected: sender wallet matched automated AML/sanctions screening.",
          code: "AML_ADDRESS_BLOCKED",
          risk_category: tronRes.amlRiskCategory,
        },
        { status: 403 }
      );
    }
    if (!tronRes.matched) {
      return NextResponse.json(
        {
          verified: false,
          status: invoice.status,
          error:
            tronRes.reason === "TX_NOT_FINAL"
              ? "The TRON transaction is not final yet (about a minute after it is sent). Try again shortly."
              : tronRes.reason === "AMOUNT_MISMATCH"
                ? "This TRON transaction is not for this fee payment's exact amount. A fee balance payment is matched only by the exact amount shown on its payment page."
                : "The TRON transaction could not be verified, or it does not pay this invoice's amount to the merchant address.",
          code: tronRes.reason || "ONCHAIN_VERIFICATION_FAILED",
        },
        { status: 422 }
      );
    }
    resolvedTxHash = tronRes.txHash || cleanTxHash;
    resolvedPayerWallet = tronRes.payerWallet ?? resolvedPayerWallet;
    resolvedConfirmations = 1;
    finalStatus = "paid";
    resolvedFeeCollected = resolveFeeCollected({
      network: invoice.network,
      settlementMode: invoice.settlement_mode,
    });
    if (tronRes.amlFlagged) {
      updatedMetadataJson = appendAmlFlagToInvoiceMetadata(
        invoice.metadata_json,
        tronRes.amlFlagged.riskCategory,
        tronRes.amlFlagged.address
      );
    }
  } else if (invoice.network === "bitcoin" || invoice.network === "litecoin" || invoice.network === "dogecoin") {
    const runtime = await getRuntimeConfig();
    const btcMinConf = runtime.confirmationsRequired[invoice.network];
    const chainName = ALL_SUPPORTED_NETWORKS[invoice.network].shortName;

    const btcRes = await verifyBitcoinPayment({
      chain: invoice.network,
      txid: cleanTxHash,
      expectedTotalSats: invoice.pay_amount_units,
      feePercent: Number(invoice.fee_percent),
      merchantBitcoinAddress: invoice.merchant_wallet,
      treasuryBitcoinAddress: invoice.treasury_wallet,
      // The fee mode this invoice was created with, never the live setting.
      settlementMode: invoice.settlement_mode,
      btcMinConfirmations: btcMinConf,
      createdAtIso: invoice.created_at,
      invoiceId: invoice.id,
      isTxAvailable,
    });

    if (btcRes.amlBlocked) {
      await logSecurityEvent({
        eventType: "VERIFY_PAYMENT_AML_PAYER_BLOCKED",
        ipAddress: ip,
        userAgent: request.headers.get("user-agent"),
        severity: "critical",
        details: `Blocked ${chainName} invoice ${invoice.id} settlement from screened input ${btcRes.payerWallet} (${btcRes.amlRiskCategory}).`,
      });
      return NextResponse.json(
        {
          verified: false,
          status: invoice.status,
          error: `Settlement verification rejected: a ${chainName} input of this transaction matched automated AML/sanctions screening.`,
          code: "AML_ADDRESS_BLOCKED",
          risk_category: btcRes.amlRiskCategory,
        },
        { status: 403 }
      );
    }

    if (!btcRes.matched) {
      return NextResponse.json(
        {
          verified: false,
          status: invoice.status,
          error: `The ${chainName} transaction could not be verified, or its outputs do not pay this invoice's amount to the merchant address.`,
          code: btcRes.reason || "ONCHAIN_VERIFICATION_FAILED",
        },
        { status: 422 }
      );
    }

    resolvedTxHash = btcRes.txHash || cleanTxHash;
    resolvedPayerWallet = btcRes.payerWallet ?? resolvedPayerWallet;
    resolvedConfirmations = btcRes.confirmations ?? 0;
    resolvedFeeCollected = resolveFeeCollected({
      network: invoice.network,
      settlementMode: invoice.settlement_mode,
      verifierFeeCollected: btcRes.feeCollected,
    });
    if (btcRes.status === "mempool_unconfirmed") {
      mempoolStatus = "mempool_unconfirmed";
      finalStatus = "confirming";
    } else if (btcRes.status === "paid") {
      finalStatus = "paid";
    } else {
      finalStatus = "confirming";
    }

    if (btcRes.amlFlagged) {
      updatedMetadataJson = appendAmlFlagToInvoiceMetadata(
        invoice.metadata_json,
        btcRes.amlFlagged.riskCategory,
        btcRes.amlFlagged.address
      );
    }
  } else if (isEvmNetwork(invoice.network)) {
    const verification = await verifyInvoiceOnChain({
      network: invoice.network,
      settlementMode: invoice.settlement_mode,
      tokenAddress: invoice.token_address,
      merchantWallet: invoice.merchant_wallet,
      routerAddress: invoice.router_address,
      invoiceBytes32: invoice.invoice_bytes32,
      expectedUnits: invoice.pay_amount_units,
      submittedTxHash: cleanTxHash,
      createdBlock: invoice.created_block,
      isTxHashAvailable: isTxAvailable,
      scanLogs: verificationWindow !== "late",
    });

    if (!verification.matched) {
      return NextResponse.json(
        {
          verified: false,
          status: invoice.status,
          error:
            "Transaction could not be verified on-chain or does not match expected token, destination wallet, and exact unit amount.",
          code: "ONCHAIN_VERIFICATION_FAILED",
        },
        { status: 422 }
      );
    }

    resolvedTxHash = verification.txHash ?? cleanTxHash;
    resolvedPayerWallet = verification.payerWallet ?? resolvedPayerWallet;
    resolvedConfirmations = verification.confirmations ?? 1;
    finalStatus = verification.status === "paid" ? "paid" : "confirming";

    if (resolvedPayerWallet) {
      const payerAml = await checkAddressAmlRisk(resolvedPayerWallet, {
        chainScope: invoice.network,
        logContext: "invoice_verify_payer",
        invoiceId: invoice.id,
      });

      if (payerAml.blocked) {
        await logSecurityEvent({
          eventType: "VERIFY_PAYMENT_AML_PAYER_BLOCKED",
          ipAddress: ip,
          userAgent: request.headers.get("user-agent"),
          severity: "critical",
          details: `Blocked invoice ${invoice.id} settlement from screened payer ${resolvedPayerWallet} (${payerAml.match?.risk_category}).`,
        });
        return NextResponse.json(
          {
            verified: false,
            status: invoice.status,
            error:
              "Settlement verification rejected: sender wallet matched automated AML/sanctions screening.",
            code: "AML_ADDRESS_BLOCKED",
            risk_category: payerAml.match?.risk_category,
          },
          { status: 403 }
        );
      }

      if (payerAml.flagged && payerAml.match) {
        updatedMetadataJson = appendAmlFlagToInvoiceMetadata(
          invoice.metadata_json,
          payerAml.match.risk_category,
          resolvedPayerWallet
        );
      }
    }
  }

  const settlement =
    finalStatus === "paid"
      ? await settleInvoiceAsPaid({
          invoice,
          txHash: resolvedTxHash,
          payerWallet: resolvedPayerWallet,
          confirmations: resolvedConfirmations,
          metadataJson: updatedMetadataJson,
          feeCollected: resolvedFeeCollected,
        })
      : await markInvoiceConfirming({
          invoice,
          txHash: resolvedTxHash,
          payerWallet: resolvedPayerWallet,
          confirmations: resolvedConfirmations,
          metadataJson: updatedMetadataJson,
        });

  if (settlement.outcome === "tx_already_used") {
    return rejectReplay(resolvedTxHash);
  }
  invoice = settlement.invoice;

  const merchant = await queryOne<Pick<MerchantRow, "name">>(
    "SELECT name FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );

  return NextResponse.json({
    verified: true,
    status: invoice.status,
    mempool_status: mempoolStatus,
    confirmations: resolvedConfirmations,
    invoice: await serializeInvoiceForApi(
      invoice,
      merchant?.name || "Merchant"
    ),
  });
}
