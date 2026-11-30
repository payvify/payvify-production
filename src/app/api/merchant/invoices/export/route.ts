import { checkRateLimit } from "@/lib/db";
import { getMerchantContext } from "@/lib/merchant-scope";
import { toCsvRow } from "@/lib/csv";
import {
  EXPORT_CSV_HEADERS,
  attachmentContentDisposition,
  exportCsvValues,
  ledgerExportFileNames,
  loadExportRows,
  parsePaymentFilters,
  searchParamsToRecord,
} from "@/lib/merchant-analytics";

export const dynamic = "force-dynamic";

/**
 * The merchant's payment history as CSV, built on the server so it is complete
 * (the dashboard lists one page at a time). It takes the same filters as
 * /dashboard/payments (q, status, store, network, coin, from, to, sort) and
 * covers only the merchant's own stores: a store id from the query counts only
 * when the merchant owns it. Fee balance payments and Base Sepolia test
 * invoices are not customer payments and are left out.
 *
 * Columns: the 17 historical columns keep their order and meaning; the store
 * name, the stated currency and amount, the fee-balance accrual, the white-label
 * surcharge, the total fees and the net follow. For paid invoices
 * gross_amount_usd - total_fees_usd = net_usd. Every cell goes through the CSV
 * formula-injection guard (csv.ts).
 *
 * The file is named after the username, which may hold letters of any script:
 * the header carries an ASCII fallback name plus the UTF-8 name in filename*
 * (a header value outside Latin-1 would make the response fail).
 */

const MAX_ROWS = 50_000;

function jsonError(status: number, error: string, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error }), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

export async function GET(request: Request) {
  const ctx = await getMerchantContext();
  if (!ctx) return jsonError(401, "Unauthorized");

  const rl = await checkRateLimit(`invoice_export:${ctx.auth.user.id}`, 10, 10 * 60_000);
  if (!rl.allowed) {
    const retryAfter = Math.max(1, Math.ceil((rl.resetAt - Date.now()) / 1000));
    return jsonError(429, "Too many exports. Try again in a few minutes.", { "Retry-After": String(retryAfter) });
  }

  const url = new URL(request.url);
  const parsed = parsePaymentFilters(searchParamsToRecord(url.searchParams));
  const filters = { ...parsed, store: ctx.storeIds.includes(parsed.store) ? parsed.store : "" };
  const scope = filters.store ? [filters.store] : ctx.storeIds;

  // One row more than the cap tells whether the file was cut.
  const rows = await loadExportRows(scope, filters, MAX_ROWS + 1);
  const truncated = rows.length > MAX_ROWS;
  const lines = (truncated ? rows.slice(0, MAX_ROWS) : rows).map((row) => toCsvRow(exportCsvValues(row)));

  const date = new Date().toISOString().slice(0, 10);
  // A byte order mark first, so spreadsheet apps read the file as UTF-8.
  return new Response("﻿" + [EXPORT_CSV_HEADERS.join(","), ...lines].join("\r\n"), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": attachmentContentDisposition(ledgerExportFileNames(ctx.auth.user.username, date)),
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Payvify-Export-Rows": String(lines.length),
      "X-Payvify-Export-Truncated": truncated ? "true" : "false",
    },
  });
}
