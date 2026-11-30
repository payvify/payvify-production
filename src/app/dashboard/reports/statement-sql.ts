/**
 * The SQL text behind the monthly statements, as pure functions (no database
 * import), so it can be checked on its own. statement-data.ts runs it.
 *
 * A payment counts in the month (UTC) it was paid. Fee settlements (the
 * merchant paying their own fee balance) and testnet invoices are not
 * income and are left out. Every amount is rounded to the cent per payment
 * before it is added up, so a statement adds up exactly:
 * - gross: invoices.base_amount (always USD)
 * - on-chain fee: invoices.fee_amount (taken inside the payment); a value
 *   that is not a plain decimal counts as 0 instead of failing the query
 * - fee-balance accrual and white-label surcharge: the invoice's fee_ledger
 *   rows of kind 'accrual' and 'surcharge' (at most one of each per
 *   invoice: unique index on (invoice_id, kind)).
 *
 * Parameters: $1 start and $2 end of the paid_at range (ISO text, start
 * inclusive, end exclusive), then for the payments query $3 the row limit,
 * then the store ids.
 */

const PAID_INCOME = `i.status = 'paid'
       AND COALESCE(i.kind, 'payment') <> 'fee_settlement'
       AND COALESCE(i.network, '') <> 'base_sepolia'`;

const GROSS = `ROUND(i.base_amount::numeric, 2)`;
const ON_CHAIN = `ROUND(CASE WHEN i.fee_amount ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN i.fee_amount::numeric ELSE 0 END, 2)`;
const ACCRUAL = `ROUND(COALESCE(a.amount_usd, 0), 2)`;
const SURCHARGE = `ROUND(COALESCE(s.amount_usd, 0), 2)`;

const LEDGER_JOINS = `LEFT JOIN fee_ledger a ON a.invoice_id = i.id AND a.kind = 'accrual'
     LEFT JOIN fee_ledger s ON s.invoice_id = i.id AND s.kind = 'surcharge'`;

/** "$3,$4,..." for `count` store ids after `offset` other parameters. */
function storePlaceholders(count: number, offset: number): string {
  if (!Number.isInteger(count) || count < 1) throw new Error("At least one store id is needed.");
  return Array.from({ length: count }, (_, i) => `$${offset + i + 1}`).join(",");
}

/** One row per day, network and coin. Params: start, end, ...storeIds. */
export function statementGroupsSql(storeCount: number): string {
  return `SELECT substr(i.paid_at, 1, 10) AS day,
            i.network AS network,
            i.currency AS currency,
            COUNT(*)::int AS n,
            COALESCE(SUM(${GROSS}), 0)::text AS gross,
            COALESCE(SUM(${ON_CHAIN}), 0)::text AS on_chain,
            COALESCE(SUM(${ACCRUAL}), 0)::text AS accrual,
            COALESCE(SUM(${SURCHARGE}), 0)::text AS surcharge
     FROM invoices i
     ${LEDGER_JOINS}
     WHERE i.merchant_id IN (${storePlaceholders(storeCount, 2)})
       AND ${PAID_INCOME}
       AND i.paid_at >= $1 AND i.paid_at < $2
     GROUP BY 1, 2, 3
     ORDER BY 1, 2, 3`;
}

/** One row per month that had payments. Params: start, end, ...storeIds. */
export function monthlyGroupsSql(storeCount: number): string {
  return `SELECT substr(i.paid_at, 1, 7) AS month,
            COUNT(*)::int AS n,
            COALESCE(SUM(${GROSS}), 0)::text AS gross,
            COALESCE(SUM(${ON_CHAIN}), 0)::text AS on_chain,
            COALESCE(SUM(${ACCRUAL}), 0)::text AS accrual,
            COALESCE(SUM(${SURCHARGE}), 0)::text AS surcharge
     FROM invoices i
     ${LEDGER_JOINS}
     WHERE i.merchant_id IN (${storePlaceholders(storeCount, 2)})
       AND ${PAID_INCOME}
       AND i.paid_at >= $1 AND i.paid_at < $2
     GROUP BY 1
     ORDER BY 1`;
}

/** Every payment, oldest first. Params: start, end, limit, ...storeIds. */
export function statementPaymentsSql(storeCount: number): string {
  return `SELECT i.id, i.paid_at, i.order_id, i.description,
            m.name AS store_name,
            i.network, i.currency, i.pay_amount, i.payer_wallet, i.tx_hash,
            ${GROSS}::text AS gross,
            ${ON_CHAIN}::text AS on_chain,
            ${ACCRUAL}::text AS accrual,
            ${SURCHARGE}::text AS surcharge
     FROM invoices i
     JOIN merchants m ON m.id = i.merchant_id
     ${LEDGER_JOINS}
     WHERE i.merchant_id IN (${storePlaceholders(storeCount, 3)})
       AND ${PAID_INCOME}
       AND i.paid_at >= $1 AND i.paid_at < $2
     ORDER BY i.paid_at ASC, i.id ASC
     LIMIT $3`;
}
