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
 * Keeps a Payvify order open while its payment can still arrive.
 *
 * Magento's cron job sales_clean_orders cancels orders left in Pending Payment
 * for longer than "Pending Payment Order Lifetime" (Stores > Configuration >
 * Sales > Sales > Orders Cron Settings, 480 minutes by default). A Bitcoin,
 * Litecoin or Dogecoin payment can wait for confirmations longer than that, and
 * an invoice can be set to last up to 24 hours. While that cleanup runs, a
 * Payvify order is not canceled if an invoice is confirming, or its latest
 * invoice is pending and not yet expired. Once the invoice has expired the
 * cleanup cancels it as usual. Nothing else that cancels orders is affected.
 *
 * Registered through two plugins (Plugin\CleanExpiredOrdersPlugin around the
 * cleanup, Plugin\OrderCancelPlugin around OrderManagementInterface::cancel); one
 * shared instance carries the "cleanup running" flag between them.
 */
class PendingOrderGuard
{
    /** @var OrderLock */
    private $orderLock;

    /** @var InvoiceRecords */
    private $records;

    /** @var Logger */
    private $logger;

    /** @var bool */
    private $cleanupRunning = false;

    public function __construct(OrderLock $orderLock, InvoiceRecords $records, Logger $logger)
    {
        $this->orderLock = $orderLock;
        $this->records = $records;
        $this->logger = $logger;
    }

    /**
     * Runs Magento's pending-order cleanup with the guard active.
     *
     * @template T
     * @param callable(): T $proceed
     * @return T
     */
    public function runCleanup(callable $proceed)
    {
        $previous = $this->cleanupRunning;
        $this->cleanupRunning = true;
        try {
            return $proceed();
        } finally {
            $this->cleanupRunning = $previous;
        }
    }

    /**
     * False when the cleanup is about to cancel a Payvify order whose payment can
     * still arrive; true in every other case (other orders, other callers).
     */
    public function mayCancel(int $orderId): bool
    {
        if (!$this->cleanupRunning) {
            return true;
        }
        try {
            $order = $this->orderLock->load($orderId);
        } catch (\Throwable $e) {
            return true;
        }
        $payment = $order->getPayment();
        if ($payment === null || $payment->getMethod() !== Config::METHOD_CODE) {
            return true;
        }
        $records = $this->records->decode($payment->getAdditionalInformation(InvoiceRecords::INFO_KEY));
        if (!$this->records->holdsOrder($records, time())) {
            return true;
        }
        $this->logger->debug(
            'Order #' . $order->getIncrementId() . ' stays in Pending Payment after its Pending Payment Order Lifetime: its Payvify invoice can still be paid or a payment is confirming.',
            [],
            (int) $order->getStoreId()
        );

        return false;
    }
}
