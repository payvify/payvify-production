#!/usr/bin/env node
// A stand-in for the Payvify API, for testing store plugins without real
// payments. It answers the same routes, with the same JSON shapes, status
// codes and signed webhooks as payvify.io, and adds /__mock/* controls a test
// uses to "pay", expire or tamper with invoices.
//
//   node scripts/plugin-mock-api/server.mjs --port 4101 \
//     --key pvf_live_<48 hex> --secret whsec_<48 hex> [--public-url http://host.docker.internal:4101]
//
// Real routes:
//   POST /api/v1/invoices            header X-Payvify-Key
//     201 with a new invoice, or 200 with the existing one when the same store
//     (API key) repeats the whole request for the same order_id while that
//     invoice is still open (pending and not expired). "The whole request" is
//     every field the API reads: amount, amount_currency, network, currency,
//     allow_open_amount, settlement_mode, callback_url, success_url,
//     description and metadata (objects compared key by key, in any key order).
//     Any difference, for example another callback_url or another metadata
//     value, creates a new invoice. Both answers have the same shape.
//   GET  /api/v1/invoices/{id}       no auth
// Controls (test only):
//   POST /__mock/pay      {invoice_id, network?, currency?, tx_hash?, deliver?: true}
//   POST /__mock/confirming {invoice_id}
//   POST /__mock/expire   {invoice_id, deliver?: false}
//   POST /__mock/expires-in {invoice_id, seconds}   moves expires_at to now + seconds
//   POST /__mock/webhook  {invoice_id, status?, tamper?: "signature"|"stale_timestamp"|"amount"|"invoice_id"|"none", url?}
//   GET  /__mock/invoices          all invoices
//   GET  /__mock/creates           every POST /api/v1/invoices answered 200 or 201: {at, status, order_id, invoice_id}
//   GET  /__mock/deliveries        every webhook sent, with the response
//   POST /__mock/reset
//   GET  /__mock/health
import http from "node:http";
import { createHash, createHmac, randomBytes } from "node:crypto";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, cur, i, arr) => {
    if (cur.startsWith("--")) acc.push([cur.slice(2), arr[i + 1] && !arr[i + 1].startsWith("--") ? arr[i + 1] : "true"]);
    return acc;
  }, [])
);
const PORT = Number(args.port || 4101);
const API_KEY = args.key || "pvf_live_" + "a".repeat(48);
const WEBHOOK_SECRET = args.secret || "whsec_" + "b".repeat(48);
const PUBLIC_URL = (args["public-url"] || `http://127.0.0.1:${PORT}`).replace(/\/$/, "");
const EXPIRY_MINUTES = Number(args["expiry-minutes"] || 30);

const RAILS = {
  base: ["USDC", "USDT", "EURC", "ETH"],
  polygon: ["USDC", "USDT", "POL"],
  arbitrum: ["USDC", "USDT", "ETH"],
  bsc: ["USDC", "USDT", "BNB"],
  solana: ["USDC", "USDT", "EURC", "SOL"],
  bitcoin: ["BTC"],
  litecoin: ["LTC"],
  dogecoin: ["DOGE"],
  tron: ["USDT", "TRX"],
};
const NETWORK_NAMES = {
  base: "Base", polygon: "Polygon", arbitrum: "Arbitrum One", bsc: "BNB Smart Chain", solana: "Solana",
  bitcoin: "Bitcoin", litecoin: "Litecoin", dogecoin: "Dogecoin", tron: "TRON",
};
const PRICES_USD = { USDC: 1, USDT: 1, EURC: 1.08, ETH: 3200, POL: 0.5, BNB: 600, SOL: 150, BTC: 95000, LTC: 90, DOGE: 0.2, TRX: 0.25 };
const EUR_USD = 1.08;

const invoices = new Map();
const deliveries = [];
const creates = [];

