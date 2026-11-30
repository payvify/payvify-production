import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, queryOne, type InvoiceRow } from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { evaluateSuperAdminAccess } from "@/lib/admin-access";
import { WEBHOOK_MAX_ATTEMPTS, dispatchInvoiceWebhook } from "@/lib/webhooks";

const ResendSchema = z.object({
  invoice_id: z.string().min(4),
});

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Each resend makes this server call the merchant's URL and stores a log row.
  const rl = await checkRateLimit(
    `wh_resend:${auth.user.id}`,
    20,
    10 * 60_000
  );
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many webhook resends. Wait a few minutes." },
      { status: 429 }
    );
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

  // Another tenant's invoice is reachable only for a fully unlocked Super Admin
  // (role, 2FA and master PIN), the same bar as every other admin tool.
  const isUnlockedSuperAdmin = evaluateSuperAdminAccess(auth) === null;
  const invoice = await queryOne<InvoiceRow>(
    `SELECT i.* FROM invoices i
     JOIN merchants m ON m.id = i.merchant_id
     WHERE i.id = $1 AND (m.user_id = $2 OR $3::boolean)`,
    [parsed.data.invoice_id, auth.user.id, isUnlockedSuperAdmin]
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
    // Which delivery of this event it was ("attempt 3 of 5"); resends count.
    event: result.event ?? null,
    attempt: result.eventAttempt ?? null,
    max_attempts: WEBHOOK_MAX_ATTEMPTS,
  });
}
