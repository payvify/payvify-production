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
 * The rules for what Payvify reports about an invoice. Pure PHP (no Magento
 * classes), so every rule is unit-tested on its own.
 *
 * Signature: Payvify signs the raw request body with HMAC-SHA256, using the full
 * "whsec_..." webhook secret as the key, and sends
 * "X-Payvify-Signature: sha256=<lowercase hex>". The signed body carries an
 * ISO 8601 "timestamp" of the moment it was sent; anything more than 15 minutes
 * away from the time on this server is refused, so a captured request cannot
 * be replayed later.
 *
 * Amount: a paid invoice must match the order total in the currency the
 * invoice was made in, within one cent; otherwise the order is left alone and
 * the merchant gets a note to review.
 *
 * The same decision rules apply to a signed webhook and to a status answer the
 * module fetched itself (customer return, cron).
 */
class WebhookValidator
{
    /** A webhook sent more than this long before or after "now" is refused. */
    public const MAX_SKEW_SECONDS = 900;

    public const ACTION_INVOICE_MISMATCH = 'invoice_mismatch';

    public const ACTION_MARK_PAID = 'mark_paid';

    public const ACTION_ALREADY_PAID = 'already_paid';

    public const ACTION_AMOUNT_MISMATCH = 'amount_mismatch';

    public const ACTION_PAID_ELSEWHERE = 'paid_elsewhere';

    public const ACTION_NEEDS_REVIEW = 'needs_review';

    public const ACTION_EXPIRED = 'expired';

    public const ACTION_OPEN = 'open';

    public const ACTION_UNCHANGED = 'unchanged';

    public const ACTION_IGNORED = 'ignored';

    /** Order conditions, as the Magento side classifies an order. */
    public const ORDER_AWAITING = 'awaiting';

    public const ORDER_PAID = 'paid';

    public const ORDER_CLOSED = 'closed';

    public const ORDER_OTHER = 'other';

    /** @var InvoiceAmount */
    private $amounts;

    /** @var Rails */
    private $rails;

    public function __construct(?InvoiceAmount $amounts = null, ?Rails $rails = null)
    {
        $this->amounts = $amounts ?? new InvoiceAmount();
        $this->rails = $rails ?? new Rails();
    }

    public function expectedSignature(string $rawBody, string $secret): string
    {
        return 'sha256=' . hash_hmac('sha256', $rawBody, $secret);
    }

    /**
     * Constant-time comparison of the X-Payvify-Signature header with the expected value.
     *
     * @param mixed $header the header value; null or false when it is missing
     */
    public function isValidSignature(string $rawBody, $header, string $secret): bool
    {
        if ($secret === '' || !is_string($header)) {
            return false;
        }
        $header = strtolower(trim($header));
        if ($header === '' || strlen($header) > 200) {
            return false;
        }

        return hash_equals($this->expectedSignature($rawBody, $secret), $header);
    }

    /**
     * Parses an ISO 8601 time such as "2026-11-30T10:15:00.123Z".
     *
     * @param mixed $value
     * @return int|null Unix time, or null when the value is not such a time
     */
    public function parseTimestamp($value): ?int
    {
        if (!is_string($value) || $value === '' || strlen($value) > 64) {
            return null;
        }
        if (preg_match('/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:?\d{2})?$/i', $value) !== 1) {
            return null;
        }
        // Drop the fraction of a second: strtotime() support for it varies between PHP versions.
        $normalized = (string) preg_replace('/\.\d{1,9}/', '', $value);
        $time = strtotime($normalized);

        return $time === false ? null : $time;
    }

    public function isFresh(int $sentAt, int $now): bool
    {
        return abs($now - $sentAt) <= self::MAX_SKEW_SECONDS;
    }

