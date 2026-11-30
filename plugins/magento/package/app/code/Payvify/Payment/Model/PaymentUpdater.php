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

use Magento\Framework\DB\TransactionFactory;
use Magento\Framework\Exception\LocalizedException;
use Magento\Sales\Model\Order;
use Magento\Sales\Model\Order\Email\Sender\InvoiceSender;
use Magento\Sales\Model\Order\Email\Sender\OrderSender;
use Magento\Sales\Model\Order\Invoice;
use Magento\Sales\Model\Order\Payment\Transaction;
use Magento\Sales\Model\ResourceModel\Order as OrderResource;
use Magento\Sales\Model\Service\InvoiceService;
use Payvify\Payment\Model\Api\Client;

/**
 * Applies what Payvify reports about an invoice to the Magento order.
 *
 * The same rules run for a signed webhook and for a status answer the module
 * fetched itself (customer return, cron): the invoice must be one the store
 * created for that order, a paid amount must match the order total in the
 * invoice currency, and an order is invoiced exactly once, only while it waits
 * for payment. Everything else becomes a note for the merchant, added once.
 */
class PaymentUpdater
{
    /** Status checks cover invoices created in the last 48 hours. */
    public const POLL_WINDOW_SECONDS = 172800;

    /** @var OrderLock */
    private $orderLock;

    /** @var OrderResource */
    private $orderResource;

    /** @var WebhookValidator */
    private $validator;

    /** @var InvoiceRecords */
    private $records;

    /** @var AmountResolver */
    private $amounts;

    /** @var InvoiceService */
    private $invoiceService;

    /** @var TransactionFactory */
    private $transactionFactory;

    /** @var OrderSender */
    private $orderSender;

    /** @var InvoiceSender */
    private $invoiceSender;

    /** @var Config */
    private $config;

    /** @var SettingsValidator */
    private $settings;

    /** @var Client */
    private $client;

    /** @var Logger */
    private $logger;

    public function __construct(
        OrderLock $orderLock,
        OrderResource $orderResource,
        WebhookValidator $validator,
        InvoiceRecords $records,
        AmountResolver $amounts,
        InvoiceService $invoiceService,
        TransactionFactory $transactionFactory,
        OrderSender $orderSender,
        InvoiceSender $invoiceSender,
        Config $config,
        SettingsValidator $settings,
        Client $client,
        Logger $logger
    ) {
        $this->orderLock = $orderLock;
        $this->orderResource = $orderResource;
        $this->validator = $validator;
        $this->records = $records;
        $this->amounts = $amounts;
        $this->invoiceService = $invoiceService;
        $this->transactionFactory = $transactionFactory;
        $this->orderSender = $orderSender;
        $this->invoiceSender = $invoiceSender;
        $this->config = $config;
        $this->settings = $settings;
        $this->client = $client;
        $this->logger = $logger;
    }

    /**
     * How the order stands for Payvify: awaiting (can still be paid), paid, closed
     * (canceled or closed) or other (on hold, in payment review).
     */
    public function orderCondition(Order $order): string
    {
        $state = (string) $order->getState();
        if ($state === Order::STATE_CANCELED || $state === Order::STATE_CLOSED) {
            return WebhookValidator::ORDER_CLOSED;
        }
        if ($state === Order::STATE_PROCESSING || $state === Order::STATE_COMPLETE) {
            return WebhookValidator::ORDER_PAID;
        }
        $grandTotal = (float) $order->getBaseGrandTotal();
        if ($grandTotal > 0 && (float) $order->getBaseTotalPaid() >= $grandTotal - 0.005) {
            return WebhookValidator::ORDER_PAID;
        }
        if (($state === Order::STATE_PENDING_PAYMENT || $state === Order::STATE_NEW) && $order->canInvoice()) {
            return WebhookValidator::ORDER_AWAITING;
        }

        return WebhookValidator::ORDER_OTHER;
    }

    /**
     * Applies a verified webhook body or status answer to an order.
     *
     * @param array<string, mixed> $data
     * @param string $source "webhook", "return" or "status check", for notes and logs
     * @return array{http: int, result: string, error: string}
     */
    public function apply(int $orderId, array $data, string $source): array
    {
        $applied = $this->orderLock->run($orderId, function (Order $order) use ($data, $source): array {
            return $this->applyLocked($order, $data, $source);
        });
        if ($applied['invoice'] instanceof Invoice) {
            // After the commit: an email problem must never undo or delay the payment.
            $this->sendEmails($applied['order'], $applied['invoice']);
        }

        return $applied['outcome'];
    }

