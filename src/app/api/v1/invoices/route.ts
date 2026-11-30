import { NextResponse } from "next/server";
import {
  checkRateLimit,
  logSecurityEvent,
  queryOne,
  type MerchantRow,
  type UserRow,
} from "@/lib/db";
import {
  sha256Hex,
  timingSafeEqualStrings,
  extractClientIp,
} from "@/lib/security";
import {
  CreateInvoiceSchema,
  createInvoiceForMerchant,
  invoiceErrorResponse,
} from "@/lib/invoices";

function retryAfterSeconds(resetAt: number): string {
  return String(Math.max(1, Math.ceil((resetAt - Date.now()) / 1000)));
}

/**
 * Creates an invoice for the store that owns the API key.
 *
 * Idempotent per request: while the store has an open invoice (pending, not
 * expired) made by the same request, that invoice is returned with 200
 * instead of a second one being created (201). The whole request must match:
 * order_id, amount, amount_currency, network and currency (or the same
 * customer-choice limits), callback_url, success_url, description and
 * metadata. Two shops sharing one key send their own callback URLs, so they
 * never get each other's invoice for the same order number.
 */
export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`api_v1_inv:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again shortly." },
      { status: 429, headers: { "Retry-After": retryAfterSeconds(rl.resetAt) } }
    );
  }

  const apiKey = request.headers.get("x-payvify-key")?.trim();
  if (!apiKey || !apiKey.startsWith("pvf_live_")) {
    return NextResponse.json(
      {
        error:
          "Missing or invalid X-Payvify-Key header. Provide your Merchant Store API Key (pvf_live_...).",
      },
      { status: 401 }
    );
  }

  const keyHash = sha256Hex(apiKey);
  const merchant = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE api_key_hash = $1",
    [keyHash]
  );

  if (!merchant || !timingSafeEqualStrings(merchant.api_key_hash, keyHash)) {
    await logSecurityEvent({
      eventType: "INVALID_MERCHANT_API_KEY",
      ipAddress: ip,
      userAgent: request.headers.get("user-agent"),
      severity: "warning",
      details: "Failed POST /api/v1/invoices authentication attempt.",
    });
    return NextResponse.json(
      { error: "Invalid X-Payvify-Key." },
      { status: 401 }
    );
  }

  const owner = await queryOne<Pick<UserRow, "id" | "status">>(
    "SELECT id, status FROM users WHERE id = $1",
    [merchant.user_id]
  );

  if (!owner || owner.status !== "active") {
    return NextResponse.json(
      { error: "Merchant account is suspended or inactive." },
      { status: 403 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload." },
      { status: 400 }
    );
  }

  const parsed = CreateInvoiceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: "Validation failed",
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 }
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
    const { status, body: errorBody } = invoiceErrorResponse(err, "Failed to create invoice.");
    return NextResponse.json(errorBody, { status });
  }
}
