<?php
/**
 * Payvify crypto payments for PrestaShop.
 *
 * @author    Payvify
 * @copyright 2026 Payvify
 * @license   MIT License. Copyright (c) 2026 Payvify. See LICENSE.md in this module.
 * @link      https://payvify.io/integrations/prestashop
 */
if (!defined('_PS_VERSION_')) {
    exit;
}

/**
 * Applies what Payvify reports about an invoice to the PrestaShop order.
 *
 * The same rules run for a signed webhook and for a status answer the module
 * fetched itself (customer return, order page, cron): the invoice must be one
 * the module created for that order, a paid amount must match the order
 * total, and an order is moved to "Payment accepted" exactly once, only from
 * "Awaiting Payvify payment". Everything else becomes a note for the merchant.
 */
class PayvifyPaymentProcessor
{
    /** Status checks cover invoices created in the last 48 hours. */
    const POLL_WINDOW_SECONDS = 172800;

    /** @var string */
    private $webhookSecret;
    /** @var string */
    private $apiBase;
    /** @var PayvifyOrderStore */
    private $store;
    /** @var PayvifyShop */
    private $shop;
    /** @var PayvifyLogger */
    private $logger;
    /** @var PayvifyApiClient|null */
    private $client;
    /** @var callable|null */
    private $clock;

    /**
     * @param string $webhookSecret
     * @param string $apiBase normalised Payvify URL
     * @param PayvifyOrderStore $store
     * @param PayvifyShop $shop
     * @param PayvifyLogger $logger
     * @param PayvifyApiClient|null $client needed for status checks
     * @param callable|null $clock returns Unix time (tests)
     */
    public function __construct($webhookSecret, $apiBase, $store, $shop, $logger, $client = null, $clock = null)
    {
        $this->webhookSecret = (string) $webhookSecret;
        $this->apiBase = (string) $apiBase;
        $this->store = $store;
        $this->shop = $shop;
        $this->logger = $logger;
        $this->client = $client;
        $this->clock = $clock;
    }

    /**
     * @return int
     */
    public function now()
    {
        return $this->clock !== null ? (int) call_user_func($this->clock) : time();
    }

    /**
     * Handles a webhook request. The signature is checked before anything else.
     *
     * @param string $method
     * @param string $rawBody
     * @param string|null $signatureHeader
     *
     * @return array array(int HTTP status, array JSON body)
     */
    public function handleWebhook($method, $rawBody, $signatureHeader)
    {
        $check = PayvifyWebhookVerifier::verify($method, $rawBody, $signatureHeader, $this->webhookSecret, $this->now());
        if (!$check['ok']) {
            if ($check['status'] !== 405) {
                $this->logger->warning('Webhook refused (HTTP ' . $check['status'] . '): ' . $check['error'], null, null, true);
            }

            return array($check['status'], array('error' => $check['error']));
        }

        return $this->apply($check['payload'], 'webhook');
    }

    /**
     * @param array $data webhook body or status answer: invoice_id, order_id, status, amounts, payment fields
     * @param string $source "webhook" or "status check", for notes and logs
     *
     * @return array array(int HTTP status, array JSON body)
     */
    public function apply(array $data, $source)
    {
        $invoiceId = isset($data['invoice_id']) && is_string($data['invoice_id']) ? $data['invoice_id'] : '';
        $orderRef = isset($data['order_id']) && is_scalar($data['order_id']) ? trim((string) $data['order_id']) : '';
        if ($invoiceId === '' || $orderRef === '') {
            return array(400, array('error' => 'invoice_id and order_id are required.'));
        }
        $order = preg_match('/^\d{1,10}$/', $orderRef) ? $this->shop->loadOrder((int) $orderRef) : null;
        if ($order === null) {
            return array(404, array('error' => 'Order not found.'));
        }
        $row = $this->store->findByInvoiceId($invoiceId);
        if ($row === null || (int) $row['id_order'] !== (int) $order->id) {
            $this->logger->warning(
                'Refused a ' . $source . ' for order ' . (int) $order->id . ': ' . $invoiceId . ' is not an invoice this shop created for that order.',
                'Order',
                (int) $order->id,
                true
            );

            return array(400, array('error' => 'invoice_id does not match the invoice stored for this order.'));
        }

        $status = isset($data['status']) && is_string($data['status']) ? strtolower($data['status']) : '';
        switch ($status) {
            case 'paid':
                return $this->applyPaid((int) $order->id, $invoiceId, $data, $source);
            case 'expired':
                return $this->applyExpired($order, $row);
            case 'pending':
            case 'confirming':
                return $this->applyOpen($row, $status, $data);
            default:
                return array(200, array('result' => 'ignored'));
        }
    }