    /**
     * Asks Payvify for the status of the order's invoices that can still change (newest
     * first) and applies the answer.
     *
     * @return string the last result: paid, already_paid, open, expired, amount_mismatch,
     *         needs_review, paid_elsewhere, unchanged, ignored, none (nothing to check),
     *         not_configured or error
     */
    public function checkOrder(int $orderId, string $source, int $timeout = Client::STATUS_TIMEOUT, int $maxInvoices = 3): string
    {
        try {
            $order = $this->orderLock->load($orderId);
        } catch (\Throwable $e) {
            return 'error';
        }
        $payment = $order->getPayment();
        if ($payment === null || $payment->getMethod() !== Config::METHOD_CODE) {
            return 'not_payvify';
        }
        $storeId = (int) $order->getStoreId();
        $base = $this->config->getApiBase($storeId);
        if (!$this->settings->isAuthoritativeBase($base)) {
            return 'not_configured';
        }
        $candidates = $this->records->checkable(
            $this->records->decode($payment->getAdditionalInformation(InvoiceRecords::INFO_KEY)),
            time(),
            self::POLL_WINDOW_SECONDS
        );
        $incrementId = (string) $order->getIncrementId();
        $result = 'none';
        $checked = 0;
        foreach ($candidates as $record) {
            if ($checked >= $maxInvoices) {
                break;
            }
            ++$checked;
            $invoiceId = (string) $record['id'];
            $response = $this->client->getInvoice($base, $invoiceId, $timeout);
            $body = $response['body'];
            if ($response['status'] !== 200 || !is_array($body)) {
                if ($response['status'] === 404) {
                    $this->logger->warning('Payvify does not know invoice ' . $invoiceId . ' of order #' . $incrementId . '. Was the Payvify URL changed?');
                } else {
                    $this->logger->debug('Status check of ' . $invoiceId . ' failed: ' . Client::describeError($response), [], $storeId);
                }
                $result = 'error';
                continue;
            }
            if (($body['invoice_id'] ?? null) !== $invoiceId) {
                $result = 'error';
                continue;
            }
            if (isset($body['order_id']) && is_scalar($body['order_id']) && (string) $body['order_id'] !== $incrementId) {
                $this->logger->warning('Payvify reports invoice ' . $invoiceId . ' for another order (' . (string) $body['order_id'] . '); it was not applied to order #' . $incrementId . '.');
                $result = 'error';
                continue;
            }
            $body['order_id'] = $incrementId;
            try {
                $outcome = $this->apply($orderId, $body, $source);
            } catch (\Throwable $e) {
                $this->logger->error('Payvify status for order #' . $incrementId . ' could not be applied: ' . $e->getMessage());
                $result = 'error';
                continue;
            }
            $result = $outcome['result'];
            if ($result === 'paid' || $result === WebhookValidator::ACTION_ALREADY_PAID) {
                break;
            }
        }

        return $result;
    }

    /**
     * @param array<string, mixed> $data
     * @return array{outcome: array{http: int, result: string, error: string}, invoice: Invoice|null, order: Order}
     */
    private function applyLocked(Order $order, array $data, string $source): array
    {
        $payment = $order->getPayment();
        if ($payment === null || $payment->getMethod() !== Config::METHOD_CODE) {
            return $this->result($order, 400, 'not_payvify', 'This order was not placed with Payvify.');
        }
        $invoiceId = isset($data['invoice_id']) && is_string($data['invoice_id']) ? $data['invoice_id'] : '';
        $records = $this->records->decode($payment->getAdditionalInformation(InvoiceRecords::INFO_KEY));
        $record = $this->records->get($records, $invoiceId);
        $decision = $this->validator->decide($data, [
            'known_invoice' => $record !== null,
            'stored_status' => $record !== null ? (string) ($record['status'] ?? '') : '',
            'order_state' => $this->orderCondition($order),
            'expected_amount' => $record !== null ? $this->amounts->expectedForOrder($order, $record) : null,
            'invoice_currency' => $record !== null ? (string) ($record['amount_currency'] ?? '') : '',
        ]);
        $incrementId = (string) $order->getIncrementId();
        $storeId = (int) $order->getStoreId();

        if ($decision['action'] === WebhookValidator::ACTION_INVOICE_MISMATCH) {
            $this->logger->warning(
                'Refused a Payvify ' . $source . ' for order #' . $incrementId . ': ' . ($invoiceId !== '' ? $invoiceId : 'the invoice')
                . ' is not an invoice this store created for that order.'
            );

            return $this->result($order, 400, $decision['action'], $decision['reason']);
        }
        if ($decision['status'] === null && !$decision['note']) {
            // Already paid, nothing new, or a status this module does not act on.
            return $this->result($order, 200, $decision['action']);
        }

        $fields = $this->validator->paymentFields($data);
        $update = ['status' => $decision['status'] ?? (string) ($record['status'] ?? '')];
        foreach (['tx_hash', 'network', 'currency', 'pay_amount'] as $key) {
            if ($fields[$key] !== '') {
                $update[$key] = $fields[$key];
            }
        }
        $expiresAt = $this->validator->parseTimestamp($data['expires_at'] ?? null);
        if ($expiresAt !== null) {
            $update['expires_at'] = $expiresAt;
        }
        $records = $this->records->put($records, $invoiceId, $update);
        $payment->setAdditionalInformation(InvoiceRecords::INFO_KEY, $this->records->encode($records));
        $latest = $this->records->latest($records);
        if ($decision['status'] !== null && $latest !== null && $latest['id'] === $invoiceId) {
            $payment->setAdditionalInformation('payvify_status', $decision['status']);
        }
        $note = $decision['note']
            ? $this->validator->noteText($decision, $invoiceId, $fields, $this->stateLabel($order))
            : '';

        if ($decision['action'] === WebhookValidator::ACTION_MARK_PAID) {
            $invoice = $this->markPaid($order, $invoiceId, $fields, $note);
            $this->logger->debug('Order #' . $incrementId . ' paid (' . $source . ', ' . $invoiceId . ').', [], $storeId);

            return ['outcome' => $this->outcome(200, 'paid'), 'invoice' => $invoice, 'order' => $order];
        }

        if ($note !== '') {
            $order->addCommentToStatusHistory($note, false, false);
        }
        if (in_array($decision['action'], [
            WebhookValidator::ACTION_AMOUNT_MISMATCH,
            WebhookValidator::ACTION_NEEDS_REVIEW,
            WebhookValidator::ACTION_PAID_ELSEWHERE,
        ], true)) {
            $this->logger->warning('Order #' . $incrementId . ' needs a review (' . $decision['action'] . ', ' . $invoiceId . '). ' . $decision['reason']);
        }
        $this->orderResource->save($order);

        return $this->result($order, 200, $decision['action']);
    }

