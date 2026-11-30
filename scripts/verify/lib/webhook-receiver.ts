/**
 * A merchant's webhook endpoint, for tests: a local HTTP server that records
 * every delivery, and the checks a careful merchant makes on one.
 *
 * The signature is recomputed here with node:crypto, independently of the
 * application's signWebhookPayload, so a check that passes proves the
 * documented contract (HMAC-SHA256 of the raw body, keyed with the whole
 * whsec_ secret, sent as "sha256=<lowercase hex>"), not just agreement of the
 * code with itself.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server } from "node:http";

/** The webhook body's keys, in the order of the contract (webhooks.ts InvoiceWebhookPayload). */
export const WEBHOOK_PAYLOAD_KEYS = [
  "event",
  "invoice_id",
  "order_id",
  "merchant_id",
  "status",
  "base_amount",
  "amount_currency",
  "requested_amount",
  "pay_amount",
  "merchant_amount",
  "fee_amount",
  "fee_percent",
  "currency",
  "network",
  "settlement_mode",
  "merchant_wallet",
  "payer_wallet",
  "tx_hash",
  "confirmations",
  "metadata",
  "paid_at",
  "timestamp",
] as const;

export const WEBHOOK_USER_AGENT = "Payvify-Webhook-Dispatcher/1.0";
export const DELIVERY_ID_PATTERN = /^whlog_[0-9a-f]{20}$/;
export const INVOICE_ID_PATTERN = /^inv_[0-9a-f]{20}$/;
const EVENTS = new Set(["invoice.pending", "invoice.confirming", "invoice.paid", "invoice.expired"]);

export interface ReceivedDelivery {
  method: string;
  path: string;
  /** Header names in lower case. */
  headers: Record<string, string>;
  rawBody: string;
  receivedAt: number;
}

/** The signature header a receiver should expect for this raw body and secret. */
export function expectedSignature(rawBody: string, secret: string): string {
  return `sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`;
}