    /**
     * The checks that follow a valid signature: JSON, timestamp window, required fields.
     *
     * @return array{ok: bool, status: int, error: string, payload: array<string, mixed>}
     */
    public function parsePayload(string $rawBody, int $now): array
    {
        $payload = json_decode($rawBody, true);
        if (!is_array($payload) || ($payload !== [] && array_is_list($payload))) {
            return $this->refuse(400, 'Malformed JSON.');
        }
        $sentAt = $this->parseTimestamp($payload['timestamp'] ?? null);
        if ($sentAt === null) {
            return $this->refuse(400, 'Missing or invalid timestamp.');
        }
        if (!$this->isFresh($sentAt, $now)) {
            return $this->refuse(400, 'Stale timestamp: more than 15 minutes from the time on this server.');
        }
        if (!isset($payload['invoice_id']) || !is_string($payload['invoice_id']) || $payload['invoice_id'] === '') {
            return $this->refuse(400, 'Missing invoice_id.');
        }
        if (!isset($payload['order_id']) || !is_scalar($payload['order_id']) || trim((string) $payload['order_id']) === '') {
            return $this->refuse(400, 'Missing order_id.');
        }

        return ['ok' => true, 'status' => 200, 'error' => '', 'payload' => $payload];
    }

    /**
     * Checks the amount of a paid invoice, as Payvify reports it, against the order.
     *
     * requested_amount is in amount_currency (the currency the invoice was made in);
     * base_amount is always USD. When requested_amount is present it is compared,
     * and for a USD invoice base_amount must agree too. Without it only a USD
     * invoice can be checked, with base_amount.
     *
     * @param array<string, mixed> $reported fields from Payvify: requested_amount, amount_currency, base_amount
     * @param float|null $expected the order total in the invoice currency; null when unknown
     * @param string $invoiceCurrency USD or EUR, as stored when the invoice was created
     * @return array{ok: bool, reason: string}
     */
    public function checkAmount(array $reported, ?float $expected, string $invoiceCurrency): array
    {
        $invoiceCurrency = strtoupper(trim($invoiceCurrency));
        if ($expected === null || !$this->amounts->isNativeCurrency($invoiceCurrency)) {
            return $this->amountFail('The order total could not be computed in the currency of the invoice, so the payment could not be checked.');
        }
        $expectedText = $this->amounts->format($expected) . ' ' . $invoiceCurrency;
        $reportedCurrency = isset($reported['amount_currency']) && is_string($reported['amount_currency'])
            ? strtoupper(trim($reported['amount_currency']))
            : '';
        $requested = $reported['requested_amount'] ?? null;
        $base = $reported['base_amount'] ?? null;
        $hasRequested = (is_int($requested) || is_float($requested) || (is_string($requested) && is_numeric($requested)));
        $hasBase = (is_int($base) || is_float($base) || (is_string($base) && is_numeric($base)));

        if ($hasRequested && $reportedCurrency !== '') {
            if ($reportedCurrency !== $invoiceCurrency) {
                return $this->amountFail('Payvify reports the invoice in ' . $reportedCurrency . ', but it was created in ' . $invoiceCurrency . '.');
            }
            if (!$this->amounts->matches($requested, $expected)) {
                return $this->amountFail('Payvify reports ' . $this->amounts->format($requested) . ' ' . $reportedCurrency . ', the order total is ' . $expectedText . '.');
            }
            if ($invoiceCurrency === 'USD' && $hasBase && !$this->amounts->matches($base, $expected)) {
                return $this->amountFail('Payvify reports a USD value of ' . $this->amounts->format($base) . ', the order total is ' . $expectedText . '.');
            }

            return ['ok' => true, 'reason' => ''];
        }

        if (!$hasBase) {
            return $this->amountFail('Payvify did not report the invoice amount.');
        }
        if ($invoiceCurrency !== 'USD') {
            return $this->amountFail('Payvify reported only a USD value (' . $this->amounts->format($base) . ' USD) for an invoice made in ' . $invoiceCurrency . '.');
        }
        if (!$this->amounts->matches($base, $expected)) {
            return $this->amountFail('Payvify reports ' . $this->amounts->format($base) . ' USD, the order total is ' . $expectedText . '.');
        }

        return ['ok' => true, 'reason' => ''];
    }

