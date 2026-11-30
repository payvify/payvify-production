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

use Magento\Sales\Model\Order;
use Magento\Sales\Model\ResourceModel\Order as OrderResource;

/**
 * Finds Payvify orders with small, indexed queries on sales_order and
 * sales_order_payment (no full collections are loaded).
 */
class OrderFinder
{
    /** @var OrderResource */
    private $orderResource;

    public function __construct(OrderResource $orderResource)
    {
        $this->orderResource = $orderResource;
    }

    /**
     * Payvify orders with this order number. Normally one; two store views with the same
     * number prefix could share a number, so the caller picks the one that owns the invoice.
     *
     * @return array<int, array{entity_id: int, store_id: int}>
     */
    public function findByIncrementId(string $incrementId): array
    {
        $incrementId = trim($incrementId);
        if ($incrementId === '' || strlen($incrementId) > 50) {
            return [];
        }
        $connection = $this->orderResource->getConnection();
        $select = $connection->select()
            ->from(['o' => $this->orderResource->getMainTable()], ['entity_id', 'store_id'])
            ->join(
                ['p' => $this->orderResource->getTable('sales_order_payment')],
                'p.parent_id = o.entity_id',
                []
            )
            ->where('o.increment_id = ?', $incrementId)
            ->where('p.method = ?', Config::METHOD_CODE)
            ->order('o.entity_id DESC')
            ->limit(10);
        $rows = [];
        foreach ($connection->fetchAll($select) as $row) {
            $rows[] = ['entity_id' => (int) $row['entity_id'], 'store_id' => (int) $row['store_id']];
        }

        return $rows;
    }

    /**
     * Ids of Payvify orders still waiting for payment that have a Payvify invoice and were
     * created since $sinceUtc, oldest first, after the given id (for a round-robin check).
     *
     * @param string $sinceUtc "Y-m-d H:i:s" in UTC (Magento stores order dates in UTC)
     * @return int[]
     */
    public function findAwaitingSince(string $sinceUtc, int $afterId, int $limit): array
    {
        $connection = $this->orderResource->getConnection();
        $select = $connection->select()
            ->from(['o' => $this->orderResource->getMainTable()], ['entity_id'])
            ->join(
                ['p' => $this->orderResource->getTable('sales_order_payment')],
                'p.parent_id = o.entity_id',
                []
            )
            ->where('p.method = ?', Config::METHOD_CODE)
            ->where('o.state IN (?)', [Order::STATE_PENDING_PAYMENT, Order::STATE_NEW])
            ->where('o.created_at >= ?', $sinceUtc)
            ->where('o.entity_id > ?', $afterId)
            ->where('p.additional_information LIKE ?', '%' . InvoiceRecords::INFO_KEY . '%')
            ->order('o.entity_id ASC')
            ->limit(max(1, $limit));

        return array_map('intval', $connection->fetchCol($select));
    }
}
