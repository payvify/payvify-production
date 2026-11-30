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

use Magento\Sales\Model\CronJob\CleanExpiredOrders;
use Payvify\Payment\Model\PendingOrderGuard;

/**
 * Around Magento's "Pending Payment Order Lifetime" cleanup (cron sales_clean_orders):
 * while it runs, a Payvify order whose payment can still arrive is not canceled
 * (see Model\PendingOrderGuard).
 */
class CleanExpiredOrdersPlugin
{
    /** @var PendingOrderGuard */
    private $guard;

    public function __construct(PendingOrderGuard $guard)
    {
        $this->guard = $guard;
    }

    /**
     * @return mixed what the cleanup returns
     */
    public function aroundExecute(CleanExpiredOrders $subject, callable $proceed)
    {
        return $this->guard->runCleanup($proceed);
    }
}