const hex = (n) => randomBytes(n).toString("hex");
const nowIso = () => new Date().toISOString();

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve) => {
    let data = "";
    req.on("data", (c) => (data += c));
    req.on("end", () => resolve(data));
  });
}

function issues(field, message, into) {
  (into[field] ||= []).push(message);
}

function validateCreate(body) {
  const out = {};
  if (typeof body.amount !== "number" || !Number.isFinite(body.amount)) issues("amount", "Expected number", out);
  else if (!body.allow_open_amount && body.amount < 0.1) issues("amount", "Amount must be at least 0.1", out);
  else if (body.amount > 10_000_000) issues("amount", "Too big", out);
  if (typeof body.order_id !== "string" || body.order_id.length < 1 || body.order_id.length > 128) issues("order_id", "Expected string of 1-128 characters", out);
  if (body.amount_currency !== undefined && !["USD", "EUR"].includes(body.amount_currency)) issues("amount_currency", "Invalid option", out);
  if (body.network !== undefined && body.network !== null && body.network !== "" && !RAILS[body.network]) issues("network", "Invalid option", out);
  const allCurrencies = new Set(Object.values(RAILS).flat());
  if (body.currency !== undefined && body.currency !== null && body.currency !== "" && !allCurrencies.has(body.currency)) issues("currency", "Invalid option", out);
  if (body.network && body.currency && RAILS[body.network] && !RAILS[body.network].includes(body.currency)) issues("currency", `${body.currency} is not supported on ${body.network}`, out);
  for (const f of ["callback_url", "success_url"]) {
    if (body[f] !== undefined && body[f] !== "" && !/^https?:\/\//.test(String(body[f]))) issues(f, "Invalid URL", out);
  }
  if (body.metadata !== undefined && (typeof body.metadata !== "object" || Array.isArray(body.metadata) || body.metadata === null)) issues("metadata", "Expected object", out);
  if (body.metadata && JSON.stringify(body.metadata).length > 4000) issues("metadata", "Metadata is larger than 4000 characters", out);
  return out;
}

/** Objects with their keys sorted (recursively), so key order never matters. */
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, canonical(value[k])]));
  }
  return value;
}

/**
 * Everything in a create request that decides the invoice, except the store
 * and order_id (compared on their own). Two requests with the same fingerprint
 * ask for the same invoice.
 */
function requestFingerprint(body) {
  const open = Boolean(body.allow_open_amount);
  return JSON.stringify(
    canonical({
      amount: open ? null : Math.round(Number(body.amount) * 100) / 100,
      amount_currency: open ? "USD" : body.amount_currency || "USD",
      network: body.network || null,
      currency: body.currency || null,
      allow_open_amount: open,
      settlement_mode: body.settlement_mode || null,
      callback_url: body.callback_url || null,
      success_url: body.success_url || null,
      description: typeof body.description === "string" && body.description.trim() !== "" ? body.description.trim() : null,
      metadata: body.metadata && typeof body.metadata === "object" ? body.metadata : null,
    })
  );
}

/** The store's open invoice for the same order and the same request, if any. */
function findReplay(store, body, fingerprint) {
  let match = null;
  for (const inv of invoices.values()) {
    if (inv.store !== store || inv.order_id !== body.order_id || inv.status !== "pending") continue;
    if (Date.parse(inv.expires_at) <= Date.now() || inv.fingerprint !== fingerprint) continue;
    if (!match || Date.parse(inv.created_at) > Date.parse(match.created_at)) match = inv;
  }
  return match;
}

