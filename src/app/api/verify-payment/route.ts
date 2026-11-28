import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  execute,
  expireOverdueInvoices,
  logSecurityEvent,
  queryOne,
  type InvoiceRow,
  type MerchantRow,
} from "@/lib/db";
import {
  getRuntimeConfig,
  sendAdminTelegramAlert,
} from "@/lib/runtime-config";
import {
  isEvmNetwork,
  isValidBitcoinTxid,
  isValidSolanaSignature,
  verifyInvoiceOnChain,
} from "@/lib/chains";
import { isValidAddressForScope } from "@/lib/address-validation";
import { verifySolanaPayment } from "@/lib/solana-verifier";
import {
  verifyBitcoinPayment,
  type BitcoinFeeMode,
} from "@/lib/bitcoin-verifier";
import { serializeInvoicePublic } from "@/lib/invoices";
import { dispatchInvoiceWebhook } from "@/lib/webhooks";
import { recordAffiliateCommissionForInvoice } from "@/lib/affiliates";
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
      ],
      {
        errorMap: () => ({
          message:
            "Unsupported network. Expected one of: base, polygon, arbitrum, bsc, solana, bitcoin, base_sepolia.",
        }),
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
    } else if (val.network === "bitcoin") {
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

  const existingTxInvoice = await (invoice.network === "solana"
    ? queryOne<{ id: string; status: string }>(
        "SELECT id, status FROM invoices WHERE tx_hash = $1 AND id != $2",
        [cleanTxHash, invoice.id]
      )
    : queryOne<{ id: string; status: string }>(
        "SELECT id, status FROM invoices WHERE LOWER(tx_hash) = LOWER($1) AND id != $2",
        [cleanTxHash, invoice.id]
      ));

  if (existingTxInvoice) {
    await logSecurityEvent({
      eventType: "VERIFY_PAYMENT_TX_REPLAY_BLOCKED",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "critical",
      details: `Blocked transaction replay of ${cleanTxHash} on ${invoice.id} (already bound to ${existingTxInvoice.id}).`,
    });
    return NextResponse.json(
      {
        error:
          "Transaction replay rejected: this transaction hash is already bound to another invoice.",
        code: "TX_REPLAY_REJECTED",
      },
      { status: 409 }
    );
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

  if (invoice.status === "expired") {
    return NextResponse.json(
      {
        error: "Cannot verify payment on an expired invoice.",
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

  let finalStatus: "confirming" | "paid" = "confirming";
  let mempoolStatus: "mempool_unconfirmed" | undefined;
  let resolvedTxHash = cleanTxHash;
  let resolvedPayerWallet: string | null =
    parsed.data.payer_wallet?.trim() || null;
  let resolvedConfirmations = 1;
  let updatedMetadataJson = invoice.metadata_json;

  if (invoice.network === "solana") {
    if (
      invoice.currency !== "SOL" &&
      invoice.currency !== "USDC" &&
      invoice.currency !== "USDT"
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
            "Solana transaction could not be verified or does not match expected SPL mint, destination wallet, and exact atomic unit amounts.",
          code: solRes.reason || "ONCHAIN_VERIFICATION_FAILED",
        },
        { status: 422 }
      );
    }

    finalStatus = "paid";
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
  } else if (invoice.network === "bitcoin") {
    const runtime = await getRuntimeConfig();
    const btcFeeMode: BitcoinFeeMode = runtime.btcFeeMode;
    const btcMinConf = runtime.confirmationsRequired.bitcoin;

    const btcRes = await verifyBitcoinPayment({
      txid: cleanTxHash,
      expectedTotalSats: invoice.pay_amount_units,
      feePercent: Number(invoice.fee_percent),
      merchantBitcoinAddress: invoice.merchant_wallet,
      treasuryBitcoinAddress: invoice.treasury_wallet,
      btcFeeMode,
      btcMinConfirmations: btcMinConf,
      createdAtIso: invoice.created_at,
      invoiceId: invoice.id,
    });

    if (btcRes.amlBlocked) {
      await logSecurityEvent({
        eventType: "VERIFY_PAYMENT_AML_PAYER_BLOCKED",
        ipAddress: ip,
        userAgent: request.headers.get("user-agent"),
        severity: "critical",
        details: `Blocked Bitcoin invoice ${invoice.id} settlement from screened input ${btcRes.payerWallet} (${btcRes.amlRiskCategory}).`,
      });
      return NextResponse.json(
        {
          verified: false,
          status: invoice.status,
          error:
            "Settlement verification rejected: sender Bitcoin UTXO matched automated AML/sanctions screening.",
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
          error:
            "Bitcoin transaction could not be verified or UTXO output satoshis do not match the merchant address.",
          code: btcRes.reason || "ONCHAIN_VERIFICATION_FAILED",
        },
        { status: 422 }
      );
    }

    resolvedTxHash = btcRes.txHash || cleanTxHash;
    resolvedPayerWallet = btcRes.payerWallet ?? resolvedPayerWallet;
    resolvedConfirmations = btcRes.confirmations ?? 0;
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

  if (finalStatus === "paid") {
    const paidAt = new Date().toISOString();
    const updateRes = await execute(
      `UPDATE invoices
       SET status = 'paid',
           tx_hash = $1,
           payer_wallet = COALESCE($2, payer_wallet),
           confirmations = $3,
           metadata_json = $4,
           paid_at = $5
       WHERE id = $6 AND status != 'paid'`,
      [
        resolvedTxHash,
        resolvedPayerWallet,
        resolvedConfirmations,
        updatedMetadataJson,
        paidAt,
        invoice.id,
      ]
    );

    const reloaded = await queryOne<InvoiceRow>(
      "SELECT * FROM invoices WHERE id = $1",
      [invoice.id]
    );
    if (reloaded) invoice = reloaded;

    if (updateRes.rowCount > 0) {
      await recordAffiliateCommissionForInvoice(invoice.id);
      await dispatchInvoiceWebhook(invoice.id);
      const runtimeCfg = await getRuntimeConfig();
      if (
        Number(invoice.base_amount) >=
        runtimeCfg.alerts.largeInvoiceThresholdUsd
      ) {
        void sendAdminTelegramAlert("largeInvoicePaid", [
          `Large Invoice Settled: ${invoice.id}`,
          `Amount: $${Number(invoice.base_amount).toFixed(2)} (${invoice.pay_amount} ${invoice.currency})`,
          `Network: ${invoice.network}`,
        ]);
      }
    }
  } else {
    await execute(
      `UPDATE invoices
       SET status = 'confirming',
           tx_hash = $1,
           payer_wallet = COALESCE($2, payer_wallet),
           confirmations = $3,
           metadata_json = $4
       WHERE id = $5 AND status != 'paid'`,
      [
        resolvedTxHash,
        resolvedPayerWallet,
        resolvedConfirmations,
        updatedMetadataJson,
        invoice.id,
      ]
    );

    const reloaded = await queryOne<InvoiceRow>(
      "SELECT * FROM invoices WHERE id = $1",
      [invoice.id]
    );
    if (reloaded) invoice = reloaded;
  }

  const merchant = await queryOne<Pick<MerchantRow, "name">>(
    "SELECT name FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );

  return NextResponse.json({
    verified: true,
    status: invoice.status,
    mempool_status: mempoolStatus,
    confirmations: resolvedConfirmations,
    invoice: await serializeInvoicePublic(
      invoice,
      merchant?.name || "Verified Merchant"
    ),
  });
}
