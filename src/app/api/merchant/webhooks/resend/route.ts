import { NextResponse } from "next/server";
import { z } from "zod";
import { queryOne, type InvoiceRow } from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { dispatchInvoiceWebhook } from "@/lib/webhooks";

const ResendSchema = z.object({
  invoice_id: z.string().min(4),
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

  const parsed = ResendSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invoice_id is required." },
      { status: 400 }
    );
  }

  const invoice = await queryOne<InvoiceRow>(
    `SELECT i.* FROM invoices i
     JOIN merchants m ON m.id = i.merchant_id
     WHERE i.id = $1 AND (m.user_id = $2 OR $3 = 'super_admin')`,
    [parsed.data.invoice_id, auth.user.id, auth.user.role]
  );

  if (!invoice) {
    return NextResponse.json(
      { error: "Invoice not found or access denied." },
      { status: 404 }
    );
  }

  const result = await dispatchInvoiceWebhook(invoice.id);
  if (!result.dispatched) {
    return NextResponse.json(
      { error: result.error || "Webhook could not be dispatched." },
      { status: 400 }
    );
  }

  return NextResponse.json({
    dispatched: true,
    success: result.success,
    http_status: result.httpStatus,
    log_id: result.logId,
  });
}
