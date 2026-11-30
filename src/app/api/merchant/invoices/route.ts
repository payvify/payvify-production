import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, queryOne, type MerchantRow } from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth-server";
import {
  BaseCreateInvoiceSchema,
  createInvoiceForMerchant,
  invoiceErrorResponse,
} from "@/lib/invoices";

const DashboardInvoiceSchema = BaseCreateInvoiceSchema.extend({
  merchant_id: z.string().min(4),
}).superRefine((val, ctx) => {
  if (!val.allow_open_amount && val.amount < 0.1) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["amount"],
      message: "Invoice amount is below minimum threshold.",
    });
  }
});

/** Invoices one signed-in user may create per minute from the dashboard. */
const DASHBOARD_INVOICES_PER_MINUTE = 60;

/**
 * Creates an invoice from the dashboard for one of the signed-in user's
 * stores. Asking again for an order that still has an open invoice with the
 * same amount and payment method returns that invoice (200) instead of a
 * second one (201), as the API does.
 */
export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const limiter = await checkRateLimit(
    `merchant_invoices:${auth.user.id}`,
    DASHBOARD_INVOICES_PER_MINUTE,
    60_000
  );
  if (!limiter.allowed) {
    return NextResponse.json(
      { error: "Too many invoices in a minute. Wait a moment and try again." },
      {
        status: 429,
        headers: {
          "Retry-After": String(Math.max(1, Math.ceil((limiter.resetAt - Date.now()) / 1000))),
        },
      }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = DashboardInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    const firstIssue =
      Object.values(parsed.error.flatten().fieldErrors).flat()[0] ||
      "Invalid invoice parameters.";
    return NextResponse.json({ error: firstIssue }, { status: 400 });
  }

  const merchant = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1 AND user_id = $2",
    [parsed.data.merchant_id, auth.user.id]
  );

  if (!merchant) {
    return NextResponse.json(
      { error: "Merchant store not found." },
      { status: 404 }
    );
  }

  try {
    const { responsePayload, reused } = await createInvoiceForMerchant(
      merchant,
      parsed.data,
      { reuseOpenOrderInvoice: true }
    );
    return NextResponse.json(responsePayload, { status: reused ? 200 : 201 });
  } catch (err) {
    const { status, body: errorBody } = invoiceErrorResponse(err, "Failed to generate invoice.");
    return NextResponse.json(errorBody, { status });
  }
}
