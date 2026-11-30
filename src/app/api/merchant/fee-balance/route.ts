import { NextResponse } from "next/server";
import { z } from "zod";
import {
  checkRateLimit,
  logSecurityEvent,
  queryOne,
  type InvoiceRow,
  type MerchantRow,
} from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth-server";
import {
  createInvoiceForMerchant,
  invoiceErrorResponse,
  listFeeSettlementOptions,
} from "@/lib/invoices";
import {
  getFeeBalanceForUser,
  listFeeLedgerForUser,
} from "@/lib/fee-ledger-store";
import {
  FEE_BALANCE_MIN_PAYMENT_USD,
  FEE_SETTLEMENT_ORDER_PREFIX,
} from "@/lib/fee-ledger";
import { getRuntimeConfig } from "@/lib/runtime-config";
import { extractClientIp } from "@/lib/security";

export const dynamic = "force-dynamic";

type FeeSettlementOption = Awaited<ReturnType<typeof listFeeSettlementOptions>>[number];

/** The networks and coins the balance can be paid with now; none when they cannot be read. */
async function loadPaymentOptions(): Promise<FeeSettlementOption[]> {
  try {
    return await listFeeSettlementOptions();
  } catch (err) {
    console.error(
      "[Payvify] Fee settlement options unavailable:",
      err instanceof Error ? err.message : err
    );
    return [];
  }
}

/**
 * The signed-in merchant's fee balance, whether it pauses anything, how it can
 * be paid and its last 20 ledger entries.
 *
 * `limit_usd` is this account's limit and `limit_source` where it comes from:
 * "default" the platform-wide limit, "custom" a limit Payvify set for this
 * account.
 * `payment_options` lists the networks and coins accepted for a fee payment
 * (only networks that are on and have a real platform address).
 * `payment_networks` and `payment_currencies` are the older flat form of the
 * same list.
 */
export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [state, entries, runtime, options] = await Promise.all([
    getFeeBalanceForUser(auth.user.id),
    listFeeLedgerForUser(auth.user.id, 20),
    getRuntimeConfig(),
    loadPaymentOptions(),
  ]);

  const feeCharged = runtime.effectiveFeePercent > 0;

  return NextResponse.json(
    {
      balance_usd: state.balanceUsd,
      limit_usd: state.limitUsd,
      limit_source: state.limitSource,
      blocked: state.blocked,
      payable: state.payable,
      min_payment_usd: FEE_BALANCE_MIN_PAYMENT_USD,
      fee_percent: runtime.effectiveFeePercent,
      payment_options: options,
      payment_networks: options.map((option) => option.network),
      payment_currencies: [...new Set(options.flatMap((option) => option.currencies))],
      // Whether these rails carry the fee on-chain now, so they are not paused
      // by the balance (Solana with a treasury). Bitcoin never is: its checkout
      // QR pays the merchant in one output, so the fee goes on the balance and
      // Bitcoin pauses at the limit in both fee modes.
      fee_on_chain: {
        bitcoin: false,
        solana: feeCharged && Boolean(runtime.treasuries.solana),
      },
      entries,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}

const PayFeeBalanceSchema = z.object({
  network: z.string().trim().min(1).max(32),
  currency: z.string().trim().min(1).max(10),
});

/**
 * Opens an invoice for the whole balance, paid straight into the platform
 * treasury on one of the offered networks and coins. When it is confirmed
 * on-chain the balance is credited by the same statement that marks the
 * invoice paid.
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
      { error: "Choose a network and a coin to pay with." },
      { status: 400 }
    );
  }

  const options = await loadPaymentOptions();
  if (options.length === 0) {
    return NextResponse.json(
      {
        error:
          "The fee balance cannot be paid online right now. Contact support and we will help you settle it.",
      },
      { status: 503 }
    );
  }
  const network = parsed.data.network.toLowerCase();
  const currency = parsed.data.currency.toUpperCase();
  const option = options.find((o) => o.network === network);
  const coin = option?.currencies.find((c) => c === currency);
  if (!option || !coin) {
    const offered = options
      .map((o) => `${o.currencies.join(" or ")} on ${o.network_name}`)
      .join("; ");
    return NextResponse.json(
      { error: `That network and coin cannot be used for the fee balance. Pay with ${offered}.` },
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
    [auth.user.id, option.network, coin, new Date().toISOString()]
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
        currency: coin,
        network: option.network,
        order_id: `${FEE_SETTLEMENT_ORDER_PREFIX}${Date.now().toString(36).toUpperCase()}`,
        description: "Payvify fee balance",
        success_url: `${baseUrl}/dashboard`,
        metadata: { source: "fee_balance_payment" },
      },
      { feeSettlement: true }
    );

    try {
      await logSecurityEvent({
        userId: auth.user.id,
        eventType: "FEE_BALANCE_PAYMENT_OPENED",
        ipAddress: extractClientIp(request.headers),
        userAgent: request.headers.get("user-agent"),
        severity: "info",
        details: `Fee balance payment ${responsePayload.invoice_id} opened: $${amount.toFixed(2)} in ${coin} on ${option.network}.`,
      });
    } catch {
      // The log is a record only; the payment is already open.
    }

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
    // Known refusals keep their message and code; anything unexpected (a
    // database or network failure) is logged and answered generically.
    const { status, body } = invoiceErrorResponse(err, "Could not open the fee payment.");
    return NextResponse.json(body, { status });
  }
}