    /**
     * Asks Payvify for the current status of one invoice and applies it.
     *
     * @param array $row payvify_order row
     * @param int $timeout seconds
     *
     * @return string result: paid, already_paid, amount_mismatch, order_not_awaiting, needs_review,
     *                expired, noted, unchanged, ignored, error, not_configured
     */
    public function checkInvoice(array $row, $timeout = PayvifyApiClient::STATUS_TIMEOUT)
    {
        if ($this->client === null || !PayvifySettings::isAuthoritativeBase($this->apiBase)) {
            return 'not_configured';
        }
        $invoiceId = (string) $row['invoice_id'];
        $this->store->update($invoiceId, array('checked_at' => PayvifyOrderStore::now()));
        $response = $this->client->getInvoice($invoiceId, $timeout);
        if ((int) $response['status'] !== 200 || !is_array($response['body'])) {
            if ((int) $response['status'] === 404) {
                $this->logger->warning('Payvify does not know invoice ' . $invoiceId . ' of order ' . (int) $row['id_order'] . '. Was the Payvify URL changed?', 'Order', (int) $row['id_order'], true);
            } else {
                $this->logger->debug('Status check of ' . $invoiceId . ' failed: ' . PayvifyApiClient::describeError($response), 'Order', (int) $row['id_order']);
            }

            return 'error';
        }
        $body = $response['body'];
        if (!isset($body['invoice_id']) || $body['invoice_id'] !== $invoiceId) {
            return 'error';
        }
        if (isset($body['order_id']) && (string) $body['order_id'] !== (string) (int) $row['id_order']) {
            $this->logger->warning('Payvify reports invoice ' . $invoiceId . ' for another order (' . (string) $body['order_id'] . '); it was not applied.', 'Order', (int) $row['id_order'], true);

            return 'error';
        }
        $body['order_id'] = (string) (int) $row['id_order'];
        $result = $this->apply($body, 'status check');

        return isset($result[1]['result']) ? (string) $result[1]['result'] : 'error';
    }

    /**
     * Checks the invoices of one order that can still change (customer return, order page),
     * newest first.
     *
     * @param int $idOrder
     * @param int $timeout seconds per request
     * @param int $minInterval skip invoices checked less than this many seconds ago
     * @param int $maxChecks at most this many requests, so a slow answer cannot hold a page for long
     *
     * @return string the last result, "none" when nothing needed a check
     */
    public function checkOrder($idOrder, $timeout = 8, $minInterval = 0, $maxChecks = 3)
    {
        $result = 'none';
        $checked = 0;
        $now = $this->now();
        foreach ($this->store->listForOrder((int) $idOrder) as $row) {
            if ($checked >= max(1, (int) $maxChecks)) {
                break;
            }
            if (!$this->isCheckable($row, $now)) {
                continue;
            }
            if ($minInterval > 0 && !empty($row['checked_at'])) {
                $last = strtotime($row['checked_at'] . ' UTC');
                if ($last !== false && $now - $last < $minInterval) {
                    continue;
                }
            }
            ++$checked;
            $result = $this->checkInvoice($row, $timeout);
            if ($result === 'paid' || $result === 'already_paid') {
                break;
            }
        }

        return $result;
    }

