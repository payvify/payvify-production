import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_PAYMENT_FILTERS,
  EMPTY_PERIOD_TOTALS,
  EXPORT_CSV_HEADERS,
  INVOICE_STATUS_META,
  activityEvent,
  amlFlagFromMetadata,
  attachmentContentDisposition,
  buildInvoiceTimeline,
  buildKpiCards,
  buildPaymentsWhere,
  buildPeriodWindow,
  coinOnNetworkLabel,
  dailyRevenueStatement,
  deriveTotals,
  describeChange,
  escapeLikePattern,
  exportCsvValues,
  exportInvoicesStatement,
  formatMoney,
  formatUsd,
  formatUsdPlain,
  formatUtcDateTime,
  formatUtcDay,
  invoiceAmountUsdLabel,
  invoiceDetailStatement,
  invoiceFeeLedgerStatement,
  invoiceFeeSummary,
  invoiceMoney,
  invoiceWebhookDeliveriesStatement,
  isPlausibleInvoiceId,
  ledgerExportFileNames,
  lifetimeEarningsStatement,
  openInvoicesStatement,
  overviewTotalsStatement,
  pageCount,
  paginationItems,
  parseOverviewPeriod,
  parsePaymentFilters,
  parseUtcDay,
  paymentFiltersToQuery,
  paymentsOrderBy,
  paymentsPageStatement,
  paymentsTotalsStatement,
  prettyMetadata,
  recentActivityStatement,
  recentWebhookDeliveriesStatement,
  requestedAmountLabel,
  revenueByMethodStatement,
  searchParamsToRecord,
  shortenMiddle,
  webhookEventFromPayload,
  type ExportInvoiceRow,
  type OverviewData,
  type PaymentFilters,
  type PaymentListRow,
  type TimelineInvoice,
} from "../src/lib/merchant-analytics";
import { toCsvRow } from "../src/lib/csv";
import { fillRevenueDays, MerchantRevenuePanel } from "../src/components/MerchantRevenuePanel";
import { DashboardOverview } from "../src/components/dashboard/overview/DashboardOverview";
import { PaymentsTable } from "../src/components/dashboard/payments/PaymentsTable";
import { PaymentsPagination } from "../src/components/dashboard/payments/PaymentsPagination";
import { PaymentStatusPill } from "../src/components/dashboard/payments/PaymentStatusPill";
import { InvoiceTimeline } from "../src/components/dashboard/payments/InvoiceTimeline";
import { isDashboardSectionActive } from "../src/components/dashboard/DashboardNav";
import { PaymentDetailView } from "../src/components/dashboard/payments/PaymentDetailView";
import { fileNameFromContentDisposition } from "../src/components/dashboard/payments/download-name";
import { WEBHOOK_EVENT_SQL_PATTERN } from "../src/lib/webhooks";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import type { InvoiceDetail, InvoiceDetailRow } from "../src/lib/merchant-analytics";

