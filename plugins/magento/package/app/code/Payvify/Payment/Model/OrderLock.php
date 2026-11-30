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

use Magento\Framework\Exception\NoSuchEntityException;
use Magento\Sales\Model\Order;
use Magento\Sales\Model\OrderFactory;
use Magento\Sales\Model\ResourceModel\Order as OrderResource;

/**
 * Serialises every change the module makes to one order.
 *
 * A webhook, the cron status check and the customer's return can report the
 * same payment at the same moment. Each change runs inside a database
 * transaction that first locks the order row (SELECT ... FOR UPDATE) and then
 * reads the order again, so the second request waits, sees the order already
 * paid and does nothing: an order is invoiced exactly once.
 *
 * The transaction is opened and closed through the order resource model, so
 * Magento's after-commit callbacks still run. A row lock is used instead of
 * Magento's lock manager because cron already holds a lock-manager lock while
 * a job runs, and the database lock backend allows only one per connection.
 *
 * Starting a payment calls Payvify, which must not happen inside a transaction
 * that holds the order row; runExclusive() serialises it with a named lock instead.
 */
class OrderLock
{
    /** @var OrderResource */
    private $orderResource;

    /** @var OrderFactory */
    private $orderFactory;

    public function __construct(OrderResource $orderResource, OrderFactory $orderFactory)
    {
        $this->orderResource = $orderResource;
        $this->orderFactory = $orderFactory;
    }

    /**
     * Runs $callback with a freshly loaded order while holding the lock on its row.
     *
     * @template T
     * @param callable(Order): T $callback
     * @return T
     * @throws NoSuchEntityException when the order does not exist
     * @throws \Throwable whatever the callback throws (the transaction is rolled back)
     */
    public function run(int $orderId, callable $callback)
    {
        $connection = $this->orderResource->getConnection();
        $this->orderResource->beginTransaction();
        try {
            $select = $connection->select()
                ->from($this->orderResource->getMainTable(), ['entity_id'])
                ->where('entity_id = ?', $orderId)
                ->forUpdate(true);
            if ($connection->fetchOne($select) === false) {
                throw new NoSuchEntityException(__('The order %1 does not exist.', $orderId));
            }
            $order = $this->load($orderId);
            $result = $callback($order);
            $this->orderResource->commit();

            return $result;
        } catch (\Throwable $e) {
            $this->orderResource->rollBack();
            throw $e;
        }
    }

    /**
     * Runs $callback while holding a named database lock for the order (MySQL
     * GET_LOCK), without a transaction, so it may call Payvify: a second request
     * for the same order (a reload, a second tab) waits, then sees what the first
     * one stored. If the lock cannot be had within $waitSeconds the callback runs
     * anyway; Payvify itself hands back the invoice of a repeated request.
     *
     * @template T
     * @param callable(): T $callback
     * @return T
     */
    public function runExclusive(int $orderId, callable $callback, int $waitSeconds = 25)
    {
        $connection = $this->orderResource->getConnection();
        $name = 'payvify_order_' . substr(hash('sha256', $this->orderResource->getMainTable()), 0, 12) . '_' . $orderId;
        try {
            $locked = (int) $connection->fetchOne('SELECT GET_LOCK(?, ?)', [$name, $waitSeconds]) === 1;
        } catch (\Throwable $e) {
            $locked = false;
        }
        try {
            return $callback();
        } finally {
            if ($locked) {
                try {
                    $connection->fetchOne('SELECT RELEASE_LOCK(?)', [$name]);
                } catch (\Throwable $e) {
                    // The lock goes with the connection anyway.
                }
            }
        }
    }

    /**
     * Loads an order straight from the database (no repository cache).
     *
     * @throws NoSuchEntityException
     */
    public function load(int $orderId): Order
    {
        $order = $this->orderFactory->create();
        $this->orderResource->load($order, $orderId);
        if (!$order->getEntityId()) {
            throw new NoSuchEntityException(__('The order %1 does not exist.', $orderId));
        }

        return $order;
    }
}
