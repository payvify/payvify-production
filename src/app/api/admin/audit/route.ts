import { NextResponse } from "next/server";
import { z } from "zod";
import {
  logAdminAudit,
  query,
  type AdminAuditLogRow,
  type WebhookLogRow,
} from "@/lib/db";
import { dispatchInvoiceWebhook } from "@/lib/webhooks";
import { verifySuperAdminRequest } from "@/lib/admin-guard";
import { extractClientIp } from "@/lib/security";

export interface AdminWebhookDeliveryView
  extends Omit<WebhookLogRow, "signature"> {
  merchant_name: string;
}

export async function GET(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  const url = new URL(request.url);
  const search = url.searchParams.get("q")?.trim() || "";
  const actionFilter = url.searchParams.get("action")?.trim() || "";
  const format = url.searchParams.get("format")?.trim().toLowerCase() || "";

  const conditions: string[] = [];
  const params: unknown[] = [];

  if (actionFilter && actionFilter !== "ALL") {
    params.push(actionFilter);
    conditions.push(`action = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    const pIdx = params.length;
    conditions.push(
      `(action ILIKE $${pIdx} OR target ILIKE $${pIdx} OR admin_username ILIKE $${pIdx} OR details_json ILIKE $${pIdx})`
    );
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const [failedWebhooks, auditLogs, distinctActions] = await Promise.all([
    query<AdminWebhookDeliveryView>(
      `SELECT w.id, w.invoice_id, w.merchant_id, w.target_url, w.payload_json,
              w.http_status, w.response_body, w.attempt_number, w.success, w.created_at,
              COALESCE(m.name, 'Merchant Store') AS merchant_name
       FROM webhook_logs w
       LEFT JOIN merchants m ON m.id = w.merchant_id
       WHERE w.success = 0
       ORDER BY w.created_at DESC
       LIMIT 100`
    ),
    query<AdminAuditLogRow>(
      `SELECT * FROM admin_audit_logs ${whereClause} ORDER BY created_at DESC LIMIT 300`,
      params
    ),
    query<{ action: string }>(
      "SELECT DISTINCT action FROM admin_audit_logs ORDER BY action ASC"
    ),
  ]);

  if (format === "json") {
    const exportDoc = {
      exported_at: new Date().toISOString(),
      exported_by: guard.auth.user.username,
      filter_action: actionFilter || "ALL",
      filter_query: search || null,
      count: auditLogs.length,
      audit_logs: auditLogs,
    };
    return new NextResponse(JSON.stringify(exportDoc, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="payvify-audit-logs-${new Date().toISOString().slice(0, 10)}.json"`,
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json({
    failed_webhooks: failedWebhooks,
    audit_logs: auditLogs,
    available_actions: distinctActions.map((d) => d.action),
  });
}

const RetryWebhookSchema = z.object({
  invoice_id: z.string().min(4),
});

export async function POST(request: Request) {
  const guard = await verifySuperAdminRequest();
  if (!guard.authorized) return guard.response;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = RetryWebhookSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Valid invoice_id is required." },
      { status: 400 }
    );
  }

  const result = await dispatchInvoiceWebhook(parsed.data.invoice_id);

  await logAdminAudit({
    adminUserId: guard.auth.user.id,
    adminUsername: guard.auth.user.username,
    action: "RETRY_WEBHOOK",
    target: parsed.data.invoice_id,
    details: {
      dispatched: result.dispatched,
      success: result.success,
      http_status: result.httpStatus,
    },
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
  });

  return NextResponse.json(result);
}
