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
  CheckoutPausedError,
  CreateInvoiceSchema,
  createInvoiceForMerchant,
} from "@/lib/invoices";

export async function POST(request: Request) {
  const ip = extractClientIp(request.headers);
  const rl = await checkRateLimit(`api_v1_inv:${ip}`, 120, 60_000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Rate limit exceeded. Try again shortly." },
      { status: 429 }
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
          err instanceof Error ? err.message : "Failed to create invoice.",
      },
      { status: 400 }
    );
  }
}