    /**
     * The scheduled check: at most $limit invoices, oldest check first, within a time budget.
     *
     * @param int $limit
     * @param int $budgetSeconds
     *
     * @return array counts: checked, paid, expired, unchanged, review, errors
     */
    public function pollRecent($limit = 20, $budgetSeconds = 40)
    {
        $summary = array('checked' => 0, 'paid' => 0, 'expired' => 0, 'unchanged' => 0, 'review' => 0, 'errors' => 0);
        if ($this->client === null || !PayvifySettings::isAuthoritativeBase($this->apiBase)) {
            $summary['errors'] = 1;
            $summary['error'] = 'The Payvify URL is not set or not https.';

            return $summary;
        }
        $started = $this->now();
        $since = gmdate('Y-m-d H:i:s', $started - self::POLL_WINDOW_SECONDS);
        foreach ($this->store->listForPolling((int) $limit, $since, $this->shop->awaitingStateId()) as $row) {
            if ($this->now() - $started >= (int) $budgetSeconds) {
                break;
            }
            $result = $this->checkInvoice($row);
            ++$summary['checked'];
            if ($result === 'paid') {
                ++$summary['paid'];
            } elseif ($result === 'expired') {
                ++$summary['expired'];
            } elseif (in_array($result, array('amount_mismatch', 'order_not_awaiting', 'needs_review'), true)) {
                ++$summary['review'];
            } elseif ($result === 'error' || $result === 'not_configured') {
                ++$summary['errors'];
            } else {
                ++$summary['unchanged'];
            }
        }

        return $summary;
    }

    /**
     * @param array $row
     * @param int $now
     *
     * @return bool
     */
    private function isCheckable(array $row, $now)
    {
        if (!in_array($row['status'], array(PayvifyOrderStore::STATUS_PENDING, PayvifyOrderStore::STATUS_CONFIRMING, PayvifyOrderStore::STATUS_EXPIRED), true)) {
            return false;
        }
        $created = strtotime($row['created_at'] . ' UTC');

        return $created !== false && $now - $created <= self::POLL_WINDOW_SECONDS;
    }

    /**
     * @param array $row
     * @param string $status pending or confirming
     * @param array $data
     *
     * @return array
     */
    private function applyOpen(array $row, $status, array $data)
    {
        if (in_array($row['status'], array(PayvifyOrderStore::STATUS_PAID, PayvifyOrderStore::STATUS_REVIEW), true)) {
            return array(200, array('result' => 'unchanged'));
        }
        // Keep what is already known (for example a seen transaction) when a report leaves a field out.
        $fields = array_merge(array('status' => $status), array_filter(self::paymentFields($data), 'strlen'));
        $expires = isset($data['expires_at']) ? self::utcFromIso($data['expires_at']) : null;
        if ($expires !== null) {
            $fields['expires_at'] = $expires;
        }
        $this->store->updateOpen((string) $row['invoice_id'], $fields);

        return array(200, array('result' => $row['status'] === $status ? 'unchanged' : 'noted'));
    }

    /**
     * @param Order $order
     * @param array $row
     *
     * @return array
     */
    private function applyExpired($order, array $row)
    {
        $final = array(PayvifyOrderStore::STATUS_PAID, PayvifyOrderStore::STATUS_REVIEW, PayvifyOrderStore::STATUS_EXPIRED);
        if (in_array($row['status'], $final, true)) {
            return array(200, array('result' => 'unchanged'));
        }
        $this->store->updateOpen((string) $row['invoice_id'], array('status' => PayvifyOrderStore::STATUS_EXPIRED));
        if ($this->shop->isAwaiting($order)) {
            $this->note(
                $order,
                (string) $row['invoice_id'],
                'info',
                'Payvify invoice expired without payment. Invoice ' . $row['invoice_id'] . '; the order still waits for payment and the customer can start a new payment from the order page.'
            );
        }

        return array(200, array('result' => 'expired'));
    }

