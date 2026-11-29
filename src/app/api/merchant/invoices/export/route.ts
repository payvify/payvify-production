import { getAuthenticatedUser } from "@/lib/auth-server";
import { checkRateLimit, query, type InvoiceRow } from "@/lib/db";
import { ALL_SUPPORTED_NETWORKS, getExplorerTxUrl } from "@/lib/chain-constants";
import { toCsvCell } from "@/lib/csv";

export const dynamic = "force-dynamic";

/**
 * The merchant's whole payment history as CSV, built on the server so it is
 * complete (the dashboard lists only the latest invoices). Payments of the
 * merchant's own fee balance are not customer payments and are left out.
 */

const MAX_ROWS = 50_000;

const HEADERS = [
  "invoice_id",
  "created_at",
  "paid_at",
  "order_id",
  "memo",
  "network",
  "currency",
  "gross_amount_usd",
  "fee_percent",
  "platform_fee_usd",
  "net_received_in_wallet_usd",
  "status",
  "merchant_wallet",
  "payer_wallet",
  "tx_hash",
  "block_explorer_url",
  "pay_amount",
];

export async function GET() {
  const auth = await getAuthenticatedUser();
  if (!auth) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }
  const rl = await checkRateLimit(`invoice_export:${auth.user.id}`, 10, 10 * 60_000);
  if (!rl.allowed) {
    return new Response(JSON.stringify({ error: "Too many exports. Try again in a few minutes." }), {
      status: 429,
      headers: { "Content-Type": "application/json" },
    });
  }

  const rows = await query<InvoiceRow>(
    `SELECT i.* FROM invoices i
     JOIN merchants m ON m.id = i.merchant_id
     WHERE m.user_id = $1 AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
     ORDER BY i.created_at DESC
     LIMIT $2`,
    [auth.user.id, MAX_ROWS]
  );

  const lines = rows.map((inv) =>
    [
      inv.id,
      inv.created_at,
      inv.paid_at || "",
      inv.order_id,
      inv.description || "",
      inv.network ? ALL_SUPPORTED_NETWORKS[inv.network]?.name || inv.network : "Not chosen yet",
      inv.currency ?? "",
      Number(inv.base_amount).toFixed(2),
      Number(inv.fee_percent).toFixed(2),
      inv.fee_amount,
      inv.merchant_amount,
      inv.status,
      inv.merchant_wallet,
      inv.payer_wallet || "",
      inv.tx_hash || "",
      inv.tx_hash && inv.network ? getExplorerTxUrl(inv.network, inv.tx_hash) : "",
      inv.network ? inv.pay_amount : "",
    ]
      .map(toCsvCell)
      .join(",")
  );

  const date = new Date().toISOString().slice(0, 10);
  const safeName = auth.user.username.replace(/[^\p{L}\p{N}_.-]/gu, "_");
  return new Response("﻿" + [HEADERS.join(","), ...lines].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="payvify-ledger-${safeName}-${date}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