    /**
     * What to do with a status Payvify reports for an invoice of an order.
     *
     * @param array<string, mixed> $data the verified webhook body or status answer
     * @param array<string, mixed> $context
     *        - known_invoice (bool): the invoice is one this store created for the order
     *        - stored_status (string): status recorded for that invoice ('' when none)
     *        - order_state (string): awaiting, paid, closed or other (see ORDER_* constants)
     *        - expected_amount (float|null): the order total in the invoice currency
     *        - invoice_currency (string): USD or EUR
     * @return array{action: string, http: int, note: bool, status: string|null, reason: string}
     *         status is the status to record for the invoice (null: no change); note says
     *         whether the merchant gets an order note (each note is added once per invoice)
     */
    public function decide(array $data, array $context): array
    {
        if (empty($context['known_invoice'])) {
            return $this->decision(self::ACTION_INVOICE_MISMATCH, 400, false, null, 'invoice_id does not match an invoice stored for this order.');
        }
        $status = isset($data['status']) && is_string($data['status']) ? strtolower(trim($data['status'])) : '';
        $stored = isset($context['stored_status']) && is_string($context['stored_status']) ? $context['stored_status'] : '';
        $orderState = isset($context['order_state']) && is_string($context['order_state']) ? $context['order_state'] : self::ORDER_OTHER;

        switch ($status) {
            case 'paid':
                if ($stored === InvoiceRecords::STATUS_PAID) {
                    return $this->decision(self::ACTION_ALREADY_PAID, 200, false, null, '');
                }
                $expected = $context['expected_amount'] ?? null;
                $check = $this->checkAmount(
                    $data,
                    is_int($expected) || is_float($expected) ? (float) $expected : null,
                    isset($context['invoice_currency']) && is_string($context['invoice_currency']) ? $context['invoice_currency'] : ''
                );
                if (!$check['ok']) {
                    return $this->decision(
                        self::ACTION_AMOUNT_MISMATCH,
                        200,
                        $stored !== InvoiceRecords::STATUS_REVIEW,
                        InvoiceRecords::STATUS_REVIEW,
                        $check['reason']
                    );
                }
                if ($orderState === self::ORDER_AWAITING) {
                    return $this->decision(self::ACTION_MARK_PAID, 200, true, InvoiceRecords::STATUS_PAID, '');
                }
                if ($orderState === self::ORDER_PAID) {
                    return $this->decision(self::ACTION_PAID_ELSEWHERE, 200, true, InvoiceRecords::STATUS_PAID, '');
                }

                return $this->decision(
                    self::ACTION_NEEDS_REVIEW,
                    200,
                    $stored !== InvoiceRecords::STATUS_REVIEW,
                    InvoiceRecords::STATUS_REVIEW,
                    ''
                );

            case 'expired':
                if (in_array($stored, [InvoiceRecords::STATUS_PAID, InvoiceRecords::STATUS_REVIEW, InvoiceRecords::STATUS_EXPIRED], true)) {
                    return $this->decision(self::ACTION_UNCHANGED, 200, false, null, '');
                }

                return $this->decision(
                    self::ACTION_EXPIRED,
                    200,
                    $orderState === self::ORDER_AWAITING,
                    InvoiceRecords::STATUS_EXPIRED,
                    ''
                );

            case 'pending':
            case 'confirming':
                if (in_array($stored, [InvoiceRecords::STATUS_PAID, InvoiceRecords::STATUS_REVIEW], true) || $stored === $status) {
                    return $this->decision(self::ACTION_UNCHANGED, 200, false, null, '');
                }

                return $this->decision(self::ACTION_OPEN, 200, false, $status, '');

            default:
                return $this->decision(self::ACTION_IGNORED, 200, false, null, '');
        }
    }