    /**
     * @param int $idOrder
     * @param string $invoiceId
     * @param array $data
     * @param string $source
     *
     * @return array
     */
    private function applyPaid($idOrder, $invoiceId, array $data, $source)
    {
        $lockName = 'order_' . (int) $idOrder;
        $locked = $this->store->lock($lockName, 10);
        try {
            return $this->applyPaidLocked($idOrder, $invoiceId, $data, $source);
        } finally {
            if ($locked) {
                $this->store->unlock($lockName);
            }
        }
    }

    /**
     * @param int $idOrder
     * @param string $invoiceId
     * @param array $data
     * @param string $source
     *
     * @return array
     */
    private function applyPaidLocked($idOrder, $invoiceId, array $data, $source)
    {
        // Read the invoice and the order again now that no other request can change them.
        $row = $this->store->findByInvoiceId($invoiceId);
        $order = $this->shop->loadOrder($idOrder);
        if ($row === null || $order === null) {
            return array(404, array('error' => 'Order not found.'));
        }
        if ($row['status'] === PayvifyOrderStore::STATUS_PAID) {
            return array(200, array('result' => 'already_paid'));
        }
        if ($row['status'] === PayvifyOrderStore::STATUS_REVIEW) {
            return array(200, array('result' => 'needs_review'));
        }

        $payment = self::paymentFields($data);
        $summary = self::paymentSummary($payment);
        $orders = $this->shop->ordersForPayment($order);
        $expected = PayvifyAmount::expectedInInvoiceCurrency(
            $this->shop->orderTotal($orders),
            (string) $row['order_currency'],
            (string) $row['amount_currency'],
            (float) $row['rate']
        );
        $amountCheck = PayvifyAmount::check($data, $expected, (string) $row['amount_currency']);

        if (!$amountCheck['ok']) {
            if ($this->store->claimFinal($invoiceId, PayvifyOrderStore::STATUS_REVIEW, $payment)) {
                $this->note(
                    $order,
                    $invoiceId,
                    'review',
                    'Payvify reported a payment that does not match this order, so the order was not changed. ' . $amountCheck['reason']
                    . ' Payment: ' . $summary . ' Check it in your Payvify dashboard before you ship.'
                );
                $this->logger->warning('Payment for order ' . (int) $order->id . ' needs a review: ' . $amountCheck['reason'], 'Order', (int) $order->id);
            }

            return array(200, array('result' => 'amount_mismatch'));
        }

        if ($this->store->hasOtherPaidInvoice((int) $order->id, $invoiceId)) {
            if ($this->store->claimFinal($invoiceId, PayvifyOrderStore::STATUS_REVIEW, $payment)) {
                $this->note(
                    $order,
                    $invoiceId,
                    'review',
                    'Payvify confirmed a second payment for this order, which an earlier Payvify invoice had already paid: ' . $summary
                    . ' Refund the extra payment from your wallet if the customer paid twice.'
                );
                $this->logger->warning('Order ' . (int) $order->id . ' received a second Payvify payment (' . $invoiceId . ').', 'Order', (int) $order->id);
            }

            return array(200, array('result' => 'already_paid'));
        }

        if ($this->shop->isPaid($order)) {
            if ($this->store->claimFinal($invoiceId, PayvifyOrderStore::STATUS_PAID, $payment)) {
                $this->note(
                    $order,
                    $invoiceId,
                    'info',
                    'Payvify confirmed the payment of ' . $invoiceId . ' (' . $summary . '). The order was already marked as paid, so its status was not changed.'
                );
            }

            return array(200, array('result' => 'already_paid'));
        }

        if (!$this->shop->isAwaiting($order)) {
            if ($this->store->claimFinal($invoiceId, PayvifyOrderStore::STATUS_REVIEW, $payment)) {
                $this->note(
                    $order,
                    $invoiceId,
                    'review',
                    'Payvify confirmed a payment (' . $summary . '), but the order is in the status "' . $this->shop->stateName($order)
                    . '", so it was not changed. Reopen the order, or refund the customer from your wallet.'
                );
                $this->logger->warning('Order ' . (int) $order->id . ' was paid with Payvify while not awaiting payment.', 'Order', (int) $order->id);
            }

            return array(200, array('result' => 'order_not_awaiting'));
        }

        if (!$this->store->claimFinal($invoiceId, PayvifyOrderStore::STATUS_PAID, $payment)) {
            return array(200, array('result' => 'already_paid'));
        }

        try {
            foreach ($orders as $each) {
                if ($this->shop->isAwaiting($each)) {
                    $this->shop->markPaid($each, $payment['tx_hash']);
                }
            }
        } catch (Throwable $e) {
            // Undo the claim so the next webhook delivery or status check applies the payment again.
            $this->store->update($invoiceId, array('status' => (string) $row['status']));
            $this->logger->error('Order ' . (int) $order->id . ' could not be marked as paid: ' . $e->getMessage(), 'Order', (int) $order->id);

            return array(500, array('error' => 'The order could not be updated. It will be tried again.'));
        }

        $this->note(
            $order,
            $invoiceId,
            'info',
            'Payvify payment confirmed: ' . $summary
        );
        $this->logger->debug('Order ' . (int) $order->id . ' paid (' . $source . ', ' . $invoiceId . ').', 'Order', (int) $order->id);

        return array(200, array('result' => 'paid'));
    }