    /**
     * Creates the paid Magento invoice with the transaction, and moves the order to Processing.
     *
     * @param array{network: string, currency: string, pay_amount: string, tx_hash: string} $fields
     * @throws LocalizedException when nothing can be invoiced (the transaction is rolled back)
     */
    private function markPaid(Order $order, string $invoiceId, array $fields, string $note): Invoice
    {
        $payment = $order->getPayment();
        $transactionId = $fields['tx_hash'] !== '' ? $fields['tx_hash'] : $invoiceId;

        $invoice = $this->invoiceService->prepareInvoice($order);
        if (!$invoice instanceof Invoice || (float) $invoice->getTotalQty() <= 0) {
            throw new LocalizedException(__('The order has nothing left to invoice.'));
        }
        $invoice->setRequestedCaptureCase(Invoice::CAPTURE_OFFLINE);
        $invoice->setTransactionId($transactionId);
        $invoice->register();

        $payment->setTransactionId($transactionId);
        $payment->setLastTransId($transactionId);
        $payment->setIsTransactionClosed(true);
        $details = ['payvify_invoice_id' => $invoiceId];
        foreach (['network', 'currency', 'pay_amount', 'tx_hash'] as $key) {
            if ($fields[$key] !== '') {
                $details[$key] = $fields[$key];
            }
        }
        $payment->setTransactionAdditionalInfo(Transaction::RAW_DETAILS, $details);
        $payment->addTransaction(Transaction::TYPE_CAPTURE, $invoice, true);
        $payment->setAdditionalInformation('payvify_invoice_id', $invoiceId);
        $payment->setAdditionalInformation('payvify_status', InvoiceRecords::STATUS_PAID);
        foreach (['tx_hash', 'network', 'currency', 'pay_amount'] as $key) {
            if ($fields[$key] !== '') {
                $payment->setAdditionalInformation('payvify_' . $key, $fields[$key]);
            }
        }

        $order->setState(Order::STATE_PROCESSING);
        $order->setStatus((string) $order->getConfig()->getStateDefaultStatus(Order::STATE_PROCESSING));
        if ($note !== '') {
            $order->addCommentToStatusHistory($note, false, false);
        }

        $this->transactionFactory->create()
            ->addObject($invoice)
            ->addObject($order)
            ->save();

        return $invoice;
    }

    private function sendEmails(Order $order, Invoice $invoice): void
    {
        try {
            // Magento does not send the order email when the order is placed with a
            // payment page (the customer has not paid yet); it goes out now.
            if (!$order->getEmailSent()) {
                $this->orderSender->send($order);
            }
        } catch (\Throwable $e) {
            $this->logger->warning('The order email for order #' . $order->getIncrementId() . ' could not be sent: ' . $e->getMessage());
        }
        try {
            $this->invoiceSender->send($invoice);
        } catch (\Throwable $e) {
            $this->logger->warning('The invoice email for order #' . $order->getIncrementId() . ' could not be sent: ' . $e->getMessage());
        }
    }

    private function stateLabel(Order $order): string
    {
        $label = '';
        try {
            $label = trim((string) $order->getStatusLabel());
        } catch (\Throwable $e) {
            $label = '';
        }
        if ($label === '') {
            $label = (string) $order->getState();
        }

        return $label !== '' ? 'in the status "' . $label . '"' : '';
    }

    /**
     * @return array{outcome: array{http: int, result: string, error: string}, invoice: null, order: Order}
     */
    private function result(Order $order, int $http, string $result, string $error = ''): array
    {
        return ['outcome' => $this->outcome($http, $result, $error), 'invoice' => null, 'order' => $order];
    }

    /**
     * @return array{http: int, result: string, error: string}
     */
    private function outcome(int $http, string $result, string $error = ''): array
    {
        return ['http' => $http, 'result' => $result, 'error' => $error];
    }
}
