import { NextResponse } from "next/server";
import { checkRateLimit } from "@/lib/db";
import { getMerchantContext } from "@/lib/merchant-scope";
import {
  ALL_SUPPORTED_NETWORKS,
  getExplorerTxUrl,
  type NetworkKey,
} from "@/lib/chain-constants";
import {
  STATEMENT_MONTHS_BACK,
  buildStatement,
  parseStatementMonth,
  statementPaymentsCsv,
} from "@/components/dashboard/reports/statement-model";
import {
  STATEMENT_CSV_MAX_ROWS,
  loadStatementGroups,
  loadStatementPayments,
} from "@/app/dashboard/reports/statement-data";

export const dynamic = "force-dynamic";

/**
 * GET /api/merchant/reports?month=YYYY-MM&store=<store id>&format=csv|json
 *
 * The signed-in merchant's statement for one month (UTC), for one of their
 * stores or all of them (store omitted).
 * - csv (default): one row per paid payment, with gross, on-chain fee,
 *   fee-balance accrual, white-label surcharge, total fees and net, so the
 *   columns add up to the statement on /dashboard/reports. Formula-safe
 *   cells (src/lib/csv.ts), UTF-8 with a byte order mark, at most 50,000 rows
 *   (header X-Payvify-Truncated: true when there were more).
 * - json: the statement totals, by coin and network, and by day.
 * Rate limited to 20 requests per 10 minutes per account.
 */

function jsonError(error: string, status: number, code: string) {
  return NextResponse.json({ error, code }, { status, headers: { "Cache-Control": "no-store" } });
}

function networkName(network: string): string {
  return ALL_SUPPORTED_NETWORKS[network as NetworkKey]?.name || network;
}

function explorerUrl(network: string, txHash: string): string {
  if (!Object.prototype.hasOwnProperty.call(ALL_SUPPORTED_NETWORKS, network)) return "";
  try {
    return getExplorerTxUrl(network as NetworkKey, txHash);
  } catch {
    return "";
  }
}

/** ASCII only: header values cannot carry other characters (the UTF-8 name goes in filename*). */
function asciiFilePart(value: string): string {
  return value.replace(/[^A-Za-z0-9_.-]/g, "_").slice(0, 60) || "store";
}

function unicodeFilePart(value: string): string {
  return value.replace(/[^\p{L}\p{N}_.-]/gu, "_").slice(0, 60) || "store";
}

export async function GET(request: Request) {
  const ctx = await getMerchantContext();
  if (!ctx) return jsonError("Sign in to download statements.", 401, "UNAUTHORIZED");

  const rl = await checkRateLimit(`merchant_report:${ctx.auth.user.id}`, 20, 10 * 60_000);
  if (!rl.allowed) {
    return jsonError("Too many statement downloads. Try again in a few minutes.", 429, "RATE_LIMITED");
  }

  const url = new URL(request.url);
  const now = new Date();
  const month = parseStatementMonth(url.searchParams.get("month"), now);
  if (!month) {
    return jsonError(
      `Choose a month as YYYY-MM within the last ${STATEMENT_MONTHS_BACK} months.`,
      400,
      "INVALID_MONTH"
    );
  }

  const format = (url.searchParams.get("format") || "csv").trim().toLowerCase();
  if (format !== "csv" && format !== "json") {
    return jsonError('Use format "csv" or "json".', 400, "INVALID_FORMAT");
  }

  const requestedStore = (url.searchParams.get("store") || "").trim();
  const store = requestedStore ? ctx.stores.find((s) => s.id === requestedStore) : undefined;
  if (requestedStore && !store) {
    return jsonError("Store not found.", 404, "STORE_NOT_FOUND");
  }
  const scope = store ? [store.id] : ctx.storeIds;

  if (format === "json") {
    const statement = buildStatement(month, await loadStatementGroups(scope, month));
    return NextResponse.json(
      {
        month,
        store_id: store?.id ?? null,
        currency: "USD",
        statement,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const rows = await loadStatementPayments(scope, month);
  const truncated = rows.length > STATEMENT_CSV_MAX_ROWS;
  const csv = statementPaymentsCsv(truncated ? rows.slice(0, STATEMENT_CSV_MAX_ROWS) : rows, {
    networkName,
    explorerUrl,
  });

  const nameParts = (part: (value: string) => string) =>
    [
      "payvify-statement",
      part(ctx.auth.user.username),
      month,
      ...(store ? [part(store.name)] : []),
    ].join("-");
  const asciiName = `${nameParts(asciiFilePart)}.csv`;
  const unicodeName = `${nameParts(unicodeFilePart)}.csv`;

  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(unicodeName)}`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      ...(truncated ? { "X-Payvify-Truncated": "true" } : {}),
    },
  });
}
