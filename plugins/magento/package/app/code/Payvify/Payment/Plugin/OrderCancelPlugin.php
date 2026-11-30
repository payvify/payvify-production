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

namespace Payvify\Payment\Plugin;

use Magento\Sales\Api\OrderManagementInterface;
use Payvify\Payment\Model\PendingOrderGuard;

/**
 * Around OrderManagementInterface::cancel: only while Magento's pending-order
 * cleanup runs, a Payvify order whose payment can still arrive is left open (the
 * call answers false, as for an order that cannot be canceled). Every other
 * cancellation, by an admin, the customer or another module, is unchanged.
 */
class OrderCancelPlugin
{
    /** @var PendingOrderGuard */
    private $guard;

    public function __construct(PendingOrderGuard $guard)
    {
        $this->guard = $guard;
    }

    /**
     * @param int $id the order id
     * @return bool whether the order was canceled
     */
    public function aroundCancel(OrderManagementInterface $subject, callable $proceed, $id)
    {
        if (!$this->guard->mayCancel((int) $id)) {
            return false;
        }

        return $proceed($id);
    }
}
