import { NextResponse } from "next/server";
import { z } from "zod";
import { queryOne, type MerchantRow } from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth-server";
import {
  BaseCreateInvoiceSchema,
  CheckoutPausedError,
  createInvoiceForMerchant,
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

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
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
    const { responsePayload } = await createInvoiceForMerchant(
      merchant,
      parsed.data
    );
    return NextResponse.json(responsePayload, { status: 201 });
  } catch (err) {
    if (err instanceof CheckoutPausedError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: 503 }
      );
    }
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Failed to generate invoice.",
      },
      { status: 400 }
    );
  }
}