/** The answer of POST /api/v1/invoices (201 and 200 have the same shape). */
function createResponse(inv) {
  const top = {
    invoice_id: inv.id,
    order_id: inv.order_id,
    description: inv.description,
    allow_open_amount: inv.allow_open_amount,
    status: inv.status,
    payment_url: `${PUBLIC_URL}/pay/${inv.id}`,
    expires_at: inv.expires_at,
    created_at: inv.created_at,
  };
  if (inv.customer_rail) {
    return {
      ...top,
      checkout_mode: "customer_selects_rail",
      base_amount: inv.base_amount,
      amount_currency: inv.amount_currency,
      requested_amount: inv.requested_amount,
      customer_choice: { network: inv.network_filter, currency: inv.currency_filter, offered: Object.entries(RAILS).flatMap(([n, cs]) => cs.map((c) => ({ network: n, currency: c }))) },
      payment_instructions: null,
    };
  }
  return {
    ...top,
    checkout_mode: "fixed",
    payment_instructions: { network: inv.network, network_name: NETWORK_NAMES[inv.network], currency: inv.currency, base_amount: inv.base_amount, pay_amount: inv.pay_amount },
  };
}

function payAmountFor(baseUsd, currency) {
  const price = PRICES_USD[currency];
  const decimals = ["USDC", "USDT", "EURC"].includes(currency) ? 2 : 8;
  return (baseUsd / price).toFixed(decimals);
}

function publicInvoice(inv) {
  const railSelected = Boolean(inv.network && inv.currency);
  const common = {
    invoice_id: inv.id,
    order_id: inv.order_id,
    description: inv.description,
    allow_open_amount: inv.allow_open_amount,
    merchant_name: "Mock Store",
    status: inv.status,
    checkout_mode: inv.customer_rail ? "customer_selects_rail" : "fixed",
    customer_rail: inv.customer_rail,
    rail_selected: railSelected,
    base_amount: inv.base_amount,
    amount_currency: inv.amount_currency,
    requested_amount: inv.requested_amount,
    paid_at: inv.paid_at,
    expires_at: inv.expires_at,
    created_at: inv.created_at,
  };
  if (!railSelected) {
    return { ...common, customer_choice: { network: inv.network_filter, currency: inv.currency_filter }, network: null, currency: null, pay_amount: null, tx_hash: null };
  }
  return {
    ...common,
    pay_amount: inv.pay_amount,
    currency: inv.currency,
    network: inv.network,
    network_name: NETWORK_NAMES[inv.network],
    fee_percent: 0.5,
    fee_amount: (inv.base_amount * 0.005).toFixed(2),
    merchant_amount: (inv.base_amount * 0.995).toFixed(2),
    settlement_mode: "router_split",
    merchant_wallet: "mock-merchant-wallet",
    tx_hash: inv.tx_hash,
    tx_explorer_url: inv.tx_hash ? `https://explorer.example/tx/${inv.tx_hash}` : null,
    payer_wallet: inv.payer_wallet,
    confirmations: inv.confirmations,
    confirmations_required: 2,
    success_url: inv.success_url,
  };
}

function webhookBody(inv, overrides = {}) {
  return {
    event: `invoice.${overrides.status || inv.status}`,
    invoice_id: inv.id,
    order_id: inv.order_id,
    merchant_id: "mrc_mock000000000000000",
    status: overrides.status || inv.status,
    base_amount: inv.base_amount,
    amount_currency: inv.amount_currency,
    requested_amount: inv.requested_amount,
    pay_amount: inv.pay_amount,
    merchant_amount: (inv.base_amount * 0.995).toFixed(2),
    fee_amount: (inv.base_amount * 0.005).toFixed(2),
    fee_percent: 0.5,
    currency: inv.currency,
    network: inv.network,
    settlement_mode: "router_split",
    merchant_wallet: "mock-merchant-wallet",
    payer_wallet: inv.payer_wallet,
    tx_hash: inv.tx_hash,
    confirmations: inv.confirmations,
    metadata: inv.metadata,
    paid_at: inv.paid_at,
    timestamp: nowIso(),
  };
}