const text = (html: string) =>
  html
    .replace(/<!-- -->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&#x27;|&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ");

const NOW = new Date("2026-11-30T15:30:00.000Z");

// ---------------------------------------------------------------------------
// Periods
// ---------------------------------------------------------------------------

test("period: only 7d, 30d and 90d are accepted; anything else is 30d", () => {
  assert.equal(parseOverviewPeriod("7d"), "7d");
  assert.equal(parseOverviewPeriod("90d"), "90d");
  assert.equal(parseOverviewPeriod(["7d", "90d"]), "7d");
  for (const bad of [undefined, "", "365d", "7", "7D", "'; drop", ["x"]]) {
    assert.equal(parseOverviewPeriod(bad), "30d");
  }
});

test("period window: whole UTC days including today, the previous one the same length", () => {
  const w = buildPeriodWindow("7d", NOW);
  assert.equal(w.currentStart, "2026-11-24T00:00:00.000Z");
  assert.equal(w.currentEnd, "2026-11-30T15:30:00.000Z");
  assert.equal(w.previousStart, "2026-11-17T00:00:00.000Z");
  assert.equal(w.previousEnd, "2026-11-23T15:30:00.000Z");
  assert.equal(w.firstDay, "2026-11-24");
  assert.equal(w.lastDay, "2026-11-30");
  const len = (a: string, b: string) => Date.parse(b) - Date.parse(a);
  for (const p of ["7d", "30d", "90d"] as const) {
    const win = buildPeriodWindow(p, NOW);
    assert.equal(len(win.currentStart, win.currentEnd), len(win.previousStart, win.previousEnd), p);
    assert.ok(win.previousEnd <= win.currentStart, `${p}: the windows do not overlap`);
  }
});

test("period window covers exactly the days the chart shows (dashboard bug 5)", () => {
  for (const p of ["7d", "30d", "90d"] as const) {
    const w = buildPeriodWindow(p, NOW);
    const days = fillRevenueDays([], w.days, NOW);
    assert.equal(days.length, w.days);
    assert.equal(days[0].day, w.firstDay, p);
    assert.equal(days[days.length - 1].day, w.lastDay, p);
    assert.equal(`${days[0].day}T00:00:00.000Z`, w.currentStart, p);
    const stmt = dailyRevenueStatement(["mer_1"], w);
    assert.deepEqual(stmt.values.slice(1), [w.currentStart, w.currentEnd]);
    assert.match(stmt.text, /i\.paid_at >= \$2 AND i\.paid_at < \$3/);
  }
});

test("period window at midnight UTC: today is the last day and still counts", () => {
  const midnight = new Date("2026-12-01T00:00:00.000Z");
  const w = buildPeriodWindow("30d", midnight);
  assert.equal(w.lastDay, "2026-12-01");
  assert.equal(w.firstDay, "2026-11-02");
});

// ---------------------------------------------------------------------------
// Totals and KPI cards
// ---------------------------------------------------------------------------

test("totals: Gross - Fees = Net, fees are on-chain + accrual + surcharge", () => {
  const t = deriveTotals({
    paidCount: 3,
    expiredCount: 1,
    grossUsd: 125.5,
    onchainFeeUsd: 0.3775,
    accrualUsd: 0.25,
    surchargeUsd: 0.1,
  });
  assert.equal(t.feesUsd, 0.7275);
  assert.equal(t.netUsd, 124.7725);
  assert.equal(Math.round((t.grossUsd - t.feesUsd) * 1e6) / 1e6, t.netUsd);
  assert.equal(t.averageUsd, 41.833333);
  assert.equal(t.conversion, 0.75);
  const empty = deriveTotals(EMPTY_PERIOD_TOTALS);
  assert.equal(empty.conversion, null);
  assert.equal(empty.averageUsd, 0);
  assert.equal(empty.netUsd, 0);
});

test("change: percent up and down, coloured by what is better", () => {
  const opts = { mode: "percent" as const, higherIsBetter: true, comparedWith: "previous 30 days" };
  const up = describeChange(150, 100, opts);
  assert.equal(up.direction, "up");
  assert.equal(up.text, "+50.0%");
  assert.equal(up.tone, "good");
  assert.equal(up.description, "Up 50.0% from the previous 30 days");
  const down = describeChange(75, 100, opts);
  assert.equal(down.text, "-25.0%");
  assert.equal(down.tone, "bad");
  const big = describeChange(5000, 10, opts);
  assert.equal(big.text, "+49,900%");
  const fees = describeChange(2, 1, { ...opts, higherIsBetter: null });
  assert.equal(fees.tone, "neutral");
  assert.equal(fees.direction, "up");
});

test("change: no previous value, no change and no data are said plainly", () => {
  const opts = { mode: "percent" as const, higherIsBetter: true, comparedWith: "previous 7 days" };
  assert.deepEqual(
    [describeChange(10, 0, opts).direction, describeChange(10, 0, opts).text],
    ["new", "New"]
  );
  assert.equal(describeChange(0, 0, opts).text, "No change");
  assert.equal(describeChange(100, 100.00001, opts).direction, "flat");
  assert.equal(describeChange(null, 10, opts).direction, "none");
  const pts = { mode: "points" as const, higherIsBetter: true, comparedWith: "previous 7 days" };
  const conv = describeChange(0.8, 0.75, pts);
  assert.equal(conv.text, "+5.0 pts");
  assert.equal(conv.tone, "good");
  assert.equal(describeChange(0.5, null, pts).direction, "new");
  assert.equal(describeChange(0.5, 0.5, pts).text, "No change");
});

test("KPI cards: the seven cards, in order, with their changes", () => {
  const cards = buildKpiCards({
    current: { paidCount: 4, expiredCount: 1, grossUsd: 400, onchainFeeUsd: 1, accrualUsd: 0.5, surchargeUsd: 0.5 },
    previous: { paidCount: 2, expiredCount: 2, grossUsd: 200, onchainFeeUsd: 1, accrualUsd: 0, surchargeUsd: 0 },
    open: { count: 3, amountUsd: 75.5, customerEntersAmount: 1 },
    days: 30,
  });
  assert.deepEqual(
    cards.map((c) => c.id),
    ["gross", "net", "payments", "average", "conversion", "open", "fees"]
  );
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  assert.equal(byId.gross.value, "$400.00");
  assert.equal(byId.gross.change?.text, "+100%");
  assert.equal(byId.gross.change?.description, "Up 100% from the previous 30 days");
  assert.equal(byId.net.value, "$398.00");
  assert.equal(byId.payments.value, "4");
  assert.equal(byId.average.value, "$100.00");
  assert.equal(byId.average.change?.text, "No change");
  assert.equal(byId.conversion.value, "80.0%");
  assert.equal(byId.conversion.change?.text, "+30.0 pts");
  assert.equal(byId.conversion.detail, "4 paid, 1 expired");
  assert.equal(byId.open.value, "3");
  assert.equal(byId.open.change, null);
  assert.match(byId.open.detail, /\$75\.50 waiting for payment, plus 1 link where the customer enters the amount/);
  assert.equal(byId.fees.value, "$2.00");
  assert.equal(byId.fees.change?.tone, "neutral");
  assert.match(byId.fees.detail, /\$1\.00 taken on-chain, \$0\.50 added to your fee balance, \$0\.50 white-label surcharge/);
});

test("KPI cards: an empty account shows zeros and no data, never NaN", () => {
  const cards = buildKpiCards({
    current: EMPTY_PERIOD_TOTALS,
    previous: EMPTY_PERIOD_TOTALS,
    open: { count: 0, amountUsd: 0, customerEntersAmount: 0 },
    days: 7,
  });
  const all = JSON.stringify(cards);
  assert.doesNotMatch(all, /NaN|Infinity|undefined/);
  const byId = Object.fromEntries(cards.map((c) => [c.id, c]));
  assert.equal(byId.conversion.value, "No data");
  assert.equal(byId.average.change?.direction, "none");
  assert.equal(byId.open.detail, "Nothing waiting for payment");
});

// ---------------------------------------------------------------------------
// One invoice: money, CSV
// ---------------------------------------------------------------------------

const exportRow = (o: Partial<ExportInvoiceRow>): ExportInvoiceRow => ({
  id: "inv_00000000000000000001",
  merchant_id: "mer_1",
  store_name: "Acme",
  order_id: "ORD-1",
  description: null,
  created_at: "2026-11-29T10:00:00.000Z",
  paid_at: "2026-11-29T10:05:00.000Z",
  network: "base",
  currency: "USDC",
  base_amount: 25,
  fee_percent: 0.5,
  fee_amount: "0.125",
  merchant_amount: "24.875",
  status: "paid",
  merchant_wallet: "0x1111111111111111111111111111111111111111",
  payer_wallet: "0x2222222222222222222222222222222222222222",
  tx_hash: "0xabc",
  pay_amount: "25.00",
  amount_currency: "USD",
  requested_amount: 25,
  accrual_usd: 0,
  surcharge_usd: 0,
  ...o,
});

function csvColumns(row: ExportInvoiceRow): Record<string, string> {
  const values = exportCsvValues(row);
  assert.equal(values.length, EXPORT_CSV_HEADERS.length);
  return Object.fromEntries(EXPORT_CSV_HEADERS.map((h, i) => [h, values[i]]));
}

test("CSV: the historical 17 columns keep their order", () => {
  assert.deepEqual(EXPORT_CSV_HEADERS.slice(0, 17), [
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
  ]);
});

test("CSV: router payment, Gross - Fees = Net with the on-chain fee", () => {
  const c = csvColumns(exportRow({}));
  assert.equal(c.gross_amount_usd, "25.00");
  assert.equal(c.platform_fee_usd, "0.125");
  assert.equal(c.total_fees_usd, "0.125");
  assert.equal(c.net_usd, "24.875");
  assert.equal(c.network, "Base Mainnet");
  assert.equal(c.block_explorer_url, "https://basescan.org/tx/0xabc");
  assert.equal(Number(c.gross_amount_usd) - Number(c.total_fees_usd), Number(c.net_usd));
});

test("CSV: fee-balance payment, the accrual and the surcharge count as fees", () => {
  const c = csvColumns(
    exportRow({
      network: "bitcoin",
      currency: "BTC",
      fee_percent: 0,
      fee_amount: "0.00",
      merchant_amount: "99.99",
      base_amount: 99.99,
      accrual_usd: 0.49995,
      surcharge_usd: 0.49995,
      tx_hash: "f".repeat(64),
      pay_amount: "0.00105",
    })
  );
  assert.equal(c.fee_balance_accrual_usd, "0.49995");
  assert.equal(c.whitelabel_surcharge_usd, "0.49995");
  assert.equal(c.total_fees_usd, "0.9999");
  assert.equal(c.net_usd, "98.9901");
  assert.equal(Math.round((Number(c.gross_amount_usd) - Number(c.total_fees_usd)) * 1e6) / 1e6, Number(c.net_usd));
  assert.equal(c.block_explorer_url, `https://mempool.space/tx/${"f".repeat(64)}`);
});

test("CSV: unpaid invoices have no fees or net; customer-choice rows say so", () => {
  const c = csvColumns(
    exportRow({ status: "expired", paid_at: null, network: null, currency: null, tx_hash: null, pay_amount: "0.00" })
  );
  assert.equal(c.fee_balance_accrual_usd, "");
  assert.equal(c.total_fees_usd, "");
  assert.equal(c.net_usd, "");
  assert.equal(c.network, "Not chosen yet");
  assert.equal(c.pay_amount, "");
  assert.equal(c.block_explorer_url, "");
});

test("CSV: text a stranger can set is neutralised (formula injection)", () => {
  const line = toCsvRow(
    exportCsvValues(exportRow({ order_id: '=HYPERLINK("http://x","y")', description: "+cmd", store_name: "@store" }))
  );
  assert.match(line, /"'=HYPERLINK\(""http:\/\/x"",""y""\)"/);
  assert.match(line, /,'\+cmd,/);
  assert.match(line, /,'@store,/);
});

test("CSV file name: a username in any script never breaks the response (F4/F17)", () => {
  // Registration accepts any letter (/^[\p{L}\p{N}_.-]+$/u). The old header put
  // those letters straight into filename="...", and a Fetch header must be Latin-1.
  const oldHeader = (username: string) =>
    `attachment; filename="payvify-ledger-${username.replace(/[^\p{L}\p{N}_.-]/gu, "_")}-2026-11-30.csv"`;
  assert.throws(() => new Response("x", { headers: { "Content-Disposition": oldHeader("дмитрий") } }), /ByteString/);

  for (const [username, unicodeName, asciiName] of [
    ["дмитрий", "payvify-ledger-дмитрий-2026-11-30.csv", "payvify-ledger-2026-11-30.csv"],
    ["Ωmega", "payvify-ledger-Ωmega-2026-11-30.csv", "payvify-ledger-_mega-2026-11-30.csv"],
    ["李小龙_88", "payvify-ledger-李小龙_88-2026-11-30.csv", "payvify-ledger-__88-2026-11-30.csv"],
    ["josé.m", "payvify-ledger-josé.m-2026-11-30.csv", "payvify-ledger-jos_.m-2026-11-30.csv"],
    ["merchantjoe", "payvify-ledger-merchantjoe-2026-11-30.csv", "payvify-ledger-merchantjoe-2026-11-30.csv"],
  ] as const) {
    const names = ledgerExportFileNames(username, "2026-11-30");
    assert.equal(names.unicode, unicodeName, username);
    assert.equal(names.ascii, asciiName, username);
    const header = attachmentContentDisposition(names);
    // Building the response no longer throws, and the header is pure ASCII.
    const res = new Response("x", { headers: { "Content-Disposition": header } });
    assert.equal(res.headers.get("Content-Disposition"), header);
    assert.match(header, /^[\x20-\x7e]+$/, username);
    assert.match(header, new RegExp(`^attachment; filename="${asciiName.replace(/\./g, "\\.")}"; filename\\*=UTF-8''`));
    // The browser reads the real name back from filename*.
    assert.equal(fileNameFromContentDisposition(header, "fallback.csv"), unicodeName, username);
  }
});

test("CSV file name: nothing but the name survives, whatever the input", () => {
  const names = ledgerExportFileNames('a"b/c\\d\r\ne;f*', "2026-11-30");
  assert.equal(names.ascii, "payvify-ledger-a_b_c_d_e_f_-2026-11-30.csv");
  const header = attachmentContentDisposition(names);
  assert.doesNotThrow(() => new Headers({ "Content-Disposition": header }));
  assert.equal((header.match(/"/g) || []).length, 2, "only the quotes around the ASCII name");
  assert.ok(!header.includes("\r") && !header.includes("\n"));
  // A name of signs only falls back to the date alone.
  assert.equal(ledgerExportFileNames("___", "2026-11-30").unicode, "payvify-ledger-2026-11-30.csv");
  // RFC 8187 attr-chars only after UTF-8'': ' ( ) * are encoded.
  assert.equal(
    attachmentContentDisposition({ unicode: "a'(b)*.csv", ascii: "a_b_.csv" }),
    "attachment; filename=\"a_b_.csv\"; filename*=UTF-8''a%27%28b%29%2A.csv"
  );
});

test("download name: filename* first, then filename, then the fallback", () => {
  const read = (h: string | null) => fileNameFromContentDisposition(h, "payvify-payments.csv");
  assert.equal(read(`attachment; filename="ascii.csv"; filename*=UTF-8''%D0%B4.csv`), "д.csv");
  assert.equal(read(`attachment; filename*=utf-8'en'%CE%A9mega.csv`), "Ωmega.csv");
  assert.equal(read(`attachment; filename="plain.csv"`), "plain.csv");
  assert.equal(read("attachment; filename=bare.csv"), "bare.csv");
  // Broken percent-encoding: the plain name is used.
  assert.equal(read(`attachment; filename="plain.csv"; filename*=UTF-8''%E0%A4%A`), "plain.csv");
  assert.equal(read(null), "payvify-payments.csv");
  assert.equal(read("attachment"), "payvify-payments.csv");
  // Only ever a file name: no folders, no control characters.
  assert.equal(read(`attachment; filename*=UTF-8''..%2F..%2Fetc%2Fpasswd`), ".._.._etc_passwd");
  assert.equal(read(`attachment; filename=".."`), "payvify-payments.csv");
});

test("CSV amounts: 2 to 6 decimals, exact, no symbols", () => {
  assert.equal(formatUsdPlain(25), "25.00");
  assert.equal(formatUsdPlain(0.1), "0.10");
  assert.equal(formatUsdPlain(0.125), "0.125");
  assert.equal(formatUsdPlain(24.875), "24.875");
  assert.equal(formatUsdPlain(0.123456), "0.123456");
  assert.equal(formatUsdPlain(0.0000004), "0.00");
  assert.equal(formatUsdPlain(-5), "-5.00");
  assert.equal(formatUsdPlain(1234567.5), "1234567.50");
});

test("invoice money: what reaches the wallet and what is kept", () => {
  const m = invoiceMoney({ baseAmount: 100, feeAmount: "0.5", merchantAmount: "99.5", accrualUsd: 0, surchargeUsd: "0.5" });
  assert.deepEqual(m, {
    grossUsd: 100,
    onchainFeeUsd: 0.5,
    accrualUsd: 0,
    surchargeUsd: 0.5,
    feesUsd: 1,
    netUsd: 99,
    inWalletUsd: 99.5,
  });
  const junk = invoiceMoney({ baseAmount: "abc", feeAmount: null, merchantAmount: undefined });
  assert.equal(junk.netUsd, 0);
});

test("fee summary: on-chain, fee balance, estimate, fee balance payments", () => {
  const base = { platformFeePercent: 0.5, network: "base", feePercent: 0.5 };
  assert.equal(
    invoiceFeeSummary({ ...base, status: "paid", settlementMode: "router_split", money: invoiceMoney({ baseAmount: 100, feeAmount: "0.5", merchantAmount: "99.5" }) }),
    "$0.50 (0.50%) taken on-chain inside the payment"
  );
  assert.equal(
    invoiceFeeSummary({ ...base, status: "paid", settlementMode: "direct_p2p", feePercent: 0, money: invoiceMoney({ baseAmount: 100, feeAmount: "0.00", merchantAmount: "100", accrualUsd: 0.5 }) }),
    "$0.50 added to your fee balance"
  );
  assert.equal(
    invoiceFeeSummary({ ...base, status: "pending", settlementMode: "direct_p2p", feePercent: 0, money: invoiceMoney({ baseAmount: 40, feeAmount: "0.00", merchantAmount: "40" }) }),
    "About $0.20 (0.50%), added to your fee balance when it is paid"
  );
  assert.equal(
    invoiceFeeSummary({ ...base, status: "pending", network: null, settlementMode: "direct_p2p", money: invoiceMoney({ baseAmount: 40, feeAmount: "0.00", merchantAmount: "0.00" }) }),
    "Depends on the coin the customer chooses"
  );
  assert.match(
    invoiceFeeSummary({ ...base, status: "paid", kind: "fee_settlement", settlementMode: "direct_p2p", money: invoiceMoney({ baseAmount: 5, feeAmount: "0", merchantAmount: "5" }) }),
    /pays your fee balance/
  );
});

// ---------------------------------------------------------------------------
// Explorer filters and SQL
// ---------------------------------------------------------------------------

test("filters: unknown values fall back to all; text is trimmed and capped", () => {
  const f = parsePaymentFilters({
    q: `  0xABC\u0000${"x".repeat(300)}  `,
    status: "refunded",
    network: "base_sepolia",
    coin: "usdc",
    from: "2026-02-30",
    to: "2026-11-30",
    sort: "random",
    page: "-3",
    store: "mer_1' OR 1=1",
  });
  assert.equal(f.q.length, 128);
  assert.ok(f.q.startsWith("0xABCxxx"));
  assert.equal(f.status, "");
  assert.equal(f.network, "", "the test network is not a filter value");
  assert.equal(f.coin, "USDC");
  assert.equal(f.from, "");
  assert.equal(f.to, "2026-11-30");
  assert.equal(f.sort, "newest");
  assert.equal(f.page, 1);
  assert.equal(f.store, "");
});

test("filters: dates in the wrong order are swapped; arrays take the first value", () => {
  const f = parsePaymentFilters({ from: "2026-11-30", to: "2026-11-01", status: ["paid", "expired"], network: "none", page: "4" });
  assert.equal(f.from, "2026-11-01");
  assert.equal(f.to, "2026-11-30");
  assert.equal(f.status, "paid");
  assert.equal(f.network, "none");
  assert.equal(f.page, 4);
  assert.equal(parsePaymentFilters({ page: "99999999" }).page, 10_000);
});

test("filters survive the URL: parse(toQuery(f)) is f", () => {
  const f: PaymentFilters = {
    q: "ORD 1&2",
    status: "expired",
    store: "mer_2",
    network: "tron",
    coin: "TRX",
    from: "2026-10-01",
    to: "2026-10-31",
    sort: "amount",
    page: 3,
  };
  const qs = paymentFiltersToQuery(f);
  assert.equal(parsePaymentFilters(searchParamsToRecord(new URLSearchParams(qs.slice(1)))).q, "ORD 1&2");
  assert.deepEqual(parsePaymentFilters(searchParamsToRecord(new URLSearchParams(qs.slice(1)))), f);
  assert.equal(paymentFiltersToQuery(DEFAULT_PAYMENT_FILTERS), "");
  assert.doesNotMatch(paymentFiltersToQuery(f, { page: undefined }), /page=/);
  assert.match(paymentFiltersToQuery(f, { page: 7 }), /page=7/);
});

test("LIKE wildcards in a search are matched literally", () => {
  assert.equal(escapeLikePattern("50%_off\\"), "50\\%\\_off\\\\");
});

test("where clause: scoped to the stores, no fee settlements, no test network", () => {
  const all = buildPaymentsWhere(["mer_1", "mer_2"], DEFAULT_PAYMENT_FILTERS);
  assert.deepEqual(all.values, [["mer_1", "mer_2"]]);
  assert.match(all.sql, /^i\.merchant_id = ANY\(\$1::text\[\]\)/);
  assert.match(all.sql, /COALESCE\(i\.kind, 'payment'\) <> 'fee_settlement'/);
  assert.match(all.sql, /i\.network IS DISTINCT FROM 'base_sepolia'/);

  const f: PaymentFilters = {
    ...DEFAULT_PAYMENT_FILTERS,
    q: "a%b",
    status: "paid",
    network: "solana",
    coin: "USDT",
    from: "2026-11-01",
    to: "2026-11-30",
  };
  const w = buildPaymentsWhere(["mer_1"], f);
  assert.deepEqual(w.values, [
    ["mer_1"],
    "paid",
    "solana",
    "USDT",
    "2026-11-01T00:00:00.000Z",
    "2026-12-01T00:00:00.000Z",
    "%a\\%b%",
  ]);
  assert.match(w.sql, /i\.status = \$2/);
  assert.match(w.sql, /i\.network = \$3/);
  assert.match(w.sql, /i\.currency = \$4/);
  assert.match(w.sql, /i\.created_at >= \$5/);
  assert.match(w.sql, /i\.created_at < \$6/);
  assert.match(w.sql, /i\.order_id ILIKE \$7 OR i\.id ILIKE \$7 OR COALESCE\(i\.tx_hash, ''\) ILIKE \$7 OR COALESCE\(i\.payer_wallet, ''\) ILIKE \$7/);
  assert.doesNotMatch(w.sql, /a%b/, "user text never enters the SQL text");

  const none = buildPaymentsWhere(["mer_1"], { ...DEFAULT_PAYMENT_FILTERS, network: "none" }, 3);
  assert.match(none.sql, /i\.merchant_id = ANY\(\$3::text\[\]\)/);
  assert.match(none.sql, /i\.network IS NULL/);
  assert.equal(none.values.length, 1);
});

test("explorer statements: page size, offset, order and totals", () => {
  const f = { ...DEFAULT_PAYMENT_FILTERS, status: "pending" as const, sort: "oldest" as const };
  const page = paymentsPageStatement(["mer_1"], f, 3);
  assert.deepEqual(page.values.slice(-2), [25, 50]);
  assert.match(page.text, /ORDER BY i\.created_at ASC, i\.id ASC\nLIMIT \$3 OFFSET \$4/);
  assert.equal(paymentsOrderBy("amount"), "i.base_amount DESC, i.created_at DESC, i.id DESC");
  assert.equal(paymentsOrderBy("newest"), "i.created_at DESC, i.id DESC");
  const totals = paymentsTotalsStatement(["mer_1"], f);
  assert.match(totals.text, /COUNT\(\*\)::int AS invoice_count/);
  assert.match(totals.text, /fl\.kind IN \('accrual', 'surcharge'\)/);
  const exp = exportInvoicesStatement(["mer_1"], f, 50_001);
  assert.equal(exp.values[exp.values.length - 1], 50_001);
  assert.match(exp.text, /JOIN merchants m ON m\.id = i\.merchant_id/);
  assert.equal(pageCount(0), 1);
  assert.equal(pageCount(25), 1);
  assert.equal(pageCount(26), 2);
});

test("every statement is limited to the given stores and never reads secrets", () => {
  const w = buildPeriodWindow("30d", NOW);
  const statements = [
    overviewTotalsStatement(["mer_1"], w),
    openInvoicesStatement(["mer_1"], w.currentEnd),
    recentActivityStatement(["mer_1"], 8),
    dailyRevenueStatement(["mer_1"], w),
    revenueByMethodStatement(["mer_1"], w),
    lifetimeEarningsStatement(["mer_1"]),
    paymentsTotalsStatement(["mer_1"], DEFAULT_PAYMENT_FILTERS),
    paymentsPageStatement(["mer_1"], DEFAULT_PAYMENT_FILTERS, 1),
    exportInvoicesStatement(["mer_1"], DEFAULT_PAYMENT_FILTERS, 10),
    invoiceDetailStatement(["mer_1"], "inv_1"),
    invoiceWebhookDeliveriesStatement(["mer_1"], "inv_1"),
    invoiceFeeLedgerStatement(["mer_1"], "inv_1"),
    recentWebhookDeliveriesStatement(["mer_1"], 50),
  ];
  for (const s of statements) {
    assert.match(s.text, /merchant_id = ANY\(\$\d+::text\[\]\)/, s.text.slice(0, 60));
    assert.doesNotMatch(s.text, /signature|api_key|webhook_secret|password/i, s.text.slice(0, 60));
    const highest = Math.max(0, ...[...s.text.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));
    assert.equal(highest, s.values.length, `placeholders match values: ${s.text.slice(0, 60)}`);
  }
  for (const s of statements.slice(0, 9)) {
    assert.match(s.text, /'fee_settlement'/);
    assert.match(s.text, /'base_sepolia'/);
  }
  assert.deepEqual(overviewTotalsStatement(["mer_1"], w).values, [
    ["mer_1"],
    w.previousStart,
    w.previousEnd,
    w.currentStart,
    w.currentEnd,
  ]);
});

test("webhook deliveries count per event, like the Webhooks page and the retry policy (F18)", () => {
  const detail = invoiceWebhookDeliveriesStatement(["mer_1"], "inv_1");
  // The place among the deliveries of the same event, over every delivery of the invoice (before the LIMIT).
  assert.match(
    detail.text,
    /ROW_NUMBER\(\) OVER \(\s*PARTITION BY substring\(w\.payload_json from \$3::text\)\s*ORDER BY w\.created_at ASC, w\.id ASC\s*\)::int AS event_attempt/
  );
  assert.ok(detail.text.indexOf("event_attempt") < detail.text.indexOf("LIMIT 50"));
  assert.deepEqual(detail.values, ["inv_1", ["mer_1"], WEBHOOK_EVENT_SQL_PATTERN]);

  const recent = recentWebhookDeliveriesStatement(["mer_1", "mer_2"], 50);
  assert.deepEqual(recent.values, [["mer_1", "mer_2"], WEBHOOK_EVENT_SQL_PATTERN, 50]);
  assert.match(recent.text, /substring\(w2\.payload_json from \$2::text\) IS NOT DISTINCT FROM r\.event/);
  assert.match(recent.text, /w2\.created_at < r\.created_at OR \(w2\.created_at = r\.created_at AND w2\.id <= r\.id\)/);
  assert.doesNotMatch(recent.text, /SELECT \*/, "explicit columns only");
  assert.equal(recentWebhookDeliveriesStatement(["mer_1"], 5000).values[2], 200);
  assert.equal(recentWebhookDeliveriesStatement(["mer_1"], 0).values[2], 1);
});

test("pagination: first, last and the pages around the current one", () => {
  assert.deepEqual(paginationItems(1, 1), [1]);
  assert.deepEqual(paginationItems(3, 7), [1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(paginationItems(1, 13), [1, 2, 3, 4, "gap", 13]);
  assert.deepEqual(paginationItems(6, 13), [1, "gap", 5, 6, 7, "gap", 13]);
  assert.deepEqual(paginationItems(13, 13), [1, "gap", 10, 11, 12, 13]);
});

// ---------------------------------------------------------------------------
// Text helpers
// ---------------------------------------------------------------------------

test("dates are UTC with a UTC suffix; invalid input gives nothing", () => {
  assert.equal(formatUtcDateTime("2026-11-30T14:05:09.123Z"), "30 Nov 2026, 14:05 UTC");
  assert.equal(formatUtcDateTime("2026-11-30T14:05:09.123Z", { seconds: true }), "30 Nov 2026, 14:05:09 UTC");
  assert.equal(formatUtcDateTime("2026-01-02T03:04:05+02:00"), "2 Jan 2026, 01:04 UTC");
  assert.equal(formatUtcDateTime("not a date"), "");
  assert.equal(formatUtcDateTime(null), "");
  assert.equal(formatUtcDay("2026-11-24"), "24 Nov 2026");
  assert.equal(parseUtcDay("2026-11-24"), "2026-11-24");
  for (const bad of ["2026-13-01", "2026-02-29", "1999-01-01", "26-11-24", "2026-11-24T00:00", ""]) {
    assert.equal(parseUtcDay(bad), "", bad);
  }
  assert.equal(parseUtcDay("2028-02-29"), "2028-02-29");
});

test("money and labels", () => {
  assert.equal(formatUsd(1234.567), "$1,234.57");
  assert.equal(formatUsd(-0.001), "$0.00");
  assert.equal(formatUsd(-5), "-$5.00");
  assert.equal(formatMoney(50, "EUR"), "€50.00");
  assert.equal(formatMoney(50, "usd"), "$50.00");
  assert.equal(shortenMiddle("0x1234567890abcdef1234567890abcdef12345678"), "0x1234...5678");
  assert.equal(shortenMiddle("short"), "short");
  assert.equal(coinOnNetworkLabel({ currency: "USDT", network: "tron" }), "USDT on TRON");
  assert.equal(coinOnNetworkLabel({ currency: "BNB", network: "bsc" }), "BNB on BNB Chain");
  assert.equal(coinOnNetworkLabel({ currency: null, network: null, customerRail: 1 }), "Customer chooses");
  assert.equal(coinOnNetworkLabel({ currency: "USDC", network: null, customerRail: 1 }), "USDC, customer chooses the network");
  assert.equal(invoiceAmountUsdLabel({ base_amount: 0, allow_open_amount: 1 }), "Customer enters amount");
  assert.equal(invoiceAmountUsdLabel({ base_amount: 12.5, allow_open_amount: 1 }), "$12.50");
  assert.equal(requestedAmountLabel({ amount_currency: "EUR", requested_amount: 50 }), "€50.00 requested");
  assert.equal(requestedAmountLabel({ amount_currency: "USD", requested_amount: 50 }), null);
  assert.equal(isPlausibleInvoiceId("inv_0123456789abcdef0123"), true);
  assert.equal(isPlausibleInvoiceId("inv_1; DROP"), false);
  assert.equal(isPlausibleInvoiceId("../etc"), false);
});

test("status pills: pending amber, confirming sky, paid emerald, expired slate", () => {
  assert.match(INVOICE_STATUS_META.pending.className, /amber/);
  assert.match(INVOICE_STATUS_META.confirming.className, /sky/);
  assert.match(INVOICE_STATUS_META.paid.className, /emerald/);
  assert.match(INVOICE_STATUS_META.expired.className, /slate/);
  const html = renderToStaticMarkup(createElement(PaymentStatusPill, { status: "confirming" }));
  assert.match(html, /sky/);
  assert.match(text(html), /Confirming/);
});

test("webhook event and AML flag are read defensively", () => {
  assert.equal(webhookEventFromPayload('{"event":"invoice.paid","invoice_id":"inv_1"'), "invoice.paid");
  assert.equal(webhookEventFromPayload('{"invoice_id":"x"}'), "unknown");
  assert.equal(webhookEventFromPayload(null), "unknown");
  assert.equal(webhookEventFromPayload('{"event":"<script>"}'), "unknown");

  const flagged = amlFlagFromMetadata(
    JSON.stringify({ order: 1, aml_flagged: true, aml_risk_category: "sanctions", aml_flagged_address: "0xbad", aml_screened_at: "2026-11-30T10:00:00.000Z" })
  );
  assert.deepEqual(flagged, { category: "sanctions", address: "0xbad", screenedAt: "2026-11-30T10:00:00.000Z" });
  assert.equal(amlFlagFromMetadata(JSON.stringify({ aml_flagged: false })), null);
  assert.equal(amlFlagFromMetadata("{broken"), null);
  assert.equal(amlFlagFromMetadata(null), null);

  assert.deepEqual(prettyMetadata('{"a":1}'), { text: '{\n  "a": 1\n}', valid: true });
  assert.deepEqual(prettyMetadata('{"cut":"abc'), { text: '{"cut":"abc', valid: false });
  assert.equal(prettyMetadata("{}"), null);
  assert.equal(prettyMetadata(null), null);
});

// ---------------------------------------------------------------------------
// Activity and timeline
// ---------------------------------------------------------------------------

test("activity: the latest event of each invoice", () => {
  const base = { created_at: "2026-11-01T00:00:00.000Z", expires_at: "2026-11-01T00:30:00.000Z", paid_at: null, tx_verified_at: null };
  assert.deepEqual(activityEvent({ ...base, status: "paid", paid_at: "2026-11-01T00:10:00.000Z" }), {
    kind: "paid",
    label: "Paid",
    at: "2026-11-01T00:10:00.000Z",
  });
  assert.equal(activityEvent({ ...base, status: "expired" }).at, base.expires_at);
  assert.equal(activityEvent({ ...base, status: "confirming", tx_verified_at: "2026-11-01T00:05:00.000Z" }).kind, "detected");
  assert.equal(activityEvent({ ...base, status: "confirming" }).kind, "submitted");
  assert.equal(activityEvent({ ...base, status: "pending" }).label, "Created");
  // The SQL orders by the same expression.
  const sql = recentActivityStatement(["mer_1"]).text;
  assert.match(sql, /WHEN 'paid' THEN COALESCE\(i\.paid_at, i\.created_at\)/);
  assert.match(sql, /WHEN 'expired' THEN i\.expires_at/);
  assert.match(sql, /WHEN 'confirming' THEN COALESCE\(i\.tx_verified_at, i\.created_at\)/);
  assert.deepEqual(recentActivityStatement(["mer_1"]).values, [["mer_1"], 8]);
});

const inv = (o: Partial<TimelineInvoice>): TimelineInvoice => ({
  status: "pending",
  created_at: "2026-11-30T10:00:00.000Z",
  paid_at: null,
  expires_at: "2026-11-30T10:30:00.000Z",
  tx_hash: null,
  tx_verified_at: null,
  confirmations: 0,
  network: "base",
  currency: "USDC",
  customer_rail: 0,
  allow_open_amount: 0,
  base_amount: 25,
  ...o,
});

test("timeline: a paid invoice, step by step", () => {
  const steps = buildInvoiceTimeline(
    inv({ status: "paid", tx_hash: "0xabc", confirmations: 4, paid_at: "2026-11-30T10:04:00.000Z", tx_verified_at: "2026-11-30T10:04:00.000Z" }),
    { confirmationsRequired: 2 }
  );
  assert.deepEqual(
    steps.map((s) => [s.key, s.state]),
    [
      ["created", "done"],
      ["detected", "done"],
      ["confirmations", "done"],
      ["verified", "done"],
      ["paid", "done"],
    ]
  );
  assert.equal(steps[2].detail, "4 confirmations, 2 required");
  assert.equal(steps[4].at, "2026-11-30T10:04:00.000Z");
});

test("timeline: confirming shows n of required; a submitted hash is not called verified", () => {
  const detected = buildInvoiceTimeline(
    inv({ status: "confirming", network: "dogecoin", currency: "DOGE", tx_hash: "ab", confirmations: 2, tx_verified_at: "2026-11-30T10:03:00.000Z" }),
    { confirmationsRequired: 6 }
  );
  const conf = detected.find((s) => s.key === "confirmations");
  assert.equal(conf?.state, "current");
  assert.equal(conf?.detail, "2 of 6 confirmations");
  assert.equal(detected.find((s) => s.key === "detected")?.at, "2026-11-30T10:03:00.000Z");

  const submitted = buildInvoiceTimeline(inv({ status: "confirming", tx_hash: "0xabc" }), { confirmationsRequired: 2 });
  assert.equal(submitted.find((s) => s.key === "detected")?.label, "Transaction submitted by the payer");
  assert.equal(submitted.find((s) => s.key === "verified")?.state, "upcoming");
});

test("timeline: customer-choice and open-amount invoices, pending and expired", () => {
  const waiting = buildInvoiceTimeline(inv({ customer_rail: 1, network: null, currency: null }), { confirmationsRequired: null });
  assert.deepEqual(
    waiting.map((s) => [s.key, s.state]),
    [
      ["created", "done"],
      ["coin", "current"],
      ["detected", "upcoming"],
      ["expires", "upcoming"],
    ]
  );
  const chosen = buildInvoiceTimeline(inv({ customer_rail: 1 }), { confirmationsRequired: 2 });
  const coin = chosen.find((s) => s.key === "coin");
  assert.equal(coin?.state, "done");
  assert.equal(coin?.at, null, "the time of the choice is not stored, so none is shown");
  assert.match(coin?.detail ?? "", /USDC on Base\. The time of the choice is not recorded\./);

  const open = buildInvoiceTimeline(inv({ allow_open_amount: 1, base_amount: 0 }), { confirmationsRequired: 2 });
  assert.equal(open.find((s) => s.key === "amount")?.state, "current");

  const expired = buildInvoiceTimeline(inv({ status: "expired" }), { confirmationsRequired: 2 });
  assert.deepEqual(
    expired.slice(-2).map((s) => [s.key, s.state, s.label]),
    [
      ["detected", "failed", "No payment was detected"],
      ["expired", "failed", "Expired"],
    ]
  );
  const neverChosen = buildInvoiceTimeline(inv({ status: "expired", customer_rail: 1, network: null, currency: null }), {
    confirmationsRequired: null,
  });
  assert.equal(neverChosen.find((s) => s.key === "coin")?.state, "failed");
});

// ---------------------------------------------------------------------------
// Rendering (server components)
// ---------------------------------------------------------------------------

const overviewData = (o: Partial<OverviewData> = {}): OverviewData => ({
  window: buildPeriodWindow("7d", NOW),
  current: { paidCount: 2, expiredCount: 1, grossUsd: 150, onchainFeeUsd: 0.5, accrualUsd: 0.25, surchargeUsd: 0 },
  previous: { paidCount: 1, expiredCount: 0, grossUsd: 100, onchainFeeUsd: 0.5, accrualUsd: 0, surchargeUsd: 0 },
  open: { count: 1, amountUsd: 20, customerEntersAmount: 0 },
  days: [{ day: "2026-11-29", grossUsd: 150, count: 2 }],
  methods: [{ currency: "USDC", network: "base", grossUsd: 150, count: 2 }],
  recent: [
    {
      id: "inv_0123456789abcdef0123",
      merchant_id: "mer_2",
      order_id: "ORD-<b>42</b>",
      status: "paid",
      base_amount: 100,
      currency: "USDC",
      network: "base",
      customer_rail: 0,
      allow_open_amount: 0,
      amount_currency: "USD",
      requested_amount: 100,
      created_at: "2026-11-29T09:00:00.000Z",
      paid_at: "2026-11-29T09:02:00.000Z",
      expires_at: "2026-11-29T09:30:00.000Z",
      tx_verified_at: "2026-11-29T09:02:00.000Z",
      event_at: "2026-11-29T09:02:00.000Z",
    },
  ],
  ...o,
});

test("overview renders the period links, the cards, the chart and linked activity", () => {
  const data = overviewData();
  const cards = buildKpiCards({ current: data.current, previous: data.previous, open: data.open, days: 7 });
  const html = renderToStaticMarkup(
    createElement(DashboardOverview, {
      data,
      cards,
      period: "7d",
      storeNames: { mer_1: "Shop A", mer_2: "Shop B" },
      storeParam: "mer_2",
      now: NOW,
    })
  );
  const page = text(html);
  assert.match(html, /<a aria-current="true"[^>]*href="\/dashboard\?period=7d&amp;store=mer_2"/);
  assert.match(html, /href="\/dashboard\?period=90d&amp;store=mer_2"/);
  assert.equal((html.match(/aria-current="true"/g) || []).length, 1, "only the chosen period is current");
  for (const label of ["Gross volume", "Net received", "Payments", "Average payment", "Conversion", "Open invoices", "Fees"]) {
    assert.match(page, new RegExp(label));
  }
  assert.match(page, /All 2 stores, 24 Nov 2026 to 30 Nov 2026 \(UTC\)/);
  assert.match(page, /Payments in the last 7 days/);
  assert.match(html, /href="\/dashboard\/payments\/inv_0123456789abcdef0123"/);
  assert.match(page, /USDC on Base · Shop B/);
  assert.match(page, /Paid 29 Nov 2026, 09:02 UTC/);
  assert.doesNotMatch(html, /<b>42<\/b>/, "order ids are escaped");
  assert.match(html, /href="\/dashboard\/integrations"/);
  assert.match(html, /data-tour="dash-overview"/);
  assert.match(html, /data-tour="revenue"/);
});

test("overview: a new account gets empty states that say what to do", () => {
  const data = overviewData({
    current: EMPTY_PERIOD_TOTALS,
    previous: EMPTY_PERIOD_TOTALS,
    open: { count: 0, amountUsd: 0, customerEntersAmount: 0 },
    days: [],
    methods: [],
    recent: [],
  });
  const cards = buildKpiCards({ current: data.current, previous: data.previous, open: data.open, days: 7 });
  const page = text(
    renderToStaticMarkup(createElement(DashboardOverview, { data, cards, period: "7d", storeNames: { mer_1: "Shop" }, now: NOW }))
  );
  assert.match(page, /Your store,/);
  assert.match(page, /No paid invoices in the last 7 days\./);
  assert.match(page, /No invoices yet\./);
  assert.match(page, /Create your first payment link/);
});

test("revenue panel: the share is of the whole period and the text follows the period", () => {
  const days = fillRevenueDays([{ day: "2026-11-30", grossUsd: 100, count: 1 }], 90, NOW);
  const page = text(
    renderToStaticMarkup(
      createElement(MerchantRevenuePanel, {
        days,
        methods: [
          { currency: "USDC", network: "base", grossUsd: 60, count: 1 },
          { currency: "BTC", network: "bitcoin", grossUsd: 40, count: 1 },
        ],
        periodDays: 90,
      })
    )
  );
  assert.match(page, /Payments in the last 90 days/);
  assert.match(page, /60\.0%/);
  assert.match(page, /40\.0%/);
  // Old callers (days and methods only) keep the 30-day wording.
  const legacy = text(renderToStaticMarkup(createElement(MerchantRevenuePanel, { days: fillRevenueDays([], 30, NOW), methods: [] })));
  assert.match(legacy, /Payments in the last 30 days/);
});

const listRow = (o: Partial<PaymentListRow>): PaymentListRow => ({
  id: "inv_aaaaaaaaaaaaaaaaaaaa",
  merchant_id: "mer_1",
  order_id: "ORD-7",
  base_amount: 54.12,
  pay_amount: "54.1234",
  currency: "USDT",
  network: "tron",
  status: "pending",
  payer_wallet: "TXyz1234567890abcdefghijklmnopqrst",
  tx_hash: null,
  created_at: "2026-11-30T08:00:00.000Z",
  paid_at: null,
  expires_at: "2026-11-30T08:30:00.000Z",
  allow_open_amount: 0,
  customer_rail: 0,
  amount_currency: "EUR",
  requested_amount: 50,
  ...o,
});

test("payments table: every row links to its detail page, with the payer shortened", () => {
  const html = renderToStaticMarkup(
    createElement(PaymentsTable, {
      rows: [listRow({}), listRow({ id: "inv_bbbbbbbbbbbbbbbbbbbb", network: null, currency: null, customer_rail: 1, pay_amount: "0.00", payer_wallet: null, status: "expired", amount_currency: "USD" })],
      storeNames: { mer_1: "Shop A" },
      showStore: true,
    })
  );
  const page = text(html);
  assert.match(html, /href="\/dashboard\/payments\/inv_aaaaaaaaaaaaaaaaaaaa"/);
  assert.match(html, /href="\/dashboard\/payments\/inv_bbbbbbbbbbbbbbbbbbbb"/);
  assert.match(html, /title="TXyz1234567890abcdefghijklmnopqrst"/);
  assert.match(page, /TXyz12\.\.\.oqrst|TXyz12\.\.\.qrst/);
  assert.match(page, /54\.1234 USDT/);
  assert.match(page, /USDT on TRON/);
  assert.match(page, /€50\.00 requested/);
  assert.match(page, /Customer chooses/);
  assert.match(page, /Not known yet/);
  assert.match(page, /30 Nov 2026, 08:00 UTC/);
  assert.match(page, /Shop A/);
});

test("pagination links keep the filters", () => {
  const html = renderToStaticMarkup(
    createElement(PaymentsPagination, {
      filters: { ...DEFAULT_PAYMENT_FILTERS, status: "paid", page: 2 },
      page: 2,
      pages: 5,
      total: 120,
    })
  );
  assert.match(text(html), /Showing 26 to 50 of 120/);
  assert.match(html, /href="\/dashboard\/payments\?status=paid&amp;page=3"/);
  assert.match(html, /href="\/dashboard\/payments\?status=paid"/, "page 1 has no page parameter");
  assert.match(html, /aria-current="page"[^>]*>2</);
});

test("timeline renders untimed steps without a time", () => {
  const html = renderToStaticMarkup(
    createElement(InvoiceTimeline, { steps: buildInvoiceTimeline(inv({ customer_rail: 1 }), { confirmationsRequired: 2 }) })
  );
  const page = text(html);
  assert.match(page, /Invoice created/);
  assert.match(page, /30 Nov 2026, 10:00:00 UTC/);
  assert.match(page, /Coin chosen by the customer/);
  assert.equal((html.match(/<time /g) || []).length, 2, "created and expires carry a time; the choice does not");
});

const detailRow = (o: Partial<InvoiceDetailRow>): InvoiceDetailRow => ({
  id: "inv_0123456789abcdef0123",
  merchant_id: "mer_1",
  store_name: "Shop A",
  store_callback_url: "https://shop.example/payvify-hook",
  order_id: "ORD-77",
  base_amount: 100,
  pay_amount: "100.00",
  pay_amount_units: "100000000",
  fee_percent: 0.5,
  fee_amount: "0.5",
  merchant_amount: "99.5",
  currency: "USDC",
  network: "base",
  settlement_mode: "router_split",
  merchant_wallet: "0x1111111111111111111111111111111111111111",
  kind: "payment",
  status: "paid",
  tx_hash: "0xabcdef0123456789",
  payer_wallet: "0x2222222222222222222222222222222222222222",
  confirmations: 3,
  callback_url: null,
  success_url: null,
  metadata_json: JSON.stringify({ cart: "<script>alert(1)</script>", aml_flagged: true, aml_risk_category: "sanctions", aml_flagged_address: "0xbad" }),
  allow_open_amount: 0,
  description: "Two <b>shirts</b>",
  paid_at: "2026-11-30T10:04:00.000Z",
  expires_at: "2026-11-30T10:30:00.000Z",
  created_at: "2026-11-30T10:00:00.000Z",
  tx_verified_at: "2026-11-30T10:04:00.000Z",
  customer_rail: 0,
  amount_currency: "USD",
  requested_amount: 100,
  ...o,
});

function renderDetail(detail: InvoiceDetail): string {
  const router = { back() {}, forward() {}, refresh() {}, push() {}, replace() {}, prefetch() {} };
  return renderToStaticMarkup(
    createElement(
      AppRouterContext.Provider,
      { value: router as never },
      createElement(PaymentDetailView, {
        detail,
        confirmationsRequired: 2,
        platformFeePercent: 0.5,
        appBaseUrl: "https://payvify.io",
      })
    )
  );
}

test("payment detail: a paid router payment with its deliveries, explorer links and AML flag", () => {
  const html = renderDetail({
    invoice: detailRow({}),
    deliveries: [
      {
        id: "whlog_1",
        created_at: "2026-11-30T10:04:01.000Z",
        http_status: 500,
        attempt_number: 1,
        event_attempt: 1,
        success: 0,
        target_url: "https://shop.example/payvify-hook",
        response_excerpt: "<html>Internal error</html>",
        event: "invoice.paid",
      },
    ],
    ledger: [],
  });
  const page = text(html);
  assert.match(page, /Payment details/);
  assert.match(page, /Order ORD-77 in Shop A/);
  assert.match(html, /href="https:\/\/payvify\.io\/pay\/inv_0123456789abcdef0123"/);
  assert.match(html, /href="https:\/\/basescan\.org\/tx\/0xabcdef0123456789"/);
  assert.match(html, /href="https:\/\/basescan\.org\/address\/0x2222222222222222222222222222222222222222"/);
  assert.match(page, /\$0\.50 \(0\.50%\) taken on-chain inside the payment/);
  assert.match(page, /Sent to your wallet \$99\.50/);
  assert.match(page, /You keep after all fees \$99\.50/);
  assert.match(page, /3 confirmations, 2 required/);
  assert.match(page, /Flagged by the address screening/);
  assert.match(page, /sanctions/);
  assert.match(page, /1 of 5/);
  assert.match(page, /invoice\.paid/);
  assert.match(page, /Resend webhook/);
  assert.match(page, /None: the fee of this payment was taken on-chain\./);
  // Everything the payer or the store typed is text, never markup.
  assert.doesNotMatch(html, /<script>|<b>shirts<\/b>|<html>Internal/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;html&gt;Internal error&lt;\/html&gt;/);
  assert.doesNotMatch(html, /sha256=/, "no signature anywhere");
});

test("payment detail: attempts count per event and never read past 5 (F18)", () => {
  const delivery = (o: Partial<InvoiceDetail["deliveries"][number]>): InvoiceDetail["deliveries"][number] => ({
    id: "whlog_x",
    created_at: "2026-11-30T10:04:01.000Z",
    http_status: 500,
    attempt_number: 1,
    event_attempt: 1,
    success: 0,
    target_url: "https://shop.example/payvify-hook",
    response_excerpt: "",
    event: "invoice.paid",
    ...o,
  });
  // A resend while pending (invoice.pending), five failed invoice.paid deliveries, then a resend by hand:
  // attempt_number (every delivery of the invoice) reaches 7, the invoice.paid count 6.
  const page = text(
    renderDetail({
      invoice: detailRow({ metadata_json: null }),
      deliveries: [
        delivery({ id: "whlog_7", attempt_number: 7, event_attempt: 6, success: 1, http_status: 200 }),
        delivery({ id: "whlog_6", attempt_number: 6, event_attempt: 5 }),
        delivery({ id: "whlog_3", attempt_number: 3, event_attempt: 2 }),
        delivery({ id: "whlog_1", attempt_number: 1, event_attempt: 1, event: "invoice.pending" }),
      ],
      ledger: [],
    })
  );
  assert.match(page, /Manual resend After 5 attempts/);
  assert.match(page, /5 of 5/);
  assert.match(page, /2 of 5/);
  assert.match(page, /1 of 5/);
  assert.doesNotMatch(page, /[6-9] of 5/, "never past the maximum");
  assert.doesNotMatch(page, /3 of 5/, "the invoice-wide count is not shown");
  assert.match(page, /a resend by hand still sends the event/);
});

test("payment detail: a pending customer-choice invoice and a store without a webhook URL", () => {
  const page = text(
    renderDetail({
      invoice: detailRow({
        status: "pending",
        network: null,
        currency: null,
        customer_rail: 1,
        settlement_mode: "direct_p2p",
        fee_amount: "0.00",
        merchant_amount: "0.00",
        pay_amount: "0.00",
        tx_hash: null,
        payer_wallet: null,
        merchant_wallet: "",
        paid_at: null,
        tx_verified_at: null,
        metadata_json: null,
        store_callback_url: null,
        amount_currency: "EUR",
        requested_amount: 92.5,
      }),
      deliveries: [],
      ledger: [],
    })
  );
  assert.match(page, /€92\.50 requested, valued in US dollars/);
  assert.match(page, /Customer chooses/);
  assert.match(page, /Waiting for the customer to choose a coin/);
  assert.match(page, /Depends on the coin the customer chooses/);
  assert.match(page, /Set when the customer chooses the coin/);
  assert.match(page, /This store has no webhook URL, so nothing is sent\./);
  assert.doesNotMatch(page, /Resend webhook/);
  assert.match(page, /No webhook has been sent for this invoice yet\./);
  assert.match(page, /Can be paid until 30 Nov 2026, 10:30 UTC\./);
});

test("payment detail: a paid Bitcoin payment shows the fee balance entries", () => {
  const html = renderDetail({
      invoice: detailRow({
        network: "bitcoin",
        currency: "BTC",
        settlement_mode: "direct_p2p",
        fee_percent: 0,
        fee_amount: "0.00",
        merchant_amount: "100",
        pay_amount: "0.00105",
        tx_hash: "f".repeat(64),
        payer_wallet: "bc1qpayer",
        merchant_wallet: "bc1qmerchant",
        metadata_json: "{}",
      }),
      deliveries: [],
      ledger: [
        { id: "fl_1", kind: "accrual", amount_usd: 0.5, network: "bitcoin", note: "Platform fee not collected on-chain", created_at: "2026-11-30T10:04:00.000Z" },
        { id: "fl_2", kind: "surcharge", amount_usd: 0.5, network: "bitcoin", note: "White-label surcharge", created_at: "2026-11-30T10:04:00.000Z" },
      ],
    });
  const page = text(html);
  assert.match(page, /\$0\.50 added to your fee balance/);
  assert.match(page, /White-label surcharge \$0\.50, added to your fee balance/);
  assert.match(page, /Sent to your wallet \$100\.00/);
  assert.match(page, /You keep after all fees \$99\.00/);
  assert.match(page, /Fee added to your balance/);
  assert.match(page, /0\.00105 BTC/);
  assert.match(html, new RegExp(`href="https://mempool\\.space/tx/${"f".repeat(64)}"`));
  assert.match(html, /href="https:\/\/mempool\.space\/address\/bc1qpayer"/);
});

test("payment detail: a fee balance payment is labelled as such and offers no webhook", () => {
  const page = text(renderDetail({ invoice: detailRow({ kind: "fee_settlement", metadata_json: null }), deliveries: [], ledger: [] }));
  assert.match(page, /This invoice paid your Payvify fee balance/);
  assert.doesNotMatch(page, /Resend webhook/);
});

test("dashboard nav: Home only on /dashboard, sections also on their sub-pages", () => {
  assert.equal(isDashboardSectionActive("/dashboard", "/dashboard"), true);
  assert.equal(isDashboardSectionActive("/dashboard/", "/dashboard"), true);
  assert.equal(isDashboardSectionActive("/dashboard/payments", "/dashboard"), false);
  assert.equal(isDashboardSectionActive("/dashboard/payments/inv_1", "/dashboard/payments"), true);
  assert.equal(isDashboardSectionActive("/dashboard/paymentsx", "/dashboard/payments"), false);
});