    /**
     * The payment fields Payvify reports, each kept only when it has the expected shape.
     *
     * @param array<string, mixed> $data
     * @return array{network: string, currency: string, pay_amount: string, tx_hash: string}
     */
    public function paymentFields(array $data): array
    {
        $network = isset($data['network']) && is_string($data['network']) && preg_match('/^[a-z0-9_]{2,32}$/', $data['network']) === 1
            ? $data['network'] : '';
        $currency = isset($data['currency']) && is_string($data['currency']) && preg_match('/^[A-Z0-9]{2,16}$/', $data['currency']) === 1
            ? $data['currency'] : '';
        $payAmount = '';
        if (isset($data['pay_amount']) && (is_string($data['pay_amount']) || is_int($data['pay_amount']) || is_float($data['pay_amount']))) {
            $candidate = (string) $data['pay_amount'];
            if (preg_match('/^\d{1,30}(\.\d{1,18})?$/', $candidate) === 1) {
                $payAmount = $candidate;
            }
        }
        $txHash = isset($data['tx_hash']) && is_string($data['tx_hash']) && preg_match('/^[A-Za-z0-9]{8,100}$/', $data['tx_hash']) === 1
            ? $data['tx_hash'] : '';

        return ['network' => $network, 'currency' => $currency, 'pay_amount' => $payAmount, 'tx_hash' => $txHash];
    }

    /**
     * "<pay_amount> <currency> on <network>. Transaction: <tx_hash>"
     *
     * @param array{network: string, currency: string, pay_amount: string, tx_hash: string} $fields
     */
    public function paymentSummary(array $fields): string
    {
        $amount = $fields['pay_amount'] !== '' ? $fields['pay_amount'] : 'unknown amount';
        $coin = $fields['currency'] !== '' ? ' ' . $fields['currency'] : '';
        $network = $fields['network'] !== '' ? ' on ' . $this->rails->networkName($fields['network']) : '';
        $tx = $fields['tx_hash'] !== '' ? $fields['tx_hash'] : 'not reported';

        return $amount . $coin . $network . '. Transaction: ' . $tx;
    }

    /**
     * The order note for a decision (empty when the decision adds none).
     *
     * @param array{action: string, reason: string} $decision
     * @param array{network: string, currency: string, pay_amount: string, tx_hash: string} $fields
     * @param string $orderStateLabel how the order state reads to a merchant, e.g. "Canceled"
     */
    public function noteText(array $decision, string $invoiceId, array $fields, string $orderStateLabel = ''): string
    {
        $summary = $this->paymentSummary($fields);
        switch ($decision['action']) {
            case self::ACTION_MARK_PAID:
                return 'Payvify payment confirmed: ' . $summary . ' Payvify invoice: ' . $invoiceId . '.';
            case self::ACTION_AMOUNT_MISMATCH:
                return 'Payvify reported a payment that does not match this order, so the order was not changed. '
                    . $decision['reason'] . ' Invoice ' . $invoiceId . ', payment: ' . $summary
                    . ' Check it in your Payvify dashboard before you ship.';
            case self::ACTION_PAID_ELSEWHERE:
                return 'Payvify confirmed a payment for invoice ' . $invoiceId . ' (' . $summary . '), but this order was already paid. '
                    . 'If the customer paid twice, refund the extra payment from your wallet.';
            case self::ACTION_NEEDS_REVIEW:
                $state = $orderStateLabel !== '' ? $orderStateLabel : 'no longer awaiting payment';

                return 'Payvify confirmed a payment for invoice ' . $invoiceId . ' (' . $summary . '), but the order is ' . $state
                    . ', so it was not changed. Review the order, or refund the customer from your wallet.';
            case self::ACTION_EXPIRED:
                return 'Payvify invoice expired without payment (' . $invoiceId . '). The order still waits for payment; '
                    . 'if the customer starts the payment again, a new invoice is created.';
            default:
                return '';
        }
    }

    /**
     * @return array{action: string, http: int, note: bool, status: string|null, reason: string}
     */
    private function decision(string $action, int $http, bool $note, ?string $status, string $reason): array
    {
        return ['action' => $action, 'http' => $http, 'note' => $note, 'status' => $status, 'reason' => $reason];
    }

    /**
     * @return array{ok: bool, reason: string}
     */
    private function amountFail(string $reason): array
    {
        return ['ok' => false, 'reason' => $reason];
    }

    /**
     * @return array{ok: bool, status: int, error: string, payload: array<string, mixed>}
     */
    private function refuse(int $status, string $error): array
    {
        return ['ok' => false, 'status' => $status, 'error' => $error, 'payload' => []];
    }
}
