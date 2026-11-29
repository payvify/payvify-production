import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { z } from "zod";
import {
  checkRateLimit,
  execute,
  expireOverdueInvoices,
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
import {
  findSolanaSignaturesForInvoice,
  verifySolanaPayment,
} from "@/lib/solana-verifier";
import {
  verifyBitcoinPayment,
  type BitcoinFeeMode,
} from "@/lib/bitcoin-verifier";
import {
  lockOpenInvoiceAmount,
  serializeInvoicePublic,
} from "@/lib/invoices";
import {
  isTxHashSettledOnAnotherInvoice,
  markInvoiceConfirming,
  releaseRejectedTxHint,
  settleInvoiceAsPaid,
} from "@/lib/invoice-settlement";
import { extractClientIp } from "@/lib/security";
import {
  appendAmlFlagToInvoiceMetadata,
  checkAddressAmlRisk,
} from "@/lib/aml-screening";

function isWellFormedTxIdForNetwork(network: string, txId: string): boolean {
  if (network === "solana") return isValidSolanaSignature(txId);
  if (network === "bitcoin") return isValidBitcoinTxid(txId);
  return /^0x[0-9a-fA-F]{64}$/.test(txId);
}

/**
 * Public invoice status. While the invoice is open this also re-runs on-chain
 * verification, so the checkout page's polling is what detects the payment.
 *
 * This handler never stores anything the caller supplies: a transaction is bound
 * to the invoice only after the verifier has matched it on-chain.
 */
export async function GET(
  request: Request,
  context: { params: Promise<{ invoice_id: string }> }
) {
  const { invoice_id } = await context.params;
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`poll_inv:${ip}`, 180, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Polling rate limit exceeded." },
      { status: 429 }
    );
  }

  await expireOverdueInvoices();

  let invoice = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoice_id]
  );

  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }

  const merchant = await queryOne<Pick<MerchantRow, "name">>(
    "SELECT name FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );
  const merchantName = merchant?.name || "Verified Merchant";

  if (Number(invoice.allow_open_amount) === 1) {
    return NextResponse.json(
      await serializeInvoicePublic(invoice, merchantName)
    );
  }

  if (invoice.status === "pending" || invoice.status === "confirming") {
    const invoiceId = invoice.id;
    const invoiceNetwork = invoice.network;
    const isTxAvailable = async (txHash: string): Promise<boolean> =>
      !(await isTxHashSettledOnAnotherInvoice({
        network: invoiceNetwork,
        txHash,
        invoiceId,
      }));

    if (invoice.network === "solana") {
      if (
        invoice.currency === "SOL" ||
        invoice.currency === "USDC" ||
        invoice.currency === "USDT"
      ) {
        const currency = invoice.currency;
        const hintedSignature = invoice.tx_hash;

        // Candidates: the signature the payer submitted (browser wallet or manual
        // paste), then any transaction carrying this invoice's Solana Pay
        // reference key. The second is how a QR payment from a phone is found.
        const candidates: string[] = hintedSignature ? [hintedSignature] : [];
        for (const sig of await findSolanaSignaturesForInvoice(invoice.id, 5)) {
          if (!candidates.includes(sig)) candidates.push(sig);
        }

        for (const signature of candidates) {
          if (!(await isTxAvailable(signature))) {
            if (signature === hintedSignature) {
              invoice = await releaseRejectedTxHint(invoice);
            }
            continue;
          }

          const solRes = await verifySolanaPayment({
            signature,
            currency,
            expectedTotalUnits: invoice.pay_amount_units,
            feePercent: Number(invoice.fee_percent),
            merchantSolanaAddress: invoice.merchant_wallet,
            treasurySolanaAddress: invoice.treasury_wallet,
            invoiceId: invoice.id,
            createdAtIso: invoice.created_at,
          });

          if (!solRes.matched || solRes.amlBlocked) continue;

          const metaJson = solRes.amlFlagged
            ? appendAmlFlagToInvoiceMetadata(
                invoice.metadata_json,
                solRes.amlFlagged.riskCategory,
                solRes.amlFlagged.address
              )
            : invoice.metadata_json;

          const settlement = await settleInvoiceAsPaid({
            invoice,
            txHash: solRes.txHash ?? signature,
            payerWallet: solRes.payerWallet ?? null,
            confirmations: solRes.confirmations ?? 1,
            metadataJson: metaJson,
            feeCollected: solRes.feeCollected,
          });
          if (settlement.outcome !== "tx_already_used") {
            invoice = settlement.invoice;
            break;
          }
        }
      }
    } else if (invoice.network === "bitcoin") {
      const runtime = await getRuntimeConfig();
      const btcFeeMode: BitcoinFeeMode = runtime.btcFeeMode;
      const btcMinConf = runtime.confirmationsRequired.bitcoin;

      const btcRes = await verifyBitcoinPayment({
        txid: invoice.tx_hash,
        expectedTotalSats: invoice.pay_amount_units,
        feePercent: Number(invoice.fee_percent),
        merchantBitcoinAddress: invoice.merchant_wallet,
        treasuryBitcoinAddress: invoice.treasury_wallet,
        btcFeeMode,
        btcMinConfirmations: btcMinConf,
        createdAtIso: invoice.created_at,
        invoiceId: invoice.id,
        isTxAvailable,
      });

      if (btcRes.matched && !btcRes.amlBlocked && btcRes.txHash) {
        const metaJson = btcRes.amlFlagged
          ? appendAmlFlagToInvoiceMetadata(
              invoice.metadata_json,
              btcRes.amlFlagged.riskCategory,
              btcRes.amlFlagged.address
            )
          : invoice.metadata_json;

        const settlement =
          btcRes.status === "paid"
            ? await settleInvoiceAsPaid({
                invoice,
                txHash: btcRes.txHash,
                payerWallet: btcRes.payerWallet ?? null,
                confirmations: btcRes.confirmations ?? 1,
                metadataJson: metaJson,
              })
            : await markInvoiceConfirming({
                invoice,
                txHash: btcRes.txHash,
                payerWallet: btcRes.payerWallet ?? null,
                confirmations: btcRes.confirmations ?? 0,
                metadataJson: metaJson,
              });
        invoice = settlement.invoice;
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
        submittedTxHash: invoice.tx_hash,
        createdBlock: invoice.created_block,
        isTxHashAvailable: isTxAvailable,
      });

      if (verification.matched && verification.txHash) {
        let pollMetadataJson = invoice.metadata_json;
        let amlBlocked = false;

        if (verification.payerWallet) {
          const pollAml = await checkAddressAmlRisk(verification.payerWallet, {
            chainScope: invoice.network,
            logContext: "invoice_verify_payer",
            invoiceId: invoice.id,
          });
          if (pollAml.blocked) {
            amlBlocked = true;
          } else if (pollAml.flagged && pollAml.match) {
            pollMetadataJson = appendAmlFlagToInvoiceMetadata(
              invoice.metadata_json,
              pollAml.match.risk_category,
              verification.payerWallet
            );
          }
        }

        if (!amlBlocked) {
          const settlement =
            verification.status === "paid"
              ? await settleInvoiceAsPaid({
                  invoice,
                  txHash: verification.txHash,
                  payerWallet: verification.payerWallet ?? null,
                  confirmations: verification.confirmations ?? 1,
                  metadataJson: pollMetadataJson,
                })
              : await markInvoiceConfirming({
                  invoice,
                  txHash: verification.txHash,
                  payerWallet: verification.payerWallet ?? null,
                  confirmations: verification.confirmations ?? 1,
                  metadataJson: pollMetadataJson,
                });
          invoice = settlement.invoice;
        }
      }
    }
  }

  return NextResponse.json(await serializeInvoicePublic(invoice, merchantName));
}

const PostInvoiceActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("submit_tx"),
    tx_hash: z.string().min(16).max(120),
    payer_wallet: z.string().max(100).optional(),
  }),
  z.object({
    action: z.literal("simulate_testnet_payment"),
    payer_wallet: z
      .string()
      .regex(/^0x[0-9a-fA-F]{40}$/)
      .optional(),
  }),
  z.object({
    action: z.literal("set_open_amount"),
    amount: z.number().min(0.5).max(1000000),
  }),
]);

export async function POST(
  request: Request,
  context: { params: Promise<{ invoice_id: string }> }
) {
  const { invoice_id } = await context.params;
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`inv_action:${ip}`, 60, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many requests. Please wait before retrying." },
      { status: 429 }
    );
  }

  await expireOverdueInvoices();

  let invoice = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoice_id]
  );

  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON." }, { status: 400 });
  }

  const parsed = PostInvoiceActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request parameters." },
      { status: 400 }
    );
  }

  if (parsed.data.action === "set_open_amount") {
    try {
      invoice = await lockOpenInvoiceAmount(invoice.id, parsed.data.amount);
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Failed to lock client amount.",
        },
        { status: 400 }
      );
    }
  } else if (parsed.data.action === "submit_tx") {
    if (Number(invoice.allow_open_amount) === 1) {
      return NextResponse.json(
        { error: "Lock the invoice amount before submitting a transaction." },
        { status: 400 }
      );
    }
    const cleanTx = parsed.data.tx_hash.trim();
    if (!isWellFormedTxIdForNetwork(invoice.network, cleanTx)) {
      return NextResponse.json(
        { error: "Malformed transaction identifier for selected network." },
        { status: 400 }
      );
    }

    if (
      await isTxHashSettledOnAnotherInvoice({
        network: invoice.network,
        txHash: cleanTx,
        invoiceId: invoice.id,
      })
    ) {
      return NextResponse.json(
        {
          error:
            "Transaction replay rejected: this transaction has already settled another invoice.",
          code: "TX_REPLAY_REJECTED",
        },
        { status: 409 }
      );
    }

    if (invoice.status === "pending" || invoice.status === "confirming") {
      // The submitted hash is an unverified hint for the next verification pass.
      // It reserves nothing: only a matched, settled transaction is unique.
      const claimedPayer = parsed.data.payer_wallet?.trim() || "";
      const payerWallet =
        claimedPayer && isValidAddressForScope(claimedPayer, invoice.network)
          ? claimedPayer
          : null;

      await execute(
        `UPDATE invoices
         SET tx_hash = $1, payer_wallet = COALESCE($2, payer_wallet), status = 'confirming'
         WHERE id = $3 AND status != 'paid'`,
        [cleanTx, payerWallet, invoice.id]
      );
      const reloaded = await queryOne<InvoiceRow>(
        "SELECT * FROM invoices WHERE id = $1",
        [invoice.id]
      );
      if (reloaded) invoice = reloaded;
    }
  } else if (parsed.data.action === "simulate_testnet_payment") {
    const enableTestnet =
      (process.env.NEXT_PUBLIC_ENABLE_TESTNET ?? "true").toLowerCase() ===
      "true";
    if (invoice.network !== "base_sepolia" || !enableTestnet) {
      return NextResponse.json(
        {
          error:
            "Local simulation is strictly restricted to Base Sepolia Testnet invoices.",
        },
        { status: 403 }
      );
    }
    if (Number(invoice.allow_open_amount) === 1) {
      return NextResponse.json(
        { error: "Enter and lock an amount before simulating payment." },
        { status: 400 }
      );
    }
    if (invoice.status === "expired") {
      return NextResponse.json(
        { error: "Cannot settle an expired invoice." },
        { status: 400 }
      );
    }

    if (invoice.status !== "paid") {
      const settlement = await settleInvoiceAsPaid({
        invoice,
        txHash: `0x${crypto.randomBytes(32).toString("hex")}`,
        payerWallet:
          parsed.data.payer_wallet ||
          "0x000000000000000000000000000000000000dEaD",
        confirmations: 1,
        metadataJson: invoice.metadata_json,
      });
      invoice = settlement.invoice;
    }
  }

  const merchant = await queryOne<Pick<MerchantRow, "name">>(
    "SELECT name FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );

  return NextResponse.json(
    await serializeInvoicePublic(invoice, merchant?.name || "Verified Merchant")
  );
}
