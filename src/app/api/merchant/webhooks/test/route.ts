import { NextResponse } from "next/server";
import { z } from "zod";
import { checkRateLimit, logSecurityEvent, queryOne, type MerchantRow } from "@/lib/db";
import { getAuthenticatedUser } from "@/lib/auth-server";
import { decryptAesGcm, extractClientIp } from "@/lib/security";
import { getRuntimeConfig } from "@/lib/runtime-config";
import {
  TEST_WEBHOOK_EVENT,
  buildTestWebhookPayload,
  deliverTestWebhook,
  generateTestDeliveryId,
  urlHostForLog,
} from "./test-webhook";

/**
 * POST {store_id}: sends a signed sample `invoice.paid` webhook to the store's
 * saved webhook URL and returns what the endpoint answered. 10 per 10 minutes
 * per account. Recorded in security_logs (MERCHANT_WEBHOOK_TEST_SENT), not in
 * webhook_logs: those rows must point at a real invoice, and a test must not
 * count towards any invoice's delivery attempts.
 */

export const dynamic = "force-dynamic";
// The merchant's endpoint has up to 8 seconds to answer.
export const maxDuration = 30;

const TEST_LIMIT = 10;
const TEST_WINDOW_MS = 10 * 60_000;

const TestWebhookSchema = z.object({
  store_id: z.string().trim().min(4, "store_id is required.").max(64, "store_id is not valid."),
});

export async function POST(request: Request) {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Each test makes this server call the merchant's URL.
  const limiter = await checkRateLimit(`wh_test:${auth.user.id}`, TEST_LIMIT, TEST_WINDOW_MS);
  if (!limiter.allowed) {
    const retryAfter = Math.max(1, Math.ceil((limiter.resetAt - Date.now()) / 1000));
    return NextResponse.json(
      { error: "Too many test webhooks. You can send 10 every 10 minutes; wait a few minutes and try again." },
      { status: 429, headers: { "Retry-After": String(retryAfter) } }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = TestWebhookSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "store_id is required." },
      { status: 400 }
    );
  }

  const store = await queryOne<MerchantRow>(
    "SELECT * FROM merchants WHERE id = $1 AND user_id = $2",
    [parsed.data.store_id, auth.user.id]
  );
  if (!store) {
    return NextResponse.json({ error: "Store not found." }, { status: 404 });
  }

  const targetUrl = (store.callback_url || "").trim();
  if (!targetUrl) {
    return NextResponse.json(
      {
        error: "This store has no webhook URL yet. Enter one, save it, then send the test.",
        code: "NO_CALLBACK_URL",
      },
      { status: 400 }
    );
  }

  let secret: string;
  try {
    secret = decryptAesGcm(store.webhook_secret_encrypted);
  } catch {
    return NextResponse.json(
      { error: "The webhook secret of this store could not be read. Rotate it, then send the test again." },
      { status: 500 }
    );
  }

  const runtime = await getRuntimeConfig();
  const nowIso = new Date().toISOString();
  const payload = buildTestWebhookPayload({
    storeId: store.id,
    merchantWallet: store.wallet_base,
    feePercent: runtime.effectiveFeePercent,
    confirmations: runtime.confirmationsRequired.base,
    nowIso,
  });
  const deliveryId = generateTestDeliveryId();
  const result = await deliverTestWebhook({ url: targetUrl, secret, payload, deliveryId });

  await logSecurityEvent({
    userId: auth.user.id,
    eventType: "MERCHANT_WEBHOOK_TEST_SENT",
    ipAddress: extractClientIp(request.headers),
    userAgent: request.headers.get("user-agent"),
    severity: "info",
    details: `Sent a test ${TEST_WEBHOOK_EVENT} webhook for store "${store.name}" (${store.id}) to ${urlHostForLog(targetUrl)}: ${
      result.httpStatus ? `HTTP ${result.httpStatus}` : "no response"
    } in ${result.durationMs} ms.`,
  });

  return NextResponse.json({
    sent: true,
    success: result.success,
    http_status: result.httpStatus,
    response_excerpt: result.responseExcerpt,
    duration_ms: result.durationMs,
    event: TEST_WEBHOOK_EVENT,
    invoice_id: payload.invoice_id,
    delivery_id: deliveryId,
    target_url: targetUrl,
    payload: result.body,
  });
}