    /**
     * Records a note in the module's table (order page panel) and as an internal note on the order.
     *
     * @param Order $order
     * @param string $invoiceId
     * @param string $kind info or review
     * @param string $text
     */
    private function note($order, $invoiceId, $kind, $text)
    {
        $this->store->addNote((int) $order->id, $invoiceId, $kind, $text);
        try {
            $this->shop->addOrderNote($order, $text);
        } catch (Throwable $e) {
            $this->logger->warning('Could not add the note to order ' . (int) $order->id . ': ' . $e->getMessage(), 'Order', (int) $order->id);
        }
    }

    /**
     * The payment fields from Payvify, each kept only when it has the expected shape.
     *
     * @param array $data
     *
     * @return array network, pay_currency, pay_amount, tx_hash (empty strings when absent)
     */
    public static function paymentFields(array $data)
    {
        $network = isset($data['network']) && is_string($data['network']) && preg_match('/^[a-z0-9_]{2,32}$/', $data['network']) ? $data['network'] : '';
        $currency = isset($data['currency']) && is_string($data['currency']) && preg_match('/^[A-Z0-9]{2,16}$/', $data['currency']) ? $data['currency'] : '';
        $payAmount = isset($data['pay_amount']) && is_scalar($data['pay_amount']) && preg_match('/^\d{1,30}(\.\d{1,18})?$/', (string) $data['pay_amount']) ? (string) $data['pay_amount'] : '';
        $txHash = isset($data['tx_hash']) && is_string($data['tx_hash']) && preg_match('/^[A-Za-z0-9]{8,160}$/', $data['tx_hash']) ? $data['tx_hash'] : '';

        return array('network' => $network, 'pay_currency' => $currency, 'pay_amount' => $payAmount, 'tx_hash' => $txHash);
    }

    /**
     * "<pay_amount> <currency> on <network>. Transaction: <tx_hash>"
     *
     * @param array $payment from paymentFields()
     *
     * @return string
     */
    public static function paymentSummary(array $payment)
    {
        $amount = $payment['pay_amount'] !== '' ? $payment['pay_amount'] : 'unknown amount';
        $coin = $payment['pay_currency'] !== '' ? ' ' . $payment['pay_currency'] : '';
        $network = $payment['network'] !== '' ? ' on ' . PayvifyRails::networkName($payment['network']) : '';
        $tx = $payment['tx_hash'] !== '' ? $payment['tx_hash'] : 'not reported';

        return $amount . $coin . $network . '. Transaction: ' . $tx;
    }

    /**
     * @param mixed $value ISO 8601
     *
     * @return string|null UTC "Y-m-d H:i:s"
     */
    public static function utcFromIso($value)
    {
        $time = PayvifyWebhookVerifier::parseTimestamp($value);

        return $time === null ? null : gmdate('Y-m-d H:i:s', $time);
    }
}
