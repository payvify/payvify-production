import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, queryOne, type InvoiceRow } from "@/lib/db";
import { extractClientIp } from "@/lib/security";
import { isValidSolanaAddress } from "@/lib/address-validation";
import { serializeInvoicePublic } from "@/lib/invoices";
import { isRailLocked, type LockedInvoiceRow } from "@/lib/invoice-rail";
import { getLatestSolanaBlockhash } from "@/lib/solana-verifier";
import {
  buildSolanaPaymentTransaction,
  serializeUnsignedTransaction,
} from "@/lib/solana-payment-tx";

/**
 * Solana Pay transaction request.
 *
 * A phone wallet that scans the checkout QR code calls this endpoint: GET for a
 * label and icon, then POST with the payer's account to receive the transaction
 * to sign. Building the transaction here is what lets a QR payment carry both
 * transfers — the merchant's share and the platform fee — instead of sending
 * the whole amount to the merchant as a plain Solana Pay transfer would.
 *
 * The endpoint only describes a payment; the payer still signs it in their own
 * wallet, and the invoice is settled by the on-chain verifier as usual.
 */

export const dynamic = "force-dynamic";

// Wallets call this from their own origin (or from no origin at all).
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
  "Access-Control-Allow-Headers":
    "Content-Type, Authorization, Content-Encoding, Accept-Encoding",
  "Cache-Control": "no-store",
};

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

function appBaseUrl(): string {
  return (process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io").replace(/\/$/, "");
}

async function loadPayableInvoice(invoiceId: string): Promise<
  | { ok: true; invoice: LockedInvoiceRow; merchantName: string }
  | { ok: false; status: number; message: string }
> {
  if (!/^inv_[a-zA-Z0-9]{8,64}$/.test(invoiceId)) {
    return { ok: false, status: 404, message: "Invoice not found." };
  }
  const invoice = await queryOne<InvoiceRow>(
    "SELECT * FROM invoices WHERE id = $1",
    [invoiceId]
  );
  if (!invoice || invoice.network !== "solana" || !isRailLocked(invoice)) {
    return { ok: false, status: 404, message: "Invoice not found." };
  }
  if (Number(invoice.allow_open_amount) === 1) {
    return { ok: false, status: 409, message: "Enter the amount on the payment page first." };
  }
  if (invoice.status === "paid") {
    return { ok: false, status: 409, message: "This invoice is already paid." };
  }
  if (invoice.status !== "pending" || new Date(invoice.expires_at).getTime() <= Date.now()) {
    return { ok: false, status: 410, message: "This invoice has expired. Ask the merchant for a new one." };
  }
  const merchant = await queryOne<{ name: string }>(
    "SELECT name FROM merchants WHERE id = $1",
    [invoice.merchant_id]
  );
  return { ok: true, invoice, merchantName: merchant?.name || "Merchant" };
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ invoice_id: string }> }
) {
  const { invoice_id } = await context.params;
  const loaded = await loadPayableInvoice(invoice_id);
  if (!loaded.ok) return json({ error: loaded.message }, loaded.status);
  return json({
    label: `${loaded.merchantName} via Payvify`,
    icon: `${appBaseUrl()}/logo.svg`,
  });
}

const AccountSchema = z.object({ account: z.string().min(32).max(44) });

export async function POST(
  request: Request,
  context: { params: Promise<{ invoice_id: string }> }
) {
  const ip = extractClientIp(request.headers);
  const limiter = await checkRateLimit(`sol_pay_tx:${ip}`, 40, 60_000);
  if (!limiter.allowed) {
    return json({ error: "Too many requests. Try again in a minute." }, 429);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  const parsed = AccountSchema.safeParse(body);
  if (!parsed.success || !isValidSolanaAddress(parsed.data.account.trim())) {
    return json({ error: "A valid Solana account is required." }, 400);
  }

  const { invoice_id } = await context.params;
  const loaded = await loadPayableInvoice(invoice_id);
  if (!loaded.ok) return json({ error: loaded.message }, loaded.status);

  const { invoice, merchantName } = loaded;
  const pub = await serializeInvoicePublic(invoice, merchantName);
  const currency = invoice.currency;
  if (
    currency !== "SOL" &&
    currency !== "USDC" &&
    currency !== "USDT" &&
    currency !== "EURC"
  ) {
    return json({ error: "Unsupported currency for this invoice." }, 400);
  }

  try {
    const latest = await getLatestSolanaBlockhash();
    const tx = await buildSolanaPaymentTransaction({
      payer: parsed.data.account.trim(),
      merchantWallet: invoice.merchant_wallet,
      treasuryWallet: pub.treasury_wallet || "",
      currency,
      tokenMint: invoice.token_address,
      tokenDecimals: Number(invoice.token_decimals),
      totalUnits: BigInt(invoice.pay_amount_units),
      merchantUnits: BigInt(pub.merchant_amount_units || invoice.pay_amount_units),
      feeUnits: BigInt(pub.fee_amount_units || "0"),
      reference: pub.solana_reference,
      memo: pub.payment_memo,
      recentBlockhash: latest.blockhash,
      lastValidBlockHeight: latest.lastValidBlockHeight,
    });
    return json({
      transaction: await serializeUnsignedTransaction(tx),
      message: `${invoice.pay_amount} ${currency} to ${merchantName} (order ${invoice.order_id})`.slice(0, 120),
    });
  } catch (err) {
    return json(
      {
        error:
          err instanceof Error && /blockhash|RPC/i.test(err.message)
            ? "The Solana network could not be reached. Try again."
            : "Could not prepare the payment. Try again.",
      },
      502
    );
  }
}
