<?php
/**
 * Payvify crypto payments for Magento 2.
 *
 * @author    Payvify
 * @copyright Copyright (c) 2026 Payvify
 * @license   MIT License. See LICENSE.txt in this module.
 * @link      https://payvify.io/integrations/magento
 */

declare(strict_types=1);

namespace Payvify\Payment\Model;

/**
 * The Payvify invoices created for one order. Pure PHP.
 *
 * They are kept as one JSON string in the order payment's additional
 * information (key "payvify_invoices"), so Magento's REST API, which expects
 * plain strings there, keeps working. An order normally has one invoice; it
 * gets another one when the customer retries after the first one expired. A
 * late payment of an older invoice is still recognised, because every invoice
 * the store created for the order is kept, each with the amount, currency and
 * rate it was made with.
 *
 * Record fields: id, payment_url, expires_at (Unix time), created_at (Unix time),
 * amount (string, 2 decimals), amount_currency (USD or EUR), source (see
 * InvoiceAmount), rate (string), status (pending, confirming, paid, expired or
 * review), and once Payvify reports a payment: tx_hash, network, currency, pay_amount.
 */
class InvoiceRecords
{
    /** Key in the payment's additional information. */
    public const INFO_KEY = 'payvify_invoices';

    /** Older records beyond this many are dropped (an order rarely needs more than two). */
    public const MAX_RECORDS = 10;

    /**
     * An open invoice is reused only while it has more than this many seconds left;
     * with less, the customer gets a new invoice with a full payment window.
     */
    public const REUSE_MARGIN_SECONDS = 120;

    public const STATUS_PENDING = 'pending';

    public const STATUS_CONFIRMING = 'confirming';

    public const STATUS_PAID = 'paid';

    public const STATUS_EXPIRED = 'expired';

    public const STATUS_REVIEW = 'review';

    /**
     * @param mixed $json the stored string; anything else gives no records
     * @return array<string, array<string, mixed>> invoice id => record, oldest first
     */
    public function decode($json): array
    {
        if (!is_string($json) || $json === '') {
            return [];
        }
        $data = json_decode($json, true);
        if (!is_array($data)) {
            return [];
        }
        $out = [];
        foreach ($data as $id => $record) {
            if (!is_string($id) || !$this->isInvoiceId($id) || !is_array($record)) {
                continue;
            }
            $record['id'] = $id;
            $out[$id] = $record;
        }

        return $out;
    }

    /**
     * @param array<string, array<string, mixed>> $records
     */
    public function encode(array $records): string
    {
        $encoded = json_encode($records, JSON_UNESCAPED_SLASHES | JSON_INVALID_UTF8_SUBSTITUTE);

        return is_string($encoded) ? $encoded : '{}';
    }

    /**
     * Adds a record or merges fields into an existing one, then drops the oldest
     * records beyond MAX_RECORDS (never the one just written).
     *
     * @param array<string, array<string, mixed>> $records
     * @param array<string, mixed> $fields
     * @return array<string, array<string, mixed>>
     */
    public function put(array $records, string $invoiceId, array $fields): array
    {
        $current = $records[$invoiceId] ?? [];
        unset($records[$invoiceId]);
        $records[$invoiceId] = array_merge($current, $fields, ['id' => $invoiceId]);
        while (count($records) > self::MAX_RECORDS) {
            reset($records);
            $oldest = (string) key($records);
            if ($oldest === $invoiceId) {
                break;
            }
            unset($records[$oldest]);
        }

        return $records;
    }

    /**
     * @param array<string, array<string, mixed>> $records
     * @return array<string, mixed>|null
     */
    public function get(array $records, string $invoiceId): ?array
    {
        return $invoiceId !== '' && isset($records[$invoiceId]) ? $records[$invoiceId] : null;
    }

    /**
     * The invoice created last.
     *
     * @param array<string, array<string, mixed>> $records
     * @return array<string, mixed>|null
     */
    public function latest(array $records): ?array
    {
        $latest = null;
        foreach ($records as $record) {
            if ($latest === null || (int) ($record['created_at'] ?? 0) >= (int) ($latest['created_at'] ?? 0)) {
                $latest = $record;
            }
        }

        return $latest;
    }