async function deliver(inv, { status, tamper = "none", url } = {}) {
  const target = url || inv.callback_url;
  if (!target) return { delivered: false, error: "no callback_url" };
  const body = webhookBody(inv, { status });
  if (tamper === "stale_timestamp") body.timestamp = new Date(Date.now() - 60 * 60_000).toISOString();
  if (tamper === "amount") {
    // Both amounts change, so the check fails for USD and for EUR invoices.
    body.base_amount = Math.round((inv.base_amount - 1) * 100) / 100;
    if (typeof body.requested_amount === "number") body.requested_amount = Math.round((body.requested_amount - 1) * 100) / 100;
  }
  if (tamper === "invoice_id") body.invoice_id = "inv_" + hex(10);
  const raw = JSON.stringify(body);
  let signature = "sha256=" + createHmac("sha256", WEBHOOK_SECRET).update(raw).digest("hex");
  if (tamper === "signature") signature = "sha256=" + "0".repeat(64);
  const record = { id: "whlog_" + hex(10), invoice_id: inv.id, url: target, tamper, event: body.event, sent_at: nowIso(), http_status: 0, response_body: "" };
  try {
    const r = await fetch(target, {
      method: "POST",
      redirect: "manual",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Payvify-Webhook-Dispatcher/1.0",
        "X-Payvify-Signature": signature,
        "X-Payvify-Event": body.event,
        "X-Payvify-Delivery": record.id,
      },
      body: raw,
      signal: AbortSignal.timeout(8000),
    });
    record.http_status = r.status;
    record.response_body = (await r.text()).slice(0, 1000);
  } catch (e) {
    record.response_body = `error: ${e instanceof Error ? e.message : String(e)}`;
  }
  deliveries.push(record);
  return { delivered: true, ...record };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || "/", "http://localhost");
  const raw = req.method === "POST" ? await readBody(req) : "";
  let body = {};
  if (raw) {
    try {
      body = JSON.parse(raw);
    } catch {
      if (url.pathname === "/api/v1/invoices") return send(res, 400, { error: "Invalid JSON payload." });
      return send(res, 400, { error: "bad json" });
    }
  }

  if (req.method === "POST" && url.pathname === "/api/v1/invoices") {
    const key = String(req.headers["x-payvify-key"] || "");
    if (!key.startsWith("pvf_live_") || key !== API_KEY) return send(res, 401, { error: "Invalid API key." });
    const problems = validateCreate(body);
    if (Object.keys(problems).length) return send(res, 400, { error: "Validation failed", issues: problems });
    // The store is identified by its key; only a digest of it is kept, so listings never show the key.
    const store = createHash("sha256").update(key).digest("hex").slice(0, 16);
    const fingerprint = requestFingerprint(body);
    const replay = findReplay(store, body, fingerprint);
    if (replay) {
      creates.push({ at: nowIso(), status: 200, order_id: replay.order_id, invoice_id: replay.id });
      return send(res, 200, createResponse(replay));
    }
    const amountCurrency = body.amount_currency || "USD";
    const requested = Math.round(Number(body.amount) * 100) / 100;
    const baseUsd = amountCurrency === "EUR" ? Math.round(requested * EUR_USD * 100) / 100 : requested;
    const customerRail = !(body.network && body.currency);
    const created = new Date();
    const inv = {
      id: "inv_" + hex(10),
      order_id: body.order_id,
      description: body.description ?? null,
      allow_open_amount: Boolean(body.allow_open_amount),
      status: "pending",
      base_amount: baseUsd,
      amount_currency: amountCurrency,
      requested_amount: requested,
      customer_rail: customerRail,
      network_filter: body.network || null,
      currency_filter: body.currency || null,
      network: customerRail ? null : body.network,
      currency: customerRail ? null : body.currency,
      pay_amount: customerRail ? null : payAmountFor(baseUsd, body.currency),
      callback_url: body.callback_url || null,
      success_url: body.success_url || null,
      metadata: body.metadata || {},
      tx_hash: null,
      payer_wallet: null,
      confirmations: 0,
      paid_at: null,
      created_at: created.toISOString(),
      expires_at: new Date(created.getTime() + EXPIRY_MINUTES * 60_000).toISOString(),
      store,
      fingerprint,
    };
    invoices.set(inv.id, inv);
    creates.push({ at: nowIso(), status: 201, order_id: inv.order_id, invoice_id: inv.id });
    return send(res, 201, createResponse(inv));
  }

  const getMatch = url.pathname.match(/^\/api\/v1\/invoices\/([^/]+)$/);
  if (req.method === "GET" && getMatch) {
    const inv = invoices.get(getMatch[1]);
    if (!inv) return send(res, 404, { error: "Invoice not found." });
    if (inv.status === "pending" && Date.parse(inv.expires_at) < Date.now()) inv.status = "expired";
    return send(res, 200, publicInvoice(inv));
  }

  if (req.method === "GET" && url.pathname.startsWith("/pay/")) {
    res.writeHead(200, { "Content-Type": "text/html" });
    return res.end(`<!doctype html><title>Mock checkout</title><h1>Mock checkout ${url.pathname.slice(5)}</h1>`);
  }

  // ---- controls ----
  if (url.pathname === "/__mock/health") return send(res, 200, { ok: true, invoices: invoices.size, deliveries: deliveries.length });
  if (url.pathname === "/__mock/invoices") return send(res, 200, [...invoices.values()]);
  if (url.pathname === "/__mock/deliveries") return send(res, 200, deliveries);
  if (url.pathname === "/__mock/creates") return send(res, 200, creates);
  if (req.method === "POST" && url.pathname === "/__mock/reset") {
    invoices.clear();
    deliveries.length = 0;
    creates.length = 0;
    return send(res, 200, { ok: true });
  }
  const inv = body.invoice_id ? invoices.get(body.invoice_id) : null;
  if (req.method === "POST" && url.pathname.startsWith("/__mock/") && !inv) return send(res, 404, { error: "unknown invoice_id" });
  if (req.method === "POST" && url.pathname === "/__mock/pay") {
    if (!inv.network || !inv.currency) {
      inv.network = body.network || "base";
      inv.currency = body.currency || (RAILS[inv.network] || ["USDC"])[0];
      inv.pay_amount = payAmountFor(inv.base_amount, inv.currency);
    }
    inv.status = "paid";
    inv.tx_hash = body.tx_hash || "0x" + hex(32);
    inv.payer_wallet = "mock-payer-wallet";
    inv.confirmations = 3;
    inv.paid_at = nowIso();
    const result = body.deliver === false ? null : await deliver(inv);
    return send(res, 200, { invoice: inv, delivery: result });
  }
  if (req.method === "POST" && url.pathname === "/__mock/confirming") {
    inv.status = "confirming";
    inv.tx_hash = inv.tx_hash || "0x" + hex(32);
    inv.confirmations = 1;
    return send(res, 200, { invoice: inv });
  }
  if (req.method === "POST" && url.pathname === "/__mock/expire") {
    inv.status = "expired";
    const result = body.deliver ? await deliver(inv) : null;
    return send(res, 200, { invoice: inv, delivery: result });
  }
  if (req.method === "POST" && url.pathname === "/__mock/expires-in") {
    const seconds = Number(body.seconds);
    if (!Number.isFinite(seconds)) return send(res, 400, { error: "seconds must be a number" });
    inv.expires_at = new Date(Date.now() + seconds * 1000).toISOString();
    return send(res, 200, { invoice: inv });
  }
  if (req.method === "POST" && url.pathname === "/__mock/webhook") {
    const result = await deliver(inv, { status: body.status, tamper: body.tamper, url: body.url });
    return send(res, 200, result);
  }
  return send(res, 404, { error: "not found" });
});

server.listen(PORT, "0.0.0.0", () => {
  // With --port 0 the system picks a free port; the line names the real one.
  console.log(`payvify mock api on :${server.address().port} (public ${PUBLIC_URL})`);
});
