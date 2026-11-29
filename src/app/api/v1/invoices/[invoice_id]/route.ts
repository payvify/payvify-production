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
import { isValidBitcoinTxid, isValidSolanaSignature } from "@/lib/chains";
import { isValidAddressForScope } from "@/lib/address-validation";
import {
  lockOpenInvoiceAmount,
  serializeInvoicePublic,
} from "@/lib/invoices";
import {
  getInvoiceVerificationWindow,
  isTxHashSettledOnAnotherInvoice,
  settleInvoiceAsPaid,
} from "@/lib/invoice-settlement";
import { verifyAndSettleInvoice } from "@/lib/invoice-verification";
import { extractClientIp } from "@/lib/security";

export const maxDuration = 60;

function isWellFormedTxIdForNetwork(network: string, txId: string): boolean {
  if (network === "solana") return isValidSolanaSignature(txId);
  if (network === "bitcoin") return isValidBitcoinTxid(txId);
  return /^0x[0-9a-fA-F]{64}$/.test(txId);
}

async function loadInvoice(invoiceId: string): Promise<InvoiceRow | null> {
  return queryOne<InvoiceRow>("SELECT * FROM invoices WHERE id = $1", [
    invoiceId,
  ]);
}

async function loadMerchantName(merchantId: string): Promise<string> {
  const merchant = await queryOne<Pick<MerchantRow, "name">>(
    "SELECT name FROM merchants WHERE id = $1",
    [merchantId]
  );
  return merchant?.name || "Verified Merchant";
}

/**
 * Public invoice status. While the invoice can still be paid this also re-runs
 * on-chain verification, so polling it is one of the things that detects a
 * payment (the maintenance sweep is the other).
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

  let invoice = await loadInvoice(invoice_id);
  if (!invoice) {
    return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
  }

  invoice = await verifyAndSettleInvoice(invoice);

  return NextResponse.json(
    await serializeInvoicePublic(
      invoice,
      await loadMerchantName(invoice.merchant_id)
    )
  );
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

  let invoice = await loadInvoice(invoice_id);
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

    const window = getInvoiceVerificationWindow(invoice);
    if (window === "closed" && invoice.status === "expired") {
      return NextResponse.json(
        {
          error:
            "This invoice expired too long ago to accept a payment. Ask the merchant for a new invoice.",
          code: "INVOICE_EXPIRED",
        },
        { status: 400 }
      );
    }

    if (window !== "closed") {
      // The submitted hash is an unverified hint for the verifier. It reserves
      // nothing: only a matched, settled transaction is unique. A verified
      // transaction already on the invoice is never overwritten by a hint.
      const claimedPayer = parsed.data.payer_wallet?.trim() || "";
      const payerWallet =
        claimedPayer && isValidAddressForScope(claimedPayer, invoice.network)
          ? claimedPayer
          : null;

      await execute(
        `UPDATE invoices
         SET tx_hash = $1,
             payer_wallet = COALESCE($2, payer_wallet),
             status = CASE WHEN status = 'pending' THEN 'confirming' ELSE status END
         WHERE id = $3
           AND status IN ('pending', 'confirming', 'expired')
           AND tx_verified_at IS NULL`,
        [cleanTx, payerWallet, invoice.id]
      );

      const reloaded = await loadInvoice(invoice.id);
      if (reloaded) invoice = reloaded;

      // Check it straight away so the response already reflects the outcome.
      invoice = await verifyAndSettleInvoice(invoice);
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

  return NextResponse.json(
    await serializeInvoicePublic(
      invoice,
      await loadMerchantName(invoice.merchant_id)
    )
  );
}