    /**
     * The invoice the customer can still pay, so no second one is created: the
     * latest invoice while it is confirming, or pending and more than $margin
     * seconds before its expiry.
     *
     * @param array<string, array<string, mixed>> $records
     * @return array<string, mixed>|null
     */
    public function openRecord(array $records, int $now, int $margin = 0): ?array
    {
        $latest = $this->latest($records);
        if ($latest === null || !isset($latest['payment_url']) || !is_string($latest['payment_url']) || $latest['payment_url'] === '') {
            return null;
        }
        $status = (string) ($latest['status'] ?? '');
        if ($status === self::STATUS_CONFIRMING) {
            // A payment was seen and waits for confirmations: the payment page shows its progress.
            return $latest;
        }
        if ($status !== self::STATUS_PENDING) {
            return null;
        }
        $expires = (int) ($latest['expires_at'] ?? 0);

        return $expires - $margin > $now ? $latest : null;
    }

    /**
     * True while the order must stay open for its Payvify payment: an invoice is
     * confirming (a payment is on its way, however long it takes), or the latest
     * invoice is pending and not yet expired, so the customer can still pay it.
     *
     * @param array<string, array<string, mixed>> $records
     */
    public function holdsOrder(array $records, int $now): bool
    {
        foreach ($records as $record) {
            if (($record['status'] ?? '') === self::STATUS_CONFIRMING) {
                return true;
            }
        }
        $latest = $this->latest($records);

        return $latest !== null && ($latest['status'] ?? '') === self::STATUS_PENDING && (int) ($latest['expires_at'] ?? 0) > $now;
    }

    /**
     * Checks that the invoice in an answer to POST /api/v1/invoices (201 for a new
     * invoice, 200 when Payvify hands back the open invoice of a repeated request)
     * belongs to the order and the shop the request was for: the same order_id,
     * and the same store_url, order_ref and platform when the answer carries
     * metadata. Two shops that share one API key send the same order numbers, so
     * an invoice of the other shop must never be bound to an order.
     *
     * @param array<string, mixed> $body the answer
     * @param array<string, mixed> $payload the request that was sent
     * @return string '' when the invoice belongs to the order, otherwise why it does not
     */
    public function answerMismatch(array $body, array $payload): string
    {
        $sent = isset($payload['order_id']) && is_string($payload['order_id']) ? $payload['order_id'] : '';
        $got = isset($body['order_id']) && (is_string($body['order_id']) || is_int($body['order_id'])) ? (string) $body['order_id'] : '';
        if ($sent === '' || $got !== $sent) {
            return $got === '' ? 'the answer names no order' : 'it is the invoice of order ' . substr($got, 0, 128) . ', not ' . $sent;
        }
        if (isset($body['metadata'], $payload['metadata']) && is_array($body['metadata']) && is_array($payload['metadata'])) {
            foreach (['store_url', 'order_ref', 'platform'] as $key) {
                if (!isset($body['metadata'][$key], $payload['metadata'][$key]) || !is_scalar($body['metadata'][$key])) {
                    continue;
                }
                if ((string) $body['metadata'][$key] !== (string) $payload['metadata'][$key]) {
                    return 'its ' . $key . ' is ' . substr((string) $body['metadata'][$key], 0, 200) . ', not ' . substr((string) $payload['metadata'][$key], 0, 200);
                }
            }
        }

        return '';
    }

    /**
     * Invoices worth asking Payvify about: not final yet and created within the window,
     * newest first. An expired invoice stays in the list because Payvify can still
     * settle it when the customer submits the transaction late.
     *
     * @param array<string, array<string, mixed>> $records
     * @return array<int, array<string, mixed>>
     */
    public function checkable(array $records, int $now, int $windowSeconds): array
    {
        $out = [];
        foreach ($records as $record) {
            $status = (string) ($record['status'] ?? '');
            if (!in_array($status, [self::STATUS_PENDING, self::STATUS_CONFIRMING, self::STATUS_EXPIRED], true)) {
                continue;
            }
            $created = (int) ($record['created_at'] ?? 0);
            if ($created <= 0 || $now - $created > $windowSeconds) {
                continue;
            }
            $out[] = $record;
        }
        usort($out, static function (array $a, array $b): int {
            return (int) ($b['created_at'] ?? 0) <=> (int) ($a['created_at'] ?? 0);
        });

        return $out;
    }

    /**
     * True when another invoice of the order is already recorded as paid.
     *
     * @param array<string, array<string, mixed>> $records
     */
    public function hasOtherPaid(array $records, string $invoiceId): bool
    {
        foreach ($records as $id => $record) {
            if ($id !== $invoiceId && ($record['status'] ?? '') === self::STATUS_PAID) {
                return true;
            }
        }

        return false;
    }

    /**
     * Payvify invoice ids look like "inv_" followed by 20 hexadecimal characters;
     * a slightly wider pattern is accepted so a future format keeps working.
     *
     * @param mixed $value
     */
    public function isInvoiceId($value): bool
    {
        return is_string($value) && preg_match('/^inv_[A-Za-z0-9]{6,64}$/', $value) === 1;
    }
}