/** Constant-time comparison of two signature header values. */
export function signaturesMatch(a: string, b: string): boolean {
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface DeliveryExpectations {
  secret: string;
  event?: string;
  invoiceId?: string;
  /** Milliseconds since epoch to judge `timestamp` against (default: when it was received). */
  now?: number;
  /** Allowed distance between `timestamp` and now (default 5 minutes). */
  maxSkewMs?: number;
}

export interface DeliveryInspection {
  ok: boolean;
  problems: string[];
  payload: Record<string, unknown> | null;
}

/** Everything a merchant should check on a delivery; an empty problem list means it passes. */
export function inspectWebhookDelivery(delivery: ReceivedDelivery, expect: DeliveryExpectations): DeliveryInspection {
  const problems: string[] = [];
  const h = delivery.headers;
  if (delivery.method !== "POST") problems.push(`method is ${delivery.method}, not POST`);
  if (!/^application\/json\b/i.test(h["content-type"] || "")) problems.push(`Content-Type is "${h["content-type"] || ""}", not application/json`);
  if ((h["user-agent"] || "") !== WEBHOOK_USER_AGENT) problems.push(`User-Agent is "${h["user-agent"] || ""}", not ${WEBHOOK_USER_AGENT}`);

  const signature = h["x-payvify-signature"] || "";
  if (!/^sha256=[0-9a-f]{64}$/.test(signature)) problems.push(`X-Payvify-Signature "${signature.slice(0, 20)}..." is not sha256=<64 lowercase hex>`);
  else if (!signaturesMatch(signature, expectedSignature(delivery.rawBody, expect.secret))) {
    problems.push("X-Payvify-Signature does not match HMAC-SHA256 of the raw body with the store's webhook secret");
  }
  const deliveryId = h["x-payvify-delivery"] || "";
  if (!DELIVERY_ID_PATTERN.test(deliveryId)) problems.push(`X-Payvify-Delivery "${deliveryId}" is not whlog_ + 20 hex characters`);
  const length = h["content-length"];
  if (length !== undefined && Number(length) !== Buffer.byteLength(delivery.rawBody, "utf8")) {
    problems.push(`Content-Length ${length} differs from the body's ${Buffer.byteLength(delivery.rawBody, "utf8")} bytes`);
  }

  let payload: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = JSON.parse(delivery.rawBody);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) payload = parsed as Record<string, unknown>;
    else problems.push("the body is not a JSON object");
  } catch {
    problems.push("the body is not JSON");
  }

  const eventHeader = h["x-payvify-event"] || "";
  if (!EVENTS.has(eventHeader)) problems.push(`X-Payvify-Event "${eventHeader}" is not one of ${[...EVENTS].join(", ")}`);
  if (expect.event && eventHeader !== expect.event) problems.push(`X-Payvify-Event is ${eventHeader}, expected ${expect.event}`);

  if (payload) {
    const keys = Object.keys(payload);
    if (keys.join(",") !== WEBHOOK_PAYLOAD_KEYS.join(",")) {
      const missing = WEBHOOK_PAYLOAD_KEYS.filter((k) => !keys.includes(k));
      const extra = keys.filter((k) => !(WEBHOOK_PAYLOAD_KEYS as readonly string[]).includes(k));
      problems.push(
        `body keys differ from the contract${missing.length ? `; missing ${missing.join(", ")}` : ""}${extra.length ? `; extra ${extra.join(", ")}` : ""}${!missing.length && !extra.length ? "; order differs" : ""}`
      );
    }
    if (payload.event !== eventHeader) problems.push(`body event ${String(payload.event)} differs from X-Payvify-Event ${eventHeader}`);
    if (payload.event !== `invoice.${String(payload.status)}`) problems.push(`event ${String(payload.event)} does not match status ${String(payload.status)}`);
    if (typeof payload.invoice_id !== "string" || !INVOICE_ID_PATTERN.test(payload.invoice_id)) problems.push(`invoice_id ${String(payload.invoice_id)} is not inv_ + 20 hex`);
    if (expect.invoiceId && payload.invoice_id !== expect.invoiceId) problems.push(`invoice_id is ${String(payload.invoice_id)}, expected ${expect.invoiceId}`);
    if (typeof payload.base_amount !== "number" || !Number.isFinite(payload.base_amount)) problems.push("base_amount is not a number");
    if (payload.amount_currency !== "USD" && payload.amount_currency !== "EUR") problems.push(`amount_currency ${String(payload.amount_currency)} is not USD or EUR`);
    if (payload.requested_amount !== null && typeof payload.requested_amount !== "number") problems.push("requested_amount is neither a number nor null");
    for (const key of ["pay_amount", "merchant_amount", "fee_amount", "order_id", "merchant_id", "merchant_wallet"] as const) {
      if (typeof payload[key] !== "string") problems.push(`${key} is not a string`);
    }
    if (typeof payload.fee_percent !== "number") problems.push("fee_percent is not a number");
    if (typeof payload.confirmations !== "number") problems.push("confirmations is not a number");
    if (!payload.metadata || typeof payload.metadata !== "object" || Array.isArray(payload.metadata)) problems.push("metadata is not an object");
    const ts = typeof payload.timestamp === "string" ? Date.parse(payload.timestamp) : Number.NaN;
    if (!Number.isFinite(ts)) problems.push("timestamp is not an ISO date");
    else {
      const now = expect.now ?? delivery.receivedAt;
      const skew = Math.abs(now - ts);
      if (skew > (expect.maxSkewMs ?? 5 * 60_000)) problems.push(`timestamp is ${Math.round(skew / 1000)} s away from the time of receipt`);
    }
    if (payload.status === "paid" && (typeof payload.tx_hash !== "string" || !payload.tx_hash)) problems.push("a paid invoice's webhook has no tx_hash");
    if (payload.status === "paid" && (typeof payload.paid_at !== "string" || !Number.isFinite(Date.parse(payload.paid_at)))) problems.push("a paid invoice's webhook has no paid_at date");
  }
  return { ok: problems.length === 0, problems, payload };
}

export interface WebhookReceiver {
  url: string;
  deliveries: ReceivedDelivery[];
  /** How the next deliveries are answered (default 200 {"received":true}). */
  setResponder(responder: (delivery: ReceivedDelivery) => { status: number; body?: string }): void;
  close(): Promise<void>;
}

function readBody(req: IncomingMessage, limit = 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        reject(new Error("body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/** Starts a receiver on 127.0.0.1 (a free port). */
export async function startWebhookReceiver(path = "/payvify-webhook"): Promise<WebhookReceiver> {
  const deliveries: ReceivedDelivery[] = [];
  let responder: (delivery: ReceivedDelivery) => { status: number; body?: string } = () => ({
    status: 200,
    body: JSON.stringify({ received: true }),
  });
  const server: Server = createServer(async (req, res) => {
    let rawBody = "";
    try {
      rawBody = await readBody(req);
    } catch {
      res.statusCode = 413;
      res.end();
      return;
    }
    const headers: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (typeof v === "string") headers[k.toLowerCase()] = v;
      else if (Array.isArray(v)) headers[k.toLowerCase()] = v.join(", ");
    }
    const delivery: ReceivedDelivery = { method: req.method || "", path: req.url || "", headers, rawBody, receivedAt: Date.now() };
    deliveries.push(delivery);
    const answer = responder(delivery);
    res.statusCode = answer.status;
    res.setHeader("Content-Type", "application/json");
    res.end(answer.body ?? "");
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}${path}`,
    deliveries,
    setResponder(next) {
      responder = next;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}
