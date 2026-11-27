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
import { verifySolanaPayment } from "@/lib/solana-verifier";
import {
  verifyBitcoinPayment,
  type BitcoinFeeMode,
} from "@/lib/bitcoin-verifier";
import {
  lockOpenInvoiceAmount,
  serializeInvoicePublic,
} from "@/lib/invoices";
import { dispatchInvoiceWebhook } from "@/lib/webhooks";
import { recordAffiliateCommissionForInvoice } from "@/lib/affiliates";
import { extractClientIp } from "@/lib/security";
import {
  appendAmlFlagToInvoiceMetadata,
  checkAddressAmlRisk,
} from "@/lib/aml-screening";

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

  const url = new URL(request.url);
  const queryTxHash = url.searchParams.get("tx_hash")?.trim() || null;

  if (
    queryTxHash &&
    !invoice.tx_hash &&
    (invoice.status === "pending" || invoice.status === "confirming")
  ) {
    const validForChain =
      invoice.network === "solana"
        ? isValidSolanaSignature(queryTxHash)
        : invoice.network === "bitcoin"
          ? isValidBitcoinTxid(queryTxHash)
          : /^0x[0-9a-fA-F]{64}$/.test(queryTxHash);

    if (validForChain) {
      await execute(
        "UPDATE invoices SET tx_hash = $1, status = 'confirming' WHERE id = $2 AND status = 'pending'",
        [queryTxHash, invoice.id]
      );
      const reloaded = await queryOne<InvoiceRow>(
        "SELECT * FROM invoices WHERE id = $1",
        [invoice_id]
      );
      if (reloaded) invoice = reloaded;
    }
  }

  if (invoice.status === "pending" || invoice.status === "confirming") {
    if (invoice.network === "solana" && invoice.tx_hash) {
      if (
        invoice.currency === "SOL" ||
        invoice.currency === "USDC" ||
        invoice.currency === "USDT"
      ) {
        const solRes = await verifySolanaPayment({
          signature: invoice.tx_hash,
          currency: invoice.currency,
          expectedTotalUnits: invoice.pay_amount_units,
          feePercent: Number(invoice.fee_percent),
          merchantSolanaAddress: invoice.merchant_wallet,
          treasurySolanaAddress: invoice.treasury_wallet,
          invoiceId: invoice.id,
        });

        if (solRes.matched && !solRes.amlBlocked) {
          let metaJson = invoice.metadata_json;
          if (solRes.amlFlagged) {
            metaJson = appendAmlFlagToInvoiceMetadata(
              invoice.metadata_json,
              solRes.amlFlagged.riskCategory,
              solRes.amlFlagged.address
            );
          }
          const paidAt = new Date().toISOString();
          const updateRes = await execute(
            `UPDATE invoices
             SET status = 'paid',
                 tx_hash = COALESCE($1, tx_hash),
                 payer_wallet = COALESCE($2, payer_wallet),
                 confirmations = 1,
                 metadata_json = $3,
                 paid_at = $4
             WHERE id = $5 AND status != 'paid'`,
            [
              solRes.txHash ?? null,
              solRes.payerWallet ?? null,
              metaJson,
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
      });

      if (btcRes.matched && !btcRes.amlBlocked && btcRes.txHash) {
        const dup = await queryOne<{ id: string }>(
          "SELECT id FROM invoices WHERE LOWER(tx_hash) = LOWER($1) AND id != $2",
          [btcRes.txHash, invoice.id]
        );

        if (!dup) {
          let metaJson = invoice.metadata_json;
          if (btcRes.amlFlagged) {
            metaJson = appendAmlFlagToInvoiceMetadata(
              invoice.metadata_json,
              btcRes.amlFlagged.riskCategory,
              btcRes.amlFlagged.address
            );
          }

          if (btcRes.status === "paid") {
            const paidAt = new Date().toISOString();
            const updateRes = await execute(
              `UPDATE invoices
               SET status = 'paid',
                   tx_hash = COALESCE($1, tx_hash),
                   payer_wallet = COALESCE($2, payer_wallet),
                   confirmations = $3,
                   metadata_json = $4,
                   paid_at = $5
               WHERE id = $6 AND status != 'paid'`,
              [
                btcRes.txHash,
                btcRes.payerWallet ?? null,
                btcRes.confirmations ?? 1,
                metaJson,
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
            }
          } else {
            await execute(
              `UPDATE invoices
               SET status = 'confirming',
                   tx_hash = COALESCE($1, tx_hash),
                   payer_wallet = COALESCE($2, payer_wallet),
                   confirmations = $3,
                   metadata_json = $4
               WHERE id = $5 AND status != 'paid'`,
              [
                btcRes.txHash,
                btcRes.payerWallet ?? null,
                btcRes.confirmations ?? 0,
                metaJson,
                invoice.id,
              ]
            );

            const reloaded = await queryOne<InvoiceRow>(
              "SELECT * FROM invoices WHERE id = $1",
              [invoice.id]
            );
            if (reloaded) invoice = reloaded;
          }
        }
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
      });

      if (verification.matched) {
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

        if (!amlBlocked && verification.status === "paid") {
          const paidAt = new Date().toISOString();
          const updateRes = await execute(
            `UPDATE invoices
             SET status = 'paid',
                 tx_hash = COALESCE($1, tx_hash),
                 payer_wallet = COALESCE($2, payer_wallet),
                 confirmations = $3,
                 metadata_json = $4,
                 paid_at = $5
             WHERE id = $6 AND status != 'paid'`,
            [
              verification.txHash ?? null,
              verification.payerWallet ?? null,
              verification.confirmations ?? 1,
              pollMetadataJson,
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
          }
        } else if (!amlBlocked && verification.status === "confirming") {
          await execute(
            `UPDATE invoices
             SET status = 'confirming',
                 tx_hash = COALESCE($1, tx_hash),
                 payer_wallet = COALESCE($2, payer_wallet),
                 confirmations = $3,
                 metadata_json = $4
             WHERE id = $5 AND status != 'paid'`,
            [
              verification.txHash ?? null,
              verification.payerWallet ?? null,
              verification.confirmations ?? 1,
              pollMetadataJson,
              invoice.id,
            ]
          );
          const reloaded = await queryOne<InvoiceRow>(
            "SELECT * FROM invoices WHERE id = $1",
            [invoice.id]
          );
          if (reloaded) invoice = reloaded;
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
    const isValidTx =
      invoice.network === "solana"
        ? isValidSolanaSignature(cleanTx)
        : invoice.network === "bitcoin"
          ? isValidBitcoinTxid(cleanTx)
          : /^0x[0-9a-fA-F]{64}$/.test(cleanTx);

    if (!isValidTx) {
      return NextResponse.json(
        { error: "Malformed transaction identifier for selected network." },
        { status: 400 }
      );
    }

    const duplicateTx = await (invoice.network === "solana"
      ? queryOne<{ id: string }>(
          "SELECT id FROM invoices WHERE tx_hash = $1 AND id != $2",
          [cleanTx, invoice.id]
        )
      : queryOne<{ id: string }>(
          "SELECT id FROM invoices WHERE LOWER(tx_hash) = LOWER($1) AND id != $2",
          [cleanTx, invoice.id]
        ));

    if (duplicateTx) {
      return NextResponse.json(
        {
          error:
            "Transaction replay rejected: this tx_hash is already bound to another invoice.",
          code: "TX_REPLAY_REJECTED",
        },
        { status: 409 }
      );
    }
    if (invoice.status === "pending" || invoice.status === "confirming") {
      await execute(
        `UPDATE invoices
         SET tx_hash = $1, payer_wallet = COALESCE($2, payer_wallet), status = 'confirming'
         WHERE id = $3 AND status != 'paid'`,
        [cleanTx, parsed.data.payer_wallet?.trim() || null, invoice.id]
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
      const mockTxHash = `0x${crypto.randomBytes(32).toString("hex")}`;
      const mockPayer =
        parsed.data.payer_wallet ||
        "0x000000000000000000000000000000000000dEaD";
      const paidAt = new Date().toISOString();

      const updateRes = await execute(
        `UPDATE invoices
         SET status = 'paid',
             tx_hash = $1,
             payer_wallet = $2,
             confirmations = 1,
             paid_at = $3
         WHERE id = $4 AND status != 'paid'`,
        [mockTxHash, mockPayer, paidAt, invoice.id]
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
