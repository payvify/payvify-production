import { NextResponse } from "next/server";
import { z } from "zod";
import { queryOne, checkRateLimit, type InvoiceRow, type MerchantRow } from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { CheckoutPausedError, createInvoiceForMerchant } from "@/lib/invoices";
import {
  getFeeBalanceForUser,
  listFeeLedgerForUser,
} from "@/lib/fee-ledger-store";
import {
  FEE_BALANCE_MIN_PAYMENT_USD,
  FEE_SETTLEMENT_ORDER_PREFIX,
} from "@/lib/fee-ledger";
import { getRuntimeConfig } from "@/lib/runtime-config";

export const dynamic = "force-dynamic";

const PAYMENT_NETWORKS = ["base", "polygon", "arbitrum", "bsc"] as const;

/** The signed-in merchant's fee balance, whether it pauses anything, and its history. */
export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [state, entries, runtime] = await Promise.all([
    getFeeBalanceForUser(auth.user.id),
    listFeeLedgerForUser(auth.user.id, 20),
    getRuntimeConfig(),
  ]);

  return NextResponse.json({
    balance_usd: state.balanceUsd,
    limit_usd: state.limitUsd,
    blocked: state.blocked,
    payable: state.payable,
    min_payment_usd: FEE_BALANCE_MIN_PAYMENT_USD,
    fee_percent: runtime.effectiveFeePercent,
    payment_networks: PAYMENT_NETWORKS.filter(
      (network) => runtime.chainEnabled[network]
    ),
    payment_currencies: ["USDC", "USDT"],
    entries,
  });
}

const PayFeeBalanceSchema = z.object({
  network: z.enum(PAYMENT_NETWORKS),
  currency: z.enum(["USDC", "USDT"]),
});

/**
 * Opens an invoice for the whole balance, paid straight into the platform
 * treasury. When it is confirmed on-chain the balance is credited by the same
 * statement that marks the invoice paid.
 */
export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limiter = await checkRateLimit(`fee_pay:${auth.user.id}`, 10, 10 * 60 * 1000);
  if (!limiter.allowed) {
    return NextResponse.json(
      { error: "Too many attempts. Try again in a few minutes." },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = PayFeeBalanceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Choose a network and USDC or USDT." },
      { status: 400 }
    );
  }

  const state = await getFeeBalanceForUser(auth.user.id);
  if (!state.payable) {
    return NextResponse.json(
      {
        error: `Nothing to pay yet: the balance is $${state.balanceUsd.toFixed(2)} and can be paid from $${FEE_BALANCE_MIN_PAYMENT_USD.toFixed(2)}.`,
      },
      { status: 400 }
    );
  }

  const merchant = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1",
    [auth.user.id]
  );
  if (!merchant) {
    return NextResponse.json({ error: "Merchant store not found." }, { status: 404 });
  }

  const baseUrl = (
    process.env.NEXT_PUBLIC_APP_URL || "https://payvify.io"
  ).replace(/\/$/, "");

  // One open payment per network and currency: asking twice returns the same one.
  const open = await queryOne<InvoiceRow>(
    `SELECT i.* FROM invoices i
     JOIN merchants m ON m.id = i.merchant_id
     WHERE m.user_id = $1
       AND i.kind = 'fee_settlement'
       AND i.status IN ('pending', 'confirming')
       AND i.network = $2 AND i.currency = $3
       AND i.expires_at > $4
     ORDER BY i.created_at DESC LIMIT 1`,
    [auth.user.id, parsed.data.network, parsed.data.currency, new Date().toISOString()]
  );
  if (open) {
    return NextResponse.json({
      invoice_id: open.id,
      payment_url: `${baseUrl}/pay/${open.id}`,
      amount_usd: Number(open.base_amount),
      reused: true,
    });
  }

  // Rounded up to the cent, so paying it leaves nothing behind.
  const amount = Math.ceil(state.balanceUsd * 100 - 1e-9) / 100;

  try {
    const { responsePayload } = await createInvoiceForMerchant(
      merchant,
      {
        amount,
        currency: parsed.data.currency,
        network: parsed.data.network,
        order_id: `${FEE_SETTLEMENT_ORDER_PREFIX}${Date.now().toString(36).toUpperCase()}`,
        description: "Payvify fee balance",
        success_url: `${baseUrl}/dashboard`,
        metadata: { source: "fee_balance_payment" },
      },
      { feeSettlement: true }
    );
    return NextResponse.json(
      {
        invoice_id: responsePayload.invoice_id,
        payment_url: responsePayload.payment_url,
        amount_usd: amount,
        reused: false,
      },
      { status: 201 }
    );
  } catch (err) {
    const status = err instanceof CheckoutPausedError ? 503 : 400;
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Could not open the fee payment.",
      },
      { status }
    );
  }
}
