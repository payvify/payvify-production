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

namespace Payvify\Payment\Cron;

use Magento\Framework\FlagManager;
use Payvify\Payment\Model\Logger;
use Payvify\Payment\Model\OrderFinder;
use Payvify\Payment\Model\PaymentUpdater;

/**
 * Every 5 minutes (etc/crontab.xml): asks Payvify for the status of orders
 * still waiting for a Payvify payment that were placed in the last 48 hours,
 * at most 20 per run, and applies the answers with the same rules as the
 * webhook. This marks orders paid even when a firewall blocks the webhook.
 *
 * The orders are visited in turn (a cursor is kept in Magento's flag table), so
 * with more than 20 waiting orders every one of them is still checked.
 */
class PollPending
{
    public const BATCH_SIZE = 20;

    /** Stop starting new checks after this many seconds, so a run never overlaps the next. */
    public const TIME_BUDGET_SECONDS = 120;

    private const CURSOR_FLAG = 'payvify_poll_cursor';

    /** @var OrderFinder */
    private $finder;

    /** @var PaymentUpdater */
    private $updater;

    /** @var FlagManager */
    private $flagManager;

    /** @var Logger */
    private $logger;

    public function __construct(OrderFinder $finder, PaymentUpdater $updater, FlagManager $flagManager, Logger $logger)
    {
        $this->finder = $finder;
        $this->updater = $updater;
        $this->flagManager = $flagManager;
        $this->logger = $logger;
    }

    public function execute(): void
    {
        $started = time();
        $since = gmdate('Y-m-d H:i:s', $started - PaymentUpdater::POLL_WINDOW_SECONDS);
        $cursor = (int) $this->flagManager->getFlagData(self::CURSOR_FLAG);
        $ids = $this->finder->findAwaitingSince($since, $cursor, self::BATCH_SIZE);
        if ($ids === [] && $cursor > 0) {
            // End of the list: start again from the oldest waiting order.
            $cursor = 0;
            $ids = $this->finder->findAwaitingSince($since, 0, self::BATCH_SIZE);
        }

        $counts = [];
        $last = $cursor;
        foreach ($ids as $orderId) {
            if (time() - $started >= self::TIME_BUDGET_SECONDS) {
                break;
            }
            try {
                $result = $this->updater->checkOrder($orderId, 'status check');
            } catch (\Throwable $e) {
                $this->logger->error('Scheduled Payvify check of order id ' . $orderId . ' failed: ' . $e->getMessage());
                $result = 'error';
            }
            $counts[$result] = ($counts[$result] ?? 0) + 1;
            $last = $orderId;
        }
        $this->flagManager->saveFlag(self::CURSOR_FLAG, count($ids) < self::BATCH_SIZE && $last === end($ids) ? 0 : $last);

        if ($ids !== []) {
            $this->logger->debug('Scheduled Payvify check: ' . count($ids) . ' order(s).', $counts);
        }
    }
}
